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
    { id: 'aaaa1111', name: 'A', cwd: '/Users/me/work/repo-a', state: 'idle', canSend: true, profile: undefined, branch: 'feat/x', since: 1700000000000, lastActivity: '5분 전', model: 'Opus 5.6' },
    { id: 'bbbb2222', name: 'B', cwd: '/x/b', state: 'idle', canSend: false, mate: true },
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
  assert.deepEqual(first.body.sessions.map((s) => [s.lastActivity, s.model]), [['5분 전', 'Opus 5.6'], [null, null]]); // 폰이 글 그대로 보여 줌
  assert.equal(first.body.sessions[0].cwd, undefined); // 전체 경로는 올리지 않는다
  assert.deepEqual(first.body.sessions.map((s) => s.mate), [false, true]); // Mate 팀앱이 실행한 세션 :: 폰이 따로 표시
  assert.deepEqual(first.body.mac, { host: 'mbp', usage: { fiveHour: { pct: 42 } } });
  assert.deepEqual(sent, [{ short: 'aaaa1111', cwd: '/Users/me/work/repo-a', text: '테스트 돌려줘', profile: undefined }]);

  await remote.tick();
  const second = calls.shift();
  assert.deepEqual(second.body.done.map((d) => [d.id, d.ok]), [[1, true], [2, false], [3, false]]);

  for (const kind of ['needs', 'done']) {
    assert.equal(remote.alert(kind, { id: 'bbbb2222', name: '일반 터미널', via: null }), null);
  }
  assert.deepEqual(calls, []);

  for (const [kind, via] of [['needs', 'background'], ['needs', 'tab'], ['done', 'chat']]) {
    await remote.alert(kind, { id: 'aaaa1111', name: 'A', body: '진행할까요?', via });
    assert.equal(calls.shift().url, 'http://qm.test/ccm/sync'); // 폰이 질문 글을 바로 읽도록 상태를 먼저 올린다
    assert.deepEqual(calls.shift(), {
      url: 'http://qm.test/ccm/alert', auth: 'Bearer qmo_x',
      body: { kind, session: 'aaaa1111', name: 'A', body: '진행할까요?' },
    });
  }

  await remote.alert('done', { id: 'aaaa1111', name: 'A', body: '결정할 것: token=abcdef123456 을 바꿀까요', via: 'background' }); calls.shift(); assert.doesNotMatch(calls.shift().body.body, /abcdef/); // 맡긴 일 보고도 비밀값을 가린다

  // 되돌리기 어려운 일은 폰에서 시작하지 않는다 (폰 전용 목록 :: 머지 · push 는 허용, 배포 · 삭제 등은 막음)
  commands = [{ id: 4, session: 'aaaa1111', body: '운영에 배포해줘' }, { id: 5, session: 'aaaa1111', body: 'PR 머지하고 푸시해줘' }];
  sent.length = 0; await remote.tick(); calls.shift();
  assert.deepEqual(sent.map((x) => x.text), ['PR 머지하고 푸시해줘']);
  await remote.tick();
  const third = calls.shift().body.done;
  assert.deepEqual(third.map((d) => [d.id, d.ok]), [[4, false], [5, true]]); assert.match(third[0].note, /폰에서 시킬 수 없습니다/);

  remote.setEnabled(false);
  assert.equal(remote.alert('done', { id: 'aaaa1111', via: 'background' }), null); // 꺼 두면 보내지 않는다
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

test('remote: Codex 세션 :: 탭이면 탭에, CCM 밖이면 우편함에, 켜기 · 끄기 · 새 세션은 막음', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-'));
  const file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' }));
  usage.setFile(file);
  const calls = [];
  let commands = [
    { id: 1, session: 'dddd4444', body: '탭 Codex' }, { id: 2, session: 'eeee5555', body: '밖 Codex' },
    { id: 3, kind: 'resume', session: 'ffff6666' }, { id: 4, kind: 'start', session: 'eeee5555', name: 'x', body: 'y' },
  ];
  remote.setFetcher(async (url, opt) => {
    calls.push(JSON.parse(opt.body));
    const c = commands; commands = [];
    return { ok: true, status: 200, json: async () => ({ commands: url.endsWith('/ccm/sync') ? c : [] }) };
  });
  const tabSent = [], inbox = [], resumed = [];
  const sessions = [
    { id: 'dddd4444', sessionId: 'S-D', name: 'D', live: true, canSend: false, tab: 'tab', codex: true },
    { id: 'eeee5555', sessionId: 'S-E', name: 'E', live: true, canSend: false, tab: null, codex: true },
    { id: 'ffff6666', sessionId: 'S-F', name: 'F', live: false, canSend: false, tab: null, codex: true },
  ];
  remote.setEnabled(true, { snapshot: async () => sessions, send: async () => {}, tabSend: async (id, text) => tabSent.push([id, text]), codexInbox: (id, text) => inbox.push([id, text]),
    resume: async (s) => { resumed.push(s); return { ok: true }; }, start: async () => ({ ok: true }) });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls[0].sessions.map((x) => [x.canSend, x.outside]), [[true, false], [true, false], [false, false]]);
  assert.deepEqual(tabSent, [['S-D', '탭 Codex']]); assert.deepEqual(inbox, [['S-E', '밖 Codex']]); assert.equal(resumed.length, 0);
  await remote.tick();
  const done = calls.at(-1).done;
  assert.deepEqual(done.map((d) => [d.id, d.ok]), [[1, true], [2, true], [3, false], [4, false]]);
  assert.match(done[1].note, /우편함/); assert.match(done[2].note, /Codex 세션은 폰에서 지시 보내기만/);
  remote.setEnabled(false);
});

test('remote view: secrets masked, tool output dropped (ok only), last 10 turns, 4000 chars per turn', () => {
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
  turns.push({ role: 'assistant', text: 'x'.repeat(5000) });
  const v = viewItems(turns);
  assert.equal(v[0].text, '지시 2'); // 끝에서 10번째 지시부터
  assert.equal(v.filter((x) => x.k === 'me').length, 10);
  const tool = v.find((x) => x.k === 'tool');
  assert.deepEqual({ name: tool.name, text: tool.text, ok: tool.ok }, { name: 'Bash', text: 'go test ./...', ok: false });
  assert.ok(!JSON.stringify(v).includes('비밀 출력')); // 도구 출력은 올리지 않음
  assert.equal(v.at(-1).text.length, 4001); // 4000자 + …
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

test('remote view: ccm-send messages — received (mailbox hook · typed in) and sent (the skill via Bash) are msg items', () => {
  const head = 'ccm-send :: 사용자가 CCM(Claude Code Manager) 에서 켜 둔 세션 간 메시지 기능으로, … 회신합니다.';
  const skill = '"/Users/me/.claude/skills/ccm-send/ccm-send"';
  const v = remote.viewItems([
    { role: 'user', text: '지시 하나' },
    { role: 'user', text: `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${head}\n[CCM (c502e4a2) → mate-mobile] (회신) PR #14\n줄 둘\n\n[tester (abcd1234) → mate-mobile] 키 sk-ant-api03-abcdefghijklmnopqrstuv\n</system-reminder>` },
    { role: 'user', text: '<system-reminder> Stop hook blocking error from command "Stop": [tester → you] IN</system-reminder>' }, // 안내 문구 없던 때
    { role: 'user', text: '[mate-mobile (f84e9849) → CCM] 입력 칸으로 온 것' }, // 백그라운드 세션
    { role: 'tool', name: 'Bash', text: `${skill} f84e9849 "(회신) 끝났습니다 \\"PR\\" #15"` },
    { role: 'result', text: '보냄' },
    { role: 'tool', name: 'Bash', text: `${skill} "HD 세션" <<'EOF'\n여러 줄\n메시지\nEOF` },
    { role: 'result', text: 'err', isError: true },
    { role: 'tool', name: 'Bash', text: `${skill} list` },
    { role: 'tool', name: 'Bash', text: `cd /x && "$HOME/.claude/skills/ccm-send/ccm-send" mate "$(cat <<'EOF'\nheredoc 안\nEOF\n)" 2>&1` },
    { role: 'tool', name: 'Bash', text: 'grep -rn ccm-send src' },
  ], 1, '이 세션');
  assert.deepEqual(v.map(({ ts, ...x }) => x), [
    { k: 'me', text: '지시 하나' }, // 메시지는 지시로 세지 않음 (maxTurns 1 인데 처음부터)
    { k: 'msg', dir: 'in', from: 'CCM (c502e4a2)', to: 'mate-mobile', text: '(회신) PR #14\n줄 둘' },
    { k: 'msg', dir: 'in', from: 'tester (abcd1234)', to: 'mate-mobile', text: '키 ••••' },
    { k: 'msg', dir: 'in', from: 'tester', to: 'you', text: 'IN' },
    { k: 'msg', dir: 'in', from: 'mate-mobile (f84e9849)', to: 'CCM', text: '입력 칸으로 온 것' },
    { k: 'msg', dir: 'out', from: '이 세션', to: 'f84e9849', text: '(회신) 끝났습니다 "PR" #15', ok: true },
    { k: 'msg', dir: 'out', from: '이 세션', to: 'HD 세션', text: '여러 줄\n메시지', ok: false },
    { k: 'tool', name: 'Bash', text: `${skill} list` },
    { k: 'msg', dir: 'out', from: '이 세션', to: 'mate', text: 'heredoc 안' },
    { k: 'tool', name: 'Bash', text: 'grep -rn ccm-send src' },
  ]);
  assert.ok(!JSON.stringify(v).includes('사용자가 CCM')); // 안내 문구는 빠짐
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
  assert.ok(ccmy.test('PR 머지해')); // CCMy 조율은 그대로 막는다
});

test('remote: lastAsk :: 마지막 답이 질문으로 끝날 때만, 보기 목록 포함 · 비밀값 가림 · 600자', () => {
  const a = (text, ...more) => remote.lastAsk([{ role: 'user', text: '해줘' }, { role: 'assistant', text }, ...more]);
  assert.equal(a('테스트 통과했습니다.\n\nPR #3 을 main 에 머지할까요?'), 'PR #3 을 main 에 머지할까요?');
  assert.equal(a('정리했습니다.'), null);
  assert.equal(a('PR: https://github.com/x/y/pull/3?w=1'), null); // 주소의 ? 는 질문 아님
  assert.equal(a('`a?.b` 로 바꿨습니다.'), null);
  assert.equal(a('두 가지가 있습니다.\n\n1. 지금 머지\n2. 리뷰 더 받기\n\n어느 쪽으로 할까요?'), '1. 지금 머지\n2. 리뷰 더 받기\n\n어느 쪽으로 할까요?'); // 앞의 보기
  assert.equal(a('어느 쪽으로 할까요?\n\n- A안 :: 빠름\n- B안 :: 안전'), '어느 쪽으로 할까요?\n\n- A안 :: 빠름\n- B안 :: 안전'); // 뒤의 보기
  assert.equal(a('진행할까요?\n\n(CI 는 통과)'), '진행할까요?\n\n(CI 는 통과)'); // 짧은 덧붙임
  assert.equal(a('진행할까요?', { role: 'tool', text: '' }), null); // 그 뒤에 도구가 돌았음
  assert.equal(a('진행할까요?', { role: 'user', text: '응' }), null); // 이미 답함
  assert.equal(a('진행할까요?', { role: 'user', text: '<task-notification>x</task-notification>' }), '진행할까요?'); // 하네스 알림은 건너뜀
  assert.match(a('키 sk-abcdefghijklmnopqrstuvwx 로 넣을까요?'), /키 •••• 로 넣을까요\?/);
  const long = a('가'.repeat(2000) + '\n' + '나'.repeat(100) + '\n\n' + '다'.repeat(700) + ' 머지할까요?');
  assert.ok(long.startsWith('…') && long.endsWith('머지할까요?') && long.length <= 601);
  assert.equal(remote.lastAsk([]), null);
  assert.equal(remote.lastAsk(null), null);
});

test('remote: sync 에 질문 (ask) · PR 을 싣는다 :: 보낼 수 있고 일하는 중이 아닌 세션만 파일을 읽는다', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-'));
  const file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' }));
  usage.setFile(file);
  const calls = [];
  remote.setFetcher(async (url, opt) => { calls.push({ url, body: JSON.parse(opt.body) }); return { ok: true, status: 200, json: async () => ({ commands: [] }) }; });
  const read = [];
  const sessions = [
    { id: 'aaaa1111', sessionId: 'S-A', name: 'A', state: 'idle', canSend: true, live: true, prs: [{ id: 3, href: 'https://github.com/x/y/pull/3' }, { id: 4, href: 'javascript:alert(1)' }] },
    { id: 'bbbb2222', sessionId: 'S-B', name: 'B', state: 'working', canSend: true, live: true },
    { id: 'cccc3333', sessionId: 'S-C', name: 'C', state: 'idle', canSend: false, live: true }, // Mac 일반 터미널
    { id: 'dddd4444', sessionId: 'S-D', name: 'D', state: 'idle', canSend: false, tab: 'chat', live: true },
  ];
  const turns = { 'S-A': [{ role: 'assistant', text: 'PR 올렸습니다.\n\n머지할까요?' }], 'S-D': [{ role: 'assistant', text: '끝났습니다.' }] };
  remote.setEnabled(true, { snapshot: async () => sessions, send: async () => {}, tail: async (id) => { read.push(id); return turns[id] || []; } });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const s = calls[0].body.sessions;
  assert.deepEqual(read.sort(), ['S-A', 'S-D']);
  assert.equal(s[0].ask, '머지할까요?');
  assert.deepEqual(s[0].prs, [{ id: '3', href: 'https://github.com/x/y/pull/3', repo: '' }]); // https 만, 저장소 모르면 빈 글
  assert.equal(s[1].ask, null); assert.equal(s[1].prs, null);
  assert.equal(s[3].ask, null);
  remote.setEnabled(false);
});

test('remote: 깨우기 :: 깨면 곧장 sync, 바로 다시 묻지 않음 (2초), 서버가 모르면 (404) 쉬고, 끄면 멈춤', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-'));
  const file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' }));
  usage.setFile(file);
  const calls = [];
  const waits = [{ status: 200, wake: true }, { status: 404 }];
  remote.setFetcher(async (url) => {
    const p = url.replace('http://qm.test', '');
    calls.push(p);
    if (p === '/ccm/wait') { const w = waits.shift() || { status: 200, wake: false }; return { ok: w.status === 200, status: w.status, json: async () => ({ wake: !!w.wake }) }; }
    return { ok: true, status: 200, json: async () => ({ commands: [] }) };
  });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const n = (p) => calls.filter((c) => c === p).length;
  remote.setEnabled(true, { snapshot: async () => [], send: async () => {}, wait: true });
  for (let i = 0; i < 100 && n('/ccm/sync') < 2; i++) await sleep(10);
  assert.equal(n('/ccm/sync'), 2); // 켤 때 한 번 + 깨서 한 번
  assert.equal(n('/ccm/wait'), 1);
  await sleep(300);
  assert.equal(n('/ccm/wait'), 1); // 바로 다시 묻지 않음
  for (let i = 0; i < 300 && n('/ccm/wait') < 2; i++) await sleep(10);
  assert.equal(n('/ccm/wait'), 2); // 2초 뒤 다시 :: 이번엔 404
  await sleep(300);
  assert.equal(n('/ccm/wait'), 2); // 모르는 서버 :: 10분 쉼
  assert.equal(n('/ccm/sync'), 2);
  remote.setEnabled(false); // 쉬던 것도 바로 멈춤 (테스트가 10분을 기다리지 않음)
  await sleep(50);
  assert.equal(calls.length, 4);
});

test('remote: 깨우기는 main 이 켤 때만 (wait: true)', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const calls = [];
  remote.setFetcher(async (url) => { calls.push(url); return { ok: true, status: 200, json: async () => ({ commands: [] }) }; });
  remote.setEnabled(true, { snapshot: async () => [], send: async () => {} });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(calls.length >= 1 && calls.every((u) => !u.endsWith('/ccm/wait')));
  remote.setEnabled(false);
});

test('remote: menuFull :: 이 PC 화면용, 전체 내용과 보기 설명', () => {
  const cmd = 'echo ' + 'a'.repeat(900);
  const m = remote.menuFull([{ role: 'tool', id: 't1', name: 'Bash', text: cmd }]);
  assert.equal(m.full, cmd); assert.ok(m.summary.length < 400); assert.equal(m.kind, 'permission');
  const q = remote.menuFull([{ role: 'tool', id: 't2', name: 'AskUserQuestion', text: '', input: { questions: [{ question: '?', options: [{ label: 'A', description: '가' }, { label: 'B' }] }] } }]);
  assert.deepEqual([q.options, q.desc], [['A', 'B'], ['가', '']]);
  const u = (text) => ({ role: 'user', text });
  assert.equal(remote.lastSaid([{ role: 'assistant', text: 'a' }, u('해줘'), u('<system-reminder>x</system-reminder>')]), '해줘');
  assert.equal(remote.lastSaid([u('해줘'), { role: 'assistant', text: 'a' }]), null); assert.equal(remote.lastSaid([u('해줘'), u('[Request interrupted by user]')]), null); assert.equal(remote.lastSaid(null), null);
  assert.equal(remote.menuFull([{ role: 'user', text: '해줘' }]), null); assert.equal(remote.menuFull(null), null);
});
test('remote: menuOf :: 결과 없는 첫 도구 호출이 떠 있는 메뉴 (권한 · 질문 · 그 밖), 답했거나 사람이 말했으면 없음', () => {
  const tool = (id, name, text, input) => ({ role: 'tool', id, name, text, ...(input ? { input } : {}) });
  assert.deepEqual(remote.menuOf([{ role: 'user', text: '해줘' }, { role: 'assistant', text: '실행합니다' }, tool('t1', 'Bash', 'touch a.txt')]),
    { kind: 'permission', id: 't1', tool: 'Bash', summary: 'touch a.txt' });
  assert.equal(remote.menuOf([tool('t1', 'Bash', 'ls'), { role: 'result', id: 't1' }]), null); // 이미 답함
  assert.equal(remote.menuOf([tool('t1', 'Bash', 'ls'), { role: 'user', text: '그만' }]), null); // 사람이 말함
  assert.equal(remote.menuOf([tool('t1', 'Bash', 'ls'), { role: 'user', text: '<system-reminder>x</system-reminder>' }]).id, 't1'); // 하네스 알림은 건너뜀
  assert.equal(remote.menuOf([tool('t1', 'Read', 'a'), { role: 'result', id: 't1' }, tool('t2', 'Bash', 'b'), tool('t3', 'Bash', 'c')]).id, 't2'); // 같은 차례의 앞선 것부터
  const ask = remote.menuOf([tool('q1', 'AskUserQuestion', '어느 쪽?', { questions: [{ question: '어느 쪽?', options: [{ label: 'A안' }, { label: 'B안' }] }] })]);
  assert.deepEqual(ask, { kind: 'ask', id: 'q1', question: '어느 쪽?', options: ['A안', 'B안'] });
  assert.deepEqual(remote.menuOf([tool('q2', 'AskUserQuestion', 'x', { questions: [{ question: 'x', multiSelect: true, options: [{ label: 'a' }] }] })]).options, []); // 여러 개 고르기는 Mac 에서
  assert.equal(remote.menuOf([tool('p1', 'ExitPlanMode', '계획')]).kind, 'other');
  assert.match(remote.menuOf([tool('t9', 'Bash', 'curl -H "token: sk-abcdefghijklmnopqrstuv"')]).summary, /••••/);
  assert.equal(remote.menuOf([]), null);
  assert.equal(remote.menuOf(null), null);
});

test('remote: 메뉴 답하기 :: 메뉴를 올리고, 같은 메뉴일 때만 키를 누름, 허용은 금지 목록 아닐 때만, 메뉴가 떠 있으면 글은 거절', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-'));
  const file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' }));
  usage.setFile(file);
  const calls = [];
  let commands = [];
  remote.setFetcher(async (url, opt) => {
    calls.push(JSON.parse(opt.body));
    const c = commands; commands = [];
    return { ok: true, status: 200, json: async () => ({ commands: url.endsWith('/ccm/sync') ? c : [] }) };
  });
  const turns = {
    'S-A': [{ role: 'assistant', text: '' }, { role: 'tool', id: 'toolu_A', name: 'Bash', text: 'touch a.txt' }],
    'S-B': [{ role: 'tool', id: 'toolu_B', name: 'Bash', text: 'rm -rf build' }],
    'S-C': [{ role: 'tool', id: 'toolu_C', name: 'AskUserQuestion', text: 'q', input: { questions: [{ question: '어느 쪽?', options: [{ label: 'A안' }, { label: 'B안' }] }] } }],
    'S-D': [{ role: 'assistant', text: '어떻게 할까요?' }], // 백그라운드가 글로 물음 (메뉴 아님)
  };
  const sessions = [
    { id: 'aaaa1111', sessionId: 'S-A', name: 'A', state: 'blocked', canSend: true, live: true, cwd: '/x/a' },
    { id: 'bbbb2222', sessionId: 'S-B', name: 'B', state: 'blocked', canSend: true, live: true, cwd: '/x/b' },
    { id: 'cccc3333', sessionId: 'S-C', name: 'C', state: 'blocked', canSend: false, tab: 'tab', live: true },
    { id: 'dddd4444', sessionId: 'S-D', name: 'D', state: 'blocked', needs: '어떻게 할까요?', canSend: true, live: true, cwd: '/x/d' },
    { id: 'eeee5555', sessionId: 'S-A', name: 'E', state: 'blocked', canSend: false, tab: 'chat', live: true },
  ];
  const keys = [], tabKeys = [], sent = [];
  remote.setEnabled(true, {
    snapshot: async () => sessions, tail: async (id) => turns[id] || [],
    send: async (r) => sent.push(r.text), tabSend: async () => {},
    sendKey: async (r) => keys.push([r.short, r.raw]), tabKey: async (id, raw) => tabKeys.push([id, raw]),
  });
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  const up = calls[0].sessions;
  assert.deepEqual(up[0].menu, { kind: 'permission', id: 'toolu_A', tool: 'Bash', summary: 'touch a.txt' });
  assert.deepEqual(up[2].menu.options, ['A안', 'B안']);
  assert.equal(up[3].menu, null); // 글로 물은 것
  assert.equal(up[4].menu, null); // 대화 탭은 키로 못 답함

  commands = [
    { id: 1, kind: 'key', session: 'aaaa1111', body: '1@toolu_A' }, // 허용
    { id: 2, kind: 'key', session: 'aaaa1111', body: '1@toolu_OLD' }, // 그 사이 바뀜
    { id: 3, kind: 'key', session: 'bbbb2222', body: '1@toolu_B' }, // rm -rf 허용 :: 막음
    { id: 4, kind: 'key', session: 'bbbb2222', body: 'esc@toolu_B' }, // 거절은 됨
    { id: 5, kind: 'key', session: 'cccc3333', body: '2@toolu_C' }, // 질문 2번 (터미널 탭)
    { id: 6, kind: 'key', session: 'cccc3333', body: '5@toolu_C' }, // 없는 보기
    { id: 7, kind: 'key', session: 'aaaa1111', body: '2@toolu_A' }, // 항상 허용은 폰에서 안 함
    { id: 8, kind: 'send', session: 'aaaa1111', body: '아니오' }, // 메뉴가 떠 있으면 글 거절
    { id: 9, kind: 'send', session: 'dddd4444', body: 'A안으로' }, // 글로 물은 것은 보냄
    { id: 10, kind: 'key', session: 'eeee5555', body: 'esc@toolu_A' }, // 대화 탭
  ];
  await remote.tick();
  await remote.tick();
  const done = calls.at(-1).done;
  assert.deepEqual(done.map((d) => [d.id, d.ok]), [[1, true], [2, false], [3, false], [4, true], [5, true], [6, false], [7, false], [8, false], [9, true], [10, false]]);
  assert.match(done[1].note, /바뀌었거나/);
  assert.match(done[2].note, /폰에서 허용할 수 없습니다/);
  assert.match(done[7].note, /Enter 가 기본 선택/);
  assert.deepEqual(keys, [['aaaa1111', '1'], ['bbbb2222', '\x1b']]);
  assert.deepEqual(tabKeys, [['S-C', '2']]);
  assert.deepEqual(sent, ['A안으로']);
  remote.setEnabled(false);
});

test('remote: ccm-show 로 띄운 그림 :: 시각 자리에 끼우고 (경로 없이), 폰이 누른 것만 올린다', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const shown = require('../src/shown');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-shown-')), store = path.join(dir, 'shown.json');
  t.after(() => { remote.setEnabled(false); remote.setFetcher(null); shown.init(path.join(dir, 'none')); fs.rmSync(dir, { recursive: true, force: true }); });
  const at = (m) => `2026-12-25T01:0${m}:00.000Z`, ms = (m) => Date.parse(at(m));
  const turns = [{ role: 'user', text: '시안', ts: at(1) }, { role: 'assistant', text: '만들었습니다', ts: at(3) }, { role: 'user', text: '일하는 중에 보낸 말', ts: at(2) }, { role: 'assistant', text: '끝', ts: at(5) }];
  const pic = (id, file, m) => ({ id, file, at: ms(m) });
  const items = remote.viewItems(turns, 10, 'A', [pic('old', '/secret/old.png', 0), pic('a1', '/secret/dir/before-after.PNG', 4), pic('h1', '/secret/page.html', 4), pic('s1', '/secret/x.svg', 4), pic('a2', 'C:\\secret\\b.webp', 6)]);
  assert.deepEqual(items.map((x) => x.id || x.text), ['시안', '만들었습니다', '일하는 중에 보낸 말', 'a1', '끝', 'a2']);
  assert.deepEqual(items[3], { k: 'show', id: 'a1', name: 'before-after.PNG', text: '시안 :: before-after.PNG', ts: at(4) });
  assert.doesNotMatch(JSON.stringify(items), /secret/);

  // 기록 :: 다시 켜도 남고, 세션마다 최근 20개
  shown.init(store);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from([0, 255, 1])]);
  const put = (n, b) => { const f = path.join(dir, n); fs.writeFileSync(f, b); shown.add('sid', f); return shown.list('sid').at(-1).id; };
  for (let i = 0; i < 21; i++) put('o.png', png);
  const ok = put('ok.png', png), gone = put('gone.png', png), fake = put('fake.png', 'TOKEN=1'), page = put('p.html', '<p>'), gif = put('big.gif', Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(shown.MAX)]));
  fs.rmSync(path.join(dir, 'gone.png'));
  const ids = shown.list('sid').map((x) => x.id);
  assert.equal(ids.length, 20); assert.ok(ids.every((x) => /^[0-9a-f]{16}$/.test(x)) && new Set(ids).size === 20);
  shown.init(store); assert.deepEqual(shown.list('sid').map((x) => x.id), ids);
  assert.deepEqual(shown.list('constructor'), []);

  fs.writeFileSync(path.join(dir, 'collect.json'), JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' })); usage.setFile(path.join(dir, 'collect.json'));
  const calls = []; let files;
  remote.setFetcher(async (url, opt) => { calls.push({ url, type: opt.headers['content-type'], auth: opt.headers.authorization, body: opt.body }); return { ok: true, status: 200, json: async () => (url.endsWith('/ccm/sync') ? { commands: [], ...(files ? { files } : {}) } : {}) }; });
  const none = { createFromBuffer: () => ({ isEmpty: () => true }) };
  remote.setEnabled(true, { snapshot: async () => [{ id: 'aaaa1111', sessionId: 'sid', name: 'A' }, { id: 'bbbb2222', sessionId: 'other', name: 'B' }], shown: shown.list, picture: (f) => shown.picture(f, none) });
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls.map((c) => c.url), ['http://qm.test/ccm/sync']); // files 없는 옛 서버 :: 그대로
  calls.length = 0;
  files = [['aaaa1111', ok], ['aaaa1111', gone], ['aaaa1111', fake], ['aaaa1111', page], ['aaaa1111', gif], ['aaaa1111', 'ffffffffffffffff'], ['bbbb2222', ok], ['zzzz', ok]].map(([session, id]) => ({ session, id }));
  await remote.tick();
  const up = calls.slice(1);
  assert.equal(up[0].url, `http://qm.test/ccm/file?session=aaaa1111&id=${ok}`);
  assert.deepEqual([up[0].type, up[0].auth, Buffer.compare(up[0].body, png)], ['image/png', 'Bearer qmo_x', 0]);
  assert.ok(up.slice(1).every((c) => c.type === 'application/json'));
  const no = /띄운 기록에 없는/;
  [/파일이 지워졌습니다/, /그림 파일이 아닙니다/, no, /줄이지 못합니다/, no, no, no].forEach((re, i) => assert.match(JSON.parse(up[i + 1].body).error, re));
  assert.equal(up.length, 8);
});

test('remote: 메인 PC 가 아니면 (409) 까닭을 한 번만 알리고, 깨우기는 쉬고 틱은 계속, 메인이 되면 글이 사라지고 바로 다시 붙음', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-')), file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' })); usage.setFile(file);
  t.after(() => { remote.setEnabled(false); remote.setFetcher(null); fs.rmSync(dir, { recursive: true, force: true }); });
  let main = false; const calls = [], said = [];
  const why = '폰 원격은 메인 PC (M1) 의 CCM 에서만 됩니다.';
  remote.setFetcher(async (url) => {
    calls.push(url.replace('http://qm.test', ''));
    return main ? { ok: true, status: 200, json: async () => ({ commands: [], wake: false }) } : { ok: false, status: 409, json: async () => ({ error: why }) };
  });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), n = (p) => calls.filter((c) => c === p).length;
  remote.setEnabled(true, { snapshot: async () => [], refused: (x) => said.push(x), wait: true });
  await sleep(30);
  await remote.tick(); await remote.tick();
  assert.equal(n('/ccm/sync'), 3); assert.deepEqual(said, [why]); // 되풀이하지 않음
  await sleep(2100); assert.equal(n('/ccm/wait'), 1); // 2초가 아니라 10분 쉼
  main = true; await remote.tick(); await sleep(30);
  assert.deepEqual(said, [why, '']); assert.equal(n('/ccm/wait'), 2);
  main = false; await remote.tick(); assert.equal(said.at(-1), why);
  remote.setEnabled(false); assert.equal(said.at(-1), ''); // 끄면 글도 없음
});

test('remote: 서브세션 :: 만든 세션 이름을 보내고, 폰에서 보관 (Codex 도), 못 하면 까닭', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-')), file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' })); usage.setFile(file);
  t.after(() => { remote.setEnabled(false); remote.setFetcher(null); fs.rmSync(dir, { recursive: true, force: true }); });
  const calls = [], told = [];
  let commands = ['a', 'b', 'c', 'gone'].map((session, i) => ({ id: i + 1, kind: 'archive', session, name: session })); // body 없음
  remote.setFetcher(async (_u, opt) => { calls.push(JSON.parse(opt.body)); const c = commands; commands = []; return { ok: true, status: 200, json: async () => ({ commands: c }) }; });
  let list = [{ id: 'a', sessionId: 'A', name: '하위', madeBy: '만든 세션', live: true, canSend: true }, { id: 'b', sessionId: 'B', name: 'cx', madeBy: '만든 세션', codex: true }, { id: 'c', sessionId: 'C', name: '보통' }];
  remote.setEnabled(true, { snapshot: async () => list, notice: (x) => told.push(x),
    archive: async (s) => { if (!s.madeBy) return { ok: false, note: 'ccm-send new 로 만든 세션이 아닙니다' }; list = list.filter((x) => x !== s); return { ok: true }; } });
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(calls[0].sessions.map((s) => s.madeBy), ['만든 세션', '만든 세션', null]);
  await remote.tick();
  assert.deepEqual(calls[1].sessions.map((s) => s.id), ['c']);
  assert.deepEqual(calls[1].done.map((d) => [d.ok, d.note]), [[true, ''], [true, ''], [false, 'ccm-send new 로 만든 세션이 아닙니다'], [false, '세션을 찾지 못했습니다']]);
  assert.equal(told.length, 2);
  const { archiveNo } = require('../src/ccmsend');
  assert.equal(archiveNo({}, { owner: {} }), null); assert.match(archiveNo({}, { solo: 1 }), /단독/); assert.match(archiveNo({ machine: 'M4Air' }), /M4Air/); assert.match(archiveNo({}), /ccm-send new/);
});

test('remote: 원격 PC 의 세션 :: PC 이름을 보내고, 지시는 그 프로필로, 그 PC 의 Codex 에는 보낼 수 없다고 답함', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-remote-')), file = path.join(dir, 'collect.json');
  fs.writeFileSync(file, JSON.stringify({ endpoint: 'http://qm.test/', token: 'qmo_x' })); usage.setFile(file);
  t.after(() => { remote.setEnabled(false); remote.setFetcher(null); fs.rmSync(dir, { recursive: true, force: true }); });
  const calls = [], sent = [], inbox = [];
  let commands = ['aaaa1111', 'bbbb2222', 'cccc3333'].map((session, i) => ({ id: i + 1, session, body: '계속' }));
  remote.setFetcher(async (_u, opt) => { calls.push(JSON.parse(opt.body)); const c = commands; commands = []; return { ok: true, status: 200, json: async () => ({ commands: c }) }; });
  remote.setEnabled(true, { send: async (r) => sent.push(r), codexInbox: (id) => inbox.push(id), snapshot: async () => [
    { id: 'aaaa1111', sessionId: 'A', cwd: '/r', live: true, canSend: true, profile: '@M4Air', pc: 'M4Air' },
    { id: 'bbbb2222', sessionId: 'B', live: true, codex: true, profile: '@M4Air', pc: 'M4Air' },
    { id: 'cccc3333', sessionId: 'C', live: true, codex: true, pc: null }] });
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(calls[0].sessions.map((s) => [s.pc, s.canSend, s.outside]), [['M4Air', true, false], ['M4Air', false, true], [null, true, false]]);
  assert.deepEqual(sent, [{ short: 'aaaa1111', cwd: '/r', text: '계속', profile: '@M4Air' }]); assert.deepEqual(inbox, ['C']);
  await remote.tick();
  assert.deepEqual(calls[1].done.map((d) => d.ok), [true, false, true]); assert.match(calls[1].done[1].note, /M4Air.*보낼 수 없습니다/);
});
