'use strict';
// Antigravity CLI (agy) 대화 :: ~/.gemini/antigravity-cli 를 CCM 의 세션 · 대화 · 통계 모양으로 읽는다 (1단계: 보기만).
// 목록 · 폴더 · 상태는 agy 의 대화 색인 (conversation_summaries.db, SQLite), 대화는 brain/<id>/.system_generated/logs/transcript_full.jsonl
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), os = require('os'), url = require('url');
const { lockWatch, appended, clip, findBin } = require('./codex');

const HOME = process.env.AGY_HOME || path.join(os.homedir(), '.gemini', 'antigravity-cli');
const BRAIN = path.join(HOME, 'brain'), PRESENCE = path.join(HOME, 'presence'), INDEX = 'conversation_summaries.db';
// agy 실행 파일 :: 설치 자리를 먼저, 없으면 PATH (설치 스크립트는 ~/.local/bin)
let on = true; // codex.js 와 같음
const setOn = (v) => { on = v; }, bin = () => (on ? found() : null);
const found = () => findBin('agy', 'CCM_AGY_BIN', [path.join(os.homedir(), '.local', 'bin', 'agy'), '/opt/homebrew/bin/agy', '/usr/local/bin/agy']);
// 계정 한도 :: `agy usage --json` 의 묶음 (같은 한도를 나눠 쓰는 모델들) 별 남은 비율 → 사용률. 앱이 한도 띠에 1분마다 부른다
function usage() {
  const exe = bin();
  if (!exe) return Promise.resolve(null);
  return new Promise((res) => require('child_process').execFile(exe, ['usage', '--json'], { timeout: 20000 }, (_e, out) => {
    try {
      const groups = JSON.parse(out).command.data.groups;
      res({ at: new Date().toISOString(), windows: groups.flatMap((g) => g.buckets.map((b) => ({ name: g.name, window: b.window, pct: Math.round((1 - b.remaining_fraction) * 100), resetsAt: b.reset_time || null }))) });
    } catch { res(null); }
  }));
}
const isAgy = (file) => !!file && path.resolve(file).startsWith(BRAIN + path.sep);
const liveIds = lockWatch(PRESENCE); // 실행 중인 agy 는 대화마다 presence/<id>.lock 을 열어 둔다

// 색인 :: agy 가 켜져 있으면 WAL 까지 (mode=ro). 꺼져 있으면 -shm 이 없어 ro 로 못 여니 immutable 로 (그때는 WAL 이 비어 있음)
function summaries() {
  let sqlite; try { sqlite = require('node:sqlite'); } catch { return []; } // node:sqlite 가 없는 node (원격 PC) :: agy 는 안 보임
  const href = url.pathToFileURL(path.join(HOME, INDEX)).href;
  for (const q of ['mode=ro', 'mode=ro&immutable=1']) {
    let db;
    try {
      db = new sqlite.DatabaseSync(`${href}?${q}`, { readOnly: true });
      return db.prepare(`select conversation_id id, title, preview, workspace_uris ws, status, not_fully_idle busy, parent_conversation_id parent
        from conversation_summaries`).all();
    } catch { /* 다음 방법 · 색인 없음 */ } finally { try { db?.close(); } catch { /* 안 열림 */ } }
  }
  return [];
}
const dirOf = (ws) => { try { const u = JSON.parse(ws || '[]')[0]; return u ? url.fileURLToPath(u) : null; } catch { return null; } };
// 대화의 폴더 :: 색인에는 headless (-p) 대화만 적힌다. TUI 대화는 agy 가 실행마다 남기는 log/cli-*.log 의 작업 폴더와
// 그 실행이 만들거나 이어간 대화 id 로 잇고, 로그가 없어진 것은 cache/last_conversations.json (폴더마다 마지막 대화) 으로
const LOGS = new Map(); // file → { size, offset, dir, ids }
async function logDirs() {
  const dir = path.join(HOME, 'log'), out = new Map();
  for (const f of (await fsp.readdir(dir).catch(() => [])).filter((n) => /^cli-.*\.log$/.test(n))) {
    const file = path.join(dir, f), st = await fsp.stat(file).catch(() => null);
    if (!st) continue;
    let c = LOGS.get(file);
    if (!c || st.size < c.offset) c = { offset: 0, dir: null, ids: new Set() };
    if (st.size > c.offset) { // 실행 중인 agy 의 로그는 덧붙은 부분만
      const { text, next } = await appended(file, c.offset, st.size);
      c.dir ||= text.match(/Initializing CLI store manager for workspace (.+)$/m)?.[1] || null;
      for (const m of text.matchAll(/conversation ([0-9a-f-]{36})/g)) c.ids.add(m[1]);
      c.offset = next; LOGS.set(file, c);
    }
    if (c.dir) for (const id of c.ids) out.set(id, c.dir);
  }
  try { for (const [d, id] of Object.entries(JSON.parse(await fsp.readFile(path.join(HOME, 'cache', 'last_conversations.json'), 'utf8')))) if (!out.has(id)) out.set(id, d); } catch { /* 없음 */ }
  return out;
}
// agy 가 사용자 글을 싸는 틀 (<USER_REQUEST> · 시각 같은 덧붙임) 을 벗긴다
const request = (c) => { const t = String(c || ''); return (t.match(/<USER_REQUEST>\n?([^]*?)\n?<\/USER_REQUEST>/)?.[1] ?? t).trim(); };

// ---------- 목록 ----------
async function logOf(id) {
  for (const f of ['transcript_full.jsonl', 'transcript.jsonl']) { // full :: 자르지 않은 쪽 (없던 버전 대비 짧은 쪽도)
    const file = path.join(BRAIN, id, '.system_generated', 'logs', f), st = await fsp.stat(file).catch(() => null);
    if (st) return { file, st };
  }
  return null;
}
// 바뀐 파일만, 덧붙은 부분만 읽는다 (Codex 와 같이)
const INFO = new Map(); // file → { size, mtime, offset, info }
async function fileInfo(file, st) {
  let c = INFO.get(file);
  if (c && c.size === st.size && c.mtime === st.mtimeMs) return c.info;
  if (!c || st.size < c.offset) c = { offset: 0, info: { prompts: 0, lastPrompt: null, model: null, lastReply: null, lastTs: null } };
  const { text, next } = await appended(file, c.offset, st.size), i = c.info;
  for (const l of text.split('\n')) {
    let d; try { d = JSON.parse(l); } catch { continue; }
    if (d.created_at) i.lastTs = d.created_at;
    if (d.type === 'USER_INPUT' && d.source === 'USER_EXPLICIT') { const t = request(d.content); if (t) { i.prompts++; i.lastPrompt = t; } }
    else if (d.type === 'PLANNER_RESPONSE') { i.model = d.model || i.model; if (d.content) i.lastReply = String(d.content).slice(0, 400); }
  }
  INFO.set(file, { ...c, offset: next, size: st.size, mtime: st.mtimeMs });
  return i;
}
async function listSessions() {
  if (!on) return [];
  const [rows, live, dirs] = await Promise.all([summaries(), liveIds(), logDirs()]);
  const out = await Promise.all(rows.filter((r) => r.id && !r.parent).map(async (r) => { // parent :: agy 가 띄운 하위 에이전트
    try {
      const log = await logOf(r.id);
      if (!log) return null; // 아직 아무것도 쓰지 않은 대화
      const { file, st } = log, i = await fileInfo(file, st), cwd = dirOf(r.ws) || dirs.get(r.id) || null, on = live.has(r.id);
      return {
        sessionId: r.id, short: r.id.slice(0, 8), provider: 'agy', profile: 'agy', kind: 'agy', live: on, pid: live.get(r.id) || null,
        status: on ? (r.status === 'CASCADE_RUN_STATUS_RUNNING' || Number(r.busy) ? 'busy' : 'idle') : null, lastReply: i.lastReply,
        file, size: st.size, mtime: st.mtimeMs, cwd, launchDir: cwd, projectDir: cwd ? cwd.replace(/[^A-Za-z0-9]/g, '-') : null,
        gitBranch: null, lastModel: i.model, lastTs: i.lastTs, version: null,
        prompts: i.prompts, firstPrompt: r.preview || null, lastPrompt: i.lastPrompt,
        name: r.title || String(r.preview || '').slice(0, 60) || r.id.slice(0, 8),
        lastActivity: Date.parse(i.lastTs) || st.mtimeMs,
      };
    } catch { return null; }
  }));
  return out.filter(Boolean);
}
const find = async (sessionId) => (/^[0-9a-f-]{36}$/.test(String(sessionId)) && (await logOf(sessionId))?.file) || null;

// ---------- 대화 (data.js ingestTurn 과 같은 차례 모양) ----------
// 도구 결과는 따로 이름 없이 뒤 단계로 온다 (MODEL 이 쓴 그 밖의 단계). 맨 앞의 시각 두 줄은 뺀다
function ingestTurn(line, turns) {
  let d; try { d = JSON.parse(line); } catch { return; }
  const base = { ts: d.created_at, uuid: `agy-${d.step_index}` };
  if (d.type === 'USER_INPUT') { const t = d.source === 'USER_EXPLICIT' && request(d.content); if (t) turns.push({ ...base, role: 'user', text: clip(t, 6000) }); return; }
  if (d.type === 'PLANNER_RESPONSE') {
    if (d.content) turns.push({ ...base, role: 'assistant', model: d.model, text: clip(String(d.content), 8000) });
    (d.tool_calls || []).forEach((c, k) => turns.push({ ...base, uuid: `${base.uuid}-${k}`, role: 'tool', name: c.name, text: clip(JSON.stringify(c.args ?? {}), 400) }));
    return;
  }
  if (d.source === 'MODEL' && d.content) turns.push({ ...base, role: 'result', text: clip(String(d.content).replace(/^(Created|Completed) At: .*\n/gm, ''), 2000) });
}

// ---------- 통계 (data.js emptyStats 모양에 더한다) ----------
// 응답 단계마다 그 단계의 토큰. Gemini 의 input_tokens 는 캐시 읽기를 빼고 센다 (CCM 모양 그대로)
function ingest(line, s, addUsage, bucket, localDay) {
  let d; try { d = JSON.parse(line); } catch { return; }
  const ts = d.created_at;
  if (ts) {
    if (!s.firstTs || ts < s.firstTs) s.firstTs = ts;
    if (!s.lastTs || ts > s.lastTs) s.lastTs = ts;
  }
  if (d.type === 'USER_INPUT') { if (d.source === 'USER_EXPLICIT' && request(d.content)) s.userMessages++; return; }
  if (d.type !== 'PLANNER_RESPONSE') return;
  const model = d.model || '?', calls = d.tool_calls || [], day = ts && localDay(ts);
  s.assistantMessages++; s.models[model] = (s.models[model] || 0) + 1;
  for (const c of calls) { s.toolCalls++; s.tools[c.name] = (s.tools[c.name] || 0) + 1; }
  const u = { input_tokens: d.input_tokens || 0, cache_read_input_tokens: d.cache_read_tokens || 0, output_tokens: d.output_tokens || 0 };
  s.tokens.input += u.input_tokens; s.tokens.cacheRead += u.cache_read_input_tokens; s.tokens.output += u.output_tokens;
  addUsage(s.byModel[model] ||= bucket(), u, calls.length);
  if (day) addUsage(s.days[day] ||= bucket(), u, calls.length);
}

// 목록을 다시 읽을 때 :: 색인 (SQLite WAL) 에 덧쓰는 것은 실행 중에는 파일 알림이 오지 않는다. agy 가 상태가 바뀔 때마다
// 통째로 바꿔 넣는 jetbox_summaries_proto.pb (작업 시작 · 끝) 와 색인 자체로. -shm 은 뺀다: 목록을 읽기만 해도 바뀌어 읽기 → 알림 → 읽기가 끝없이 돌았다 (12/24)
const changed = (n) => /^(conversation_summaries\.db(?!-shm)|jetbox_summaries_proto\.pb)/.test(n || '');
// agy's folder trust: the folders it was told to trust (settings.json trustedWorkspaces, written by agy on 「Yes, I trust this folder」)
function trusts(dir) { try { return (JSON.parse(fs.readFileSync(path.join(HOME, 'settings.json'), 'utf8')).trustedWorkspaces || []).includes(path.resolve(dir)); } catch { return false; } }
module.exports = { HOME, PRESENCE, INDEX, bin, found, setOn, usage, changed, isAgy, owns: isAgy, listSessions, find, ingestTurn, ingest, trusts };
