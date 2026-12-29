'use strict';
// 원격 PC (12/4, 실험 기능 'remote') :: 등록한 PC 마다 ssh 로 host.js 를 띄워 두고 (src/host.js) 그 PC 의 세션을 이 앱의 세션처럼 다룬다.
// 세션 · 프로필은 '@이름' (그 PC 의 기본 프로필) · '@이름/프로필' 로 구분하고, data.js 가 그 호출을 여기로 넘긴다 (data.setRemote).
// 터미널은 ssh -tt 로 그 PC 의 `claude attach`. 파일은 옮기지 않고, 작업은 언제나 그 PC 에서 돈다
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const readline = require('readline');
const { spawn, execFile } = require('child_process');
const data = require('./data');

const NAME = /^[A-Za-z0-9_-]{1,24}$/;
const TARGET = /^(?!-)([A-Za-z0-9._-]+@)?[A-Za-z0-9._-]+$/; // user@host 또는 ~/.ssh/config 의 Host 별칭 (포트 등은 거기서)
const TS_IP = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/, isTail = (h) => TS_IP.test(h) || h.endsWith('.ts.net'); // Tailscale: 100.64.0.0/10 · MagicDNS
const PROF = /^@([A-Za-z0-9_-]{1,24})(?:\/([A-Za-z0-9_.-]+))?$/;
let SSH = fs.existsSync('/usr/bin/ssh') ? '/usr/bin/ssh' : 'ssh';
const BUNDLE = ['winproc.js', 'codex.js', 'agy.js', 'ccmsession.js', 'data.js', 'ccmshow.js', 'ccmsend.js', 'skills.js', 'host.js'].map((f) => [f, fs.readFileSync(path.join(__dirname, f))]);
const STAMP = crypto.createHash('sha256').update(Buffer.concat(BUNDLE.map(([, b]) => b))).digest('hex').slice(0, 16); // 올린 판이 다르면 다시 올린다

let file = null, hooks = { changed() {}, event() {} }, running = false;
const M = new Map(); // name → { name, target, alts (its other addresses), at (the one that answered last), hostKey, gen, status, error, info, proc, pending, seq, timer, tries }
const bySid = new Map(); // sessionId → machine name (listSessions 가 채움)

const sshBase = () => ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=8', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3',
  ...(process.platform === 'win32' ? [] : ['-o', 'ControlMaster=auto', '-o', `ControlPath=${path.join(os.homedir(), '.ssh', 'ccm-%C')}`, '-o', 'ControlPersist=60'])]; // 연결 하나를 터미널들과 나눠 쓴다
// shortcut: 그 PC 의 로그인 셸이 sh 계열(bash · zsh)이라고 본다 :: '\'' 인용. fish · Windows 원격은 sh -c 로 감싸야 함
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const PROBE = `sh -c ${q('PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$PATH"; echo "$(command -v node || ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -n 1)"; cat "$HOME/.ccm-host/stamp" 2>/dev/null; echo')}`;
const put = (name, last) => `sh -c ${q(`mkdir -p "$HOME/.ccm-host" && chmod 700 "$HOME/.ccm-host" && cat > "$HOME/.ccm-host/${name}"${last ? ` && echo ${STAMP} > "$HOME/.ccm-host/stamp"` : ''}`)}`;

// one PC, several addresses (집 .local · 밖 Tailscale). Another address must show the host key known for the first one (HostKeyAlias):
// a different PC that answers there is refused, not learned as new
const addrs = (m) => [m.target, ...(m.alts || [])];
const hostOf = (t) => t.split('@').pop().toLowerCase();
const dest = (m, at = m.at || m.target) => [...sshBase(), ...(at === m.target ? [] : ['-o', `HostKeyAlias=${m.hostKey || hostOf(m.target)}`]), at];
const run = (cmd, args, env) => new Promise((r) => execFile(cmd, args, { env: { ...data.env(), ...env }, timeout: 5000, windowsHide: true, maxBuffer: 8e6 }, (err, out) => r(err ? null : String(out))));
async function hostKeyName(target) { // the name ssh keeps that key under in known_hosts (an alias of ~/.ssh/config resolved)
  const g = Object.fromEntries((await run(SSH, ['-G', target]) || '').split('\n').map((l) => l.trim().split(' ')));
  return g.hostkeyalias || (g.hostname ? (g.port && g.port !== '22' ? `[${g.hostname}]:${g.port}` : g.hostname) : hostOf(target));
}

// Tailscale: the installed app's own CLI, read only
const TS_BIN = process.platform === 'win32' ? ['tailscale.exe', 'C:\\Program Files\\Tailscale\\tailscale.exe'] : ['tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'];
function tailPeers(text) {
  let d; try { d = JSON.parse(text); } catch { return { state: 'missing', peers: [] }; }
  if (d?.BackendState !== 'Running') return { state: 'off', peers: [] };
  const peers = Object.values(d.Peer || {}).filter((p) => /^(macOS|linux)$/i.test(p.OS)) // a phone cannot be one; Windows: see the shortcut at q()
    .map((p) => ({ name: String(p.HostName || ''), dns: String(p.DNSName || '').replace(/\.$/, '').toLowerCase(), ip: (p.TailscaleIPs || []).find((a) => TS_IP.test(a)) || '', os: p.OS, online: !!p.Online }));
  return { state: 'on', peers: peers.filter((p) => p.ip).sort((a, b) => b.online - a.online || a.name.localeCompare(b.name)) };
}
async function tailnet() {
  for (const b of TS_BIN) { const out = await run(b, ['status', '--json'], { TAILSCALE_BE_CLI: '1' }); if (out) return tailPeers(out); }
  return { state: 'missing', peers: [] };
}
// no address answered: what can be told about why
async function why(m, err) {
  if (!Object.values(os.networkInterfaces()).flat().some((a) => a && !a.internal && a.family === 'IPv4' && !TS_IP.test(a.address))) return '이 PC 가 네트워크에 연결되어 있지 않습니다';
  const t = await tailnet(), hosts = addrs(m).map(hostOf), p = t.peers.find((x) => hosts.includes(x.ip) || hosts.includes(x.dns));
  if (p) return p.online ? `그 PC 는 켜져 있는데 ssh 가 답하지 않습니다 (원격 로그인 확인) :: ${err}` : '그 PC 가 꺼져 있거나 자는 중입니다 (Tailscale 에 오프라인)';
  return t.state === 'off' && hosts.some(isTail) ? '이 PC 의 Tailscale 이 꺼져 있습니다' : err;
}

function sshRun(m, cmd, input, at) {
  return new Promise((resolve, reject) => {
    const p = spawn(SSH, [...dest(m, at), cmd], { env: data.env(), windowsHide: true });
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
  const e = new Error(/Host key verification failed|HOST IDENTIFICATION HAS CHANGED/i.test(err) ? '등록한 PC 와 다른 PC 가 답했습니다 (ssh 호스트 키가 다름)' : String(err).trim().split('\n').pop() || `ssh 종료 코드 ${code}`);
  e.kind = /Permission denied|Too many authentication/i.test(err) ? 'auth' : /Could not resolve|Connection refused|timed out|No route|Network is unreachable|Host is down/i.test(err) ? 'offline' : 'error';
  return e;
}

// AI 연결 꾸러미 :: 붙을 때와 바뀔 때 그 PC 의 host.js 에 넘긴다 (파일로 두지 않음: 꾸러미가 다른 CCM 둘이 같은 PC 에 붙어도 서로 안 건드림)
let conns = [];
async function sendConns(m) { m.bins = conns.length || m.bins ? await call(m, 'setConnections', [conns], 30000).catch(() => ({})) : null; }
function setConnections(list) { conns = list; return Promise.all([...M.values()].filter((m) => m.status === 'online').map(sendConns)); }
const view = (m) => ({ name: m.name, target: m.target, alts: m.alts || [], at: m.status === 'online' ? m.at : '', tail: m.status === 'online' && isTail(hostOf(m.at)), status: m.status, error: m.error || '', info: m.info && { platform: m.info.platform, hostname: m.info.hostname, user: m.info.user, cliVersion: m.info.cliVersion, node: m.info.node, daemon: m.info.daemon } });
function set(m, status, error) { m.status = status; m.error = error || ''; hooks.changed(); }

async function connect(m) {
  clearTimeout(m.timer);
  if (!running || M.get(m.name) !== m || m.proc) return;
  const gen = m.gen = (m.gen || 0) + 1, stale = () => !running || M.get(m.name) !== m || m.gen !== gen; // 다시 연결 · 주소 바꾸기 while this one is still trying
  m.stderr = '';
  set(m, 'connecting');
  try {
    m.hostKey = await hostKeyName(m.target);
    let at, probe, fail;
    for (at of new Set([m.at || m.target, ...addrs(m)])) { // the one that worked last, then in order
      if (stale()) return;
      try { probe = await sshRun(m, PROBE, '', at); break; } catch (e) { if (!fail || fail.kind === 'offline') fail = e; } // an address that answered and refused says more than one that did not
    }
    if (stale()) return;
    if (probe === undefined) throw fail.kind === 'offline' ? Object.assign(new Error(await why(m, fail.message)), { kind: 'offline' }) : fail;
    const [node, stamp] = probe.split('\n').map((s) => s.trim());
    if (!/^\/[A-Za-z0-9._/@+-]+$/.test(node)) throw Object.assign(new Error('그 PC 에 Node 가 없습니다 (node 를 설치하세요)'), { kind: 'node' });
    if (stamp !== STAMP) for (const [i, [f, b]] of BUNDLE.entries()) await sshRun(m, put(f, i === BUNDLE.length - 1), b, at);
    if (stale()) return;
    m.at = at;
    const p = spawn(SSH, [...dest(m, at), `sh -c ${q(`exec "${node}" "$HOME/.ccm-host/host.js"`)}`], { env: data.env(), windowsHide: true });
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
    m.info = await call(m, 'info', [], 30000); await sendConns(m);
    m.tries = 0;
    const ip = m.info.tailscale; // its Tailscale address is kept as another way in (its last one replaced), so leaving this network just works
    if (TS_IP.test(ip) && !addrs(m).some((a) => hostOf(a) === ip || a.endsWith('.ts.net'))) { m.alts = [...(m.alts || []).filter((a) => !TS_IP.test(hostOf(a))), `${m.target.includes('@') ? m.target.split('@')[0] + '@' : m.info.user + '@'}${ip}`].filter((a) => TARGET.test(a)); save(); }
    set(m, 'online');
  } catch (e) {
    if (stale()) return;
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
function ptySpec(profile, args, cwd, shell, run) {
  const h = byProfile(profile), m = h && M.get(h.name);
  if (!h) return null;
  if (!m?.info) throw new Error(`원격 PC ${h.name} 에 연결되어 있지 않습니다`);
  const p = m.info.profiles.find((x) => x.id === h.profile), bins = { ...m.info.clis, ...m.bins }, cli = !shell && (['codex', 'agy'].includes(h.profile) || conns.some((c) => c.kind === 'cli' && c.id === h.profile)); // '@이름/codex' :: 그 PC 의 Codex 대화
  const exe = cli ? bins[h.profile] : m.info.claude;
  if (!shell && !exe) throw new Error(`원격 PC ${h.name} 에서 ${h.profile} 실행 파일을 찾지 못했습니다`);
  const env = [`PATH=${q(m.info.path)}`, ...(p && p.id !== 'default' ? [`CLAUDE_CONFIG_DIR=${q(p.dir)}`] : [])].join(' ');
  const cmd = `${cwd ? `cd ${q(cwd)} ${run ? '|| exit 1' : '2>/dev/null'}; ` : ''}exec env ${env} ${shell ? `"$SHELL" ${run ? `-lic ${q(run)}` : '-l'}` : [exe, ...args].map(q).join(' ')}`;
  return { bin: SSH, args: ['-tt', ...dest(m), cmd] };
}

function save() { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify([...M.values()].map(({ name, target, alts }) => ({ name, target, ...(alts?.length && { alts }) })), null, 2)); }
function init(dir, h) {
  if (h.ssh) SSH = h.ssh; // tests
  file = path.join(dir, 'machines.json'); hooks = { ...hooks, ...h };
  let saved = []; try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  for (const x of Array.isArray(saved) ? saved : []) if (NAME.test(x?.name) && TARGET.test(x?.target)) M.set(x.name, { name: x.name, target: x.target, alts: (Array.isArray(x.alts) ? x.alts : []).filter((a) => TARGET.test(a)), status: 'off' });
}
function start() { if (running) return; running = true; for (const m of M.values()) connect(m); }
function drop(m) { clearTimeout(m.timer); m.gen = (m.gen || 0) + 1; const p = m.proc; m.proc = null; p?.kill(); for (const w of (m.pending || new Map()).values()) w.reject(new Error('연결을 닫았습니다')); m.pending?.clear(); }
function stop() { running = false; for (const m of M.values()) { drop(m); m.status = 'off'; m.error = ''; } bySid.clear(); hooks.changed(); }
const BAD_TARGET = '주소는 사용자@호스트 (예: me@mac-mini.local · me@100.64.1.2), 여러 개는 쉼표로 5개까지';
function parse(s) { // 'a, b' → [a, b]
  const t = [...new Set(String(s || '').split(',').map((x) => x.trim()).filter(Boolean))];
  if (!t.length || t.length > 5 || !t.every((x) => TARGET.test(x))) throw new Error(BAD_TARGET);
  return t;
}
function add({ name, target }) {
  name = String(name || '').trim();
  if (!NAME.test(name)) throw new Error('이름은 영문 · 숫자 · - · _ 로 24자까지');
  const [first, ...alts] = parse(target);
  if (M.has(name)) throw new Error('같은 이름의 PC 가 있습니다');
  const m = { name, target: first, alts, status: 'off' };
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
  const m = M.get(name);
  if (!m) throw new Error('등록되지 않은 PC 입니다');
  const t = parse(target);
  if (t.join() !== addrs(m).join()) { [m.target, ...m.alts] = t; m.at = ''; save(); reconnect(name); hooks.changed(); }
  return list();
}
const list = () => [...M.values()].map(view);

module.exports = { setConnections, tailnet, tailPeers, init, start, stop, add, remove, reconnect, retarget, list, listSessions, profiles, byProfile, bySession, ptySpec, call: (name, fn, args) => call(M.get(name), fn, args) };
