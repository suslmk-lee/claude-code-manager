'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-codex-'));
process.env.CODEX_HOME = home;
const codex = require('../src/codex');

const ID = '01a24f32-eaec-7c01-932d-6fce5be1af04', SUB = '019e161e-1d24-7200-8000-000000000000';
const rec = (type, payload, ts = '2026-12-07T06:31:00.000Z') => JSON.stringify({ timestamp: ts, type, payload });
const usage = (i, c, o) => ({ input_tokens: i, cached_input_tokens: c, output_tokens: o, reasoning_output_tokens: 1, total_tokens: i + o });
const lines = [
  rec('session_meta', { id: ID, cwd: '/w/app', cli_version: '0.174.0', source: 'vscode', git: { branch: 'dev' } }),
  rec('turn_context', { model: 'gpt-6.2', effort: 'high' }),
  rec('response_item', { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'system stuff' }] }),
  rec('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n<cwd>/w/app</cwd>' }] }),
  rec('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: '프로젝트 파악해봐' }] }),
  rec('response_item', { type: 'reasoning', encrypted_content: 'x' }),
  rec('response_item', { type: 'custom_tool_call', name: 'exec', input: 'ls -la' }),
  rec('response_item', { type: 'custom_tool_call_output', output: [{ type: 'input_text', text: 'a.txt' }] }),
  rec('event_msg', { type: 'token_count', info: { total_token_usage: usage(100, 60, 10) } }),
  rec('event_msg', { type: 'token_count', info: { total_token_usage: usage(100, 60, 10) } }), // 같은 값 다시 :: 한 번만
  rec('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '구조는 이렇습니다' }] }),
  rec('event_msg', { type: 'token_count', info: { total_token_usage: usage(250, 160, 30), last_token_usage: usage(150, 100, 20), model_context_window: 475000 }, rate_limits: { primary: { used_percent: 4, window_minutes: 10080, resets_at: 1796954604 }, plan_type: 'plus' } }),
  rec('event_msg', { type: 'token_count', info: null }),
  rec('event_msg', { type: 'task_complete', duration_ms: 4200 }),
];
const dir = path.join(home, 'sessions', '2026', '12', '07');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, `rollout-2026-12-07T15-31-06-${ID}.jsonl`), lines.join('\n') + '\n');
fs.writeFileSync(path.join(dir, `rollout-2026-12-07T15-40-00-${SUB}.jsonl`), rec('session_meta', { id: SUB, cwd: '/w/app', source: { subagent: { other: 'guardian' } } }) + '\n');
fs.writeFileSync(path.join(home, 'session_index.jsonl'), JSON.stringify({ id: ID, thread_name: '프로젝트를 파악해' }) + '\n');

test('codex: lists user sessions with the thread name, hides subagents and injected text', async () => {
  const list = await codex.listSessions();
  assert.deepEqual(list.map((s) => s.sessionId), [ID]);
  const s = list[0];
  assert.equal(s.name, '프로젝트를 파악해'); assert.equal(s.provider, 'codex'); assert.equal(s.live, false);
  assert.equal(s.cwd, '/w/app'); assert.equal(s.gitBranch, 'dev'); assert.equal(s.lastModel, 'gpt-6.2');
  assert.equal(s.prompts, 1); assert.equal(s.firstPrompt, '프로젝트 파악해봐');
  assert.equal(s.lastContext, 170); assert.equal(s.ctxWindow, 475000); // Codex /status 의 컨텍스트 · 주간 한도
  assert.deepEqual(s.codexLimits.primary, { used_percent: 4, window_minutes: 10080, resets_at: 1796954604 }); assert.equal(s.codexLimits.plan, 'plus');
  assert.equal(await codex.find(ID), s.file); assert.ok(codex.isCodex(s.file));
});

test('codex: transcript turns in CCM shape', () => {
  const turns = [], ctx = {};
  for (const l of lines) codex.ingestTurn(l, turns, ctx);
  assert.deepEqual(turns.map((t) => [t.role, t.name || t.kind || '', t.text]), [
    ['user', '', '프로젝트 파악해봐'], ['tool', 'exec', 'ls -la'], ['result', '', 'a.txt'], ['assistant', '', '구조는 이렇습니다'], ['meta', 'duration', ''],
  ]);
  assert.equal(turns[3].model, 'gpt-6.2');
});

test('codex: stats count cumulative tokens once, split cached input', () => {
  const bucket = () => ({ msgs: 0, tools: 0, input: 0, cacheRead: 0, cacheCreate: 0, output: 0 });
  const addUsage = (b, u, tools) => { b.msgs++; b.tools += tools; b.input += u.input_tokens; b.cacheRead += u.cache_read_input_tokens; b.output += u.output_tokens; };
  const s = { userMessages: 0, assistantMessages: 0, toolCalls: 0, tokens: { input: 0, cacheRead: 0, cacheCreate: 0, output: 0, thinking: 0 }, models: {}, efforts: {}, tools: {}, versions: {}, byModel: {}, days: {} };
  for (const l of lines) codex.ingest(l, s, addUsage, bucket, () => '2026-12-07');
  assert.deepEqual(s.tokens, { input: 90, cacheRead: 160, cacheCreate: 0, output: 30, thinking: 1 });
  assert.equal(s.userMessages, 1); assert.equal(s.assistantMessages, 1); assert.equal(s.toolCalls, 1);
  assert.equal(s.byModel['gpt-6.2'].output, 30); assert.equal(s.days['2026-12-07'].input, 90);
});

test('codex: a growing session is read from where it left off (prompts, last reply)', async () => {
  const f = (await codex.listSessions())[0].file;
  fs.appendFileSync(f, [
    rec('event_msg', { type: 'task_started' }, '2026-12-07T06:40:00.000Z'),
    rec('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: '두 번째 질문' }] }, '2026-12-07T06:40:00.000Z'),
  ].join('\n') + '\n');
  fs.utimesSync(f, new Date(), new Date(Date.now() + 2000));
  let s = (await codex.listSessions())[0];
  assert.equal(s.prompts, 2); assert.equal(s.lastPrompt, '두 번째 질문'); assert.equal(s.lastTs, '2026-12-07T06:40:00.000Z');
  fs.appendFileSync(f, rec('event_msg', { type: 'task_complete', last_agent_message: '끝났습니다' }) + '\n{"partial');
  fs.utimesSync(f, new Date(), new Date(Date.now() + 4000));
  s = (await codex.listSessions())[0];
  assert.equal(s.lastReply, '끝났습니다'); assert.equal(s.prompts, 2);
  assert.equal(s.live, false); assert.equal(s.status, null); // 잠금이 없으면 꺼짐
});

test('account: email · plan from the login file id_token, never the tokens', () => {
  const f = path.join(home, 'auth.json'), b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  assert.equal(codex.account(), null); // not logged in
  const jwt = [b64({ alg: 'RS256' }), b64({ email: 'me@example.com', 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' } }), 'sig'].join('.');
  fs.writeFileSync(f, JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: jwt, access_token: 'SECRET-A', refresh_token: 'SECRET-R' } }));
  const a = codex.account();
  assert.deepEqual(a, { email: 'me@example.com', plan: 'plus' });
  assert.ok(!JSON.stringify(a).includes('SECRET'));
  fs.writeFileSync(f, JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'SECRET-K' }));
  assert.deepEqual(codex.account(), { apiKey: true });
  fs.writeFileSync(f, '{ broken');
  assert.equal(codex.account(), null);
  fs.rmSync(f);
});

test('findBin: env override, then (Windows) the installer folder / PATH with .exe before .cmd', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-bin-'));
  const env = { ...process.env };
  try {
    const own = path.join(d, process.platform === 'win32' ? 'my-codex.exe' : 'my-codex'); fs.writeFileSync(own, '');
    process.env.CCM_TEST_BIN = own;
    assert.strictEqual(codex.findBin('codex', 'CCM_TEST_BIN', []), own); // the override wins on every platform
    delete process.env.CCM_TEST_BIN;
    if (process.platform !== 'win32') return;
    fs.writeFileSync(path.join(d, 'tool.cmd'), ''); fs.writeFileSync(path.join(d, 'tool.exe'), '');
    process.env.PATH = d + path.delimiter + env.PATH;
    assert.strictEqual(codex.findBin('tool', 'CCM_TEST_BIN', []), path.join(d, 'tool.exe')); // .exe first: a .cmd needs a shell
    fs.rmSync(path.join(d, 'tool.exe'));
    assert.strictEqual(codex.findBin('tool', 'CCM_TEST_BIN', []), path.join(d, 'tool.cmd'));
    assert.strictEqual(codex.findBin('no-such-tool-xyz', 'CCM_TEST_BIN', []), null);
  } finally { process.env.PATH = env.PATH; delete process.env.CCM_TEST_BIN; fs.rmSync(d, { recursive: true, force: true }); }
});

test('skillDescArgs turns skill descriptions back on only for a Codex that has that feature (an unknown one stops codex)', { skip: process.platform === 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-codex-bin-')), b = path.join(dir, 'codex'), was = process.env.CCM_CODEX_BIN;
  const fake = (out) => { fs.writeFileSync(b, `#!/bin/sh\n[ "$1 $2" = "features list" ] && printf '%s\\n' ${out.map((l) => `'${l}'`).join(' ')}\n`); fs.chmodSync(b, 0o755); };
  try {
    process.env.CCM_CODEX_BIN = b;
    fake(['compress_skill_paths   under development  false', 'omit_skill_descriptions   stable   true']);
    assert.deepEqual(codex.skillDescArgs(), ['-c', 'features.omit_skill_descriptions=false']);
    fake(['compress_skill_paths   under development  false']); // an older Codex: no such feature
    fs.utimesSync(b, new Date(), new Date(Date.now() + 5000)); // a new binary (an update): asked again
    assert.deepEqual(codex.skillDescArgs(), []);
  } finally { if (was === undefined) delete process.env.CCM_CODEX_BIN; else process.env.CCM_CODEX_BIN = was; }
});
test('trustArgs answers the folder question for this run only, never over an answer already in config.toml', () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-cx-trust-'))), o = { exe: '/x/codex', home };
  try {
    assert.deepEqual(codex.trustArgs(home, o), ['-c', `projects={${JSON.stringify(home)}={trust_level="trusted"}}`]);
    fs.writeFileSync(path.join(home, 'config.toml'), `[projects.${JSON.stringify(home)}]\ntrust_level = "untrusted"\n`);
    assert.deepEqual(codex.trustArgs(home, o), []);
    assert.deepEqual(codex.trustArgs(path.join(home, 'none'), o), []); assert.deepEqual(codex.trustArgs(os.tmpdir(), { ...o, exe: 'C:\\npm\\codex.cmd' }), []);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
test('remove: the CLI\'s own delete with that id, never a running one or something that is not an id', { skip: process.platform === 'win32' }, async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), { remove } = require('../src/codex');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-rm-')), exe = path.join(dir, 'codex'), id = '01a29c79-0000-7000-8000-000000000001';
  try {
    fs.writeFileSync(exe, `#!/bin/sh\necho "$@" >> "${dir}/ran"\n[ "$3" = "${id}" ] || { echo nope >&2; exit 1; }\n`, { mode: 0o755 });
    const go = (x, live) => remove(x, { exe, list: async () => [{ sessionId: x, live }] });
    await assert.rejects(go(id, true), /실행 중/); await assert.rejects(go('--all', false), /bad id/); assert.ok(!fs.existsSync(path.join(dir, 'ran')));
    await go(id, false); assert.equal(fs.readFileSync(path.join(dir, 'ran'), 'utf8'), `delete --force ${id}\n`);
    await assert.rejects(go(id.replace(/1$/, '2'), false), /삭제 실패: nope/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('codex: a packed (.zst) session is unpacked bit by bit and lists the same, and overlapping lists count nothing twice', async () => {
  const zlib = require('node:zlib'), id = '01a24f32-eaec-7c01-932d-000000000001', long = '긴 출력 '.repeat(200000);
  const text = [rec('session_meta', { id, cwd: '/w/packed' }), rec('response_item', { type: 'function_call_output', output: long }), '',
    rec('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: '묶인 질문' }] }), rec('event_msg', { type: 'task_complete', last_agent_message: '묶인 답' })].join('\n'); // no newline at the end
  const f = path.join(dir, `rollout-2026-12-07T16-00-00-${id}.jsonl.zst`), g = path.join(dir, `rollout-2026-12-07T15-31-06-${ID}.jsonl`);
  fs.writeFileSync(f, zlib.zstdCompressSync(Buffer.from(text)));
  const got = []; assert.equal(await codex.streamLines(f, 0, (l) => got.push(l)), fs.statSync(f).size); assert.equal(got.join('\n'), text);
  const before = (await codex.listSessions()).find((s) => s.sessionId === ID).prompts;
  fs.appendFileSync(g, '\n' + rec('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: '겹친 질문' }] }) + '\n');
  const lists = await Promise.all([codex.listSessions(), codex.listSessions()]);
  for (const l of lists) assert.equal(l.find((s) => s.sessionId === ID).prompts, before + 1);
  const s = lists[0].find((x) => x.sessionId === id); assert.equal(s.cwd, '/w/packed'); assert.equal(s.lastPrompt, '묶인 질문'); assert.equal(s.lastReply, '묶인 답');
  fs.writeFileSync(f, 'broken'); assert.ok(!(await codex.listSessions()).some((x) => x.sessionId === id && x.lastPrompt)); // unreadable: left out, the others stay
  fs.rmSync(f); assert.ok((await codex.listSessions()).some((x) => x.sessionId === ID));
});

test('loginPath: what the login shell adds to PATH is searched too, so a codex · claude in an nvm folder is found', { skip: process.platform === 'win32' }, async () => {
  const data = require('../src/data'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-lp-')), was = process.env.PATH, nvm = path.join(d, 'nvm');
  try {
    fs.mkdirSync(nvm); fs.writeFileSync(path.join(nvm, 'tool-ccm-x'), '');
    const sh = path.join(d, 'sh'), slow = path.join(d, 'slow');
    fs.writeFileSync(sh, `#!/bin/sh\necho hello from rc\nPATH="$PATH:${nvm}:rel/bin"; export PATH\nexec /bin/sh -c "$2"\n`, { mode: 0o755 });
    fs.writeFileSync(slow, '#!/bin/sh\nsleep 30\n', { mode: 0o755 });
    assert.equal(codex.findBin('tool-ccm-x', 'CCM_TEST_BIN', []), null);
    assert.equal(await data.loginPath({ shell: slow, wait: 200 }), false); // no answer → as before
    assert.equal(await data.loginPath({ shell: path.join(d, 'none') }), false);
    assert.equal(process.env.PATH, was);
    assert.equal(await data.loginPath({ shell: sh }), true);
    assert.equal(codex.findBin('tool-ccm-x', 'CCM_TEST_BIN', []), path.join(nvm, 'tool-ccm-x'));
    assert.ok(process.env.PATH.startsWith(was.split(':')[0]) && !process.env.PATH.includes('rel/bin'));
  } finally { process.env.PATH = was; fs.rmSync(d, { recursive: true, force: true }); }
});
