'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const usage = require('../src/appusage');
const remote = require('../src/remote');

test('remote: sync uploads sessions, types commands only into live bg sessions, reports results next sync', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-'));
  const file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' }));
  usage.setFile(file);
  const calls = [];
  let commands = [{ id: 1, session: 'aaaa1111', body: '테스트 돌려줘' }, { id: 2, session: 'bbbb2222', body: 'x' }, { id: 3, session: 'cccc3333', body: 'y' }];
  remote.setFetcher(async (url, opt) => {
    calls.push({ url, auth: opt.headers.authorization, body: JSON.parse(opt.body) });
    const c = commands; commands = [];
    return { ok: true, status: 200, json: async () => ({ commands: url.endsWith('/ccm/sync') ? c : [] }) };
  });
  const sent = [];
  const sessions = [
    { id: 'aaaa1111', name: 'A', cwd: '/Users/me/work/repo-a', state: 'idle', canSend: true, profile: undefined, branch: 'feat/x', since: 1700000000000 },
    { id: 'bbbb2222', name: 'B', cwd: '/x/b', state: 'idle', canSend: false },
  ];
  remote.setEnabled(true, { snapshot: async () => sessions, send: async (r) => { sent.push(r); }, mac: async () => ({ host: 'mbp', usage: { fiveHour: { pct: 42 } } }) });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const first = calls.shift();
  assert.equal(first.url, 'http://qm.test/ccm/sync');
  assert.equal(first.auth, 'Bearer qmo_x');
  assert.equal(first.body.sessions[0].folder, 'repo-a');
  assert.equal(first.body.sessions[0].branch, 'feat/x');
  assert.equal(first.body.sessions[0].since, 1700000000000);
  assert.equal(first.body.sessions[0].cwd, undefined); // 전체 경로는 올리지 않는다
  assert.deepEqual(first.body.mac, { host: 'mbp', usage: { fiveHour: { pct: 42 } } });
  assert.deepEqual(sent, [{ short: 'aaaa1111', cwd: '/Users/me/work/repo-a', text: '테스트 돌려줘', profile: undefined }]);

  await remote.tick();
  const second = calls.shift();
  assert.deepEqual(second.body.done.map((d) => [d.id, d.ok]), [[1, true], [2, false], [3, false]]);

  await remote.alert('needs', { id: 'aaaa1111', name: 'A', body: '진행할까요?' });
  assert.deepEqual(calls.shift(), { url: 'http://qm.test/ccm/alert', auth: 'Bearer qmo_x', body: { kind: 'needs', session: 'aaaa1111', name: 'A', body: '진행할까요?' } });

  // 되돌리기 어려운 일은 폰에서 시작하지 않는다 (폰 전용 목록 :: 머지 · push 는 허용, 배포 · 삭제 등은 막음)
  commands = [{ id: 4, session: 'aaaa1111', body: '운영에 배포해줘' }, { id: 5, session: 'aaaa1111', body: 'PR 머지하고 푸시해줘' }];
  sent.length = 0; await remote.tick(); calls.shift();
  assert.deepEqual(sent.map((x) => x.text), ['PR 머지하고 푸시해줘']);
  await remote.tick();
  const third = calls.shift().body.done;
  assert.deepEqual(third.map((d) => [d.id, d.ok]), [[4, false], [5, true]]); assert.match(third[0].note, /폰에서 시킬 수 없습니다/);

  remote.setEnabled(false);
  assert.equal(remote.alert('done', { id: 'aaaa1111' }), null); // 꺼 두면 보내지 않는다
});

test('remote: 켜기 · 끄기 · 새 세션 :: 꺼진 세션만 켜고, 실행 중인 백그라운드만 끄고, 새 세션 첫 지시도 금지 목록', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-'));
  const file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' }));
  usage.setFile(file);
  const calls = [];
  let commands = [
    { id: 1, kind: 'stop', session: 'aaaa1111' }, { id: 2, kind: 'stop', session: 'bbbb2222' },
    { id: 3, kind: 'resume', session: 'bbbb2222' }, { id: 4, kind: 'resume', session: 'aaaa1111' },
    { id: 5, kind: 'start', session: 'aaaa1111', name: '위젯', body: '시안 만들어 줘', handoff: false },
    { id: 6, kind: 'start', session: 'aaaa1111', name: '정리', body: '옛 브랜치 삭제해줘' },
    { id: 7, kind: 'rm', session: 'aaaa1111' },
  ];
  remote.setFetcher(async (url, opt) => {
    calls.push(JSON.parse(opt.body));
    const c = commands; commands = [];
    return { ok: true, status: 200, json: async () => ({ commands: url.endsWith('/ccm/sync') ? c : [] }) };
  });
  const did = [];
  const sessions = [
    { id: 'aaaa1111', name: 'A', cwd: '/x/a', canSend: true, live: true },
    { id: 'bbbb2222', name: 'B', cwd: '/x/b', canSend: false, live: false },
  ];
  remote.setEnabled(true, {
    snapshot: async () => sessions, send: async () => {},
    stop: async (s) => { did.push(['stop', s.id]); return { ok: true }; },
    resume: async (s) => { did.push(['resume', s.id]); return { ok: true }; },
    start: async (o) => { did.push(['start', o.from.id, o.name, o.prompt, o.handoff]); return { ok: true, note: '새 세션 cccc3333' }; },
  });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(calls[0].sessions[1].live, false); // 폰이 꺼짐을 안다
  assert.deepEqual(did, [['stop', 'aaaa1111'], ['resume', 'bbbb2222'], ['start', 'aaaa1111', '위젯', '시안 만들어 줘', false]]);
  await remote.tick();
  const done = calls.at(-1).done;
  assert.deepEqual(done.map((d) => [d.id, d.ok]), [[1, true], [2, false], [3, true], [4, true], [5, true], [6, false], [7, false]]);
  assert.equal(done[3].note, '이미 실행 중입니다');
  assert.match(done[5].note, /폰에서 시킬 수 없습니다/);
  remote.setEnabled(false);
});

test('remote: CCM 탭 세션 (터미널 탭 · 대화 탭) 에도 넣고, Mac 일반 터미널 · 꺼진 세션은 이유를 알린다', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-'));
  const file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' }));
  usage.setFile(file);
  const calls = [];
  let commands = [
    { id: 1, session: 'aaaa1111', body: '탭에 넣어' }, { id: 2, session: 'bbbb2222', body: '터미널' },
    { id: 3, session: 'cccc3333', body: '꺼짐' }, { id: 4, kind: 'stop', session: 'aaaa1111' },
  ];
  remote.setFetcher(async (url, opt) => {
    calls.push(JSON.parse(opt.body));
    const c = commands; commands = [];
    return { ok: true, status: 200, json: async () => ({ commands: url.endsWith('/ccm/sync') ? c : [] }) };
  });
  const tabSent = [], attached = [];
  const sessions = [
    { id: 'aaaa1111', sessionId: 'S-A', name: 'A', live: true, bg: false, canSend: false, tab: 'tab' },
    { id: 'bbbb2222', sessionId: 'S-B', name: 'B', live: true, bg: false, canSend: false, tab: null },
    { id: 'cccc3333', sessionId: 'S-C', name: 'C', live: false, bg: false, canSend: false, tab: null },
  ];
  remote.setEnabled(true, { snapshot: async () => sessions, send: async (r) => attached.push(r), tabSend: async (id, text) => tabSent.push([id, text]), stop: async () => ({ ok: true }) });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const up = calls[0].sessions;
  assert.deepEqual(up.map((x) => [x.canSend, x.outside]), [[true, false], [false, true], [false, false]]); // 폰 :: 탭 세션은 보낼 수 있음, 일반 터미널은 이유
  assert.deepEqual(tabSent, [['S-A', '탭에 넣어']]);
  assert.equal(attached.length, 0);
  await remote.tick();
  const done = calls.at(-1).done;
  assert.deepEqual(done.map((d) => [d.id, d.ok]), [[1, true], [2, false], [3, false], [4, false]]); // 탭 세션은 끄지 않는다 (백그라운드만)
  assert.match(done[1].note, /Mac 일반 터미널/);
  assert.match(done[2].note, /꺼진 세션/);
  remote.setEnabled(false);
});

test('remote view: secrets masked, tool output dropped (ok only), last 10 turns, 1500 chars per turn', () => {
  const { viewItems, mask } = remote;
  for (const s of ['sk-ant-api03-abcdefghijklmnopqrstuv', 'ghp_abcdefghijklmnopqrstuvwxyz12', 'qmo_abcdefghijklmnop', 'AKIAABCDEFGHIJKLMNOP', 'glpat-abcdefghijklmnopqr']) {
    assert.equal(mask(`key ${s} end`), 'key •••• end', s);
  }
  assert.equal(mask('PASSWORD=hunter2hunter2'), 'PASSWORD=••••');
  assert.equal(mask('-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----'), '••••');
  assert.equal(mask('평범한 문장 token 이라는 단어'), '평범한 문장 token 이라는 단어');

  const turns = [];
  for (let i = 0; i < 12; i++) turns.push({ role: 'user', text: `지시 ${i}` }, { role: 'assistant', text: `답 ${i}` });
  turns.push({ role: 'tool', name: 'Bash', text: 'go test ./...\nsecond line' }, { role: 'result', text: 'FAIL: 비밀 출력 sk-ant-xxxxxxxxxxxxxxxxxxxx', isError: true });
  turns.push({ role: 'assistant', text: 'x'.repeat(2000) });
  const v = viewItems(turns);
  assert.equal(v[0].text, '지시 2'); // 끝에서 10번째 지시부터
  assert.equal(v.filter((x) => x.k === 'me').length, 10);
  const tool = v.find((x) => x.k === 'tool');
  assert.deepEqual({ name: tool.name, text: tool.text, ok: tool.ok }, { name: 'Bash', text: 'go test ./...', ok: false });
  assert.ok(!JSON.stringify(v).includes('비밀 출력')); // 도구 출력은 올리지 않음
  assert.equal(v.at(-1).text.length, 1501); // 1500자 + …
});

test('remote view: harness-injected text (task-notification, system-reminder, command records) is not shown as my instruction', () => {
  const v = remote.viewItems([
    { role: 'user', text: '<task-notification>\n<task-id>x</task-id>\n<status>completed</status>\n</task-notification>' },
    { role: 'user', text: '<command-name>/clear</command-name>\n<command-message>clear</command-message>' },
    { role: 'user', text: '<system-reminder>잊지 말 것</system-reminder>\n테스트 돌려줘' },
    { role: 'assistant', text: '돌렸습니다' },
  ]);
  assert.deepEqual(v.map((x) => [x.k, x.text]), [['me', '테스트 돌려줘'], ['ai', '돌렸습니다']]);
});

test('remote forbid: phone list is narrower than CCMy auto-continue (merge · push · PR · release allowed)', () => {
  const { FORBID } = remote;
  const ccmy = require('../src/ccmy').FORBID;
  for (const ok of ['PR 머지해', 'dev 에 merge 해줘', '커밋하고 push 해줘', '푸시해', 'PR 올려줘', '릴리스 노트 써줘']) {
    assert.ok(!FORBID.test(ok), ok);
  }
  for (const no of ['운영 배포해', 'deploy to prod', '브랜치 삭제해', 'rm -rf build', 'git push --force', 'git push -f origin', 'git reset --hard', 'DROP TABLE x', '메일 보내줘', 'Slack 에 올려', '결제해줘', 'Confluence 에 게시해']) {
    assert.ok(FORBID.test(no), no);
    assert.ok(ccmy.test(no), `CCMy 도 막아야 함 :: ${no}`);
  }
  assert.ok(ccmy.test('PR 머지해')); // CCMy 이어서 진행은 그대로 막는다
});
