'use strict';
// 대신 회신 (12/26) :: ccm-send 로 Codex · agy 세션에 보낸 메시지의 답을, 그 세션이 스스로 회신하지 못하면 CCM 이 옮긴다.
// Codex 는 명령을 샌드박스 안에서 돌려 CCM 에 닿지 못하고 (Windows: 다른 계정이라 pipe 거절), 승인을 묻지 않는 설정이면 밖에서도
// 못 돌린다. 그래서 보낸 뒤 그 세션의 기록을 따라가다, 그 메시지를 읽은 차례가 끝났는데 (회신) 이 오지 않았으면 그 차례의 마지막
// 답을 보낸 세션에 (회신) 으로 넣는다. 스스로 회신했으면 (main.js sendFromSession → replied) 아무것도 하지 않는다.
// 기록은 메모리에만 :: CCM 을 다시 켜면 기다리던 것은 잊는다 (보낸 세션은 ccm-send list 의 「쉬는 중」 으로 안다)
const fsp = require('fs/promises');
const { streamLines } = require('./codex');

const MAX_AGE = 12 * 3600e3, QUIET = 6000, BIG = 1e6;
const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
// what tells our message apart in the transcript: the start of the text as it was typed ([보낸 세션 (id) → 받는 세션] …)
const markOf = (text) => norm(text).slice(0, 80);

// one transcript line of a Codex session → the watch moves on. p: { mark, seen, last }
// 'done': the turn that read the message ended (p.last = its final answer) · 'aborted': it was interrupted
function stepCodex(p, line) {
  if (line.length > BIG) return null; // 그림이 통째로 든 줄 :: 차례의 끝은 작은 줄이다
  let d; try { d = JSON.parse(line); } catch { return null; }
  const q = d.payload || {};
  if (!p.seen) {
    if (d.type === 'response_item' && q.type === 'message' && q.role === 'user' && norm((q.content || []).map((c) => c.text || '').join(' ')).includes(p.mark)) p.seen = true;
    return null;
  }
  if (d.type === 'response_item' && q.type === 'message' && q.role === 'assistant') { const t = (q.content || []).map((c) => c.text || '').join('\n').trim(); if (t) p.last = t; return null; }
  if (d.type !== 'event_msg') return null;
  if (q.type === 'task_complete') { if (q.last_agent_message) p.last = String(q.last_agent_message); return 'done'; }
  if (q.type === 'turn_aborted') return 'aborted';
  return null;
}
// agy has no line for the end of a turn: p.open says the last response still called tools; the end is decided by ended()
function stepAgy(p, line) {
  if (line.length > BIG) return null;
  let d; try { d = JSON.parse(line); } catch { return null; }
  if (!p.seen) { if (d.type === 'USER_INPUT' && norm(d.content).includes(p.mark)) p.seen = true; return null; }
  if (d.type === 'PLANNER_RESPONSE') { if (d.content) p.last = String(d.content); p.open = !!(d.tool_calls || []).length; }
  return null;
}
// agy: the message was read, an answer without tool calls is the last thing written, nothing was added for a while and the
// session is not working (status from its list; unknown counts as not working once the file is quiet)
const ended = (p, { now, mtime, status }) => !!(p.seen && p.last && !p.open && now - mtime >= QUIET && status !== 'busy');

const clip = (t, n = 8000) => (t.length > n ? `${t.slice(0, n)}\n… (${t.length - n}자 생략 — 전체는 그 세션에서 확인)` : t);
// what the sender reads: shaped as the session's own (회신) would be, and saying CCM carried it
const replyText = (p) => `[${p.target.name} (${p.target.short}) → ${p.from.name}] (회신) ${clip(norm(p.last) ? p.last.trim() : '(답 없이 차례가 끝났습니다)')}\n(CCM 이 대신 전달 :: ${p.target.name} 가 ccm-send 로 회신하지 않아, 그 차례의 마지막 답을 그대로 옮겼습니다)`;
const abortText = (p) => `(알림) [CCM → ${p.from.name}] 「${p.target.name}」 (${p.target.short}) 가 보낸 메시지에 답하던 차례가 회신 없이 중단되었습니다 (사용자가 멈췄거나 오류). 다시 보내면 이어 합니다.`;

const pending = [];
let deps = { deliver: async () => {}, status: async () => null, every: 3000 }, timer = null, busy = false;
const init = (d) => { deps = { ...deps, ...d }; };
// a message went into a local Codex · agy session and its sender waits for a (회신). size: the transcript's length before it
function watch({ from, target, text, size = 0 }) {
  if (!target?.file || !from?.sessionId || !['codex', 'agy'].includes(target.provider)) return false;
  pending.push({ from, target: { sessionId: target.sessionId, short: target.short, name: target.name, provider: target.provider, file: target.file }, mark: markOf(text), offset: size, seen: false, last: '', open: false, at: Date.now() });
  if (!timer) { timer = setInterval(() => tick().catch(() => {}), deps.every); timer.unref?.(); }
  return true;
}
// the session answered by itself (its own ccm-send … (회신)): nothing to carry
function replied(targetId, fromId) {
  for (let i = pending.length - 1; i >= 0; i--) if (pending[i].target.sessionId === targetId && pending[i].from.sessionId === fromId) pending.splice(i, 1);
  stopIfIdle();
}
const stopIfIdle = () => { if (!pending.length && timer) { clearInterval(timer); timer = null; } };
const drop = (p) => { const i = pending.indexOf(p); if (i >= 0) pending.splice(i, 1); };

async function tick(now = Date.now()) {
  if (busy) return; busy = true;
  try {
    const ends = new Map();
    for (const p of [...pending]) { // every one reads first: two of one turn must both be known as read before one is carried
      if (now - p.at > MAX_AGE) { drop(p); continue; }
      const st = await fsp.stat(p.target.file).catch(() => null);
      if (!st) continue;
      let end = null;
      if (st.size < p.offset) p.offset = 0; // 기록이 다시 쓰임
      if (st.size > p.offset) {
        const step = p.target.provider === 'codex' ? stepCodex : stepAgy;
        p.offset = await streamLines(p.target.file, p.offset, (line) => { if (!end) end = step(p, line); });
      }
      if (!end && p.target.provider === 'agy' && p.seen && p.last && !p.open && now - st.mtimeMs >= QUIET && ended(p, { now, mtime: st.mtimeMs, status: await deps.status(p.target).catch(() => null) })) end = 'done';
      if (end) ends.set(p, end);
    }
    for (const [p, end] of ends) {
      if (!pending.includes(p)) continue; // answered by itself while we read, or carried with another one of the same turn
      // one turn may have read several of this sender's messages: one answer for them all
      for (const o of [...pending]) if (o !== p && o.seen && o.target.sessionId === p.target.sessionId && o.from.sessionId === p.from.sessionId) drop(o);
      drop(p);
      await deps.deliver(p, end === 'done' ? replyText(p) : abortText(p), end).catch(() => {});
    }
  } finally { busy = false; stopIfIdle(); }
}

module.exports = { init, watch, replied, tick, stepCodex, stepAgy, ended, replyText, abortText, markOf, pending };
