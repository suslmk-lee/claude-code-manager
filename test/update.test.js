'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { newer, notesSince, pickAsset, latest, fetchAsset } = require('../src/update');

test('newer compares x.y.z tags against the running version', () => {
  assert.equal(newer('0.1.7', 'v0.1.8'), true);
  assert.equal(newer('0.1.7', 'v0.1.7'), false);
  assert.equal(newer('0.1.10', 'v0.1.9'), false); // numeric, not lexical
  assert.equal(newer('0.1.7', 'v0.2.0'), true);
  assert.equal(newer('1.0.0', 'v0.9.9'), false);
  assert.equal(newer('0.1.7', ''), false);
});

test('pickAsset chooses this platform and arch', () => {
  const assets = [{ name: 'Claude Code Manager Setup 0.1.8.exe' }, { name: 'Claude Code Manager-0.1.8-arm64.dmg' }, { name: 'Claude Code Manager-0.1.8-x64.dmg' }];
  assert.equal(pickAsset(assets, 'darwin', 'arm64').name, 'Claude Code Manager-0.1.8-arm64.dmg');
  assert.equal(pickAsset(assets, 'darwin', 'x64').name, 'Claude Code Manager-0.1.8-x64.dmg');
  assert.equal(pickAsset(assets, 'win32', 'x64').name, 'Claude Code Manager Setup 0.1.8.exe');
  assert.equal(pickAsset([{ name: 'Claude Code Manager-0.1.8.dmg' }], 'darwin', 'arm64').name, 'Claude Code Manager-0.1.8.dmg'); // unmarked dmg is fine
  assert.equal(pickAsset(assets, 'linux', 'x64'), null);
});

test('latest reads the release feed once an hour and flags a newer tag', async () => {
  let calls = 0;
  const fetch = async () => { calls++; return { tag_name: 'v0.1.9', name: 'v0.1.9', body: 'notes', html_url: 'u', published_at: '2026-11-06T00:00:00Z', assets: [{ name: 'Claude Code Manager-0.1.9-arm64.dmg', browser_download_url: 'd', size: 5 }] }; };
  const a = await latest('0.1.7', { force: true, fetch });
  assert.equal(a.newer, true); assert.equal(a.version, '0.1.9');
  if (process.platform === 'darwin' && process.arch === 'arm64') assert.equal(a.asset.name, 'Claude Code Manager-0.1.9-arm64.dmg');
  await latest('0.1.7', { fetch }); assert.equal(calls, 1); // memoised
  await latest('0.1.7', { force: true, fetch }); assert.equal(calls, 2);
});

test('latest keeps the notes of the versions above this one and finds the installer checksum', async () => {
  const body = '## v0.1.9 · 2026-12-09\n\n### 새 기능\n- 셋\n\n## v0.1.8 · 2026-12-08\n\n- 둘\n\n## v0.1.7 · 2026-12-07\n\n- 하나\n';
  assert.equal(notesSince(body, '0.1.7'), '## v0.1.9 · 2026-12-09\n\n### 새 기능\n- 셋\n\n## v0.1.8 · 2026-12-08\n\n- 둘');
  assert.equal(notesSince('**Full Changelog**: x', '0.1.7'), '**Full Changelog**: x'); // older releases: as they are
  const dmg = `Claude Code Manager-0.1.9${process.arch === 'arm64' ? '-arm64' : ''}.dmg`;
  const fetch = async () => ({ tag_name: 'v0.1.9', body, assets: [{ name: dmg, browser_download_url: 'd' }, { name: `${dmg}.sha256`, browser_download_url: 's' }] });
  const a = await latest('0.1.8', { force: true, fetch });
  assert.equal(a.notes, '## v0.1.9 · 2026-12-09\n\n### 새 기능\n- 셋');
  if (process.platform === 'darwin') assert.equal(a.asset.sha256, 's');
});

test('fetchAsset checks the download against the release checksum and drops a bad one', async () => {
  const http = require('http'), https = require('https'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
  const file = Buffer.from('installer bytes'), good = crypto.createHash('sha256').update(file).digest('hex');
  let sum = good;
  const srv = http.createServer((q, r) => r.end(q.url === '/f' ? file : `${sum}  x.dmg\n`)).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`, get = https.get, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-sum-'));
  https.get = http.get; // the release host speaks https; a local http server stands in
  try {
    const info = { asset: { name: 'x.dmg', url: `${base}/f`, sha256: `${base}/s` } }, phases = [];
    const out = await fetchAsset(info, dir, (p) => phases.push(p.phase));
    assert.equal(fs.readFileSync(out, 'utf8'), 'installer bytes');
    assert.deepEqual([...new Set(phases)], ['download', 'verify']);
    sum = 'f'.repeat(64);
    await assert.rejects(fetchAsset(info, dir), /체크섬/);
    assert.ok(!fs.existsSync(out), 'a file that does not match is removed');
  } finally { https.get = get; srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('pickAsset (win32) takes the Setup exe, not its .sha256 or blockmap', () => {
  const names = ['Claude Code Manager Setup 0.1.9.exe.blockmap', 'Claude Code Manager Setup 0.1.9.exe.sha256', 'Claude Code Manager-0.1.9-arm64.dmg', 'Claude Code Manager Setup 0.1.9.exe'];
  assert.equal(pickAsset(names.map((name) => ({ name })), 'win32', 'x64').name, 'Claude Code Manager Setup 0.1.9.exe');
  assert.equal(pickAsset(names.slice(0, 2).map((name) => ({ name })), 'win32', 'x64'), null);
});

test('winTarget: only a packaged win32 build in a writable folder', () => {
  const { winTarget } = require('../src/update');
  const os = require('os'), fs = require('fs'), path = require('path');
  assert.equal(winTarget('C:\\x\\Claude Code Manager.exe', 'darwin'), null);
  assert.equal(winTarget('C:\\x\\node_modules\\electron\\dist\\electron.exe', 'win32'), null); // unpackaged dev run
  if (process.platform === 'win32') {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-wt-'));
    try { assert.equal(winTarget(path.join(d, 'Claude Code Manager.exe'), 'win32'), d); } finally { fs.rmSync(d, { recursive: true, force: true }); }
    assert.equal(winTarget('Z:\\nope\\nowhere\\Claude Code Manager.exe', 'win32'), null);
  }
});

test('installWin spawns a detached hidden PowerShell with paths in env, not in the command', () => {
  const { installWin, WIN_PS } = require('../src/update');
  let call = null;
  const spawner = (cmd, args, opts) => { call = { cmd, args, opts }; return { unref() { call.unref = true; } }; };
  const exe = 'C:\\Users\\a b\\Temp\\Claude Code Manager Setup 1.exe', dir = 'C:\\Users\\a b\\AppData\\Local\\Programs\\Claude Code Manager';
  installWin(exe, { pid: 4242, dir, spawner, env: { SystemRoot: 'C:\\Windows' } });
  assert.match(call.args.join(' '), /"C:\\Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe"/); // started through cmd /c start /B
  assert.deepEqual(call.args.slice(0, 5), ['/d', '/c', 'start', '""', '/B']);
  assert.equal(Buffer.from(call.args[call.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le'), WIN_PS);
  assert.ok(!call.args.join(' ').includes('a b'), 'no path in the arguments');
  assert.equal(call.opts.detached, true); assert.equal(call.opts.windowsHide, true); assert.equal(call.opts.stdio, 'ignore'); assert.ok(call.unref);
  assert.deepEqual([call.opts.env.CCM_PID, call.opts.env.CCM_EXE, call.opts.env.CCM_DIR, call.opts.env.CCM_RELAUNCH], ['4242', exe, dir, '1']);
  assert.match(WIN_PS, /'\/S'/); assert.match(WIN_PS, /--force-run/); assert.match(WIN_PS, /\/D=/);
  installWin(exe, { pid: 1, relaunch: false, dir: '', spawner, env: {} });
  assert.equal(call.opts.env.CCM_RELAUNCH, '0'); assert.equal(call.opts.env.CCM_DIR, '');
});
