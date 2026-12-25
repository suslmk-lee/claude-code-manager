'use strict';
// 폰 원격 (QuantumMate 모바일, 2026-11-28) :: 세션 목록을 QuantumMate 서버에 올리고, 폰에서 보낸 지시를 받아 세션에 입력한다.
// 서버 :: quantum-mate server/internal/api/ccm.go. 인증은 팀앱이 둔 collect.json 의 수집 토큰 (appusage.js 와 같음)
//   POST /ccm/sync {sessions, done} → {commands: [{id, kind, session, name, body, handoff}]}   15초마다, 켜 둔 동안만 (설정 › 연결 › 폰)
//     kind :: send 입력 (기본) · stop 끄기 · resume 켜기 · start 새 세션 (session 의 폴더 · 프로필, name · body = 첫 지시). CCMy 의 start · resume · stop_session 과 같은 동작 (11/29)
//       archive 서브세션 보관 (12/26, body 없음) :: ccm-send remove 와 같은 동작 (main.js archive), 보관한 세션은 다음 sync 부터 목록에 없음
//   POST /ccm/alert {kind: needs|done, session, name, body}               입력 대기 · 작업 완료 (켜 둔 동안만)
//   POST /ccm/file?session=&id=   폰이 누른 그림 (sync 응답의 files) :: 바이트 그대로, 못 올리면 {error}. ccm-show 로 띄운 것만 (shown.js)
//   POST /ccm/wait → {wake}   깨우기 (12/2) :: 서버가 붙잡아 두다가 폰이 지시를 넣거나 세션 상세를 열면 바로 돌려줌 → 곧장 sync (waitLoop)
// 지시는 실행 중인 백그라운드 세션 (canSend, attach) 과 CCM 탭이 가진 세션 (tab :: 터미널 탭 · 대화 탭, 11/30) 에 넣는다. 결과는 다음 sync 의 done 으로 보고. 실패는 조용히 버리고 다음 틱에 다시
// 15초 폴링 (목록) + 깨우기 (폰이 기다리는 일 :: 지시 · 세션 상세는 1~2초). 서버가 깨우기를 모르면 (404) 폴링만
const { collect } = require('./appusage');
// 폰 지시 금지 목록 (11/29 사용자 결정) :: CCMy 이어서 진행 (ccmy.js FORBID, 사람 확인 없이 AI 가 답함) 보다 좁다.
// 폰 지시는 사람이 직접 쓰고 앱이 보내기 전에 확인 창을 띄우므로 머지 · push · PR · 릴리스는 허용.
// 계속 막는 것 :: 배포 · 삭제 · 강제 push · reset --hard · 결제 · 메일 · 슬랙 · 게시 (되돌리기 어렵거나 바깥으로 나가는 일)
// 앱 (quantum-mate-mobile lib/screens/quick.dart) 에 같은 목록이 있다 :: 바꾸면 둘 다
const FORBID = /배포|deploy|삭제|지우|지워|delete|remove|rm\s+-|drop\s|truncate|reset\s+--hard|force|push\s+-f\b|결제|구매|payment|purchase|메일|e-?mail|게시|publish|발송|슬랙|slack/i;

const EVERY = 15000;
let fetcher = (...a) => fetch(...a);
let deps = null; // { snapshot: () => Promise<session[]>, send: ({short, cwd, text, profile}) => Promise, notice: (title, body) => void, mac: () => Promise<{host, usage}>,
//   archive: (s) => Promise<{ok, note}>, stop: (s) => Promise<{ok, note}>, resume: (s) => Promise<{ok, note}>, start: ({from, name, prompt, handoff}) => Promise<{ok, note}>,
//   tail: (sessionId) => Promise<turn[]> (data.tailTurns, 질문으로 끝난 답 · lastAsk · 메뉴 menuOf), wait: true 면 깨우기 연결 (waitLoop, main 에서 켬),
//   refused: (글) => void (서버가 409 로 거절한 까닭, 풀리면 빈 글 · 바뀔 때만 부름), shown: (sessionId) => [{id, file, at}], picture: (file) => Promise<{type, data}> (shown.js),
//   sendKey: ({short, cwd, raw, profile}) => Promise (백그라운드 attach 에 키), tabKey: (sessionId, raw) => Promise (터미널 탭에 키) }
let timer = null, busy = false;
const done = []; // 다음 sync 에 보낼 결과

async function call(path, body, ms = 10000, type = null) { // type :: 본문이 JSON 이 아니라 바이트일 때
  const c = collect();
  if (!c) return null;
  const r = await fetcher(c.endpoint.replace(/\/+$/, '') + path, {
    method: 'POST', headers: { authorization: 'Bearer ' + c.token, 'content-type': type || 'application/json' },
    body: type ? body : JSON.stringify(body), signal: AbortSignal.timeout(ms),
  });
  if (r.status === 409) refuse(String((await r.json().catch(() => null))?.error || '서버가 이 PC 의 폰 원격을 받지 않습니다').slice(0, 300));
  else if (r.ok && path === '/ccm/sync') refuse('');
  return r;
}
// 메인 PC 가 아니면 서버가 모든 요청을 409 {error} 로 거절한다 → 설정 › 연결 › 폰 에 그 글. 15초 틱은 계속하므로 메인 PC 로 바뀌면
// 다음 sync 에 풀리고, 쉬던 깨우기도 바로 다시 붙는다
let refused = '';
function refuse(text) {
  if (text === refused || (text && !timer)) return; // 끈 뒤 늦게 온 답은 버림
  refused = text;
  deps?.refused?.(text);
  if (!text) nap?.();
}
async function post(path, body) {
  const r = await call(path, body);
  return r && r.ok && r.status !== 204 ? r.json() : null;
}

// 폰에 보일 만큼만 :: 폴더 경로는 마지막 이름만
const brief = (s, ask = null, menu = null) => ({ id: s.id, name: s.name, folder: String(s.cwd || '').split(/[\\/]/).filter(Boolean).pop() || '', state: s.state,
  needs: s.needs, detail: s.detail ? String(s.detail).slice(0, 300) : null, canSend: !!(s.canSend || s.tab || (s.codex && s.live && !s.pc)), bg: !!s.bg, live: !!s.live, outside: !!(s.live && !s.canSend && !s.tab && (!s.codex || s.pc)), // live 아님 = 꺼짐 (폰 켜기), outside = Mac 일반 터미널에서 실행 (닿을 길 없음, 이 PC 의 Codex 는 CCM 밖이어도 우편함으로 받음)
  madeBy: s.madeBy || null, // 서브세션이면 만든 세션의 이름 (ccm-send new, 이 CCM 이 만든 기록만 · 단독으로 분리한 것은 null)
  pc: s.pc || null, // 원격 PC 의 세션이면 그 PC 이름 (폰은 @이름 으로), 이 PC 면 null
  lastActivity: s.lastActivity || null, model: s.model || null, // 폰이 글 그대로 보여 줌 :: "5분 전" · "Opus 5.6" (아직 답이 없으면 null)
  branch: s.branch || null, since: s.since || null, // since :: 작업 중이 된 시각 (ms), 폰이 경과 시간을 센다
  mate: !!s.mate, // Mate 팀앱이 claude -p 로 실행한 세션 (data.js) :: Mate 에서만 쓰므로 폰은 따로 표시하고 누르지 못하게 한다
  ask, prs: prsOf(s), menu }); // ask :: 질문으로 끝난 답 (lastAsk), prs :: 이 세션이 만든 PR (최근 3개, 폰이 링크로), menu :: 떠 있는 메뉴 (menuOf)
const prsOf = (s) => {
  const l = (Array.isArray(s.prs) ? s.prs : []).filter((p) => /^https:\/\//.test(String(p?.href || ''))).slice(-3)
    .map((p) => ({ id: String(p.id), href: p.href, repo: String(p.repo || '').split('/').pop() })); // repo :: 저장소 이름 (폰이 "서버 #250" 처럼)
  return l.length ? l : null;
};

// 질문으로 끝난 답 (폰 답 버튼, 12/1) :: 마지막 차례가 Claude 의 글이고 끝 문단이 질문이면 그 끝부분 (앞뒤 보기 목록 포함, 600자, 비밀값 가림).
// 그 뒤에 사람이 말했거나 도구가 돌았으면 없음. 폰이 이 글로 머지해 · 진행해 · 1번 같은 버튼을 만든다 (quantum-mate-mobile lib/claude_reply.dart)
// 질문 문구는 서버에 남는다 (needs 와 같음, 다음 sync 가 덮어씀) :: 질문이 아닌 답은 올리지 않는다
const NOT_Q = /https?:\/\/\S+|`[^`\n]*`/g; // 주소 · 코드 안의 ? 는 질문이 아님
const isQ = (p) => /[?？]/.test(p.replace(NOT_Q, ''));
const LIST = /^\s*(?:[-*•]\s|\d{1,2}[.)]\s|[①-⑨]|\(?[A-Da-d][.)]\s|\*\*\d|\*\*[A-D]안|[A-D]안\b)/;
const isList = (p) => p.split('\n').filter((l) => LIST.test(l)).length >= 2;
function askTail(text) {
  const ps = mask(text).trim().split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  let k = ps.length - 1;
  if (k < 0) return null;
  if (!isQ(ps[k])) { // 질문 뒤에 보기 목록이나 짧은 덧붙임 한 문단
    if (k > 0 && (isList(ps[k]) || ps[k].length <= 120) && isQ(ps[k - 1])) k--;
    else return null;
  }
  if (k > 0 && isList(ps[k - 1])) k--; // 질문 앞의 보기 목록
  let t = ps.slice(k).join('\n\n');
  if (t.length > 600) { t = t.slice(-600); const nl = t.indexOf('\n'); t = '…' + (nl >= 0 && nl < 200 ? t.slice(nl + 1) : t); }
  return t;
}
function lastAsk(turns) {
  for (let i = (turns?.length || 0) - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role === 'user' && !human(t.text)) continue; // 하네스가 넣은 알림 · 안내
    return t.role === 'assistant' ? askTail(t.text) : null;
  }
  return null;
}
// 답 버튼을 쓸 수 있는 세션만 (보낼 수 있고, 일하는 중 · 메뉴 대기가 아님)
const askable = (s) => !!(s.sessionId && (s.canSend || s.tab) && s.state !== 'working' && s.state !== 'blocked');

// 메뉴 답하기 (12/2) :: Claude Code 의 권한 · 질문 메뉴는 "1. Yes" 가 기본 선택, 숫자키는 Enter 없이 고르고 Esc 는 거절 (2.1.334 로 확인).
// 그래서 메뉴가 떠 있는 세션에 글을 넣으면 Enter 가 허용을 누른다 → 글은 거절하고, 폰은 키 (kind key) 로 답한다
// 떠 있는 메뉴 = 대화 기록의 마지막 차례에서 결과가 없는 첫 도구 호출 (메뉴가 떠 있는 동안 이미 기록돼 있음, 확인)
//   권한 :: {kind: permission, id, tool, summary} → 폰 [허용 = 1] [거절 = Esc]
//   질문 (AskUserQuestion, 질문 하나 · 하나 고르기) :: {kind: ask, id, question, options} → 폰 보기 [1 …]
//   그 밖 (계획 승인 등) :: {kind: other, id, tool} → 폰은 Mac 에서
function menuOf(turns) {
  const answered = new Set((turns || []).filter((t) => t.role === 'result' && t.id).map((t) => t.id));
  let pending = null;
  for (let i = (turns?.length || 0) - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role === 'tool') { if (!answered.has(t.id)) pending = t; continue; } // 같은 차례의 앞선 호출일수록 먼저 묻는다
    if (t.role === 'result' || t.role === 'assistant') continue;
    if (t.role === 'user' && !human(t.text)) continue; // 하네스 알림
    break; // 사람이 말한 데서 차례가 끝남
  }
  if (!pending?.id) return null;
  if (pending.name === 'AskUserQuestion') {
    const qs = pending.input?.questions || [];
    const q = qs[0] || {};
    const one = qs.length === 1 && !q.multiSelect;
    return { kind: 'ask', id: pending.id, question: mask(cut(String(q.question || ''), 300)), options: one ? (q.options || []).slice(0, 6).map((o) => mask(cut(String(o.label || ''), 80))) : [] };
  }
  if (pending.name === 'ExitPlanMode') return { kind: 'other', id: pending.id, tool: pending.name };
  return { kind: 'permission', id: pending.id, tool: String(pending.name || ''), summary: mask(cut(String(pending.text || ''), 300)) };
}
// 답이 아직 하나도 없는 마지막 사람 글 (없으면 null)
function lastSaid(turns) {
  const t = (turns || []).findLast((x) => x.role !== 'user' || human(x.text));
  return t?.role === 'user' && !/^\[Request interrupted/.test(human(t.text)) ? t.text : null;
}
// CCMy만 보기 (renderer/only.js) :: 같은 메뉴에 이 PC 화면에서 볼 전체 내용 (가리지 않음) 과 보기 설명을 더함
function menuFull(turns) {
  const m = menuOf(turns); if (!m) return null;
  const t = turns.find((x) => x.role === 'tool' && x.id === m.id);
  return { ...m, full: t.text || '', desc: (t.input?.questions?.[0]?.options || []).map((o) => String(o.description || '')) };
}
// 키를 넣을 수 있는 세션 :: 백그라운드 (attach) · CCM 터미널 탭. 대화 탭은 CCM 화면이 권한을 물어 키로 못 답함
const keyable = (s) => !!(s.sessionId && (s.canSend || s.tab === 'tab'));

// 세션 상세 (폰, 11/29) :: 폰이 보고 있는 세션만 (sync 응답 views), 최근 10턴 · 한 턴 4,000자, 도구는 이름 · 대상 · 성공 여부만 (출력 제외), 비밀값 가림
// 서버는 요청 후 10분이 지나면 지운다 (quantum-mate api/ccm_view.go)
const SECRET = /(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{16,}|qm[a-z]_[A-Za-z0-9_-]{12,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$))/g;
const mask = (t) => String(t || '').replace(SECRET, '••••').replace(/((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*)["']?[^\s"',]{6,}/gi, '$1••••');
// 사람이 쓰지 않은 글 :: 하네스가 세션에 넣는 알림 · 시스템 안내 · 슬래시 명령 기록 (폰 상세에서 내 지시처럼 보이던 것)
const SYS = /<(system-reminder|task-notification|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g;
const human = (t) => String(t || '').replace(SYS, '').trim();
const cut = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
// 세션 간 메시지 (ccm-send) :: 받은 것은 user 글의 "[보낸 (id) → 받는] 본문" 줄 — 우편함으로 오면 Stop 훅 알림 (system-reminder) 안,
// 안내 문구 (ccmsend.js INBOX_HEAD) 뒤. 본문은 다음 머리줄 · 태그 끝까지. rest :: 메시지를 뺀 나머지 (human() 이 거름)
const MSG_HEAD = /(?:^|\n|": )\[([^[\]\n]{1,120}?) → ([^[\]\n]{1,120}?)\] /g;
function inMsgs(text) {
  const s = String(text || ''), hits = [...s.matchAll(MSG_HEAD)], msgs = [];
  let rest = '', at = 0;
  hits.forEach((m, i) => {
    const body = m.index + m[0].length, close = s.indexOf('</system-reminder>', body), next = hits[i + 1]?.index ?? s.length;
    const end = close >= 0 && close < next ? close : next;
    msgs.push({ from: m[1].trim(), to: m[2].trim(), text: s.slice(body, end).trim() });
    rest += s.slice(at, m.index + m[0].indexOf('[')); at = end;
  });
  return { msgs, rest: rest + s.slice(at) };
}
// 보낸 것 :: Bash 로 부른 ccm-send 스킬 — "…/ccm-send" <세션> <메시지…> · <<'EOF' 본문 EOF · "$(cat <<'EOF' … EOF)". list 는 null
function outMsg(cmd) {
  const s = String(cmd || ''), m = /skills\/ccm-send(?:-dev)?\/ccm-send(?:-dev)?["']?[ \t]+/.exec(s);
  if (!m) return null;
  let i = m.index + m[0].length;
  const word = () => { // 셸 낱말 하나 (따옴표 · 백슬래시 풀기). 줄 끝 · ; & | < > ) 에서 멈춤
    while (s[i] === ' ' || s[i] === '\t') i++;
    if (i >= s.length || /[\n;&|<>)]/.test(s[i])) return null;
    let w = '';
    while (i < s.length && !/[\s;&|<>)]/.test(s[i])) {
      if (s[i] === "'") { const e = s.indexOf("'", i + 1) < 0 ? s.length : s.indexOf("'", i + 1); w += s.slice(i + 1, e); i = e + 1; }
      else if (s[i] === '"') { i++; while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && /["\\$`]/.test(s[i + 1] || '')) i++; w += s[i++]; } i++; }
      else if (s[i] === '\\') { w += s[i + 1] || ''; i += 2; }
      else w += s[i++];
    }
    return w;
  };
  const to = word();
  if (!to || to === 'list') return null;
  while (s[i] === ' ' || s[i] === '\t') i++;
  const doc = (t) => { const h = /^<<-?[ \t]*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)(?:\n\t*\2(?:\n|$)|$)/.exec(t); return h ? h[3] : null; };
  let text = doc(s.slice(i));
  if (text == null) {
    const parts = [];
    for (let w; (w = word()) != null;) { if (s[i] === '>' || s[i] === '<') break; parts.push(w); } // 2>&1 의 2 는 메시지가 아님
    text = parts.join(' ');
    const sub = /^\$\(cat (<<[\s\S]*)\)$/.exec(text.trim()); // "$(cat <<'EOF' … EOF)"
    if (sub) text = doc(sub[1]) ?? text;
  }
  return text.trim() ? { to, text: text.trim() } : null;
}
// ccm-show 로 띄운 그림을 띄운 때의 자리에. 경로는 보내지 않는다. text 는 옛 앱에서 글로 보이게.
// 읽어 온 첫 차례보다 앞선 것은 뺀다 (자리가 없어 맨 위에 몰림)
const PICTURE = /\.(png|jpe?g|webp|gif)$/i;
function putShown(items, turns, shown) {
  const from = Date.parse(turns[0]?.ts);
  for (const x of shown) {
    const name = mask(String(x.file).split(/[\\/]/).pop());
    if (!PICTURE.test(x.file) || x.at < from) continue;
    const i = items.findIndex((y) => Date.parse(y.ts) > x.at);
    items.splice(i < 0 ? items.length : i, 0, { k: 'show', id: x.id, name, text: `시안 :: ${name}`, ts: new Date(x.at).toISOString() });
  }
}
// name :: 이 세션 이름 (보낸 메시지의 from), shown :: 이 세션이 띄운 파일 (shown.js, 오래된 것부터)
function viewItems(turns, maxTurns = 10, name = '', shown = []) {
  const items = [];
  for (const t of turns) {
    if (t.role === 'user') {
      const { msgs, rest } = inMsgs(t.text);
      for (const x of msgs) items.push({ k: 'msg', dir: 'in', from: x.from, to: x.to, text: cut(mask(x.text), 4000), ts: t.ts });
      const tx = human(rest); if (tx) items.push({ k: 'me', text: cut(mask(tx), 4000), ts: t.ts });
    } else if (t.role === 'assistant') items.push({ k: 'ai', text: cut(mask(t.text), 4000), ts: t.ts });
    else if (t.role === 'tool') {
      const o = t.name === 'Bash' && outMsg(t.text);
      items.push(o ? { k: 'msg', dir: 'out', from: name, to: o.to, text: cut(mask(o.text), 4000), ts: t.ts } : { k: 'tool', name: t.name, text: cut(mask(String(t.text || '').split('\n')[0]), 120), ts: t.ts });
    } else if (t.role === 'result') { const open = items.find((x) => (x.k === 'tool' || (x.k === 'msg' && x.dir === 'out')) && x.ok === undefined); if (open) open.ok = !t.isError; } // 결과는 성공 여부만 (보낸 메시지도: 보내졌는지)
  }
  putShown(items, turns, shown);
  let n = 0, start = 0; // 끝에서 10번째 내 지시부터
  for (let i = items.length - 1; i >= 0; i--) if (items[i].k === 'me' && ++n === maxTurns) { start = i; break; }
  return items.slice(start).slice(-150);
}

// 지시 하나 :: {ok, note}
async function run(c, s) {
  if (!s) return { ok: false, note: '세션을 찾지 못했습니다' };
  const kind = c.kind || 'send';
  if (kind === 'archive') { // Codex 서브세션도 됨 (탭과 함께 끝남)
    const r = await deps.archive(s);
    if (r.ok) deps.notice?.(`폰에서 서브세션을 보관했습니다 :: ${s.name}`, '');
    return r;
  }
  if (s.codex && kind !== 'send' && kind !== 'key') return { ok: false, note: 'Codex 세션은 폰에서 지시 보내기만 됩니다 (켜기 · 끄기 · 새 세션은 Mac 에서)' }; // 켜기 · 새 세션은 Claude 경로
  if (kind === 'send' || kind === 'start') {
    const hit = FORBID.exec(String(c.body));
    if (hit) { deps.notice?.(`폰 지시를 막았습니다 :: ${s.name}`, String(c.body).slice(0, 200)); return { ok: false, note: `되돌리기 어려운 일("${hit[0]}")은 폰에서 시킬 수 없습니다. PC에서 직접 해 주세요` }; }
  }
  if (kind === 'stop') {
    if (!s.canSend) return { ok: false, note: '실행 중인 백그라운드 세션이 아닙니다' }; // 끄기는 백그라운드만 (탭 세션은 Mac 에서 탭을 닫는다)
    const r = await deps.stop(s);
    if (r.ok) deps.notice?.(`폰에서 세션을 껐습니다 :: ${s.name}`, '');
    return r;
  }
  if (kind === 'resume') {
    if (s.live) return { ok: true, note: '이미 실행 중입니다' };
    const r = await deps.resume(s);
    if (r.ok) deps.notice?.(`폰에서 세션을 켰습니다 :: ${s.name}`, '');
    return r;
  }
  if (kind === 'start') {
    const r = await deps.start({ from: s, name: c.name, prompt: c.body, handoff: c.handoff !== false });
    if (r.ok) deps.notice?.(`폰에서 새 세션 :: ${c.name}`, String(c.body).slice(0, 200));
    return r;
  }
  if (kind === 'key') return runKey(c, s);
  if (kind !== 'send') return { ok: false, note: `모르는 지시 종류 (${kind}) :: CCM 을 업데이트해 주세요` };
  // 메뉴가 떠 있으면 글을 넣지 않는다 :: Enter 가 기본 선택 (허용) 을 누른다
  if (s.state === 'blocked' && s.sessionId && deps.tail && menuOf(await deps.tail(s.sessionId).catch(() => null))) {
    return { ok: false, note: '메뉴 (권한 · 질문) 가 떠 있어 글을 넣지 않았습니다. 글을 넣으면 Enter 가 기본 선택 (허용) 을 누릅니다. 폰의 허용 · 거절 버튼이나 Mac 에서 답해 주세요' };
  }
  if (s.tab) await deps.tabSend(s.sessionId, c.body); // CCM 터미널 탭 · 대화 탭
  else if (s.canSend) await deps.send({ short: s.id, cwd: s.cwd, text: c.body, profile: s.profile });
  else if (s.codex && s.live && !s.pc && deps.codexInbox) { // CCM 밖 Codex :: 우편함 (Codex 훅이 차례가 끝날 때 · 다음 입력 때 읽음)
    deps.codexInbox(s.sessionId, c.body); deps.notice?.(`폰에서 보낸 지시 :: ${s.name}`, c.body.slice(0, 200));
    return { ok: true, note: 'Codex 우편함에 넣었습니다 · 일하는 중이면 그 차례가 끝날 때, 쉬고 있으면 다음 입력 때 읽습니다' };
  }
  else return { ok: false, note: s.codex && s.pc ? `원격 PC (${s.pc}) 의 Codex 세션에는 보낼 수 없습니다. 그 PC 에서 직접 해 주세요` : s.live ? 'Mac 일반 터미널에서 실행 중인 세션이라 폰에서 보낼 수 없습니다. CCM 에서 열면 보낼 수 있습니다' : '꺼진 세션입니다. 켜기로 켠 뒤 보내 주세요' };
  deps.notice?.(`폰에서 보낸 지시 :: ${s.name}`, c.body.slice(0, 200));
  return { ok: true, note: '' };
}

// 메뉴 답하기 :: body "<1~9|esc>@<도구 호출 id>". 지금 떠 있는 메뉴가 폰이 본 것과 같을 때만, 권한 허용은 금지 목록에 걸리면 안 함
async function runKey(c, s) {
  const [key, id] = String(c.body || '').split('@');
  if (!/^(esc|[1-9])$/.test(key || '') || !id) return { ok: false, note: '키 형식이 맞지 않습니다' };
  if (s.state !== 'blocked') return { ok: false, note: '메뉴가 이미 닫혔습니다' };
  if (!keyable(s)) return { ok: false, note: s.tab === 'chat' ? '대화 탭의 메뉴는 Mac 에서 답해 주세요' : 'Mac 일반 터미널 · 꺼진 세션이라 폰에서 답할 수 없습니다' };
  const menu = deps.tail ? menuOf(await deps.tail(s.sessionId).catch(() => null)) : null;
  if (!menu || menu.id !== id) return { ok: false, note: '그 사이 메뉴가 바뀌었거나 닫혔습니다. 다시 확인해 주세요' };
  if (menu.kind === 'permission' && key !== '1' && key !== 'esc') return { ok: false, note: '권한 메뉴는 폰에서 허용 (한 번) · 거절만 됩니다' };
  if (menu.kind === 'ask' && key !== 'esc' && Number(key) > menu.options.length) return { ok: false, note: '없는 보기입니다' };
  if (menu.kind === 'other' && key !== 'esc') return { ok: false, note: '이 메뉴는 Mac 에서 답해 주세요' };
  if (menu.kind === 'permission' && key === '1') {
    const hit = FORBID.exec(`${menu.tool} ${menu.summary}`);
    if (hit) return { ok: false, note: `되돌리기 어려운 일("${hit[0]}")은 폰에서 허용할 수 없습니다. PC에서 확인해 주세요` };
  }
  const raw = key === 'esc' ? '\x1b' : key;
  if (s.tab === 'tab') await deps.tabKey(s.sessionId, raw);
  else await deps.sendKey({ short: s.id, cwd: s.cwd, raw, profile: s.profile });
  const word = key === 'esc' ? '거절' : menu.kind === 'permission' ? '허용' : `${key}번 "${menu.options[Number(key) - 1] || ''}"`;
  deps.notice?.(`폰에서 메뉴 답 :: ${s.name}`, `${word} · ${menu.kind === 'permission' ? `${menu.tool} ${menu.summary}` : menu.question || menu.tool}`.slice(0, 200));
  return { ok: true, note: word };
}

// 폰이 누른 그림 올리기 :: 그 세션이 띄운 기록에 있는 id 의 그림만. 못 올리면 까닭 한 줄
async function sendFile({ session, id }, s) {
  const to = `/ccm/file?session=${encodeURIComponent(session)}&id=${encodeURIComponent(id)}`;
  let p;
  try {
    const x = s?.sessionId && deps.shown?.(s.sessionId).find((y) => y.id === id && PICTURE.test(y.file));
    if (!x) throw new Error('띄운 기록에 없는 그림입니다');
    p = await deps.picture(x.file);
  } catch (e) { return call(to, { error: String(e.message || e).slice(0, 200) }); }
  return call(to, p.data, 30000, p.type);
}

async function tick() {
  if (busy || !deps) return;
  busy = true;
  try {
    const sessions = await deps.snapshot();
    const out = done.splice(0);
    let res;
    const mac = await deps.mac?.().catch(() => null) || null; // 이름 · 사용량 (폰 머리)
    const asks = await Promise.all(sessions.map((s) => (askable(s) && deps.tail ? deps.tail(s.sessionId).then(lastAsk, () => null) : null))); // 파일 끝만 읽고 캐시 (data.tailTurns)
    const menus = await Promise.all(sessions.map((s) => (s.state === 'blocked' && keyable(s) && deps.tail ? deps.tail(s.sessionId).then(menuOf, () => null) : null))); // 떠 있는 메뉴 (폰 허용 · 거절)
    try { res = await post('/ccm/sync', { sessions: sessions.map((s, i) => brief(s, asks[i], menus[i])), mac, done: out }); } catch { done.unshift(...out); return; }
    for (const c of res?.commands || []) {
      const r = await run(c, sessions.find((x) => x.id === c.session)).catch((e) => ({ ok: false, note: String(e.message || e) }));
      done.push({ id: c.id, ok: !!r.ok, note: String(r.note || '').slice(0, 200) });
    }
    for (const short of res?.views || []) { // 폰이 보고 있는 세션의 대화
      const s = sessions.find((x) => x.id === short);
      const tr = s?.sessionId && await deps.transcript?.(s.sessionId).catch(() => null);
      if (tr) await post('/ccm/view', { session: short, items: viewItems(tr.turns || [], 10, s.name || '', deps.shown?.(s.sessionId)) }).catch(() => {});
    }
    for (const f of res?.files || []) await sendFile(f, sessions.find((x) => x.id === f.session)).catch(() => {}); // 폰이 누른 그림 (옛 서버에는 없음)
  } catch { /* 창이 아직 없음 등 :: 다음 틱 */ } finally { busy = false; }
}

// 돌고 있는 틱은 끝나길 기다렸다가 한 번 더 (방금 바뀐 것을 바로 올릴 때)
async function syncNow() {
  for (let i = 0; busy && i < 100; i++) await new Promise((r) => setTimeout(r, 100));
  await tick();
}

// 깨우기 (12/2, quantum-mate api/ccm_wait.go) :: 서버에 대기 연결을 열어 두고, 깨면 곧장 sync. 15초 틱은 그대로 (목록)
// 서버가 모르거나 (404 · 405) 메인 PC 가 아니면 (409) 10분, 실패하면 15초 쉰다. 바로 돌아오는 응답이 이어져도 2초에 한 번까지. 끄면 쉬던 것도 바로 멈춤
const WAIT_MS = 35000; // 서버가 25초 붙잡음 + 여유
let waitGen = 0, nap = null;
const rest = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); nap = () => { clearTimeout(t); r(); }; });
async function waitLoop(gen) {
  while (timer && gen === waitGen) {
    const t0 = Date.now();
    let pause = 0;
    try {
      const r = await call('/ccm/wait', {}, WAIT_MS);
      if (!r) pause = EVERY; // 수집 토큰 없음
      else if (r.status === 404 || r.status === 405 || r.status === 409) pause = 600000; // 409 :: 메인 PC 가 아님 (풀리면 refuse 가 깨움)
      else if (!r.ok) pause = EVERY;
      else if ((await r.json())?.wake && timer && gen === waitGen) await syncNow();
    } catch { pause = EVERY; }
    pause = Math.max(pause, 2000 - (Date.now() - t0));
    if (pause > 0 && timer && gen === waitGen) await rest(pause);
  }
}

function setEnabled(on, d) {
  if (d) deps = d;
  clearInterval(timer); timer = null;
  waitGen++; nap?.(); // 돌던 대기는 멈춤
  refuse('');
  if (on && deps) { timer = setInterval(tick, EVERY); tick(); if (deps.wait) waitLoop(waitGen); }
  return !!timer;
}

// 입력 대기 · 작업 완료 → 내 알림함 (켜 둔 동안만)
// 백그라운드 또는 CCM 이 직접 연 터미널 · 대화 탭만 폰에 알린다.
// 폰은 푸시를 받자마자 /ccm 에서 질문 글 (needs · ask) 을 읽어 알림을 띄운다 :: 방금 바뀐 상태를 먼저 올린다 (돌고 있는 틱은 끝나길 기다림)
function alert(kind, s) {
  if (!timer || !s?.id || !['background', 'tab', 'chat'].includes(s.via)) return null;
  return (async () => {
    await syncNow();
    return post('/ccm/alert', { kind, session: s.id, name: s.name || '', body: String(s.body || '').slice(0, 1500) }).catch(() => null);
  })();
}

module.exports = { setEnabled, alert, tick, viewItems, lastAsk, menuOf, menuFull, lastSaid, mask, FORBID, setFetcher: (f) => { fetcher = f || ((...a) => fetch(...a)); } };
