'use strict';
const { app, BrowserWindow, ipcMain, dialog, Menu, shell, webContents, powerMonitor, powerSaveBlocker, Notification, globalShortcut, clipboard, ClipboardItem, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const pty = require('node-pty');
const data = require('./data');
const codex = require('./codex');
const agy = require('./agy');
const connections = require('./connections'); // AI 연결 꾸러미
const chat = require('./chat');
const ccmy = require('./ccmy');
const ccmymem = require('./ccmymem');
const ccmylink = require('./ccmylink');
const lab = require('./lab');
// the dev copy (npm start) runs next to the installed app on the same sessions: it keeps its own CCMy folder and never sends on its own.
// CCM_DEV=0 runs it as the installed app (its folders and skills too: not beside a running installed app); CCM_DEV_AUTO=1 only
// lifts the send block, folders stay the dev copy's — for trying 맡겨 두기 · 연결 · 협업 · 조율.
const DEV = !app.isPackaged && process.env.CCM_DEV !== '0', NO_AUTO = DEV && process.env.CCM_DEV_AUTO !== '1';
process.env.CCM_DEV = DEV ? '1' : '0'; // read by the preload
// `electron .` takes its name from package.json, so it would share the installed app's profile (settings, open tabs, caches)
if (DEV && app.getName() !== 'Electron') app.setPath('userData', path.join(app.getPath('appData'), 'Claude Code Manager DEV'));
if (DEV && !process.env.CCMY_HOME) process.env.CCMY_HOME = path.join(app.getPath('userData'), 'ccmy');
const DEV_NO_AUTO = '개발용 앱(DEV)에서는 자동 전송(맡겨 두기 · 연결 · 협업 · 조율)을 막았습니다. 설치된 앱에서 하세요.';
lab.init(app.getPath('userData')); // 실험 기능: which ones this computer has switched on
const skillstore = require('./skillstore'); // 스킬 보관함 (실험 기능 'skills'): CCMy 의 스킬 도구
skillstore.init(app.getPath('userData'));
const appusage = require('./appusage'); // 사내 앱 사용 기록 (QuantumMate)
const remote = require('./remote'); // 폰 원격 (QuantumMate 모바일)
const machines = require('./machines'); // 원격 PC (실험 기능 'remote'): 다른 PC 의 세션을 이 앱에서

data.setCacheDir(path.join(app.getPath('userData'), 'cache'));

const isMac = process.platform === 'darwin', isWin = process.platform === 'win32';
const TITLE = DEV ? 'Claude Code Manager DEV' : 'Claude Code Manager';
if (isWin) app.setAppUserModelId('local.claude-code-manager'); // = build.appId; HTML5 Notification needs it on Windows
// 한 번에 한 인스턴스만 :: 두 번째는 바로 끝내고 첫 창을 앞으로 (사용 분 중복 · 로그인 때 남은 옛 인스턴스 겹침 방지). 개발 실행은 설치 앱 옆에 띄울 수 있다
if (app.isPackaged && !app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

let win;
const ptys = new Map(); // ptyId → node-pty process
const livePtys = new Set(); // every one that has not reported its exit yet, also after the page let go of it (will-quit)
let nextPty = 1;
const send = (ch, payload) => { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); }; // pty output can arrive after the window is gone

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600,
    title: TITLE, autoHideMenuBar: !isMac, // Alt shows the menu; the app has its own header
    // macOS: transparent window so the terminal background can be see-through (투명도 slider). A transparent window has no
    // native title bar, so the traffic lights sit over the app header, which becomes the drag region (CSS -webkit-app-region).
    ...(isMac ? { transparent: true, backgroundColor: '#00000000', titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 16 } } : {}),
    ...(!isMac && !app.isPackaged ? { icon: path.join(__dirname, '..', 'build', 'icon.png') } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, webviewTag: true },
  });
  if (!isMac) { win.on('page-title-updated', (e) => e.preventDefault()); win.on('focus', () => win.flashFrame(false)); } // keep the "(n)" badge title
  // Everything the page owns dies with the page: on close, and on a reload (보기 → Reload) too. Reusing a live attach pty
  // after a reload would hand the fresh xterm a TUI whose init (alternate screen, mouse tracking…) was sent to the old one.
  const releasePageResources = () => { for (const p of ptys.values()) p.kill(); ptys.clear(); attachPtys.clear(); ptyLast.clear(); chat.closeAll(); ccmy.close(); stopTail(); };
  win.on('blur', () => send('win:rest', true)); win.on('focus', () => send('win:rest', false)); // endless animations stop while another app is in front (style.css --rest)
  win.on('closed', () => { win = null; releasePageResources(); });
  win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) releasePageResources(); });
  let goneAt = 0; // the page's process died (out of memory …): open it again, once a minute at most so a page that cannot start does not loop
  win.webContents.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || Date.now() - goneAt < 60000) return;
    goneAt = Date.now(); console.error('window process gone:', d.reason, d.exitCode);
    win.webContents.reload();
    notify('CCM 화면을 다시 열었습니다', `화면 프로세스가 멈춰서 다시 열었습니다 (${d.reason === 'oom' ? '메모리 부족' : d.reason}). 백그라운드 세션은 그대로입니다.`);
  });
  // links in rendered markdown open in the browser; the window itself never navigates away
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { hash: process.env.CCM_VIEW || '' });
  if (process.env.CCM_SCREENSHOT) { // dev aid: CCM_SCREENSHOT=out.png [CCM_VIEW=stats|memory|memoryview] npm start
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      fs.writeFileSync(process.env.CCM_SCREENSHOT, (await win.webContents.capturePage()).toPNG());
      app.quit();
    }, Number(process.env.CCM_SCREENSHOT_DELAY) || 3500));
  }
}

// ---- read APIs ----
const awaySessions = async () => (await machines.listSessions()).filter((s) => connections.enabled(s.provider)); // 끈 Codex · agy 는 원격 PC 의 것도 빼고
ipcMain.handle('sessions:list', async () => { // 원격 PC 의 세션도 한 목록에 (전체 통계는 이 PC 것만)
  const [here, away] = await Promise.all([data.listSessions(), awaySessions()]);
  return withOwners(away.length ? [...here, ...away].sort((a, b) => (b.live - a.live) || (b.lastActivity - a.lastActivity)) : here); // ccm-send 의 표시 (보관 · 만든 세션)
});
ipcMain.handle('session:stats', (_e, id) => data.sessionStats(id));
ipcMain.handle('stats:global', (_e, opts) => data.globalStats(opts || {}));
ipcMain.handle('codex:bin', () => codex.bin());
ipcMain.handle('codex:models', () => codex.models());
ipcMain.handle('agy:bin', () => agy.bin());
// AI 연결 :: 꾸러미의 AI 가 이 PC 에 있는지 (프로그램 · 프로필 폴더) 와 모델
ipcMain.on('conn:list', (e) => { e.returnValue = connections.list(); }); // 창이 카드 · 배지를 그리기 전에 필요해 동기로
ipcMain.handle('conn:state', async () => Object.fromEntries(await Promise.all(connections.list().map(async (c) => { const t = data.linkedCli(c.id); return [c.id, t ? { found: !!t.bin(), models: await t.models() } : { found: data.profiles().some((p) => p.id === c.id), models: [] }]; }))));
function useConnections() { const l = connections.list(); data.setConnections(l); machines.setConnections(l).then(() => send('sessions:changed')); watchLinked(); send('conn:changed', { list: l, on: connections.enabledList() }); }
const useBuiltins = () => { for (const id of connections.BUILTINS) ({ codex, agy })[id].setOn(connections.enabled(id)); };
ipcMain.on('ai:on', (e) => { e.returnValue = connections.enabledList(); });
ipcMain.handle('ai:state', async (_e, again) => { // again: 「다시 확인」 — installed since CCM started, maybe in a folder only the login shell knows
  if (again) await data.loginPath();
  const version = await data.cliVersion().catch(() => null);
  return Object.fromEntries([['claude', { on: true, found: data.hasClaude(), version }], ...await Promise.all(connections.BUILTINS.map(async (id) => { const exe = ({ codex, agy })[id].found(); return [id, { on: connections.enabled(id), found: !!exe, version: exe ? await cliVersion(exe) : null }]; }))]);
});
ipcMain.handle('ai:toggle', (_e, id, yes) => {
  if (!connections.BUILTINS.includes(id)) return { error: '모르는 AI 입니다' };
  if (yes && !({ codex, agy })[id].found()) return { error: '이 PC 에 설치되어 있지 않아 켤 수 없습니다. 설치한 뒤 「다시 확인」 을 눌러 주세요.' };
  const n = yes ? 0 : [...cliPtys].filter(([pty, k]) => k === id && ptys.has(pty)).length;
  if (n) return { error: `CCM 탭에서 실행 중인 세션이 ${n}개 있어 끌 수 없습니다. 먼저 끝내 주세요.` };
  try { connections.toggle(id, !!yes); } catch (e) { return { error: `저장하지 못했습니다: ${e.message}` }; }
  useBuiltins(); useConnections(); return { ok: true };
});
ipcMain.handle('conn:add', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'AI 연결 꾸러미', extensions: ['json'] }], message: 'AI 연결 꾸러미 파일 (….ccm.json)' });
  if (r.canceled || !r.filePaths[0]) return null;
  try {
    if (fs.statSync(r.filePaths[0]).size > 256 * 1024) throw new Error('꾸러미를 읽을 수 없습니다 — 파일이 너무 큽니다 (256KB 까지)');
    const c = connections.check(fs.readFileSync(r.filePaths[0], 'utf8')), old = connections.get(c.id);
    const a = await dialog.showMessageBox(win, { type: 'question', buttons: [old ? '바꾸기' : '연결', '취소'], defaultId: 1, cancelId: 1,
      message: old ? `${old.name} 연결을 이 꾸러미로 바꿀까요?` : `${c.name} 을(를) 연결할까요?`, detail: `${connections.summary(c)}\n\n세션을 시작하면 이 프로그램이 내 권한으로 실행됩니다. 믿을 수 있는 곳에서 받은 파일만 연결하세요.` });
    if (a.response !== 0) return null;
    connections.add(c); useConnections(); return { ok: true, name: c.name };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('conn:remove', (_e, id) => { connections.remove(String(id)); useConnections(); return true; }); // 프로그램과 대화 기록은 그대로
ipcMain.handle('cli:delete', (_e, kind, id) => (data.linkedCli(kind) ? data.linkedCli(kind).remove(String(id)) : kind === 'agy' ? codex.remove(String(id), { exe: agy.bin(), args: ['conversations', 'clean', '--yes'], list: agy.listSessions, label: 'agy' }) : codex.remove(String(id))));
ipcMain.handle('agy:usage', () => agy.usage());
// 계정 창 :: 설치된 CLI (Codex · agy) 만 · 버전은 10분 캐시 (실행 파일을 띄워야 알 수 있음)
const cliVer = new Map();
function cliVersion(exe) {
  const c = cliVer.get(exe);
  if (c && Date.now() - c.at < 600000) return c.p;
  const p = new Promise((res) => require('child_process').execFile(exe, ['--version'], { timeout: 10000 }, (e, out) => res(e ? null : (String(out).match(/\d+\.\d+[\w.-]*/) || [null])[0])));
  cliVer.set(exe, { at: Date.now(), p });
  return p;
}
ipcMain.handle('cli:info', async () => {
  const cb = codex.bin(), ab = agy.bin();
  return { codex: cb ? { version: await cliVersion(cb), account: codex.account() } : null, agy: ab ? { version: await cliVersion(ab) } : null };
});
ipcMain.handle('claude:flags', (_e, opts) => data.sessionFlags(opts)); // 새 세션 › 연결한 Claude 프로필 :: 탭에서 직접 띄우는 claude 의 --model · --effort … (--bg 와 같은 검사)
ipcMain.handle('cli:ptyOf', (_e, pid, kind) => cliPty(Number(pid), kind)); // 새 Codex · agy 탭 합치기 (renderer adoptCliTabs)
ipcMain.handle('profiles:list', () => [...data.profiles(), ...machines.profiles()]);
ipcMain.handle('workspace:scan', (_e, root) => data.scanWorkspace(root));
ipcMain.handle('workmap:read', (_e, root) => (lab.enabled('workmap') ? require('./workmap').read(root) : null)); // 업무 건 (실험 기능)
ipcMain.handle('workmap:create', (_e, root) => (lab.enabled('workmap') ? require('./workmap').create(root) : null));
ipcMain.handle('workmap:plan', (_e, { root, p }) => (lab.enabled('workmap') ? require('./workmap').plan(root, p) : null)); // CCMy 업무 등록 카드에서 고칠 때마다
ipcMain.handle('workmap:register', (_e, { root, p }) => (lab.enabled('workmap') ? ccmy.registerWork(p, { ...ccmyDeps, workRoot: async () => root }).catch((e) => ({ error: e.message })) : null)); // 업무 건 「새 업무」
// 업무 건 「삭제」 (세션 없는 건만 버튼이 보임) :: 물어볼 내용 → 확인 뒤 지움 — 지울 때 다시 계획해 그 사이 바뀐 폴더 · 줄을 본다
ipcMain.handle('workmap:unplan', (_e, { root, name }) => (lab.enabled('workmap') ? require('./workmap').unplan(root, name) : null));
ipcMain.handle('workmap:remove', async (_e, { root, name }) => {
  if (!lab.enabled('workmap')) return null;
  const wm = require('./workmap'), pl = await wm.unplan(root, name);
  return pl.error ? pl : { said: await wm.unregister(pl) };
});
ipcMain.handle('folder:plan', (_e, req) => require('./move').planMove(req));
ipcMain.handle('folder:move', (_e, req) => require('./move').moveFolder(req));
ipcMain.handle('transcript:read', (_e, { sessionId, opts }) => data.transcript(sessionId, opts));
ipcMain.handle('transcript:search', (_e, q) => data.searchTranscripts(q));
ipcMain.handle('projects:list', () => data.listProjects());
ipcMain.handle('memory:list', () => data.listMemory());
ipcMain.handle('memory:read', (_e, file) => data.readMemory(file));
ipcMain.handle('memory:copy', (_e, req) => data.copyMemory(req));
ipcMain.handle('memory:write', (_e, { file, text }) => data.writeMemory(file, text));
ipcMain.handle('memory:delete', (_e, file) => data.deleteMemory(file));
ipcMain.handle('memory:create', (_e, req) => data.createMemory(req));

// ---- lifecycle via CLI ----
ipcMain.handle('agent:action', (_e, { action, id, profile }) => data.agentAction(action, id, profile));
ipcMain.handle('pins:set', (_e, { id, on, profile }) => data.setPinned(id, on, profile));
ipcMain.handle('cli:version', () => data.cliVersion());
ipcMain.handle('claude:found', () => data.hasClaude());
ipcMain.handle('usage:get', () => data.usage());
ipcMain.handle('account:get', () => data.account());
// 토론 (src/room.js, CCMy 모드) :: 여러 모델이 역할을 나눠 토론 — 세션 없이 한 번씩 불러 답을 받는다
const room = require('./room');
room.init(app.getPath('userData'), { bins: { get codex() { return codex.bin(); }, get agy() { return agy.bin(); } }, env: data.env, skills: () => room.docSkills(data.HOME), launcher: () => data.launcher(undefined, { launch: true }), query: (o) => require('@anthropic-ai/claude-agent-sdk').query(o) }, (r) => send('room:update', r));
ipcMain.handle('room:clis', async () => ({ codex: codex.bin() ? await codex.models() : null, agy: !!agy.bin() }));
ipcMain.handle('room:list', () => room.list());
ipcMain.handle('room:get', (_e, id) => room.view(String(id)));
ipcMain.handle('room:start', (_e, o) => room.start(o || {}));
ipcMain.handle('room:say', (_e, id, text) => room.say(String(id), text));
ipcMain.handle('room:more', (_e, id) => room.more(String(id)));
ipcMain.handle('room:build', (_e, id) => room.build(String(id)));
ipcMain.handle('room:skills', () => room.docSkills(data.HOME)); // 이 PC 의 문서 스킬 (설치된 플러그인 · 내 스킬)
ipcMain.handle('room:open', async (_e, id, rel) => { const f = room.fileOfRoom(String(id), rel); return f ? !(await shell.openPath(f)) : false; });
ipcMain.handle('room:stop', (_e, id) => room.stop(String(id)));
ipcMain.handle('room:remove', (_e, id) => room.remove(String(id)));
// 앱 안에서 Claude Code 설치 · 로그인 (src/setup.js, 처음 설정 › 준비 확인). Windows: not yet (its installer and shell differ)
const setup = require('./setup'), NO_SETUP = process.platform === 'win32';
ipcMain.handle('setup:install', async () => {
  if (NO_SETUP) return { ok: false, output: 'Windows 에서는 아직 앱 안에서 설치할 수 없습니다.' };
  const r = await setup.install({ env: data.env(), onLine: (line) => send('setup:install', line) });
  data.resetCli(); return r;
});
ipcMain.handle('setup:login', () => {
  if (NO_SETUP) return false;
  setup.login({ pty, bin: data.findClaude(), env: data.env(), onState: async (s) => {
    if (s.state !== 'exit') return send('setup:login', s);
    data.resetCli(); // whatever it said: signed in is what `claude auth status` says now
    send('setup:login', { state: (await data.account().catch(() => null))?.loggedIn ? 'done' : s.cancelled ? 'cancelled' : 'failed', note: s.note });
  } });
  return true;
});
ipcMain.handle('setup:loginCode', (_e, c) => setup.code(c));
ipcMain.handle('setup:loginCancel', () => setup.cancel());
ipcMain.handle('git:info', (_e, cwd) => data.gitInfo(cwd));
// folder tree: one level per call; a link counts as a folder when it points at one
ipcMain.handle('tree:list', async (_e, dir) => Promise.all((await fs.promises.readdir(dir, { withFileTypes: true })).map(async (d) => ({ name: d.name,
  dir: d.isDirectory() || (d.isSymbolicLink() && await fs.promises.stat(path.join(dir, d.name)).then((st) => st.isDirectory(), () => false)) }))));
ipcMain.handle('tree:reveal', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('agents:respawnAll', () => data.respawnAll());
ipcMain.handle('session:rename', (_e, req) => data.renameSession(req));
ipcMain.handle('session:deleteTranscript', (_e, req) => data.deleteTranscript(req));
ipcMain.handle('session:new', (_e, req) => data.newSession(req));
ipcMain.handle('session:opts', (_e, req) => data.sessionOpts(req));
ipcMain.handle('session:unfork', (_e, id) => { const { [String(id)]: _, ...rest } = forks(); fs.writeFileSync(FORKS, JSON.stringify(rest), { mode: 0o600 }); FORK = rest; });
ipcMain.handle('session:fork', async (_e, req) => {
  const r = await data.forkSession(req);
  if (r.ok) { forks()[r.sessionId] = req.sessionId; try { fs.writeFileSync(FORKS, JSON.stringify(forks()), { mode: 0o600 }); } catch { /* it is only not grouped after a restart */ } }
  return r;
});
ipcMain.handle('session:resumeBg', (_e, req) => data.resumeInBackground(req));
ipcMain.handle('session:end', (_e, { sessionId, profile }) => data.endSession(sessionId, profile)); // 터미널 세션의 Claude 를 끝냄 (「여기서 이어서」)
let badgeN = 0;
ipcMain.on('app:badge', (_e, n) => {
  n = Number(n) || 0;
  if (isMac) app.dock?.setBadge(n ? String(n) : '');
  else { // no dock: count in the title, flash the taskbar when it grows
    if (process.platform === 'linux') app.setBadgeCount(n);
    if (win && !win.isDestroyed()) { win.setTitle(n ? `(${n}) ${TITLE}` : TITLE); if (n > badgeN && !win.isFocused()) win.flashFrame(true); else if (!n) win.flashFrame(false); }
  }
  badgeN = n;
});
ipcMain.on('win:focus', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } });
ipcMain.on('win:zoom', (_e, d) => { const wc = win && !win.isDestroyed() && win.webContents; if (wc) wc.setZoomLevel(d ? wc.getZoomLevel() + d * 0.5 : 0); }); // the app page itself (view menu)
ipcMain.handle('pc:dirs', (_e, profile, dir) => { const h = machines.byProfile(profile); if (!h) throw new Error('등록되지 않은 원격 PC 입니다'); return h.call('dirs', [dir]); });
ipcMain.handle('dialog:pickDir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

// ---- SDK chat sessions ----
const chatEmit = (key) => (msg) => send('chat:event', { key, msg });
ipcMain.handle('chat:start', (_e, req) => chat.start(req, chatEmit(req.key)));
ipcMain.handle('chat:send', (_e, { key, text, images }) => chat.send(key, text, images));
ipcMain.handle('chat:permission', (_e, { key, id, result }) => chat.permission(key, id, result));
ipcMain.handle('chat:interrupt', (_e, key) => chat.interrupt(key));
ipcMain.handle('chat:close', (_e, key) => chat.close(key));
ipcMain.handle('chat:list', () => chat.list());

ipcMain.on('wv:preload', (e) => { e.returnValue = 'file://' + path.join(__dirname, 'webview-preload.js'); });
ipcMain.handle('usage:on', () => app.isPackaged && !!appusage.collect()); // does this PC send app usage? (설정 › 앱 › 버전)
ipcMain.on('app:version', (e) => { e.returnValue = app.getVersion(); });
// ---- app update (GitHub Releases): the header shows a button when a newer tag is published; the check runs at start and every 6 h ----
const update = require('./update');
const noRelease = { tag: '', version: '', newer: false, none: true, url: `https://github.com/${update.REPO}/releases` };
const checkUpdate = (force) => update.latest(app.getVersion(), { force }).catch((e) => (/http 404/.test(e.message) ? noRelease : { error: e.message }));
ipcMain.handle('update:check', (_e, force) => checkUpdate(!!force));
const canSwap = () => app.isPackaged && !!(process.platform === 'win32' ? update.winTarget() : update.macTarget()); // macOS .app / Windows install folder, writable: installs itself; elsewhere the file is opened
ipcMain.on('update:auto', (e) => { e.returnValue = canSwap(); });
let updDir = null; // the self-install download: a temp folder, gone after the install
ipcMain.handle('update:download', async () => {
  try {
    const info = await update.latest(app.getVersion());
    if (canSwap()) updDir = fs.mkdtempSync(path.join(app.getPath('temp'), 'ccm-update-'));
    const file = await update.fetchAsset(info, canSwap() ? updDir : app.getPath('downloads'), (p) => { if (win && !win.isDestroyed()) win.webContents.send('update:progress', p); });
    if (canSwap()) return { file, auto: true }; // the window goes on with update:install, which swaps the app and restarts it
    const err = await shell.openPath(file); // by hand: a dmg mounts and opens in Finder; an exe runs the installer
    return err ? { file, error: err } : { file };
  } catch (e) { if (updDir) fs.rmSync(updDir, { recursive: true, force: true }); return { error: e.message }; }
});
ipcMain.handle('update:install', async (_e, file) => {
  try { if (process.platform === 'win32') update.installWin(String(file), { dir: update.winTarget() }); else await update.installMac(String(file), update.macTarget()); setTimeout(() => app.quit(), 600); return { ok: true }; } // the reply (다시 여는 중) shows before the quit
  catch (e) { return { error: e.message }; }
  finally { if (process.platform !== 'win32') { if (updDir) fs.rmSync(updDir, { recursive: true, force: true }); updDir = null; } } // mac: the app is copied out of the dmg by now · win: the installer still has to run after this process exits (the temp folder is left to the OS)
});
ipcMain.on('update:open', (_e, url) => { if (/^https:\/\/github\.com\//.test(String(url))) shell.openExternal(url); });
// every result goes to the window (the header version chip shows 최신 · when it last asked · why a check failed); a dev run doesn't ask
function scheduleUpdateChecks() {
  if (!app.isPackaged) return;
  const tell = async () => { const r = await checkUpdate(false); if (r && win && !win.isDestroyed()) win.webContents.send('update:available', r); };
  setTimeout(tell, 10000); setInterval(tell, 3 * 3600000);
}
// browser pane screenshots: captured here (the sandboxed renderer has no Buffer for toPNG) and saved under
// userData/shots so Claude can Read them by path; a small data URL comes back for the chip thumbnail
function saveShot(img, name) {
  const dir = path.join(app.getPath('userData'), 'shots');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${String(name || 'shot').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40)}.png`);
  fs.writeFileSync(file, img.toPNG());
  return file;
}
ipcMain.handle('shots:capture', async (_e, { wcId, rect, name, data }) => { // data: the picture itself, unsaved (mark.js paints on it)
  const wc = webContents.fromId(wcId);
  if (!wc) throw new Error('webview not found');
  const img = await wc.capturePage(rect || undefined);
  if (data) return { data: img.toDataURL(), ...img.getSize() };
  const file = saveShot(img, name);
  const size = img.getSize();
  return { file, thumb: img.resize({ height: 36 }).toDataURL(), width: size.width, height: size.height };
});
// a sent picture, small, for its bubble (only.js onlyMe): only a file of this app's own shots folder. 320 px wide at most (a few tens
// of KB instead of the decoded original), kept for the last 200 so a redraw costs nothing
const thumbs = new Map();
ipcMain.handle('shots:thumb', (_e, file) => {
  const dir = path.join(app.getPath('userData'), 'shots') + path.sep, f = path.resolve(String(file || ''));
  return f.startsWith(dir) && /\.(png|jpe?g|webp|gif)$/i.test(f) ? smallPic(f) : null;
});
// a picture a session showed with ccm-show, small, on CCMy's alert about it: by its id in that session's list, never by a path
ipcMain.handle('shown:recent', (_e, sessionId, since) => shown.recent(String(sessionId), Number(since) || 0));
ipcMain.handle('shown:thumb', (_e, sessionId, id) => { const x = shown.list(String(sessionId)).find((y) => y.id === id); return x ? smallPic(x.file) : null; });
function smallPic(f) {
  let st; try { st = fs.statSync(f); } catch { return null; }
  const key = `${f}:${st.mtimeMs}`; if (thumbs.has(key)) return thumbs.get(key);
  const img = nativeImage.createFromPath(f); if (img.isEmpty()) return null;
  const { width, height } = img.getSize(), t = { url: `data:image/jpeg;base64,${(width > 320 ? img.resize({ width: 320 }) : img).toJPEG(78).toString('base64')}`, width, height };
  thumbs.set(key, t); if (thumbs.size > 200) thumbs.delete(thumbs.keys().next().value);
  return t;
}
// pasted / dropped images for terminal sessions: saved as files whose paths go into the message. A 원격 PC's session reads
// that PC's disk, not this one's: its file goes there (host putShot) and the path there comes back (12/5)
function putShot(buf, ext, name, profile) {
  const base = String(name || 'paste').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40), h = machines.byProfile(profile);
  if (h) return h.call('putShot', [`${base}.${ext}`, buf.toString('base64')]);
  const dir = path.join(app.getPath('userData'), 'shots');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${base}.${ext}`);
  fs.writeFileSync(file, buf);
  return file;
}
ipcMain.handle('shots:saveData', (_e, { dataUrl, name, profile }) => {
  const m = /^data:(image\/(png|jpeg|webp|gif));base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw new Error('not an image data url');
  return putShot(Buffer.from(m[3], 'base64'), m[2] === 'jpeg' ? 'jpg' : m[2], name, profile);
});
// the image on this PC's clipboard, for a 원격 PC's session (its Claude's own Ctrl+V reads that PC's clipboard): null when there is none
ipcMain.handle('shots:clip', async (_e, profile) => {
  const it = clipboard.has('image/png') && (await clipboard.read()).find((x) => x.types.includes('image/png')); // Electron 44: ClipboardItems (no readImage)
  return it ? putShot(Buffer.from(await (await it.getType('image/png')).arrayBuffer()), 'png', 'paste', profile) : null;
});
// "소스 열기": `code -g file:line` when the VS Code CLI exists, else the default app for the file
ipcMain.handle('source:open', (_e, { cwd, loc }) => new Promise((resolve) => {
  const m = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(String(loc || '').trim());
  if (!m) return resolve({ ok: false, error: 'bad location' });
  const file = path.isAbsolute(m[1]) ? m[1] : path.join(cwd || app.getPath('home'), m[1]);
  if (!fs.existsSync(file)) return resolve({ ok: false, error: `파일 없음: ${file}` });
  const { execFile } = require('child_process');
  const target = m[2] ? `${file}:${m[2]}${m[3] ? ':' + m[3] : ''}` : file;
  // Windows: `code` is code.cmd, which execFile can't run without a shell → quote the arg ourselves (paths may have spaces)
  const [args, o] = isWin ? [['-g', `"${target}"`], { shell: true, windowsHide: true }] : [['-g', target], {}];
  execFile('code', args, { env: data.env(), ...o }, (err) => {
    if (!err) return resolve({ ok: true, via: 'code', file });
    shell.openPath(file).then((msg) => resolve({ ok: !msg, via: 'open', file, error: msg || undefined }));
  });
}));

// ---- embedded terminal ----
// One `claude attach` client per background session, shared by the terminal tab and by chat-tab sends.
const attachPtys = new Map(); // session short id → ptyId
const ptyLast = new Map();    // ptyId → { at, sawPrompt }
function openPty(args, cwd, cols, rows, shell = false, profile, run = '') { // run: one command the user pressed 실행 for, in their own login shell
  const id = nextPty++;
  const L = data.launcher(profile, { launch: true }); // the session's profile: its config dir (and launcher) — a shell inherits it too
  const tool = ({ codex, agy }[profile] || data.linkedCli(profile))?.bin; // Codex · agy 탭 (src/codex.js · src/agy.js)
  let exe = tool ? tool() : L.bin, spawnArgs;
  if (profile === 'codex' && !shell && exe) args = [...codex.skillDescArgs(), ...(data.trusts(cwd || '', { up: true }) ? codex.trustArgs(cwd) : []), ...args]; // its model sees what each skill is for (ccm-browser)
  if (!exe) throw new Error(`${profile} 실행 파일을 찾지 못했습니다 (${isWin ? '%LOCALAPPDATA%\\Programs · %APPDATA%\\npm · ~\\.local\\bin · PATH' : '~/.local/bin · /opt/homebrew/bin · /usr/local/bin · 셸의 PATH'})`);
  const away = machines.ptySpec(profile, args, cwd, shell, run); // 원격 PC 의 세션 · 셸: 그 PC 에서 (ssh -tt)
  if (away) { [exe, spawnArgs, cwd] = [away.bin, away.args, null]; }
  else if (!shell && !tool && exe === 'claude') throw new Error(data.NO_CLAUDE);
  else if (shell) { [exe, args] = isWin ? [process.env.ComSpec || 'cmd.exe', []] : [process.env.SHELL || '/bin/zsh', run ? ['-lic', run] : ['-l']]; } // the user's own shell, login so PATH/aliases load
  else if (isWin && /\.(cmd|bat)$/i.test(exe)) { args = ['/c', exe, ...args]; exe = process.env.ComSpec || 'cmd.exe'; } // ConPTY can't launch scripts directly
  const p = pty.spawn(exe, spawnArgs || args, {
    name: 'xterm-256color', cols: cols || 120, rows: rows || 40,
    cwd: cwd && fs.existsSync(cwd) ? cwd : app.getPath('home'),
    env: { ...L.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: process.env.LANG || 'en_US.UTF-8' },
  });
  ptys.set(id, p); livePtys.add(p);
  { const k = `${profile}\n${cwd}`; if (Date.now() - (trustYes.get(k) || 0) < 120000) { trustYes.delete(k); confirmTrust(id); } } // trustGate approved this folder
  if (tool) cliPtys.set(id, profile); // Codex · agy 탭 :: ccm-send · 탭 합치기가 찾는 터미널은 이것만 (셸 칸 등은 아님)
  ptyLast.set(id, { at: Date.now(), sawPrompt: false });
  if (args[0] === 'attach') attachPtys.set(args[1], id);
  p.onData((d) => { const m = ptyLast.get(id); if (m) { m.at = Date.now(); if (d.includes('❯')) m.sawPrompt = true; } send('pty:data', { id, data: d }); });
  p.onExit(({ exitCode, signal }) => { livePtys.delete(p); ptys.delete(id); cliPtys.delete(id); ptyLast.delete(id); for (const [k, v] of attachPtys) if (v === id) attachPtys.delete(k); send('pty:exit', { id, code: exitCode, signal }); });
  return id;
}
ipcMain.handle('pty:open', async (_e, { args = [], cwd, cols, rows, shell, profile, name, run }) => {
  if (run) { // 답변의 명령 실행 (renderer/runcmd.js): never in another folder than the card showed (openPty falls back to home)
    if (isWin) throw new Error('Windows 에서는 아직 쓸 수 없습니다');
    if (!cwd || (!machines.byProfile(profile) && !fs.existsSync(cwd))) throw new Error(`폴더가 없습니다 (${cwd || '정해지지 않음'})`);
    return openPty([], cwd, cols, rows, true, profile, String(run).includes('\n') ? `set -e\n${run}` : String(run)); // several lines: stop at the first that fails. shortcut: sh · bash · zsh; fish prints an error for it and goes on
  }
  if (shell) return openPty([], cwd, cols, rows, true, profile); // plain shell in the session's folder (the 셸 panel)
  if (args[0] === '--resume' && machines.byProfile(profile)) { // 원격 PC 의 꺼진 세션: 그 PC 의 데몬에서 켜고 붙는다 (ssh 안의 대화형 claude 는 그 Mac 키체인 로그인을 못 읽음)
    const short = String(args[1]).slice(0, 8); // 멈춘 백그라운드 세션은 그 자리에서 (respawn: 같은 세션), 아니면 --bg --resume (폰 원격 resume 과 같은 순서)
    if ((await data.agentAction('respawn', short, profile).catch(() => ({}))).ok) args = ['attach', short];
    else {
      const r = await data.resumeInBackground({ sessionId: args[1], cwd, name, profile }); // without --name Claude Code makes one up, and the list shows that over the session's title
      if (!r.ok || !r.id) throw new Error(r.untrusted ? '원격 PC 가 아직 이 폴더를 신뢰하지 않습니다. 그 PC 에서 이 폴더로 claude 를 한 번 열어 주세요' : (r.output || '원격 세션을 켜지 못했습니다'));
      args = ['attach', r.id];
    }
  }
  const existing = args[0] === 'attach' && attachPtys.get(args[1]);
  if (existing && ptys.has(existing)) { // the chat tab already attached: reuse, nudge the TUI to repaint at this size
    const p = ptys.get(existing);
    try { p.resize(Math.max(20, (cols || 120) - 1), rows || 40); setTimeout(() => { try { p.resize(cols || 120, rows || 40); } catch { /* gone */ } }, 60); } catch { /* gone */ }
    return existing;
  }
  return openPty(args, cwd, cols, rows, false, profile);
});
// a Codex session's lock holder → the CCM Codex tab it runs under. CCM 탭은 codex --no-daemon 으로 띄워 그 탭의 codex 가 잠금을 직접 쥔다;
// 공유 백그라운드 서버 (codex app-server) 가 쥔 대화는 그 서버를 띄운 터미널 아래로 보여 탭과 짝지으면 안 된다 → Codex 탭 터미널만 본다
const cliPtys = new Map(); // pty id → 'codex' | 'agy' | 연결한 AI 의 id
async function cliPty(pid, kind) {
  if (!pid) return null;
  const parent = isWin ? await require('./winproc').parents() : await new Promise((res) => require('child_process').execFile('ps', ['-axo', 'pid=,ppid='], (_e, out) =>
    res(new Map(String(out || '').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number))))));
  const mine = new Map([...ptys].filter(([id]) => cliPtys.get(id) === kind).map(([id, p]) => [p.pid, id]));
  for (let x = pid, n = 0; x > 1 && n < 30; x = parent.get(x), n++) if (mine.has(x)) return mine.get(x);
  return null;
}
// Type a message into a running background session through its attach client (hidden one if the terminal tab is closed).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const attachGone = (profile) => new Error(String(profile || '').startsWith('@') ? `원격 PC ${profile.slice(1).split('/')[0]} 의 세션에 연결하지 못했습니다` : '세션에 연결하지 못했습니다'); // 폰 · CCMy 에 그대로 보임
async function sendToSession({ short, cwd, text, profile }) {
  if (!/^[0-9a-f]{8}$/.test(short)) throw new Error('bad id');
  let id = attachPtys.get(short);
  if (!id || !ptys.has(id)) {
    id = openPty(['attach', short], cwd, 140, 40, false, profile);
    const t0 = Date.now(); // ponytail: ready = prompt glyph seen and 600ms of quiet (max 10s)
    while (Date.now() - t0 < 10000) { const m = ptyLast.get(id); if (!m) throw attachGone(profile); if (m.sawPrompt && Date.now() - m.at > 600) break; await sleep(150); }
  }
  const p = ptys.get(id); if (!p) throw new Error('attach not available');
  p.write('\x1b[200~' + text + '\x1b[201~');
  await sleep(120);
  p.write('\r');
  return { ok: true, ptyId: id };
}
ipcMain.handle('pty:sendToSession', (_e, req) => sendToSession(req));
// 폰 메뉴 답하기 (remote.js runKey, 12/2) :: 백그라운드 세션의 권한 · 질문 메뉴에 키 하나 (숫자 · Esc). 붙여넣기 · Enter 없이
// 메뉴가 떠 있으면 프롬프트 기호가 안 보일 수 있어 새 attach 는 화면이 0.6초 조용해지면 (최대 10초)
async function sendKeyToSession({ short, cwd, raw, profile }) {
  if (!/^[0-9a-f]{8}$/.test(short) || !/^(\x1b|\x15|[1-9])$/.test(raw)) throw new Error('bad key');
  let id = attachPtys.get(short);
  if (!id || !ptys.has(id)) {
    id = openPty(['attach', short], cwd, 140, 40, false, profile);
    const t0 = Date.now();
    while (Date.now() - t0 < 10000) { const m = ptyLast.get(id); if (!m) throw attachGone(profile); if (Date.now() - t0 > 1500 && Date.now() - m.at > 600) break; await sleep(150); }
  }
  const p = ptys.get(id); if (!p) throw new Error('attach not available');
  p.write(raw);
  return { ok: true };
}
// ---- CCMy agent (src/ccmy.js): session facts come from the window, which already holds the polled list and the tabs ----
const ccmyDeps = {
  sessions: () => win.webContents.executeJavaScript('ccmySnapshot()'),
  open: (sessionId) => win.webContents.executeJavaScript(`openSession(${JSON.stringify(sessionId)})`),
  send: sendToSession,
  handOver: (id, fill) => win.webContents.executeJavaScript(`awayStart(${JSON.stringify(id)}, ${JSON.stringify(fill)})`),
  usage: () => win.webContents.executeJavaScript('getUsage()'),
  tasks: () => win.webContents.executeJavaScript('ccmyTasks()'),
  taskEnd: (kind, id) => win.webContents.executeJavaScript(`ccmyTaskEnd(${JSON.stringify(kind)}, ${JSON.stringify(id)})`),
  leadCheck: (id, sessionId) => win.webContents.executeJavaScript(`ccmyLeadCheck(${JSON.stringify(id)}, ${JSON.stringify(sessionId)})`),
  leadSent: (id, sessionId, text) => win.webContents.executeJavaScript(`ccmyLeadSent(${JSON.stringify(id)}, ${JSON.stringify(sessionId)}, ${JSON.stringify(text)})`),
  leadAsk: (id, q) => win.webContents.executeJavaScript(`ccmyLeadAsk(${JSON.stringify(id)}, ${JSON.stringify(q)})`),
  leadOff: (id, why) => win.webContents.executeJavaScript(`ccmyLeadOff(${JSON.stringify(id)}, ${JSON.stringify(why)})`),
  linkAdd: (l) => NO_AUTO ? Promise.reject(new Error(DEV_NO_AUTO)) : win.webContents.executeJavaScript(`ccmyLinkAdd(${JSON.stringify(l)})`),
  chainAdd: (c) => NO_AUTO ? Promise.reject(new Error(DEV_NO_AUTO)) : win.webContents.executeJavaScript(`ccmyChainAdd(${JSON.stringify(c)})`),
  chainCheck: (id) => win.webContents.executeJavaScript(`ccmyChainCheck(${JSON.stringify(id)})`),
  chainDone: (id, text) => win.webContents.executeJavaScript(`ccmyChainDone(${JSON.stringify(id)}, ${JSON.stringify(text)})`),
  newOpts: () => win.webContents.executeJavaScript('ccmyNewOpts()'),
  changed: (short, card) => win.webContents.executeJavaScript(`ccmyChanged(${JSON.stringify(short || null)}, ${JSON.stringify(card || null)})`),
  dismiss: (ids) => win.webContents.executeJavaScript(`setNeedsOff(${JSON.stringify(ids)})`),
  workRoot: () => win.webContents.executeJavaScript('wsRoots()[0]'), // 업무 등록 :: 워크스페이스 첫 루트 (업무 건 화면과 같은 WORKMAP.md)
  // start_session in a folder Claude Code does not trust yet but trusts one above (one CCMy just made under the workspace): as a tab
  // whose trust question CCM answers — trustGate's rule for a linked profile · agy. → the session id | null
  tabSession: async ({ cwd, name, profile, prompt, opts = {} }) => {
    if (!data.trusts(cwd, { up: true })) return null;
    const id = require('crypto').randomUUID();
    trustYes.set(`${profile}\n${cwd}`, Date.now());
    const ptyId = await profileTab({ id, cwd, name, profile, args: ['--session-id', id, ...data.sessionFlags({ name, model: opts.model, effort: opts.effort, permissionMode: opts.permissionMode, addDirs: opts.addDirs }), '--', prompt] });
    return ptyId ? id : null;
  },
  discard: (sessionId) => win.webContents.executeJavaScript(`ccmyDiscard(${JSON.stringify(sessionId)})`), // discard_session :: 카드에서 확인한 뒤 (묻지 않고 지움)
  folderUsers: (dir, sessionId) => win.webContents.executeJavaScript(`ccmyFolderUsers(${JSON.stringify(dir)}, ${JSON.stringify(sessionId)})`),
  schedAdd: (x) => schedSave(x),
  skills: () => [{ name: '', call: (fn, ...a) => require('./skills')[fn](...a) }, // 스킬 보관함 :: 이 PC 와 연결된 원격 PC 의 스킬 자리 (그 PC 의 host.js)
    ...machines.list().filter((m) => m.status === 'online').map((m) => ({ name: m.name, call: (fn, ...a) => machines.call(m.name, `skill${fn[0].toUpperCase()}${fn.slice(1)}`, a) }))],
};
ipcMain.handle('ccmy:send', (_e, { text, model, conv, images }) => ccmy.send(['event', 'lead'].includes(conv) ? conv : 'chat', text, ccmyDeps, (msg) => send('ccmy:event', msg), model, images));
ipcMain.handle('ccmy:startPlan', (_e, { folder, handoff }) => ccmy.startPlan({ folder, handoff }, null, ccmyDeps)); // 새 세션 카드에서 폴더를 고칠 때마다
ipcMain.handle('ccmy:confirm', (_e, { id, ok, edit }) => ccmy.confirm(id, ok, edit));
ipcMain.handle('ccmy:interrupt', (_e, key) => ccmy.interrupt(key));
ipcMain.handle('ccmy:close', (_e, conv) => ccmy.close(conv));
// CCMy's memory folder (src/ccmymem.js): 지침 for 설정 › CCMy › 기억, and the 작업 일지 line when a session finishes
ipcMain.handle('ccmy:notes', () => ({ home: ccmymem.home(), notes: ccmymem.load() }));
ipcMain.handle('ccmy:noteAdd', (_e, { text, scope }) => ccmymem.add(text, scope));
ipcMain.handle('ccmy:noteDel', (_e, { text, scope }) => ccmymem.del(text, scope).length);
ipcMain.handle('ccmy:journal', (_e, req) => ccmy.journal(req));
// CCMy 모드 (renderer/only.js) :: 떠 있는 메뉴와 그 답. 화면에서 본 메뉴 (menuId) 가 아직 떠 있을 때만 키를 넣는다. menuId 없이는 Esc (작업 중지) 만
ipcMain.handle('only:diff', (_e, { cwd, since, until, profile }) => data.repoDiff(cwd, since, until, profile));
// the skills a session in that folder can be asked for with /name: its profile's and the folder's own
ipcMain.handle('only:skills', async (_e, { profile = 'default', cwd }) => {
  const skills = require('./skills'), [, pc, sub = 'default'] = /^@([^/]+)(?:\/(.+))?$/.exec(profile) || [], id = pc ? sub : profile || 'default';
  const all = pc ? await machines.call(pc, 'skillScan', []) : skills.scan();
  const own = !pc && path.isAbsolute(cwd || '') ? skills.scan([{ id: '', label: '', dir: path.join(cwd, '.claude', 'skills') }]) : [];
  const found = [...own, ...all.filter((p) => p.id === (id === 'default' ? 'claude' : `claude/${id}`))].flatMap((p) => p.skills);
  return [...new Map(found.reverse().map((s) => [s.name, { name: s.name, desc: s.desc }])).values()].sort((a, b) => a.name.localeCompare(b.name));
});
ipcMain.handle('only:replies', (_e, text) => require('./replies').replies(text));
ipcMain.handle('only:menu', async (_e, sessionId) => remote.menuFull(await data.tailTurns(sessionId)));
ipcMain.handle('only:key', async (_e, { sessionId, short, cwd, profile, tab, key, menuId }) => {
  const m = remote.menuFull(await data.tailTurns(sessionId));
  if (menuId ? m?.id !== menuId : key !== 'esc') throw new Error('그 사이 질문이 바뀌었거나 닫혔습니다. 다시 확인해 주세요');
  if (menuId && key !== 'esc' && !(m.kind === 'permission' ? key === '1' : m.kind === 'ask' && Number(key) >= 1 && Number(key) <= m.options.length)) throw new Error('없는 답입니다');
  const put = (raw) => (tab ? win.webContents.executeJavaScript(`ccmyTabKey(${JSON.stringify(sessionId)}, ${JSON.stringify(raw)})`) : sendKeyToSession({ short, cwd, raw, profile }));
  await put(key === 'esc' ? '\x1b' : key);
  if (menuId) return;
  // 답이 나오기 전에 중지하면 Claude Code 가 보낸 글을 입력 칸에 되돌려 놓아 다음 글 앞에 붙는다 → 그때만 지운다 (Ctrl+U 는 화면의 한 줄씩, 줄바꿈까지; 빈 칸에서는 아무 일도 없음)
  await sleep(1000);
  const last = remote.lastSaid(await data.tailTurns(sessionId));
  if (last) for (let i = Math.min(400, 2 * last.split('\n').length + Math.ceil(last.length / 15) + 2); i > 0; i--) { await put('\x15'); await sleep(10); }
});
// 폰 원격 (src/remote.js): on/off from 설정 › 연결 › 폰; session list from the window, commands typed like a chat-tab send
ipcMain.handle('remote:set', (_e, on) => remote.setEnabled(!!on, {
  snapshot: () => (win && !win.isDestroyed() ? win.webContents.executeJavaScript('ccmySnapshot()') : Promise.resolve([])),
  send: sendToSession,
  transcript: (id) => data.transcript(id, { limit: 400 }), // 폰 세션 상세 (remote.js viewItems 가 자르고 가림)
  tail: (id) => data.tailTurns(id), // 질문으로 끝난 답 → 폰 답 버튼 (remote.js lastAsk)
  shown: shown.list, picture: (f) => shown.picture(f, nativeImage), // ccm-show 로 띄운 그림 (src/shown.js)
  refused: (text) => send('remote:refused', text), // 메인 PC 가 아님 → 설정 › 연결 › 폰
  wait: true, // 깨우기 :: 폰이 지시 · 세션 상세를 열면 서버가 바로 알려 줌 (remote.js waitLoop)
  sendKey: sendKeyToSession, // 메뉴 답하기 :: 백그라운드 세션에 키 (remote.js runKey)
  tabKey: (sessionId, raw) => win.webContents.executeJavaScript(`ccmyTabKey(${JSON.stringify(sessionId)}, ${JSON.stringify(raw)})`), // 터미널 탭에 키
  notice: (title, body) => { try { new Notification({ title, body }).show(); } catch { /* unavailable */ } },
  mac: async () => { const u = await data.usage().catch(() => null); return { host: require('os').hostname().replace(/\.local$/, ''), usage: u && { fiveHour: u.fiveHour, sevenDay: u.sevenDay } }; },
  codexInbox: (sessionId, text) => ccmsend.postCli('codex', sessionId, text), // CCM 밖 Codex (ccmsend.js codexHook 이 읽음)
  tabSend: (sessionId, text) => win.webContents.executeJavaScript(`ccmyTabSend(${JSON.stringify(sessionId)}, ${JSON.stringify(text)})`), // CCM 탭 세션 (renderer/ccmy.js)
  // 켜기 · 끄기 · 새 세션 :: CCMy 의 stop · resume · start_session 과 같은 호출 (src/ccmy.js)
  stop: async (s) => { const r = await data.agentAction('stop', s.id, s.profile); await ccmyDeps.changed(); return { ok: r.ok, note: r.ok ? '' : r.output }; },
  archive: (s) => archiveById(s.sessionId, '폰').catch((e) => ({ ok: false, note: e.message })), // 서브세션 보관
  resume: async (s) => {
    // 멈춘 백그라운드 세션은 그 자리에서 (respawn), 아니면 --bg --resume
    const r = s.bg ? await data.agentAction('respawn', s.id, s.profile) : await data.resumeInBackground({ sessionId: s.sessionId, cwd: s.cwd, name: s.name, profile: s.profile });
    await ccmyDeps.changed(r.id);
    return { ok: r.ok, note: r.ok ? (r.copy ? '원래 세션이 다른 곳에서 쓰이고 있어 사본으로 켜졌습니다' : '') : r.output };
  },
  start: async ({ from, name, prompt, handoff }) => {
    if (!String(from.profile || '').startsWith('@') && !ccmy.isDir(from.cwd)) return { ok: false, note: '폴더를 찾지 못했습니다' }; // 원격 PC 의 폴더는 그 PC 가 확인
    const o = await ccmyDeps.newOpts(), r = await data.newSession({ ...o, cwd: from.cwd, name, prompt: ccmy.withHandoff(prompt, from.cwd, handoff), profile: from.profile || o.profile });
    if (!r.ok) return { ok: false, note: r.untrusted ? '아직 Claude Code 가 신뢰하지 않는 폴더입니다. Mac 에서 새 세션(+)으로 한 번 열어 주세요' : r.output };
    await ccmyDeps.changed(r.id);
    return { ok: true, note: r.id ? `새 세션 ${r.id}` : '' };
  },
}));
ipcMain.handle('remote:alert', (_e, { kind, s }) => remote.alert(kind, s));
// 자리 비움 알림: one line to the user's webhook ({ text }, the Slack incoming-webhook shape), only after idleMin without keyboard or mouse
ipcMain.handle('ccmy:away', async (_e, { url, idleMin, text, force }) => {
  if (!/^https:\/\//i.test(String(url))) throw new Error('https:// 로 시작하는 주소만 쓸 수 있습니다');
  if (!force && powerMonitor.getSystemIdleTime() < idleMin * 60) return { sent: false };
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: String(text).slice(0, 600) }), signal: AbortSignal.timeout(8000) });
  return { sent: r.ok, status: r.status };
});
// 협업 (src/ccmylink.js): the window asks for the @@협업 blocks in a session's last replies, and has what it passed on written down
ipcMain.handle('ccmy:linkScan', async (_e, sessionId) => ((await data.transcript(sessionId, { limit: 30 }))?.turns || []).filter((u) => u.role === 'assistant')
  .flatMap((u) => ccmylink.parse(u.text).map((b) => ({ ...b, key: `${u.ts || u.i}:${b.kind}:${b.text.slice(0, 60)}` }))));
ipcMain.handle('ccmy:linkWrite', (_e, { id, entries }) => { ccmylink.append(id, entries); return true; });
// 실험 기능 (src/lab.js): a code switches a feature on; CCMy's conversations start over so their tool lists follow
ipcMain.handle('lab:list', () => lab.list());
ipcMain.handle('lab:options', () => lab.options());
ipcMain.handle('lab:toggle', (_e, feature, yes) => { if (lab.toggle(String(feature), !!yes)) ccmy.close(); return lab.list(); });
// 설정 › 플러그인 (src/plugins.js) :: 이 PC 의 마켓플레이스 · 프로필별 설치 상태, 설치 · 업데이트는 claude plugin 으로
ipcMain.handle('plugins:list', (_e, o) => require('./plugins').list(o || {}));
ipcMain.handle('plugins:install', (_e, o) => require('./plugins').install(o || {}));
ipcMain.handle('plugins:update', (_e, o) => require('./plugins').update(o || {}));
ipcMain.handle('plugins:change', (_e, o) => require('./plugins').change(o || {}));
ipcMain.handle('plugins:addMarket', (_e, o) => require('./plugins').addMarket(o || {}));
ipcMain.handle('lab:unlock', (_e, code) => { const f = lab.unlock(code); if (f) ccmy.close(); if (f === 'remote') remotePc(true); if (f === 'team' || f === 'browser') teamSock(); return { ok: !!f, list: lab.list() }; });
ipcMain.handle('lab:lock', (_e, feature) => { if (lab.lock(feature)) ccmy.close(); if (feature === 'remote') remotePc(false); if (feature === 'team' || feature === 'browser') teamSock(); return lab.list(); });
// 협업 모드 (src/team.js, 실험 기능 'team'): the team sessions' ccm tools come in over a socket; the window shows each team as its 나란히 보기 group
const team = require('./team');
team.init(app.getPath('userData'), {
  newSession: data.newSession, send: sendToSession, tail: data.tailTurns,
  agents: (profile) => data.listAgents({ id: profile || 'default' }),
  stop: (short, profile) => data.agentAction('stop', short, profile),
  changed: () => send('team:changed', team.list()),
  browser: (me, args) => browserctl.run(me, args),
  show: (me, args) => browserctl.show(me, args),
  msg: (me, args) => sendFromSession(me, args),
});
// ccm-send (src/ccmsend.js): a session types a message into another session this app shows, a 원격 PC's too (its attach goes over ssh)
// ccm-send's records (ccmsend.js owners): who made which session with new, its safeguard events, a stop
const OWNERS = path.join(app.getPath('userData'), 'ccmsend-owners.json');
let OWN = null, autoStop = true, pickModels = true; // pickModels :: 하위 세션의 모델을 맡긴 세션이 고름 (ccmsend:pickModels)
// autoStop :: 설정 › 세션 (ccmsend:autoStop), 기본 켬
const owns = () => (OWN ||= ccmsend.owners(OWNERS));
// 포크 → the session it was copied from. Apart from OWNERS: a fork is the user's own, the source must not stop, close or archive it
const FORKS = path.join(app.getPath('userData'), 'forks.json');
let FORK = null;
const forks = () => { if (!FORK) try { FORK = JSON.parse(fs.readFileSync(FORKS, 'utf8')) || {}; } catch { FORK = {}; } return FORK; };
const saveOwns = () => { try { ccmsend.saveOwners(OWNERS, owns()); } catch { /* the next change writes it */ } };
const notify = (title, body) => { try { new Notification({ title, body }).show(); } catch { /* unavailable */ } };
const allSessions = async () => (await Promise.all([data.listSessions(), awaySessions()])).flat().filter((s) => !s.provider || (['codex', 'agy'].includes(s.provider) && !s.machine)); // 원격 PC 의 Codex · agy 는 닿을 길이 없음 · 연결한 CLI 는 ccm-send 를 아직 못 씀
async function sendFromSession(me, { to, text, list, cwd, model, why, cli, act, plan, solo }, role, okd) { // role · okd (folders the user trusted there): from the 편성표 only
  if (!lab.enabled('team') && !lab.enabled('browser')) return { error: 'ccm-send 가 꺼져 있습니다 (CCM 설정 › 앱 › 기능 › 협업 모드 또는 브라우저 조작).' };
  if (plan) return planFromSession(me, plan);
  if (cwd && model && why) { // the sender's own choice of model: checked, then as if named, the outcome in the answer
    const m = ccmsend.pickModel({ model, why }, pickModels); if (m.error) return m;
    const r = await sendFromSession(me, { to, text, cwd, model: m.model, cli, solo });
    return r.text ? { ...r, text: `${r.text} · ${m.note}` } : r;
  }
  const all = withOwners(await allSessions());
  const r = ccmsend.resolve(all, me, { to, text, list, cwd, model, cli, act, solo, tabs: tabProfiles() });
  if (r.act) return haltFromSession(r);
  const own = (short, extra) => { owns()[ccmsend.ownKey({ machine: r.machine, short })] = { owner: r.from, child: short, machine: r.machine, name: r.create.name, created: Date.now(), ...extra, ...(solo && { solo: Date.now() }), ...(role && { role }) }; saveOwns(); if (extra?.cli && !solo) watchNewCli(r, short); away.made(me); };
  const gate = r.create && !okd && away.gate(me, [r.create], all); // 맡겨 두기: as many as the user allowed, and nobody is there to answer a folder question
  if (gate?.no) return { error: gate.no };
  if (gate && !r.machine && await data.untrusted(r.create.cwd)) return { error: `처음 여는 폴더라 사용자 확인이 필요합니다 (${r.create.cwd}). 편성안 (ccm-send plan) 으로 내면 사용자가 돌아와 확인하도록 모아 둡니다. 그동안 다른 일을 계속하세요.` };
  if (r.create?.cli) return r.create.cli === 'agy' ? trustGate('agy', r, () => newCliFromSession(r.create, r.text, own)) : newCliFromSession(r.create, r.text, own);
  if (r.create?.tab) return trustGate(r.create.profile, r, () => newProfileTab(r.create, r.text, own));
  if (r.create) { // ccm-send new: started like the 새 세션 dialog does, then it takes messages like any other
    const start = async (last) => {
      const c = await data.newSession({ ...r.create, prompt: r.text });
      if (c.untrusted && !last && !String(r.create.profile || '').startsWith('@')) { // 처음 여는 폴더: 편성표에서 이미 신뢰했으면 그대로, 아니면 물어보고 이어서 시작
        const root = await data.untrusted(r.create.cwd) || r.create.cwd;
        return trustGate('default', r, () => start(true), root, okd?.has(root));
      }
      if (!c.ok || !c.id) return { error: c.untrusted ? `Claude Code 가 아직 신뢰하지 않는 폴더입니다 (${r.create.cwd}). 사용자가 CCM 의 새 세션(+)으로 이 폴더를 한 번 열어야 합니다.` : `세션을 만들지 못했습니다: ${c.output || '알 수 없는 오류'}` };
      own(c.id, { model: r.create.model || null });
      send('ccm:msg', { from: me, to: c.id, text: String(r.text).slice(0, 300), at: Date.now() }); // the window's 편대 · 작업 무대: what went where
      const tab = win && !win.isDestroyed() && await win.webContents.executeJavaScript(`ccmAddTab(${JSON.stringify(c.id)}, ${JSON.stringify(r.create.profile || 'default')})`).catch(() => false); // a tab in this CCM, beside the others (the user's screen stays)
      return { text: `만듦: ${r.create.name} (${c.id}) — ${r.create.cwd} 에서 첫 지시로 일을 시작했습니다${tab ? ' · CCM 에 탭으로 열었습니다' : ''}. 이어서 보낼 때: ccm-send ${c.id} <지시> · 멈출 때: ccm-send stop ${c.id} [이유]` };
    };
    return start();
  }
  if (!r.target) return r;
  const e = owns()[ccmsend.ownKey(r.target)], mineE = Object.values(owns()).find((x) => x.child === r.from.short && x.owner.sessionId === r.target.sessionId);
  if (r.reply && mineE) { mineE.repliedAt = Date.now(); saveOwns(); } // a made session answered its maker: 자동 정리 counts from here
  if (r.reply) relay.replied(r.from.sessionId, r.target.sessionId); // it answered by itself: nothing for CCM to carry (relay.js)
  let msg = r.text + (r.reply && mineE && !mineE.solo ? ccmsend.doneHint(r.from.short, archiveHours) : '');
  if (e) { e.lastSentAt = Date.now(); delete e.askedAt; }
  if (e?.stopped) { // the first message after a stop says who stopped it and why (the stopped session could not be told: its inbox wakes it)
    msg = `(이 세션은 ${new Date(e.stopped.at).toLocaleString('ko-KR')} 에 ${e.stopped.auto ? 'CCM 이 자동으로' : `${e.stopped.by} 가`} ${{ stop: '멈췄', close: '끝냈', remove: '보관했' }[e.stopped.act] || '멈췄'}습니다${e.stopped.reason ? ` — ${e.stopped.reason}` : ''}. 이 메시지로 다시 시작합니다)\n${msg}`;
    delete e.stopped;
  }
  const back = e?.archived; // 보관한 세션 :: 꺼내서 다시 켜고 전함
  if (back) { delete e.archived; delete e.repliedAt; }
  if (e) saveOwns();
  const waits = !r.target.machine && (r.target.provider === 'codex' || r.target.provider === 'agy') && !r.reply && !/^\(알림\)/.test(String(text || '').trim()); // 대신 회신 (relay.js)
  const size = waits && r.target.file ? (await fs.promises.stat(r.target.file).catch(() => null))?.size || 0 : 0; // the transcript before the message goes in
  const d = await deliver(r.target, msg, r.sent);
  if (!d.error) send('ccm:msg', { from: me, to: r.target.sessionId, text: String(r.text).slice(0, 300), at: Date.now() });
  if (!d.error && waits) relay.watch({ from: r.from, target: r.target, text: r.text, size });
  if (back) { reloadWin(); if (d.text) d.text += ' · 보관함에서 꺼냄'; }
  return d;
}
// 편성표 (ccm-send plan · the 「편성」 button above a session's terminal): a session's plan for several sub-sessions, shown in the
// window (squad.js). Nothing waits on it: the user's answer starts the rows as ccm-send new would — each checked by resolve as if
// the maker had sent it — and the maker hears which, and what the user changed, by (알림)
const PLANS_FILE = path.join(app.getPath('userData'), 'plans.json'); // kept while CCM is off: the maker still waits for the answer
const PLANS = new Map(); // id → { me, plan, name, machine, at, show: what the window draws }
try { for (const [id, p] of JSON.parse(fs.readFileSync(PLANS_FILE, 'utf8'))) if (p?.show && p.plan && Date.now() - p.at < 7 * 864e5) PLANS.set(id, p); } catch { /* none yet */ }
const savePlans = () => { try { fs.writeFileSync(PLANS_FILE, JSON.stringify([...PLANS]), { mode: 0o600 }); } catch { /* the next change writes it */ } };
async function planFromSession(me, input) {
  const c = ccmsend.planCheck(input, tabProfiles()); if (c.error) return c;
  const off = c.plan.sessions.find((x) => !connections.enabled(x.cli)); if (off) return { error: aiOff(off.cli === 'codex' ? 'Codex' : 'agy') };
  if (!pickModels) for (const x of c.plan.sessions) if (x.modelWhy) { x.model = ''; delete x.modelWhy; } // 항상 기본 모델
  if (!win || win.isDestroyed()) return { error: 'CCM 창이 닫혀 있어 편성표를 띄울 수 없습니다. 창을 연 뒤 다시 내세요.' };
  const lead = (await allSessions().catch(() => [])).find((s) => s.sessionId === me) || {}, name = lead.name || String(me).slice(0, 8), n = c.plan.sessions.length;
  const id = `plan-${Date.now().toString(36)}`, gate = away.gate(me, c.plan.sessions, withOwners(await allSessions()));
  if (gate?.no && !gate.ask) return { error: gate.no };
  const fresh = gate ? await planTrust(c.plan.sessions.filter((x) => x.cli === 'claude').map((x) => x.dir)) : [], ask = gate?.no || (fresh.length ? `처음 여는 폴더 (${fresh.join(', ')})` : '');
  if (gate && !ask) { // 맡겨 두기: within what the user allowed when handing over
    const { out, bad } = await planStart(me, c.plan.sessions, [], lead.machine);
    send('away:alert', { id: me, name, kind: 'kids', title: `하위 세션 ${n - bad}개를 시작했습니다${bad ? ` (${bad}개 실패)` : ''}`, text: `${c.plan.sessions.map((x) => x.name).join(' · ')} — 맡길 때 허락한 범위 안이라 묻지 않았습니다` });
    return { text: `맡길 때 허락받은 범위 안이라 사용자 확인 없이 바로 시작했습니다${bad ? ` (${bad}개 실패)` : ''}. 회신을 모아 이어 가세요.\n${out.join('\n')}` };
  }
  const show = { id, lead: { sessionId: me, name, cwd: lead.cwd || '', cli: lead.provider === 'codex' || lead.provider === 'agy' ? lead.provider : tabProfile(lead.profile) ? lead.profile : 'claude' }, roles: Object.keys(ccmsend.PLAN_ROLES), ...c.plan };
  PLANS.set(id, { me, plan: c.plan, name, machine: lead.machine || '', at: Date.now(), show }); savePlans();
  send('plan:show', show);
  if (ask) {
    send('away:alert', { id: me, name, kind: 'plan', title: '확인이 필요한 편성 1개를 모아 두었습니다', text: `${ask}\n시작하지 않고, 다른 일을 계속합니다` }); awayPhone('plan', away.get(me), `확인이 필요한 하위 세션 편성을 모아 두었습니다: ${ask}. PC 에서 확인해 주세요. 다른 일은 계속합니다.`);
    return { text: `사용자 확인이 필요해 시작하지 않고 모아 두었습니다 (${ask}). 사용자가 돌아와 확인하면 (알림) 으로 알립니다. 기다리지 말고 다른 일을 계속하세요.` };
  }
  if (!win.isFocused()) notify('ccm-send :: 편성 확인', `${name} 가 하위 세션 ${n}개를 맡기려 합니다 — CCM 창의 편성표에서 확인해 주세요`);
  return { text: `편성안 (하위 세션 ${n}개) 을 CCM 창의 편성표에 띄웠습니다. 사용자가 확인하면 CCM 이 만들어 시작하고 그 세션들의 짧은 id 를 (알림) 으로 알립니다 — 그동안 같은 일로 new · plan 을 다시 하지 말고 기다리세요.` };
}
ipcMain.handle('plan:list', () => [...PLANS.values()].map((p) => p.show));
// the folders among these Claude Code would ask about (the 편성표 shows them, and starting says yes to them)
const planTrust = async (dirs) => [...new Set((await Promise.all([...new Set(dirs)].map((d) => data.untrusted(d)))).filter(Boolean))];
ipcMain.handle('plan:trust', (_e, { id, dirs }) => (PLANS.get(id)?.machine ? [] : planTrust(dirs.map(String))));
// the rows started one by one, each as ccm-send new would
async function planStart(me, rows, trust, machine) {
  const out = []; let bad = 0;
  for (const [i, r] of rows.entries()) {
    const x = !machine && !fs.existsSync(r.dir) ? { error: `폴더가 없습니다: ${r.dir}` }
      : await sendFromSession(me, { to: r.name, cwd: r.dir, model: r.model || undefined, cli: r.cli === 'claude' ? undefined : r.cli, text: ccmsend.planText(r) }, r.role, new Set(trust)).catch((e) => ({ error: e.message }));
    if (x.error) bad++;
    out.push(`${'①②③④⑤⑥⑦⑧'[i]} ${x.text || `실패 — ${x.error}`}`);
  }
  return { out, bad };
}
ipcMain.handle('plan:answer', async (_e, { id, rows, memo, cancel, trust = [] }) => {
  const p = PLANS.get(id); if (!p) return { error: '이미 답한 편성안입니다 (또는 CCM 을 다시 켜서 사라졌습니다).' };
  const tell = async (text) => { const o = (await allSessions().catch(() => [])).find((s) => s.sessionId === p.me); return o ? deliver(o, text, '').catch((e) => ({ error: e.message })) : { error: `${p.name} 세션을 찾지 못했습니다` }; };
  if (cancel || memo) {
    PLANS.delete(id); savePlans();
    const d = await tell(memo ? `[CCM 편성표 → ${p.name}] 사용자가 편성안을 고쳐 달라고 합니다: ${String(memo).slice(0, 2000)}\n고친 편성안을 ccm-send plan 으로 다시 내 주세요.` : `(알림) [CCM → ${p.name}] 사용자가 편성안을 취소했습니다. 하위 세션은 만들지 않았습니다.`);
    if (memo && d.error) { PLANS.set(id, p); savePlans(); return { error: d.error }; } // not sent: the plan stays
    return { text: memo ? `${p.name} 에게 메모를 보냈습니다` : '편성안을 취소했습니다', mail: d.mail };
  }
  const c = ccmsend.planCheck({ sessions: rows }, tabProfiles()); if (c.error) return c; // the window's edits, checked like the command's
  if (!p.machine && (await planTrust(c.plan.sessions.filter((r) => r.cli === 'claude').map((r) => r.dir))).some((d) => !trust.includes(d))) return { error: '처음 여는 폴더가 있습니다. 아래에서 확인한 뒤 다시 시작해 주세요.' };
  PLANS.delete(id); savePlans();
  const got = c.plan.sessions.map((r, i) => ({ ...r, apart: !!rows[i].apart, from: Number.isInteger(rows[i].from) ? rows[i].from : -1 }));
  const { out, bad } = await planStart(p.me, got, trust, p.machine);
  const ch = ccmsend.planDiff(p.plan.sessions, got);
  await tell(`(알림) [CCM → ${p.name}] 사용자가 편성안을 확인해 하위 세션 ${got.length}개를 시작했습니다${bad ? ` (${bad}개 실패)` : ''}.\n${out.join('\n')}\n${ch.length ? `사용자가 고친 점: ${ch.join(' · ')}` : '편성안 그대로입니다.'}`);
  return { text: `${got.length - bad}개 시작${bad ? ` · ${bad}개 실패 (자세한 내용은 ${p.name} 에게 알림)` : ''}`, bad };
});
ipcMain.handle('plan:ask', async (_e, { id, goal }) => {
  const t = (await allSessions().catch(() => [])).find((s) => s.sessionId === id);
  if (!t) return { error: '이 세션에는 보낼 수 없습니다 (CCM 이 아는 실행 중인 세션이 아님).' };
  return deliver(t, ccmsend.planAsk(t.name, String(goal).slice(0, 4000)), `${t.name} 에게 편성을 부탁했습니다`);
});
// into a session as typed text: a background one through its attach (woken first if it stopped), a terminal one by its inbox,
// a Codex · agy one into its CCM tab or inbox
async function deliver(t, text, sent) {
  if (t.provider === 'codex' || t.provider === 'agy') { // Codex · agy :: attach 가 없다. CCM 탭에서 띄운 것이면 그 터미널에 입력, 아니면 우편함 (ccmsend.js codexHook · agyHook)
    const id = !t.machine && await cliPty(t.pid, t.provider); // a 원격 PC's: its inbox over there, in a tab of that PC's CCM or not
    if (!id) {
      const a = [t.provider, t.sessionId, text];
      try { if (t.machine) await machines.call(t.machine, 'inboxCli', a); else ccmsend.postCli(...a); } catch (x) { return { error: `${t.name} 에 메시지를 넣지 못했습니다 (보내지 않음): ${x.message}` }; }
      return { text: `${sent} · ${t.machine ? '다른 PC' : 'CCM 밖'}의 ${t.provider === 'agy' ? 'agy 라 우편함에 넣음 — 일하는 중이면 다음 단계에서' : 'Codex 라 우편함에 넣음 — 일하는 중이면 그 일을 마친 뒤'}, 쉬는 중이면 다음 입력 때 읽습니다`, mail: true };
    }
    const p = ptys.get(id); p.write('\x1b[200~' + text + '\x1b[201~'); await sleep(120); p.write('\r');
    return { text: sent };
  }
  const link = !t.live && !t.machine && t.kind !== 'background' && tabProfile(t.profile), mine = link && owns()[ccmsend.ownKey(t)];
  if (mine) { // a linked profile's tab made by new that ended (CCM quit, close, 보관): its tab again, --resume with the message as the prompt
    const id = await profileTab({ id: t.sessionId, cwd: t.cwd, name: t.name, profile: link.id, args: ['--resume', t.sessionId, ...data.sessionFlags({ name: t.name, model: mine.model || undefined, allowedTools: sendAllow(link.id) }), '--', text] });
    return id ? { text: `${sent} · 꺼져 있어 ${link.name} 탭을 다시 열고 보냄` } : { error: `${t.name} 는 꺼져 있고 ${link.name} 탭을 다시 열지 못해 보내지 않았습니다 (CCM 창이 닫혀 있거나 claude-${link.id} 가 없음).` };
  }
  if (t.kind !== 'background') return { text: ccmsend.posted(sent, t.machine ? await machines.call(t.machine, 'inbox', [t.sessionId, text]) : ccmsend.post(t.sessionId, text)), mail: true }; // no attach: its inbox, on its PC
  if (!t.live) { // stopped background session: back where it was (respawn, the phone's 켜기), then sent like the rest
    const w = await data.agentAction('respawn', t.short, t.profile).catch((x) => ({ ok: false, output: x.message }));
    if (!w.ok) return { error: `${t.name} 는 꺼져 있고 다시 켜지 못해 보내지 않았습니다: ${w.output}` };
  }
  for (let i = 0; ; i++) { // a worker just respawned may refuse attach for a moment
    try { await sendToSession({ short: t.short, cwd: t.cwd, text, profile: t.profile }); break; } catch (x) { if (t.live || i >= 4) return { error: `${t.name} 에 메시지를 넣지 못했습니다 (보내지 않음): ${x.message}` }; await sleep(2000); }
  }
  return { text: t.live ? sent : `${sent} · 꺼져 있어 다시 켜고 보냄` };
}
// ccm-send stop · close (12/17) :: only the session that made it with new (the user stops any in CCM). No confirm: stop goes on
// with the next message and a closed background session respawns when sent to; every one is a Mac notification and a log line
async function haltFromSession({ target: t, act, reason, from }) {
  const e = owns()[ccmsend.ownKey(t)];
  if (!e || e.owner.sessionId !== from.sessionId) return { error: `${t.name} (${t.short}) 는 이 세션이 ccm-send new 로 만든 세션이 아니라 ${{ stop: '멈출', close: '끝낼', remove: '보관할' }[act]} 수 없습니다. 필요하면 사용자에게 CCM 에서 해 달라고 하세요.` };
  if (e.solo) return { error: `${t.name} (${t.short}) 는 사용자가 단독 세션으로 분리해 직접 진행합니다. 멈추거나 끝내거나 보관할 수 없습니다.` };
  if (act === 'remove') {
    const h = await archive(e, t, { by: from.name, reason });
    return h.ok ? { text: `보관: ${t.name} (${t.short}) — 끝내고 CCM 목록 · 탭에서 뺐습니다. 대화 기록은 남아 있고 다시 보내면 꺼내서 켭니다. worktree 등 그 세션이 만든 것은 그대로입니다` }
      : { error: `${t.name} 를 끝내지 못해 보관하지 않았습니다: ${h.note}` };
  }
  const h = await halt(t, act);
  if (!h.ok) return { error: `${t.name} 를 ${act === 'close' ? '끝내지' : '멈추지'} 못했습니다: ${h.note}` };
  stopped(e, t, { act, reason, by: from.name });
  return { text: act === 'close' ? `끝냄: ${t.name} (${t.short}) — 기록은 남아 있고, ${t.kind === 'background' ? `다시 보내면 켜집니다 (ccm-send ${t.short} <지시>)` : tabProfile(t.profile) ? `다시 보내면 탭을 다시 열어 이어 갑니다 (ccm-send ${t.short} <지시>)` : 'CCM 에서 이어 열 수 있습니다'}`
    : `멈춤: ${t.name} (${t.short}) — 하던 일을 끊었습니다. 이어 가려면 ccm-send ${t.short} <지시>` };
}
// Esc into the session (its turn ends, it stays) or its process ended: background · CCM tab · Codex · agy tab. { ok, note }
async function halt(t, act) {
  try {
    if (t.provider === 'codex' || t.provider === 'agy') {
      if (act === 'close') return { ok: false, note: 'Codex · agy 세션에는 close 가 없습니다. stop 으로 멈추거나 사용자에게 그 탭을 닫아 달라고 하세요.' };
      const id = !t.machine && await cliPty(t.pid, t.provider);
      if (!id) return { ok: false, note: `이 CCM 의 탭 밖에서 도는 ${t.provider === 'agy' ? 'agy' : 'Codex'} 라 끊을 길이 없습니다.` };
      ptys.get(id).write('\x1b'); return { ok: true };
    }
    if (act === 'close') { const r = t.kind === 'background' ? await data.agentAction('stop', t.short, t.profile) : await data.endSession(t.sessionId, t.profile); return { ok: r.ok, note: r.output }; }
    if (t.kind === 'background') { await sendKeyToSession({ short: t.short, cwd: t.cwd, raw: '\x1b', profile: t.profile }); return { ok: true }; }
    if (!t.machine && win && !win.isDestroyed() && await win.webContents.executeJavaScript(`ccmyTabKey(${JSON.stringify(t.sessionId)}, '\\x1b')`).catch(() => false)) return { ok: true };
    return { ok: false, note: 'CCM 밖 터미널에서 도는 세션이라 하던 일을 끊을 길이 없습니다 (close 로 끝낼 수는 있음).' };
  } catch (x) { return { ok: false, note: String(x.message || x) }; }
}
function stopped(e, t, { act, reason, by, auto = false, quiet = false }) {
  e.stopped = { act, reason: reason || '', by, auto, at: Date.now() };
  if (act === 'remove') e.archived = { by, reason: reason || '', auto, at: e.stopped.at };
  saveOwns();
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'ccmsend-stops.log'), JSON.stringify({ t: new Date().toISOString(), act, session: t.short, name: t.name, by, auto, reason: reason || '' }) + '\n', { mode: 0o600 }); } catch { /* it still stopped */ }
  if (!quiet) notify(`ccm-send :: ${t.name} ${{ stop: '멈춤', close: '끝냄', remove: '보관' }[act]}`, `${auto ? 'CCM 이 자동으로' : `${by} 가`} — ${reason || '이유 없음'}`);
}
// 보관 (12/17, ccm-send new 로 만든 세션만) :: ended (a Codex · agy one ends with its tab), then out of the window's list and tabs —
// even the one on screen (the auto sweep skips that one) — out of ccm-send list, 폰 원격 and CCMy. Its transcript stays;
// a message to it takes it out again. { ok, note }
async function archive(e, t, { by, reason, auto = false, quiet = false }) {
  if (t.live && t.provider !== 'codex' && t.provider !== 'agy') { const h = await halt(t, 'close'); if (!h.ok) return h; }
  stopped(e, t, { act: 'remove', reason, by, auto, quiet });
  if (win && !win.isDestroyed()) await win.webContents.executeJavaScript(`ccmArchived(${JSON.stringify(t.sessionId)})`).catch(() => {});
  return { ok: true };
}
// 예약 (src/schedule.js) :: DEV 는 「지금 실행」만 (시각이 되어도 시작하지 않음)
const schedule = require('./schedule'), sched = schedule.create({ file: path.join(app.getPath('userData'), 'schedules.json'), data, auto: !NO_AUTO, changed: () => send('sched:changed'), alert: (a) => send('sched:alert', a),
  isOpen: (id) => (win && !win.isDestroyed() ? win.webContents.executeJavaScript(`S.tabs.includes(${JSON.stringify(id)}) || ONLY.view === ${JSON.stringify(id)}`).catch(() => true) : false) });
ipcMain.handle('sched:list', () => ({ list: sched.list(), auto: !NO_AUTO }));
// nobody is there at the set time to answer Claude Code's question about a new folder: asked when the schedule is saved
async function schedSave(x) {
  const c = schedule.check(x), root = !c.error && await data.untrusted(c.s.cwd);
  if (root && !await askTrust(root, `「${c.s.name}」 예약이 이 폴더에서 일합니다`)) return { error: '신뢰하지 않은 폴더라 저장하지 않았습니다.' };
  if (root && !await trustFolder(c.s.cwd)) return { error: 'Claude Code 의 폴더 신뢰 질문에 답하지 못했습니다. 새 세션(+)으로 이 폴더를 한 번 열어 주세요.' };
  return sched.save(x);
}
ipcMain.handle('sched:save', (_e, x) => schedSave(x));
for (const f of ['set', 'remove', 'run']) ipcMain.handle(`sched:${f}`, (_e, ...a) => sched[f](...a));
app.whenReady().then(() => { const go = () => sched.tick().catch(() => {}); setInterval(go, 20000); powerMonitor.on('resume', () => setTimeout(go, 15000)); });
const awayTab = async (fn, s, ...a) => Promise.race([win.webContents.executeJavaScript(`Date.now() > ${Date.now() + 29000} ? { error: '늦음' } : awayTab${fn}(${[s.sessionId, ...a].map((x) => JSON.stringify(x)).join(', ')})`), sleep(30000).then(() => { throw new Error('탭이 답하지 않습니다.'); })]); // a session in a terminal tab (renderer/away.js). A window that was blocked runs what waited all at once: too late, dropped
const awayPhone = (kind, a, body) => { if (kind !== 'kids') remote.alert(kind === 'done' || kind === 'wait' ? 'done' : 'needs', { id: a.short, name: `맡겨 두기 · ${a.name}`, via: 'background', body }); }; // 폰 원격 (켜 둔 동안만)
// 맡겨 두기 (src/away.js) :: DEV 는 막음 (자동으로 보내는 기능)
let noSleep = null;
const away = require('./away').create({ file: path.join(app.getPath('userData'), 'away.json'), usage: async (s) => (s.profile === 'default' ? data.usage() : null), changed: () => send('away:changed'), // a linked account's usage is not known here
  alert: (x) => { send('away:alert', { id: x.a.id, name: x.a.name, kind: x.kind, text: x.text }); awayPhone(x.kind, x.a, x.kind === 'done' ? require('./away').brief(x.a) : x.kind === 'wait' ? `사용량이 차서 쉬는 중입니다. ${x.text}` : x.text); },
  sessions: async () => withOwners(await data.listSessions()), turns: async (id) => (await data.transcript(id, { limit: 3000 }))?.turns, send: (s, text) => (s.kind === 'background' ? deliver(s, text, '') : awayTab('Send', s, text)),
  inTab: (s) => awayTab('In', s), esc: (s) => (s.kind === 'background' ? sendKeyToSession({ short: s.short, cwd: s.cwd, raw: '\x1b', profile: s.profile }) : awayTab('Esc', s)).then(() => sleep(800)),
  awake: (on) => { if (on && noSleep == null) noSleep = powerSaveBlocker.start('prevent-app-suspension'); else if (!on && noSleep != null) { powerSaveBlocker.stop(noSleep); noSleep = null; } } });
ipcMain.handle('away:list', () => away.list());
ipcMain.handle('away:start', (_e, x) => (!lab.enabled('away') ? { error: '맡겨 두기가 꺼져 있습니다 (설정 › 앱 › 기능 › 실험 기능 코드).' } : NO_AUTO ? { error: DEV_NO_AUTO } : away.start(x)));
ipcMain.handle('away:end', (_e, id, soft) => away.end(id, soft));
if (!NO_AUTO) app.whenReady().then(() => { away.wake(); setInterval(() => away.tick().catch(() => {}), 10000); });
const reloadWin = () => { if (win && !win.isDestroyed()) win.webContents.executeJavaScript('loadSessions()').catch(() => {}); };
// what the window and ccm-send see of the records: fork (madeById without madeBy: under its source, nobody's 하위 세션), madeBy (the 보관 menu) and archived (보관함, out of every other view)
function withOwners(list) {
  const o = owns(), sch = new Set(sched.started()); // 예약이 만든 세션 (sched)
  for (const s of list) if (!s.machine && sch.has(s.short)) s.sched = true;
  for (const s of list) { if (forks()[s.sessionId]) { s.madeById = forks()[s.sessionId]; s.fork = true; } const e = o[ccmsend.ownKey(s)]; if (!e) continue; if (e.solo) s.soloFrom = e.owner.sessionId; else { s.madeBy = e.owner.name; s.madeById = e.owner.sessionId; s.madeAt = e.created; } if (e.role) s.role = e.role; if (e.name && (s.provider === 'codex' || s.provider === 'agy')) s.name = e.name; /* Codex · agy name a session by its first prompt: the name it was made with */ if (!s.machine && s.kind !== 'background' && tabProfile(s.profile)) s.wakes = true; if (e.archived) s.archived = e.archived; s.mark = ccmsend.markOf(e); }
  return list;
}
// 자동 정리 :: every 10 minutes, 설정 › 세션 (archiveHours, 0 = 끔, 기본 1). 회신한 것은 보관, 회신 없이 쉬거나 꺼진 것은 만든 세션에 물음
let archiveHours = 1, swept = 0;
async function sweepArchive() {
  if (!archiveHours || Date.now() - swept < 600000 || (!lab.enabled('team') && !lab.enabled('browser'))) return;
  swept = Date.now();
  if (!Object.values(owns()).some((e) => !e.archived && !e.solo)) return;
  const sel = win && !win.isDestroyed() ? await win.webContents.executeJavaScript('S.sel').catch(() => null) : null;
  let n = 0;
  const all = await allSessions(), late = ccmsend.sweepAsk(owns(), all, { hours: archiveHours, sel });
  for (const { e, t } of ccmsend.sweepDue(owns(), all, { hours: archiveHours, sel })) if ((await archive(e, t, { by: 'CCM', reason: `회신 뒤 ${archiveHours}시간 지시 없음`, auto: true, quiet: true })).ok) n++;
  for (const { e, t } of late.gone) if ((await archive(e, t, { by: 'CCM', reason: `회신 없이 ${archiveHours}시간 넘게 조용함 · 맡긴 세션도 꺼짐`, auto: true, quiet: true })).ok) n++;
  for (const [m, list] of late.ask) { // the maker decides (ccmsend.js sweepAsk); asked once each
    const d = await deliver(m, `(알림) [CCM → ${m.name}] 이 세션이 만든 하위 세션 ${list.length}개가 회신 없이 ${archiveHours}시간 넘게 쉬거나 꺼져 있습니다. 하나씩 정해 주세요: 끝난 일이면 보관 (ccm-send remove <id> [이유]), 더 시킬 일이 있으면 지시 (ccm-send <id> <지시>, 꺼져 있으면 다시 켜집니다), 모르겠으면 그대로 둡니다. 다시 묻지 않습니다.\n${list.map(({ e, t }) => `- ${t.name} (${t.short}) · ${t.live ? '쉬는 중' : '꺼짐'} · 마지막 활동 ${Math.round((Date.now() - Math.max(e.created || 0, e.lastSentAt || 0, t.lastActivity || 0)) / 3600e3)}시간 전`).join('\n')}`, '').catch((x) => ({ error: x.message }));
    if (!d?.error) { for (const { e } of list) e.askedAt = Date.now(); saveOwns(); }
  }
  if (n) notify('ccm-send :: 끝난 세션 정리', `${n}개를 보관했습니다 (세션 목록 › 보관함)`);
}
ipcMain.handle('ccmsend:archiveHours', (_e, h) => { archiveHours = [0, 1, 6, 12, 24, 72].includes(+h) ? +h : 1; return archiveHours; });
// the user's 보관 · 꺼내기 (the window's menu and 보관함), for sessions made by ccm-send new
// and the phone's (remote.js)
async function archiveById(sessionId, by) {
  const t = (await allSessions()).find((s) => s.sessionId === sessionId), e = t && owns()[ccmsend.ownKey(t)];
  const no = ccmsend.archiveNo(t, e);
  if (no) return { ok: false, note: no };
  return e.archived ? { ok: true, note: '이미 보관했습니다' } : archive(e, t, { by, quiet: true });
}
ipcMain.handle('ccmsend:archive', async (_e, sessionId) => {
  const h = await archiveById(sessionId, '사용자');
  if (!h.ok) throw new Error(h.note);
  return true;
});
// 세션을 지우면 (완전 삭제 · 정리 · 보관함 모두 삭제) 누가 만들었는지 적은 기록도 :: 남기면 대상 없는 기록이 쌓임
ipcMain.handle('ccmsend:forget', (_e, machine, short) => { const k = ccmsend.ownKey({ machine, short }); if (Object.hasOwn(owns(), k)) { delete owns()[k]; saveOwns(); } });
ipcMain.handle('ccmsend:unarchive', async (_e, sessionId) => {
  const t = (await allSessions()).find((s) => s.sessionId === sessionId), e = t && owns()[ccmsend.ownKey(t)];
  if (e?.archived) { delete e.archived; delete e.repliedAt; saveOwns(); }
  return true;
});
// 단독 세션으로 분리 · 다시 묶기 (the window's menu) :: the record stays (다시 묶기, a linked profile's wake), marked solo: out of the maker's family,
// 자동 정리, the safeguard reports and the maker's stop · close · remove. The maker hears it once; not woken when it is off
ipcMain.handle('ccmsend:solo', async (_e, sessionId, on) => {
  const all = await allSessions(), t = all.find((s) => s.sessionId === sessionId), e = t && owns()[ccmsend.ownKey(t)];
  if (!e) throw new Error('ccm-send new 로 만든 세션이 아닙니다');
  if (!!e.solo === !!on) return true;
  if (on) e.solo = Date.now(); else { delete e.solo; delete e.repliedAt; } // back in the family: an old 회신 must not archive it at once
  saveOwns();
  const o = all.find((s) => s.sessionId === e.owner.sessionId);
  if (o?.live) deliver(o, `(알림) [CCM → ${o.name}] 사용자가 「${t.name}」 (${t.short}) 을 ${on ? '단독 세션으로 분리했습니다. 이제 사용자가 직접 진행하니 회신을 기다리지 말고, 이 세션을 멈추거나 끝내지 마세요.' : '다시 이 세션의 하위 세션으로 묶었습니다.'}`, '').catch(() => {});
  return true;
});
// 안전장치 감시 (12/17) :: the transcripts of sessions made by ccm-send new on this PC, read on from where the last look ended.
// An answer that stopped (refusal) → the maker is told; a switch to a fallback model → stopped here (설정, 기본 켬), the maker
// told, a Mac notification. shortcut: a 원격 PC's sessions are not watched (their transcript is over there); add a host fn when needed
let watching = false;
async function watchSafeguards() {
  if (watching || (!lab.enabled('team') && !lab.enabled('browser'))) return;
  const mine = Object.values(owns()).filter((e) => !e.machine && !e.cli);
  if (!mine.length) return;
  watching = true;
  try {
    const fresh = mine.filter((e) => !e.file && Date.now() - e.created < 600000); // its transcript appears with the first answer
    if (fresh.length) { const ss = await data.listSessions().catch(() => []); for (const e of fresh) { const s = ss.find((x) => x.short === e.child); if (s?.file) Object.assign(e, { file: s.file, seen: 0 }); } }
    for (const e of mine.filter((x) => x.file)) {
      const size = await fs.promises.stat(e.file).then((x) => x.size, () => 0);
      if (size <= e.seen) continue;
      const buf = Buffer.alloc(Math.min(size - e.seen, 8 << 20)), fh = await fs.promises.open(e.file, 'r');
      try { await fh.read(buf, 0, buf.length, e.seen); } finally { await fh.close(); }
      const end = buf.lastIndexOf(10); // whole lines only: the rest is read next time
      if (end < 0) continue;
      e.seen += end + 1;
      if (!e.solo) for (const ev of ccmsend.safeguards(buf.subarray(0, end + 1).toString('utf8'))) await onSafeguard(e, ev);
      saveOwns();
    }
  } finally { watching = false; }
}
setInterval(() => { watchSafeguards().catch(() => {}); sweepArchive().catch(() => {}); }, 10000);
async function onSafeguard(e, ev) {
  const all = await allSessions().catch(() => []), t = all.find((s) => !s.machine && s.short === e.child), name = t?.name || e.name;
  let line, h = null;
  if (ev.kind === 'refusal') {
    e.refusals = (e.refusals || 0) + 1;
    line = `${name} (${e.child}) 의 답이 안전장치에 막혀 끊겼습니다 (${ev.model}). 그 세션은 쉬고 있습니다. 다시 시킬지 · 다른 방법으로 할지 정하고, 모르겠으면 사용자에게 물어보세요. 이어 가려면 ccm-send ${e.child} <지시>`;
    notify(`ccm-send :: ${name} 안전장치`, `답이 막혀 끊김 (${ev.model})`);
  } else {
    e.fallback = { from: ev.from, to: ev.to, category: ev.category, at: Date.now() };
    h = autoStop && t?.live ? await halt(t, 'stop') : null;
    if (h?.ok) stopped(e, t, { act: 'stop', reason: `안전장치 (${ev.category || '?'}) → ${ev.to}`, by: 'CCM', auto: true, quiet: true });
    const what = h?.ok ? 'CCM 이 그 자리에서 멈췄습니다' : autoStop ? `멈추지 못했습니다 (${h?.note || '세션이 꺼져 있음'}) — 대체 모델로 계속하고 있을 수 있습니다` : '자동 멈춤이 꺼져 있어 대체 모델로 계속합니다';
    line = `${name} (${e.child}) 의 답이 안전장치에 막혀 (분류 ${ev.category || '?'}) 모델이 ${ev.from} → ${ev.to} 로 바뀌었습니다. ${what}. 이 세션은 앞으로 ${ev.to} 로 돕니다. 이어 갈지 정하고, 모르겠으면 사용자에게 물어보세요. 이어 가려면 ccm-send ${e.child} <지시> · 끝내려면 ccm-send close ${e.child}`;
    notify(`ccm-send :: ${name} 안전장치`, `${ev.from} → ${ev.to} · 분류 ${ev.category || '?'} · ${h?.ok ? 'CCM 이 멈춤' : '계속 중'}`);
  }
  const o = all.find((s) => s.sessionId === e.owner.sessionId); // the maker, once; not woken when it is off
  if (o?.live) await deliver(o, `(알림) [CCM → ${o.name}] ${line}`, '').catch(() => {});
}
ipcMain.handle('ccmsend:pickModels', (_e, on) => { pickModels = !!on; return pickModels; });
ipcMain.handle('ccmsend:autoStop', (_e, on) => { autoStop = !!on; return autoStop; });
// ccm-send new --codex · --agy: Codex · agy have no background sessions, so a tab like the 새 세션 dialog's opens in the window
// (beside the others, the screen stays where it is) and its terminal starts the CLI with the first message. The conversation
// id comes once the CLI writes it: the codex · agy whose process runs under that tab's pty. Further messages go to that pty
const aiOff = (label) => `${label} 가 CCM 에서 꺼져 있습니다. 사용자가 CCM 설정 › 연결 › AI 연결 에서 켜야 쓸 수 있습니다.`;
async function newCliFromSession({ cli, cwd, name, model }, prompt, own = () => {}) {
  const label = cli === 'codex' ? 'Codex' : 'agy';
  if (!connections.enabled(cli)) return { error: aiOff(label) };
  if (!(cli === 'codex' ? codex : agy).bin()) return { error: `이 PC 에 ${label} CLI 가 없습니다.` };
  if (!win || win.isDestroyed()) return { error: `CCM 창이 닫혀 있어 ${label} 탭을 열 수 없습니다.` };
  const ptyId = await win.webContents.executeJavaScript(`ccmNewCli(${JSON.stringify({ cli, cwd, name, prompt, model })})`).catch(() => null);
  if (!ptyId) return { error: `${label} 탭을 열지 못했습니다.` };
  for (const t0 = Date.now(); Date.now() - t0 < 30000 && ptys.has(ptyId); await sleep(1000)) {
    const s = await cliConv(ptyId, cli);
    if (s) { own(s.short, { cli }); return { text: `만듦: ${name} (${label} · ${s.short}) — ${cwd} 의 CCM 탭에서 첫 지시로 일을 시작했습니다. 이어서 보낼 때: ccm-send ${s.short} <지시>` }; }
  }
  if (!ptys.has(ptyId)) return { error: `${label} 탭의 CLI 가 시작하자마자 끝났습니다. CCM 의 그 탭에서 이유를 확인하세요.` };
  // a slow start or a question in the tab (a folder to trust…) can take past 30 s: the record (who made it → the tab's ↳,
  // stop · remove) still comes once the conversation shows, as long as the tab lives (30 min at most). Before, it never came
  (async () => { for (const t0 = Date.now(); Date.now() - t0 < 1800e3 && ptys.has(ptyId); await sleep(10000)) { const s = await cliConv(ptyId, cli); if (s) { own(s.short, { cli }); reloadWin(); return; } } })().catch(() => {});
  return { text: `만듦: ${name} (${label}) — ${cwd} 의 CCM 탭에서 시작했지만 30초 안에 대화 id 가 나오지 않았습니다 (${label} 가 아직 첫 답을 쓰는 중이거나, 처음 여는 폴더라 신뢰할지 묻는 등 그 탭에서 답을 기다리는 중). 대화가 나오면 CCM 이 이 세션이 만든 것으로 기록합니다. 이어서 보낼 때는 ccm-send list 에서 그 짧은 id 를 찾아 쓰세요` };
}
// the Codex · agy conversation whose CLI runs under this window's pty, once it shows in that CLI's list
async function cliConv(ptyId, cli) {
  for (const s of (await (cli === 'codex' ? codex : agy).listSessions().catch(() => [])).filter((x) => x.live && x.pid)) if ((await cliPty(s.pid, cli)) === ptyId) return s;
  return null;
}
// 폴더 신뢰 (12/17) :: agy and a linked Claude profile ask on a folder's first run, and in a tab nobody watches the job waited. Before
// starting: the tool trusts the folder → go. Claude Code (the default profile) trusts it or one above → go, CCM answering the tool's
// question. Else the user is asked here (Mac notification + dialog) and the maker hears the outcome as an (알림). Answering: within a
// minute of the tab's start, its screen (the window's terminal) is read until 「Yes, I trust this folder…」 is the chosen line — the
// arrows move there — then Enter. The tool records the trust itself; CCM writes no settings
const trustYes = new Map(); // `${profile}\n${cwd}` → when approved :: the next tab opened there answers its trust question (openPty)
function confirmTrust(id) {
  const t0 = Date.now(), tick = async () => {
    const p = ptys.get(id);
    if (!p || Date.now() - t0 > 60000 || !win || win.isDestroyed()) return;
    const pick = ccmsend.trustPick(await win.webContents.executeJavaScript(`ccmPtyScreen(${id})`).catch(() => null));
    if (pick === 'yes') { p.write('\r'); return; }
    if (pick) p.write(pick === 'down' ? '\x1b[B' : '\x1b[A');
    setTimeout(tick, 700);
  };
  setTimeout(tick, 700);
}
// Claude Code's own trust (12/31): `claude --bg` has no screen to ask on and refuses, so once the user said yes its question is answered
// in a terminal nobody sees, closed as soon as the trust is recorded. → recorded or not
async function trustFolder(cwd) {
  const id = openPty([], cwd, 120, 40, false, 'default'), p = ptys.get(id); let out = '';
  p.onData((d) => { out += d; });
  try {
    for (const t0 = Date.now(); Date.now() - t0 < 30000 && ptys.has(id) && win && !win.isDestroyed(); await sleep(400)) {
      if (!await data.untrusted(cwd)) return true;
      const lines = await win.webContents.executeJavaScript(`ccmTextScreen(${JSON.stringify(out)}, 120, 40)`).catch(() => null), pick = ccmsend.trustPick(lines);
      if (!pick && lines?.some((l) => /\? for shortcuts|shift\+tab to cycle/.test(l))) return true; // it is past the question: trusted some other way
      if (pick) p.write(pick === 'yes' ? '\r' : pick === 'down' ? '\x1b[B' : '\x1b[A');
    }
    return !await data.untrusted(cwd);
  } finally { try { p.kill(); } catch { /* gone */ } }
}
const trustAsks = new Map(); // folder → the question on screen: two sub-sessions for one repository ask once
function askTrust(root, message, more = '') {
  if (!trustAsks.has(root)) trustAsks.set(root, dialog.showMessageBox(win, { type: 'question', buttons: ['신뢰하고 시작', '거절'], defaultId: 0, cancelId: 1, message,
    detail: `${root}\n${more}\nClaude Code 에서 처음 여는 폴더입니다. 신뢰하면 이 폴더의 파일을 읽고 고치고 실행할 수 있고, 다음부터 묻지 않습니다. 직접 만들었거나 믿는 곳에서 받은 것만 신뢰하세요.` }).then((a) => a.response === 0).finally(() => trustAsks.delete(root)));
  return trustAsks.get(root);
}
// 작업 폴더 바꾸기 :: Claude Code's own /cd typed into the background session, which moves its record along; done when the session reports the new folder
// ptyId: a Claude that runs in a tab's own terminal (no background session to attach to)
async function cdSession({ sessionId, dir, ptyId }) {
  const find = async () => (await data.listSessions()).find((x) => x.sessionId === sessionId && !x.machine), s = await find();
  const tab = s?.kind !== 'background' && s?.live && ptys.has(ptyId);
  if (!s || (s.kind !== 'background' && !tab) || s.provider || s.profile !== 'default') return { error: '이 PC 의 CCM 에서 실행 중인 Claude 세션만 옮길 수 있습니다.' };
  dir = String(dir || '').trim().replace(/(?<=[^\\/:])[\\/]+$/, '');
  if (!path.isAbsolute(dir) || /[\x00-\x1f]/.test(dir) || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return { error: '그 폴더가 없습니다.' };
  const real = (d) => { try { return fs.realpathSync(d); } catch { return d; } }, there = (x) => !!x && real(x.cwd || '') === real(dir);
  if (there(s)) return { error: '이미 그 폴더에서 일하고 있습니다.' };
  if (s.live && s.status !== 'idle') return { error: s.status === 'busy' ? '일하는 중입니다. 끝난 뒤에 옮겨 주세요.' : '답을 기다리는 중입니다. 먼저 답한 뒤에 옮겨 주세요.' };
  const root = await data.untrusted(dir);
  if (root && !await askTrust(root, `「${s.name}」 세션을 이 폴더로 옮깁니다`)) return { error: '신뢰하지 않은 폴더라 옮기지 않았습니다.' };
  if (root && !await trustFolder(dir)) return { error: 'Claude Code 의 폴더 신뢰 질문에 답하지 못했습니다. 새 세션(+)으로 이 폴더를 한 번 열어 주세요.' };
  if (!s.live) { const w = await data.agentAction('respawn', s.short, s.profile); if (!w.ok) return { error: `꺼진 세션을 다시 켜지 못했습니다: ${w.output}` }; }
  // its memories go along, and it is told where to save from now on: the talk still names the old folder's, and it would go on writing there
  const carry = async () => {
    try {
      const m = await data.carryMemory({ sessionId, from: s.cwd, to: dir }); if (!m) return '';
      const list = (l) => l.map((n) => `\`${n}\``).join(' · ');
      const text = `(알림) [CCM → ${s.name}] 사용자가 이 세션의 작업 폴더를 ${dir} 로 바꿨습니다. 앞으로 메모리는 \`${m.dir}\` 에 저장하고 색인도 그곳의 MEMORY.md 를 고치세요. 앞의 대화나 지침에 나오는 이전 메모리 폴더 \`${m.old}\` 에는 쓰지 마세요.${m.copied.length ? ` 이 세션의 메모리 ${m.copied.length}개는 새 폴더로 복사해 두었습니다: ${list(m.copied)}.` : ''}${m.kept.length ? ` 새 폴더에 같은 이름이 있어 복사하지 않은 것: ${list(m.kept)}.` : ''} 지금은 다른 일을 하지 말고 '확인' 이라고만 답하세요.`;
      if (tab) { const p = ptys.get(id); p.write('\x1b[200~' + text + '\x1b[201~'); await sleep(120); p.write('\r'); } else await sendToSession({ short: s.short, cwd: dir, profile: s.profile, text });
      await sleep(s.live ? 500 : 3000);
      if (!s.live) for (const t0 = Date.now(); Date.now() - t0 < 60000 && (await find())?.status === 'busy'; await sleep(1000)); // it goes off again below: after it has read this
      return '';
    } catch (e) { return `폴더는 옮겼지만 메모리를 이어 주지 못했습니다: ${e.message}`; }
  };
  let id = tab ? ptyId : attachPtys.get(s.short), out = '', mine = !ptys.has(id);
  try {
    for (let i = 0; mine; i++) { // a worker just respawned may refuse attach for a moment
      id = openPty(['attach', s.short], s.cwd, 140, 40, false, s.profile); out = ''; ptys.get(id).onData((d) => { out += d; });
      for (const t0 = Date.now(); Date.now() - t0 < 10000; await sleep(150)) { const m = ptyLast.get(id); if (!m || (m.sawPrompt && Date.now() - m.at > 600)) break; }
      if (ptys.has(id)) break;
      if (i >= 3) return { error: '세션에 붙지 못했습니다. 잠시 뒤 다시 해 주세요.' };
      await sleep(2000);
    }
    const draft = await win.webContents.executeJavaScript(mine ? `ccmTextDraft(${JSON.stringify(out)}, 140, 40)` : `ccmPtyDraft(${id})`);
    if (draft == null) return { error: '입력 칸이 보이지 않습니다. 터미널에서 열린 메뉴나 질문을 닫은 뒤 다시 해 주세요.' };
    if (draft) return { error: '입력 칸에 쓰던 글이 있습니다. 보내거나 지운 뒤 다시 해 주세요.' };
    const p = ptys.get(id); p.write(`/cd ${dir}`); await sleep(1200); p.write('\r'); // the path suggestions come up first
    for (const t0 = Date.now(); Date.now() - t0 < 20000; await sleep(700)) if (there(await find())) return { ok: true, warn: await carry() };
    return { error: '옮겨졌는지 확인하지 못했습니다. 세션의 터미널에서 결과를 봐 주세요.' };
  } finally {
    if (mine) try { ptys.get(id)?.kill(); } catch { /* gone */ }
    if (!s.live) await data.agentAction('stop', s.short, s.profile).catch(() => {}); // it was off: off again
  }
}
ipcMain.handle('session:cd', (_e, req) => cdSession(req));
// root: Claude Code's own (profile default) — the folder it would ask about; ok: the user already said yes to it on the 편성표
async function trustGate(profile, r, start, root, ok) {
  const { cwd, name } = r.create, link = tabProfile(profile), label = root ? 'Claude Code' : link ? link.name : 'agy';
  if (!root && (link ? data.trusts(cwd, { profile }) : agy.trusts(cwd))) return start();
  const go = async (why) => {
    if (root) { if (!await trustFolder(cwd)) return { error: `Claude Code 의 폴더 신뢰 질문에 답하지 못했습니다 (${root}). CCM 의 새 세션(+)으로 이 폴더를 한 번 열어 주세요.` }; }
    else trustYes.set(`${profile}\n${cwd}`, Date.now());
    const x = await start(); return x.text ? { text: `${x.text} · ${why}` } : x;
  };
  if (ok) return go('사용자가 편성표에서 폴더 신뢰를 승인했습니다');
  if (!root && data.trusts(cwd, { up: true })) return go(`Claude Code 가 신뢰한 폴더라 ${label} 도 신뢰하게 했습니다`);
  if (!win || win.isDestroyed()) return { error: `${label} 가 아직 신뢰하지 않은 폴더인데 (${cwd}) CCM 창이 닫혀 있어 사용자에게 물을 수 없습니다.` };
  notify(`ccm-send :: ${label} 폴더 신뢰`, `${r.from.name} 가 ${root ? '하위 세션' : label} 에게 일을 맡기려 합니다 — CCM 창에서 답해 주세요`);
  (async () => {
    const yes = root ? await askTrust(root, `${r.from.name} 가 이 폴더에서 하위 세션에게 일을 맡기려 합니다`, `세션 이름: ${name}\n`) : (await dialog.showMessageBox(win, { type: 'question', buttons: ['신뢰하고 시작', '거절'], defaultId: 0, cancelId: 1,
      message: `${r.from.name} 가 ${label} 에게 이 폴더에서 일을 맡기려 합니다`,
      detail: `${cwd}\n세션 이름: ${name}\n\n${label} 도 Claude Code 도 아직 신뢰하지 않은 폴더입니다. 신뢰하면 ${label} 가 이 폴더의 파일을 읽고 고치고 실행할 수 있습니다.${link ? ' git 저장소 안의 폴더면 그 저장소 전체를 신뢰합니다.' : ''}` })).response === 0;
    const x = yes ? await go('사용자가 폴더 신뢰를 승인했습니다') : { error: `사용자가 ${cwd} 를 ${label} 가 신뢰하는 것을 거절해 ${name} 를 시작하지 않았습니다.` };
    const o = (await allSessions().catch(() => [])).find((s) => s.sessionId === r.from.sessionId);
    if (o?.live) await deliver(o, `(알림) [CCM → ${o.name}] ${x.text || x.error}`, '').catch(() => {});
  })().catch(() => {});
  return { text: `${label} 가 아직 신뢰하지 않은 폴더라 (${cwd}) 사용자에게 CCM 창에서 묻고 있습니다. 답이 나오면 결과를 (알림) 으로 이 세션에 알립니다 — 그동안 같은 일로 new 를 다시 하지 마세요.` };
}
// ccm-send new --<연결한 프로필의 id> (12/17) :: the 새 세션 tab of a linked Claude profile (AI 연결) — claude-<id> in a terminal tab of this window,
// no daemon (that profile's has no service behind it and quits when idle). Its id is given here, so it is recorded at once; it ends
// with CCM and a message to it then opens the tab again (deliver)
const tabProfiles = () => connections.list().filter((c) => c.kind === 'claude-profile').map(({ id, name }) => ({ id, name })), tabProfile = (id) => tabProfiles().find((c) => c.id === id) || null;
// auto mode's server-side check does not pass such a gateway, so every command waits for the user in the tab: ccm-send alone
// (its (회신)) is allowed at launch — the skill's own command, quoted as the skill writes it or not; nothing else, settings untouched.
// Both names: a profile may hold the DEV build's skill too, and the model picks either
const sendAllow = (id) => { const p = data.profiles().find((x) => x.id === id); return p ? ['ccm-send', 'ccm-send-dev'].flatMap((n) => { const bin = path.join(p.dir, 'skills', n, 'ccm-send'); return [`Bash(${bin}:*)`, `Bash("${bin}":*)`]; }).join(',') : ''; };
const profileTab = (o) => (win && !win.isDestroyed() ? win.webContents.executeJavaScript(`ccmProfileTab(${JSON.stringify(o)})`).catch(() => null) : Promise.resolve(null));
async function newProfileTab({ cwd, name, model, profile }, prompt, own) {
  const { name: label } = tabProfile(profile);
  if (!data.profiles().some((p) => p.id === profile)) return { error: `이 PC 에 ${label} 가 없습니다 (~/.claude-${profile} · claude-${profile} 설치 필요).` };
  if (!win || win.isDestroyed()) return { error: `CCM 창이 닫혀 있어 ${label} 탭을 열 수 없습니다.` };
  let flags; try { flags = data.sessionFlags({ name, model, allowedTools: sendAllow(profile) }); } catch (e) { return { error: e.message }; }
  const id = require('crypto').randomUUID(), short = id.slice(0, 8);
  const ptyId = await profileTab({ id, cwd, name, profile, args: ['--session-id', id, ...flags, '--', prompt] });
  if (!ptyId) return { error: `${label} 탭을 열지 못했습니다.` };
  own(short, { model: model || null });
  for (const t0 = Date.now(); Date.now() - t0 < 30000 && ptys.has(ptyId); await sleep(1000)) {
    if ((await data.listSessions().catch(() => [])).some((s) => s.sessionId === id)) return { text: `만듦: ${name} (${label} · ${short}) — ${cwd} 의 CCM 탭에서 첫 지시로 일을 시작했습니다. 이어서 보낼 때: ccm-send ${short} <지시> · 멈출 때: ccm-send stop ${short} [이유]. CCM 을 끄면 같이 끝나고, 그 뒤 보내면 탭을 다시 열어 이어 갑니다` };
  }
  return ptys.has(ptyId) ? { text: `만듦: ${name} (${label} · ${short}) — ${cwd} 의 CCM 탭에서 시작했지만 30초 안에 대화가 시작되지 않았습니다 (처음 여는 폴더라 신뢰할지 묻는 등, 그 탭에서 답을 기다리는 중일 수 있음). 사용자에게 그 탭을 확인해 달라고 하세요` }
    : { error: `${label} 탭의 claude-${profile} 가 시작하자마자 끝났습니다. CCM 의 그 탭에서 이유를 확인하세요.` };
}
// 브라우저 조작 (src/browserctl.js, 실험 기능 'browser'): a session's ccm-browser command drives the pane beside it
const browserctl = require('./browserctl');
const shown = require('./shown');
const ccmsend = require('./ccmsend');
// 대신 회신 (src/relay.js, 12/26) :: a Codex · agy session that cannot run ccm-send (its sandbox) still answers: CCM carries the
// last answer of the turn that read the message to the sender, as that session's (회신)
const relay = require('./relay');
relay.init({
  status: async (t) => (await (t.provider === 'codex' ? codex : agy).listSessions().catch(() => [])).find((s) => s.sessionId === t.sessionId)?.status || null,
  deliver: async (p, text) => {
    const s = (await allSessions()).find((x) => x.sessionId === p.from.sessionId);
    if (!s) return;
    const e = Object.values(owns()).find((x) => x.child === p.target.short && x.owner.sessionId === p.from.sessionId);
    const d = await deliver(s, text + (e && !e.solo ? ccmsend.doneHint(p.target.short, archiveHours) : ''), '');
    if (d.error) return;
    if (e) { e.repliedAt = Date.now(); saveOwns(); } // as its own (회신) would: 자동 정리 counts from here
    send('ccm:msg', { from: p.target.sessionId, to: s.sessionId, text: text.slice(0, 300), at: Date.now() });
  },
});
// a Codex · agy session made by new: its first instruction is watched too, once the conversation shows in that CLI's list
async function watchNewCli(r, short) {
  const t = (await allSessions().catch(() => [])).find((s) => s.short === short && !s.machine && (s.provider === 'codex' || s.provider === 'agy'));
  if (t) relay.watch({ from: r.from, target: { ...t, name: r.create.name }, text: r.text, size: 0 }); // the name it was made with (the CLI's own list still shows its first prompt)
}
browserctl.init({
  userData: app.getPath('userData'), dev: DEV, profiles: data.profiles, saveShot, enabled: () => lab.enabled('browser'), send,
  // a call into the window's browser.js (ccmBrowserEnsure · ccmBrowserCursor · ccmBrowserDone), arguments as JSON
  win: (fn, ...a) => (win && !win.isDestroyed() ? win.webContents.executeJavaScript(`${fn}(${a.map((x) => JSON.stringify(x)).join(',')})`) : Promise.resolve({ error: 'CCM 창이 닫혀 있습니다.' })),
  // an account set to 「매번 묻기」: a native dialog, which no session can answer
  confirmLogin: async (a, me) => {
    if (!win || win.isDestroyed()) return false;
    const s = (await data.listSessions().catch(() => [])).find((x) => x.sessionId === me);
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['넣기', '1시간 동안 묻지 않기', '거절'], defaultId: 2, cancelId: 2, message: `"${a.label}" 계정으로 로그인할까요?`,
      detail: `${a.origin}\n요청한 세션: ${s?.name || String(me).slice(0, 8)}\n\nID/비밀번호는 CCM 이 직접 넣고 Claude 에게는 보이지 않습니다.\n「1시간 동안 묻지 않기」는 이 세션과 이 계정에만 적용되고, CCM 을 끄면 사라집니다.` });
    return [true, 'hour', false][r.response];
  },
  confirmUser: (why) => confirmUser(why),
});
// 브라우저 계정 (src/vault.js): the settings page and the pane's 「저장할까요?」. Only the app window may call these, never a page in the pane
const vault = require('./vault');
vault.init(app.getPath('userData'));
const own = (fn) => (e, ...a) => { if (!win || e.sender !== win.webContents) throw new Error('허용되지 않은 호출'); return fn(...a); };
// it is the user at the keyboard: Touch ID where there is one, else a native confirm. Throws when they say no
async function confirmUser(why) {
  const { systemPreferences } = require('electron');
  if (isMac && systemPreferences.canPromptTouchID()) await systemPreferences.promptTouchID(why).catch(() => { throw new Error('취소했습니다'); });
  else if ((await dialog.showMessageBox(win, { type: 'warning', buttons: ['계속', '취소'], defaultId: 1, cancelId: 1, message: `${why} :: 계속할까요?` })).response !== 0) throw new Error('취소했습니다');
}
// the 열쇠 of a page (browser.js): its site's accounts, and those that sign in elsewhere for it. null: not a page that takes any
ipcMain.handle('vault:site', own((url) => { if (!lab.enabled('browser')) return null; let origin; try { origin = vault.originOf(url); } catch { return null; } return { origin, mine: vault.list(origin), via: vault.via(origin) }; }));
ipcMain.handle('vault:login', own(({ wcId, id }) => browserctl.userLogin(wcId, id)));
ipcMain.handle('vault:csv', own(async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv'] }], message: '비밀번호 앱이나 브라우저에서 내보낸 CSV 파일' });
  return r.canceled ? null : vault.openCsv(r.filePaths[0]);
}));
ipcMain.handle('vault:csvTake', own((ids) => vault.takeCsv(ids)));
ipcMain.handle('vault:csvClose', own((del) => vault.closeCsv(!!del)));
ipcMain.handle('vault:list', own(() => vault.list()));
ipcMain.handle('vault:log', own(() => vault.readLog()));
ipcMain.handle('vault:check', own((c) => vault.check(c)));
ipcMain.handle('vault:save', own((a) => { const v = vault.save(a); browserctl.forget(v.id); vault.log({ session: '사용자', id: v.id, origin: v.origin, label: v.label, result: a.id ? '수정' : '저장' }); return v; }));
ipcMain.handle('vault:remove', own((id) => { const v = vault.list().find((x) => x.id === id); vault.remove(id); browserctl.forget(id); if (v) vault.log({ session: '사용자', origin: v.origin, label: v.label, result: '삭제' }); return true; }));
ipcMain.handle('vault:reveal', own(async (id) => {
  await confirmUser('저장한 비밀번호 보기');
  const v = vault.list().find((x) => x.id === id); if (v) vault.log({ session: '사용자', id: v.id, origin: v.origin, label: v.label, result: '비밀번호 보기' });
  return vault.secret(id).pw;
}));
// the socket is up while either feature is on; the skill folder exists only while 브라우저 조작 is
function teamSock() {
  const on = lab.enabled('team') || lab.enabled('browser'), send = { profiles: data.profiles(), userData: app.getPath('userData'), name: DEV ? 'ccm-send-dev' : 'ccm-send' };
  if (on) team.listen(); else team.close();
  if (lab.enabled('browser')) browserctl.install(team.sockPath()); else browserctl.uninstall();
  browserctl.link(on ? team.sockPath() : null);
  if (on) ccmsend.install({ ...send, sock: team.sockPath() }); else ccmsend.uninstall(send);
}
teamSock();
ipcMain.handle('team:list', () => team.list());
ipcMain.handle('team:start', (_e, req) => (lab.enabled('team') ? team.start(req) : { ok: false, output: '협업 모드가 꺼져 있습니다 (실험 기능)' }));
ipcMain.handle('team:end', (_e, id) => team.end(id));
ipcMain.handle('team:remove', (_e, { id, short }) => team.removeMember(id, short));
ipcMain.handle('team:log', (_e, id) => shell.openPath(team.logFile(String(id).replace(/[^a-z0-9]/g, ''))));
ipcMain.handle('ccmy:linkTail', (_e, id) => ccmylink.tail(id));
ipcMain.handle('ccmy:linkOpen', (_e, id) => shell.openPath(ccmylink.file(id)));
ipcMain.handle('ccmy:openHome', () => { fs.mkdirSync(ccmymem.home(), { recursive: true }); return shell.openPath(ccmymem.home()); });

// ---- live transcript tail (one watched file at a time) ----
let tail = null; // { sessionId, file, offset, watcher, timer } · 원격 PC 의 세션이면 { sessionId, away } (그 PC 의 host.js 가 append 를 보냄)
function stopTail() { if (tail) { tail.away?.call('unwatch', []).catch(() => {}); tail.watcher?.close(); clearTimeout(tail.timer); tail = null; } }
ipcMain.handle('transcript:watch', async (_e, sessionId) => {
  if (tail?.sessionId === sessionId) return true;
  stopTail();
  const away = machines.bySession(sessionId);
  if (away) { tail = { sessionId, away }; return away.call('watch', [sessionId]).catch(() => false); }
  const file = await data.findTranscript(sessionId);
  if (!file) return false;
  const t = { sessionId, file, offset: fs.statSync(file).size, watcher: null, timer: null, busy: false };
  const pump = async () => {
    if (t.busy || tail !== t) return;
    t.busy = true;
    try {
      const size = fs.statSync(t.file).size;
      if (size < t.offset) t.offset = 0;
      if (size > t.offset) {
        const turns = [];
        t.offset = await data.streamLines(t.file, t.offset, data.turnReader(t.file, turns, t.ctx ||= {}));
        if (turns.length && tail === t) send('transcript:append', { sessionId, turns });
      }
    } catch { /* file rotated */ } finally { t.busy = false; }
  };
  try { t.watcher = fs.watch(t.file, () => { clearTimeout(t.timer); t.timer = setTimeout(pump, 150); }); } catch { return false; }
  tail = t;
  return true;
});
ipcMain.handle('transcript:unwatch', () => { stopTail(); return true; });
// ---- 원격 PC (src/machines.js · src/host.js): 실험 기능 'remote' 가 켜져 있을 때만 연결한다 ----
machines.init(app.getPath('userData'), {
  changed: () => { send('machines:changed', machines.list()); send('sessions:changed'); },
  event: (name, ev) => {
    if (ev.ev === 'changed') send('sessions:changed');
    else if (ev.ev === 'msg') sendFromSession(String(ev.me), ev.args || {}).catch((e) => ({ error: e.message })).then((r) => machines.call(name, 'msgDone', [ev.id, r]).catch(() => {})); // ccm-send from a session on that PC
    else if (ev.ev === 'append' && tail?.away && tail.sessionId === ev.sessionId) send('transcript:append', { sessionId: ev.sessionId, turns: ev.turns });
    else if (ev.ev === 'show') showFromPc(ev);
  },
});
// ccm-show from a session on a remote PC (src/ccmshow.js → its host.js): the files are written under userData/shown (emptied at
// each start: they are only to look at) and the first opens in the session's browser pane (an Office document as its preview)
const SHOWN = path.join(app.getPath('userData'), 'shown');
shown.init(path.join(app.getPath('userData'), 'shown.json'));
fs.rmSync(SHOWN, { recursive: true, force: true });
// 문서 보기 (src/mdview.js) :: a .md as a page of the browser pane, made again when the file changes
const mdview = require('./mdview');
mdview.init({ dir: SHOWN, send });
ipcMain.handle('md:open', (_e, file) => { try { const f = String(file || ''); if (!path.isAbsolute(f) || !(mdview.MD.test(f) || /\.svg$/i.test(f))) throw new Error('문서나 도표가 아닙니다'); return { url: pathToFileURL(mdview.can(f) ? mdview.open(f) : f).href, name: path.basename(f) }; } catch (e) { return { error: e.code === 'ENOENT' ? '파일이 없습니다 (옮겼거나 지웠습니다)' : e.message }; } });
ipcMain.handle('md:info', (_e, url) => mdview.info(url));
// 도표 보기 :: its SVG for the window to draw as a PNG (renderer/mdview.js dgPng), that PNG copied or saved, and one text changed in the file
ipcMain.handle('dg:svg', (_e, url) => mdview.svg(url));
ipcMain.handle('dg:text', (_e, url, q) => { try { mdview.setText(url, q); return {}; } catch (e) { return { error: e.message }; } });
ipcMain.handle('dg:png', async (_e, url, png, copy) => {
  try {
    const i = mdview.info(url); if (i?.kind !== 'dg') throw new Error('도표가 아닙니다');
    if (copy) { await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]); return { ok: true }; }
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(i.copied ? app.getPath('downloads') : path.dirname(i.file), i.name.replace(/\.svg$/i, '') + '.png'), filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (r.canceled) return {};
    fs.writeFileSync(r.filePath, Buffer.from(png)); return { ok: true, name: path.basename(r.filePath) };
  } catch (e) { return { error: e.message }; }
});
async function showFromPc({ sessionId, files }) {
  try {
    const dir = path.join(SHOWN, String(Date.now()));
    const paths = files.map(({ name, data: b64 }) => {
      const rel = path.normalize(String(name));
      if (!rel || rel === '.' || path.isAbsolute(rel) || rel.split(path.sep)[0] === '..') return null; // the other PC names files inside this folder only
      const f = path.join(dir, rel);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, Buffer.from(String(b64), 'base64'));
      return f;
    });
    const page = paths[0] && pathToFileURL(await browserctl.viewable(paths[0])).href;
    if (page && win && !win.isDestroyed()) win.webContents.executeJavaScript(`ccmBrowserShow(${JSON.stringify(String(sessionId))}, ${JSON.stringify(page)}, ${JSON.stringify(path.basename(paths[0]))})`).then((r) => { if (r && !r.error) shown.add(String(sessionId), paths[0]); }).catch(() => {});
  } catch { /* a bad message from the other PC, or a document Quick Look could not read: nothing to show */ }
}
function remotePc(on) { if (on) { data.setRemote(machines); machines.start(); } else { machines.stop(); data.setRemote(null); } }
data.setConnections(connections.init(app.getPath('userData'))); useBuiltins(); machines.setConnections(connections.list());
remotePc(lab.enabled('remote'));
app.on('will-quit', () => machines.stop());
ipcMain.handle('machines:list', () => machines.list());
ipcMain.handle('machines:add', (_e, req) => machines.add(req));
ipcMain.handle('machines:remove', (_e, name) => machines.remove(name));
ipcMain.handle('machines:reconnect', (_e, name) => machines.reconnect(name));
ipcMain.handle('machines:retarget', (_e, { name, target }) => machines.retarget(name, target));
// 이 PC 를 원격 PC 로 :: 다른 PC 가 붙을 수 있는지 (ssh 22 포트 · node · claude · 데몬 서비스) 와 알려 줄 주소
ipcMain.handle('machines:tailnet', () => machines.tailnet());
ipcMain.handle('machines:self', async () => {
  const os = require('os'), net = require('net'), { execFile } = require('child_process');
  const sh = (cmd, args) => new Promise((r) => execFile(cmd, args, { env: data.env(), timeout: 5000 }, (err, out) => r(err ? '' : String(out).trim())));
  const ssh = await new Promise((r) => { const c = net.connect(22, '127.0.0.1'); c.setTimeout(1500); c.on('connect', () => { c.destroy(); r(true); }); c.on('error', () => r(false)); c.on('timeout', () => { c.destroy(); r(false); }); });
  const node = await sh('/bin/sh', ['-c', 'PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$PATH"; command -v node || ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -n 1']);
  const host = isMac ? (await sh('/usr/sbin/scutil', ['--get', 'LocalHostName'])) + '.local' : os.hostname();
  const tailscale = require('./host').tailscaleIp();
  const pub = ['id_ed25519.pub', 'id_ecdsa.pub', 'id_rsa.pub'].map((f) => path.join(os.homedir(), '.ssh', f)).find((f) => fs.existsSync(f));
  const claude = data.findClaude();
  return { platform: process.platform, user: os.userInfo().username, host, tailscale, ssh, node, claude: claude !== 'claude' && fs.existsSync(claude) ? claude : '',
    daemon: await require('./host').daemonState(), pubKey: pub ? fs.readFileSync(pub, 'utf8').trim() : '' };
});
ipcMain.handle('machines:keygen', () => new Promise((resolve, reject) => { // 이 PC 의 ssh 키가 없을 때만 (있는 키는 건드리지 않는다)
  const os = require('os'), f = path.join(os.homedir(), '.ssh', 'id_ed25519');
  if (fs.existsSync(f)) return resolve(fs.readFileSync(f + '.pub', 'utf8').trim());
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  require('child_process').execFile('ssh-keygen', ['-t', 'ed25519', '-N', '', '-q', '-f', f], { env: data.env() }, (err) => (err ? reject(err) : resolve(fs.readFileSync(f + '.pub', 'utf8').trim())));
}));
// 다른 PC 의 공개키를 이 PC 의 ~/.ssh/authorized_keys 에 :: 그 PC 가 이 PC 를 원격 PC 로 등록할 수 있게. 한 줄짜리 공개키만 받는다
ipcMain.handle('machines:authorize', (_e, key) => {
  key = String(key || '').trim();
  if (!/^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa) [A-Za-z0-9+/]+={0,3}( [^\r\n]{0,200})?$/.test(key)) throw new Error('공개키 한 줄(ssh-ed25519 AAAA… 이름)을 붙여 넣으세요');
  const dir = path.join(require('os').homedir(), '.ssh'), f = path.join(dir, 'authorized_keys');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const had = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  if (had.split('\n').some((l) => l.trim().split(' ').slice(0, 2).join(' ') === key.split(' ').slice(0, 2).join(' '))) return { added: false };
  fs.appendFileSync(f, (had && !had.endsWith('\n') ? '\n' : '') + key + '\n');
  fs.chmodSync(f, 0o600);
  return { added: true };
});
ipcMain.handle('machines:openSharing', () => (isMac ? shell.openExternal('x-apple.systempreferences:com.apple.Sharing-Settings.extension') : null)); // 원격 로그인 켜기 (관리자 권한이라 앱이 대신 못 켬)
ipcMain.on('pty:write', (_e, { id, data: d }) => ptys.get(id)?.write(d));
ipcMain.on('pty:resize', (_e, { id, cols, rows }) => { try { ptys.get(id)?.resize(cols, rows); } catch { /* exited */ } });
ipcMain.on('pty:kill', (_e, { id }) => ptys.get(id)?.kill());

// ---- change notifications: fs.watch, debounced ----
let linkWatch = [];
function watchLinked() { // 연결한 AI 의 대화가 생기고 바뀜 · 실행 상태 (run/<id>.json)
  for (const w of linkWatch) w?.close();
  linkWatch = data.linked().map((c) => watch(c.HOME, { recursive: true }, 'sessions:changed', (n) => /^(sessions|run)\/[^/]+\.json$/.test(n)));
}
function watch(dir, opts, event, filter) {
  let t;
  try {
    return fs.watch(dir, opts, (_ev, name) => {
      if (filter && !filter((name || '').replace(/\\/g, '/'))) return; // Windows reports backslashes
      clearTimeout(t);
      t = setTimeout(() => send(event), 500);
    });
  } catch (e) { console.warn('watch failed', dir, e.message); }
}

// Accelerators per platform. Off mac, menu accelerators fire before the page, so Ctrl+N/K/W (and the stock Edit
// menu's Ctrl+C/V/…) would steal keys from the xterm terminal (^C interrupt, ^W/^K line editing): use Ctrl+Shift+… there.
const ACC = isMac
  ? { new: 'CmdOrCtrl+N', search: 'CmdOrCtrl+K', needs: 'CmdOrCtrl+]', tree: 'CmdOrCtrl+B', palette: 'CmdOrCtrl+Shift+P', close: 'CmdOrCtrl+W', sub: (n) => `CmdOrCtrl+Shift+${n}`, split: 'CmdOrCtrl+\\', swap: 'CmdOrCtrl+Shift+\\', layout: 'CmdOrCtrl+Alt+\\' }
  : { new: 'Ctrl+Shift+N', search: 'Ctrl+Shift+K', needs: 'Ctrl+Shift+]', tree: 'Ctrl+Shift+B', palette: 'Ctrl+Shift+P', close: 'Ctrl+Shift+W', sub: (n) => `Ctrl+Alt+${n}`, split: 'Ctrl+Shift+\\', swap: 'Ctrl+Alt+\\', layout: 'Ctrl+Alt+Shift+\\' }; // Ctrl+\ is SIGQUIT in a terminal
// non-mac Edit menu: roles stay (items work) but registerAccelerator:false leaves the keys to Chromium / xterm
const editMenu = isMac ? { role: 'editMenu' } : { label: '편집', submenu: ['undo', 'redo', 'separator', 'cut', 'copy', 'paste', 'selectAll'].map((r) => r === 'separator' ? { type: 'separator' } : { role: r, registerAccelerator: false }) };

// the one shortcut that works from any app: bring the window forward on the session that has waited longest for an answer
const NEEDS_GLOBAL = 'Ctrl+Alt+]'; // J clashed with other apps (⌘⌥J is the browser console, ⌃⌥J was taken too)
// App menu: keeps Edit (clipboard shortcuts) and adds tab shortcuts as accelerators, so they work even
// while the embedded terminal has focus. The default menu's ⌘W (close window) is replaced by "탭 닫기".
// The 탭 menu and the in-app 단축키 안내 (설정 › 앱 › 단축키) are drawn from this one table: [group, label, accelerator, action, arg]
const SHORTCUTS = [
  ['세션 · 탭', '새 세션…', ACC.new, 'new'],
  ['세션 · 탭', '세션 목록 · 대화 검색', ACC.search, 'search'],
  ['세션 · 탭', `가장 오래 기다린 세션으로 · 없으면 안 본 완료 세션 (다른 앱에서는 ${isMac ? '⌃⌥]' : NEEDS_GLOBAL})`, ACC.needs, 'needs'],
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ['세션 · 탭', `${n}번째 탭`, `CmdOrCtrl+${n}`, 'tab', n]),
  ['세션 · 탭', '마지막 탭', 'CmdOrCtrl+0', 'tab', 0],
  ['세션 · 탭', '다음 탭', 'Ctrl+Tab', 'next'],
  ['세션 · 탭', '이전 탭', 'Ctrl+Shift+Tab', 'prev'],
  ['세션 · 탭', '탭 닫기 (세션은 유지)', ACC.close, 'close'],
  ['나란히 보기', '나란히 보기 켜기/끄기', ACC.split, 'split'],
  ['나란히 보기', '이전(왼쪽) 창으로 포커스', 'CmdOrCtrl+Alt+Left', 'splitFocus', 'left'],
  ['나란히 보기', '다음(오른쪽) 창으로 포커스', 'CmdOrCtrl+Alt+Right', 'splitFocus', 'right'],
  ['나란히 보기', '지금 창을 첫 번째 자리로 (2개면 좌우 바꾸기)', ACC.swap, 'splitSwap'],
  ['나란히 보기', '배치 바꾸기 (3·4개: 긴 창 1 + 2 · 2×2 ↔ 세로 열)', ACC.layout, 'splitLayout'],
  ['세션 화면', '터미널', ACC.sub(1), 'sub', 'terminal'],
  ['세션 화면', '대화', ACC.sub(2), 'sub', 'transcript'],
  ['세션 화면', '통계', ACC.sub(3), 'sub', 'stats'],
  ['세션 화면', '메모리', ACC.sub(4), 'sub', 'memory'],
  ['세션 화면', '셸 패널 보이기/숨기기', 'Ctrl+`', 'shell'],
  ['세션 화면', '폴더 트리 보이기/숨기기', ACC.tree, 'tree'],
  ['기타', '명령 팔레트 (모든 명령 찾기)', ACC.palette, 'palette'],
  ['기타', '설정 (테마 · 글꼴 · 알림 · CCMy · 기능)', 'CmdOrCtrl+,', 'settings'],
];
ipcMain.on('app:shortcuts', (e) => { e.returnValue = SHORTCUTS.map(([group, label, acc, action, arg]) => ({ group, label, acc, action, arg })); });
function buildMenu() {
  const key = (action, arg) => () => send('shortcut', { action, arg });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : []),
    editMenu,
    { label: '탭', submenu: [
      ...SHORTCUTS.flatMap(([group, label, accelerator, action, arg], i) => [...(i && SHORTCUTS[i - 1][0] !== group ? [{ type: 'separator' }] : []), { label, accelerator, click: key(action, arg) }]),
      { type: 'separator' },
      { label: '단축키 안내', click: key('keys') },
    ] },
    { label: '보기', submenu: [{ role: 'reload', ...(isMac ? {} : { registerAccelerator: false }) /* Ctrl+R = shell history search */ }, { role: 'toggleDevTools' }, { type: 'separator' },
      // not the zoom roles: they act on Electron's "focused" webContents, which is a <webview> whenever the browser pane has one,
      // so ⌘+ only ever zoomed the browser. The renderer picks: terminal → its font size, browser → that page, else the app
      { label: '실제 크기', click: key('zoom', 0) }, // ⌘0 stays 마지막 탭
      { label: '확대 (터미널은 글자 크기)', accelerator: 'CmdOrCtrl+Plus', click: key('zoom', 1) },
      { label: '확대', accelerator: 'CmdOrCtrl+=', click: key('zoom', 1), visible: false }, // ⌘= without Shift
      { label: '축소 (터미널은 글자 크기)', accelerator: 'CmdOrCtrl+-', click: key('zoom', -1) },
      { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: '윈도우', submenu: [{ role: 'minimize' }, ...(isMac ? [{ role: 'zoom' }, { type: 'separator' }, { role: 'front' }] : [])] },
  ]));
}

app.on('will-quit', () => globalShortcut.unregisterAll());
app.whenReady().then(() => {
  if (!DEV) try { globalShortcut.register(NEEDS_GLOBAL, () => { if (!win || win.isDestroyed()) return; win.show(); win.focus(); send('shortcut', { action: 'needs' }); }); } catch { /* taken by another app: the in-app key still works */ }
  scheduleUpdateChecks();
  if (app.isPackaged) appusage.start(app.getVersion()); // dev runs and harness scripts are not team usage
  if (!app.isPackaged) app.dock?.setIcon(path.join(__dirname, '..', 'build', 'icon.png')); // dev runs show our icon too
  data.loginPath().then((ok) => { if (ok) send('sessions:changed'); });
  buildMenu();
  createWindow();
  require('./perflog').start({ app, win: () => (win && !win.isDestroyed() ? win : null), warn: (mb) => notify(`CCM 메모리 ${(mb / 1024).toFixed(1)}GB`, '세션들이 쉬고 있을 때 CCM 을 껐다 켜면 줄어듭니다. 백그라운드 세션은 그대로 돕니다') });
  watch(path.join(data.HOME, 'sessions'), {}, 'sessions:changed');
  watch(codex.LOCKS, {}, 'sessions:changed'); // Codex 세션이 켜지고 꺼짐
  watch(codex.SESSIONS, { recursive: true }, 'sessions:changed', (n) => n.endsWith('.jsonl')); // Codex 의 작업 중 · 완료 (목록은 덧붙은 부분만 읽음)
  watch(agy.PRESENCE, {}, 'sessions:changed'); // agy 대화가 열리고 닫힘
  watchLinked();
  watch(agy.HOME, {}, 'sessions:changed', agy.changed); // agy 의 작업 중 · 완료 · 제목
  watch(path.join(data.HOME, 'jobs'), { recursive: true }, 'sessions:changed', (n) => n.endsWith('state.json') || n.endsWith('pins.json'));
  watch(data.PROJECTS, { recursive: true }, 'memory:changed', (n) => n.includes('/memory/'));
  watch(data.PROJECTS, { recursive: true }, 'sessions:changed', (n) => n.endsWith('custom-title.json'));
});
// certificate errors in the browser pane: denied unless the user allowed that host (sites with private CAs)
const trustedHosts = new Set();
ipcMain.handle('wv:trustHost', (_e, host) => { if (/^[\w.-]+(:\d+)?$/.test(host)) trustedHosts.add(host); return [...trustedHosts]; });
app.on('certificate-error', (e, wc, url, _err, _cert, cb) => {
  let host = ''; try { host = new URL(url).host; } catch { /* leave */ }
  if (wc.getType && wc.getType() === 'webview' && trustedHosts.has(host)) { e.preventDefault(); cb(true); } else cb(false);
});
// the browser pane's <webview>: a link or window.open without a size opens as a tab beside it (browser.js ccmBrowserPopup; past
// the tab limit, in the same view), no node access. A sized popup (window.open with features :: Google · Apple sign-in) opens as
// a real popup window on the same session: it keeps window.opener, which a sign-in popup hands its result back through (as a
// tab it had no opener and stopped blank at accounts.google.com/gsi/transform). Inside a popup, a sized one is a popup again
// and anything else opens in that popup.
const popupOpts = () => ({ autoHideMenuBar: true, ...(win && !win.isDestroyed() ? { parent: win } : {}), webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } });
function paneOpens(contents, asTab) {
  contents.setWindowOpenHandler(({ url, disposition }) => {
    if (disposition === 'new-window' && (/^https?:/i.test(url) || url === 'about:blank')) return { action: 'allow', overrideBrowserWindowOptions: popupOpts() };
    if (!/^https?:/i.test(url)) return { action: 'deny' };
    const same = () => { if (!contents.isDestroyed()) contents.loadURL(url); };
    if (asTab) asTab(url, disposition, same); else same();
    return { action: 'deny' };
  });
  contents.on('did-create-window', (child) => paneOpens(child.webContents, null));
}
app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() !== 'webview') return;
  paneOpens(contents, (url, disposition, same) => {
    if (!win || win.isDestroyed()) return same();
    win.webContents.executeJavaScript(`ccmBrowserPopup(${contents.id}, ${JSON.stringify(url)}, ${disposition === 'background-tab'})`).then((ok) => { if (!ok) same(); }, same);
  });
  contents.on('will-attach-webview', (e, prefs) => { prefs.nodeIntegration = false; prefs.contextIsolation = true; });
});
app.on('window-all-closed', () => { setup.cancel(); app.quit(); });
// node-pty aborts the app ("예기치 않게 종료") when a terminal's exit arrives while Electron is taking Node down: end them all first, then go on.
// One that ignores the hang-up is killed after 3 s: Node's own teardown would wait for it for as long as it runs
let ptysEnded = false;
app.on('will-quit', (e) => {
  if (ptysEnded || !livePtys.size) return;
  ptysEnded = true; e.preventDefault();
  const end = (sig) => { for (const p of livePtys) try { p.kill(sig); } catch { /* already gone */ } };
  end();
  const t0 = Date.now(), wait = setInterval(() => {
    const ms = Date.now() - t0;
    if (livePtys.size && ms < 5000) { if (ms > 3000 && process.platform !== 'win32') end('SIGKILL'); return; } // ConPTY takes no signal: its kill() already ends the process
    clearInterval(wait); app.quit();
  }, 20);
});
// 끌 때 남은 사용 분을 보낸다 (2초 이내); 보낼 것이 없으면 바로 끝난다
let usageFlushed = false;
app.on('before-quit', (e) => {
  if (usageFlushed) return;
  usageFlushed = true;
  const p = appusage.flush();
  if (p) { e.preventDefault(); p.finally(() => app.quit()); }
});
