'use strict';
// 원격 PC 쪽 (12/4) :: 등록한 PC 의 CCM (src/machines.js) 이 ssh 로 ~/.ccm-host/ 에 data.js 와 함께 올려 `node host.js` 로 띄운다.
// 표준 입출력 한 줄 JSON :: 요청 {id, fn, args} → 답 {id, ok, result | error}. 알림 {ev:'changed'} · {ev:'append', sessionId, turns} · {ev:'show', sessionId, files}
// ssh 가 끊기면 stdin 이 닫혀 같이 끝난다. 세션은 이 PC 의 Claude Code 데몬에서 돌아 그대로 남는다
const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');
const net = require('net');
const { execFile } = require('child_process');
const data = require('./data');
const ccmshow = require('./ccmshow');
const ccmsend = require('./ccmsend');
const skills = require('./skills');

// macOS :: ssh 로 들어온 프로세스는 키체인을 못 읽어 거기서 띄운 데몬은 Claude 로그인 · gh 가 안 된다.
// 그래서 데몬은 로그인 세션(gui/<uid>)의 LaunchAgent 로 띄우고, ssh 에서는 kickstart 로 깨우기만 한다
const LABEL = 'com.ccm.claude-daemon';
const PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', LABEL + '.plist');
const DIR = path.join(os.homedir(), '.ccm-host');
const SERVICE = () => `gui/${process.getuid()}/${LABEL}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { env: data.env(), timeout: 15000 }, (err, out, errOut) => resolve({ code: err ? 1 : 0, out: `${out}${errOut}`.trim() })));
// 세션이 쓰는 PATH :: 훅 · MCP 가 node 를 찾도록 이 node 의 폴더도 (CCM 앱 안에서 불릴 때는 Electron 이라 빼고)
const hostPath = () => [...(process.versions.electron ? [] : [path.dirname(process.execPath)]), data.env().PATH].join(path.delimiter);

const xml = (s) => `<string>${String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</string>`;
const plist = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- CCM 원격 PC :: Claude Code 데몬을 로그인 세션에서 띄워 키체인(Claude 로그인 · gh)을 쓰게 한다. 다른 PC 의 CCM 이 ssh 로 kickstart 한다 -->
<plist version="1.0">
<dict>
  <key>Label</key>${xml(LABEL)}
  <key>ProgramArguments</key><array>${xml(data.findClaude())}${xml('daemon')}${xml('run')}</array>
  <key>EnvironmentVariables</key><dict><key>PATH</key>${xml(hostPath())}</dict>
  <key>WorkingDirectory</key>${xml(os.homedir())}
  <key>RunAtLoad</key><false/>
  <key>KeepAlive</key><false/>
  <key>ProcessType</key>${xml('Interactive')}
  <key>StandardOutPath</key>${xml(path.join(DIR, 'daemon-launchd.log'))}
  <key>StandardErrorPath</key>${xml(path.join(DIR, 'daemon-launchd.log'))}
</dict>
</plist>
`;
async function daemonState() {
  if (process.platform !== 'darwin') return { needed: false };
  return { needed: true, installed: fs.existsSync(PLIST), loaded: (await run('launchctl', ['print', SERVICE()])).code === 0 };
}
async function setupDaemon() {
  if (process.platform !== 'darwin') return { ok: true };
  const want = plist(), st = await daemonState();
  if (st.loaded && fs.existsSync(PLIST) && fs.readFileSync(PLIST, 'utf8') === want) return { ok: true };
  fs.mkdirSync(path.dirname(PLIST), { recursive: true });
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(PLIST, want);
  if (st.loaded) { // 바뀐 설정 (claude 경로 · PATH) 으로 다시 올린다. bootout 은 바로 돌아오고 내려가는 중에 bootstrap 하면 오류 5
    await run('launchctl', ['bootout', SERVICE()]);
    for (let i = 0; i < 40 && (await run('launchctl', ['print', SERVICE()])).code === 0; i++) await sleep(250);
  }
  const r = await run('launchctl', ['bootstrap', `gui/${process.getuid()}`, PLIST]);
  return r.code === 0 ? { ok: true } : { ok: false, output: r.out || 'launchctl bootstrap 실패 (이 PC 에 로그인되어 있어야 합니다)' };
}
// --bg · resume · respawn 앞에 :: 데몬이 없으면 ssh 쪽 CLI 가 로그인 안 된 데몬을 스스로 띄우므로 먼저 로그인 세션의 데몬을 깨운다.
// ssh 의 claude attach 가 이미 띄운 것 (origin transient) 도 키체인을 못 읽어 새 세션이 Not logged in 으로 멈추므로, 서비스 데몬이 넘겨받게 한다 (세션은 그대로 이어짐)
async function ensureDaemon() {
  if (process.platform !== 'darwin') return;
  const st = await setupDaemon();
  if (!st.ok) throw new Error(`원격 PC 데몬 서비스를 올리지 못했습니다 :: ${st.output}`);
  for (let i = 0; i < 40; i++) {
    const out = (await run(data.findClaude(), ['daemon', 'status'])).out, up = /control\.sock:\s*reachable/.test(out);
    if (up && !/origin:\s*transient/.test(out)) return;
    if (i % 8 === 0) await run('launchctl', ['kickstart', SERVICE()]); // 이미 돌고 있으면 그대로 (-k 없음). 막 뜬 transient 는 아직 넘겨주지 못할 수 있어 2초마다 다시
    if (up && i === 39) return; // 넘겨받지 못함: 예전처럼 그 데몬으로
    await sleep(250);
  }
  throw new Error('원격 PC 의 Claude 데몬이 뜨지 않습니다. 그 PC 에 로그인(화면 잠금은 괜찮음)되어 있는지 확인하세요');
}

// this PC's Tailscale address (100.64.0.0/10), '' without one
const tailscaleIp = () => Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address))?.address || '';

async function info() {
  return {
    tailscale: tailscaleIp(),
    platform: process.platform, hostname: os.hostname(), user: os.userInfo().username, home: os.homedir(), node: process.version,
    claude: data.findClaude(), cliVersion: await data.cliVersion(), path: hostPath(), daemon: await daemonState(),
    clis: { codex: require('./codex').bin(), agy: require('./agy').bin() }, // 꺼진 대화의 이어가기 (machines.js ptySpec)
    profiles: data.profiles().map(({ id, name, dir, model }) => ({ id, name, dir, model })),
  };
}

const emit = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');

// 보고 있는 대화 하나의 새 줄 (main.js transcript:watch 와 같은 방식)
let tail = null;
function unwatch() { if (tail) { tail.watcher?.close(); clearTimeout(tail.timer); tail = null; } return true; }
async function watch(sessionId) {
  if (tail?.sessionId === sessionId) return true;
  unwatch();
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
        t.offset = await data.streamLines(t.file, t.offset, data.turnReader(t.file, turns, t.ctx ||= {})); // Claude · Codex · agy
        if (turns.length && tail === t) emit({ ev: 'append', sessionId, turns });
      }
    } catch { /* file rotated */ } finally { t.busy = false; }
  };
  try { t.watcher = fs.watch(t.file, () => { clearTimeout(t.timer); t.timer = setTimeout(pump, 150); }); } catch { return false; }
  tail = t;
  return true;
}

// 세션 목록이 바뀌는 곳 (main.js 의 watch 와 같은 곳들, 프로필마다) → {ev:'changed'}
function watchChanges() {
  let t;
  const fire = () => { clearTimeout(t); t = setTimeout(() => emit({ ev: 'changed' }), 500); };
  const w = (dir, opts, filter) => { try { fs.watch(dir, opts, (_e, n) => { if (!filter || filter(String(n || ''))) fire(); }); } catch { /* not there yet, or no recursive watch (old Node on Linux) */ } };
  for (const p of data.profiles()) {
    w(path.join(p.dir, 'sessions'), {});
    w(path.join(p.dir, 'jobs'), { recursive: true }, (n) => n.endsWith('state.json') || n.endsWith('pins.json'));
    w(path.join(p.dir, 'projects'), { recursive: true }, (n) => n.endsWith('custom-title.json'));
  }
}

// ccm-show (src/ccmshow.js): 이 PC 의 세션이 만든 파일을 지금 이 PC 에 붙어 있는 CCM 으로 올려 보낸다 → {ev:'show', sessionId, files:[{name, data}]}
// 그 CCM 이 브라우저 칸에 띄운다. 붙어 있는 CCM 마다 이 host 가 하나씩 돌아 각자 ~/.ccm-host/show/pc-<pid>.sock 을 연다
function showFiles(q) {
  const files = Array.isArray(q?.args?.files) ? q.args.files.map(String) : [];
  if (q?.fn !== 'show' || !files.length || !files.every((f) => path.isAbsolute(f))) throw new Error('잘못된 요청');
  if (files.reduce((n, f) => n + fs.statSync(f).size, 0) > ccmshow.MAX) throw new Error(`파일이 너무 큽니다 (${ccmshow.MAX >> 20}MB 까지)`);
  const base = path.dirname(files[0]), rel = (f) => { const r = path.relative(base, f); return r.startsWith('..') ? path.basename(f) : r; }; // the HTML's images keep their relative paths
  emit({ ev: 'show', sessionId: String(q.me), files: files.map((f) => ({ name: rel(f), data: fs.readFileSync(f).toString('base64') })) });
  // shortcut: the other CCM does not answer back, so a pane it could not open (no such session there) still reads as sent; add a reply event if that bites
  return `다른 PC 의 CCM 으로 보냈습니다 — 그 화면에서 이 세션의 브라우저 칸에 열립니다: ${path.basename(files[0])}`;
}
// ccm-send (src/ccmsend.js) from a session here: up the line as {ev:'msg', id, me, args}; that CCM finds the session, types it in
// and answers with msgDone(id, { text } | { error }), which goes back to the command
const waiting = new Map();
let msgN = 0;
function relayMsg(q) {
  const a = q.args || {}, args = a.list ? { list: true } : a.plan ? { plan: a.plan } : { to: String(a.to ?? ''), text: String(a.text ?? '') };
  for (const k of ['cwd', 'model', 'why', 'cli']) if (!a.list && !a.plan && a[k]) args[k] = String(a[k]); // ccm-send new: its folder (on this PC) and options; without cwd the CCM took the name for a session to send to
  if (args.cwd && a.solo) args.solo = true;
  if (!a.list && !a.plan && ['stop', 'close', 'remove'].includes(a.act)) args.act = a.act; // ccm-send stop · close (text = the reason)
  return new Promise((resolve) => {
    const id = ++msgN, t = setTimeout(() => { waiting.delete(id); resolve({ error: '다른 PC 의 CCM 이 1분 안에 답하지 않았습니다.' }); }, 60000);
    waiting.set(id, (r) => { clearTimeout(t); resolve(r && typeof r === 'object' ? r : { error: 'CCM 의 답을 읽지 못했습니다.' }); });
    emit({ ev: 'msg', id, me: String(q.me), args });
  });
}
function msgDone(id, r) { const w = waiting.get(id); if (w) { waiting.delete(id); w(r); } return true; }
// 다른 PC 의 CCM 에서 이 PC 의 세션에 붙인 캡처 (12/5) :: 이 PC 의 Claude 가 읽게 ~/.ccm-host/shots 에 두고 그 경로를 돌려줌
// (이름은 그쪽이 준 것이라 이미지 확장자만 받고 글자를 걸러 씀) · 하루 지난 것은 지움
const SHOTS = path.join(os.homedir(), '.ccm-host', 'shots');
function putShot(name, b64) {
  const ext = /\.(png|jpe?g|webp|gif)$/i.exec(String(name))?.[1].toLowerCase();
  if (!ext) throw new Error('not an image');
  fs.mkdirSync(SHOTS, { recursive: true, mode: 0o700 });
  for (const f of fs.readdirSync(SHOTS)) try { if (Date.now() - fs.statSync(path.join(SHOTS, f)).mtimeMs > 86400000) fs.unlinkSync(path.join(SHOTS, f)); } catch { /* gone */ }
  const file = path.join(SHOTS, `${Date.now()}-${path.basename(String(name)).replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40)}.${ext}`);
  fs.writeFileSync(file, Buffer.from(String(b64), 'base64'));
  return file;
}
function showServer() {
  if (process.platform === 'win32') return; // shortcut: unix sockets only, so a Windows PC has no ccm-show; use a named pipe if one is ever registered
  const sock = path.join(ccmshow.SOCKS, `pc-${process.pid}.sock`);
  try {
    fs.mkdirSync(ccmshow.SOCKS, { recursive: true, mode: 0o700 });
    net.createServer((c) => {
      let buf = '';
      c.setEncoding('utf8');
      c.on('error', () => {});
      c.on('data', async (d) => {
        buf += d;
        const i = buf.indexOf('\n');
        if (i === -1) { if (buf.length > 1 << 20) c.destroy(); return; }
        c.removeAllListeners('data');
        let r; try { const q = JSON.parse(buf.slice(0, i)); r = q?.fn === 'msg' ? await relayMsg(q) : { text: showFiles(q) }; } catch (e) { r = { error: e.message }; }
        if (c.destroyed) return;
        c.end(JSON.stringify(r) + '\n');
      });
    }).on('error', () => {}).listen(sock);
    process.on('exit', () => { try { fs.unlinkSync(sock); } catch { /* gone */ } });
  } catch { return; } // no ccm-show from this PC; the rest works
  const sq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
  const put = (p, all) => { // all: at the start (the new version over the old); else only what is missing
    const d = path.join(p.dir, 'skills'), want = (n) => all || !fs.existsSync(path.join(d, n, n));
    if (want('ccm-show')) try { ccmshow.install(path.join(d, 'ccm-show'), 'ccm-show', `exec ${sq(process.execPath)} ${sq(path.join(__dirname, 'ccmshow.js'))}`); } catch { /* a profile we cannot write */ }
    if (want('ccm-send')) ccmsend.installPc([p]);
  };
  for (const [d, note] of [[ccmsend.CODEX_SKILLS(), ccmsend.CODEX_NOTE], [path.join(ccmsend.AGY_CONFIG(), 'skills'), ccmsend.AGY_NOTE]]) // this PC's Codex · agy
    if (fs.existsSync(path.dirname(d))) try { ccmshow.install(path.join(d, 'ccm-show'), 'ccm-show', `exec ${sq(process.execPath)} ${sq(path.join(__dirname, 'ccmshow.js'))}`, note); } catch { /* that CLI only goes without */ }
  for (const p of data.profiles()) {
    put(p, true);
    // this PC's own CCM can take them away (its copy written over ours, removed when its features go off): back at once
    let t; try { fs.watch(path.join(p.dir, 'skills'), () => { clearTimeout(t); t = setTimeout(() => put(p, false), 300); }); } catch { /* written again at the next connect */ }
  }
}

// 다른 PC 가 부를 수 있는 것 :: 이 목록 밖의 data.js 함수 (메모리 쓰기 · 폴더 옮기기 …) 는 막는다
const DATA_FNS = new Set(['listSessions', 'transcript', 'tailTurns', 'sessionStats', 'setPinned', 'renameSession', 'deleteTranscript', 'agentAction', 'endSession', 'newSession', 'resumeInBackground', 'sessionOpts', 'cliVersion', 'repoDiff']);
// 새 세션 › 폴더 고르기 (renderer/pcdir.js): the folders in one folder of this PC, names only. '' = home
async function dirs(dir) {
  const home = os.homedir(), at = String(dir || '').trim().replace(/^~(?=$|[\\/])/, home) || home;
  if (!path.isAbsolute(at)) return { dir: at, home, missing: true };
  const d = path.resolve(at), up = path.dirname(d);
  let all; try { all = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { return ['ENOENT', 'ENOTDIR'].includes(e.code) ? { dir: d, home, missing: true } : { dir: d, home, up, list: [], denied: true }; }
  const list = await Promise.all(all.filter((x) => !x.name.startsWith('.')).map(async (x) => ((x.isDirectory() || (x.isSymbolicLink() && await fs.promises.stat(path.join(d, x.name)).then((s) => s.isDirectory(), () => false))) ? { name: x.name, dir: path.join(d, x.name) } : null)));
  return { dir: d, home, up: up === d ? null : up, list: list.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)) };
}
const HOST_FNS = { info, dirs, setConnections: (list) => { data.setConnections(list); return Object.fromEntries(data.linked().map((c) => [c.id, c.bin()])); }, // 붙은 CCM 의 AI 연결 → 그 프로그램이 이 PC 의 어디에 있는지
  setupDaemon, watch, unwatch, msgDone, inbox: ccmsend.post, inboxCli: ccmsend.postCli, putShot, // + 스킬 보관함 (skillstore.js): 이 PC 의 스킬 자리
  skillScan: () => skills.scan(), skillRead: (id, name) => skills.read(id, name), skillWrite: (id, name, fl, expect) => skills.write(id, name, fl, expect), skillRemove: (id, name, expect) => skills.remove(id, name, expect) }; // inbox: a message for a terminal session here (main.js sendFromSession) · putShot: a screenshot pasted on the other PC
async function handle(fn, args) {
  if (!Array.isArray(args)) throw new Error('bad args');
  if (Object.hasOwn(HOST_FNS, fn)) return HOST_FNS[fn](...args);
  if (!DATA_FNS.has(fn)) throw new Error(`unknown fn: ${fn}`);
  if (fn === 'newSession' || fn === 'resumeInBackground' || (fn === 'agentAction' && args[0] === 'respawn')) await ensureDaemon();
  return data[fn](...args);
}

function serve() {
  data.setCacheDir(path.join(DIR, 'cache'));
  process.stdout.on('error', () => process.exit(0)); // the other side is gone
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    let req; try { req = JSON.parse(line); } catch { return; }
    try { emit({ id: req.id, ok: true, result: await handle(req.fn, req.args) }); } catch (e) { emit({ id: req.id, ok: false, error: String(e?.message || e) }); }
  }).on('close', () => process.exit(0));
  watchChanges();
  showServer();
}

if (require.main === module) serve();
module.exports = { tailscaleIp, daemonState, setupDaemon, handle };
