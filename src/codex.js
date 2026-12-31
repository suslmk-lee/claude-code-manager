'use strict';
// Codex CLI 세션 :: ~/.codex/sessions/YYYY/MM/DD/rollout-<시각>-<id>.jsonl[.zst] 를 CCM 의 세션 · 대화 · 통계 모양으로 읽는다.
// 2단계 :: 터미널 탭에서 codex · codex resume 실행 (main.js openPty), 실행 중 표시 (liveIds)
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), os = require('os'), zlib = require('zlib');
const { execFile, spawnSync } = require('child_process'), { pipeline } = require('stream/promises');

const HOME = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const SESSIONS = path.join(HOME, 'sessions');
const isCodex = (file) => !!file && path.resolve(file).startsWith(SESSIONS + path.sep);

// Streams complete lines from `start`; resolves with the byte offset just past the last complete line.
async function streamLines(file, start, onLine) {
  if (file.endsWith('.json')) { // 연결한 AI (src/ccmsession.js) :: 대화가 JSON 한 덩이로 통째 다시 쓰인다 → 통째로 (읽는 쪽이 이미 낸 것을 거름)
    const text = await fsp.readFile(file, 'utf8'); if (text) onLine(text); return Buffer.byteLength(text);
  }
  if (file.endsWith('.zst')) { // 오래된 세션은 Codex 가 zstd 로 묶어 둔다 (rollout-….jsonl.zst) :: 다시 쓰이지 않으니 처음부터 한 번 (offset = 묶인 파일 크기). 조금씩 풀어 줄마다: 통째로 풀면 크기의 3배를 쓰고, 512MB 가 넘으면 글자열이 되지 못함
    if (start) return (await fsp.stat(file)).size;
    let parts = []; // the pieces of a line cut between chunks
    await pipeline(fs.createReadStream(file), zlib.createZstdDecompress(), async (chunks) => {
      for await (const chunk of chunks) {
        let from = 0;
        for (let idx = chunk.indexOf(10); idx !== -1; idx = chunk.indexOf(10, from)) { parts.push(chunk.subarray(from, idx)); onLine(Buffer.concat(parts).toString('utf8')); parts = []; from = idx + 1; }
        if (from < chunk.length) parts.push(chunk.subarray(from));
      }
    });
    if (parts.length) onLine(Buffer.concat(parts).toString('utf8'));
    return (await fsp.stat(file)).size;
  }
  let buf = Buffer.allocUnsafeSlow(256 * 1024), have = 0, pos = start, consumed = start; // one buffer, used again: a new one per chunk left hundreds of MB behind on a 377MB transcript (12/24)
  const fh = await fsp.open(file, 'r');
  try {
    for (;;) {
      if (have === buf.length) { const big = Buffer.allocUnsafeSlow(have * 2); buf.copy(big); buf = big; } // a line longer than the buffer
      const { bytesRead } = await fh.read(buf, have, buf.length - have, pos);
      if (!bytesRead) return consumed;
      const end = have + bytesRead, seen = buf.subarray(0, end);
      pos += bytesRead;
      let from = 0;
      for (let idx = seen.indexOf(10, have); idx !== -1; idx = seen.indexOf(10, from)) { onLine(seen.toString('utf8', from, idx)); from = idx + 1; }
      consumed += from;
      buf.copy(buf, 0, from, end); have = end - from;
    }
  } finally { await fh.close(); }
}

async function walk(dir, out = []) {
  for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) await walk(f, out);
    else if (/^rollout-.*\.jsonl(\.zst)?$/.test(e.name)) out.push(f);
  }
  return out;
}

// Codex 가 사용자 차례에 끼워 넣는 글 (환경 · AGENTS.md · 이미지 틀) :: 사용자가 쓴 글이 아니다
const INJECTED = /^\s*(<environment_context>|<user_instructions>|<\/?image>|# AGENTS\.md instructions)/;
function userText(content = []) {
  const text = content.filter((c) => c.type === 'input_text' && c.text && !INJECTED.test(c.text)).map((c) => c.text).join('\n').trim();
  return { text, images: content.filter((c) => c.type === 'input_image').length };
}
const outText = (o) => typeof o === 'string' ? o : Array.isArray(o) ? o.map((c) => c.text || '').join('\n') : JSON.stringify(o ?? '');

// CLI 실행 파일 찾기 :: 흔한 설치 자리를 먼저 보고, 없으면 PATH (앱을 켤 때 로그인 셸의 것을 더해 둔다 :: data.loginPath). Windows 는 이름에 .exe · .cmd 가 붙고
// (설치 프로그램 · npm 전역) 자리가 달라 따로 보고, 마지막으로 PATH 를 훑는다 (agy.js 도 이걸 쓴다)
function findBin(name, envVar, posix, win = []) {
  if (process.env[envVar] && fs.existsSync(process.env[envVar])) return process.env[envVar];
  if (process.platform !== 'win32') return [...posix, ...(process.env.PATH || '').split(':').filter(Boolean).map((d) => path.join(d, name))].find((f) => fs.existsSync(f)) || null;
  const dirs = [...win, path.join(os.homedir(), '.local', 'bin'), process.env.APPDATA && path.join(process.env.APPDATA, 'npm'), ...(process.env.PATH || '').split(path.delimiter)].filter(Boolean);
  for (const ext of ['.exe', '.cmd']) for (const d of dirs) { const f = path.join(d, name + ext); if (fs.existsSync(f)) return f; } // .exe 먼저: .cmd 는 셸을 거쳐야 실행된다
  return null;
}
let on = true; // 설정 › AI 연결 에서 끄면 프로그램도 대화도 없는 것으로 (main.js useBuiltins)
const setOn = (v) => { on = v; }, bin = () => (on ? found() : null);
const found = () => findBin('codex', 'CCM_CODEX_BIN', [path.join(os.homedir(), '.local', 'bin', 'codex'), '/opt/homebrew/bin/codex', '/usr/local/bin/codex', path.join(os.homedir(), '.npm-global', 'bin', 'codex')],
  [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin')]); // Windows 설치 프로그램 자리

// 실행 중 :: Codex 는 쓰는 중인 대화마다 thread-writer-locks/<id>.lock 을 열어 둔다 (agy 는 presence/<id>.lock, src/agy.js).
// 파일이 남아 있을 수 있어 lsof (Windows 는 winproc.js) 로 열린 것만 (2초 캐시) → Map<세션 id, 잠금을 연 pid> (ccm-send 가 이 pid 로 어느 탭의 codex 인지 찾는다)
const LOCKS = path.join(HOME, 'thread-writer-locks');
function lockWatch(dir) {
  let at = 0, key0 = '', map = new Map(), run = null; // run :: 도는 중인 조회 (동시에 불려도 lsof 는 한 번, 모두 그 결과를 기다림)
  return async () => {
    const locks = (await fsp.readdir(dir).catch(() => [])).filter((f) => /^[0-9a-f-]{36}\.lock$/.test(f)), key = locks.join();
    if (Date.now() - at < 2000 && key === key0) return map; // 잠금이 새로 생기거나 사라졌으면 바로 다시 본다
    if (run?.key === key) return run.p;
    const p = (!locks.length ? Promise.resolve(new Map()) : process.platform === 'win32' ? require('./winproc').holders(dir) : new Promise((res) => execFile('lsof', ['-w', '-Fpn', '+d', dir], (_e, out) => { // exit 1 = 열린 것 일부만: 결과는 그대로
      const m = new Map(); let pid = 0;
      for (const l of String(out || '').split('\n')) { if (l[0] === 'p') pid = Number(l.slice(1)); const id = l.match(/^n.*\/([0-9a-f-]{36})\.lock$/)?.[1]; if (id && !m.has(id)) m.set(id, pid); }
      res(m);
    }))).then((m) => { if (run?.p === p) { map = m; key0 = key; at = Date.now(); run = null; } return m; });
    run = { key, p };
    return p;
  };
}
const liveIds = lockWatch(LOCKS);

// 새 세션 창의 모델 목록 :: Codex 가 받아 둔 목록 (~/.codex/models_cache.json) 중 선택지에 보이는 것 (visibility list)
async function models() {
  try { return (JSON.parse(await fsp.readFile(path.join(HOME, 'models_cache.json'), 'utf8')).models || []).filter((m) => m.slug && m.visibility !== 'hide').map((m) => ({ value: m.slug, text: m.display_name || m.slug })); } catch { return []; }
}

// ---------- 목록 ----------
async function threadNames() {
  const names = new Map();
  for (const l of (await fsp.readFile(path.join(HOME, 'session_index.jsonl'), 'utf8').catch(() => '')).split('\n')) {
    try { const d = JSON.parse(l); if (d.id && d.thread_name) names.set(d.id, d.thread_name); } catch { /* 빈 줄 */ }
  }
  return names;
}
// 바뀐 파일만, 쓰는 중인 .jsonl 은 덧붙은 부분만 읽는다 (Codex 가 일하는 동안 목록이 자주 다시 불림)
const INFO = new Map(); // file → { size, mtime, offset, info }
async function appended(file, from, to) {
  const fh = await fsp.open(file, 'r');
  try { const b = Buffer.alloc(to - from); await fh.read(b, 0, b.length, from); const end = b.lastIndexOf(10) + 1; return { text: b.subarray(0, end).toString('utf8'), next: from + end }; } finally { await fh.close(); }
}
let turn = Promise.resolve();
const fileInfo = (file, st) => (turn = turn.catch(() => {}).then(() => readInfo(file, st))); // 한 파일씩 :: 켤 때 모두 한꺼번에 읽으면 전체 크기의 3배를 쓰고, 목록이 겹쳐 불리면 덧붙은 부분을 두 번 셈
async function readInfo(file, st) {
  let c = INFO.get(file);
  if (c && c.size === st.size && c.mtime === st.mtimeMs) return c.info;
  if (!c || file.endsWith('.zst') || st.size <= c.offset) c = { offset: 0, info: { id: null, cwd: null, branch: null, model: null, firstPrompt: null, lastPrompt: null, prompts: 0, lastTs: null, version: null, busy: false, lastReply: null, ctx: null, ctxWin: null, limits: null } };
  const info = c.info;
  const line = (l) => {
    let d; try { d = JSON.parse(l); } catch { return; }
    const p = d.payload || {};
    if (d.type === 'event_msg' && p.type === 'token_count') { // 컨텍스트 · 계정 한도 (Codex /status 와 같은 값)
      if (p.info?.last_token_usage) { info.ctx = p.info.last_token_usage.total_tokens || null; info.ctxWin = p.info.model_context_window || info.ctxWin; }
      if (p.rate_limits) info.limits = { primary: p.rate_limits.primary || null, secondary: p.rate_limits.secondary || null, plan: p.rate_limits.plan_type || null, at: d.timestamp };
    } else if (d.type === 'event_msg' && p.type === 'task_started') info.busy = true; // 작업 중 :: 시작했고 아직 끝나지 않은 차례
    else if (d.type === 'event_msg' && (p.type === 'task_complete' || p.type === 'turn_aborted')) { info.busy = false; if (p.last_agent_message) info.lastReply = String(p.last_agent_message).slice(0, 400); }
    if (d.timestamp) info.lastTs = d.timestamp;
    if (d.type === 'session_meta') Object.assign(info, { id: p.id || p.session_id, cwd: p.cwd, branch: p.git?.branch || null, version: p.cli_version || null, sub: !!p.source?.subagent });
    else if (d.type === 'turn_context' && p.model) info.model = p.model;
    else if (d.type === 'response_item' && p.type === 'message' && p.role === 'user') {
      const { text } = userText(p.content);
      if (text) { info.prompts++; info.firstPrompt ||= text; info.lastPrompt = text; }
    }
  };
  INFO.delete(file); // 읽다 실패하면 다음에 처음부터 (반만 센 값에 이어 세지 않게)
  c.offset = await streamLines(file, c.offset, line);
  INFO.set(file, { ...c, size: st.size, mtime: st.mtimeMs });
  return info;
}
async function listSessions() {
  if (!on) return [];
  const [files, names, live] = await Promise.all([walk(SESSIONS), threadNames(), liveIds()]);
  const out = await Promise.all(files.map(async (file) => {
    try {
      const st = await fsp.stat(file), i = await fileInfo(file, st);
      const sessionId = i.id || path.basename(file).match(/([0-9a-f-]{36})\.jsonl/)?.[1];
      if (!sessionId || i.sub) return null; // Codex 가 띄운 하위 에이전트 (검토 guardian 등) :: 사용자 세션이 아니다
      return {
        sessionId, short: sessionId.slice(0, 8), provider: 'codex', profile: 'codex', kind: 'codex', live: live.has(sessionId), pid: live.get(sessionId) || null,
        status: live.has(sessionId) ? (i.busy ? 'busy' : 'idle') : null, lastReply: i.lastReply,
        lastContext: i.ctx, ctxWindow: i.ctxWin, codexLimits: i.limits,
        file, size: st.size, mtime: st.mtimeMs, cwd: i.cwd, launchDir: i.cwd, projectDir: i.cwd ? i.cwd.replace(/[^A-Za-z0-9]/g, '-') : null,
        gitBranch: i.branch, lastModel: i.model, lastTs: i.lastTs, version: i.version,
        prompts: i.prompts, firstPrompt: i.firstPrompt, lastPrompt: i.lastPrompt,
        name: names.get(sessionId) || (i.firstPrompt || '').slice(0, 60) || sessionId.slice(0, 8),
        lastActivity: Date.parse(i.lastTs) || st.mtimeMs,
      };
    } catch { return null; }
  }));
  return out.filter(Boolean);
}
async function find(sessionId) {
  return (await walk(SESSIONS)).find((f) => f.includes(sessionId)) || null;
}

// ---------- 대화 (data.js ingestTurn 과 같은 차례 모양) ----------
const clip = (t, n) => t.length > n ? t.slice(0, n) + `\n… (${t.length - n}자 생략)` : t;
function ingestTurn(line, turns, ctx = {}) {
  let d; try { d = JSON.parse(line); } catch { return; }
  const p = d.payload || {}, base = { ts: d.timestamp, uuid: p.id };
  if (d.type === 'turn_context') { ctx.model = p.model; return; }
  if (d.type === 'event_msg' && p.type === 'task_complete' && p.duration_ms) { turns.push({ ...base, role: 'meta', kind: 'duration', ms: p.duration_ms, text: '' }); return; }
  if (d.type !== 'response_item') return;
  if (p.type === 'message' && p.role === 'user') {
    const { text, images } = userText(p.content);
    if (text || images) turns.push({ ...base, role: 'user', text: clip(text, 6000), ...(images ? { images } : {}) });
  } else if (p.type === 'message' && p.role === 'assistant') {
    const text = (p.content || []).map((c) => c.text || '').join('\n').trim();
    if (text) turns.push({ ...base, role: 'assistant', model: ctx.model, text: clip(text, 8000) });
  } else if (p.type === 'custom_tool_call' || p.type === 'function_call') {
    turns.push({ ...base, role: 'tool', name: p.name, text: clip(String(p.input ?? p.arguments ?? ''), 400) });
  } else if (p.type === 'custom_tool_call_output' || p.type === 'function_call_output') {
    turns.push({ ...base, role: 'result', text: clip(outText(p.output), 2000) });
  } else if (p.type === 'web_search_call') {
    turns.push({ ...base, role: 'tool', name: 'web_search', text: clip(String(p.action?.query || ''), 400) });
  }
}

// ---------- 통계 (data.js emptyStats 모양에 더한다) ----------
// 토큰 :: token_count 의 누적값 (total_token_usage) 차이 :: 같은 값이 두 번 오는 기록도 한 번만 센다
function ingest(line, s, addUsage, bucket, localDay) {
  let d; try { d = JSON.parse(line); } catch { return; }
  const p = d.payload || {};
  if (d.timestamp) {
    if (!s.firstTs || d.timestamp < s.firstTs) s.firstTs = d.timestamp;
    if (!s.lastTs || d.timestamp > s.lastTs) s.lastTs = d.timestamp;
  }
  if (d.type === 'session_meta') { s.cwd = p.cwd || s.cwd; s.gitBranch = p.git?.branch || s.gitBranch; if (p.cli_version) s.versions[p.cli_version] = (s.versions[p.cli_version] || 0) + 1; return; }
  if (d.type === 'turn_context') { s.codexModel = p.model || s.codexModel; if (p.effort) s.efforts[p.effort] = (s.efforts[p.effort] || 0) + 1; return; }
  const model = s.codexModel || '?';
  if (d.type === 'response_item') {
    if (p.type === 'message' && p.role === 'user' && userText(p.content).text) s.userMessages++;
    else if (p.type === 'message' && p.role === 'assistant') { s.assistantMessages++; s.models[model] = (s.models[model] || 0) + 1; }
    else if (/^(custom_tool_call|function_call|web_search_call)$/.test(p.type)) {
      const name = p.name || 'web_search';
      s.toolCalls++; s.tools[name] = (s.tools[name] || 0) + 1;
      s.byModel[model] ||= bucket(); s.byModel[model].tools++;
      const day = d.timestamp && localDay(d.timestamp);
      if (day) (s.days[day] ||= bucket()).tools++;
    }
    return;
  }
  const t = d.type === 'event_msg' && p.type === 'token_count' && p.info?.total_token_usage;
  if (!t) return;
  const prev = s.codexTotal || {}, k = (n) => Math.max(0, (t[n] || 0) - (prev[n] || 0));
  if ((t.total_tokens || 0) < (prev.total_tokens || 0)) s.codexTotal = {}; // 처음부터 다시 센 기록
  const delta = s.codexTotal === prev ? { in: k('input_tokens'), cached: k('cached_input_tokens'), out: k('output_tokens'), think: k('reasoning_output_tokens') }
    : { in: t.input_tokens || 0, cached: t.cached_input_tokens || 0, out: t.output_tokens || 0, think: t.reasoning_output_tokens || 0 };
  s.codexTotal = t;
  if (!delta.in && !delta.out) return;
  // OpenAI 의 input_tokens 는 캐시 읽기를 포함한다 :: CCM 모양 (input · cacheRead 따로) 으로 나눈다
  const u = { input_tokens: Math.max(0, delta.in - delta.cached), cache_read_input_tokens: delta.cached, output_tokens: delta.out };
  s.tokens.input += u.input_tokens; s.tokens.cacheRead += delta.cached; s.tokens.output += delta.out; s.tokens.thinking += delta.think;
  addUsage(s.byModel[model] ||= bucket(), u, 0);
  const day = d.timestamp && localDay(d.timestamp);
  if (day) addUsage(s.days[day] ||= bucket(), u, 0);
}

// 계정 창 :: 로그인 파일 (auth.json) 의 id_token 에서 이메일 · 요금제만 꺼낸다. 토큰은 내보내지 않음
function account() {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(HOME, 'auth.json'), 'utf8')), t = a.tokens?.id_token;
    if (!t) return a.OPENAI_API_KEY ? { apiKey: true } : null;
    const c = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8'));
    return { email: c.email || null, plan: c['https://api.openai.com/auth']?.chatgpt_plan_type || null };
  } catch { return null; } // not logged in (no file) or a file this version doesn't know
}

// Codex 0.179 shows its model skill names only (feature omit_skill_descriptions, on by default): a Codex tab never learned that
// ccm-browser is the pane beside it, and used it only when told by name. CCM's Codex tabs turn it off — only where that
// feature exists (codex features list, once per binary): an unknown feature stops codex from starting
const descSeen = new Map(); // bin → [mtime, args]
function skillDescArgs() {
  const b = bin(), m = b && fs.statSync(b, { throwIfNoEntry: false })?.mtimeMs;
  if (!m) return [];
  if (descSeen.get(b)?.[0] !== m) {
    const r = spawnSync(b, ['features', 'list'], { encoding: 'utf8', timeout: 8000, shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(b) });
    descSeen.set(b, [m, /^omit_skill_descriptions\s+\S+\s+true\b/m.test(r.stdout || '') ? ['-c', 'features.omit_skill_descriptions=false'] : []]);
  }
  return descSeen.get(b)[1];
}
// 폴더 신뢰 :: Claude Code 가 신뢰한 폴더 (main.js 가 확인) 면 Codex 의 「Trust this folder?」를 이번 실행에만 답해 둔다 — config.toml 은 안 쓴다.
// 이미 그 파일에 이 폴더의 답 (trusted · untrusted) 이 있으면 그대로 둔다. .cmd 는 따옴표가 cmd.exe 에서 깨질 수 있어 뺀다 (Codex 가 묻는다)
function trustArgs(cwd, { exe = bin(), home = HOME } = {}) {
  if (!cwd || /\.(cmd|bat)$/i.test(exe || '')) return [];
  let dir, cfg = ''; try { dir = fs.realpathSync(cwd); } catch { return []; }
  try { cfg = fs.readFileSync(path.join(home, 'config.toml'), 'utf8'); } catch { /* 없으면 답도 없다 */ }
  return [cwd, dir].some((d) => cfg.includes(JSON.stringify(d)) || cfg.includes(`'${d}'`)) ? [] : ['-c', `projects={${JSON.stringify(dir)}={trust_level="trusted"}}`];
}
// 완전 삭제 :: 그 CLI 자신의 명령으로 (codex delete · agy conversations clean), 기록과 색인을 함께 지운다. 켜져 있는 대화는 지우지 않는다
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function remove(sessionId, { exe = bin(), args = ['delete', '--force'], list = listSessions, label = 'Codex' } = {}) {
  if (!UUID.test(sessionId)) throw new Error('bad id'); // never an option of the command
  if (!exe) throw new Error(`이 PC 에 ${label} CLI 가 없습니다.`);
  if ((await list()).find((s) => s.sessionId === sessionId)?.live) throw new Error(`실행 중인 ${label} 세션입니다. 끝낸 뒤 삭제하세요.`);
  const cmd = /\.cmd$/i.test(exe); // Windows: a .cmd runs only through the shell
  await new Promise((res, rej) => require('child_process').execFile(cmd ? `"${exe}"` : exe, [...args, sessionId], { timeout: 30000, shell: cmd }, (e, out, err) => (e ? rej(new Error(`${label} 삭제 실패: ${String(err || out || e.message).trim().slice(-300)}`)) : res())));
  return true;
}
module.exports = { HOME, SESSIONS, LOCKS, remove, bin, found, setOn, findBin, skillDescArgs, trustArgs, models, account, isCodex, owns: isCodex, streamLines, listSessions, find, ingestTurn, ingest, userText, lockWatch, appended, clip };
