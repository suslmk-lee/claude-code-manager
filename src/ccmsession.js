'use strict';
// 연결한 AI (kind cli) 의 대화 :: 표준 기록 형식 ccm-session-1 (docs/ai-connection-standard.md) — <home>/sessions/<id>.json 과 run/<id>.json 을
// CCM 의 세션 · 대화 · 통계 모양으로 읽는다. 대화 하나가 JSON 한 덩이이고 단계마다 통째로 다시 쓰인다:
// 줄 단위로 읽지 않고 (codex.js streamLines 가 통째로 넘김), 차례는 ctx.n 뒤의 메시지만 더한다. 꾸러미 하나에 make(꾸러미) 하나
const fsp = require('fs/promises'), path = require('path'), os = require('os');
const { findBin, clip } = require('./codex');

const ID = /^\d{8}-\d{6}\.\d{3}$/; // 20261222-151738.385 (시작 시각)
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const short = (id) => id.replace(/\D/g, '').slice(-8); // 앞 8자는 날짜라 하루의 세션이 모두 같아진다

function make(conn) {
const HOME = path.join(os.homedir(), conn.home.replace(/^~\//, '')), SESSIONS = path.join(HOME, 'sessions'), KEY = conn.id;
const bin = () => findBin(conn.bin, '', [path.join(os.homedir(), '.local', 'bin', conn.bin), `/opt/homebrew/bin/${conn.bin}`, `/usr/local/bin/${conn.bin}`]);
const owns = (file) => !!file && path.dirname(path.resolve(file)) === SESSIONS && file.endsWith('.json');

// 실행 중 :: run/<id>.json = { pid, dir, state: busy | idle | ask } — 상태가 바뀔 때마다 rename 으로 바꿔 쓰고 끝날 때 지운다.
// SIGKILL 이면 남으므로 pid 가 살아 있는지도 본다. 새 대화의 첫 요청이 도는 동안은 run 파일만 있고 세션 파일은 아직 없다
const RUN = path.join(HOME, 'run');
async function running() {
  const out = new Map(); // id → { pid, dir, state }
  for (const n of (await fsp.readdir(RUN).catch(() => [])).filter((x) => x.endsWith('.json') && ID.test(x.slice(0, -5)))) {
    try { const r = JSON.parse(await fsp.readFile(path.join(RUN, n), 'utf8')); if (Number(r.pid) > 0 && alive(Number(r.pid))) out.set(n.slice(0, -5), { pid: Number(r.pid), dir: r.dir || null, state: r.state || 'idle' }); } catch { /* 바꿔 쓰는 중 · 지워짐 */ }
  }
  return out;
}
const CACHE = new Map(); // file → { size, mtime, info }
async function read(file) {
  const st = await fsp.stat(file), c = CACHE.get(file);
  if (c && c.size === st.size && c.mtime === st.mtimeMs) return c.info;
  const d = JSON.parse(await fsp.readFile(file, 'utf8')), msgs = d.messages || [];
  const users = msgs.filter((m) => m.role === 'user' && m.content), reply = [...msgs].reverse().find((m) => m.role === 'assistant' && m.content);
  const info = { id: d.id, dir: d.dir || null, model: d.model || null, updated: d.updated || null, prompts: users.length,
    first: users[0]?.content || null, last: users.at(-1)?.content || null, reply: reply ? String(reply.content).slice(0, 400) : null, size: st.size, mtime: st.mtimeMs };
  CACHE.set(file, { size: st.size, mtime: st.mtimeMs, info });
  return info;
}
async function listSessions() {
  const names = (await fsp.readdir(SESSIONS).catch(() => [])).filter((n) => ID.test(n.slice(0, -5)) && n.endsWith('.json'));
  const all = (await Promise.all(names.map((n) => read(path.join(SESSIONS, n)).catch(() => null)))).filter((i) => i && ID.test(i.id || ''));
  const on = await running();
  return all.map((i) => ({
    sessionId: i.id, short: short(i.id), provider: KEY, profile: KEY, kind: KEY, live: on.has(i.id), pid: on.get(i.id)?.pid || null,
    status: on.has(i.id) ? (on.get(i.id).state === 'busy' ? 'busy' : 'idle') : null, state: on.get(i.id)?.state === 'ask' ? 'blocked' : undefined, lastReply: i.reply, // ask :: 권한 질문 (입력 대기)
    file: path.join(SESSIONS, `${i.id}.json`), size: i.size, mtime: i.mtime, cwd: i.dir, launchDir: i.dir, projectDir: i.dir ? i.dir.replace(/[^A-Za-z0-9]/g, '-') : null,
    gitBranch: null, lastModel: i.model, lastTs: i.updated, version: null, prompts: i.prompts, firstPrompt: i.first, lastPrompt: i.last,
    name: String(i.first || '').split('\n')[0].slice(0, 60) || `${path.basename(i.dir || '') || conn.name} (${conn.name})`,
    lastActivity: Date.parse(i.updated) || i.mtime,
  }));
}
// 새 세션 창의 모델 목록 :: 꾸러미의 models · <home>/models.json · 지난 대화의 모델. 그 AI 의 설정 파일은 열지 않는다 (열쇠가 있을 수 있음)
async function models() {
  let own = []; try { own = JSON.parse(await fsp.readFile(path.join(HOME, 'models.json'), 'utf8')); } catch { /* 없어도 됨 */ }
  const seen = (await listSessions().catch(() => [])).map((s) => s.lastModel);
  return [...new Set([...conn.models, ...(Array.isArray(own) ? own : []), ...seen].filter((m) => typeof m === 'string' && /^[A-Za-z0-9][\w.:/-]{0,63}$/.test(m)))];
}
const find = async (id) => { if (!ID.test(String(id))) return null; const f = path.join(SESSIONS, `${id}.json`); return (await fsp.stat(f).catch(() => null)) ? f : null; };

// ---------- 대화 (data.js ingestTurn 과 같은 차례 모양) :: text 는 파일 통째. ctx.n 까지는 이미 낸 메시지 ----------
function ingestTurn(text, turns, ctx = {}) {
  let d; try { d = JSON.parse(text); } catch { return; }
  const msgs = d.messages || [];
  if ((ctx.n || 0) > msgs.length) ctx.n = 0; // 줄어들었으면 (요약으로 다시 씀) 처음부터
  for (let i = ctx.n || 0; i < msgs.length; i++) {
    const m = msgs[i], base = { ts: m.ts || d.updated, uuid: `cs-${i}` }; // ts :: 메시지별 시각 (선택)
    if (m.role === 'user' && m.content) turns.push({ ...base, role: 'user', text: clip(String(m.content), 6000) });
    else if (m.role === 'assistant') {
      if (m.content) turns.push({ ...base, role: 'assistant', who: conn.name, model: d.model, text: clip(String(m.content), 8000) });
      (m.tool_calls || []).forEach((c, k) => turns.push({ ...base, uuid: `cs-${i}-${k}`, role: 'tool', name: c.function?.name || c.name || 'tool', text: clip(String(c.function?.arguments ?? JSON.stringify(c.args ?? {})), 400) }));
    } else if (m.role === 'tool' && m.content) turns.push({ ...base, role: 'result', text: clip(String(m.content), 2000) });
  }
  ctx.n = msgs.length;
}

// ---------- 통계 (data.js emptyStats 모양) :: 파일이 통째로 바뀌니 매번 처음부터 센다. 토큰은 그 대화의 합계 (stat.In · Out) ----------
function ingest(text, s, addUsage, bucket, localDay) {
  let d; try { d = JSON.parse(text); } catch { return; }
  const msgs = d.messages || [], model = d.model || '?', day = d.updated && localDay(d.updated);
  const calls = msgs.flatMap((m) => m.tool_calls || []), names = calls.map((c) => c.function?.name || c.name || 'tool');
  Object.assign(s, { userMessages: msgs.filter((m) => m.role === 'user' && m.content).length, assistantMessages: msgs.filter((m) => m.role === 'assistant').length, toolCalls: calls.length, tools: {}, models: {}, byModel: {}, days: {} });
  for (const n of names) s.tools[n] = (s.tools[n] || 0) + 1;
  if (s.assistantMessages) s.models[model] = s.assistantMessages;
  s.tokens = { ...s.tokens, input: d.stat?.In || 0, cacheRead: 0, output: d.stat?.Out || 0 };
  const u = { input_tokens: s.tokens.input, output_tokens: s.tokens.output };
  addUsage(s.byModel[model] = bucket(), u, calls.length);
  if (day) addUsage(s.days[day] = bucket(), u, calls.length);
  const t0 = d.id && `${d.id.slice(0, 4)}-${d.id.slice(4, 6)}-${d.id.slice(6, 8)}T${d.id.slice(9, 11)}:${d.id.slice(11, 13)}:${d.id.slice(13, 15)}`;
  s.firstTs = t0 ? new Date(t0).toISOString() : d.updated; s.lastTs = d.updated; s.cwd = d.dir || null;
}

// 완전 삭제 (세션 메뉴) :: 그 대화 파일을 지운다. 실행 중이면 거절
async function remove(id) {
  const f = await find(id);
  if (!f) throw new Error(`없는 ${conn.name} 대화입니다.`);
  if ((await listSessions()).find((s) => s.sessionId === id)?.live) throw new Error(`실행 중인 ${conn.name} 세션입니다. 끝낸 뒤 삭제하세요.`);
  await fsp.rm(f);
  return true;
}
return { id: KEY, name: conn.name, HOME, bin, models, owns, listSessions, find, remove, ingestTurn, ingest };
}
module.exports = { make, short };
