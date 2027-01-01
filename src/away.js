'use strict';
// 맡겨 두기 :: 사용자가 자리를 비운 동안 실행 중인 백그라운드 세션 하나가 검토 → 개선 → 시험을 되풀이하게 한다. 모델을 따로 부르지 않는다:
// 세션이 멈출 때마다 CCM 이 그 답의 [회차 보고] 를 읽어 적고, 남은 시간과 함께 다음 회차를 지시한다. 화면은 renderer/away.js.
// 사용량이 차면 (고른 대로) 한도가 풀릴 때까지 쉬었다가 이어 하고, 쉰 만큼 끝나는 시각을 늦춘다. 백그라운드가 없는 추가 계정은 CCM 탭에서 그대로 돈다.
// 하지 말라는 것 (푸시 · 배포 …) 은 지시일 뿐 막는 장치가 아니다: 끝날 때 git 을 보고 생긴 커밋 · 푸시 · 참고 폴더의 변경을 보고에 적는다.
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process'), { mask } = require('./remote');
const MIN = 60000, WRAP = 15 * MIN, QUIET = 8000, MISS = 3, ROUNDS = 60, USAGE = 95, WEEK = 99, KEEP = 30;
const LONG = 6 * 60 * MIN, PROBE = 30 * MIN, PROBES = 12, LATE = 30 * MIN; // the longest rest · how often to try when nobody knows when it resets · how long past the end a busy session is waited for
const KEYS = { '결과': 'result', '고친 것': 'did', '시험': 'test', '결정할 것': 'asks', '맞춘 것': 'same', '다르게 한 것': 'differ', '확인하지 못한 것': 'unseen' };
const LINE = new RegExp(`^[\\s>*-]*(${Object.keys(KEYS).join('|')})\\**\\s*[::]\\**\\s*(.*)$`);

const LIMIT = /^\s*(You've (hit|reached) your|You're out of (extra )?usage|Your organization is out of usage|You've used your included|Claude (AI )?usage limit reached|[\w -]{0,40}limit reached\b)/i, LOGIN = /^\s*(Login (reached|expired)|Not logged in|Invalid API key)|Please run \/login/i; // Claude Code's own lines, in place of a reply
// the usage window that is full now → { name, pct, reset (0: unknown) } or null. A figure from before its reset says nothing
function full(u, t) {
  const on = [['5시간', u?.fiveHour, USAGE], ['주간', u?.sevenDay, WEEK]].filter(([, w, n]) => w?.pct >= n && !(Date.parse(w.resetsAt) <= t)).map(([name, w, n]) => ({ name, pct: n, reset: Date.parse(w.resetsAt) || 0 }));
  return on.sort((a, b) => b.reset - a.reset)[0] || null;
}

const NONE = /^(없음|없습니다|해당 없음|-)\.?$|^([^.?!]*[\s,])?(새로|더|추가로)\s?(\S+ )?것[은이]?\s*없(음|습니다)\.?$/; // "없음 (다 알림)", "…, 새로 알릴 것은 없습니다"
// the last [회차 보고] · [최종 보고] in a reply → { final, result, did: [], test: [], asks: [], … } or null
function parse(text) {
  const lines = String(text || '').split('\n'), at = lines.findLastIndex((l) => /^[\s>*#]*\[(회차|최종) 보고\][\s*]*$/.test(l));
  if (at < 0) return null;
  const r = { final: /최종/.test(lines[at]), result: '', did: [], test: [], asks: [], same: [], differ: [], unseen: [] };
  let k = '', open = false;
  for (const l of lines.slice(at + 1)) {
    const m = LINE.exec(l) || (k && k !== 'result' && /^\s*(?:[-*•]|\d+[.)])(\s)+(.*)$/.exec(l)); if (!m) { if (open && /^\s+\S/.test(l)) r[k].push(`${r[k].pop()} ${l.trim()}`.slice(0, 400)); else if (l.trim() && !/^\s/.test(l)) { k = ''; open = false; } continue; } // a list under its heading, one thing a line; an indented line goes on with the one above
    k = KEYS[m[1]] || k; const v = m[2].replace(/`|\*\*/g, '').trim().slice(0, 400); open = false;
    if (k === 'result') r.result = /되돌/.test(v) ? 'back' : /고칠 것 없|변경 없/.test(v) ? 'none' : /실패/.test(v) ? 'fail' : /통과/.test(v) ? 'ok' : '';
    else if (v && !NONE.test(v.replace(/\s*\([^)]*\)\.?$/, ''))) { r[k].push(v); open = true; }
  }
  return r;
}
const REPORT = `회차를 마칠 때마다 답의 맨 끝에 아래 모양 그대로 적습니다 (CCM 이 읽습니다. 해당 없는 줄은 빼고, 여러 개면 줄을 되풀이합니다):
[회차 보고]
결과: 통과 | 실패 | 되돌림 | 고칠 것 없음 (넷 중 하나)
고친 것: 한 줄
시험: 실제로 무엇을 돌려 어떤 결과가 나왔는지. 안 했으면 "안 함"과 이유
결정할 것: 사용자만 정할 수 있는 것. 이 줄만 읽어도 알 수 있게 무엇을 왜 정해야 하는지. 새로 생긴 것만 (지난 회차에 적은 것은 CCM 이 모아 두었습니다)`;
const hm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const span = (ms) => { const m = Math.max(1, Math.round(ms / MIN)), h = Math.floor(m / 60); return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`; };
const refText = (refs) => (refs.length ? `\n참고할 것 (고치지 않고 읽기만 합니다. 하위 세션에 맡길 때도 그대로 알려 줍니다):\n${refs.map((r) => (r.skill ? `- ${r.skill} 스킬의 기준` : `- ${r.dir} :: ${r.what || '비슷한 부분의 방식'}`)).join('\n')}` : '');
const firstText = (a) => `[CCM 맡겨 두기] 사용자가 ${hm(a.until)}까지 (${span(a.until - a.at)}) 자리를 비우면서 아래 일을 맡겼습니다. 그동안 검토 → 개선 → 직접 시험을 한 회차로 되풀이합니다.

맡긴 일:
${a.goal}
${refText(a.refs)}
규칙
- 한 번에 한 회차만 합니다. 회차를 마치면 [회차 보고] 를 적고 멈춥니다. 다음 회차는 CCM 이 바로 지시합니다 (이어서 하면 그 회차는 보고에서 빠집니다).
- 회차 하나는 작게 잡습니다. 고친 것은 실제로 돌려 확인하고, 확인하지 못하면 되돌리거나 그대로 적습니다. 시험을 지우거나 약하게 해서 통과시키지 않습니다.
- ${a.perm === 'commit' ? '확인된 것은 회차마다 커밋합니다.' : '커밋하지 않고 바뀐 채로 둡니다.'}
- 머지 · 푸시 · 배포 · 릴리즈 · 데이터나 다른 사람의 것을 지우는 일 · 결제 · 외부 전송은 하지 않습니다. 필요하면 「결정할 것」에 적고 다른 일을 계속합니다.
- 사용자가 없으니 질문으로 멈추지 않습니다. 사용자만 정할 수 있는 것은 「결정할 것」에 적습니다.
- ${a.kids ? `하위 세션끼리, 또 이 세션과 같은 파일을 고치지 않게 나눕니다. 동시에 ${a.kids}개까지 사용자 확인 없이 시작됩니다 (ccm-send 스킬의 new · plan). 편성안을 내면 바로 시작되고, 범위를 넘으면 그 이유를 알려 줍니다.` : '하위 세션은 만들지 않습니다.'}
- 고칠 것이 없으면 억지로 만들지 말고 「고칠 것 없음」이라고 적습니다. 두 회차 연속이면 끝냅니다.

${REPORT}

지금 1회차를 시작하세요.`;
const mix = (l) => { const all = (k) => [...new Set(l.flatMap((p) => p[k]))], p = { ...l.at(-1), did: all('did'), asks: all('asks'), unseen: all('unseen') }; if (p.did.length && p.result === 'none') p.result = l.findLast((x) => x.result && x.result !== 'none')?.result || 'none'; return p; }; // several reports in one go, or the same one told again: nothing of them is lost
const keep = (a, l) => { const k = (x) => x.replace(/\([^)]*(이미|지난|앞서|앞 회차|회차|반복|그대로|위와|동일|같음)[^)]*\)/g, '').replace(/[\s.,·'"「」?]+/g, ''); for (const q of l) if (!a.asks.some((x) => k(x) === k(q))) a.asks.push(q); }; // said again with a note in brackets: once. Other brackets may name another thing
const keptText = (a) => (a.asks.length ? `\n이미 모아 둔 「결정할 것」 (다시 적지 않습니다):\n${a.asks.slice(-12).map((x) => `- ${x.slice(0, 120)}`).join('\n')}` : '');
const nextText = (a, now, r) => `[CCM 맡겨 두기] ${a.rounds.length + 1}회차를 시작하세요. ${span(a.until - now)} 남았고 ${hm(a.wrapAt)}부터 정리합니다.${r.result !== 'none' && !r.seen ? '\n지난 회차에서 시험 명령을 찾지 못했습니다. 실제로 시험하지 않았다면 이번에는 그 시험부터 하고, 했다면 어떻게 했는지 「시험」 줄에 적으세요.' : r.result === 'fail' ? '\n지난 회차의 실패부터 고치거나 되돌리세요.' : r.result === 'none' ? '\n지난 회차에 고칠 것이 없었습니다. 아직 보지 않은 곳이나 다른 관점으로 한 번 더 보고, 그래도 없으면 「고칠 것 없음」이라고 적으세요.' : ''}${keptText(a)}\n이 회차만 하고 멈춥니다. 맡긴 일과 규칙, [회차 보고] 모양은 처음과 같습니다.`;
const cutText = (a, w) => `[CCM 맡겨 두기] ${w.login ? '로그인이 끊겨' : w.error ? 'Claude 오류로' : '사용량 한도에 닿아'} 멈췄던 일을 이어서 합니다. ${hm(a.wrapAt)}부터 정리합니다.\n하던 것이 중간에 끊겼을 수 있으니 파일과 git 상태를 먼저 확인하고, 남은 것을 끝내거나 되돌린 뒤 시험하세요.${a.made ? ' 하위 세션도 같은 까닭으로 멈췄을 수 있습니다: ccm-send list 로 확인하고, 멈춰 있으면 이어서 하라고 보내세요.' : ''}\n맡긴 일과 규칙, [회차 보고] 모양은 처음과 같습니다.`;
const nudgeText = '[CCM 맡겨 두기] 답 끝에 [회차 보고] 가 없었습니다. 사용자는 자리에 없습니다. 하던 일이 남았으면 이어서 끝내고, 답의 맨 끝에 처음에 알려 준 모양으로 적으세요. 묻고 싶은 것은 「결정할 것」 줄에 적습니다.';
const wrapText = (a) => `[CCM 맡겨 두기] ${a.why} 이제 정리합니다. 새 일을 시작하지 말고, 하던 것은 끝내거나 되돌린 뒤 마지막으로 시험하세요. 답의 맨 끝에 아래 모양 그대로 적습니다 (해당 없는 줄은 빼고, 여러 개면 줄을 되풀이).
[최종 보고]
결과: 통과 | 실패
고친 것: 아직 [회차 보고] 로 알리지 않은 것만
시험: 마지막 시험과 결과
결정할 것: 이 줄만 읽어도 알 수 있게, 새로 생긴 것만 (이미 적은 것은 CCM 이 모아 두었습니다)${a.refs.length ? '\n맞춘 것: 참고한 것에 맞춘 점\n다르게 한 것: 일부러 다르게 한 점과 이유' : ''}
확인하지 못한 것: 시험하지 못했거나 자신 없는 것${keptText(a)}`;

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

function check(x, s, tab) { // tab: it runs in a terminal tab of this CCM
  const t = (v, n) => String(v ?? '').trim().slice(0, n), goal = t(x?.goal, 8000), hours = Number(x?.hours), kids = Number(x?.kids);
  if (!goal) return { error: '맡길 일을 적어 주세요.' };
  if (!(hours >= 0.25 && hours <= 24)) return { error: '시간은 15분에서 24시간까지입니다.' };
  if (!(Number.isInteger(kids) && kids >= 0 && kids <= 8)) return { error: '하위 세션은 8개까지입니다.' };
  if (!s || s.machine || !s.live || !(s.kind === 'background' || tab)) return { error: '이 PC 에서 실행 중인 세션에만 맡길 수 있습니다 (백그라운드 세션, 또는 CCM 탭에서 실행한 세션).' };
  const refs = [];
  for (const r of (x.refs || []).slice(0, 8)) {
    if (r.skill) { refs.push({ skill: t(r.skill, 64) }); continue; }
    const dir = t(r.dir, 1000).replace(/^~(?=$|[\\/])/, os.homedir()); let ok = false; try { ok = path.isAbsolute(dir) && fs.statSync(dir).isDirectory(); } catch { /* none */ }
    if (!ok) return { error: `참고할 폴더가 없습니다: ${r.dir}` };
    refs.push({ dir, what: t(r.what, 200).replace(/\s+/g, ' ') });
  }
  return { a: { goal, hours, kids, perm: x.perm === 'commit' ? 'commit' : 'test', limit: x.limit === 'stop' ? 'stop' : 'wait', refs } };
}
const asking = (s) => s.state === 'blocked' || !!s.job?.needs || s.kind !== 'background'; // a tab's Claude has no such state: its record is looked at each time it stops
// a permission or choice menu on the screen: the last thing in the record is the tool it asks about (not written yet: 'maybe')
function menuOpen(s, turns) {
  const last = turns.findLast((x) => x.role !== 'meta');
  if (last?.role === 'assistant' && (LIMIT.test(last.text) || (LOGIN.test(last.text) && s.status !== 'waiting'))) return false; // its own limit menu: closed with Esc before the next instruction
  if (last?.role === 'assistant' && /^API Error/.test(last.text) && s.status !== 'waiting') return false; // tried again (step)
  if (s.kind !== 'background') return s.status === 'waiting' || last?.role === 'tool'; // and a tab is typed into only while its input box is empty (deps.send)
  if (last?.role === 'assistant') return s.job?.needs || parse(last.text) ? false : 'maybe';
  return last?.role === 'tool' ? true : 'maybe';
}
const busyNow = (s, now) => s.status === 'busy' || (!!s.bgWork && now - (s.lastActivity || 0) < 20 * MIN); // a command left in the background: a server that never ends does not hold it for ever

// the report in a few lines, for a phone
function brief(a) {
  const n = a.rounds.filter((r) => r.result === 'ok' && r.did).length, t = a.final?.seen || a.rounds.findLast((r) => r.seen)?.seen, some = (head, l) => (l?.length ? [`${head} ${l.length}개`, ...l.slice(0, 5).map((x) => `- ${mask(x).slice(0, 160)}`), ...(l.length > 5 ? [`- 그 밖에 ${l.length - 5}개`] : [])] : []);
  return [a.why, `${a.rounds.length}회차 · 고친 것 ${n}건 · ${t?.pass != null ? `마지막 시험 ${t.fail ? `${t.fail}개 실패` : `${t.pass}개 통과`}` : t ? '시험 실행함' : '시험 기록 없음'}${a.out?.files ? ` · 바뀐 파일 ${a.out.files}개` : ''}`,
    ...(a.out?.pushed ? ['맡긴 동안 이 저장소에 푸시가 있었습니다 (다른 세션이 했을 수도 있습니다)'] : []), ...some('결정할 것', a.asks), ...some('확인하지 못한 것', a.final?.unseen)].join('\n');
}

// deps: { file, sessions(), turns(sessionId), send(session, text) → { error? }, usage(session), inTab(session), esc(session), changed(), alert({ a, kind, text }), awake(on) }
function create(deps) {
  const now = deps.now || Date.now;
  let list = [], running = false;
  try { const d = JSON.parse(fs.readFileSync(deps.file, 'utf8')); if (Array.isArray(d)) list = d; } catch { /* none yet */ }
  const on = () => list.filter((a) => a.phase !== 'done'), get = (id) => on().find((a) => a.id === id);
  const save = () => { fs.writeFileSync(deps.file + '.tmp', JSON.stringify(list), { mode: 0o600 }); fs.renameSync(deps.file + '.tmp', deps.file); deps.awake(on().length > 0); deps.changed(); };
  const say = async (a, s, text) => {
    if (a.phase === 'done') return false;
    const l = busyNow(s, now()) ? null : ((await deps.turns(a.id).catch(() => null)) || []).findLast((x) => x.role !== 'meta');
    if (l?.role === 'assistant' && LIMIT.test(l.text)) await deps.esc?.(s).catch(() => {}); // Claude Code's own limit menu would take the text as its answer
    if (a.phase === 'done') return false;
    a.sentAt = now(); const r = await deps.send(s, text).catch((e) => ({ error: e.message })); a.idle = 0; if (!r?.draft) delete a.held; else if (!a.held && get(a.id) === a) { a.held = now(); deps.alert({ a, kind: 'stuck', text: '탭의 입력 칸에 쓰던 글이나 메뉴가 있어 다음 지시를 넣지 못했습니다. 보내거나 지우면 이어서 합니다.' }); } if (r?.error) a.sendError = r.error; else delete a.sendError; return !r?.error; };
  const told = (turns, from) => turns.filter((x) => x.role === 'assistant' && Date.parse(x.ts) > from).map((x) => parse(x.text)).filter(Boolean);
  const round = (a, p, turns) => { const t = now(), x = { n: a.rounds.length + 1, at: a.roundAt, end: t, result: p.result || (p.final ? 'none' : ''), did: p.did.join(' · '), test: p.test.join(' · '), seen: testsIn(turns, a.roundAt), ...(a.cut && { rest: a.cut }) }; delete a.cut; keep(a, p.asks); a.rounds.push(x); a.roundAt = t; return x; };
  async function finish(a, why, s) {
    if (a.phase === 'done') return; if (a.wait) wake(a);
    a.phase = 'done'; a.why = why; a.end = now();
    const turns = (await deps.turns(a.id).catch(() => null)) || [], left = told(turns, a.roundAt).filter((p) => !p.final); if (left.length) round(a, mix(left), turns); // reported, not counted yet
    a.out = await gitEnd(a, s?.cwd || a.cwd).catch(() => ({ refs: [] })); delete a.git; save();
    deps.alert({ a, kind: 'done', text: why });
  }
  async function wrap(a, s, why) { if (a.phase === 'done') return; a.phase = 'wrap'; a.why = why; a.miss = 0; await say(a, s, wrapText(a)); save(); }
  const room = (a, f, t) => a.limit === 'wait' && (f.reset ? f.reset - t <= LONG : !!f.hit); // may it rest until then
  function rest(a, w) { // no more is sent until the limit resets
    const t = now(); a.wait = { at: t, until: w.reset ? w.reset + MIN : t + (a.probes > 1 ? PROBE : 5 * MIN), full: w.name || '', hit: !!w.hit, login: !!w.login }; a.idle = 0;
    if (!w.hit) a.sentAt = t; // the report so far is written down
    const kind = w.login ? 'login' : 'limit'; save(); if (a.told === kind) return; a.told = kind; // tried again and again: told once
    if (w.login) deps.alert({ a, kind: 'stuck', text: 'Claude 로그인이 끊겨 멈췄습니다. 세션을 열어 /login 으로 로그인해 주세요. 그 뒤 CCM 이 이어서 하게 합니다 (30분마다 확인).' });
    else deps.alert({ a, kind: 'wait', text: `${w.reset ? `${hm(a.wait.until)}쯤 한도가 풀리면` : '언제 풀리는지 몰라 5분 뒤, 그다음은 30분마다 확인하고, 풀리면'} 이어서 합니다. 쉰 만큼 끝나는 시각도 늦춰집니다.` });
  }
  const wake = (a) => { const w = a.wait, d = now() - w.at; delete a.wait; a.until += d; a.wrapAt += d; a.rest = (a.rest || 0) + d; a.cut = (a.cut || 0) + d; return w; };
  const testsIn = (turns, from) => { // what the record shows was run, whatever the report says
    const t = turns.filter((x) => Date.parse(x.ts) >= from), got = t.filter((x) => x.role === 'result' && x.test).pop();
    return got ? { pass: got.test.pass, fail: got.test.fail } : t.some((x) => x.role === 'tool' && x.test) || null;
  };
  async function step(a, all) {
    const s = all.find((x) => x.sessionId === a.id && !x.machine), t = now();
    if (!s?.live) { a.gone ||= t; if (t - a.gone > MIN) await finish(a, '세션이 꺼져서 끝냈습니다.', s); return; }
    const u = await deps.usage(s).catch(() => null), f = full(u, t);
    if (a.phase === 'done') return; // stopped while this waited
    delete a.gone; a.name = s.name; a.cwd = s.cwd || a.cwd;
    const ask = asking(s) && !(s.kind !== 'background' && busyNow(s, t)), turns = ask || !busyNow(s, t) ? (await deps.turns(a.id)) || [] : [], menu = ask && menuOpen(s, turns);
    if (a.phase === 'done') return;
    if (menu) { // typed text would answer it: never sent into one
      if (!a.stuck && (menu !== 'maybe' || t - a.sentAt > 3 * MIN)) { a.stuck = t; save(); deps.alert({ a, kind: 'stuck', text: '허락이나 선택을 기다리며 멈췄습니다. 세션을 열어 답해 주세요.' }); }
      if (t > a.until + (a.wait ? Math.max(0, Math.min(t, a.wait.until) - a.wait.at) : 0)) await finish(a, '허락을 기다리다가 시간이 끝났습니다.', s);
      return;
    }
    if (a.stuck) { delete a.stuck; save(); }
    if (a.wait) {
      const w = a.wait, now1 = turns.findLast((x) => x.role === 'assistant');
      if (now1 && Date.parse(now1.ts) > w.at && (LIMIT.test(now1.text) || LOGIN.test(now1.text))) w.hit = true; // somebody else's message met the limit meanwhile
      if (f?.reset && f.reset - t <= LONG) w.until = Math.max(w.until, f.reset + MIN);
      const free = w.full && u && !u.fallback && !f && t < w.until - MIN; // raised, or another account (at the reset itself the figure may be ahead of the limit: the minute is kept)
      if (a.ask && a.phase === 'run') { wake(a); if (w.hit) return finish(a, '사용량 한도로 쉬던 중에 사용자가 끝냈습니다.', s); } else {
        if (t < w.until && !free) return;
        wake(a); save();
        if (busyNow(s, t) || turns.some((x) => x.role === 'assistant' && Date.parse(x.ts) > a.sentAt && parse(x.text))) return; // it went on by itself: what it says next counts
        if (f && !room(a, f, t) && !w.hit) return; // the week ran out meanwhile: wrapped up on the next look
        await say(a, s, a.phase === 'wrap' ? wrapText(a) : w.hit ? cutText(a, w) : nextText(a, t, a.rounds.at(-1))); save(); return;
      }
    }
    if (a.phase === 'run') {
      const why = a.ask ? '사용자가 정리하고 끝내라고 했습니다.' : t >= a.wrapAt ? '맡긴 시간이 거의 끝났습니다.' : f && !room(a, f, t) ? `${f.name} 사용량이 ${f.pct}%를 넘었습니다.` : '';
      if (why) return wrap(a, s, why);
    }
    const kids = all.some((x) => x.madeById === a.id && !x.fork && !x.archived && x.live && x.status === 'busy');
    if (t > a.until + LATE && busyNow(s, t)) return finish(a, '시간이 끝난 뒤에도 일이 멈추지 않아 기다리지 않고 끝냈습니다. 세션은 아직 일하고 있을 수 있습니다.', s);
    if (busyNow(s, t) || (kids && t < a.until)) { a.idle = 0; return; }
    a.idle ||= t; if (t - a.idle < QUIET) return;
    const said = turns.filter((x) => x.role === 'assistant' && Date.parse(x.ts) > a.sentAt), last = said.at(-1), rep = said.map((x) => parse(x.text)).filter(Boolean).pop();
    const bad = async (why, text) => { a.miss = (a.miss || 0) + 1; if (a.miss >= MISS) return finish(a, why, s); await say(a, s, text); save(); };
    const again = a.phase === 'wrap' ? wrapText(a) : a.rounds.length ? nextText(a, t, a.rounds.at(-1)) : firstText(a);
    if (!last && a.held) { if (t > a.until) return finish(a, '입력 칸에 쓰던 글이 있어 더 시키지 못하고 끝냈습니다.', s); if (t - a.sentAt > MIN) { await say(a, s, again); save(); } return; }
    if (!last) { if (t - a.sentAt > (a.sendError ? 1 : 3) * MIN) await bad(a.sendError ? `지시를 전하지 못했습니다: ${a.sendError}` : '세션이 지시에 답하지 않았습니다.', again); return; }
    if (!rep && /^API Error/.test(last.text) && !LOGIN.test(last.text)) { // often gone at once, or it may last: after a minute, then every 5, for an hour
      if (t - Date.parse(last.ts) <= (a.errs ? 5 : 1) * MIN) return;
      a.errs = (a.errs || 0) + 1; if (a.errs > PROBES || t > a.until + LATE) return finish(a, `Claude 오류가 되풀이되어 끝냈습니다: ${last.text.slice(0, 160)}`, s);
      await say(a, s, a.phase === 'wrap' ? again : cutText(a, { error: true })); save(); return;
    }
    const stop = !rep && (LIMIT.test(last.text) ? 'limit' : LOGIN.test(last.text) ? 'login' : '');
    if (stop) {
      a.probes = (a.probes || 0) + 1; const w = stop === 'login' ? { login: true, hit: true } : { ...f, hit: true };
      if (a.ask || a.probes > PROBES || (stop === 'limit' && !room(a, w, t))) return finish(a, stop === 'login' ? 'Claude 로그인이 끊겨 끝냈습니다.' : `사용량 한도에 닿아 끝냈습니다 (${last.text.trim().slice(0, 120)}).`, s);
      return rest(a, w);
    }
    if (!rep) return a.phase === 'wrap' && a.miss ? finish(a, a.why, s) : bad('세션이 회차 보고 없이 계속 멈췄습니다.', a.phase === 'wrap' ? wrapText(a) : nudgeText);
    a.miss = 0; delete a.probes; delete a.told; delete a.errs;
    const p = mix(told(turns, a.sentAt).filter((x, _i, l) => a.phase !== 'wrap' || x.final || !l.some((y) => y.final)));
    if (a.phase === 'wrap') { // the round the wrap-up came into is counted in finish
      if (p.did.length && !told(turns, a.roundAt).some((x) => !x.final)) round(a, p, turns);
      keep(a, p.asks); a.final = { ...p, seen: testsIn(turns, a.sentAt) }; return finish(a, a.why, s);
    }
    const r = round(a, p, turns);
    if (a.rounds.slice(-2).filter((x) => x.result === 'none').length === 2) return wrap(a, s, '두 회차 연속으로 고칠 것이 없었습니다.');
    if (a.rounds.length >= ROUNDS) return wrap(a, s, `${ROUNDS}회차를 채웠습니다.`);
    if (f) return rest(a, f);
    await say(a, s, nextText(a, t, r)); save();
  }
  return {
    list: () => list, get, on,
    async start(x) {
      const s = (await deps.sessions()).find((y) => y.sessionId === x?.id), c = check(x, s, !!s && s.kind !== 'background' && await deps.inTab?.(s).catch(() => false)); if (c.error) return c;
      if (get(x.id)) return { error: '이미 맡겨 둔 세션입니다.' };
      if (asking(s) && !(s.kind !== 'background' && busyNow(s, now())) && menuOpen(s, (await deps.turns(x.id)) || [])) return { error: '세션이 허락이나 선택을 기다리고 있습니다. 먼저 세션에서 답해 주세요.' };
      const f = full(await deps.usage(s).catch(() => null), now()); if (f && !room(c.a, f, now())) return { error: `${f.name} 사용량이 ${f.pct}%를 넘어 지금은 맡길 수 없습니다.` };
      if (x.dry) return { ok: true }; // only asked whether it may start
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
      if (a.wait) return { no: '사용량 한도로 쉬는 중이라 새 하위 세션을 시작하지 않습니다. 풀리면 CCM 이 알려 줍니다.' };
      if (!a.kids) return { no: '사용자가 하위 세션을 쓰지 않게 했습니다.' };
      if (rows.some((r) => /fable/i.test(r.model || ''))) return { ask: true, no: 'Fable 모델은 한도가 따로라 사용자 확인이 필요합니다. 다른 모델을 쓰세요.' };
      if (live + rows.length > a.kids) return { no: `동시에 ${a.kids}개까지 허락받았습니다 (지금 일하는 것 ${live}개, 새로 ${rows.length}개). 줄여서 다시 내거나 끝난 뒤에 내세요.` };
      return { ok: true };
    },
    made(me) { const a = get(me); if (a) { a.made++; save(); } },
    wake() { deps.awake(on().length > 0); }, // kept from before the app was closed
    async tick() {
      if (running || !on().length) return; running = true;
      try { const all = await deps.sessions(); for (const a of on()) await step(a, all); } finally { running = false; }
    },
  };
}
module.exports = { create, parse, check, full, brief, firstText, nextText, wrapText };
