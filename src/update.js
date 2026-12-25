'use strict';
// App updates without a server: the public repo's GitHub Release feed. `latest` asks releases/latest (no token; 60 calls/h is
// plenty for a check at start and every few hours), compares the tag with the running version and picks this machine's
// installer among the assets. `fetchAsset` streams it into a folder and checks it against the release's <name>.sha256.
// macOS: `installMac` swaps the app in place and reopens it. Windows: `installWin` runs the NSIS installer silently once the app
// has exited, and the installer relaunches it. Elsewhere the file is opened.
const https = require('https'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const REPO = 'suslmk-lee/claude-code-manager';
const UA = 'claude-code-manager';
const nums = (v) => (String(v || '').match(/\d+/g) || []).slice(0, 3).map(Number);
// is the tag's x.y.z above the current version's?
function newer(current, tag) { const a = nums(current), b = nums(tag); for (let i = 0; i < 3; i++) { const d = (b[i] || 0) - (a[i] || 0); if (d) return d > 0; } return false; }
// the installer for this machine: macOS → the dmg for its arch (or an unmarked one), Windows → the exe
function pickAsset(assets, platform = process.platform, arch = process.arch) {
  const all = (assets || []).filter((a) => a && a.name);
  if (platform === 'darwin') { const dmgs = all.filter((a) => /\.dmg$/i.test(a.name)); return dmgs.find((a) => a.name.includes(arch)) || dmgs.find((a) => !/arm64|x64|x86/.test(a.name)) || null; }
  if (platform === 'win32') { const exes = all.filter((a) => /\.exe$/i.test(a.name)); return exes.find((a) => /setup/i.test(a.name)) || exes[0] || null; } // not the .sha256 / .blockmap beside it
  return null;
}
function getJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'user-agent': UA, accept: 'application/vnd.github+json' }, timeout: 15000 }, (res) => {
      let b = ''; res.setEncoding('utf8'); res.on('data', (d) => { b += d; });
      res.on('end', () => { if (res.statusCode !== 200) return reject(new Error(`http ${res.statusCode}`)); try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}
// the release body has a "## vX.Y.Z · 날짜" section for each recent version (scripts/release-notes.js): the ones newer than this
// app, so a skipped version's changes show too. A body without such sections (older releases) as it is
function notesSince(body, current) {
  const parts = String(body || '').split(/^(?=## v\d)/m);
  if (parts.length < 2) return parts[0].trim();
  return parts.filter((p) => { const m = /^## (v[\d.]+)/.exec(p); return m && newer(current, m[1]); }).join('').trim();
}
let memo = { at: 0, v: null };
async function latest(current, { force = false, fetch = getJson } = {}) {
  if (!force && memo.v && Date.now() - memo.at < 3600000) return memo.v;
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
  const asset = pickAsset(r.assets), sum = asset && (r.assets || []).find((a) => a && a.name === `${asset.name}.sha256`);
  const v = { tag: r.tag_name || '', version: String(r.tag_name || '').replace(/^v/, ''), newer: newer(current, r.tag_name), name: r.name || r.tag_name || '', notes: notesSince(r.body, current), url: r.html_url || `https://github.com/${REPO}/releases`,
    publishedAt: r.published_at || null, asset: asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size || 0, sha256: sum ? sum.browser_download_url : null } : null, checkedAt: Date.now() };
  memo = { at: Date.now(), v };
  return v;
}
// GitHub asset URLs redirect to objects.githubusercontent.com: follow up to 5 hops; progress(received, total)
function download(url, dest, progress, hops = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'user-agent': UA }, timeout: 30000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 5) { res.resume(); return resolve(download(res.headers.location, dest, progress, hops + 1)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`http ${res.statusCode}`)); }
      const total = Number(res.headers['content-length']) || 0; let got = 0;
      const tmp = `${dest}.part`, out = fs.createWriteStream(tmp);
      res.on('data', (d) => { got += d.length; if (progress) progress(got, total); });
      res.pipe(out);
      out.on('finish', () => fs.rename(tmp, dest, (e) => (e ? reject(e) : resolve(dest))));
      out.on('error', reject); res.on('error', reject);
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}
const sha256 = (file) => new Promise((resolve, reject) => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject); });
// progress({ phase: 'download', got, total } · { phase: 'verify' }). A release with <name>.sha256 (from 0.1.128) must match it
async function fetchAsset(info, dir, progress) {
  if (!info || !info.asset) throw new Error('이 플랫폼용 설치 파일이 릴리스에 없습니다');
  const dest = path.join(dir || path.join(os.homedir(), 'Downloads'), info.asset.name);
  await download(info.asset.url, dest, (got, total) => progress?.({ phase: 'download', got, total }));
  if (info.asset.sha256) {
    progress?.({ phase: 'verify' });
    const want = String(await fs.promises.readFile(await download(info.asset.sha256, `${dest}.sha256`), 'utf8')).trim().split(/\s+/)[0].toLowerCase();
    fs.promises.rm(`${dest}.sha256`, { force: true }).catch(() => {});
    if (want !== await sha256(dest)) { await fs.promises.rm(dest, { force: true }); throw new Error('내려받은 파일이 릴리스의 체크섬과 다릅니다. 다시 시도해 주세요'); }
  }
  return dest;
}
// ---- install without the user closing the app (macOS) ----
// The running bundle (…/Claude Code Manager.app) when it can be replaced in place: a packaged .app in a writable folder.
function macTarget(execPath = process.execPath) {
  const t = path.resolve(execPath, '../../..');
  if (process.platform !== 'darwin' || !t.endsWith('.app')) return null;
  try { fs.accessSync(path.dirname(t), fs.constants.W_OK); return t; } catch { return null; }
}
const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, (e, out, err) => (e ? reject(new Error(`${cmd}: ${String(err || e.message).trim()}`)) : resolve(out))));
// Copies the new app out of the dmg next to the old one (<app>.update) while this app still runs, so a broken download fails
// here and changes nothing. Then leaves a detached shell waiting for `pid` to exit: it swaps the folders (putting the old one
// back if the swap fails) and opens the app again. The caller quits right after.
async function installMac(dmg, target, { pid = process.pid, relaunch = true } = {}) {
  const mnt = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ccm-update-'));
  const staged = `${target}.update`;
  await run('hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-mountpoint', mnt]);
  try {
    const name = (await fs.promises.readdir(mnt)).find((f) => f.endsWith('.app'));
    if (!name) throw new Error('설치 이미지에 앱이 없습니다');
    await fs.promises.rm(staged, { recursive: true, force: true });
    await run('ditto', [path.join(mnt, name), staged]);
  } finally { await run('hdiutil', ['detach', mnt, '-force']).catch(() => {}); fs.promises.rm(mnt, { recursive: true, force: true }).catch(() => {}); }
  // the same app, intact: this app's bundle id, and a signature that checks out (ad-hoc too) whenever this app's does
  const fail = async (msg) => { await fs.promises.rm(staged, { recursive: true, force: true }); throw new Error(msg); };
  const id = (app) => run('plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', path.join(app, 'Contents', 'Info.plist')]).then((s) => s.trim(), () => null);
  const want = await id(target), got = await id(staged);
  if (want && got !== want) await fail(`설치 이미지의 앱이 이 앱이 아닙니다 (번들 ID ${got || '없음'})`);
  const signed = (app) => run('codesign', ['--verify', '--deep', '--strict', app]).then(() => null, (e) => e.message);
  if (want && !(await signed(target))) {
    const bad = await signed(staged); if (bad) await fail(`새 버전의 서명이 맞지 않습니다 (${bad})`);
    // …and by the same signer: this app's designated requirement (bundle id + certificate) holds for the new one. An ad-hoc app names
    // no signer (its requirement is its own hash), so there is nothing to compare. A release under another certificate is refused: install that one by hand
    const req = /designated => (.*)/.exec(await run('codesign', ['-d', '-r-', target]).catch((e) => fail(e.message)))?.[1];
    if (req && !/^cdhash /.test(req)) await run('codesign', ['--verify', '--strict', `-R=${req}`, staged]).catch(() => fail('새 버전에 서명한 사람이 지금 앱과 다릅니다. 설치하지 않았습니다'));
  }
  // waits up to 60 s for the app to exit; still running → gives up and removes the staged copy (never swaps a running app)
  const sh = 'n=0; while kill -0 "$2" 2>/dev/null; do n=$((n+1)); [ $n -gt 300 ] && { rm -rf "$1.update"; exit 1; }; sleep 0.2; done; rm -rf "$1.old"; mv "$1" "$1.old" && { mv "$1.update" "$1" && rm -rf "$1.old" || mv "$1.old" "$1"; }; [ "$3" = 1 ] && open "$1"';
  spawn('/bin/sh', ['-c', sh, 'sh', target, String(pid), relaunch ? '1' : '0'], { detached: true, stdio: 'ignore' }).unref();
  return target;
}
// ---- install without the user closing the app (Windows) ----
// The install folder when this is a packaged build (<dir>\Claude Code Manager.exe, not electron.exe from node_modules) in a
// writable folder: the per-user NSIS install (%LOCALAPPDATA%\Programs\Claude Code Manager), which `npm run install-app` also fills.
function winTarget(execPath = process.execPath, platform = process.platform) {
  if (platform !== 'win32' || !/^Claude Code Manager\.exe$/i.test(path.win32.basename(execPath))) return null;
  const dir = path.win32.dirname(execPath);
  try { fs.accessSync(dir, fs.constants.W_OK); return dir; } catch { return null; }
}
// A hidden PowerShell (a system binary: the app's own exe is what the installer overwrites) waits up to ~30 s for `pid`
// to exit, then runs the installer silently: /S silent, --force-run relaunches the app afterwards, /D=<dir> (last, unquoted, per
// NSIS) pins the folder. Values travel in env vars and the script in -EncodedCommand, so no path is ever pasted into code.
const WIN_PS = '$p=[int]$env:CCM_PID; for($i=0;$i -lt 150 -and (Get-Process -Id $p -ErrorAction SilentlyContinue);$i++){Start-Sleep -Milliseconds 200}; ' +
  'if(Get-Process -Id $p -ErrorAction SilentlyContinue){exit 1}; ' +
  "$a=@('/S'); if($env:CCM_RELAUNCH -eq '1'){$a+='--force-run'}; if($env:CCM_DIR){$a+=('/D='+$env:CCM_DIR)}; " +
  'Start-Process -FilePath $env:CCM_EXE -ArgumentList $a';
function installWin(exe, { pid = process.pid, relaunch = true, dir = winTarget(), spawner = spawn, env = process.env } = {}) {
  if (!exe) throw new Error('설치 파일이 없습니다');
  const ps = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(WIN_PS, 'utf16le').toString('base64')];
  // Node's detached PowerShell (no console) exits at once doing nothing, and a non-detached child dies with this process (libuv
  // job object): `cmd /c start /B` gives it a console and lets it outlive the app.
  const child = spawner(env.ComSpec || 'cmd.exe', ['/d', '/c', 'start', '""', '/B', `"${ps}"`, ...args], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true,
    env: { ...env, CCM_PID: String(pid), CCM_EXE: exe, CCM_DIR: dir || '', CCM_RELAUNCH: relaunch ? '1' : '0' } });
  if (child && child.unref) child.unref();
  return exe;
}
module.exports = { REPO, newer, notesSince, pickAsset, latest, fetchAsset, download, macTarget, installMac, winTarget, installWin, WIN_PS };
