'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.TZ = 'Asia/Seoul'; // day buckets are local-date based
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-test-'));
process.env.CLAUDE_CONFIG_DIR = tmp; process.env.CODEX_HOME = path.join(tmp, "codex"); process.env.AGY_HOME = path.join(tmp, "agy"); // never the real ~/.codex · ~/.gemini
process.env.CLAUDE_BIN = '/bin/false'; // no real CLI in tests → listAgents() returns []
const data = require('../src/data');
data.setCacheDir(path.join(tmp, 'cache'));
data.setClaudeJson(path.join(tmp, 'dot-claude.json')); // never read the real ~/.claude.json

const projA = path.join(tmp, 'projects', '-tmp-a'), projB = path.join(tmp, 'projects', '-tmp-b');
fs.mkdirSync(path.join(projA, 'memory'), { recursive: true });
fs.mkdirSync(projB, { recursive: true });

const sid = '11111111-aaaa-bbbb-cccc-000000000000';
const line = (o) => JSON.stringify(o) + '\n';
const asst = (ts, usage, content) => line({ type: 'assistant', timestamp: ts, sessionId: sid, cwd: '/tmp/a', version: '2.1.292', effort: 'high', message: { model: 'claude-fable-5-1', usage, content } });
const transcript = path.join(projA, `${sid}.jsonl`);
fs.writeFileSync(transcript,
  line({ type: 'custom-title', customTitle: 'first', sessionId: sid }) +
  line({ type: 'user', isMeta: true, timestamp: '2026-10-07T00:00:00.000Z', message: { role: 'user', content: 'injected' } }) +
  line({ type: 'user', timestamp: '2026-10-07T00:00:01.000Z', message: { role: 'user', content: 'hello' } }) +
  asst('2026-10-07T00:00:02.000Z', { input_tokens: 10, cache_read_input_tokens: 100, cache_creation_input_tokens: 20, output_tokens: 30, output_tokens_details: { thinking_tokens: 5 } }, [{ type: 'tool_use', name: 'Bash' }]) +
  line({ type: 'user', timestamp: '2026-10-07T00:00:03.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: 'x' }] } }) +
  asst('2026-10-07T00:00:04.000Z', { input_tokens: 1, output_tokens: 2 }, [{ type: 'text', text: 'done' }]) +
  line({ type: 'custom-title', customTitle: 'final title', sessionId: sid }));
fs.writeFileSync(path.join(tmp, 'history.jsonl'), line({ display: 'hello', timestamp: 1791339444164, project: '/tmp/a', sessionId: sid }));

test('listSessions merges transcript + history', async () => {
  const s = await data.listSessions();
  assert.equal(s.length, 1);
  assert.equal(s[0].name, 'final title');
  assert.equal(s[0].cwd, '/tmp/a');
  assert.equal(s[0].prompts, 1);
  assert.equal(s[0].lastActivity, 1791339444164); // last conversation event (prompt vs. last message), never the file mtime
});

test('listSessions marks a Mate session: titled "Mate · …" and run by claude -p (entrypoint sdk-cli)', async () => {
  const mk = (id, title, entrypoint) => { const f = path.join(projB, `${id}.jsonl`); fs.writeFileSync(f, line({ type: 'custom-title', customTitle: title, sessionId: id }) + line({ type: 'user', entrypoint, timestamp: '2026-12-09T00:00:00.000Z', sessionId: id, message: { content: 'hi' } })); return f; };
  const ids = ['22222222-aaaa-bbbb-cccc-000000000001', '22222222-aaaa-bbbb-cccc-000000000002', '22222222-aaaa-bbbb-cccc-000000000003'];
  const files = [mk(ids[0], 'Mate · 앱 개선', 'sdk-cli'), mk(ids[1], 'Mate · 손으로 지은 이름', 'cli'), mk(ids[2], '보통 세션', 'sdk-cli')];
  try {
    const by = Object.fromEntries((await data.listSessions()).map((s) => [s.sessionId, s]));
    assert.deepEqual(ids.map((id) => by[id].mate), [true, false, false]);
    assert.equal(by[ids[0]].name, 'Mate · 앱 개선');
  } finally { files.forEach((f) => fs.rmSync(f)); }
});

test('fileStats sums usage and is incremental', async () => {
  const st = await data.fileStats(transcript);
  assert.equal(st.userMessages, 1);          // meta + tool_result excluded
  assert.equal(st.assistantMessages, 2);
  assert.equal(st.toolCalls, 1);
  assert.deepEqual(st.tokens, { input: 11, cacheRead: 100, cacheCreate: 20, output: 32, thinking: 5 });
  assert.equal(st.totalTokens, 163);
  assert.equal(st.durationMs, 4000);
  assert.equal(st.title, 'final title');
  assert.equal(st.tools.Bash, 1);
  assert.deepEqual(st.byModel['claude-fable-5-1'], { msgs: 2, tools: 1, input: 11, cacheRead: 100, cacheCreate: 20, output: 32 });
  assert.deepEqual(Object.keys(st.days), ['2026-10-07']);
  assert.equal(st.days['2026-10-07'].output, 32);
  // append a partial line, then complete it: partial must not be counted until complete
  fs.appendFileSync(transcript, asst('2026-10-07T00:00:05.000Z', { output_tokens: 7 }, []).slice(0, -5));
  assert.equal((await data.fileStats(transcript)).assistantMessages, 2);
  fs.appendFileSync(transcript, asst('2026-10-07T00:00:05.000Z', { output_tokens: 7 }, []).slice(-5));
  const st2 = await data.fileStats(transcript);
  assert.equal(st2.assistantMessages, 3);
  assert.equal(st2.tokens.output, 39);
});

test('globalStats aggregates per project, model and day', async () => {
  const g = await data.globalStats();
  assert.equal(g.sessions, 1);
  assert.equal(g.tokens.output, 39);
  assert.equal(g.byModel['claude-fable-5-1'].msgs, 3);
  assert.equal(g.days['2026-10-07'].msgs, 3);
  assert.equal(g.byProject['-tmp-a'].sessions, 1);
  assert.equal(g.byProject['-tmp-a'].cwd, '/tmp/a');
});

test('parseFrontmatter reads a quoted value as its text', () => {
  const d = (v) => data.parseFrontmatter(`---\ndescription: ${v}\n---\nx`).meta.description;
  assert.strictEqual(d('"signed with \\"CCM\\" cert"'), 'signed with "CCM" cert');
  assert.strictEqual(d("'it''s fine'"), "it's fine");
  assert.strictEqual(d('"broken \\x"'), '"broken \\x"'); // not a JSON string: left as written
  assert.strictEqual(d('say "hi"'), 'say "hi"');
});

test('parseFrontmatter flattens nested keys', () => {
  const { meta, body } = data.parseFrontmatter('---\nname: x\nmetadata:\n  type: project\n  originSessionId: abc\n---\n\nbody here\n');
  assert.deepEqual(meta, { name: 'x', type: 'project', originSessionId: 'abc' });
  assert.equal(body, 'body here\n');
});

test('copyMemory copies file, tags origin, appends index once', async () => {
  const src = path.join(projA, 'memory', 'note.md');
  fs.writeFileSync(src, '---\nname: note\ndescription: a hook\nmetadata:\n  type: project\n---\n\nhello\n');
  const r = await data.copyMemory({ src, destProjectDir: '-tmp-b' });
  const dest = path.join(projB, 'memory', 'note.md');
  assert.equal(r.dest, dest);
  const text = fs.readFileSync(dest, 'utf8');
  assert.match(text, /metadata:\n  copiedFrom: -tmp-a\/memory\/note\.md\n  type: project/);
  assert.match(text, /\nhello\n$/);
  assert.equal(fs.readFileSync(path.join(projB, 'memory', 'MEMORY.md'), 'utf8'), '- [note](note.md) — a hook\n');
  // second copy refuses without overwrite, and overwrite does not duplicate the index line
  assert.equal((await data.copyMemory({ src, destProjectDir: '-tmp-b' })).exists, true);
  await data.copyMemory({ src, destProjectDir: '-tmp-b', overwrite: true });
  assert.equal(fs.readFileSync(path.join(projB, 'memory', 'MEMORY.md'), 'utf8').split('\n').filter(Boolean).length, 1);
  const mem = await data.listMemory();
  assert.deepEqual(mem.map((m) => [m.name, m.projectDir, m.copiedFrom]).sort(), [['note', '-tmp-a', null], ['note', '-tmp-b', '-tmp-a/memory/note.md']]);
  await assert.rejects(data.copyMemory({ src: '/etc/passwd', destProjectDir: '-tmp-b' }));
  await assert.rejects(data.copyMemory({ src, destProjectDir: '../x' }));
});

test('pins: read from jobs/pins.json, toggle atomically', async () => {
  fs.mkdirSync(path.join(tmp, 'jobs'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'jobs', 'pins.json'), '["11111111"]');
  assert.equal((await data.listSessions())[0].pinned, true);
  assert.deepEqual(await data.setPinned('11111111', false), []);
  assert.equal((await data.listSessions())[0].pinned, false);
  assert.deepEqual(await data.setPinned('11111111', true), ['11111111']);
  assert.deepEqual(await data.setPinned('11111111', true), ['11111111']); // idempotent
  await assert.rejects(data.setPinned('../x', true));
});

test('renameSession updates job record + respawn flags + custom-title.json', async () => {
  const jobDir = path.join(tmp, 'jobs', '11111111');
  fs.mkdirSync(jobDir, { recursive: true });
  fs.writeFileSync(path.join(jobDir, 'state.json'), JSON.stringify({ state: 'done', name: 'old', nameSource: 'auto', respawnFlags: ['--agent', 'claude', '--name', 'old'] }));
  const r = await data.renameSession({ sessionId: sid, projectDir: '-tmp-a', name: '새 이름' });
  assert.deepEqual(r.done, ['job', 'title']);
  const job = JSON.parse(fs.readFileSync(path.join(jobDir, 'state.json'), 'utf8'));
  assert.equal(job.name, '새 이름'); assert.equal(job.nameSource, 'user');
  assert.deepEqual(job.respawnFlags, ['--agent', 'claude', '--name', '새 이름']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(projA, sid, 'custom-title.json'), 'utf8')), { customTitle: '새 이름' });
  assert.equal((await data.listSessions())[0].job.state, 'done');
  const id = '33333333-aaaa-bbbb-cccc-000000000001', f = path.join(projB, `${id}.jsonl`); // no job record: the list reads the transcript
  fs.writeFileSync(f, line({ type: 'custom-title', customTitle: 'old', sessionId: id }) + line({ type: 'user', timestamp: '2026-10-07T00:00:01.000Z', message: { role: 'user', content: 'hi' } }));
  try { await data.renameSession({ sessionId: id, projectDir: '-tmp-b', name: '바뀐 이름' }); assert.equal((await data.listSessions()).find((s) => s.sessionId === id).name, '바뀐 이름'); }
  finally { fs.rmSync(f); fs.rmSync(path.join(projB, id), { recursive: true }); }
  await assert.rejects(data.renameSession({ sessionId: '../x', projectDir: '-tmp-a', name: 'x' }));
});

test('sessionOpts: only what was picked changes in the respawn flags, and an unnamed session keeps its name', async () => {
  const file = path.join(tmp, 'jobs', '11111111', 'state.json'), put = (respawnFlags) => fs.writeFileSync(file, JSON.stringify({ state: 'done', name: 'n', respawnFlags }));
  put(['--name', 'old', '--model', 'opus', '--permission-mode', 'auto']);
  assert.deepEqual(await data.sessionOpts({ sessionId: sid, name: 'x', model: 'claude-sonnet-5-6', effort: 'low' }), ['--name', 'old', '--model', 'claude-sonnet-5-6', '--permission-mode', 'auto', '--effort', 'low']);
  assert.equal((await data.listSessions())[0].job.effort, 'low');
  put(undefined);
  assert.deepEqual(await data.sessionOpts({ sessionId: sid, name: 'x', permissionMode: 'plan' }), ['--name', 'x', '--permission-mode', 'plan']);
  assert.equal((await data.listSessions())[0].job.effort, null);
  await assert.rejects(data.sessionOpts({ sessionId: sid, model: '--x' }));
  await assert.rejects(data.sessionOpts({ sessionId: '../x', model: 'opus' }));
});

test('deleteTranscript removes the jsonl and sidecar dir only', async () => {
  const other = path.join(projA, 'keep.txt');
  fs.writeFileSync(other, 'x');
  await data.deleteTranscript({ sessionId: sid, projectDir: '-tmp-a' });
  assert.equal(fs.existsSync(transcript), false);
  assert.equal(fs.existsSync(path.join(projA, sid)), false);
  assert.equal(fs.existsSync(other), true);
  await assert.rejects(data.deleteTranscript({ sessionId: sid, projectDir: '../-tmp-a' }));
});

test('sessionFlags builds claude flags and rejects flag-like or unknown values', () => {
  assert.deepEqual(data.sessionFlags({}), []);
  assert.deepEqual(data.sessionFlags({ name: 'n', model: 'opus[1m]', effort: 'xhigh', permissionMode: 'auto', agent: 'claude' }),
    ['--name', 'n', '--model', 'opus[1m]', '--effort', 'xhigh', '--permission-mode', 'auto', '--agent', 'claude']);
  assert.deepEqual(data.sessionFlags({ model: '  ', effort: '' }), []);
  assert.throws(() => data.sessionFlags({ effort: 'ultra' }));
  assert.throws(() => data.sessionFlags({ permissionMode: 'yolo' }));
  assert.throws(() => data.sessionFlags({ model: '--dangerously-skip-permissions' }));
  assert.deepEqual(data.sessionFlags({ appendSystemPrompt: '[팀] 너는 팀장', mcpConfig: '{"mcpServers":{}}', allowedTools: 'mcp__ccm' }), // 협업 모드
    ['--append-system-prompt', '[팀] 너는 팀장', '--mcp-config', '{"mcpServers":{}}', '--allowedTools', 'mcp__ccm']);
});

test('transcript turns and full-text search', async () => {
  const sid2 = '22222222-aaaa-bbbb-cccc-000000000000';
  const f = path.join(projA, `${sid2}.jsonl`);
  fs.writeFileSync(f,
    line({ type: 'user', timestamp: '2026-10-07T01:00:00.000Z', uuid: 'u1', message: { role: 'user', content: 'find the Needle please' } }) +
    line({ type: 'assistant', timestamp: '2026-10-07T01:00:01.000Z', uuid: 'a1', message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', name: 'Bash', input: { command: 'grep needle' } }] } }) +
    line({ type: 'user', timestamp: '2026-10-07T01:00:02.000Z', uuid: 'u2', message: { role: 'user', content: [{ type: 'tool_result', is_error: true, content: 'nope' }] } }) +
    line({ type: 'user', isSidechain: true, timestamp: '2026-10-07T01:00:03.000Z', message: { role: 'user', content: 'subagent chatter' } }) +
    line({ type: 'assistant', timestamp: '2026-10-07T01:00:04.000Z', uuid: 'a2', message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Found it.' }] } }) +
    line({ type: 'system', subtype: 'turn_duration', durationMs: 24737, timestamp: '2026-10-07T01:00:05.000Z' }) +
    line({ type: 'system', subtype: 'away_summary', content: 'recap one', timestamp: '2026-10-07T01:00:06.000Z' }) +
    line({ type: 'system', subtype: 'away_summary', content: 'recap one', timestamp: '2026-10-07T01:00:07.000Z' }) + // re-emitted → folded
    line({ type: 'system', subtype: 'status', timestamp: '2026-10-07T01:00:08.000Z' }));
  const t = await data.transcript(sid2);
  assert.deepEqual(t.turns.map((x) => x.role), ['user', 'assistant', 'tool', 'result', 'assistant', 'meta', 'meta']);
  assert.deepEqual([t.turns[5].kind, t.turns[5].ms, t.turns[6].kind, t.turns[6].text], ['duration', 24737, 'recap', 'recap one']);
  assert.equal(t.total, 7); assert.equal(t.turns[2].text, 'grep needle'); assert.equal(t.turns[3].isError, true);
  const page = await data.transcript(sid2, { from: 3, limit: 1 });
  assert.deepEqual([page.from, page.turns.length, page.turns[0].i], [3, 1, 3]);
  const hits = await data.searchTranscripts('needle');
  assert.deepEqual(hits.map((h) => [h.i, h.role]).sort(), [[0, 'user'], [2, 'tool']]);
  assert.equal(await data.transcript('../etc'), null);
  // grown: only the added lines are read (the start of the file is no longer what it was, and nobody notices), once even when asked twice at the same time
  const fd = fs.openSync(f, 'r+'); fs.writeSync(fd, 'x'.repeat(20), 0); fs.closeSync(fd);
  const add = line({ type: 'assistant', timestamp: '2026-10-07T01:00:09.000Z', uuid: 'a3', message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'More.' }] } });
  fs.appendFileSync(f, add + add.slice(0, 40)); // the second line is still being written
  const [g1, g2] = await Promise.all([data.transcript(sid2), data.transcript(sid2)]);
  assert.deepEqual([g1.total, g2.total, g1.turns[7].text, g1.turns[7].i], [8, 8, 'More.', 7]);
  fs.appendFileSync(f, add.slice(40));
  assert.equal((await data.transcript(sid2)).total, 9);
  fs.writeFileSync(f, add); // written anew, shorter: from the start again
  assert.deepEqual((await data.transcript(sid2)).turns.map((x) => [x.i, x.text]), [[0, 'More.']]);
});

test('tailTurns :: 파일 끝만 · 긴 답도 자르지 않음 (끝 질문), 바뀌지 않으면 캐시', async () => {
  const sid = '33333333-aaaa-bbbb-cccc-000000000000';
  const f = path.join(projA, `${sid}.jsonl`);
  const long = 'x'.repeat(9000) + '\n\nPR #3 을 머지할까요?';
  fs.writeFileSync(f,
    line({ type: 'user', message: { role: 'user', content: '고쳐줘' } }) +
    line({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: '...' }] } }) +
    line({ type: 'assistant', message: { content: [{ type: 'text', text: '봅니다.' }, { type: 'tool_use', name: 'Bash', input: {} }] } }) +
    line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } }) +
    line({ type: 'user', isSidechain: true, message: { role: 'user', content: 'sub' } }) +
    line({ type: 'assistant', message: { content: [{ type: 'text', text: long }] } }));
  const t = await data.tailTurns(sid);
  assert.deepEqual(t.map((x) => x.role), ['user', 'assistant', 'tool', 'result', 'assistant']);
  assert.equal(t[2].name, 'Bash'); // 도구 호출 :: 이름 · 요약 (메뉴 답하기, remote.js menuOf)
  assert.ok(t.at(-1).text.endsWith('머지할까요?')); // transcript() 는 8,000자에서 자른다
  assert.equal(await data.tailTurns(sid), t); // 그대로면 캐시
  fs.appendFileSync(f, line({ type: 'user', message: { role: 'user', content: '응' } }));
  assert.equal((await data.tailTurns(sid)).at(-1).text, '응');
  const small = await data.tailTurns(sid, 200); // 끝 200바이트 :: 잘린 첫 줄은 버림
  assert.deepEqual(small.map((x) => x.role), ['user']);
  assert.equal(await data.tailTurns('../etc'), null);
});

test('writeMemory / deleteMemory keep MEMORY.md in sync', async () => {
  const dir = path.join(projB, 'memory');
  const f = path.join(dir, 'note.md'); // copied earlier; index has "- [note](note.md) — a hook"
  await data.writeMemory(f, '---\nname: note\ndescription: a hook\n---\n\nedited body\n');
  assert.match(fs.readFileSync(f, 'utf8'), /edited body/);
  assert.equal(fs.readFileSync(path.join(dir, 'MEMORY.md'), 'utf8'), '- [note](note.md) — a hook\n'); // unchanged meta → line untouched
  await data.writeMemory(f, '---\nname: renamed\ndescription: new hook\n---\n\nbody\n');
  assert.equal(fs.readFileSync(path.join(dir, 'MEMORY.md'), 'utf8'), '- [renamed](note.md) — new hook\n');
  await data.writeMemory(path.join(dir, 'fresh.md'), '---\nname: fresh\ndescription: brand new\n---\n\nx\n');
  assert.equal(fs.readFileSync(path.join(dir, 'MEMORY.md'), 'utf8'), '- [renamed](note.md) — new hook\n- [fresh](fresh.md) — brand new\n');
  await data.deleteMemory(f);
  assert.equal(fs.existsSync(f), false);
  assert.equal(fs.readFileSync(path.join(dir, 'MEMORY.md'), 'utf8'), '- [fresh](fresh.md) — brand new\n');
  await assert.rejects(data.writeMemory(path.join(dir, 'MEMORY.md'), 'x'));
  await assert.rejects(data.deleteMemory('/etc/hosts'));
});

test('agentsCached runs claude agents again only when the registry or a job state changes', async () => {
  const bin = path.join(tmp, 'fake-claude.sh'), log = path.join(tmp, 'agents-calls'), reg = path.join(tmp, 'sessions', '126.json');
  fs.writeFileSync(bin, `#!/bin/sh\necho x >> '${log}'\necho '[]'\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'sessions'), { recursive: true });
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0);
  const saved = process.env.CLAUDE_BIN; process.env.CLAUDE_BIN = bin;
  try {
    fs.writeFileSync(reg, JSON.stringify({ pid: 126, sessionId: 'reg-change', kind: 'interactive', status: 'busy', updatedAt: 1 }));
    await data.agentsCached(); await data.agentsCached();
    assert.equal(calls(), 1, 'nothing changed: the last answer stands');
    fs.writeFileSync(reg, JSON.stringify({ pid: 126, sessionId: 'reg-change', kind: 'interactive', status: 'busy', updatedAt: 2 }));
    await data.agentsCached();
    assert.equal(calls(), 1, 'a heartbeat (updatedAt) alone is not a change');
    fs.writeFileSync(reg, JSON.stringify({ pid: 126, sessionId: 'reg-change', kind: 'interactive', status: 'waiting', updatedAt: 3 }));
    await data.agentsCached();
    assert.equal(calls(), 2, 'busy → waiting asks again');
    fs.mkdirSync(path.join(tmp, 'jobs', 'reg-chan'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'jobs', 'reg-chan', 'state.json'), JSON.stringify({ state: 'blocked' }));
    await data.agentsCached();
    assert.equal(calls(), 3, 'a job state asks again');
  } finally {
    process.env.CLAUDE_BIN = saved;
    fs.rmSync(reg, { force: true }); fs.rmSync(path.join(tmp, 'jobs', 'reg-chan'), { recursive: true, force: true });
  }
});

test('liveVersions reads the sessions registry; cliVersion tolerates a missing CLI', async () => {
  fs.mkdirSync(path.join(tmp, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'sessions', '123.json'), JSON.stringify({ pid: 123, sessionId: sid, version: '2.1.290', kind: 'bg' }));
  fs.writeFileSync(path.join(tmp, 'sessions', '123.deadbeef.key'), 'not json');
  assert.deepEqual(await data.liveVersions(), { [sid]: '2.1.290' });
  // an Agent SDK process (CCMy's own conversation) is told apart by its entrypoint
  fs.writeFileSync(path.join(tmp, 'sessions', '124.json'), JSON.stringify({ pid: 124, sessionId: 'sdk-helper', entrypoint: 'sdk-ts', kind: 'interactive' }));
  assert.deepEqual([...await data.sdkLive()], ['sdk-helper']);
  fs.rmSync(path.join(tmp, 'sessions', '124.json'));
  // a turn that ended with background work still running: the registry says "shell" (claude agents still says busy)
  assert.deepEqual([...await data.shellWaits()], []);
  fs.writeFileSync(path.join(tmp, 'sessions', '125.json'), JSON.stringify({ pid: 125, sessionId: 'waits-on-monitor', kind: 'bg', status: 'shell' }));
  assert.deepEqual([...await data.shellWaits()], ['waits-on-monitor']);
  fs.rmSync(path.join(tmp, 'sessions', '125.json'));
  assert.equal(await data.cliVersion(), null); // CLAUDE_BIN=/bin/false
  assert.equal((await data.respawnAll()).ok, false);
});

test('createMemory writes a templated file + index line and refuses duplicates', async () => {
  const r = await data.createMemory({ projectDir: '-tmp-b', name: ' Deploy Order ', type: 'project', description: 'deploy\nin order' });
  assert.equal(path.basename(r.file), 'deploy-order.md');
  assert.match(r.text, /^---\nname: deploy-order\ndescription: deploy in order\nmetadata:\n  type: project\n  createdBy: claude-code-manager\n---\n/);
  assert.match(r.text, /\*\*Why:\*\*/);
  assert.match(fs.readFileSync(path.join(projB, 'memory', 'MEMORY.md'), 'utf8'), /- \[deploy-order\]\(deploy-order\.md\) — deploy in order\n$/);
  await assert.rejects(data.createMemory({ projectDir: '-tmp-b', name: 'deploy-order', type: 'project' }), /이미 있습니다/);
  await assert.rejects(data.createMemory({ projectDir: '-tmp-b', name: 'x', type: 'random' }));
  await assert.rejects(data.createMemory({ projectDir: '../x', name: 'x', type: 'user' }));
  const mem = await data.listMemory();
  assert.ok(mem.some((m) => m.name === 'deploy-order' && m.type === 'project'));
});

test('chat input queue: async iteration drains pushes and ends cleanly', async () => {
  const chat = require('../src/chat');
  const q = chat._queue();
  const seen = [];
  const consumer = (async () => { for await (const m of q) seen.push(m.message.content); })();
  q.push(chat._userMsg('one'));
  await new Promise((r) => setTimeout(r, 10));
  q.push(chat._userMsg('two')); q.push(chat._userMsg('three'));
  await new Promise((r) => setTimeout(r, 10));
  q.end();
  await consumer;
  assert.deepEqual(seen, ['one', 'two', 'three']);
  assert.deepEqual(chat._userMsg('x'), { type: 'user', message: { role: 'user', content: 'x' }, parent_tool_use_id: null });
  assert.deepEqual(chat.list(), []);
  assert.throws(() => chat.send('nope', 'x'));
});

test('chat: SDK/CLI version drift is detected on the patch number', () => {
  const chat = require('../src/chat');
  assert.match(chat.SDK_VERSION, /^\d+\.\d+\.\d+$/);
  const n = chat.SDK_VERSION.split('.').pop();
  assert.equal(chat.versionWarning(`2.1.${n}`), null);
  assert.match(chat.versionWarning(`2.1.${Number(n) + 1}`) || '', /버전이 다릅니다/);
  assert.equal(chat.versionWarning(undefined), null);
});

test('readTailTitle picks up permission mode, PR link, last model and context size', async () => {
  const f = path.join(projA, 'tail-test.jsonl');
  fs.writeFileSync(f,
    line({ type: 'custom-title', customTitle: 't' }) +
    line({ type: 'permission-mode', permissionMode: 'auto' }) +
    line({ type: 'pr-link', prNumber: 26, prUrl: 'https://git.example/x/-/merge_requests/26', prRepository: 'x' }) +
    line({ type: 'assistant', timestamp: '2026-10-13T06:45:01.903Z', gitBranch: 'main', message: { model: 'claude-opus-5-5', usage: { input_tokens: 2, cache_read_input_tokens: 623027, cache_creation_input_tokens: 2399 } } }) +
    line({ type: 'assistant', isSidechain: true, timestamp: '2026-10-13T07:00:00.000Z', message: { model: 'claude-opus-5-5' } }) +
    line({ type: 'assistant', message: { model: '<synthetic>', usage: {} } }) + // an error note Claude Code wrote, not an answer
    line({ type: 'system', subtype: 'away_summary', timestamp: '2026-10-13T06:48:08.047Z', content: 'recap' }) +
    line({ type: 'system', subtype: 'turn_duration', durationMs: 1 }));
  const t = await data.readTailTitle(f);
  { const g = f + '-r.jsonl'; fs.writeFileSync(g, ['/a', '/b'].map((d) => JSON.stringify({ type: 'relocated', relocatedCwd: d })).join('\n')); assert.equal((await data.readTailTitle(g)).relocated, '/b'); } // /cd: the last folder it moved to
  { const g = f + '-c.jsonl', say = (ts, o) => JSON.stringify({ type: 'user', timestamp: ts, message: { role: 'user', content: 'x' }, ...o }) + '\n', at = async (...l) => { fs.writeFileSync(g, l.join('')); return new Date((await data.readTailTitle(g)).lastTs).toISOString().slice(11, 16); }; // its own compaction while idle is not activity
    assert.equal(await at(say('2026-10-13T07:00:00.000Z'), say('2026-10-13T07:55:00.000Z', { isCompactSummary: true })), '07:00');
    assert.equal(await at(say('2026-10-13T07:00:00.000Z'), say('2026-10-13T07:55:00.000Z', { isCompactSummary: true }), JSON.stringify({ type: 'api-request-blob', x: 'y'.repeat(200000) }) + '\n'), '07:00'); }
  assert.deepEqual([t.customTitle, t.permissionMode, t.pr.number, t.lastModel, t.lastContext, t.gitBranch], ['t', 'auto', 26, 'claude-opus-5-5', 625428, 'main']);
  assert.equal(t.lastTs, Date.parse('2026-10-13T06:45:01.903Z')); // sidechain and system records don't count
  assert.equal(await data.gitInfo('/nonexistent/dir'), null);
  { // ahead / behind of the upstream: one commit only here, one only there
    const { execFileSync } = require('child_process');
    const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' });
    const up = path.join(tmp, 'git-up'), dn = path.join(tmp, 'git-dn');
    fs.mkdirSync(up); git(up, 'init', '-q'); git(up, 'commit', '-q', '--allow-empty', '-m', 'a');
    git(tmp, 'clone', '-q', up, dn);
    git(dn, 'commit', '-q', '--allow-empty', '-m', 'b'); git(up, 'commit', '-q', '--allow-empty', '-m', 'c'); git(dn, 'fetch', '-q');
    const g = await data.gitInfo(dn);
    assert.deepEqual([g.ahead, g.behind, g.dirty], [1, 1, false]);
    assert.deepEqual([(await data.gitInfo(up)).ahead, (await data.gitInfo(up)).behind], [0, 0]); // no upstream
  }
  const u = await data.usage(); // depends on the machine's caches; just the shape
  assert.ok(u === null || (typeof u.fiveHour.pct === 'number' && Array.isArray(u.scoped)));
});

test('user turns count image blocks', async () => {
  const sid3 = '33333333-aaaa-bbbb-cccc-000000000000';
  fs.writeFileSync(path.join(projA, `${sid3}.jsonl`),
    line({ type: 'user', timestamp: '2026-10-08T01:00:00.000Z', message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }, { type: 'text', text: 'what color?' }] } }) +
    line({ type: 'user', timestamp: '2026-10-08T01:00:01.000Z', message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }] } }));
  const t = await data.transcript(sid3);
  assert.deepEqual(t.turns.map((x) => [x.role, x.text, x.images]), [['user', 'what color?', 1], ['user', '', 1]]);
  const chat = require('../src/chat');
  const m = chat._userMsg('hi', [{ type: 'image/png', data: 'AAAA' }]);
  assert.deepEqual(m.message.content, [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }, { type: 'text', text: 'hi' }]);
  assert.equal(chat._userMsg('plain').message.content, 'plain');
});

test('env() drops a parent Claude Code session\'s markers but keeps everything else', () => {
  const saved = { ...process.env };
  Object.assign(process.env, { CLAUDE_CODE_CHILD_SESSION: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_CODE_MESSAGING_TOKEN: 't', CLAUDECODE: '1', CLAUDE_PID: '1', CLAUDE_EFFORT: 'high', CLAUDE_CONFIG_DIR: '/keep', MY_VAR: 'keep' });
  const e = data.env();
  const pathKey = Object.keys(e).find((k) => k.toUpperCase() === 'PATH');
  for (const k of ['CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDECODE', 'CLAUDE_PID', 'CLAUDE_EFFORT']) assert.equal(k in e, false, k);
  assert.equal(e.CLAUDE_CONFIG_DIR, '/keep'); assert.equal(e.MY_VAR, 'keep'); assert.ok(e[pathKey].split(path.delimiter).includes(path.join(os.homedir(), '.local', 'bin')));
  assert.deepEqual(Object.keys(e).filter((k) => k.toUpperCase() === 'PATH'), [pathKey]); // exactly one PATH-like key
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

test('parseFrontmatter and copyMemory handle CRLF files', async () => {
  const crlf = '---\r\nname: win\r\ndescription: crlf hook\r\nmetadata:\r\n  type: project\r\n---\r\n\r\nbody\r\n';
  const { meta, body } = data.parseFrontmatter(crlf);
  assert.deepEqual(meta, { name: 'win', description: 'crlf hook', type: 'project' });
  assert.equal(body, 'body\r\n');
  const src = path.join(projA, 'memory', 'win.md');
  fs.writeFileSync(src, crlf);
  fs.writeFileSync(path.join(projB, 'memory', 'MEMORY.md'), '- [other](other.md) — x\r\n'); // CRLF index tolerated
  const r = await data.copyMemory({ src, destProjectDir: '-tmp-b' });
  const text = fs.readFileSync(r.dest, 'utf8');
  assert.equal(text, '---\r\nname: win\r\ndescription: crlf hook\r\nmetadata:\r\n  copiedFrom: -tmp-a/memory/win.md\r\n  type: project\r\n---\r\n\r\nbody\r\n');
  assert.equal(data.parseFrontmatter(text).meta.copiedFrom, '-tmp-a/memory/win.md');
  assert.equal(fs.readFileSync(path.join(projB, 'memory', 'MEMORY.md'), 'utf8'), '- [other](other.md) — x\n- [win](win.md) — crlf hook\n');
});

// an empty home and PATH, in its own process: where Claude Code is looked for is fixed when data.js loads
test('no Claude Code on this PC: said in words, not as "spawn claude ENOENT"', { skip: process.platform === 'win32' || ['/opt/homebrew/bin/claude', '/usr/local/bin/claude', '/usr/bin/claude'].some((f) => fs.existsSync(f)) }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'no-claude-')), env = { HOME: home, PATH: '/usr/bin:/bin' };
  const ask = () => JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', `const d=require(${JSON.stringify(path.join(__dirname, '..', 'src', 'data.js'))});d.newSession({cwd:'/tmp',name:'x'}).then((r)=>console.log(JSON.stringify([d.hasClaude(),r.ok,r.output===d.NO_CLAUDE])))`], { env, encoding: 'utf8' }));
  try {
    assert.deepEqual(ask(), [false, false, true]);
    fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true }); fs.writeFileSync(path.join(home, '.local', 'bin', 'claude'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    assert.deepEqual(ask(), [true, false, false]);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
test('findClaude honors CLAUDE_BIN', () => {
  assert.equal(data.findClaude(), '/bin/false');
  const saved = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = 'custom-claude'; assert.equal(data.findClaude(), 'custom-claude');
  delete process.env.CLAUDE_BIN; assert.equal(typeof data.findClaude(), 'string'); // resolved binary or bare 'claude'
  process.env.CLAUDE_BIN = saved;
});

test('searchTranscripts: Node fallback (no grep) agrees with the grep path', async () => {
  const sid4 = '44444444-aaaa-bbbb-cccc-000000000000';
  fs.writeFileSync(path.join(projA, `${sid4}.jsonl`),
    line({ type: 'user', timestamp: '2026-10-09T01:00:00.000Z', message: { role: 'user', content: 'a ZebraQuux appears' } }) +
    line({ type: 'assistant', timestamp: '2026-10-09T01:00:01.000Z', message: { model: 'm', content: [{ type: 'text', text: 'nothing' }] } }));
  const key = (h) => h.map((x) => [x.sessionId, x.i, x.role]);
  const viaNode = await data.searchTranscripts('zebraquux', { grep: false });
  assert.deepEqual(key(viaNode), [[sid4, 0, 'user']]);
  assert.match(viaNode[0].snippet, /ZebraQuux/);
  assert.deepEqual(await data.searchTranscripts('no-such-needle-xyz', { grep: false }), []);
  assert.deepEqual(key(await data.searchTranscripts('zebraquux')), key(viaNode)); // platform default (grep, or Node on Windows)
});

test('readTailTitle follows a /background hand-off (continued-in) until the old session talks again', async () => {
  const f = path.join(tmp, 'continued.jsonl'), next = 'f61e518f-df9e-4033-96d5-d4bfb97b0608';
  fs.writeFileSync(f, line({ type: 'user', timestamp: '2026-10-18T00:00:00.000Z', message: { content: 'hi' } }) + line({ type: 'continued-in', continuedInSessionId: next }) + line({ type: 'cost-state' }));
  assert.equal((await data.readTailTitle(f)).continuedIn, next);
  fs.appendFileSync(f, line({ type: 'user', timestamp: '2026-10-18T00:01:00.000Z', message: { content: 'resumed here' } }));
  assert.equal((await data.readTailTitle(f)).continuedIn, undefined);
});

test('readTailTitle: lastReply is the first line of Claude\'s last answer, voided by a new prompt (not by tool results)', async () => {
  const f = path.join(tmp, 'reply.jsonl');
  const say = (text, extra = {}) => line({ type: 'assistant', timestamp: '2026-12-05T00:00:00.000Z', ...extra, message: { model: 'm', content: [{ type: 'text', text }] } });
  const tool = line({ type: 'assistant', message: { model: 'm', content: [{ type: 'tool_use', name: 'Bash', input: {} }] } }) + line({ type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } });
  fs.writeFileSync(f, say('old answer') + line({ type: 'user', message: { content: 'next task' } }) + tool + say('\n## **알림 본문** 고침\n\n세부') + say('sub agent', { isSidechain: true }));
  assert.equal((await data.readTailTitle(f)).lastReply, '알림 본문 고침');
  fs.appendFileSync(f, line({ type: 'user', message: { content: 'another' } }) + tool);
  assert.equal((await data.readTailTitle(f)).lastReply, undefined); // the answer before the new prompt is about older work
});

test('noteBody: job text only when the record is newer than the work and the session runs in the background', () => {
  const { noteBody } = require('../src/renderer/notebody.js');
  const since = Date.parse('2026-12-05T10:00:00Z'), job = (at, o = {}) => ({ updatedAt: at, detail: 'job detail', ...o });
  const fresh = job('2026-12-05T10:05:00Z'), stale = job('2026-12-01T19:33:00Z');
  assert.equal(noteBody({ kind: 'background', job: fresh, lastReply: 'reply' }, since), 'job detail');
  assert.equal(noteBody({ kind: 'background', job: job('2026-12-05T10:05:00Z', { needs: 'question?' }) }, since), 'question?');
  assert.equal(noteBody({ kind: 'background', job: stale, lastReply: 'reply' }, since), 'reply'); // older than the work
  assert.equal(noteBody({ kind: 'interactive', job: fresh, lastReply: 'reply' }, since), 'reply'); // a terminal session's record is not kept up
  assert.equal(noteBody({ kind: 'interactive', job: stale }, since), '세션이 작업을 마쳤습니다');
  assert.equal(noteBody({ kind: 'interactive' }, undefined, '세션이 입력을 기다립니다'), '세션이 입력을 기다립니다');
  assert.equal(noteBody({ kind: 'background', job: stale }, undefined), 'job detail'); // start unknown (waiting since before CCM started): as before
});

test('endSession: ends a terminal session\'s process only when its sessions/<pid>.json and start time match', { skip: process.platform === 'win32' }, async () => {
  const { spawn, execFileSync } = require('child_process');
  const sid = '5e55f0e1-0000-4000-8000-00000000abcd', dir = path.join(tmp, 'sessions');
  fs.mkdirSync(dir, { recursive: true });
  const run = () => { const p = spawn('sleep', ['30']); return { p, gone: new Promise((r) => p.on('exit', r)), start: execFileSync('ps', ['-o', 'lstart=', '-p', String(p.pid)], { env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }).toString().trim() }; };
  const put = (x, o) => fs.writeFileSync(path.join(dir, `${x.p.pid}.json`), JSON.stringify({ pid: x.p.pid, sessionId: sid, kind: 'interactive', procStart: x.start, ...o }));
  const alive = (x) => { try { process.kill(x.p.pid, 0); return true; } catch { return false; } };
  const a = run(); put(a, { procStart: 'Mon Jan  1 00:00:00 2001' }); // pid now someone else's: left alone
  assert.equal((await data.endSession(sid)).ok, false); assert.ok(alive(a));
  put(a, { kind: 'background' }); // a background session: that is claude stop's
  assert.equal((await data.endSession(sid)).ok, false); assert.ok(alive(a));
  put(a);
  assert.deepEqual(await data.endSession(sid), { ok: true }); await a.gone; assert.ok(!alive(a));
  await assert.rejects(data.endSession('../x'), /bad id/);
});

test('profiles: a sibling <config>-<id> dir is a second profile with its own sessions, env and transcripts', async () => {
  const alt = tmp + '-alt', aid = '55555555-aaaa-bbbb-cccc-000000000000';
  fs.mkdirSync(path.join(alt, 'projects', '-tmp-c'), { recursive: true });
  fs.writeFileSync(path.join(alt, 'settings.json'), JSON.stringify({ model: 'OTHER-MODEL', env: {} }));
  fs.writeFileSync(path.join(alt, 'projects', '-tmp-c', `${aid}.jsonl`),
    line({ type: 'user', timestamp: '2026-10-09T00:00:01.000Z', message: { role: 'user', content: 'alt hello' } }) +
    asst('2026-10-09T00:00:02.000Z', { input_tokens: 5, output_tokens: 7 }, [{ type: 'text', text: 'alt reply' }]));
  const ps = data.profiles();
  assert.deepEqual(ps.map((p) => [p.id, p.dir, p.model]), [['default', tmp, null], ['alt', alt, 'OTHER-MODEL']]);
  const L = data.launcher('alt');
  assert.equal(L.env.CLAUDE_CONFIG_DIR, alt);
  assert.equal(data.launcher('default').env.CLAUDE_CONFIG_DIR, tmp); // the test's own CLAUDE_CONFIG_DIR, untouched
  const ss = await data.listSessions();
  const a = ss.find((s) => s.sessionId === aid);
  assert.equal(a.profile, 'alt');
  assert.ok(ss.some((s) => s.profile === 'default'));
  assert.equal(await data.findTranscript(aid), path.join(alt, 'projects', '-tmp-c', `${aid}.jsonl`));
  assert.equal((await data.transcript(aid)).turns.map((t) => t.text).join('|'), 'alt hello|alt reply');
  assert.equal((await data.globalStats({ profile: 'alt' })).sessions, 1);
  assert.ok((await data.globalStats()).sessions >= 2);
  assert.ok((await data.listProjects()).some((p) => p.profile === 'alt' && p.dir === '-tmp-c'));
  const m = await data.createMemory({ projectDir: '-tmp-c', profile: 'alt', name: 'alt-note', type: 'project', description: 'in alt' });
  assert.ok(m.file.startsWith(path.join(alt, 'projects')));
  assert.ok((await data.listMemory()).some((x) => x.file === m.file && x.profile === 'alt'));
  await data.setPinned('55555555', true, 'alt');
  assert.ok(!(await data.readPins()).includes('55555555')); // pins are per profile: the default profile's list is untouched
  assert.equal(JSON.parse(fs.readFileSync(path.join(alt, 'jobs', 'pins.json'), 'utf8'))[0], '55555555');
});

test('daily buckets use the local (KST) calendar day', async () => {
  const f = path.join(projA, 'tz-test.jsonl');
  fs.writeFileSync(f, asst('2026-10-09T15:30:00.000Z', { output_tokens: 1 }, []) + asst('2026-10-09T14:59:00.000Z', { output_tokens: 2 }, [])); // 00:30 KST on the 10th, 23:59 KST on the 9th
  const st = await data.fileStats(f);
  assert.deepEqual(Object.keys(st.days).sort(), ['2026-10-09', '2026-10-10']);
  assert.equal(st.days['2026-10-10'].output, 1);
});

test('scanWorkspace: repos at the root are cards, other dirs are categories with their repos', async () => {
  const root = path.join(tmp, 'ws');
  for (const d of ['solutions/AkashiQ/.git', 'solutions/notes', 'projects/P-Hyundai/.claude', 'claude-code-manager', 'node_modules/x', '.hidden/y']) fs.mkdirSync(path.join(root, d), { recursive: true });
  fs.writeFileSync(path.join(root, 'claude-code-manager', 'package.json'), '{}');
  const w = await data.scanWorkspace(root);
  assert.deepEqual(w.entries.map((e) => [e.name, e.kind, (e.children || []).map((k) => `${k.name}:${k.kind}`).join(',')]),
    [['claude-code-manager', 'repo', ''], ['projects', 'dir', 'P-Hyundai:repo'], ['solutions', 'dir', 'AkashiQ:repo,notes:dir']]);
});

test('renderer scripts share one global scope: no top-level name is declared twice (a clash silently drops the later script)', () => {
  const dir = path.join(__dirname, '..', 'src', 'renderer'), seen = new Map();
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'mdansi.js' && x !== 'webview-preload.js')) { // mdansi is an IIFE
    for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^(?:const|let|function|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      assert.ok(!seen.has(m[1]), `${m[1]} declared in both ${seen.get(m[1])} and ${f}`);
      seen.set(m[1], f);
    }
  }
});

test('renderer: no mid-line // comment swallows the handlers after it (tabs lost onclick/data-tip this way once)', () => {
  const dir = path.join(__dirname, '..', 'src', 'renderer');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((line, i) => {
      assert.ok(!/\/\/.*\b(?:on[a-z]+|'data-[a-z]+')\s*:\s*[`'"(]/.test(line), `${f}:${i + 1} has a handler after a // comment`);
    });
  }
});

test('usage: own fetch when the Claude Code cache is missing/stale', async () => {
  const cj = path.join(tmp, 'dot-claude.json'), cred = path.join(tmp, '.credentials.json'), sl = path.join(tmp, 'statusline_cache.json');
  const body = { five_hour: { utilization: 10, resets_at: 'r1' }, seven_day: { utilization: 20, resets_at: 'r2' }, limits: [{ scope: { model: { display_name: 'Fable' } }, percent: 78, kind: 'weekly', is_active: true }] };
  const cc = (ms, pct) => fs.writeFileSync(cj, JSON.stringify({ cachedUsageUtilization: { fetchedAtMs: ms, utilization: { five_hour: { utilization: pct }, seven_day: { utilization: pct } } } }));
  const creds = (exp) => fs.writeFileSync(cred, JSON.stringify({ claudeAiOauth: { accessToken: 'tok', expiresAt: exp } }));
  let calls = 0, fail = false;
  const fileCred = async () => { try { return JSON.parse(fs.readFileSync(cred, 'utf8')).claudeAiOauth; } catch { return null; } }; // the file only: keep the machine's Keychain out of the test
  const reset = () => { calls = 0; fail = false; data.setCredReader(fileCred); data.setUsageFetcher(async (t) => { calls++; assert.equal(t, 'tok'); if (fail) throw new Error('429'); return body; }); };
  const rm = (f) => fs.rmSync(f, { force: true });

  reset(); rm(cj); rm(cred); rm(sl);
  assert.equal(await data.usage(), null); assert.equal(calls, 0); // no credentials → no fetch

  reset(); cc(Date.now(), 5); creds(Date.now() + 3600e3);
  assert.equal((await data.usage()).fiveHour.pct, 5); assert.equal(calls, 0); // fresh CC cache wins

  reset(); cc(Date.now() - 10 * 60e3, 5);
  let u = await data.usage();
  assert.equal(calls, 1); assert.equal(u.fiveHour.pct, 10); assert.deepEqual(u.scoped.map((s) => [s.name, s.pct]), [['Fable', 78]]);
  await data.usage(); assert.equal(calls, 1); // own result cached

  reset(); creds(Date.now() - 1000); // expired token
  u = await data.usage(); assert.equal(calls, 0); assert.equal(u.fiveHour.pct, 5); // stale CC cache
  assert.match(u.fallback, /만료/); // …and the strip can say why the figure is a fallback

  reset(); creds(Date.now() + 3600e3); fail = true; rm(cj);
  fs.writeFileSync(sl, JSON.stringify({ five_hour: { utilization: 33 }, seven_day: { utilization: 44 } }));
  u = await data.usage(); assert.equal(calls, 1); assert.equal(u.fiveHour.pct, 33); assert.equal(u.source, 'statusline'); // error → statusline fallback

  // the newer cache wins when nothing is fresh: a 2-day-old CC cache loses to a status-line cache from 10 minutes ago, and vice versa
  reset(); rm(cred); cc(Date.now() - 2 * 86400e3, 5);
  fs.writeFileSync(sl, JSON.stringify({ cached_at: new Date(Date.now() - 10 * 60e3).toISOString(), five_hour: { utilization: 33 }, seven_day: { utilization: 44 } }));
  u = await data.usage(); assert.equal(calls, 0); assert.equal(u.fiveHour.pct, 33);
  cc(Date.now() - 6 * 60e3, 7); u = await data.usage(); assert.equal(u.fiveHour.pct, 7); assert.equal(u.source, 'claude-code');

  // macOS: no credentials file, the credential comes from the Keychain reader → own fetch
  reset(); rm(cred); data.setCredReader(async () => ({ accessToken: 'tok', expiresAt: Date.now() + 3600e3 }));
  u = await data.usage(); assert.equal(calls, 1); assert.equal(u.fiveHour.pct, 10); assert.equal(u.source, 'app');
  await data.usage(); assert.equal(calls, 1); // backoff: no second request
  rm(sl); rm(cred); data.setUsageFetcher(null);
});

test('renderTabs (every refresh runs it) keeps one waiting frame: frames stop while the display is off, and queued ones held gigabytes', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
  const body = src.slice(src.indexOf('\nfunction renderTabs()'), src.indexOf('\nlet tgInk'));
  assert.equal(body.match(/requestAnimationFrame\(/g).length, 1); assert.match(body, /cancelAnimationFrame\(renderTabs\.raf\);[^\n]*\n\s*renderTabs\.raf = requestAnimationFrame\(/);
});

test('agy: reading its index touches the -shm file, which must not count as a change (read → notice → read ran for ever)', () => {
  const { changed } = require('../src/agy');
  for (const n of ['conversation_summaries.db', 'conversation_summaries.db-wal', 'jetbox_summaries_proto.pb']) assert.equal(changed(n), true, n);
  assert.equal(changed('conversation_summaries.db-shm'), false); assert.equal(changed(null), false);
});

test('streamLines: one buffer for the whole file gives every line once, also longer than it and cut mid-character, and stops before a half line', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-lines-')), 'a.jsonl');
  const lines = ['첫 줄', '', '가'.repeat(400000), 'x'.repeat(256 * 1024 - 1), ...Array.from({ length: 3000 }, (_, i) => `한글 ${i} ${'나'.repeat(i % 97)}`)];
  fs.writeFileSync(f, lines.join('\n') + '\n반쪽'); // the last one still being written
  const got = []; const end = await data.streamLines(f, 0, (l) => got.push(l));
  assert.deepEqual(got, lines); assert.equal(end, Buffer.byteLength(lines.join('\n') + '\n'));
  fs.appendFileSync(f, ' 마저\n'); const more = []; assert.equal(await data.streamLines(f, end, (l) => more.push(l)), fs.statSync(f).size);
  assert.deepEqual(more, ['반쪽 마저']);
});

test('the terminal GPU addon is the pinned version whose internals app.js gpuDraw corrects', () => { // another version: check dim text on a see-through terminal again
  const at = require.resolve('@xterm/addon-webgl'), code = fs.readFileSync(at, 'utf8');
  assert.equal(require('../package.json').dependencies['@xterm/addon-webgl'], '0.18.0');
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(at), '..', 'package.json'), 'utf8')).version, '0.18.0');
  for (const name of ['_renderer', '_rectangleRenderer', '_updateRectangle(', '_gl']) assert.ok(code.includes(name), name);
});

test('repoDiff: what changed in the folder between the request and the answer (CCMy 모드 결과 카드)', async () => {
  const { execFileSync } = require('node:child_process');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-diff-')), now = Date.now(), at = (h) => new Date(now - h * 3600e3);
  const git = (h, ...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { env: { ...process.env, GIT_AUTHOR_DATE: at(h).toISOString(), GIT_COMMITTER_DATE: at(h).toISOString() } });
  const put = (f, t, h) => { fs.writeFileSync(path.join(d, f), t); fs.utimesSync(path.join(d, f), at(h), at(h)); };
  try {
    assert.equal(await data.repoDiff(d, now - 1, now), null); // not a repository
    git(9, 'init', '-q'); put('a.txt', '1\n2\n', 9); put('old.txt', 'x\n', 9); git(9, 'add', '.'); git(9, 'commit', '-qm', 'one');
    put('old.txt', 'left lying before the request\n', 8); put('stale.txt', 'x\n', 8);
    put('a.txt', '1\n3\n--- 4\n', 5); git(5, 'commit', '-qm', 'two', 'a.txt'); put('한글 이름.txt', 'new\nfile', 4);
    const r = await data.repoDiff(d, +at(6), now);
    assert.deepEqual(r.files.map((f) => [f.path, f.add, f.del, !!f.fresh]), [['a.txt', 2, 1, false], ['한글 이름.txt', 2, 0, true]]);
    assert.deepEqual([r.count, r.add, r.del, r.open], [2, 4, 1, 1]);
    git(2, 'add', '.'); git(2, 'commit', '-qm', 'someone later');
    assert.deepEqual((await data.repoDiff(d, +at(6), +at(4))).files.map((f) => f.path), ['a.txt']); // an old answer: only the commits up to it
    assert.equal((await data.repoDiff(d, +at(10), +at(4))).files.length, 2); // no commit before it: from nothing
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
test('일하는 중에 사람이 보낸 글 (queued_command) 은 사용자 차례, 알림 · 서브에이전트 회신은 아님', async () => {
  const q = (prompt, a = {}, d = {}) => JSON.stringify({ type: 'attachment', timestamp: '2026-12-25T01:00:00.000Z', uuid: 'q', attachment: { type: 'queued_command', commandMode: 'prompt', prompt, origin: { kind: 'human' }, ...a }, ...d });
  const lines = [
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: '진행할까요?' }] } }),
    q('잠깐 중지합시다.'),
    q([{ type: 'text', text: '이 화면' }, { type: 'image', source: {} }]),
    q('알림', { commandMode: 'task-notification', origin: { kind: 'task-notification' } }),
    q('회신', { origin: { kind: 'peer' }, isMeta: true }), q('회신', { origin: { kind: 'peer' } }), q('메타', { isMeta: true }), q('메타', {}, { isMeta: true }), q('곁가지', {}, { isSidechain: true }),
    JSON.stringify({ type: 'attachment', attachment: { type: 'skill_listing' } }),
  ];
  const turns = []; for (const l of lines) data.ingestTurn(l, turns);
  assert.deepEqual(turns.slice(1).map((t) => [t.role, t.text, t.images, t.ts]), [['user', '잠깐 중지합시다.', undefined, '2026-12-25T01:00:00.000Z'], ['user', '이 화면', 1, '2026-12-25T01:00:00.000Z']]);
  assert.deepEqual(require('../src/remote').viewItems(turns).map((x) => [x.k, x.text]), [['ai', '진행할까요?'], ['me', '잠깐 중지합시다.'], ['me', '이 화면']]);
  const sid = 'dddddddd-1111-2222-3333-555555555555';
  fs.writeFileSync(path.join(projA, sid + '.jsonl'), lines.join('\n') + '\n');
  const tail = await data.tailTurns(sid);
  assert.deepEqual(tail.slice(1).map((t) => t.text), ['잠깐 중지합시다.', '이 화면']);
  assert.equal(require('../src/remote').lastAsk(tail), null); // 질문에 이미 답함
});
test('testSum: counted only when the output says so', () => {
  assert.deepEqual(data.testSum('ℹ tests 5\nℹ pass 4\nℹ fail 1\n'), { pass: 4, fail: 1 });
  assert.deepEqual(data.testSum('Test Files  1 passed (1)\n     Tests  2 failed | 7 passed (9)\n'), { pass: 7, fail: 2 });
  assert.deepEqual(data.testSum('===== 1 failed, 12 passed in 0.31s ====='), { pass: 12, fail: 1 });
  assert.deepEqual(data.testSum('test result: ok. 3 passed; 0 failed; 0 ignored\ntest result: FAILED. 1 passed; 2 failed;'), { pass: 4, fail: 2 });
  assert.deepEqual(data.testSum('ok  \tx/a\t0.1s\nFAIL\tx/b\t0.2s\nFAIL\n'), { pass: 1, fail: 1, unit: '묶음' });
  assert.equal(data.testSum('command not found'), null);
  const turns = [], line = (x) => data.ingestTurn(JSON.stringify(x), turns);
  line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'cd x && npm test 2>&1 | tail' } }, { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'cat pytest.md' } }] } });
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: '3 passed in 1s' }, { type: 'tool_result', tool_use_id: 't1', content: '# pass 3\n# fail 0' }] } });
  assert.deepEqual(turns.filter((t) => t.role === 'result').map((t) => t.test?.pass), [undefined, 3]);
});

test('fileStats arts: artifacts the session wrote (frame-link · Artifact · MCP results), not the ones it listed or read', async () => {
  const f = path.join(tmp, 'arts.jsonl'), line = (o) => JSON.stringify(o) + '\n', at = (n) => `https://claude.ai/artifact/${n}`;
  const use = (id, name) => line({ type: 'assistant', message: { model: 'm', content: [{ type: 'tool_use', id, name, input: {} }] } });
  const res = (id, text, more = {}, err) => line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: err, content: [{ type: 'text', text }] }] }, ...more });
  const P = 'mcp__claude-artifacts__publish_files';
  fs.writeFileSync(f, line({ type: 'frame-link', frameUrl: at('A'), title: '첫째', path: '/x', artifactCount: 1 }) + line({ type: 'frame-link', artifactCount: 1 })
    + use('t1', 'mcp__claude-artifacts__list_artifacts') + res('t1', JSON.stringify({ artifacts: [{ title: '남의 것', url: at('X') }] }))
    + use('t2', 'Artifact') + res('t2', '', { toolUseResult: { url: at('Y'), title: '읽기만' } })
    + use('t3', P) + res('t3', '{"title":"거절","url":"' + at('Z') + '"}', {}, true)
    + use('t4', P) + res('t4', '{"title":"나쁜 주소","url":"https://evil.example/artifact/A"}') + use('t5', P));
  assert.deepEqual((await data.fileStats(f)).arts, [{ url: at('A'), title: '첫째' }]);
  fs.appendFileSync(f, res('t5', '{"seq":1,"title":"따옴표 \\"둘째\\"","url":"' + at('B') + '"}When you tell the user') // the call was read in the scan before
    + use('t6', 'Artifact') + res('t6', '', { toolUseResult: { url: at('A'), path: '/x', title: '첫째 고침' } }));
  assert.deepEqual((await data.fileStats(f)).arts, [{ url: at('B'), title: '따옴표 "둘째"' }, { url: at('A'), title: '첫째 고침' }]);
});
