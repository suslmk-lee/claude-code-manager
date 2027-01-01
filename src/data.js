'use strict';
// Read-only access to ~/.claude (sessions, transcripts, jobs, memory) plus the few
// writes we need (memory copy). No Electron dependency so it is testable with plain node.
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const readline = require('readline');
const os = require('os');
const { execFile, spawn } = require('child_process');
const codex = require('./codex');
const agy = require('./agy'); // Antigravity CLI 대화 (보기만)
const ccmsession = require('./ccmsession'); // 연결한 AI 의 대화

const HOME = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'); // the default profile's config dir
const PROJECTS = path.join(HOME, 'projects');
const JOBS = path.join(HOME, 'jobs');
let CACHE = path.join(os.tmpdir(), 'claude-code-manager-cache');
// 원격 PC (src/machines.js, 12/4) :: 프로필이 '@이름[/프로필]' 이거나 그 PC 에서 온 세션이면 그 PC 의 host.js 로 넘긴다.
// 원격 쪽에서 도는 data.js (host.js) 에서는 비어 있어 언제나 그 PC 안에서 처리한다
let away = null; // { byProfile(p), bySession(id) } → { call(fn, args), profile: 그 PC 안의 프로필 } | null
const awayP = (p) => away && away.byProfile(p), awayS = (id) => away && away.bySession(id);

const IS_WIN = process.platform === 'win32';
const EXTRA_PATH = IS_WIN
  ? [path.join(process.env.USERPROFILE || os.homedir(), '.local', 'bin'), process.env.APPDATA && path.join(process.env.APPDATA, 'npm'), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'claude')].filter(Boolean)
  : [path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin'];
// Markers a parent Claude Code session puts into its children's environment. If this app was launched from
// inside a Claude Code session (e.g. `npm start` in its terminal), the sessions we spawn would inherit them and
// run as "child sessions" with transcript saving off. They are never meant for the sessions we start.
const SESSION_MARKERS = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_JOB_DIR|CLAUDE_EFFORT|CLAUDE_CODE_(CHILD_SESSION|ENTRYPOINT|EXECPATH|MESSAGING_SOCKET|MESSAGING_TOKEN|SESSION_ATTENDED|SESSION_ID|SSE_PORT))$/;
function env() {
  const e = {};
  let pk = 'PATH', pv = ''; // Windows env keys are case-insensitive (`Path`): a plain-object copy must hold exactly one PATH-like key
  for (const [k, v] of Object.entries(process.env)) {
    if (SESSION_MARKERS.test(k)) continue;
    if (k === 'PATH' || (IS_WIN && k.toUpperCase() === 'PATH')) { if (!pv) { pk = k; pv = v || ''; } } else e[k] = v;
  }
  e[pk] = [...EXTRA_PATH, pv].join(path.delimiter);
  return e;
}
// An app opened from the Dock gets a bare PATH, not the one the user's shell sets up (nvm, volta, fnm, a custom npm prefix…): ask the
// login shell once at start and add what is missing, so a claude · codex · agy installed there is found, and the node it needs too.
// detached: an interactive shell would otherwise take the terminal `npm start` runs in. No answer in 8 s → as before
function loginPath({ shell = process.env.SHELL || '/bin/zsh', wait = 8000 } = {}) {
  if (IS_WIN) return Promise.resolve(false);
  return new Promise((resolve) => {
    let out = '', p;
    const end = () => { clearTimeout(t); const got = /__CCM__[^]*?^PATH=(.*)$/m.exec(out)?.[1]; if (!got) return resolve(false);
      const have = (process.env.PATH || '').split(':').filter(Boolean);
      process.env.PATH = [...new Set([...have, ...got.split(':').filter((d) => path.isAbsolute(d))])].join(':'); resolve(true); };
    const t = setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ } end(); }, wait);
    try { p = require('child_process').spawn(shell, ['-ilc', 'echo __CCM__; /usr/bin/env'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...env(), TERM: 'dumb', DISABLE_AUTO_UPDATE: 'true' } }); } catch { return end(); }
    p.stdout.on('data', (d) => { out += d; }); p.on('error', end); p.on('close', end);
  });
}
const isCmd = (bin) => IS_WIN && /\.(cmd|bat)$/i.test(bin);
function findClaude() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const dirs = [...EXTRA_PATH, ...(process.env.PATH || '').split(path.delimiter).filter(Boolean)];
  for (const name of IS_WIN ? ['claude.exe', 'claude.cmd'] : ['claude']) { // prefer .exe: .cmd needs a shell
    for (const d of dirs) {
      const p = path.join(d, name);
      if (fs.existsSync(p)) return p;
    }
  }
  return 'claude';
}
const hasClaude = (profileId) => launcher(profileId, { launch: true }).bin !== 'claude'; // the bare name: found nowhere
const NO_CLAUDE = '이 PC 에 Claude Code 가 설치되어 있지 않습니다.';

// ---------- profiles: one Claude Code config dir each ----------
// The default profile is ~/.claude (or $CLAUDE_CONFIG_DIR). Sibling dirs named like it plus "-<id>" that hold a
// settings.json or projects/ are further profiles (e.g. ~/.claude-work: the same Claude Code pointed at another
// model/gateway, with its own sessions, transcripts, jobs and memory). A session belongs to exactly one profile and
// every CLI call for it runs with that profile's CLAUDE_CONFIG_DIR — through a `claude-<id>` launcher on PATH when
// one exists, since such a launcher may do its own setup (start a local proxy…) before exec'ing claude.
let profileCache = { at: 0, v: null };
function profiles() {
  if (profileCache.v && Date.now() - profileCache.at < 10000) return profileCache.v;
  const base = path.basename(HOME), parent = path.dirname(HOME);
  const out = [{ id: 'default', name: 'Claude', dir: HOME, model: null }];
  let entries = []; try { entries = fs.readdirSync(parent, { withFileTypes: true }); } catch { /* no parent */ }
  for (const e of entries) {
    if (!e.isDirectory() || !e.name.startsWith(base + '-')) continue;
    const dir = path.join(parent, e.name), id = e.name.slice(base.length + 1);
    if (!/^[A-Za-z0-9_.-]+$/.test(id) || !(fs.existsSync(path.join(dir, 'settings.json')) || fs.existsSync(path.join(dir, 'projects')))) continue;
    let model = null; try { model = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).model || null; } catch { /* no settings */ }
    out.push({ id, name: id, dir, model });
  }
  profileCache = { at: Date.now(), v: out };
  return out;
}
const profile = (id) => profiles().find((p) => p.id === id) || profiles()[0];
const pdir = (p, ...parts) => path.join(p.dir, ...parts);
const findBin = (name) => { for (const d of EXTRA_PATH) { const f = path.join(d, name); if (fs.existsSync(f)) return f; } return null; };
// Binary + env that run Claude Code for a profile. launch=true prefers the profile's own `claude-<id>` launcher
// (it may prepare things before exec'ing claude); plain queries (agents, --version) skip it for speed.
function launcher(profileId, { launch = false } = {}) {
  const p = profile(profileId), e = env();
  if (p.id === 'default') return { bin: findClaude(), env: e, profile: p };
  e.CLAUDE_CONFIG_DIR = p.dir;
  const wrapper = launch && !IS_WIN ? findBin(`claude-${p.id}`) : null;
  return { bin: wrapper || findClaude(), env: e, profile: p };
}
function listProfiles() { profileCache.at = 0; return profiles().map((p) => ({ ...p })); }

function claude(args, opts = {}) {
  return new Promise((resolve) => {
    const L = launcher(opts.profile, { launch: !!opts.launch });
    let bin = L.bin, a = args;
    // stdin must be closed: given an open (empty) pipe, Claude Code waits ~3 s for piped prompt input before every
    // command — that was the pause behind 시작 and behind each session-list refresh. execFile cannot close it; spawn can.
    const o = { env: { ...L.env, ...opts.env }, cwd: opts.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] };
    if (isCmd(bin)) { o.shell = true; bin = `"${bin}"`; a = args.map((x) => `"${String(x).replace(/"/g, '""')}"`); } // Node refuses .cmd/.bat without a shell; quote for cmd.exe
    let stdout = '', stderr = '', p;
    try { p = spawn(bin, a, o); } catch (e) { return resolve({ code: 1, stdout: '', stderr: String(e.message) }); }
    p.stdout.on('data', (c) => { if (stdout.length < (64 << 20)) stdout += c; });
    p.stderr.on('data', (c) => { if (stderr.length < (8 << 20)) stderr += c; });
    const t = opts.timeout && setTimeout(() => { stderr += `\n${Math.round(opts.timeout / 1000)}초 안에 끝나지 않아 멈췄습니다`; p.kill(); }, opts.timeout); // opts.timeout: ms (plugins: a git fetch that hangs)
    p.on('error', (e) => { clearTimeout(t); resolve({ code: 1, stdout, stderr: L.bin === 'claude' ? NO_CLAUDE : stderr + e.message }); });
    p.on('close', (code) => { clearTimeout(t); resolve({ code: code ?? 1, stdout, stderr }); });
  });
}

const encodeProject = (p) => p.replace(/[^A-Za-z0-9]/g, '-');
const shortId = (id) => id.slice(0, 8);
const UUID = /^[0-9a-f-]{36}$/, DIR = /^[A-Za-z0-9-]+$/;

async function readJson(file, fallback) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return fallback; }
}
async function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, text);
  for (let n = 0; ; n++) {
    try { return await fsp.rename(tmp, file); } catch (e) {
      // Windows: the target may be briefly open elsewhere (antivirus, readers) → EPERM/EBUSY/EACCES; retry
      if (!IS_WIN || n >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { await fsp.rm(tmp, { force: true }); throw e; }
      await new Promise((r) => setTimeout(r, 40 * (n + 1)));
    }
  }
}

// ---------- sessions ----------

async function listAgents(p = profile()) {
  const { code, stdout } = await claude(['agents', '--json', '--all'], { profile: p.id });
  if (code !== 0) return [];
  try { return JSON.parse(stdout); } catch { return []; }
}
// `claude agents` starts Claude Code (~0.4 s of CPU) and the list refreshed on every change — every 0.5 s while a session worked, about
// half a core on each PC. What it reports comes from the registry (sessions/<pid>.json: which run, status busy · idle · waiting · shell)
// and the jobs' state.json (working · blocked · done): its last answer stands while those still say the same, 30 s at most
const agentsSeen = new Map(); // profile id → { key, at, list }
async function agentsCached(p = profile()) {
  const reg = [], jobs = [];
  for (const f of (await fsp.readdir(pdir(p, 'sessions')).catch(() => [])).filter((f) => f.endsWith('.json')).sort()) {
    const d = await readJson(pdir(p, 'sessions', f), null);
    if (d) reg.push([d.pid, d.sessionId, d.status, d.name, d.cwd, d.kind]);
  }
  for (const j of (await fsp.readdir(pdir(p, 'jobs')).catch(() => [])).sort()) jobs.push([j, (await readJson(pdir(p, 'jobs', j, 'state.json'), null))?.state]);
  const key = JSON.stringify([reg, jobs]), seen = agentsSeen.get(p.id);
  if (seen && seen.key === key && Date.now() - seen.at < 30000) return seen.list;
  const list = await listAgents(p);
  agentsSeen.set(p.id, { key, at: Date.now(), list });
  return list;
}

// history.jsonl: one line per prompt → cheap index of every session with its real cwd.
async function readHistory(p = profile()) {
  const bySession = new Map();
  let text = '';
  try { text = await fsp.readFile(pdir(p, 'history.jsonl'), 'utf8'); } catch { return bySession; }
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    let d; try { d = JSON.parse(line); } catch { continue; }
    if (!d.sessionId) continue;
    let h = bySession.get(d.sessionId);
    if (!h) { h = { project: d.project, launch: d.project, firstPrompt: d.display, firstTs: d.timestamp, prompts: 0 }; bySession.set(d.sessionId, h); } // launch: where the session started (project follows later cd's)
    h.prompts++; h.lastPrompt = d.display; h.lastTs = d.timestamp; if (d.project) h.project = d.project;
  }
  return bySession;
}

// The transcript tail carries the latest title, permission mode, PR link and (from the last assistant
// record) the model and the current context size — everything the TUI status line shows per session.
const unchanged = new Map(); // file → { key, value }: what was read from it, until its size or time changes (the list is read on every change of any session)
async function whileSame(file, st, read) {
  const key = `${st.size} ${st.mtimeMs}`, c = unchanged.get(file);
  if (c?.key === key) return c.value;
  const value = await read();
  unchanged.set(file, { key, value });
  return value;
}
async function readTailTitle(file, bytes = 65536) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const { size } = await fh.stat();
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    await fh.read(buf, 0, buf.length, start);
    const out = {}; let spoke = false;
    for (const line of buf.toString('utf8').split(/\r?\n/)) {
      if (!/"type":"(custom-title|ai-title|permission-mode|pr-link|assistant|user|continued-in|relocated)"/.test(line)) continue;
      try {
        const d = JSON.parse(line);
        if (d.type === 'relocated' && d.relocatedCwd) out.relocated = d.relocatedCwd; // /cd: the folder it works in from then on
        if (d.entrypoint === 'sdk-cli') out.sdkCli = true; // a `claude -p` run wrote here (Mate 팀앱 runs its sessions this way)
        if ((d.type === 'assistant' || d.type === 'user') && d.timestamp && !d.isSidechain && !(d.isCompactSummary && out.lastTs)) { spoke ||= !d.isCompactSummary; out.lastTs = Date.parse(d.timestamp); delete out.continuedIn; } // last conversation record (not file mtime, which attach/detach bumps); talking here again voids a hand-off. Nor its own compaction, which an idle session runs about 55 minutes after its last answer
        // Claude 의 마지막 답 첫 줄 (알림 본문, 12/5) :: 새 질문이 오면 그 앞의 답은 지난 일이라 지움 (도구 결과로 오는 user 기록은 질문이 아님)
        if (d.type === 'user' && !d.isSidechain && !d.isMeta && !d.isCompactSummary && !(Array.isArray(d.message?.content) && d.message.content.some((c) => c.type === 'tool_result'))) delete out.lastReply;
        if (d.type === 'assistant' && !d.isSidechain && Array.isArray(d.message?.content)) {
          const line = d.message.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').split('\n').map((l) => l.replace(/^#+\s*|\*\*/g, '').trim()).find(Boolean);
          if (line) out.lastReply = line.slice(0, 200);
        }
        if (d.type === 'continued-in') out.continuedIn = d.continuedInSessionId; // `/background` (or ←) went on under a new daemon session id
        else if (d.type === 'custom-title') out.customTitle = d.customTitle;
        else if (d.type === 'ai-title') out.aiTitle = d.aiTitle;
        else if (d.type === 'permission-mode') out.permissionMode = d.permissionMode;
        else if (d.type === 'pr-link') {
          out.pr = { number: d.prNumber, url: d.prUrl, repo: d.prRepository };
          // 최근 PR (폰 세션 상세, 12/3) :: 대화 끝부분에서 서로 다른 PR 을 나온 순서대로 (같은 PR 이 다시 나오면 맨 뒤로). job 기록은 백그라운드일 때만 갱신돼 멈춘다
          out.prs = (out.prs || []).filter((p) => p.href !== d.prUrl).concat({ id: String(d.prNumber), href: d.prUrl, repo: d.prRepository || '' });
        }
        else if (d.type === 'assistant' && d.message?.model && d.message.model !== '<synthetic>' && !d.isSidechain) { // synthetic :: Claude Code 가 적은 오류 안내, 모델의 답이 아님
          const u = d.message.usage || {};
          out.lastModel = d.message.model;
          out.lastContext = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
          if (d.gitBranch) out.gitBranch = d.gitBranch;
          if (d.cwd) out.cwd = d.cwd; // the session may have cd'ed into a sub-repo
        }
      } catch { /* partial first line */ }
    }
    if (!spoke && start && bytes < 524288) return await readTailTitle(file, 524288); // one turn, or just compacted: 100-300 KB of request records follow the last message
    return out;
  } catch { return {}; } finally { await fh?.close(); }
}
// Account rate-limit usage (5h / 7d). Claude Code only writes its cache when /usage is opened, so when that is
// missing/stale we query the same endpoint ourselves (read-only: never touch Claude Code's files, never refresh tokens).
let CLAUDE_JSON = path.join(os.homedir(), '.claude.json'); // overridable for tests
const USAGE_STALE = 300000, USAGE_TTL = 180000;
const own = { at: 0, body: null, fails: 0, retryAt: 0, inflight: null, why: '' }; // why: the reason the last try gave nothing, for the usage strip
// Node's http2: the endpoint wants HTTP/2 + a user-agent. Resolves the parsed body; rejects on non-200/timeout.
function fetchUsage(token) {
  return new Promise((resolve, reject) => {
    const http2 = require('http2');
    const c = http2.connect('https://api.anthropic.com');
    let done = false;
    const end = (e, v) => { if (done) return; done = true; clearTimeout(t); try { c.destroy(); } catch { /* closed */ } e ? reject(e) : resolve(v); };
    const t = setTimeout(() => end(new Error('timeout')), 15000);
    c.on('error', end);
    const req = c.request({ ':method': 'GET', ':path': '/api/oauth/usage', authorization: 'Bearer ' + token, 'anthropic-beta': 'oauth-2025-04-20', 'anthropic-version': '2023-06-01', 'user-agent': 'claude-code-manager/' + require('../package.json').version, accept: 'application/json' });
    let status = 0, buf = '';
    req.setEncoding('utf8');
    req.on('response', (h) => { status = h[':status']; });
    req.on('data', (d) => { buf += d; });
    req.on('error', end);
    req.on('end', () => { try { status === 200 ? end(null, JSON.parse(buf)) : end(new Error('http ' + status)); } catch (e) { end(e); } });
    req.end();
  });
}
let usageFetcher = fetchUsage;
// The OAuth credential: ~/.claude/.credentials.json where Claude Code writes a file, else (macOS) its Keychain item — read
// once via `security`, memoised 10 min or until the token expires (Claude Code refreshes the item; we never write it).
let keychainCred = { at: 0, v: null };
async function keychainCredential() {
  if (process.platform !== 'darwin') return null;
  if (keychainCred.v && Date.now() - keychainCred.at < 600000 && keychainCred.v.expiresAt > Date.now()) return keychainCred.v;
  const v = await new Promise((res) => execFile('security', ['find-generic-password', '-s', 'Claude Code-credentials', '-w'], { timeout: 5000 }, (e, out) => { if (e) return res(null); try { res(JSON.parse(String(out)).claudeAiOauth || null); } catch { res(null); } }));
  keychainCred = { at: Date.now(), v };
  return v;
}
// a credentials file can outlive its login (Claude Code on macOS keeps the live one in the Keychain): an expired file must not hide it
let credReader = async () => { const f = (await readJson(path.join(HOME, '.credentials.json'), null))?.claudeAiOauth; return f?.expiresAt > Date.now() ? f : (await keychainCredential()) || f; };
async function ownUsage() {
  if (own.body && Date.now() - own.at < USAGE_TTL) return own.body;
  if (Date.now() < own.retryAt) return null;
  const cred = await credReader();
  if (!cred?.accessToken) { own.why = '로그인 정보를 찾지 못했습니다'; return null; }
  if (!(cred.expiresAt > Date.now())) { own.why = '로그인 토큰이 만료되었습니다 (Claude Code가 갱신하면 풀립니다)'; return null; }
  own.inflight ||= (async () => {
    try {
      const b = await usageFetcher(cred.accessToken);
      if (!b || b.error || !b.five_hour) throw new Error('bad body');
      Object.assign(own, { at: Date.now(), body: b, fails: 0, retryAt: 0, why: '' });
    } catch (e) {
      own.why = `사용량 조회가 실패했습니다 (${String(e?.message || e).slice(0, 40)})`;
      own.fails++; own.retryAt = Date.now() + Math.min(60, 5 * 2 ** (own.fails - 1)) * 60000; // 5 → 10 → 20 → … max 60 min
    } finally { own.inflight = null; }
  })();
  await own.inflight;
  return own.body && Date.now() - own.at < USAGE_TTL ? own.body : null;
}
async function usage() {
  // scoped limits (e.g. a per-model weekly cap such as Fable) ride along in `limits`; the status-line cache fallback has none
  const scoped = (u) => (Array.isArray(u?.limits) ? u.limits : []).filter((l) => l.scope?.model?.display_name && typeof l.percent === 'number').map((l) => ({ name: l.scope.model.display_name, group: l.group || l.kind, pct: l.percent, resetsAt: l.resets_at || null, active: !!l.is_active }));
  const pick = (u, at, source) => u?.five_hour ? { fetchedAt: at || null, source: source || null, fiveHour: { pct: u.five_hour.utilization, resetsAt: u.five_hour.resets_at }, sevenDay: { pct: u.seven_day?.utilization, resetsAt: u.seven_day?.resets_at }, scoped: scoped(u) } : null;
  const cfg = await readJson(CLAUDE_JSON, null);
  const cc = pick(cfg?.cachedUsageUtilization?.utilization, cfg?.cachedUsageUtilization?.fetchedAtMs, 'claude-code');
  if (cc && Date.now() - cc.fetchedAt < USAGE_STALE) return cc;
  const mine = await ownUsage();
  if (mine) return pick(mine, own.at, 'app');
  // no fresh figure anywhere: the newer of Claude Code's cache and its status-line cache (which it refreshes more often)
  const sl = await readJson(path.join(HOME, 'statusline_cache.json'), null);
  const slp = pick(sl, sl?.cached_at ? Date.parse(sl.cached_at) || null : null, 'statusline');
  // a fallback figure: 5 h / 7 d may be a little old and per-model limits may be missing (the status-line cache has none) → say why
  const best = [cc, slp].filter(Boolean).sort((a, b) => (b.fetchedAt || 0) - (a.fetchedAt || 0))[0] || null;
  return best && { ...best, fallback: own.why || '새 사용량을 받지 못했습니다' };
}
// Logged-in account: the profile Claude Code stores after login, plus `claude auth status` (cached 5 min).
let authCache = { at: 0, v: null };
async function account() {
  const cfg = await readJson(path.join(os.homedir(), '.claude.json'), null);
  const a = cfg?.oauthAccount || null;
  if (Date.now() - authCache.at > 300000) {
    const r = await claude(['auth', 'status']);
    let st = null; try { st = JSON.parse(r.stdout); } catch { /* not logged in or old CLI */ }
    authCache = { at: Date.now(), v: st };
  }
  const st = authCache.v;
  return {
    loggedIn: !!(st?.loggedIn ?? a), name: a?.displayName || a?.fullName || st?.email || null, email: a?.emailAddress || st?.email || null,
    org: a?.organizationName || st?.orgName || null, role: a?.organizationRole || null, seatTier: a?.seatTier || null,
    plan: st?.subscriptionType || null, authMethod: st?.authMethod || null, billing: a?.billingType || null, expires: st?.loginExpiresAt || null,
  };
}
const gitCache = new Map(); // cwd → { at, info }
async function gitInfo(cwd) {
  if (!cwd || !path.isAbsolute(cwd)) return null;
  const c = gitCache.get(cwd);
  if (c && Date.now() - c.at < 15000) return c.info;
  // --no-optional-locks: status never takes index.lock, so it can't collide with the user's own git in that repo
  const run = (args) => new Promise((res) => execFile('git', ['--no-optional-locks', '-C', cwd, ...args], { env: env(), timeout: 4000, windowsHide: true }, (e, out) => res(e ? null : String(out))));
  const branch = (await run(['rev-parse', '--abbrev-ref', 'HEAD']))?.trim();
  // commits here that the upstream lacks / commits the upstream has that are not here (as of the last fetch: nothing is fetched from here); no upstream → 0 0
  const ab = branch ? ((await run(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'])) || '').trim().split(/\s+/).map(Number) : [];
  const info = branch ? { branch, dirty: !!(await run(['status', '--porcelain', '--untracked-files=no']))?.trim(), ahead: ab[0] || 0, behind: ab[1] || 0 } : null;
  gitCache.set(cwd, { at: Date.now(), info });
  return info;
}

// CCMy 모드 결과 카드 :: since ~ until (마지막으로 시킨 때 ~ 마지막 답) 사이에 이 폴더의 git 저장소에서 바뀐 것: 그 사이의 커밋 + 아직 커밋 안 한 것.
// 도구 기록이 아니라 git 으로 본다 (세션은 명령으로도 파일을 고친다). 그 뒤에 다른 커밋이 있으면 until 까지의 커밋만. 읽기만 하고, 저장소 설정의 외부 diff 는 돌리지 않는다
const DIFF_FILES = 200, DIFF_ONE = 20000, DIFF_ALL = 400000;
function diffFiles(text) {
  return text.split(/^(?=diff --git )/m).filter((x) => x.startsWith('diff --git ')).map((x) => {
    const at = x.search(/^@@ /m), head = at < 0 ? x : x.slice(0, at), body = at < 0 ? '' : x.slice(at).trimEnd(), lines = body.split('\n');
    const p = /^\+\+\+ "?b\/(.*?)"?\t?$/m.exec(head) || /^--- "?a\/(.*?)"?\t?$/m.exec(head) || /^diff --git .* "?b\/(.*?)"?$/m.exec(head);
    return { path: p ? p[1] : '?', add: lines.filter((l) => l[0] === '+').length, del: lines.filter((l) => l[0] === '-').length, text: body, ...(/^deleted file/m.test(head) ? { gone: true } : {}) };
  });
}
async function repoDiff(cwd, since, until, profileId) {
  const h = awayP(profileId); if (h) return h.call('repoDiff', [cwd, since, until]);
  if (!cwd || !path.isAbsolute(cwd) || !(since > 0) || !(until > 0)) return null;
  const run = (dir, args) => new Promise((res) => execFile('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-C', dir, ...args], { env: env(), timeout: 8000, maxBuffer: 32 << 20, windowsHide: true }, (e, out) => res(e ? null : String(out))));
  const top = (await run(cwd, ['rev-parse', '--show-toplevel']))?.trim(); if (!top) return null;
  const before = async (ms) => (await run(top, ['rev-list', '-1', `--before=${new Date(ms).toISOString()}`, 'HEAD']))?.trim();
  const [head, base, tip] = await Promise.all([run(top, ['rev-parse', 'HEAD']).then((x) => x?.trim()), before(since), before(until + 60000)]);
  const now = !head || tip === head, from = base || '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // no commit before it: the empty tree
  if (!now && !tip) return { files: [], count: 0, add: 0, del: 0, open: 0 };
  const [diff, others, dirty] = await Promise.all([run(top, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '-M', from, ...(now ? [] : [tip]), '--']),
    now ? run(top, ['ls-files', '-z', '--others', '--exclude-standard']) : '', now && head ? run(top, ['diff', '--no-ext-diff', '-z', '--name-only', 'HEAD', '--']) : '']);
  if (diff == null) return null;
  const list = (x) => (x || '').split('\0').filter((f) => f && !f.endsWith('/')), fresh = async (f) => { const st = await fsp.lstat(path.join(top, f)).catch(() => null); return !st || st.mtimeMs >= since ? st || true : null; };
  let files = diffFiles(diff);
  if (now) files = (await Promise.all(files.map(async (f) => (await fresh(f.path)) && f))).filter(Boolean); // changed before that and only lying uncommitted: not from this
  const add = list(others), news = [];
  for (const f of add.slice(0, 1000)) {
    const st = await fresh(f); if (!st?.isFile?.() || news.length >= DIFF_FILES) continue;
    const buf = st.size < 200000 ? await fsp.readFile(path.join(top, f)).catch(() => null) : null, lines = buf && !buf.includes(0) && buf.length ? buf.toString('utf8').replace(/\n$/, '').split('\n') : [];
    news.push({ path: f, add: lines.length, del: 0, text: lines.map((l) => '+' + l).join('\n'), fresh: true });
  }
  files.push(...news);
  const loose = new Set([...list(dirty), ...add]), all = files.length, plus = files.reduce((n, f) => n + f.add, 0), minus = files.reduce((n, f) => n + f.del, 0);
  let room = DIFF_ALL;
  const out = files.slice(0, DIFF_FILES).map((f) => { const text = f.text.slice(0, Math.min(DIFF_ONE, room)); room -= text.length; return { ...f, text, ...(text.length < f.text.length ? { cut: true } : {}) }; });
  return { top, files: out, count: all, add: plus, del: minus, open: files.filter((f) => loose.has(f.path)).length };
}

const pinsFile = (p) => pdir(p, 'jobs', 'pins.json'); // fleet view pins: a plain array of short ids
const readPins = (p = profile()) => readJson(pinsFile(p), []);
async function setPinned(short, on, profileId) {
  const h = awayP(profileId); if (h) return h.call('setPinned', [short, on, h.profile]);
  if (!/^[0-9a-f]{8}$/.test(short)) throw new Error('bad id');
  const p = profile(profileId);
  const pins = (await readPins(p)).filter((x) => x !== short);
  if (on) pins.push(short);
  await fsp.mkdir(pdir(p, 'jobs'), { recursive: true });
  await writeAtomic(pinsFile(p), JSON.stringify(pins, null, 2) + '\n');
  return pins;
}

async function readJob(short, p = profile()) {
  const job = await readJson(pdir(p, 'jobs', short, 'state.json'), null);
  const unused = job?.needs === 'send a prompt to start'; // started without a first message (새 세션, 포크): idle, not a question to answer
  return job && {
    unused, state: job.state, detail: unused ? '' : job.detail, tokens: job.tokens, updatedAt: job.updatedAt, intent: job.intent, name: job.name, nameSource: job.nameSource,
    needs: typeof job.needs === 'string' && !unused ? job.needs : null, effort: job.respawnFlags?.[job.respawnFlags.indexOf?.('--effort') + 1 || -1] || null,
    prs: (job.children || []).filter((c) => c.kind === 'pr').map((c) => ({ id: c.id, href: c.href })),
    frames: (job.children || []).filter((c) => c.kind === 'frame').length,
  };
}

// ~/.claude/sessions/<pid>.json carries the Claude Code version each live process runs.
async function liveVersions(p = profile()) {
  const out = {};
  const dir = pdir(p, 'sessions');
  for (const f of (await fsp.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json'))) {
    const d = await readJson(path.join(dir, f), null);
    if (d?.sessionId && d.version) out[d.sessionId] = d.version;
  }
  return out;
}
// Live processes started through the Agent SDK (the registry says entrypoint "sdk-ts"). One that keeps no transcript is a helper,
// not a session to manage: CCMy's own conversations run this way (persistSession: false), and Claude Code lists them like any other.
async function sdkLive(p = profile()) {
  const out = new Set();
  const dir = pdir(p, 'sessions');
  for (const f of (await fsp.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json'))) {
    const d = await readJson(path.join(dir, f), null);
    if (d?.sessionId && d.entrypoint === 'sdk-ts') out.add(d.sessionId);
  }
  return out;
}
// Live sessions whose turn is over while background work they started still runs (a Monitor, a background command): the
// registry says status "shell", but `claude agents` still reports them busy, so the tab kept its 작업 중 ripple after the work ended —
// they read as idle (alerts, lists) with bgWork set, and the tab shows a dim slow arc for it
async function shellWaits(p = profile()) {
  const out = new Set();
  const dir = pdir(p, 'sessions');
  for (const f of (await fsp.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.json'))) {
    const d = await readJson(path.join(dir, f), null);
    if (d?.sessionId && d.status === 'shell') out.add(d.sessionId);
  }
  return out;
}
let cliVersionCache = { at: 0, v: null };
async function cliVersion() {
  if (cliVersionCache.v && Date.now() - cliVersionCache.at < 60000) return cliVersionCache.v; // the binary can update while we run
  const r = await claude(['--version']);
  cliVersionCache = { at: Date.now(), v: /\d+\.\d+\.\d+/.exec(r.stdout)?.[0] || null };
  return cliVersionCache.v;
}
const respawnAll = async () => { // every profile's daemon
  const rs = await Promise.all(profiles().map((p) => claude(['respawn', '--all'], { profile: p.id, launch: true })));
  return { ok: rs.every((r) => r.code === 0), output: rs.map((r) => (r.stdout + r.stderr).trim()).filter(Boolean).join('\n') };
};

async function listSessions() {
  const all = await Promise.all([...profiles().map(listProfileSessions), ...CLIS.map((c) => c.listSessions().catch(() => []))]);
  return all.flat().sort((a, b) => (b.live - a.live) || (b.lastActivity - a.lastActivity));
}
async function listProfileSessions(p) {
  const [agents, history, pins, versions, sdk, shell] = await Promise.all([agentsCached(p), readHistory(p), readPins(p), liveVersions(p), sdkLive(p), shellWaits(p)]);
  const byId = new Map();
  const projects = pdir(p, 'projects');
  let dirs = [];
  try { dirs = await fsp.readdir(projects); } catch { /* no projects yet */ }
  await Promise.all(dirs.map(async (dir) => {
    let entries = [];
    try { entries = await fsp.readdir(path.join(projects, dir)); } catch { return; }
    await Promise.all(entries.filter((e) => e.endsWith('.jsonl')).map(async (e) => {
      const file = path.join(projects, dir, e);
      const sessionId = e.slice(0, -6);
      const st = await fsp.stat(file), [title, job] = await Promise.all([whileSame(file, st, () => readTailTitle(file)), readJob(shortId(sessionId), p)]);
      byId.set(sessionId, {
        sessionId, short: shortId(sessionId), profile: p.id, projectDir: dir, file, size: st.size, mtime: st.mtimeMs,
        customTitle: title.customTitle, aiTitle: title.aiTitle,
        mate: /^Mate · /.test(title.customTitle || '') && !!title.sdkCli, // Mate 팀앱 「Claude 작업」 탭이 claude -p --name "Mate · <프로젝트>" 로 실행한 세션
        permissionMode: title.permissionMode || null, lastModel: title.lastModel || null, lastContext: title.lastContext || null, pr: title.pr || null, prs: (title.prs || []).slice(-3), gitBranch: title.gitBranch || null, workCwd: title.cwd || null, relocated: title.relocated || null, lastTs: title.lastTs || null, continuedIn: title.continuedIn || null, lastReply: title.lastReply || null,
        pinned: pins.includes(shortId(sessionId)), job,
      });
    }));
  }));
  // 같은 세션이 두 줄로 올 때 (예전 백그라운드 기록 done · pid 없음 + 지금 터미널에서 실행 중 interactive · pid) :: 살아 있는 줄이 이기게 맨 뒤로 (12/3)
  // 거꾸로 오면 실행 중인 세션이 꺼짐으로 보이고, 폰 켜기가 같은 대화의 사본을 하나 더 켠다
  for (const a of [...agents].sort((x, y) => !!x.pid - !!y.pid)) {
    if (sdk.has(a.sessionId) && !byId.has(a.sessionId)) continue; // an SDK helper without a transcript (CCMy thinking): not a session
    const s = byId.get(a.sessionId) || { sessionId: a.sessionId, short: a.id || shortId(a.sessionId), profile: p.id };
    if (!s.job) s.job = await readJob(s.short, p); // sessions with no transcript yet (fresh --bg) still have job state
    Object.assign(s, { agent: a, cwd: a.cwd, kind: a.kind, live: !!a.pid, status: shell.has(a.sessionId) ? 'idle' : a.status, bgWork: !!a.pid && shell.has(a.sessionId), state: s.job?.unused && a.state === 'blocked' ? 'idle' : a.state, startedAt: a.startedAt, agentName: a.name, pinned: s.pinned || pins.includes(s.short), version: versions[a.sessionId] || null });
    byId.set(a.sessionId, s);
  }
  const out = [];
  for (const s of byId.values()) {
    // a background session continued in a terminal leaves its job file as it was: the question in it was answered there, so it is not waiting
    if (s.job && (s.live ? s.kind === 'interactive' : s.lastTs > Date.parse(s.job.updatedAt) + 60000)) { s.job = { ...s.job, needs: null, detail: '' }; if (s.state === 'blocked') s.state = null; }
    const h = history.get(s.sessionId);
    if (!s.cwd && s.projectDir) s.cwd = [h?.project, s.relocated, s.workCwd].find((d) => d && encodeProject(d) === s.projectDir); // --resume finds it only from the folder its record lies under
    if (h) Object.assign(s, { cwd: s.cwd || h.project, launchDir: h.launch, prompts: h.prompts, firstPrompt: h.firstPrompt, lastPrompt: h.lastPrompt, historyLastTs: h.lastTs });
    if (!s.launchDir) s.launchDir = s.cwd; // no prompt yet: it is still where it was launched
    if (!s.cwd && s.projectDir) s.cwd = s.projectDir; // ponytail: encoded dir as last-resort label
    if (!s.projectDir && s.cwd && path.isAbsolute(s.cwd)) s.projectDir = encodeProject(s.cwd); // agent-only sessions (no transcript yet) still belong to a project
    const autoNamed = !s.agentName || s.agentName === s.short || s.kind === 'interactive';
    s.name = (s.job?.nameSource === 'user' && s.job.name) ? s.job.name // a name the user set (renameSession writes it here first; a live worker catches up via /rename)
      : (autoNamed && s.customTitle) ? s.customTitle : (s.agentName || s.customTitle || s.aiTitle || (s.firstPrompt || '').slice(0, 60) || s.short);
    // last conversation time: last message record or last prompt; start time / file mtime only for sessions without a message yet
    s.lastActivity = Math.max(s.lastTs || 0, s.historyLastTs || 0) || s.startedAt || s.mtime || 0;
    s.live = !!s.live;
    out.push(s);
  }
  return out;
}

// ---------- stats (incremental scan of the transcript, cached by byte offset) ----------

const STATS_VERSION = 3; // bump when the shape below changes: caches with another version are rescanned (3: days bucketed by local date)
const pad2 = (n) => String(n).padStart(2, '0');
const localDay = (ts) => { const d = new Date(ts); return isNaN(d) ? null : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }; // calendar day in the local time zone
const bucket = () => ({ msgs: 0, tools: 0, input: 0, cacheRead: 0, cacheCreate: 0, output: 0 });
function emptyStats() {
  return {
    version: STATS_VERSION,
    offset: 0, userMessages: 0, assistantMessages: 0, sidechainMessages: 0, toolCalls: 0,
    tokens: { input: 0, cacheRead: 0, cacheCreate: 0, output: 0, thinking: 0 },
    models: {}, efforts: {}, tools: {}, versions: {}, firstTs: null, lastTs: null,
    byModel: {}, days: {}, // per model / per UTC day token buckets for the global stats page
    cwd: null, gitBranch: null, title: null, aiTitle: null,
  };
}
const inc = (obj, key) => { if (key) obj[key] = (obj[key] || 0) + 1; };
function addUsage(b, u, tools) {
  b.msgs++; b.tools += tools;
  b.input += u.input_tokens || 0; b.cacheRead += u.cache_read_input_tokens || 0;
  b.cacheCreate += u.cache_creation_input_tokens || 0; b.output += u.output_tokens || 0;
}

// claude.ai artifacts the session made or updated, the latest last: s.arts [{ url, title }]. The Artifact tool leaves a frame-link record;
// the claude-artifacts MCP tools (all a background session has) only their result, so the calls that write are remembered until it comes
// (undocumented shapes, 2.1.358). A cache from before this has no arts: only what is written after its offset is found
const ART_CALL = /^(Artifact|mcp__claude-artifacts__(publish_files|publish_version|edit_version|create_from_type))$/, ART_URL = /^https:\/\/claude\.ai\/(code\/)?artifact\/[\w-]+$/;
function addArt(s, url, title) {
  if (!ART_URL.test(url)) return;
  const was = (s.arts ||= []).find((a) => a.url === url);
  s.arts = s.arts.filter((a) => a !== was).concat({ url, title: String(title || was?.title || '').slice(0, 120) || '제목 없음' }).slice(-20);
}
function artResult(d, s) {
  for (const b of Array.isArray(d.message?.content) ? d.message.content : []) if (b.type === 'tool_result' && s.artCalls?.[b.tool_use_id]) {
    delete s.artCalls[b.tool_use_id];
    const t = blockText(b.content), r = d.toolUseResult, str = (k) => { try { return JSON.parse(new RegExp(`"${k}":("(?:[^"\\\\]|\\\\.)*")`).exec(t)[1]); } catch { return ''; } };
    if (!b.is_error) r?.url ? r.path && addArt(s, r.url, r.title) : addArt(s, str('url'), str('title')); // path: the Artifact tool wrote (its other actions have none)
  }
}

function ingest(line, s) {
  let d; try { d = JSON.parse(line); } catch { return; }
  if (d.timestamp) {
    if (!s.firstTs || d.timestamp < s.firstTs) s.firstTs = d.timestamp;
    if (!s.lastTs || d.timestamp > s.lastTs) s.lastTs = d.timestamp;
  }
  if (d.cwd) s.cwd = d.cwd;
  if (d.gitBranch) s.gitBranch = d.gitBranch;
  inc(s.versions, d.version);
  if (d.type === 'custom-title') s.title = d.customTitle;
  else if (d.type === 'ai-title') s.aiTitle = d.aiTitle;
  else if (d.type === 'frame-link') { if (d.frameUrl) addArt(s, d.frameUrl, d.title); }
  else if (d.type === 'assistant') {
    const m = d.message || {};
    if (d.isSidechain) s.sidechainMessages++; else s.assistantMessages++;
    inc(s.models, m.model); inc(s.efforts, d.effort);
    const u = m.usage || {};
    s.tokens.input += u.input_tokens || 0;
    s.tokens.cacheRead += u.cache_read_input_tokens || 0;
    s.tokens.cacheCreate += u.cache_creation_input_tokens || 0;
    s.tokens.output += u.output_tokens || 0;
    s.tokens.thinking += u.output_tokens_details?.thinking_tokens || 0;
    let tools = 0;
    for (const b of Array.isArray(m.content) ? m.content : []) {
      if (b.type === 'tool_use') { s.toolCalls++; tools++; inc(s.tools, b.name); if (ART_CALL.test(b.name)) (s.artCalls ||= {})[b.id] = 1; }
    }
    addUsage(s.byModel[m.model || '?'] ||= bucket(), u, tools);
    const day = d.timestamp && localDay(d.timestamp);
    if (day) addUsage(s.days[day] ||= bucket(), u, tools);
  } else if (d.type === 'user' && !d.isMeta && !d.isCompactSummary) { // isCompactSummary: Claude Code's own summary of the earlier part, kept as a user record
    if (s.artCalls) artResult(d, s);
    if (d.isSidechain) return;
    const c = d.message?.content;
    if (typeof c === 'string' || (Array.isArray(c) && c.some((b) => b.type === 'text'))) s.userMessages++;
  }
}

const { streamLines } = codex;
// Claude 가 아닌 AI 의 대화 :: 셋이 같은 함수를 가진다 — owns(파일) · listSessions · find · ingest (통계) · ingestTurn (차례)
let CLIS = [codex, agy];
const cliOf = (file) => CLIS.find((c) => c.owns(file)), linked = () => CLIS.slice(2), linkedCli = (id) => linked().find((c) => c.id === id) || null;
function setConnections(list) { CLIS = [codex, agy, ...list.filter((c) => c.kind === 'cli').map(ccmsession.make)]; } // AI 연결 꾸러미 (connections.js) · 원격 PC 에서는 붙은 CCM 이 넘겨준다 (host.js)
async function scanFrom(file, s) {
  const cli = cliOf(file), one = cli ? (text) => cli.ingest(text, s, addUsage, bucket, localDay) : (line) => ingest(line, s);
  s.offset = await streamLines(file, s.offset, one);
  return s;
}

async function sessionStats(sessionId) {
  const h = awayS(sessionId); if (h) return h.call('sessionStats', [sessionId]);
  const sessions = await listSessions();
  const sess = sessions.find((x) => x.sessionId === sessionId);
  if (!sess?.file) return null;
  return fileStats(sess.file);
}

async function fileStats(file) {
  await fsp.mkdir(path.join(CACHE, 'stats'), { recursive: true });
  const cacheFile = path.join(CACHE, 'stats', path.basename(file, '.jsonl') + '.json');
  const st = await fsp.stat(file);
  let s = await readJson(cacheFile, null);
  if (!s || s.version !== STATS_VERSION || s.offset > st.size) s = emptyStats();
  if (st.size > s.offset) {
    await scanFrom(file, s);
    await writeAtomic(cacheFile, JSON.stringify(s));
  }
  const t = s.tokens;
  return {
    ...s, file, size: st.size,
    totalTokens: t.input + t.cacheRead + t.cacheCreate + t.output,
    durationMs: s.firstTs && s.lastTs ? Date.parse(s.lastTs) - Date.parse(s.firstTs) : 0,
  };
}

// Everything, aggregated: totals, per project, per model, per day, top tools.
async function globalStats({ profile: only } = {}) {
  const [sessions, labels] = await Promise.all([listSessions(), projectLabels()]);
  const withFile = sessions.filter((s) => s.file && (!only || s.profile === only));
  const stats = await Promise.all(withFile.map((s) => fileStats(s.file).catch(() => null)));
  const sum = (dst, src) => { for (const k of Object.keys(src)) dst[k] = (dst[k] || 0) + src[k]; };
  const g = { sessions: 0, userMessages: 0, assistantMessages: 0, toolCalls: 0, tokens: { input: 0, cacheRead: 0, cacheCreate: 0, output: 0, thinking: 0 },
    byModel: {}, days: {}, tools: {}, byProject: {}, firstTs: null, lastTs: null };
  withFile.forEach((s, i) => {
    const st = stats[i];
    if (!st) return;
    g.sessions++;
    g.userMessages += st.userMessages; g.assistantMessages += st.assistantMessages; g.toolCalls += st.toolCalls;
    sum(g.tokens, st.tokens); sum(g.tools, st.tools);
    for (const [m, b] of Object.entries(st.byModel)) sum(g.byModel[m] ||= bucket(), b);
    for (const [d, b] of Object.entries(st.days)) sum(g.days[d] ||= bucket(), b);
    if (st.firstTs && (!g.firstTs || st.firstTs < g.firstTs)) g.firstTs = st.firstTs;
    if (st.lastTs && (!g.lastTs || st.lastTs > g.lastTs)) g.lastTs = st.lastTs;
    const p = g.byProject[s.projectDir] ||= { dir: s.projectDir, cwd: labels[s.projectDir] || s.cwd || s.projectDir, sessions: 0, userMessages: 0, assistantMessages: 0, toolCalls: 0, tokens: { input: 0, cacheRead: 0, cacheCreate: 0, output: 0 }, byModel: {}, lastTs: null };
    p.sessions++; p.userMessages += st.userMessages; p.assistantMessages += st.assistantMessages; p.toolCalls += st.toolCalls;
    sum(p.tokens, { input: st.tokens.input, cacheRead: st.tokens.cacheRead, cacheCreate: st.tokens.cacheCreate, output: st.tokens.output });
    for (const [m, b] of Object.entries(st.byModel)) sum(p.byModel[m] ||= bucket(), b);
    if (st.lastTs && (!p.lastTs || st.lastTs > p.lastTs)) p.lastTs = st.lastTs;
  });
  return g;
}

// ---------- transcript viewer ----------
// A transcript becomes a flat list of turns: user / assistant text, tool calls, tool results.
// Subagent (sidechain) and injected (isMeta) records are skipped. Text is clipped per turn.
const clip = (t, n) => t.length > n ? t.slice(0, n) + `\n… (${t.length - n}자 생략)` : t;
const toolSummary = (i = {}) => String(i.questions?.map((q) => q.question).join(' / ') || i.command || i.file_path || i.pattern || i.description || i.prompt || i.query || JSON.stringify(i));
const blockText = (c) => typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text).join('\n') : '';
// 테스트 실행 명령과 그 출력의 요약 (CCMy 모드 결과 카드). 아는 모양일 때만 센다: 모르면 null (통과라고 말하지 않는다)
const TEST_CMD = /(?:^|[;&|(\n]\s*)(?:[A-Z_]+=\S+ +)*(?:(?:npx|bunx|uv run|poetry run|python3? -m|caffeinate -i) +)?(?:(?:npm|yarn|pnpm|bun) (?:run )?test|node --test|pytest|jest|vitest|go test|cargo test|playwright test|swift test|\.\/gradlew \S*test)/;
function testSum(text) {
  const t = text.replace(/\x1b\[[0-9;]*m/g, ''), sum = (re) => [...t.matchAll(re)].reduce((n, m) => n + Number(m[1]), 0), has = (re) => re.test(t);
  if (has(/^(?:ℹ|#) pass \d+/m)) return { pass: sum(/^(?:ℹ|#) pass (\d+)/gm), fail: sum(/^(?:ℹ|#) fail (\d+)/gm) };
  const lines = t.split('\n').filter((l) => /^\s*Tests:?\s+.*\d+ (?:passed|failed)|^test result:|^=* ?.*\d+ (?:passed|failed|errors?)\b.* in [\d.]+/.test(l)).join('\n'); // jest · vitest, cargo, pytest
  const n = (re) => [...lines.matchAll(re)].reduce((a, m) => a + Number(m[1]), 0);
  if (lines) return { pass: n(/(\d+) passed/g), fail: n(/(\d+) (?:failed|errors?)\b/g) };
  if (has(/^(?:ok|FAIL)\s+\S+/m)) return { pass: (t.match(/^ok\s+\S+/gm) || []).length, fail: (t.match(/^FAIL\s+\S+/gm) || []).length, unit: '묶음' }; // go: packages
  return null;
}
// 일하는 중에 사람이 보낸 글은 "user" 줄이 아니라 이 첨부로만 남는다 (글 또는 블록 배열). 작업 알림 · 서브에이전트 회신도 같은 모양이라 사람 것만
const queuedAsk = (d) => { const a = d.type === 'attachment' && !d.isMeta ? d.attachment : null; return a?.type === 'queued_command' && a.commandMode === 'prompt' && a.origin?.kind === 'human' && !a.isMeta ? a.prompt : null; };
// 할 일 목록 (CCMy 모드의 카드, only.js onlyTodo) :: the session's own plan as its TaskCreate · TaskUpdate calls (older: TodoWrite) leave it.
// ctx.todo: [{ id, text, status: pending | in_progress | completed }] · ctx.tc: a TaskCreate waiting for its result, which carries the id
function todoCall(ctx, b) {
  const i = b.input || {}; ctx.todo ||= [];
  if (b.name === 'TodoWrite' && Array.isArray(i.todos)) ctx.todo = i.todos.map((t, k) => ({ id: String(k + 1), text: clip(String(t?.content || ''), 200), status: String(t?.status || 'pending') }));
  else if (b.name === 'TaskCreate') (ctx.tc ||= {})[b.id] = clip(String(i.subject || ''), 200);
  else if (b.name === 'TaskUpdate') {
    const t = ctx.todo.find((x) => x.id === String(i.taskId)); if (!t) return;
    if (i.status === 'deleted') ctx.todo = ctx.todo.filter((x) => x !== t); else { if (i.status) t.status = String(i.status); if (i.subject) t.text = clip(String(i.subject), 200); }
  }
}
function todoMade(ctx, d, b, out) {
  const text = ctx.tc?.[b.tool_use_id]; if (text == null) return;
  delete ctx.tc[b.tool_use_id];
  const id = String(d.toolUseResult?.task?.id || /Task #(\d+)/.exec(out)?.[1] || ''); if (!id || b.is_error) return;
  if (ctx.todo.length && ctx.todo.every((t) => t.status === 'completed')) ctx.todo = []; // a new plan after a finished one
  if (!ctx.todo.some((t) => t.id === id)) ctx.todo.push({ id, text, status: 'pending' });
}
function ingestTurn(line, turns, ctx) {
  let d; try { d = JSON.parse(line); } catch { return; }
  if (d.isSidechain) return;
  const base = { ts: d.timestamp, uuid: d.uuid };
  const asked = queuedAsk(d);
  // the conversation grew long: Claude Code wrote a summary of the earlier part as a user record. Nobody said it: one line, not a bubble
  if (d.type === 'user' && d.isCompactSummary) { turns.push({ ...base, role: 'meta', kind: 'compact', text: '' }); return; }
  if (asked || (d.type === 'user' && !d.isMeta)) {
    const c = asked || d.message?.content;
    const text = blockText(c).trim();
    const images = Array.isArray(c) ? c.filter((b) => b.type === 'image').length : 0;
    if (text || images) turns.push({ ...base, role: 'user', text: clip(text, 6000), ...(images ? { images } : {}) });
    for (const b of Array.isArray(c) ? c : []) if (b.type === 'tool_result') {
      const out = blockText(b.content), call = turns.findLast((t) => t.id === b.tool_use_id), sum = call?.test && testSum(out);
      if (ctx) todoMade(ctx, d, b, out);
      turns.push({ ...base, role: 'result', text: clip(out, 2000), isError: !!b.is_error, ...(sum ? { test: { ...sum, tail: out.slice(-3000) } } : {}) });
    }
  } else if (d.type === 'assistant') {
    const m = d.message || {}, c = Array.isArray(m.content) ? m.content : [];
    const text = blockText(c).trim();
    if (text) turns.push({ ...base, role: 'assistant', model: m.model, text: clip(text, 8000) });
    if (ctx) for (const b of c) if (b.type === 'tool_use' && /^(TodoWrite|TaskCreate|TaskUpdate)$/.test(b.name)) todoCall(ctx, b);
    // a ccm-send call keeps its whole message (폰 세션 상세 shows it as a sent message, remote.js outMsg)
    for (const b of c) if (b.type === 'tool_use') turns.push({ ...base, role: 'tool', name: b.name, text: clip(toolSummary(b.input), /skills\/ccm-send/.test(b.input?.command || '') ? 6000 : 400), ...(b.name === 'Bash' && b.input?.description ? { desc: clip(String(b.input.description), 120) } : {}), ...(TEST_CMD.test(b.input?.command || '') ? { id: b.id, test: true } : {}) });
  } else if (d.type === 'system' && d.subtype === 'turn_duration') { // the TUI's "✱ Crunched for 24s · done 10:32" line
    turns.push({ ...base, role: 'meta', kind: 'duration', ms: d.durationMs || 0, text: '' });
  } else if (d.type === 'system' && d.subtype === 'away_summary' && d.content) { // "※ recap: …", re-emitted on every return; keep one
    const last = turns[turns.length - 1];
    if (!(last?.kind === 'recap' && last.text === d.content)) turns.push({ ...base, role: 'meta', kind: 'recap', text: String(d.content) });
  }
}
const TR_CACHE = new Map(); // sessionId → { file, ino, offset, turns, ctx, run } — small LRU. Transcripts only grow: after the first read, only what was added
async function loadTurns(file, sessionId) {
  const st = await fsp.stat(file);
  let c = TR_CACHE.get(sessionId);
  if (!c || c.file !== file || c.ino !== st.ino || st.size < c.offset) {
    c = { file, ino: st.ino, offset: 0, turns: [], ctx: {}, run: Promise.resolve() };
    TR_CACHE.set(sessionId, c);
    if (TR_CACHE.size > 8) TR_CACHE.delete(TR_CACHE.keys().next().value);
  }
  const mine = c;
  mine.run = mine.run.then(async () => { // one read at a time: two at once would add the same lines twice
    if (st.size <= mine.offset) return;
    const n = mine.turns.length;
    mine.offset = await streamLines(file, mine.offset, turnReader(file, mine.turns, mine.ctx));
    for (let i = n; i < mine.turns.length; i++) mine.turns[i].i = i;
  });
  try { await mine.run; } catch (e) { if (TR_CACHE.get(sessionId) === mine) TR_CACHE.delete(sessionId); throw e; } // half read: start over next time
  return mine.turns;
}
async function findTranscript(sessionId) {
  for (const c of linked()) { const f = await c.find(sessionId); if (f) return f; } // 연결한 AI 의 id 는 UUID 가 아니다 (시작 시각)
  if (!UUID.test(sessionId)) return null;
  for (const p of profiles()) {
    const projects = pdir(p, 'projects');
    for (const dir of await fsp.readdir(projects).catch(() => [])) {
      const f = path.join(projects, dir, sessionId + '.jsonl');
      if (fs.existsSync(f)) return f;
    }
  }
  for (const c of CLIS) { const f = await c.find(sessionId); if (f) return f; }
  return null;
}
// 대화 파일 한 줄 → 차례 (Claude · Codex · agy)
const turnReader = (file, turns, ctx) => { const cli = cliOf(file); return cli ? (text) => cli.ingestTurn(text, turns, ctx) : (line) => ingestTurn(line, turns, ctx); };
// 폰 원격 (remote.js lastAsk) :: 대화 파일 끝 (기본 256KB) 의 차례만, 글은 자르지 않는다 (loadTurns 의 clip 은 긴 답의 끝 질문을 잘라 버림).
// 15초마다 세션 수만큼 불리므로 경로 · 크기 · 시각이 그대로면 캐시를 돌려준다
const TAIL_CACHE = new Map(); // sessionId → { file, size, mtime, bytes, turns }
async function tailTurns(sessionId, bytes = 256 * 1024) {
  const h = awayS(sessionId); if (h) return h.call('tailTurns', [sessionId, bytes]);
  const c = TAIL_CACHE.get(sessionId);
  const file = c && fs.existsSync(c.file) ? c.file : await findTranscript(sessionId);
  if (!file) return null;
  const st = await fsp.stat(file);
  if (c && c.file === file && c.size === st.size && c.mtime === st.mtimeMs && c.bytes === bytes) return c.turns;
  const n = Math.min(st.size, bytes), buf = Buffer.alloc(n);
  const fh = await fsp.open(file, 'r');
  try { await fh.read(buf, 0, n, st.size - n); } finally { await fh.close(); }
  const lines = buf.toString('utf8').split('\n');
  if (n < st.size) lines.shift(); // 중간에서 잘린 첫 줄
  const turns = [];
  for (const line of lines) {
    let d; try { d = JSON.parse(line); } catch { continue; }
    if (d.isSidechain) continue;
    const asked = queuedAsk(d), content = asked || d.message?.content, blocks = Array.isArray(content) ? content : [];
    if (asked || (d.type === 'user' && !d.isMeta && !d.isCompactSummary)) {
      const text = blockText(content).trim();
      if (text) turns.push({ role: 'user', text });
      for (const b of blocks) if (b.type === 'tool_result') turns.push({ role: 'result', id: b.tool_use_id, text: '' });
    } else if (d.type === 'assistant') {
      const text = blockText(blocks).trim();
      if (text) turns.push({ role: 'assistant', text });
      // 도구 호출 :: 폰 메뉴 답하기 (remote.js menuOf) 가 결과 없는 호출을 지금 떠 있는 권한 · 질문 메뉴로 본다. 질문 (AskUserQuestion) 은 보기까지
      for (const b of blocks) if (b.type === 'tool_use') turns.push({ role: 'tool', id: b.id, name: b.name, text: clip(toolSummary(b.input), 4000), ...(b.name === 'AskUserQuestion' ? { input: b.input } : {}) });
    }
  }
  TAIL_CACHE.set(sessionId, { file, size: st.size, mtime: st.mtimeMs, bytes, turns });
  if (TAIL_CACHE.size > 64) TAIL_CACHE.delete(TAIL_CACHE.keys().next().value);
  return turns;
}
async function transcript(sessionId, { from, limit = 200 } = {}) {
  const h = awayS(sessionId); if (h) return h.call('transcript', [sessionId, { from, limit }]);
  const file = await findTranscript(sessionId);
  if (!file) return null;
  const turns = await loadTurns(file, sessionId);
  const start = from == null ? Math.max(0, turns.length - limit) : Math.max(0, Math.min(from, turns.length));
  return { total: turns.length, from: start, turns: turns.slice(start, start + limit), todo: TR_CACHE.get(sessionId)?.ctx?.todo || [] }; // todo: the whole conversation's, not this page's
}
// Pure-Node stand-in for `grep -l -i -F` (no grep on Windows): streams the file, keeping a needle-sized overlap between chunks.
function fileHas(file, needle) {
  return new Promise((resolve) => {
    let tail = '', found = false;
    const stream = fs.createReadStream(file, { encoding: 'utf8' });
    stream.on('data', (chunk) => {
      const t = (tail + chunk).toLowerCase();
      if (t.includes(needle)) { found = true; stream.destroy(); } else tail = t.slice(-(needle.length - 1));
    });
    stream.on('close', () => resolve(found));
    stream.on('error', () => resolve(false));
  });
}
async function nodeGrep(files, needle) {
  const hits = new Set();
  for (let i = 0; i < files.length; i += 8) await Promise.all(files.slice(i, i + 8).map(async (f) => { if (await fileHas(f, needle)) hits.add(path.normalize(f)); }));
  return hits;
}
// Full-text search: grep narrows the files, then the parsed turns give role-aware snippets.
// `grep: false` (default on Windows, or when grep is missing) uses the Node fallback.
async function searchTranscripts(q, { limit = 300, perSession = 30, grep = !IS_WIN } = {}) {
  q = String(q || '').trim();
  if (q.length < 2) return [];
  const sessions = (await listSessions()).filter((s) => s.file);
  const needle = q.toLowerCase(), out = [], files = sessions.map((s) => s.file);
  const hits = grep ? await new Promise((res) => execFile('grep', ['-l', '-i', '-F', '--', q, ...files], { maxBuffer: 1 << 24 }, (e, o) => {
    if (e && e.code !== 1 && !o) return res(nodeGrep(files, needle)); // grep missing/failed with no output (exit 1 = just no match)
    res(new Set(String(o || '').split(/\r?\n/).filter(Boolean).map((f) => path.normalize(f))));
  })) : await nodeGrep(files, needle);
  for (const s of sessions) {
    if (!hits.has(path.normalize(s.file))) continue;
    let n = 0;
    for (const t of await loadTurns(s.file, s.sessionId)) {
      const k = t.text.toLowerCase().indexOf(needle);
      if (k === -1) continue;
      out.push({ sessionId: s.sessionId, name: s.name, cwd: s.cwd, i: t.i, role: t.role, ts: t.ts, snippet: t.text.slice(Math.max(0, k - 80), k + 140).replace(/\s+/g, ' ') });
      if (++n >= perSession) break;
    }
    if (out.length >= limit) break;
  }
  return out.sort((a, b) => (b.ts || '').localeCompare(a.ts || '')).slice(0, limit);
}

// ---------- memory ----------

// `---\n` / `---\r\n` opener + `\n---` closer → { start: first fm char, end: end of fm text (before any CR), nl: index of the closer's newline }
function frontmatterSpan(text) {
  const m = /^---\r?\n/.exec(text);
  if (!m) return null;
  const nl = text.indexOf('\n---', m[0].length);
  return nl === -1 ? null : { start: m[0].length, end: text[nl - 1] === '\r' && nl - 1 >= m[0].length ? nl - 1 : nl, nl };
}
// a quoted YAML value as the text it stands for
function unquote(v) {
  if (/^".*"$/.test(v)) try { return String(JSON.parse(v)); } catch { return v; }
  return /^'.*'$/.test(v) && v.length > 1 ? v.slice(1, -1).replace(/''/g, "'") : v;
}
function parseFrontmatter(text) {
  const meta = {};
  const fm = frontmatterSpan(text);
  if (!fm) return { meta, body: text };
  for (const line of text.slice(fm.start, fm.end).split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (m && m[2] !== '') meta[m[1]] = unquote(m[2].trim()); // ponytail: flat key/value, nested keys collapse
  }
  return { meta, body: text.slice(fm.nl + 4).replace(/^(\r?\n)+/, '') };
}

// encoded project dir → real cwd, learned from history.jsonl and running agents
async function projectLabels() {
  const map = {};
  for (const p of profiles()) {
    const [history, agents] = await Promise.all([readHistory(p), agentsCached(p)]);
    for (const h of history.values()) if (h.project) map[encodeProject(h.project)] = h.project;
    for (const a of agents) if (a.cwd) map[encodeProject(a.cwd)] = a.cwd;
  }
  return map;
}

async function listProjects() {
  const labels = await projectLabels();
  const out = [];
  for (const p of profiles()) {
    const projects = pdir(p, 'projects');
    let dirs = [];
    try { dirs = await fsp.readdir(projects); } catch { continue; }
    for (const dir of dirs) {
      let n = 0;
      try { n = (await fsp.readdir(path.join(projects, dir, 'memory'))).filter((f) => f.endsWith('.md') && f !== 'MEMORY.md').length; } catch { /* no memory dir */ }
      out.push({ dir, profile: p.id, cwd: labels[dir] || dir, memoryCount: n });
    }
  }
  return out.sort((a, b) => b.memoryCount - a.memoryCount || a.cwd.localeCompare(b.cwd));
}

async function listMemory() {
  const projects = await listProjects();
  const out = [];
  await Promise.all(projects.filter((p) => p.memoryCount).map(async (p) => {
    const dir = pdir(profile(p.profile), 'projects', p.dir, 'memory');
    for (const f of await fsp.readdir(dir)) {
      if (!f.endsWith('.md') || f === 'MEMORY.md') continue;
      const file = path.join(dir, f);
      const [text, st] = await Promise.all([fsp.readFile(file, 'utf8'), fsp.stat(file)]);
      const { meta } = parseFrontmatter(text);
      out.push({
        file, base: f, projectDir: p.dir, profile: p.profile, project: p.cwd, size: st.size, mtime: st.mtimeMs,
        name: meta.name || f.replace(/\.md$/, ''), description: meta.description || '', type: meta.type || '',
        originSessionId: meta.originSessionId || null, copiedFrom: meta.copiedFrom || null,
      });
    }
  }));
  return out.sort((a, b) => b.mtime - a.mtime);
}

function assertInsideProjects(file) {
  const r = path.resolve(file);
  const fold = (p) => IS_WIN ? p.toLowerCase() : p; // drive-letter case may differ on Windows
  const inside = profiles().some((p) => fold(r).startsWith(fold(pdir(p, 'projects') + path.sep)));
  if (!inside || !r.endsWith('.md')) throw new Error('path outside a profile\'s projects dir');
  return r;
}

async function readMemory(file) {
  return fsp.readFile(assertInsideProjects(file), 'utf8');
}

async function copyMemory({ src, destProjectDir, destProfile, overwrite = false }) {
  src = assertInsideProjects(src);
  if (!/^[A-Za-z0-9-]+$/.test(destProjectDir)) throw new Error('bad project dir');
  const destDir = pdir(profile(destProfile), 'projects', destProjectDir, 'memory');
  await fsp.mkdir(destDir, { recursive: true });
  const base = path.basename(src);
  const dest = path.join(destDir, base);
  if (dest === src) throw new Error('same project');
  if (!overwrite && fs.existsSync(dest)) return { exists: true, dest };

  const text = await fsp.readFile(src, 'utf8');
  const origin = `${path.basename(path.dirname(path.dirname(src)))}/memory/${base}`;
  const { meta } = parseFrontmatter(text);
  let out;
  const eol = text.includes('\r\n') ? '\r\n' : '\n'; // keep the file's line endings
  const span = frontmatterSpan(text);
  if (span) {
    const fm = text.slice(span.start, span.end).split(/\r?\n/).filter((l) => !/^\s*copiedFrom:/.test(l));
    const i = fm.findIndex((l) => /^metadata:\s*$/.test(l));
    if (i !== -1) fm.splice(i + 1, 0, `  copiedFrom: ${origin}`); else fm.push(`copiedFrom: ${origin}`);
    out = `---${eol}${fm.join(eol)}${eol}${text.slice(span.nl + 1)}`;
  } else {
    out = `---${eol}copiedFrom: ${origin}${eol}---${eol}${eol}${text}`;
  }
  await writeAtomic(dest, out);
  await syncIndexLine(destDir, base, meta, 'ensure');
  return { dest };
}

// the project folder whose memory Claude Code uses for a session there: a repository's main folder, also from a sub-folder or a worktree
async function memoryProject(cwd) {
  const at = (() => { try { return fs.realpathSync(cwd); } catch { return cwd; } })();
  const out = await new Promise((res) => execFile('git', ['-C', at, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'], { env: env(), timeout: 4000, windowsHide: true }, (e, o) => res(e ? null : String(o).trim().split('\n'))));
  return encodeProject(!out ? at : path.resolve(path.basename(out[1]) === '.git' ? path.dirname(out[1]) : out[0]));
}
// 작업 폴더 바꾸기 (main.js cdSession): the memories this session wrote or opened in the folders it worked in, and who the user is, copied to the
// new folder's. The old ones stay (other sessions there use them). A note of the same name stays as it is unless it is an older copy of this one.
// → null when both folders share one memory
async function carryMemory({ sessionId, from, to }) {
  const dest = await memoryProject(to), last = await memoryProject(from); if (dest === last) return null;
  const file = await findTranscript(sessionId), used = new Set(), cwds = new Set([from]);
  if (file) for await (const line of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
    const c = /"cwd":("(?:[^"\\]|\\.)*")/.exec(line); if (c) try { cwds.add(JSON.parse(c[1])); } catch { /* cut line */ }
    if (line.includes('"type":"assistant"')) for (const m of line.matchAll(/projects[\\/]+([A-Za-z0-9-]+)[\\/]+memory[\\/]+([^\\/"'`\s]+\.md)/g)) used.add(`${m[1]}/${m[2]}`);
  }
  const olds = new Set(await Promise.all([...cwds].map(memoryProject))), all = await listMemory(), copied = [], kept = [], done = new Set();
  for (const m of [...all].sort((x, y) => (y.projectDir === last) - (x.projectDir === last))) { // moved more than once: the folder it leaves now has the current copy
    if (m.profile !== 'default' || m.projectDir === dest || !olds.has(m.projectDir)) continue;
    if (m.originSessionId !== sessionId && !used.has(`${m.projectDir}/${m.base}`) && !(m.type === 'user' && m.projectDir === last)) continue;
    if (done.has(m.base)) continue; done.add(m.base);
    const there = all.find((x) => x.profile === 'default' && x.projectDir === dest && x.base === m.base);
    const same = there && m.mtime > there.mtime && (there.copiedFrom === `${m.projectDir}/memory/${m.base}` || m.copiedFrom === `${dest}/memory/${m.base}`);
    const r = await copyMemory({ src: m.file, destProjectDir: dest, destProfile: 'default', overwrite: !!same });
    (r.exists ? kept : copied).push(m.base);
  }
  const dir = (d) => pdir(profile('default'), 'projects', d, 'memory');
  await fsp.mkdir(dir(dest), { recursive: true });
  return { dir: dir(dest), old: dir(last), copied, kept };
}

// memory/MEMORY.md keeps one `- [title](file) — hook` line per file. 'ensure' appends if missing,
// 'update' rewrites (or appends), 'remove' drops it. The hook is the frontmatter description.
async function syncIndexLine(dir, base, meta, mode) {
  const index = path.join(dir, 'MEMORY.md');
  let idx = ''; try { idx = await fsp.readFile(index, 'utf8'); } catch { /* new index */ }
  const lines = idx.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  const i = lines.findIndex((l) => l.includes(`](${base})`));
  const line = `- [${meta.name || base.replace(/\.md$/, '')}](${base})${meta.description ? ` — ${meta.description}` : ''}`;
  if (mode === 'remove') { if (i === -1) return; lines.splice(i, 1); }
  else if (i === -1) lines.push(line);
  else if (mode === 'update') lines[i] = line;
  else return;
  await writeAtomic(index, lines.length ? lines.join('\n') + '\n' : '');
}

async function writeMemory(file, text) {
  file = assertInsideProjects(file);
  if (path.basename(file) === 'MEMORY.md') throw new Error('index file');
  let before = {}; try { before = parseFrontmatter(await fsp.readFile(file, 'utf8')).meta; } catch { /* new file */ }
  const { meta } = parseFrontmatter(text);
  await writeAtomic(file, text);
  const changed = before.name !== meta.name || before.description !== meta.description;
  await syncIndexLine(path.dirname(file), path.basename(file), meta, changed ? 'update' : 'ensure');
  return { meta };
}

const MEMORY_TYPES = ['user', 'feedback', 'project', 'reference'];
// New memory with the same frontmatter Claude Code writes; refuses to clobber an existing file.
async function createMemory({ projectDir, profile: profileId, name, type, description }) {
  name = String(name || '').trim().toLowerCase().replace(/[^a-z0-9가-힣_-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!DIR.test(projectDir) || !name) throw new Error('bad project or name');
  if (!MEMORY_TYPES.includes(type)) throw new Error('bad type');
  const dir = pdir(profile(profileId), 'projects', projectDir, 'memory');
  const file = path.join(dir, name + '.md');
  if (fs.existsSync(file)) throw new Error(`이미 있습니다: ${name}.md`);
  await fsp.mkdir(dir, { recursive: true });
  const body = type === 'user' ? '' : type === 'reference' ? 'URL / 위치: \n' : '\n\n**Why:** \n\n**How to apply:** \n';
  const text = `---\nname: ${name}\ndescription: ${String(description || '').trim().replace(/\n+/g, ' ')}\nmetadata:\n  type: ${type}\n  createdBy: claude-code-manager\n---\n\n${body}`;
  await writeMemory(file, text);
  return { file, text };
}

async function deleteMemory(file) {
  file = assertInsideProjects(file);
  if (path.basename(file) === 'MEMORY.md') throw new Error('index file');
  await fsp.rm(file, { force: true });
  await syncIndexLine(path.dirname(file), path.basename(file), {}, 'remove');
  return { ok: true };
}

// Hand a (closed) chat session to the daemon: `--bg --resume` keeps the same id when nothing else runs it.
async function resumeInBackground({ sessionId, cwd, name, model, effort, permissionMode, profile: profileId }) {
  const h = awayP(profileId); if (h) return h.call('resumeInBackground', [{ sessionId, cwd, name, model, effort, permissionMode, profile: h.profile }]);
  if (!UUID.test(sessionId)) throw new Error('bad id');
  const r = await claude(['--bg', ...sessionFlags({ name, model, effort, permissionMode }), '--resume', sessionId], { cwd, profile: profileId, launch: true });
  const output = (r.stdout + r.stderr).trim();
  if (r.code !== 0) return { ok: false, untrusted: /not trusted/i.test(output), output };
  const m = /backgrounded\s*·\s*([0-9a-f]{8})/.exec(output);
  return { ok: true, id: m?.[1], copy: /copy/i.test(output), output };
}

// 포크 :: the conversation up to uuid (without it: all of it) copied to a new session, started idle in the background; the source is only
// read. worktree: in its own git worktree at the last commit, or both sessions edit the same files. Whatever fails leaves nothing behind.
// shortcut: this PC's default profile only (the SDK reads one config dir, a 원격 PC's host has no SDK); add a host fn when needed
async function forkSession({ sessionId, uuid, cwd, name, model, effort, permissionMode, worktree }) {
  if (!UUID.test(sessionId) || (uuid && !UUID.test(uuid))) throw new Error('bad id');
  const git = (dir, args) => new Promise((res, rej) => execFile('git', ['-C', dir, ...args], { env: { ...env(), LC_ALL: 'C' }, timeout: 60000, windowsHide: true }, (e, out, err) => (e ? rej(new Error(String(err || e.message).trim())) : res(String(out).trim())))); // LC_ALL: its messages are read below
  const { forkSession: copy } = require('@anthropic-ai/claude-agent-sdk'); // here: only a fork needs it
  let file, root, tree, branch;
  if (!path.isAbsolute(cwd || '')) cwd = (await sessionStats(sessionId))?.cwd; // a session only ever run with -p: the list has its encoded folder name
  if (!cwd) return { ok: false, output: '이 세션의 폴더를 알 수 없습니다' };
  const undo = async () => {
    if (file) await fsp.rm(file, { force: true });
    if (tree) { await git(root, ['worktree', 'remove', '--force', tree]).catch(() => {}); await git(root, ['branch', '-D', branch]).catch(() => {}); }
  };
  try {
    if (worktree) root = path.dirname(await git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']).catch((e) => { const no = /not a git repository/i.test(e.message); throw Object.assign(new Error(no ? `git 저장소가 아니라 별도 작업 폴더를 만들 수 없습니다: ${cwd}` : `별도 작업 폴더를 만들지 못했습니다: ${e.message}`), { notRepo: no }); })); // the main checkout, also from inside another worktree
    const id = (await copy(sessionId, { upToMessageId: uuid || undefined, title: name })).sessionId;
    file = await findTranscript(id);
    if (!file) throw new Error('복사한 대화를 찾지 못했습니다');
    if (worktree) {
      branch = `fork-${shortId(id)}`; const dir = path.join(root, '.claude', 'worktrees', branch), inside = await git(cwd, ['rev-parse', '--show-prefix']);
      await git(cwd, ['worktree', 'add', '-q', '-b', branch, dir, 'HEAD']); tree = dir;
      cwd = path.join(dir, inside); if (!fs.existsSync(cwd)) cwd = dir; // a folder git does not track is not in the new checkout
      cwd = cwd.replace(/[\\/]$/, '');
      const to = path.join(path.dirname(path.dirname(file)), encodeProject(cwd), path.basename(file)); // --resume looks under the folder it starts in
      await fsp.mkdir(path.dirname(to), { recursive: true }); await fsp.rename(file, to); file = to;
    }
    const r = await resumeInBackground({ sessionId: id, cwd, name, model, effort, permissionMode: PERMISSION_MODES.includes(permissionMode) ? permissionMode : '' });
    if (!r.ok) { await undo(); return r; }
    return { ok: true, sessionId: id, cwd, branch };
  } catch (e) { await undo(); return { ok: false, output: e.message, notRepo: !!e.notRepo }; } // notRepo: the window offers the same folder instead
}

// The model · effort · permission mode a background session starts with from its next respawn on. Not /model in the session: that
// saves the pick as the user's default for every new session.
async function sessionOpts({ sessionId, profile: profileId, name, ...opts }) { // name: kept when it was started without one, or it comes back named after its id
  const h = awayP(profileId); if (h) return h.call('sessionOpts', [{ sessionId, name, ...opts, profile: h.profile }]);
  if (!UUID.test(sessionId)) throw new Error('bad id');
  const add = sessionFlags({ model: opts.model, effort: opts.effort, permissionMode: opts.permissionMode });
  const file = pdir(profile(profileId), 'jobs', shortId(sessionId), 'state.json'), job = await readJson(file, null);
  if (!job) throw new Error('백그라운드 세션이 아니라 바꿀 수 없습니다');
  const flags = Array.isArray(job.respawnFlags) ? [...job.respawnFlags] : [];
  if (name && !flags.includes('--name')) flags.push(...sessionFlags({ name }));
  for (let i = 0; i < add.length; i += 2) { const at = flags.indexOf(add[i]); if (at !== -1 && at + 1 < flags.length) flags[at + 1] = add[i + 1]; else flags.push(add[i], add[i + 1]); }
  await writeAtomic(file, JSON.stringify({ ...job, respawnFlags: flags }, null, 2));
  return flags;
}

// ---------- rename / delete ----------

// Writes the places Claude Code reads a name from: the job record (+ respawn flags) and the
// transcript's custom-title.json. A live worker owns its own in-memory name, so for live
// sessions the renderer additionally sends `/rename` through the attached terminal.
async function renameSession({ sessionId, projectDir, profile: profileId, name }) {
  const h = awayP(profileId); if (h) return h.call('renameSession', [{ sessionId, projectDir, profile: h.profile, name }]);
  name = String(name || '').trim();
  if (!name || !UUID.test(sessionId)) throw new Error('bad rename');
  const done = [], p = profile(profileId);
  const stateFile = pdir(p, 'jobs', shortId(sessionId), 'state.json');
  const job = await readJson(stateFile, null);
  if (job) {
    job.name = name; job.nameSource = 'user';
    const flags = Array.isArray(job.respawnFlags) ? job.respawnFlags : [];
    const i = flags.indexOf('--name');
    if (i !== -1 && i + 1 < flags.length) flags[i + 1] = name; else flags.push('--name', name);
    job.respawnFlags = flags;
    await writeAtomic(stateFile, JSON.stringify(job, null, 2));
    done.push('job');
  }
  if (projectDir && DIR.test(projectDir)) {
    const dir = pdir(p, 'projects', projectDir, sessionId);
    await fsp.mkdir(dir, { recursive: true });
    await writeAtomic(path.join(dir, 'custom-title.json'), JSON.stringify({ customTitle: name }));
    // no job record: the lists read the name from the transcript's own title line, the one /rename writes
    const file = pdir(p, 'projects', projectDir, `${sessionId}.jsonl`);
    if (!job && fs.existsSync(file)) await fsp.appendFile(file, `${JSON.stringify({ type: 'custom-title', customTitle: name, sessionId })}\n`);
    done.push('title');
  }
  return { done };
}

// For sessions that only exist as a transcript (no background job): remove the .jsonl and its sidecar dir.
async function deleteTranscript({ sessionId, projectDir, profile: profileId }) {
  const h = awayP(profileId); if (h) return h.call('deleteTranscript', [{ sessionId, projectDir, profile: h.profile }]);
  if (!UUID.test(sessionId) || !DIR.test(projectDir)) throw new Error('bad id');
  const base = pdir(profile(profileId), 'projects', projectDir, sessionId);
  await fsp.rm(base + '.jsonl', { force: true });
  await fsp.rm(base, { recursive: true, force: true });
  await fsp.rm(path.join(CACHE, 'stats', sessionId + '.json'), { force: true });
  return { ok: true };
}

// ---------- workspace: the folders under a root, two levels deep ----------
// A dir is a "repo" when it carries a .git, package.json, CLAUDE.md or .claude; otherwise it is a category whose
// subdirs are listed. Hidden dirs, node_modules and the like are skipped. Pure fs: sessions are joined in the renderer.
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'target', 'venv', '.venv', '__pycache__']);
const REPO_MARKERS = ['.git', 'package.json', 'CLAUDE.md', '.claude', 'pyproject.toml', 'go.mod', 'Cargo.toml', 'pom.xml'];
async function scanWorkspace(root) {
  root = path.resolve(root);
  const isRepo = (dir) => REPO_MARKERS.some((m) => fs.existsSync(path.join(dir, m)));
  const list = async (dir) => (await fsp.readdir(dir, { withFileTypes: true }).catch(() => []))
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b));
  const out = [];
  for (const name of await list(root)) {
    const dir = path.join(root, name);
    if (isRepo(dir)) { out.push({ name, path: dir, kind: 'repo' }); continue; }
    const kids = (await list(dir)).map((n) => ({ name: n, path: path.join(dir, n), kind: isRepo(path.join(dir, n)) ? 'repo' : 'dir' }));
    out.push({ name, path: dir, kind: 'dir', children: kids });
  }
  return { root, entries: out };
}

// ---------- session lifecycle (delegated to the CLI) ----------

// 터미널 세션 끝내기 (CCM 「여기서 이어서」 · 「터미널 세션 끝내기」, 12/5) :: claude stop 은 백그라운드 세션만이라, 그 PC 의 Claude
// 프로세스에 SIGTERM. <profile>/sessions/<pid>.json 이 이 세션의 터미널 실행이고 그 프로세스의 시작 시각(procStart: UTC · C 로캘의 ps lstart)도 같을 때만 (pid 가 다른
// 프로세스에 다시 쓰였으면 건드리지 않음). 끝날 때까지 (최대 5초) 기다린다: 곧바로 --bg --resume 하면 사본이 생기므로
async function endSession(sessionId, profileId) {
  const h = awayP(profileId); if (h) return h.call('endSession', [sessionId, h.profile]);
  if (!UUID.test(sessionId)) throw new Error('bad id');
  const dir = pdir(profile(profileId), 'sessions');
  for (const f of (await fsp.readdir(dir).catch(() => [])).filter((n) => /^\d+\.json$/.test(n))) {
    const d = await readJson(path.join(dir, f), null), pid = Number(f.slice(0, -5));
    if (d?.sessionId !== sessionId || d.kind !== 'interactive' || pid < 2) continue;
    const start = await new Promise((r) => execFile('ps', ['-o', 'lstart=', '-p', String(pid)], { env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }, (e, out) => r(e ? null : String(out).replace(/\s+/g, ' ').trim())));
    if (!start || (d.procStart && start !== String(d.procStart).replace(/\s+/g, ' ').trim())) continue; // gone, or that pid is another process now
    process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 50; i++) { await new Promise((r) => setTimeout(r, 100)); try { process.kill(pid, 0); } catch { return { ok: true }; } }
    return { ok: false, output: '끝내라고 보냈지만 5초 안에 끝나지 않았습니다. 그 터미널에서 끝내 주세요.' };
  }
  return { ok: false, output: '이 세션을 실행 중인 터미널 프로세스를 찾지 못했습니다 (이미 끝났을 수 있음).' };
}

async function agentAction(action, id, profileId) {
  const h = awayP(profileId); if (h) return h.call('agentAction', [action, id, h.profile]);
  if (!['stop', 'rm', 'respawn'].includes(action)) throw new Error('bad action');
  // the daemon restarts now and then (after many rm in a row, an update): "the background service may be restarting. Try again in a moment"
  for (let i = 0; ; i++) {
    const r = await claude([action, id], { profile: profileId, launch: action === 'respawn' }), output = (r.stdout + r.stderr).trim();
    if (r.code === 0 || !/may be restarting/i.test(output)) return { ok: r.code === 0, output };
    if (i >= 3) return { ok: false, output: `백그라운드 서비스가 다시 시작되는 중이라 하지 못했습니다. 잠시 뒤 다시 해 주세요.\n(${output})` };
    await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
  }
}

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const PERMISSION_MODES = ['auto', 'acceptEdits', 'plan', 'manual', 'dontAsk', 'bypassPermissions'];
// Flags shared by `claude --bg` and the interactive fallback. Values are passed as argv (no shell), so the
// only thing to refuse is something that would parse as another flag.
// Claude Code's folder trust (its question on a folder's first run), as the profile's .claude.json keeps it (the default profile's
// sits beside ~/.claude): that folder, or with up one above it as Claude Code itself counts it
function trusts(dir, { profile: id = 'default', up = false } = {}) {
  const file = id === 'default' ? CLAUDE_JSON : path.join(profile(id).dir, '.claude.json');
  let p; try { p = JSON.parse(fs.readFileSync(file, 'utf8')).projects || {}; } catch { return false; }
  for (let d = path.resolve(dir); ; d = path.dirname(d)) { if ((p[d] || p[d.replace(/\\/g, '/')])?.hasTrustDialogAccepted) return true; if (!up || d === path.dirname(d)) return false; }
}
// the folder Claude Code would ask about before starting in dir (its repository, or dir itself), null when it is trusted. In a repository only an
// answer inside it counts, or its main folder's for a worktree: a trusted folder above does not reach into it
async function untrusted(dir) {
  if (!path.isAbsolute(dir || '') || !fs.existsSync(dir)) return null; // the start itself says so
  const at = fs.realpathSync(dir), out = await new Promise((res) => execFile('git', ['-C', at, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'], { env: env(), timeout: 4000, windowsHide: true }, (e, o) => res(e ? null : String(o).trim().split('\n'))));
  if (!out) return trusts(at, { up: true }) || trusts(dir, { up: true }) ? null : dir;
  const top = path.resolve(out[0]), main = path.dirname(path.resolve(out[1]));
  if (trusts(main) || trusts(dir)) return null;
  for (let d = at; ; d = path.dirname(d)) { if (trusts(d)) return null; if (d === top || d === path.dirname(d)) return main === top || path.basename(out[1]) !== '.git' ? top : main; }
}
function sessionFlags({ name, model, effort, permissionMode, agent, appendSystemPrompt, mcpConfig, allowedTools, disallowedTools, tools, strictMcp, addDirs } = {}) {
  const clean = (v) => { v = String(v || '').trim(); if (v.startsWith('-')) throw new Error(`bad value: ${v}`); return v; };
  const args = [];
  if (clean(name)) args.push('--name', clean(name));
  if (clean(model)) args.push('--model', clean(model));
  if (clean(effort)) { if (!EFFORTS.includes(effort)) throw new Error('bad effort'); args.push('--effort', effort); }
  if (clean(permissionMode)) { if (!PERMISSION_MODES.includes(permissionMode)) throw new Error('bad permission mode'); args.push('--permission-mode', permissionMode); }
  if (clean(agent)) args.push('--agent', clean(agent));
  // 협업 모드 (src/team.js): persona, the team's MCP server and its tools allowed without a prompt
  if (clean(appendSystemPrompt)) args.push('--append-system-prompt', clean(appendSystemPrompt));
  if (clean(mcpConfig)) args.push('--mcp-config', clean(mcpConfig));
  if (clean(allowedTools)) args.push('--allowedTools', clean(allowedTools));
  if (clean(tools)) args.push('--tools', clean(tools)); // 예약 「읽고 보고만」 (src/schedule.js): 이 도구들만 있다
  if (clean(disallowedTools)) args.push('--disallowedTools', clean(disallowedTools)); // 예약 「알아서 끝까지」: auto 여도 막는 명령
  if (strictMcp) args.push('--strict-mcp-config');
  for (const d of addDirs || []) { if (!path.isAbsolute(clean(d))) throw new Error(`bad dir: ${d}`); args.push('--add-dir', clean(d)); } // 업무 건 「문서 + 소스」: 문서 폴더에서 열고 소스도 읽게
  return args;
}

async function newSession(opts) {
  const h = awayP(opts.profile); if (h) return h.call('newSession', [{ ...opts, profile: h.profile }]);
  const { cwd, prompt } = opts;
  if (cwd && !fs.existsSync(cwd)) return { ok: false, output: `이 폴더가 없습니다 (${os.hostname().replace(/\.local$/, '')}): ${cwd}` }; // spawn would only say "claude ENOENT"
  const args = ['--bg', ...sessionFlags(opts)];
  if (prompt) args.push('--', prompt); // after --: list flags (--allowedTools, --mcp-config) would take it as one more value, and a prompt starting with - stays a prompt
  const r = await claude(args, { cwd, profile: opts.profile, launch: true });
  const output = (r.stdout + r.stderr).trim();
  if (r.code !== 0) return { ok: false, untrusted: /not trusted/i.test(output), output };
  const m = /backgrounded\s*·\s*([0-9a-f]{8})/.exec(output);
  return { ok: true, id: m?.[1], output };
}

module.exports = { untrusted, setConnections, linked, linkedCli,
  IS_WIN, HOME, PROJECTS, env, loginPath, findClaude, hasClaude, NO_CLAUDE, claude, profiles: listProfiles, launcher, encodeProject, parseFrontmatter, ingest, emptyStats,
  listSessions, listAgents, endSession, turnReader, sessionStats, fileStats, globalStats, readPins, setPinned, listProjects, transcript, tailTurns, searchTranscripts, findTranscript, streamLines, ingestTurn, readTailTitle, usage, gitInfo, account, listMemory, readMemory, copyMemory, carryMemory, writeMemory, deleteMemory, createMemory, MEMORY_TYPES,
  repoDiff, diffFiles, testSum, scanWorkspace, agentAction, newSession, sessionFlags, trusts, resumeInBackground, forkSession, sessionOpts, cliVersion, liveVersions, sdkLive, shellWaits, agentsCached, respawnAll, EFFORTS, PERMISSION_MODES, renameSession, setCredReader: (f) => { credReader = f; }, resetCli: () => { authCache = { at: 0, v: null }; cliVersionCache = { at: 0, v: null }; }, // after an install or a sign-in (setup.js)
  deleteTranscript, setCacheDir: (d) => { CACHE = d; }, setRemote: (a) => { away = a; }, setClaudeJson: (p) => { CLAUDE_JSON = p; }, setUsageFetcher: (f) => { usageFetcher = f || fetchUsage; Object.assign(own, { at: 0, body: null, fails: 0, retryAt: 0, inflight: null }); },
};
