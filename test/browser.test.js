'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { spawnSync, spawn } = require('child_process');
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmb-home-')); // ccm-show's sockets live in ~/.ccm-host/show: not the real one (this file runs in its own process)
const browserctl = require('../src/browserctl');
const ccmshow = require('../src/ccmshow');

const CLI = path.join(__dirname, '../src/ccmbrowser.js');
// a stand-in for the app's socket: records each request and answers with reply(request)
function fakeApp(reply) {
  const sock = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ccmb-')), 's.sock'), got = [];
  const server = net.createServer((c) => { let b = ''; c.on('data', (d) => { b += d; const i = b.indexOf('\n'); if (i !== -1) { const q = JSON.parse(b.slice(0, i)); got.push(q); c.end(JSON.stringify(reply(q)) + '\n'); } }); });
  return new Promise((r) => server.listen(sock, () => r({ sock, got, close: () => server.close() })));
}
const runCli = (sock, args, input) => new Promise((r) => {
  const p = spawn(process.execPath, [CLI, sock, ...args], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'sess-1' } });
  let out = '', err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.on('close', (code) => r({ code, out, err }));
  p.stdin.end(input || '');
});

test('ccm-browser: one request per call, answer on stdout, errors on stderr with exit 1', async () => {
  const app = await fakeApp((q) => (q.args.cmd === 'click' ? { text: '클릭: [3] 로그인' } : { error: '모르는 명령' }));
  try {
    let r = await runCli(app.sock, ['click', '3']);
    assert.deepEqual(app.got[0], { me: 'sess-1', fn: 'browser', args: { cmd: 'click', argv: ['3'] } });
    assert.equal(r.code, 0); assert.equal(r.out, '클릭: [3] 로그인\n');
    r = await runCli(app.sock, ['nope']);
    assert.equal(r.code, 1); assert.equal(r.err, '모르는 명령\n');
    await runCli(app.sock, ['js'], 'return document.title'); // js with no code reads stdin (a heredoc)
    assert.deepEqual(app.got[2].args, { cmd: 'js', argv: ['return document.title'] });
    await runCli(app.sock, ['tab', '2', 'js'], 'return 1'); // so does js on another tab
    assert.deepEqual(app.got[3].args, { cmd: 'tab', argv: ['2', 'js', 'return 1'] });
  } finally { app.close(); }
  const off = spawnSync(process.execPath, [CLI, path.join(os.tmpdir(), 'no-such.sock'), 'info'], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'x' }, encoding: 'utf8' });
  assert.equal(off.status, 1); assert.match(off.stderr, /CCM 에 닿지 않습니다/);
  const noId = spawnSync(process.execPath, [CLI, 'x.sock', 'info'], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: '' }, encoding: 'utf8' });
  assert.equal(noId.status, 1); assert.match(noId.stderr, /CLAUDE_CODE_SESSION_ID/);
});

test('browserctl: the skill goes into every profile while on, and away when off', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmb-')), user = path.join(root, 'user data');
  const profiles = [{ id: 'default', dir: path.join(root, '.claude') }, { id: 'work', dir: path.join(root, '.claude-work') }];
  fs.mkdirSync(user);
  browserctl.init({ userData: user, dev: false, profiles: () => profiles, enabled: () => false });
  browserctl.install('/tmp/it is.sock');
  for (const p of profiles) {
    const d = path.join(p.dir, 'skills', 'ccm-browser'), bin = path.join(d, process.platform === 'win32' ? 'ccm-browser.cmd' : 'ccm-browser');
    assert.match(fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8'), new RegExp(`^---\\nname: ccm-browser\\n[^]*"${bin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" <명령>`));
    const w = fs.readFileSync(bin, 'utf8');
    assert.ok(w.includes(path.join(user, 'ccm-browser.js')) && w.includes('it is.sock'));
    if (process.platform !== 'win32') assert.ok(fs.statSync(bin).mode & 0o100);
  }
  assert.equal(fs.readFileSync(path.join(user, 'ccm-browser.js'), 'utf8'), fs.readFileSync(CLI, 'utf8'));
  if (process.platform !== 'win32') { // ccm-show: its skill
    for (const p of profiles) {
      const d = path.join(p.dir, 'skills', 'ccm-show');
      assert.match(fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8'), /^---\nname: ccm-show\n/);
      assert.ok(fs.readFileSync(path.join(d, 'ccm-show'), 'utf8').includes(path.join(user, 'ccm-show.js')));
    }
  }
  // the work profile's ccm-show was written by a host (another PC's CCM connected here): it stays
  const hostShow = path.join(profiles[1].dir, 'skills', 'ccm-show');
  if (process.platform !== 'win32') fs.writeFileSync(path.join(hostShow, 'ccm-show'), `#!/bin/sh\nexec node '${path.join(os.homedir(), '.ccm-host', 'ccmshow.js')}' "$@"\n`);
  browserctl.uninstall();
  for (const p of profiles) for (const n of ['ccm-browser', 'ccm-show']) assert.equal(fs.existsSync(path.join(p.dir, 'skills', n)), process.platform !== 'win32' && path.join(p.dir, 'skills', n) === hostShow);
});

test('link: this app\'s team socket in the list sessions ask, whichever feature opened it', { skip: process.platform === 'win32' }, () => {
  const l = path.join(ccmshow.SOCKS, 'app-ccm-show.sock');
  browserctl.link('/tmp/old.sock'); browserctl.link('/tmp/it is.sock'); // replaced, also when the old one dangles
  assert.equal(fs.readlinkSync(l), '/tmp/it is.sock');
  browserctl.link(null);
  assert.throws(() => fs.readlinkSync(l));
});

test('ccm-show: asks every CCM listening in ~/.ccm-host/show, drops dead sockets, opens the first file here', { skip: process.platform === 'win32' }, async () => {
  const SHOW = path.join(__dirname, '../src/ccmshow.js'), file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ccms-')), 'a b.png');
  const runShow = (args, env = {}) => spawnSync(process.execPath, [SHOW, ...args], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'sess-1', ...env }, encoding: 'utf8' });
  fs.writeFileSync(file, 'png');
  fs.mkdirSync(ccmshow.SOCKS, { recursive: true });
  let r = runShow([file]);
  assert.equal(r.status, 1); assert.match(r.stderr, /CCM 에 닿지 않습니다/);
  assert.match(runShow(['nope.png']).stderr, /파일이 없습니다/);
  const app = await fakeApp(() => ({ text: '띄웠습니다' }));
  try {
    fs.symlinkSync(app.sock, path.join(ccmshow.SOCKS, 'app-x.sock'));
    fs.symlinkSync(path.join(os.tmpdir(), 'gone.sock'), path.join(ccmshow.SOCKS, 'app-gone.sock')); // a CCM that quit
    r = await new Promise((res) => { const p = spawn(process.execPath, [SHOW, file], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'sess-1' } }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.on('close', (code) => res({ code, out })); });
    assert.equal(r.code, 0); assert.equal(r.out, '띄웠습니다\n');
    assert.deepEqual(app.got[0], { me: 'sess-1', fn: 'show', args: { files: [file] } });
    assert.ok(!fs.existsSync(path.join(ccmshow.SOCKS, 'app-gone.sock')) && fs.existsSync(path.join(ccmshow.SOCKS, 'app-x.sock')));
  } finally { app.close(); fs.rmSync(path.join(ccmshow.SOCKS, 'app-x.sock'), { force: true }); }
  const calls = [];
  browserctl.init({ enabled: () => true, win: async (...a) => { calls.push(a); return { text: 'ok' }; } });
  assert.deepEqual(await browserctl.show('s', { files: [file] }), { text: 'ok' });
  const shown = require('../src/shown');
  assert.deepEqual(shown.list('s').map((x) => x.file), [file]); // 띄운 기록 (폰 원격)
  browserctl.init({ enabled: () => true, win: async () => ({ error: '세션 없음' }) });
  await browserctl.show('s', { files: [file] }); assert.equal(shown.list('s').length, 1); // 못 띄운 것은 남기지 않음
  assert.deepEqual(calls[0], ['ccmBrowserShow', 's', require('url').pathToFileURL(file).href, path.basename(file)]);
  assert.match((await browserctl.show('s', { files: ['rel.png'] })).error, /잘못된 요청/);
  browserctl.init({ enabled: () => false });
  assert.match((await browserctl.show('s', { files: [file] })).error, /꺼져 있습니다/);
});

test('browserctl: refuses while the feature is off and names unknown commands', async () => {
  browserctl.init({ enabled: () => false });
  assert.match((await browserctl.run('s', { cmd: 'info' })).error, /꺼져 있습니다/);
  browserctl.init({ enabled: () => true, win: async () => ({ error: '멈췄습니다' }) });
  assert.match((await browserctl.run('s', { cmd: 'rm' })).error, /모르는 명령: rm/);
  assert.equal((await browserctl.run('s', { cmd: 'info' })).error, '멈췄습니다');
});

test('browserctl: `tab <n> <command>` runs the command on tab n; `tab <n>` alone switches to it', async () => {
  const calls = [];
  browserctl.init({ enabled: () => true, win: async (...a) => { calls.push(a); return { error: '멈췄습니다' }; } });
  await browserctl.run('s', { cmd: 'tab', argv: ['2', 'click', '7'] });
  assert.deepEqual(calls[0], ['ccmBrowserEnsure', 's', 'tab 2 click 7', '누를 곳 찾는 중', 2]);
  await browserctl.run('s', { cmd: 'tab', argv: ['3'] });
  assert.deepEqual(calls[1], ['ccmBrowserEnsure', 's', 'tab 3', '탭', 0]);
  assert.match((await browserctl.run('s', { cmd: 'tab', argv: ['2', 'rm'] })).error, /모르는 명령: rm/);
});

test('ccm-send: one request over the socket (message from args or stdin), the skill in every profile, and who it reaches', { skip: process.platform === 'win32' }, async () => {
  const ccmsend = require('../src/ccmsend'), SEND = path.join(__dirname, '../src/ccmsend.js');
  const app = await fakeApp((q) => (q.args.list ? { text: 'c502e4a2  CCM @MAC_M1' } : { text: `보냄: ${q.args.to}` }));
  const run = (args, input) => new Promise((r) => { const p = spawn(process.execPath, [SEND, app.sock, ...args], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'sess-1' } }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.on('close', (code) => r({ code, out })); p.stdin.end(input || ''); });
  try {
    assert.equal((await run(['CCM', '알림', '고쳐'])).out, '보냄: CCM\n');
    assert.deepEqual(app.got[0], { me: 'sess-1', fn: 'msg', args: { to: 'CCM', text: '알림 고쳐' } });
    await run(['c502e4a2'], '긴 지시\n둘째 줄\n'); // no message: stdin (a heredoc)
    assert.deepEqual(app.got[1].args, { to: 'c502e4a2', text: '긴 지시\n둘째 줄' });
    assert.equal((await run(['list'])).out, 'c502e4a2  CCM @MAC_M1\n');
    assert.deepEqual(app.got[2].args, { list: true });
  } finally { app.close(); }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccms-')), profiles = [{ dir: path.join(root, '.claude') }, { dir: path.join(root, '.claude-work') }, { dir: path.join(root, '.claude-bad') }];
  const other = { hooks: [{ type: 'command', command: 'orca-hook.sh', timeout: 10 }] };
  fs.mkdirSync(profiles[0].dir, { recursive: true }); fs.writeFileSync(path.join(profiles[0].dir, 'settings.json'), JSON.stringify({ model: 'opus', hooks: { Stop: [other], UserPromptSubmit: [other] } }));
  fs.mkdirSync(profiles[2].dir, { recursive: true }); fs.writeFileSync(path.join(profiles[2].dir, 'settings.json'), '{ broken');
  const settings = (p) => JSON.parse(fs.readFileSync(path.join(p.dir, 'settings.json'), 'utf8'));
  ccmsend.install({ profiles, userData: root, sock: '/tmp/t.sock', name: 'ccm-send' });
  ccmsend.install({ profiles, userData: root, sock: '/tmp/t.sock', name: 'ccm-send' }); // again (every CCM start): no second hook
  for (const p of profiles.slice(0, 2)) {
    assert.match(fs.readFileSync(path.join(p.dir, 'skills', 'ccm-send', 'SKILL.md'), 'utf8'), /^---\nname: ccm-send\n[^]*\(회신\)/);
    assert.ok(fs.readFileSync(path.join(p.dir, 'skills', 'ccm-send', 'ccm-send'), 'utf8').includes(`'${path.join(root, 'ccm-send.js')}' '/tmp/t.sock'`));
    for (const ev of ['Stop', 'SessionStart']) { // after every turn, and from the start (a reopened session takes messages without a first turn)
      const mine = settings(p).hooks[ev].filter((e) => JSON.stringify(e).includes('ccm-inbox'));
      assert.equal(mine.length, 1);
      assert.deepEqual(mine[0].hooks[0], { type: 'command', command: `exec /bin/sh '${path.join(p.dir, 'skills', 'ccm-send', 'ccm-inbox')}'`, asyncRewake: true, timeout: 86400 });
    }
  }
  assert.deepEqual(settings(profiles[0]).hooks.Stop[0], other); assert.equal(settings(profiles[0]).model, 'opus'); // the rest of the file stays
  assert.equal(fs.readFileSync(path.join(profiles[2].dir, 'settings.json'), 'utf8'), '{ broken'); // unparseable: left alone
  ccmsend.uninstall({ profiles, name: 'ccm-send' });
  for (const p of profiles) assert.ok(!fs.existsSync(path.join(p.dir, 'skills', 'ccm-send')));
  assert.deepEqual(settings(profiles[0]), { model: 'opus', hooks: { Stop: [other], UserPromptSubmit: [other] } }); // only ours went
  assert.deepEqual(settings(profiles[1]), {});
  // one a host wrote (its wrapper runs ~/.ccm-host/ccmsend.js) serves the PC connected here: this PC's CCM turning off leaves it and its hook
  ccmsend.install({ profiles: [profiles[1]], userData: root, sock: '/tmp/t.sock', name: 'ccm-send' });
  fs.writeFileSync(path.join(profiles[1].dir, 'skills', 'ccm-send', 'ccm-send'), `#!/bin/sh\nexec node '${path.join(os.homedir(), '.ccm-host', 'ccmsend.js')}' pc "$@"\n`);
  ccmsend.uninstall({ profiles, name: 'ccm-send' });
  assert.ok(fs.existsSync(path.join(profiles[1].dir, 'skills', 'ccm-send', 'ccm-inbox')));
  assert.equal(settings(profiles[1]).hooks.SessionStart.length, 1);
  // who `to` names: any running session but the sender (a terminal one by inbox), a 원격 PC's by name, short id or name@PC
  const S = (sessionId, short, name, o = {}) => ({ sessionId, short, name, live: true, kind: 'background', cwd: '/w', profile: 'default', ...o });
  const all = [S('me-1', 'aaaa1111', 'mate'), S('s-2', 'c502e4a2', 'CCM', { machine: 'MAC_M1', profile: '@MAC_M1' }), S('s-3', 'bbbb2222', 'dup'), S('s-4', 'cccc3333', 'dup'), S('s-5', 'dddd4444', 'off', { live: false }), S('s-6', 'eeee5555', 'term', { kind: 'interactive' }),
    S('s-7', 'ffff6666', 'nap', { live: false, lastActivity: Date.now() - 3600e3 }), S('s-8', 'abab7777', 'gone', { live: false, kind: 'interactive' }), S('s-9', 'cdcd8888', 'busy', { status: 'busy' })];
  const r = ccmsend.resolve(all, 'me-1', { to: '@ CCM', text: ' 알림 고쳐 ' });
  assert.equal(r.target.short, 'c502e4a2'); assert.equal(r.text, '[mate (aaaa1111) → CCM] 알림 고쳐\n(결과를 돌려줄 때는 ccm-send 스킬로 `ccm-send aaaa1111 (회신) <결과 요약>` 을 실행합니다 — 답글에 (회신) 만 쓰면 보낸 세션에 가지 않습니다)');
  assert.equal(ccmsend.resolve(all, 'me-1', { to: 'CCM', text: '(회신) 고쳤습니다' }).text, '[mate (aaaa1111) → CCM] (회신) 고쳤습니다'); // a reply asks for none assert.equal(r.sent, '보냄: CCM @MAC_M1 (c502e4a2)');
  assert.equal(ccmsend.resolve(all, 'me-1', { to: 'CCM@MAC_M1', text: 'x' }).target.short, 'c502e4a2');
  assert.match(ccmsend.resolve(all, 'me-1', { to: 'dup', text: 'x' }).error, /여럿입니다[^]*bbbb2222[^]*cccc3333/);
  assert.equal(ccmsend.resolve(all, 'me-1', { to: 'cccc3333', text: 'x' }).target.name, 'dup');
  assert.equal(ccmsend.resolve(all, 'me-1', { to: 'off', text: 'x' }).target.live, false); // a stopped background session: main wakes it, then sends
  assert.match(ccmsend.resolve(all, 'me-1', { to: 'gone', text: 'x' }).error, /꺼져 있어/); // a closed terminal one: nothing to wake
  assert.equal(ccmsend.resolve(all, 'me-1', { to: 'term', text: 'x' }).target.kind, 'interactive');
  assert.match(ccmsend.resolve(all, 'me-1', { to: 'mate', text: 'x' }).error, /세션이 없습니다/); // not to itself
  // ccm-send new: a session to start on the sender's PC and profile, its first message headed like any other
  const n = ccmsend.resolve(all, 's-2', { to: 'api', text: '로그인 만들어', cwd: '/w/api' });
  assert.deepEqual(n.create, { cwd: '/w/api', name: 'api', profile: '@MAC_M1' }); assert.match(n.text, /^\[CCM \(c502e4a2\) → api\] 로그인 만들어\n\(결과를 돌려줄 때는 ccm-send 스킬로 `ccm-send c502e4a2 \(회신\)/);
  assert.equal(ccmsend.resolve(all, 's-2', { to: 'api', text: '로그인 만들어', cwd: '/w/api', solo: true }).text, '[CCM (c502e4a2) → api] 로그인 만들어'); // --solo: no (회신) asked for
  assert.match(ccmsend.resolve(all, 'me-1', { to: 'dup', text: 'x', cwd: '/w' }).error, /이미 실행 중/);
  assert.ok(ccmsend.resolve(all, 's-2', { to: 'dup', text: 'x', cwd: '/w' }).create); // that name runs on another PC only
  // --model: a value only (never an option of its own); --codex · --agy: a tab in this CCM's window, no profile, not from a 원격 PC
  assert.deepEqual(ccmsend.resolve(all, 's-2', { to: 'api', text: 'x', cwd: '/w', model: 'claude-sonnet-5-5' }).create, { cwd: '/w', name: 'api', profile: '@MAC_M1', model: 'claude-sonnet-5-5' });
  assert.match(ccmsend.resolve(all, 'me-1', { to: 'api', text: 'x', cwd: '/w', model: '--dangerously-skip-permissions' }).error, /모델 이름이 올바르지 않습니다/);
  assert.deepEqual(ccmsend.resolve(all, 'me-1', { to: 'api', text: 'x', cwd: '/w', cli: 'agy', model: 'gemini-3-pro' }).create, { cwd: '/w', name: 'api', profile: undefined, model: 'gemini-3-pro', cli: 'agy' });
  assert.match(ccmsend.resolve(all, 's-2', { to: 'api', text: 'x', cwd: '/w', cli: 'codex' }).error, /CCM 이 켜진 PC/);
  assert.match(ccmsend.resolve(all, 'me-1', { to: 'api', text: 'x', cwd: '/w', cli: 'bash' }).error, /모르는 AI/);
  // --<id>: a linked Claude profile (AI 연결), a tab in this CCM's window (not from a 원격 PC); one that ended takes messages (wakes)
  assert.deepEqual(ccmsend.resolve(all, 'me-1', { to: 'api', text: 'x', cwd: '/w', cli: 'work', model: 'M-3', tabs: [{ id: 'work', name: 'Work AI' }] }).create, { cwd: '/w', name: 'api', profile: 'work', tab: true, model: 'M-3' });
  assert.match(ccmsend.resolve(all, 'me-1', { to: 'api', text: 'x', cwd: '/w', cli: 'work' }).error, /모르는 AI: work \(codex · agy\)/);
  assert.match(ccmsend.resolve(all, 's-2', { to: 'api', text: 'x', cwd: '/w', cli: 'work', tabs: [{ id: 'work', name: 'Work AI' }] }).error, /Work AI 새 세션은 CCM 이 켜진 PC/);
  const ended = [...all, { sessionId: 'sam-1', short: 'aaaa9999', name: 'sam', kind: 'interactive', live: false, wakes: true, lastActivity: Date.now(), cwd: '/w' }];
  assert.equal(ccmsend.resolve(ended, 'me-1', { to: 'sam', text: '이어서' }).target.short, 'aaaa9999');
  assert.match(ccmsend.resolve(ended, 'me-1', { list: true }).text, /aaaa9999 {2}sam \(터미널\) · 꺼짐 · 보내면 다시 켜서 전함/);
  const l = ccmsend.resolve(all, 'me-1', { list: true }).text;
  assert.doesNotMatch(l, /mate|off|gone/); assert.match(l, /eeee5555 {2}term \(터미널\) · 쉬는 중/); // off :: stopped over 3 days ago, still reachable by name
  assert.match(l, /ffff6666 {2}nap · 꺼짐 · 보내면 다시 켜서 전함/); assert.match(l, /cdcd8888 {2}busy · 일하는 중/);
  // stop · close: a running session named like a message's target; who may is main's check (owners). (알림) asks for no reply
  const st = ccmsend.resolve(all, 'me-1', { act: 'stop', to: 'term', text: '다른 모델로 넘어감' });
  assert.deepEqual([st.target.short, st.act, st.reason, st.from], ['eeee5555', 'stop', '다른 모델로 넘어감', { sessionId: 'me-1', short: 'aaaa1111', name: 'mate' }]);
  assert.equal(ccmsend.resolve(all, 'me-1', { act: 'close', to: 'cccc3333' }).act, 'close'); // no reason: fine
  assert.match(ccmsend.resolve(all, 'me-1', { act: 'stop', to: 'off' }).error, /이미 꺼져/);
  assert.match(ccmsend.resolve(all, 'me-1', { act: 'kill', to: 'term' }).error, /모르는 명령/);
  assert.equal(ccmsend.resolve(all, 'me-1', { to: 'term', text: '(알림) 막힘' }).text, '[mate (aaaa1111) → term] (알림) 막힘');
  assert.deepEqual(ccmsend.resolve(all, 's-2', { to: 'api', text: 'x', cwd: '/w' }).from, { sessionId: 's-2', short: 'c502e4a2', name: 'CCM' });
  assert.equal(ccmsend.resolve(all, 's-2', { to: 'api', text: 'x', cwd: '/w' }).machine, 'MAC_M1'); // made on the sender's PC: its record says so
  // list carries main's mark (safeguards · a stop) after the state
  const marked = all.map((x) => (x.short === 'cdcd8888' ? { ...x, mark: ccmsend.markOf({ refusals: 2, fallback: { from: 'claude-opus-5-5', to: 'claude-opus-4-8' }, stopped: { auto: true, act: 'stop', reason: '안전장치 → claude-opus-4-8' } }) } : x));
  assert.match(ccmsend.resolve(marked, 'me-1', { list: true }).text, /cdcd8888 {2}busy · 일하는 중 · 안전장치로 끊김 2번 · 모델 바뀜 \(claude-opus-5-5 → claude-opus-4-8\) · CCM 이 자동으로 멈춤: 안전장치 → claude-opus-4-8/);
  assert.equal(ccmsend.markOf({ stopped: { by: 'Akashiq (2)', act: 'close', reason: '' } }), 'Akashiq (2) 가 끝냄');
  assert.equal(ccmsend.markOf(undefined), '');
  // remove (보관): any not yet archived, live or not; an archived one leaves list but still takes a message (main takes it out)
  assert.equal(ccmsend.resolve(all, 'me-1', { act: 'remove', to: 'off', text: '끝남' }).target.short, 'dddd4444');
  const arch = all.map((x) => (x.short === 'ffff6666' ? { ...x, archived: { by: 'mate', at: 1 } } : x));
  assert.match(ccmsend.resolve(arch, 'me-1', { act: 'remove', to: 'nap' }).error, /이미 보관했습니다/);
  assert.doesNotMatch(ccmsend.resolve(arch, 'me-1', { list: true }).text, /ffff6666/);
  assert.equal(ccmsend.resolve(arch, 'me-1', { to: 'nap', text: '하나 더' }).target.short, 'ffff6666');
  assert.equal(ccmsend.resolve(all, 'me-1', { to: 'term', text: '(회신) 끝' }).reply, true);
  assert.equal(ccmsend.resolve(all, 'me-1', { to: 'term', text: '다음 일' }).reply, false);
  assert.equal(ccmsend.markOf({ stopped: { by: 'mate', act: 'remove' } }), 'mate 가 보관');
  assert.match(ccmsend.posted('보냄: term (eeee5555)', { waiting: true }), /우편함에 넣음 — 쉬고 있으면 바로/);
  assert.match(ccmsend.posted('보냄: term (eeee5555)', { waiting: false }), /아직 받을 준비가 안 됐습니다/);
});

// the inbox watcher the Stop hook runs: wakes the session (exit 2, the message on stderr) with what is waiting or arrives,
// and steps aside (exit 0) for the next turn's watcher
test('ccm-send inbox: post() and the watcher the Stop hook runs', { skip: process.platform === 'win32' }, async () => {
  const ccmsend = require('../src/ccmsend'), sid = '0123abcd-4567-89ef-0123-456789abcdef';
  // a profile as Claude Code lays it out: the watcher in skills/, the session's pid file (its parent's) in sessions/
  const mk = (entrypoint) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmi-')), sh = path.join(root, 'skills', 'ccm-send', 'ccm-inbox');
    fs.mkdirSync(path.dirname(sh), { recursive: true }); fs.mkdirSync(path.join(root, 'sessions')); fs.writeFileSync(sh, ccmsend.INBOX_SH);
    const pidFile = (pid) => fs.writeFileSync(path.join(root, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId: sid, kind: 'interactive', entrypoint }));
    pidFile(process.pid); // the watch() below runs as this process's child
    return { sh, pidFile };
  };
  const { sh, pidFile } = mk('cli');
  const watch = (file = sh) => {
    const p = spawn('/bin/sh', ['-c', `exec /bin/sh '${file}'`]), r = { err: '', done: new Promise((ok) => p.on('close', ok)) };
    p.stderr.on('data', (d) => { r.err += d; }); p.stdin.end(JSON.stringify({ session_id: sid, hook_event_name: 'Stop' }) + '\n');
    return r;
  };
  const box = path.join(process.env.HOME, '.ccm-host', 'inbox', sid), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  assert.equal(await watch(mk('sdk-cli').sh).done, 0); // claude -p · SDK sessions wait for their hooks: the watcher leaves at once
  assert.deepEqual(ccmsend.post(sid, '[A (aaaa1111) → B] 먼저 온 것'), { waiting: false }); // nobody waits yet: kept
  const w = watch();
  assert.equal(await w.done, 2); assert.match(w.err, /^ccm-send :: [^\n]*세션 간 메시지[^\n]*\n\[A \(aaaa1111\) → B\] 먼저 온 것\n$/); // where it came from, then the message
  assert.deepEqual(fs.readdirSync(box).filter((f) => f.endsWith('.txt')), []); // read once
  const a = watch(); await sleep(500);
  const b = watch(); // the next turn's watcher
  assert.equal(await a.done, 0);
  assert.deepEqual(ccmsend.post(sid, '둘째'), { waiting: true });
  assert.equal(await b.done, 2); assert.match(b.err, /^ccm-send :: [^\n]*\n둘째\n$/);
  assert.throws(() => ccmsend.post('../../etc', 'x'), /bad session id/);
  // the session (the watcher's parent) is gone: the watcher stops and takes its empty inbox away
  const sid2 = 'fedc0000-4567-89ef-0123-456789abcdef', input = path.join(path.dirname(sh), 'in.json'), box2 = path.join(process.env.HOME, '.ccm-host', 'inbox', sid2);
  fs.writeFileSync(input, JSON.stringify({ session_id: sid2 }) + '\n');
  pidFile(spawn('/bin/sh', ['-c', `/bin/sh '${sh}' < '${input}' & sleep 2`], { stdio: 'ignore' }).pid); // the watcher's parent lives 2 s
  await sleep(1000);
  assert.ok(fs.existsSync(path.join(box2, '.waiter')));
  for (let i = 0; i < 50 && fs.existsSync(box2); i++) await sleep(100);
  assert.ok(!fs.existsSync(box2));
});

test('ccm-send: Codex gets the same command (sandbox note, no hook) where ~/.codex exists, and a Codex session sends as itself', { skip: process.platform === 'win32' }, async () => {
  const ccmsend = require('../src/ccmsend'), codexDir = path.join(process.env.HOME, '.codex');
  fs.mkdirSync(codexDir, { recursive: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmx-')), rex = { hooks: [{ type: 'command', command: 'rex session-start', timeout: 5 }] };
  fs.writeFileSync(path.join(codexDir, 'hooks.json'), JSON.stringify({ hooks: { SessionStart: [rex] } }));
  ccmsend.install({ profiles: [], userData: root, sock: '/tmp/t.sock', name: 'ccm-send' });
  ccmsend.install({ profiles: [], userData: root, sock: '/tmp/t.sock', name: 'ccm-send' }); // again: no duplicate
  const hooks = () => JSON.parse(fs.readFileSync(path.join(codexDir, 'hooks.json'), 'utf8')).hooks;
  assert.deepEqual(hooks().SessionStart[0], rex); assert.equal(hooks().SessionStart.length, 2);
  for (const ev of ['Stop', 'UserPromptSubmit']) { assert.equal(hooks()[ev].length, 1); assert.match(hooks()[ev][0].hooks[0].command, /--codex-hook ccm-send$/); }
  // the hook: nothing waiting → no output; waiting → Stop continues the turn with it, a prompt gets it as context, once
  const sid = '01a25039-39db-7a51-ab1d-7f043257d1fa', hook = (ev) => ccmsend.codexHook(JSON.stringify({ session_id: sid, hook_event_name: ev }));
  assert.equal(hook('Stop'), '');
  ccmsend.post(sid, '[A (aaaa) → B] 안녕');
  const stop = JSON.parse(hook('Stop'));
  assert.equal(stop.decision, 'block'); assert.match(stop.reason, /ccm-send ::[\s\S]*\[A \(aaaa\) → B\] 안녕/);
  assert.equal(hook('Stop'), '');
  ccmsend.post(sid, '둘째');
  assert.match(JSON.parse(hook('UserPromptSubmit')).hookSpecificOutput.additionalContext, /둘째/);
  const d = path.join(codexDir, 'skills', 'ccm-send'), md = fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8');
  assert.match(md, /샌드박스 밖 실행 승인/); assert.ok(fs.existsSync(path.join(d, 'ccm-send'))); assert.ok(!fs.existsSync(path.join(d, 'ccm-inbox')));
  assert.ok(!fs.existsSync(path.join(codexDir, 'rules'))); // 샌드박스를 푸는 규칙은 깔지 않는다
  const app = await fakeApp(() => ({ text: '보냄' }));
  try {
    const env = { ...process.env, CODEX_THREAD_ID: '01a25039-39db-7a51-ab1d-7f043257d1fa' }; delete env.CLAUDE_CODE_SESSION_ID;
    await new Promise((r) => spawn(process.execPath, [path.join(__dirname, '../src/ccmsend.js'), app.sock, 'CCM', '안녕'], { env }).on('close', r));
    assert.equal(app.got[0].me, '01a25039-39db-7a51-ab1d-7f043257d1fa');
  } finally { app.close(); }
  ccmsend.postCli('codex', sid, '셋째'); assert.match(hook('Stop'), /셋째/); // our hook reads there
  ccmsend.uninstall({ profiles: [], name: 'ccm-send' });
  assert.ok(!fs.existsSync(d));
  assert.deepEqual(hooks(), { SessionStart: [rex] }); // ours gone, Rex's stays
  assert.throws(() => ccmsend.postCli('codex', sid, '넷째'), /CCM 탭에서/); assert.equal(hook('Stop'), ''); // nobody would read it: said so, nothing left behind
});

test('ccm-send: agy gets the skill (sandbox note) and its own hook group where ~/.gemini exists; the hook hands waiting mail over, an agy conversation sends as itself', { skip: process.platform === 'win32' }, async () => {
  const ccmsend = require('../src/ccmsend'), conf = path.join(process.env.HOME, '.gemini', 'config'), file = path.join(conf, 'hooks.json');
  fs.mkdirSync(conf, { recursive: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccma-')), orca = { PreInvocation: [{ type: 'command', command: 'orca pre', timeout: 5 }] }, hooks = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ 'orca-status': orca }));
  ccmsend.install({ profiles: [], userData: root, sock: '/tmp/t.sock', name: 'ccm-send' });
  ccmsend.install({ profiles: [], userData: root, sock: '/tmp/t.sock', name: 'ccm-send' }); // again: same group
  assert.deepEqual(hooks()['orca-status'], orca);
  assert.deepEqual(Object.keys(hooks()['ccm-send']).sort(), ['PreInvocation', 'SessionStart', 'Stop']);
  const d = path.join(conf, 'skills', 'ccm-send'), sh = path.join(d, 'ccm-agy-hook');
  assert.match(fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8'), /BypassSandbox/);
  // the hook as agy runs it: nothing waiting → {} from sh alone; waiting → Stop goes on with it, a model call gets it as the user's step, once
  const sid = '604342d4-7ca0-4b6d-ba7f-97408405c222', run = (ev) => JSON.parse(spawnSync('/bin/sh', [sh], { input: JSON.stringify({ conversationId: sid, hookEventName: ev }) }).stdout.toString());
  assert.deepEqual(run('Stop'), {});
  ccmsend.post(sid, '[A (aaaa) → B] 안녕');
  const stop = run('Stop');
  assert.equal(stop.decision, 'continue'); assert.match(stop.reason, /ccm-send ::[\s\S]*\[A \(aaaa\) → B\] 안녕/);
  assert.deepEqual(run('Stop'), {});
  ccmsend.post(sid, '둘째');
  assert.match(run('PreInvocation').injectSteps[0].userMessage, /둘째/);
  const other = '11111111-2222-3333-4444-555555555555';
  ccmsend.post(other, '남의 것'); assert.deepEqual(run('PreInvocation'), {}); // another conversation's mail stays in its inbox
  assert.equal(fs.readdirSync(path.join(process.env.HOME, '.ccm-host', 'inbox', other)).filter((n) => n.endsWith('.txt')).length, 1);
  // a sub-agent's command sends as the conversation CCM lists (the root one)
  const app = await fakeApp(() => ({ text: '보냄' }));
  try {
    const env = { ...process.env, ANTIGRAVITY_CONVERSATION_ID: other, ANTIGRAVITY_ROOT_CONVERSATION_ID: sid }; delete env.CLAUDE_CODE_SESSION_ID; delete env.CODEX_THREAD_ID;
    await new Promise((r) => spawn(process.execPath, [path.join(__dirname, '../src/ccmsend.js'), app.sock, 'CCM', '안녕'], { env }).on('close', r));
    assert.equal(app.got[0].me, sid);
  } finally { app.close(); }
  const all = [{ sessionId: sid, short: '604342d4', name: 'calc', provider: 'agy', profile: 'agy', kind: 'agy', live: true, cwd: '/w' }, { sessionId: 'c-1', short: 'cccc1111', name: 'CCM', kind: 'background', live: true, cwd: '/w' }];
  assert.match(ccmsend.resolve(all, 'c-1', { list: true }).text, /604342d4 {2}calc \(agy\)/);
  assert.equal(ccmsend.resolve(all, sid, { to: 'api', text: 'x', cwd: '/w' }).create.profile, undefined); // an agy sender's new session: the default profile
  ccmsend.postCli('agy', sid, '셋째'); assert.match(run('Stop').reason, /셋째/);
  ccmsend.uninstall({ profiles: [], name: 'ccm-send' });
  assert.ok(!fs.existsSync(d));
  assert.deepEqual(hooks(), { 'orca-status': orca }); // ours gone, Orca's stays
  assert.throws(() => ccmsend.postCli('agy', sid, '넷째'), /agy .*CCM 탭에서/);
  fs.writeFileSync(file, JSON.stringify({ 'ccm-send': orca })); // a group of that name that is not ours: left alone
  ccmsend.install({ profiles: [], userData: root, sock: '/tmp/t.sock', name: 'ccm-send' });
  ccmsend.uninstall({ profiles: [], name: 'ccm-send' });
  assert.deepEqual(hooks(), { 'ccm-send': orca });
});

test('ccm-show: an Office document opens as its Quick Look preview (all pages, named after it); other files as they are', { skip: process.platform !== 'darwin' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmb-doc-')), txt = path.join(root, 'memo.txt'), doc = path.join(root, '회의록.docx');
  fs.writeFileSync(txt, '분기 실적 메모\n다음 분기 계획\n');
  assert.equal(spawnSync('/usr/bin/textutil', ['-convert', 'docx', '-output', doc, txt]).status, 0);
  browserctl.init({ userData: path.join(root, 'user data'), dev: false, profiles: () => [], enabled: () => true });
  assert.equal(await browserctl.viewable(txt), txt);
  const html = await browserctl.viewable(doc);
  assert.equal(path.basename(html), '회의록.docx.html');
  assert.match(fs.readFileSync(html, 'utf8'), /분기 실적 메모[^]*다음 분기 계획/);
  fs.writeFileSync(path.join(root, 'bad.pptx'), 'not a zip');
  await assert.rejects(browserctl.viewable(path.join(root, 'bad.pptx')), /미리보기를 만들지 못했습니다/);
  // a shape comes out of Quick Look as a PDF image (blank in Chromium) → PNG; Office's own fonts are pointed at when installed
  const deck = fs.readFileSync(await browserctl.viewable(path.join(__dirname, 'fixtures', 'shape.pptx')), 'utf8');
  assert.doesNotMatch(deck, /src="[^"]*\.pdf"/);
  assert.match(deck, /src="Attachment\d+\.pdf\.png"/);
  if (['PowerPoint', 'Word', 'Excel'].some((a) => fs.existsSync(`/Applications/Microsoft ${a}.app/Contents/Resources/applicationfontmetadata.json`)))
    assert.match(deck, /@font-face \{ font-family: "Calibri"; src: url\("file:\/\/\/Applications\/Microsoft[^"]*\/DFonts\/Calibri\.ttf"\); font-weight: 400; font-style: normal; \}/);
});

test('ccm-send: safeguard events from transcript lines (fields, not notice text) and the owners record', () => {
  const ccmsend = require('../src/ccmsend');
  const L = (o) => JSON.stringify(o);
  const lines = [
    L({ type: 'assistant', message: { model: 'claude-opus-5-5', stop_reason: 'refusal', content: [] } }),
    L({ type: 'system', subtype: 'informational', level: 'notice', content: 'safeguards stopped this response' }),
    L({ type: 'system', subtype: 'model_refusal_fallback', level: 'warning', trigger: 'refusal', scope: 'session', originalModel: 'claude-opus-5-5', fallbackModel: 'claude-opus-4-8', apiRefusalCategory: 'cyber' }),
    L({ type: 'assistant', message: { model: 'claude-opus-4-8', stop_reason: 'tool_use', content: [{ type: 'text', text: 'the word refusal in an answer' }] } }),
    L({ type: 'user', message: { content: 'stop_reason refusal model_refusal_fallback' } }),
    '{ broken refusal',
  ].join('\n');
  assert.deepEqual(ccmsend.safeguards(lines), [{ kind: 'refusal', model: 'claude-opus-5-5' }, { kind: 'fallback', from: 'claude-opus-5-5', to: 'claude-opus-4-8', category: 'cyber' }]);
  assert.deepEqual(ccmsend.safeguards(''), []);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ccmo-')), 'ccmsend-owners.json'), now = Date.now();
  assert.deepEqual(ccmsend.owners(file), {}); // none yet
  const o = { [ccmsend.ownKey({ short: 'f3cb3828' })]: { owner: { sessionId: 'd75d359b-x' }, child: 'f3cb3828', created: now }, ':old00000': { created: now - 15 * 864e5 } };
  ccmsend.saveOwners(file, o, now);
  assert.deepEqual(Object.keys(ccmsend.owners(file)), [':f3cb3828']); // over 14 days: gone
  assert.equal(ccmsend.ownKey({ machine: 'MAC_M1', short: 'abcd1234' }), 'MAC_M1:abcd1234');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('ccm-send: the folder-trust question — Enter only once Yes is the chosen line (agy: Yes first; Claude Code in a repo: No first)', () => {
  const ccmsend = require('../src/ccmsend');
  const agy = [' Do you trust the contents of this project?', ' > Yes, I trust this folder', '   No, exit', ' ↑/↓ Navigate · enter Confirm'];
  assert.equal(ccmsend.trustPick(agy), 'yes');
  const claude = [' Quick safety check: Is this a project you created or one you trust?', ' ❯ No, exit', '   Yes, I trust this folder and its repository', ' enter to confirm · esc to cancel'];
  assert.equal(ccmsend.trustPick(claude), 'down');
  assert.equal(ccmsend.trustPick([' ❯ 1. Yes, I trust this folder', '   2. No, exit']), 'yes');
  assert.equal(ccmsend.trustPick(['   Yes, I trust this folder', ' › No, exit']), 'up');
  assert.equal(ccmsend.trustPick(['   Yes, I trust this folder', '   No, exit']), null); // no choice drawn yet: nothing pressed
  assert.equal(ccmsend.trustPick([' > hello', ' Welcome to the Antigravity CLI']), null);
  assert.equal(ccmsend.trustPick(null), null);
});
test('ccm-send 자동 정리: after a (회신), quiet for the set hours, not working · waiting · on screen', () => {
  const ccmsend = require('../src/ccmsend'), H = 3600e3, now = 100 * H;
  const S = (short, o = {}) => ({ sessionId: `id-${short}`, short, name: short, live: true, kind: 'background', lastActivity: now - 30 * H, ...o });
  const all = [S('aaaa0001'), S('aaaa0002', { status: 'busy' }), S('aaaa0003', { state: 'blocked' }), S('aaaa0004'), S('aaaa0005', { lastActivity: now - 2 * H }), S('aaaa0006'), S('aaaa0007'), S('aaaa0008', { machine: 'MAC_M1' })];
  const E = (child, o = {}) => ({ owner: { sessionId: 'maker' }, child, machine: '', created: 0, repliedAt: now - 25 * H, ...o });
  const o = { a1: E('aaaa0001'), a2: E('aaaa0002'), a3: E('aaaa0003'), a4: E('aaaa0004', { repliedAt: undefined }), a5: E('aaaa0005'), a6: E('aaaa0006', { lastSentAt: now - 3 * H }), a7: E('aaaa0007', { archived: { at: 1 } }), a8: E('aaaa0008', { machine: 'MAC_M1' }), a9: E('aaaa0001') };
  const due = (opt) => ccmsend.sweepDue(o, all, { now, ...opt }).map(({ t }) => t.short);
  // 1 · 8 (a 원격 PC's) · 9 (same session, second record) :: 2 working, 3 waiting, 4 never answered, 5 active 2h ago, 6 sent to 3h ago, 7 archived
  assert.deepEqual(due({ hours: 24 }), ['aaaa0001', 'aaaa0008', 'aaaa0001']);
  assert.deepEqual(due({ hours: 24, sel: 'id-aaaa0001' }), ['aaaa0008']); // the tab on the user's screen is left alone
  // an hour: not one the user typed into after its (회신), nor one whose own background work runs (a day for those); an older (회신) does not answer a newer message
  const one = (t, e = {}) => ccmsend.sweepDue({ x: E('c1', { repliedAt: now - 2 * H, ...e }) }, [S('c1', { lastActivity: now - 2 * H, ...t })], { hours: 1, now }).length;
  assert.deepEqual([one({}), one({ historyLastTs: now - 1.5 * H }), one({ bgWork: true }), one({}, { lastSentAt: now - 1.8 * H }), one({ historyLastTs: now - 2 * H }), one({ provider: 'codex', lastActivity: now - 1.5 * H })], [1, 0, 0, 0, 1, 0]);
  assert.match(ccmsend.doneHint('aaaa0001', 1), /remove aaaa0001[\s\S]*1시간 뒤/); assert.doesNotMatch(ccmsend.doneHint('aaaa0001', 0), /시간 뒤/);
  o.a8.solo = 1; assert.deepEqual(due({ hours: 24, sel: 'id-aaaa0001' }), []); delete o.a8.solo; // 단독 세션으로 분리: the user's own now
  assert.deepEqual(due({ hours: 0 }), []); // 끔
  assert.deepEqual(due({ hours: 72 }), []);
  // 회신 없이 꺼진 것: the maker is asked once while it rests; with the maker off or gone it is archived
  const all2 = [S('maker001', { sessionId: 'maker' }), S('makeroff', { sessionId: 'off', live: false }), ...['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'].map((k) => S(k, { live: false })), S('b9'), S('b10', { status: 'busy' }), S('b11', { job: { needs: 'x' } })];
  all2.find((s) => s.short === 'b3').lastActivity = now - 2 * H;
  const U = (child, o2 = {}) => E(child, { repliedAt: undefined, ...o2 });
  const o2 = { b1: U('b1'), b2: U('b2', { askedAt: 1 }), b3: U('b3'), b4: U('b4', { owner: { sessionId: 'off' } }), b5: U('b5', { owner: { sessionId: 'deleted' } }), b6: U('b6', { solo: 1 }), b7: U('b7', { lastSentAt: now - H }), b8: E('b8'), b9: U('b9'), b10: U('b10'), b11: U('b11') };
  const late = (opt, list = all2) => { const r = ccmsend.sweepAsk(o2, list, { now, hours: 24, ...opt }); return [r.ask.map(([m, l]) => [m.short, l.map(({ t }) => t.short)]), r.gone.map(({ t }) => t.short)]; };
  assert.deepEqual(late(), [[['maker001', ['b1', 'b9']]], ['b4', 'b5']]); // 2 asked before, 3 active 2h ago, 6 solo, 7 sent to 1h ago, 8 answered (sweepDue's), 9 running but resting, 10 working, 11 waiting for an answer
  assert.deepEqual(late({ sel: 'id-b4' }), [[['maker001', ['b1', 'b9']]], ['b5']]);
  assert.deepEqual(late({}, all2.map((s) => (s.sessionId === 'maker' ? { ...s, status: 'busy' } : s))), [[], ['b4', 'b5']]); // a working maker is asked later
  assert.deepEqual(late({ hours: 0 }), [[], []]);
  // an archived record outlives the 14 days: the session stays hidden until the user deletes it
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ccmo-')), 'o.json');
  ccmsend.saveOwners(file, { ':x1': { created: 0, archived: { at: 1 } }, ':x2': { created: 0 } }, 30 * 864e5);
  assert.deepEqual(Object.keys(ccmsend.owners(file)), [':x1']);
});

test('ccm-send inbox watcher in node (Windows): finds its session by id, wakes with the message, gives way, ends with the session', async () => {
  const ccmsend = require('../src/ccmsend'), { spawn } = require('child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-')), prof = path.join(root, 'prof'), inbox = path.join(root, 'inbox'), sid = '11111111-2222-3333-4444-555555555555';
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']); // stands in for the claude process
  fs.mkdirSync(path.join(prof, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(prof, 'sessions', `${child.pid}.json`), JSON.stringify({ pid: child.pid, sessionId: sid, entrypoint: 'cli' }));
  const input = JSON.stringify({ session_id: sid, hook_event_name: 'Stop' }), o = { input, profileDir: prof, inbox, poll: 30, tries: 2 };
  try {
    assert.deepEqual(await ccmsend.inboxWait({ ...o, input: '{}' }), { code: 0 });
    const w = ccmsend.inboxWait(o);
    await new Promise((r) => setTimeout(r, 80));
    fs.writeFileSync(path.join(inbox, sid, '1-a.txt'), '[A (aaaa) → 나] 첫째'); fs.writeFileSync(path.join(inbox, sid, '2-b.txt'), '둘째');
    const r = await w;
    assert.equal(r.code, 2); assert.match(r.text, /^ccm-send :: [^]*\n\[A \(aaaa\) → 나\] 첫째\n둘째\n$/);
    assert.deepEqual(fs.readdirSync(path.join(inbox, sid)).filter((n) => n.endsWith('.txt')), []);
    const w2 = ccmsend.inboxWait(o); await new Promise((r) => setTimeout(r, 80));
    fs.writeFileSync(path.join(inbox, sid, '.waiter'), '999999'); // the next turn's watcher
    assert.deepEqual(await w2, { code: 0 });
    const w3 = ccmsend.inboxWait(o); await new Promise((r) => setTimeout(r, 80));
    child.kill(); await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(await w3, { code: 0 }); assert.ok(!fs.existsSync(path.join(inbox, sid)), 'its empty folder goes with the session');
    fs.writeFileSync(path.join(prof, 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: sid, entrypoint: 'sdk-ts' }));
    assert.deepEqual(await ccmsend.inboxWait(o), { code: 0 }, 'not a terminal session (claude -p · SDK): no wait');
  } finally { child.kill(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('ccm-send on Windows: sh wrapper with Git Bash else .cmd, one hook per event that follows the exe, kept apart from the DEV one', () => {
  const ccmsend = require('../src/ccmsend'), { spawnSync, spawn } = require('child_process');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'winsend-')), p = { id: 'default', dir: path.join(root, 'prof') }, sf = path.join(p.dir, 'settings.json');
  fs.mkdirSync(p.dir, { recursive: true });
  fs.writeFileSync(sf, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }));
  const o = { name: 'ccm-send', exe: 'C:\\Program Files\\CCM\\app-1\\Claude Code Manager.exe', js: path.join(__dirname, '../src/ccmsend.js'), sock: '\\\\.\\pipe\\ccm-team-x', bash: 'C:\\Git\\bin\\bash.exe' };
  const hooks = (ev) => JSON.parse(fs.readFileSync(sf, 'utf8')).hooks?.[ev] || [], ours = (ev, n = 'ccm-send') => hooks(ev).filter((e) => JSON.stringify(e).includes(`# ccm-inbox:${n}:`));
  try {
    ccmsend.writeSkillWin([p], o);
    const d = path.join(p.dir, 'skills', 'ccm-send');
    assert.equal(fs.readFileSync(path.join(d, 'ccm-send'), 'utf8'), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec 'C:\\Program Files\\CCM\\app-1\\Claude Code Manager.exe' '${o.js}' '\\\\.\\pipe\\ccm-team-x' "$@"\n`);
    assert.match(fs.readFileSync(path.join(d, 'ccm-send.cmd'), 'utf8'), /^@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"C:\\Program Files\\CCM\\app-1\\Claude Code Manager\.exe" ".*" "\\\\\.\\pipe\\ccm-team-x" %\*\r\n$/);
    const md = fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8'); assert.ok(md.includes(`"${path.join(d, 'ccm-send')}" list`) && !md.includes('PowerShell'));
    for (const ev of ['Stop', 'SessionStart']) { assert.equal(ours(ev).length, 1); assert.equal(ours(ev)[0].hooks[0].shell, 'bash'); assert.equal(ours(ev)[0].hooks[0].asyncRewake, true); }
    assert.equal(hooks('Stop').length, 2, "the user's own hook stays");
    ccmsend.writeSkillWin([p], { ...o, name: 'ccm-send-dev' }); // the DEV app's: its own entry, not taking ours
    ccmsend.writeSkillWin([p], { ...o, exe: o.exe.replace('app-1', 'app-2') }); // after an update: replaced, not added
    assert.equal(ours('Stop').length, 1); assert.match(ours('Stop')[0].hooks[0].command, /app-2/); assert.equal(ours('Stop', 'ccm-send-dev').length, 1);
    // the hook command as Git Bash runs it (bash here, node standing in for CCM's exe): wakes with the message, exit 2
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)']), sid = 'aaaaaaaa-2222-3333-4444-555555555555', box = path.join(os.homedir(), '.ccm-host', 'inbox', sid);
    try {
      fs.mkdirSync(path.join(p.dir, 'sessions'), { recursive: true }); fs.writeFileSync(path.join(p.dir, 'sessions', `${child.pid}.json`), JSON.stringify({ pid: child.pid, sessionId: sid, entrypoint: 'cli' }));
      fs.mkdirSync(box, { recursive: true }); fs.writeFileSync(path.join(box, '1-x.txt'), "[A (aaaa) → B] it's & | 됨");
      const cmd = ours('Stop')[0].hooks[0].command.replace(/'C:\\Program Files\\CCM\\app-2\\Claude Code Manager\.exe'/, `'${process.execPath}'`);
      const r = spawnSync('bash', ['-c', cmd], { input: JSON.stringify({ session_id: sid }), encoding: 'utf8', timeout: 20000 });
      assert.equal(r.status, 2, r.stderr); assert.match(r.stderr, /\[A \(aaaa\) → B\] it's & \| 됨/);
    } finally { child.kill(); fs.rmSync(box, { recursive: true, force: true }); }
    ccmsend.writeSkillWin([p], { ...o, bash: '' }); // no Git Bash: the .cmd and PowerShell
    assert.ok(fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8').includes(`"${path.join(d, 'ccm-send.cmd')}" list`) && fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8').includes('## Windows (PowerShell)'));
    assert.equal(ours('Stop').length, 1); assert.equal(ours('Stop')[0].hooks[0].shell, 'powershell'); assert.match(ours('Stop')[0].hooks[0].command, /^\$env:ELECTRON_RUN_AS_NODE='1'; & 'C:\\Program Files.*' --inbox '.*'; exit \$LASTEXITCODE # ccm-inbox:ccm-send:$/);
    const setHookOff = () => { const ccm = require('../src/ccmsend'); Object.defineProperty(process, 'platform', { value: 'win32' }); try { ccm.uninstall({ profiles: [p], name: 'ccm-send' }); } finally { Object.defineProperty(process, 'platform', { value: 'darwin' }); } };
    setHookOff();
    assert.equal(ours('Stop').length, 0); assert.equal(ours('Stop', 'ccm-send-dev').length, 1); assert.ok(hooks('Stop').some((e) => JSON.stringify(e).includes('echo mine')));
    assert.ok(!fs.existsSync(d));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('ccm-send on Windows: the Codex · agy skill (.cmd, sandbox note) only where that CLI is used; a Codex sandbox is known by its account', () => {
  const ccmsend = require('../src/ccmsend');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'winclis-')), codex = path.join(root, '.codex', 'skills'), agy = path.join(root, 'gemini', 'config', 'skills');
  const o = { name: 'ccm-send', exe: 'C:\\CCM\\Claude Code Manager.exe', js: 'C:\\u\\ccm-send.js', sock: '\\\\.\\pipe\\ccm-team-x' };
  try {
    fs.mkdirSync(path.dirname(codex), { recursive: true }); // Codex is used here, agy is not
    ccmsend.writeCliSkillsWin(o, [[codex, 'Codex', ccmsend.CODEX_NOTE_WIN], [agy, 'agy', ccmsend.AGY_NOTE]]);
    const d = path.join(codex, 'ccm-send'), md = fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8');
    assert.equal(fs.readFileSync(path.join(d, 'ccm-send.cmd'), 'utf8'), '@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"C:\\CCM\\Claude Code Manager.exe" "C:\\u\\ccm-send.js" "\\\\.\\pipe\\ccm-team-x" %*\r\n');
    assert.ok(fs.existsSync(path.join(d, 'ccm-send')));
    assert.ok(md.includes(`"${path.join(d, 'ccm-send.cmd').split('\\').join('/')}" list`) && md.includes('## Windows (PowerShell)') && md.includes('require_escalated') && md.includes('Claude Code · Codex 세션'));
    assert.ok(!fs.existsSync(path.dirname(agy)), 'no agy folder is made on a PC without agy');
    assert.equal(ccmsend.codexBoxed({ CODEX_SANDBOX: 'seatbelt' }, 'me'), true);
    assert.equal(ccmsend.codexBoxed({}, 'CodexSandboxOffline'), true);
    assert.equal(ccmsend.codexBoxed({ CODEX_THREAD_ID: 'x' }, 'me'), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
