'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { spawnSync, spawn } = require('child_process');
const browserctl = require('../src/browserctl');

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
  browserctl.uninstall();
  for (const p of profiles) assert.ok(!fs.existsSync(path.join(p.dir, 'skills', 'ccm-browser')));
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
