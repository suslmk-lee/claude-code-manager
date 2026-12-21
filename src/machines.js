'use strict';
// 원격 PC (12/4, 실험 기능 'remote') :: 등록한 PC 마다 ssh 로 host.js 를 띄워 두고 (src/host.js) 그 PC 의 세션을 이 앱의 세션처럼 다룬다.
// 세션 · 프로필은 '@이름' (그 PC 의 기본 프로필) · '@이름/프로필' 로 구분하고, data.js 가 그 호출을 여기로 넘긴다 (data.setRemote).
// 터미널은 ssh -tt 로 그 PC 의 `claude attach`. 파일은 옮기지 않고, 작업은 언제나 그 PC 에서 돈다
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const readline = require('readline');
const { spawn } = require('child_process');
const data = require('./data');

const NAME = /^[A-Za-z0-9_-]{1,24}$/;
const TARGET = /^(?!-)([A-Za-z0-9._-]+@)?[A-Za-z0-9._-]+$/; // user@host 또는 ~/.ssh/config 의 Host 별칭 (포트 등은 거기서)
const PROF = /^@([A-Za-z0-9_-]{1,24})(?:\/([A-Za-z0-9_.-]+))?$/;
const SSH = fs.existsSync('/usr/bin/ssh') ? '/usr/bin/ssh' : 'ssh';
const BUNDLE = ['winproc.js', 'codex.js', 'agy.js', 'data.js', 'ccmshow.js', 'ccmsend.js', 'skills.js', 'host.js'].map((f) => [f, fs.readFileSync(path.join(__dirname, f))]);
const STAMP = crypto.createHash('sha256').update(Buffer.concat(BUNDLE.map(([, b]) => b))).digest('hex').slice(0, 16); // 올린 판이 다르면 다시 올린다

let file = null, hooks = { changed() {}, event() {} }, running = false;
const M = new Map(); // name → { name, target, status, error, info, proc, pending, seq, timer, tries }
const bySid = new Map(); // sessionId → machine name (listSessions 가 채움)

const sshBase = () => ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=8', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3',
  ...(process.platform === 'win32' ? [] : ['-o', 'ControlMaster=auto', '-o', `ControlPath=${path.join(os.homedir(), '.ssh', 'ccm-%C')}`, '-o', 'ControlPersist=60'])]; // 연결 하나를 터미널들과 나눠 쓴다
// shortcut: 그 PC 의 로그인 셸이 sh 계열(bash · zsh)이라고 본다 :: '\'' 인용. fish · Windows 원격은 sh -c 로 감싸야 함
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const PROBE = `sh -c ${q('PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$PATH"; echo "$(command -v node || ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -n 1)"; cat "$HOME/.ccm-host/stamp" 2>/dev/null; echo')}`;
const put = (name, last) => `sh -c ${q(`mkdir -p "$HOME/.ccm-host" && chmod 700 "$HOME/.ccm-host" && cat > "$HOME/.ccm-host/${name}"${last ? ` && echo ${STAMP} > "$HOME/.ccm-host/stamp"` : ''}`)}`;

function sshRun(m, cmd, input) {
  return new Promise((resolve, reject) => {
    const p = spawn(SSH, [...sshBase(), m.target, cmd], { env: data.env(), windowsHide: true });
    let out = '', err = '', code = null, ended = false;
    // ConnectTimeout covers only the TCP connect: a hang after it (a stuck control master, a changed address) would sit at 연결 중 forever
    const t = setTimeout(() => { p.kill(); reject(Object.assign(new Error(`ssh 응답 없음 (30초)${err.trim() ? ` :: ${err.trim().split('\n').pop()}` : ''}`), { kind: 'offline' })); }, 30000);
    // not 'close': a call that becomes the ControlPersist master leaves it in the background holding stderr open
    const done = () => { if (code !== null && ended) { clearTimeout(t); code === 0 ? resolve(out) : reject(sshError(err, code)); } };
    p.stdout.on('data', (d) => { out += d; });
    p.stdout.on('end', () => { ended = true; done(); });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('exit', (c) => { code = c ?? 1; setTimeout(done, 50); }); // a moment for the last stderr bytes
    p.stdin.end(input || '');
  });
}
function sshError(err, code) {
  const e = new Error(String(err).trim().split('\n').pop() || `ssh 종료 코드 ${code}`);
  e.kind = /Permission denied|Too many authentication/i.test(err) ? 'auth' : /Could not resolve|Connection refused|timed out|No route|Network is unreachable|Host is down/i.test(err) ? 'offline' : 'error';
  return e;
}

const view = (m) => ({ name: m.name, target: m.target, status: m.status, error: m.error || '', info: m.info && { platform: m.info.platform, hostname: m.info.hostname, user: m.info.user, cliVersion: m.info.cliVersion, node: m.info.node, daemon: m.info.daemon } });
function set(m, status, error) { m.status = status; m.error = error || ''; hooks.changed(); }

async function connect(m) {
  clearTimeout(m.timer);
  if (!running || M.get(m.name) !== m || m.proc) return;
  m.stderr = '';
  set(m, 'connecting');
  try {
    const [node, stamp] = (await sshRun(m, PROBE)).split('\n').map((s) => s.trim());
    if (!/^\/[A-Za-z0-9._/@+-]+$/.test(node)) throw Object.assign(new Error('그 PC 에 Node 가 없습니다 (node 를 설치하세요)'), { kind: 'node' });
    if (stamp !== STAMP) for (const [i, [f, b]] of BUNDLE.entries()) await sshRun(m, put(f, i === BUNDLE.length - 1), b);
    if (!running || M.get(m.name) !== m) return;
    const p = spawn(SSH, [...sshBase(), m.target, `sh -c ${q(`exec "${node}" "$HOME/.ccm-host/host.js"`)}`], { env: data.env(), windowsHide: true });
    Object.assign(m, { proc: p, pending: new Map(), seq: 0, stderr: '' });
    p.stderr.on('data', (d) => { m.stderr = (m.stderr + d).slice(-2000); });
    p.stdin.on('error', () => {}); // written after the other side closed: the exit handler reports it
    readline.createInterface({ input: p.stdout }).on('line', (line) => {
      let msg; try { msg = JSON.parse(line); } catch { return; }
      if (msg.ev) return hooks.event(m.name, msg);
      const w = m.pending.get(msg.id); if (!w) return;
      m.pending.delete(msg.id);
      if (msg.ok) w.resolve(msg.result); else w.reject(new Error(msg.error));
    });
    p.on('exit', () => {
      if (m.proc !== p) return;
      m.proc = null;
      for (const w of m.pending.values()) w.reject(new Error(`원격 PC ${m.name} 연결이 끊겼습니다`));
      m.pending.clear();
      if (M.get(m.name) !== m || !running) return;
      set(m, 'offline', (m.stderr || '').trim().split('\n').pop());
      retry(m);
    });
    m.info = await call(m, 'info', [], 30000);
    m.tries = 0;
    set(m, 'online');
  } catch (e) {
    const p = m.proc; m.proc = null; p?.kill();
    set(m, e.kind || 'error', (m.stderr || '').trim().split('\n').pop() || e.message); // host.js 가 바로 죽었으면 (오래된 Node …) 그 까닭이 stderr 에
    retry(m);
  }
}
function retry(m) { // 5초 · 10초 · 20초 … 최대 2분
  clearTimeout(m.timer);
  if (!running || M.get(m.name) !== m) return;
  m.timer = setTimeout(() => connect(m), Math.min(120000, 5000 * 2 ** (m.tries = (m.tries || 0) + 1) / 2));
}

function call(m, fn, args = [], timeout = 120000) {
  if (!m?.proc) return Promise.reject(new Error(m ? `원격 PC ${m.name} 에 연결되어 있지 않습니다` : '등록되지 않은 원격 PC 입니다'));
  const id = ++m.seq;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { m.pending.delete(id); reject(new Error(`원격 PC ${m.name} 응답 없음 (${fn})`)); }, timeout);
    m.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
    m.proc.stdin.write(JSON.stringify({ id, fn, args }) + '\n');
  });
}

// data.setRemote 가 쓰는 두 갈래 :: '@이름[/프로필]' 프로필 · 그 PC 에서 온 세션 id → { call, profile: 그 PC 안의 프로필 }
const handle = (name, profile) => ({ name, profile, call: (fn, args) => call(M.get(name), fn, args) });
function byProfile(p) {
  const r = running && typeof p === 'string' && PROF.exec(p);
  return r ? handle(r[1], r[2] || 'default') : null; // 지운 PC 의 '@이름' 도 여기서 잡아 이 PC 의 기본 프로필로 새지 않게
}
function bySession(id) { const n = running && bySid.get(id); return n && M.has(n) ? handle(n, null) : null; }

async function listSessions() {
  const lists = await Promise.all([...M.values()].filter((m) => m.status === 'online').map(async (m) => {
    try {
      const list = await call(m, 'listSessions', [], 20000);
      for (const s of list) { s.profile = s.profile === 'default' ? `@${m.name}` : `@${m.name}/${s.profile}`; s.machine = m.name; bySid.set(s.sessionId, m.name); }
      return list;
    } catch { return []; }
  }));
  return lists.flat();
}
const profiles = () => [...M.values()].filter((m) => m.status === 'online' && m.info).flatMap((m) => m.info.profiles.map((p) => ({
  id: p.id === 'default' ? `@${m.name}` : `@${m.name}/${p.id}`, name: p.id === 'default' ? m.name : `${m.name}/${p.name}`, dir: `${m.target}:${p.dir}`, model: p.model, remote: true,
})));
// 터미널 · 셸 패널 :: 그 PC 에서 ssh -tt 로. 원격 프로필이 아니면 null
function ptySpec(profile, args, cwd, shell) {
  const h = byProfile(profile), m = h && M.get(h.name);
  if (!h) return null;
  if (!m?.info) throw new Error(`원격 PC ${h.name} 에 연결되어 있지 않습니다`);
  const p = m.info.profiles.find((x) => x.id === h.profile);
  const env = [`PATH=${q(m.info.path)}`, ...(p && p.id !== 'default' ? [`CLAUDE_CONFIG_DIR=${q(p.dir)}`] : [])].join(' ');
  const cmd = `${cwd ? `cd ${q(cwd)} 2>/dev/null; ` : ''}exec env ${env} ${shell ? '"$SHELL" -l' : [m.info.claude, ...args].map(q).join(' ')}`;
  return { bin: SSH, args: [...sshBase(), '-tt', m.target, cmd] };
}

function save() { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify([...M.values()].map(({ name, target }) => ({ name, target })), null, 2)); }
function init(dir, h) {
  file = path.join(dir, 'machines.json'); hooks = { ...hooks, ...h };
  let saved = []; try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  for (const x of Array.isArray(saved) ? saved : []) if (NAME.test(x?.name) && TARGET.test(x?.target)) M.set(x.name, { name: x.name, target: x.target, status: 'off' });
}
function start() { if (running) return; running = true; for (const m of M.values()) connect(m); }
function drop(m) { clearTimeout(m.timer); const p = m.proc; m.proc = null; p?.kill(); for (const w of (m.pending || new Map()).values()) w.reject(new Error('연결을 닫았습니다')); m.pending?.clear(); }
function stop() { running = false; for (const m of M.values()) { drop(m); m.status = 'off'; m.error = ''; } bySid.clear(); hooks.changed(); }
const BAD_TARGET = '주소는 사용자@호스트 (예: me@mac-mini.local · me@100.64.1.2)';
function add({ name, target }) {
  name = String(name || '').trim(); target = String(target || '').trim();
  if (!NAME.test(name)) throw new Error('이름은 영문 · 숫자 · - · _ 로 24자까지');
  if (!TARGET.test(target)) throw new Error(BAD_TARGET);
  if (M.has(name)) throw new Error('같은 이름의 PC 가 있습니다');
  const m = { name, target, status: 'off' };
  M.set(name, m); save(); connect(m); hooks.changed();
  return list();
}
function remove(name) {
  const m = M.get(name); if (!m) return list();
  M.delete(name); drop(m); save();
  for (const [id, n] of bySid) if (n === name) bySid.delete(id);
  hooks.changed();
  return list();
}
function reconnect(name) { const m = M.get(name); if (m) { drop(m); m.tries = 0; connect(m); } return list(); }
// 같은 PC 의 주소만 바꾼다 (집 Wi-Fi 의 .local ↔ Tailscale): 이름이 그대로라 그 PC 의 세션 (@이름) 과 탭도 그대로, 연결만 새 주소로
function retarget(name, target) {
  const m = M.get(name), t = String(target || '').trim();
  if (!m) throw new Error('등록되지 않은 PC 입니다');
  if (!TARGET.test(t)) throw new Error(BAD_TARGET);
  if (t !== m.target) { m.target = t; save(); reconnect(name); hooks.changed(); }
  return list();
}
const list = () => [...M.values()].map(view);

module.exports = { init, start, stop, add, remove, reconnect, retarget, list, listSessions, profiles, byProfile, bySession, ptySpec, call: (name, fn, args) => call(M.get(name), fn, args) };
