'use strict';
// 맡겨 두기 :: 사용자가 자리를 비운 동안 실행 중인 백그라운드 세션 하나가 검토 → 개선 → 시험을 되풀이하게 한다. 모델을 따로 부르지 않는다:
// 세션이 멈출 때마다 CCM 이 그 답의 [회차 보고] 를 읽어 적고, 남은 시간과 함께 다음 회차를 지시한다. 화면은 renderer/away.js.
// 하지 말라는 것 (푸시 · 배포 …) 은 지시일 뿐 막는 장치가 아니다: 끝날 때 git 을 보고 생긴 커밋 · 푸시 · 참고 폴더의 변경을 보고에 적는다.
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process');
const MIN = 60000, WRAP = 15 * MIN, QUIET = 8000, MISS = 3, ROUNDS = 60, USAGE = 95, KEEP = 30;
const KEYS = { '결과': 'result', '고친 것': 'did', '시험': 'test', '결정할 것': 'asks', '맞춘 것': 'same', '다르게 한 것': 'differ', '확인하지 못한 것': 'unseen' };
const LINE = new RegExp(`^[\\s>*-]*(${Object.keys(KEYS).join('|')})\\**\\s*[::]\\**\\s*(.*)$`);

// the last [회차 보고] · [최종 보고] in a reply → { final, result, did: [], test: [], asks: [], … } or null
function parse(text) {
  const lines = String(text || '').split('\n'), at = lines.findLastIndex((l) => /^[\s>*#]*\[(회차|최종) 보고\][\s*]*$/.test(l));
  if (at < 0) return null;
  const r = { final: /최종/.test(lines[at]), result: '', did: [], test: [], asks: [], same: [], differ: [], unseen: [] };
  let k = '';
  for (const l of lines.slice(at + 1)) {
    const m = LINE.exec(l) || (k && k !== 'result' && /^\s*(?:[-*•]|\d+[.)])(\s)+(.*)$/.exec(l)); if (!m) { if (l.trim()) k = ''; continue; } // a list under its heading, one thing a line
    k = KEYS[m[1]] || k; const v = m[2].replace(/`|\*\*/g, '').trim().slice(0, 400);
    if (k === 'result') r.result = /되돌/.test(v) ? 'back' : /고칠 것 없|변경 없/.test(v) ? 'none' : /실패/.test(v) ? 'fail' : /통과/.test(v) ? 'ok' : '';
    else if (v && !/^(없음|없습니다|해당 없음|-)(\s*[.(].*)?$/.test(v)) r[k].push(v);
  }
  return r;
}
const REPORT = `회차를 마칠 때마다 답의 맨 끝에 아래 모양 그대로 적습니다 (CCM 이 읽습니다. 해당 없는 줄은 빼고, 여러 개면 줄을 되풀이합니다):
[회차 보고]
결과: 통과 | 실패 | 되돌림 | 고칠 것 없음 (넷 중 하나)
고친 것: 한 줄
시험: 실제로 무엇을 돌려 어떤 결과가 나왔는지. 안 했으면 "안 함"과 이유
결정할 것: 사용자만 정할 수 있는 것. 새로 생긴 것만 (지난 회차에 적은 것은 CCM 이 모아 두었습니다)`;
const hm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const span = (ms) => { const m = Math.max(1, Math.round(ms / MIN)), h = Math.floor(m / 60); return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`; };
const refText = (refs) => (refs.length ? `\n참고할 것 (고치지 않고 읽기만 합니다. 하위 세션에 맡길 때도 그대로 알려 줍니다):\n${refs.map((r) => (r.skill ? `- ${r.skill} 스킬의 기준` : `- ${r.dir} :: ${r.what || '비슷한 부분의 방식'}`)).join('\n')}` : '');
const firstText = (a) => `[CCM 맡겨 두기] 사용자가 ${hm(a.until)}까지 (${span(a.until - a.at)}) 자리를 비우면서 아래 일을 맡겼습니다. 그동안 검토 → 개선 → 직접 시험을 한 회차로 되풀이합니다.

맡긴 일:
${a.goal}
${refText(a.refs)}
규칙
- 회차 하나는 작게 잡습니다. 고친 것은 실제로 돌려 확인하고, 확인하지 못하면 되돌리거나 그대로 적습니다. 시험을 지우거나 약하게 해서 통과시키지 않습니다.
- ${a.perm === 'commit' ? '확인된 것은 회차마다 커밋합니다.' : '커밋하지 않고 바뀐 채로 둡니다.'}
- 머지 · 푸시 · 배포 · 릴리즈 · 데이터나 다른 사람의 것을 지우는 일 · 결제 · 외부 전송은 하지 않습니다. 필요하면 「결정할 것」에 적고 다른 일을 계속합니다.
- 사용자가 없으니 질문으로 멈추지 않습니다. 사용자만 정할 수 있는 것은 「결정할 것」에 적습니다.
- ${a.kids ? `하위 세션끼리, 또 이 세션과 같은 파일을 고치지 않게 나눕니다. 동시에 ${a.kids}개까지 사용자 확인 없이 시작됩니다 (ccm-send 스킬의 new · plan). 편성안을 내면 바로 시작되고, 범위를 넘으면 그 이유를 알려 줍니다.` : '하위 세션은 만들지 않습니다.'}
- 고칠 것이 없으면 억지로 만들지 말고 「고칠 것 없음」이라고 적습니다. 두 회차 연속이면 끝냅니다.

${REPORT}

지금 1회차를 시작하세요.`;
const nextText = (a, now, r) => `[CCM 맡겨 두기] ${a.rounds.length + 1}회차를 시작하세요. ${span(a.until - now)} 남았고 ${hm(a.wrapAt)}부터 정리합니다.${r.result !== 'none' && !r.seen ? '\n지난 회차에서 시험 명령을 찾지 못했습니다. 실제로 시험하지 않았다면 이번에는 그 시험부터 하고, 했다면 어떻게 했는지 「시험」 줄에 적으세요.' : r.result === 'fail' ? '\n지난 회차의 실패부터 고치거나 되돌리세요.' : r.result === 'none' ? '\n지난 회차에 고칠 것이 없었습니다. 아직 보지 않은 곳이나 다른 관점으로 한 번 더 보고, 그래도 없으면 「고칠 것 없음」이라고 적으세요.' : ''}\n맡긴 일과 규칙, [회차 보고] 모양은 처음과 같습니다.`;
const nudgeText = '[CCM 맡겨 두기] 답 끝에 [회차 보고] 가 없었습니다. 사용자는 자리에 없습니다. 하던 일이 남았으면 이어서 끝내고, 답의 맨 끝에 처음에 알려 준 모양으로 적으세요. 묻고 싶은 것은 「결정할 것」 줄에 적습니다.';
const wrapText = (a) => `[CCM 맡겨 두기] ${a.why} 이제 정리합니다. 새 일을 시작하지 말고, 하던 것은 끝내거나 되돌린 뒤 마지막으로 시험하세요. 답의 맨 끝에 아래 모양 그대로 적습니다 (해당 없는 줄은 빼고, 여러 개면 줄을 되풀이).
[최종 보고]
결과: 통과 | 실패
고친 것: 아직 [회차 보고] 로 알리지 않은 것만
시험: 마지막 시험과 결과
결정할 것: 새로 생긴 것만 (이미 적은 것은 CCM 이 모아 두었습니다)${a.refs.length ? '\n맞춘 것: 참고한 것에 맞춘 점\n다르게 한 것: 일부러 다르게 한 점과 이유' : ''}
확인하지 못한 것: 시험하지 못했거나 자신 없는 것`;

const git = (dir, ...a) => new Promise((ok) => execFile('git', ['--no-optional-locks', '-C', dir, ...a], { timeout: 8000, windowsHide: true, maxBuffer: 4e6 }, (e, o) => ok(e ? null : String(o).trim())));
const look = async (dir) => { const [head, st] = await Promise.all([git(dir, 'rev-parse', 'HEAD'), git(dir, 'status', '--porcelain')]); return st == null ? null : { head, st }; };
async function gitEnd(a, cwd) {
  const was = a.git, now = was && await look(cwd), out = { refs: [] };
  if (now) {
    out.files = now.st ? now.st.split('\n').length : 0; out.before = was.st ? was.st.split('\n').length : 0;
    if (was.head && now.head !== was.head) { out.commits = Number(await git(cwd, 'rev-list', '--count', `${was.head}..HEAD`)) || 0; out.pushed = !!(out.commits && await git(cwd, 'branch', '-r', '--contains', 'HEAD')); }
  }
  for (const r of a.refs) if (r.sig) { const n = await look(r.dir); if (n && `${n.head}\n${n.st}` !== r.sig) out.refs.push(r.dir); }
  return out;
}

function check(x, s) {
  const t = (v, n) => String(v ?? '').trim().slice(0, n), goal = t(x?.goal, 8000), hours = Number(x?.hours), kids = Number(x?.kids);
  if (!goal) return { error: '맡길 일을 적어 주세요.' };
  if (!(hours >= 0.25 && hours <= 24)) return { error: '시간은 15분에서 24시간까지입니다.' };
  if (!(Number.isInteger(kids) && kids >= 0 && kids <= 8)) return { error: '하위 세션은 8개까지입니다.' };
  if (!s || s.machine || s.kind !== 'background' || !s.live) return { error: '이 PC 에서 실행 중인 백그라운드 세션에만 맡길 수 있습니다.' };
  const refs = [];
  for (const r of (x.refs || []).slice(0, 8)) {
    if (r.skill) { refs.push({ skill: t(r.skill, 64) }); continue; }
    const dir = t(r.dir, 1000).replace(/^~(?=$|[\\/])/, os.homedir()); let ok = false; try { ok = path.isAbsolute(dir) && fs.statSync(dir).isDirectory(); } catch { /* none */ }
    if (!ok) return { error: `참고할 폴더가 없습니다: ${r.dir}` };
    refs.push({ dir, what: t(r.what, 200).replace(/\s+/g, ' ') });
  }
  return { a: { goal, hours, kids, perm: x.perm === 'commit' ? 'commit' : 'test', refs } };
}
const asking = (s) => s.state === 'blocked' || !!s.job?.needs;
// a permission or choice menu on the screen: the last thing in the record is the tool it asks about (not written yet: 'maybe')
function menuOpen(s, turns) {
  const last = turns.findLast((x) => x.role !== 'meta');
  if (last?.role === 'assistant') return s.job?.needs || parse(last.text) ? false : 'maybe';
  return last?.role === 'tool' ? true : 'maybe';
}
const busyNow = (s, now) => s.status === 'busy' || (!!s.bgWork && now - (s.lastActivity || 0) < 20 * MIN); // a command left in the background: a server that never ends does not hold it for ever

// deps: { file, sessions(), turns(sessionId), send(session, text) → { error? }, usage(), changed(), alert({ a, kind, text }), awake(on) }
function create(deps) {
  const now = deps.now || Date.now;
  let list = [], running = false;
  try { const d = JSON.parse(fs.readFileSync(deps.file, 'utf8')); if (Array.isArray(d)) list = d; } catch { /* none yet */ }
  const on = () => list.filter((a) => a.phase !== 'done'), get = (id) => on().find((a) => a.id === id);
  const save = () => { fs.writeFileSync(deps.file + '.tmp', JSON.stringify(list), { mode: 0o600 }); fs.renameSync(deps.file + '.tmp', deps.file); deps.awake(on().length > 0); deps.changed(); };
  const say = async (a, s, text) => { a.sentAt = now(); const r = await deps.send(s, text).catch((e) => ({ error: e.message })); a.idle = 0; if (r?.error) a.sendError = r.error; else delete a.sendError; return !r?.error; };
  async function finish(a, why, s) {
    if (a.phase === 'done') return;
    a.phase = 'done'; a.why = why; a.end = now(); a.out = await gitEnd(a, s?.cwd || a.cwd).catch(() => ({ refs: [] })); delete a.git; save();
    deps.alert({ a, kind: 'done', text: why });
  }
  async function wrap(a, s, why) { a.phase = 'wrap'; a.why = why; a.miss = 0; await say(a, s, wrapText(a)); save(); }
  const testsIn = (turns, from) => { // what the record shows was run, whatever the report says
    const t = turns.filter((x) => Date.parse(x.ts) >= from), got = t.filter((x) => x.role === 'result' && x.test).pop();
    return got ? { pass: got.test.pass, fail: got.test.fail } : t.some((x) => x.role === 'tool' && x.test) || null;
  };
  async function step(a, all, usage) {
    const s = all.find((x) => x.sessionId === a.id && !x.machine), t = now();
    if (!s?.live) { a.gone ||= t; if (t - a.gone > MIN) await finish(a, '세션이 꺼져서 끝냈습니다.', s); return; }
    delete a.gone; a.name = s.name; a.cwd = s.cwd || a.cwd;
    const ask = asking(s), turns = ask || !busyNow(s, t) ? (await deps.turns(a.id)) || [] : [], menu = ask && menuOpen(s, turns);
    if (menu) { // typed text would answer it: never sent into one
      if (!a.stuck && (menu !== 'maybe' || t - a.sentAt > 3 * MIN)) { a.stuck = t; save(); deps.alert({ a, kind: 'stuck', text: '허락이나 선택을 기다리며 멈췄습니다. 세션을 열어 답해 주세요.' }); }
      if (t > a.until) await finish(a, '허락을 기다리다가 시간이 끝났습니다.', s);
      return;
    }
    if (a.stuck) { delete a.stuck; save(); }
    if (a.phase === 'run') {
      const why = a.ask ? '사용자가 정리하고 끝내라고 했습니다.' : t >= a.wrapAt ? '맡긴 시간이 거의 끝났습니다.' : usage >= USAGE ? `5시간 사용량이 ${USAGE}%를 넘었습니다.` : '';
      if (why) return wrap(a, s, why);
    }
    const kids = all.some((x) => x.madeById === a.id && !x.fork && !x.archived && x.live && x.status === 'busy');
    if (busyNow(s, t) || (kids && t < a.until)) { a.idle = 0; return; }
    a.idle ||= t; if (t - a.idle < QUIET) return;
    const said = turns.filter((x) => x.role === 'assistant' && Date.parse(x.ts) > a.sentAt), last = said.at(-1), rep = said.map((x) => parse(x.text)).filter(Boolean).pop();
    const bad = async (why, text) => { a.miss = (a.miss || 0) + 1; if (a.miss >= MISS) return finish(a, why, s); await say(a, s, text); save(); };
    const again = a.phase === 'wrap' ? wrapText(a) : a.rounds.length ? nextText(a, t, a.rounds.at(-1)) : firstText(a);
    if (!last) { if (a.sendError || t - a.sentAt > 3 * MIN) await bad(a.sendError ? `지시를 전하지 못했습니다: ${a.sendError}` : '세션이 지시에 답하지 않았습니다.', again); return; }
    if (/^API Error/.test(last.text)) { if (t - Date.parse(last.ts) > 5 * MIN) await bad(`Claude 오류가 되풀이됩니다: ${last.text.slice(0, 160)}`, again); return; }
    if (!rep) return a.phase === 'wrap' && a.miss ? finish(a, a.why, s) : bad('세션이 회차 보고 없이 계속 멈췄습니다.', a.phase === 'wrap' ? wrapText(a) : nudgeText);
    a.miss = 0;
    for (const q of rep.asks) if (!a.asks.includes(q)) a.asks.push(q);
    const round = (p) => { const x = { n: a.rounds.length + 1, at: a.roundAt, end: t, result: p.result || (p.final ? 'none' : ''), did: p.did.join(' · '), test: p.test.join(' · '), seen: testsIn(turns, a.roundAt) }; a.rounds.push(x); a.roundAt = t; return x; };
    if (a.phase === 'wrap') {
      const cut = turns.filter((x) => x.role === 'assistant' && Date.parse(x.ts) > a.roundAt).map((x) => parse(x.text)).filter((p) => p && !p.final).pop() || (rep.did.length ? rep : null); // the round the wrap-up came into
      for (const q of cut?.asks || []) if (!a.asks.includes(q)) a.asks.push(q);
      if (cut) round(cut);
      a.final = { ...rep, seen: testsIn(turns, a.sentAt) }; return finish(a, a.why, s);
    }
    const r = round(rep);
    if (a.rounds.slice(-2).filter((x) => x.result === 'none').length === 2) return wrap(a, s, '두 회차 연속으로 고칠 것이 없었습니다.');
    if (a.rounds.length >= ROUNDS) return wrap(a, s, `${ROUNDS}회차를 채웠습니다.`);
    await say(a, s, nextText(a, t, r)); save();
  }
  return {
    list: () => list, get, on,
    async start(x) {
      const s = (await deps.sessions()).find((y) => y.sessionId === x?.id), c = check(x, s); if (c.error) return c;
      if (get(x.id)) return { error: '이미 맡겨 둔 세션입니다.' };
      if (asking(s) && menuOpen(s, (await deps.turns(x.id)) || [])) return { error: '세션이 허락이나 선택을 기다리고 있습니다. 먼저 세션에서 답해 주세요.' };
      const t = now(), ms = c.a.hours * 60 * MIN, a = { id: s.sessionId, short: s.short, name: s.name, cwd: s.cwd, ...c.a, at: t, roundAt: t, until: t + ms, wrapAt: t + ms - Math.min(WRAP, ms / 4), phase: 'run', rounds: [], asks: [], made: 0 };
      a.git = await look(a.cwd); for (const r of a.refs) if (r.dir) { const g = await look(r.dir); if (g) r.sig = `${g.head}\n${g.st}`; }
      if (!await say(a, s, firstText(a))) return { error: a.sendError };
      list = [a, ...list.filter((y) => y.id !== a.id)].slice(0, KEEP); save(); return { ok: true };
    },
    async end(id, soft) { const a = get(id); if (!a) return { error: '이미 끝났습니다.' }; if (soft) { a.ask = true; save(); } else await finish(a, '사용자가 멈췄습니다.'); return { ok: true }; },
    // may `me` start these sub-sessions without the user? null: not handed over (the usual way) · { ok } · { no: why }
    gate(me, rows, all) {
      const a = get(me); if (!a) return null;
      const t = now(), live = all.filter((x) => x.madeById === me && !x.fork && !x.archived && x.live && (x.status === 'busy' || t - (x.madeAt || 0) < MIN)).length;
      if (a.phase !== 'run') return { no: '정리하는 중이라 새 하위 세션을 시작하지 않습니다.' };
      if (!a.kids) return { no: '사용자가 하위 세션을 쓰지 않게 했습니다.' };
      if (rows.some((r) => /fable/i.test(r.model || ''))) return { ask: true, no: 'Fable 모델은 한도가 따로라 사용자 확인이 필요합니다. 다른 모델을 쓰세요.' };
      if (live + rows.length > a.kids) return { no: `동시에 ${a.kids}개까지 허락받았습니다 (지금 일하는 것 ${live}개, 새로 ${rows.length}개). 줄여서 다시 내거나 끝난 뒤에 내세요.` };
      return { ok: true };
    },
    made(me) { const a = get(me); if (a) { a.made++; save(); } },
    wake() { deps.awake(on().length > 0); }, // kept from before the app was closed
    async tick() {
      if (running || !on().length) return; running = true;
      try { const all = await deps.sessions(), u = await deps.usage().catch(() => null); for (const a of on()) await step(a, all, u?.fiveHour?.pct || 0); } finally { running = false; }
    },
  };
}
module.exports = { create, parse, check, firstText, nextText, wrapText };
