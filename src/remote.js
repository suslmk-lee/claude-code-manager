'use strict';
// 폰 원격 (QuantumMate 모바일, 2026-11-28) :: 세션 목록을 QuantumMate 서버에 올리고, 폰에서 보낸 지시를 받아 세션에 입력한다.
// 서버 :: quantum-mate server/internal/api/ccm.go. 인증은 팀앱이 둔 collect.json 의 수집 토큰 (appusage.js 와 같음)
//   POST /ccm/sync {sessions, done} → {commands: [{id, session, body}]}   15초마다, 켜 둔 동안만 (모양 › 알림 › 폰 원격)
//   POST /ccm/alert {kind: needs|done, session, name, body}               입력 대기 · 작업 완료 (켜 둔 동안만)
// 지시는 실행 중인 백그라운드 세션 (canSend) 에만 넣는다. 결과는 다음 sync 의 done 으로 보고. 실패는 조용히 버리고 다음 틱에 다시
// ponytail: 폴링 15초 :: 서버가 SSE 를 주면 그때 바꾼다
const { collect } = require('./appusage');
// 폰 지시 금지 목록 (11/29 사용자 결정) :: CCMy 이어서 진행 (ccmy.js FORBID, 사람 확인 없이 AI 가 답함) 보다 좁다.
// 폰 지시는 사람이 직접 쓰고 앱이 보내기 전에 확인 창을 띄우므로 머지 · push · PR · 릴리스는 허용.
// 계속 막는 것 :: 배포 · 삭제 · 강제 push · reset --hard · 결제 · 메일 · 슬랙 · 게시 (되돌리기 어렵거나 바깥으로 나가는 일)
// 앱 (quantum-mate-mobile lib/screens/quick.dart) 에 같은 목록이 있다 :: 바꾸면 둘 다
const FORBID = /배포|deploy|삭제|지우|지워|delete|remove|rm\s+-|drop\s|truncate|reset\s+--hard|force|push\s+-f\b|결제|구매|payment|purchase|메일|e-?mail|게시|publish|발송|슬랙|slack/i;

const EVERY = 15000;
let fetcher = (...a) => fetch(...a);
let deps = null; // { snapshot: () => Promise<session[]>, send: ({short, cwd, text, profile}) => Promise, notice: (title, body) => void, mac: () => Promise<{host, usage}> }
let timer = null, busy = false;
const done = []; // 다음 sync 에 보낼 결과

async function post(path, body) {
  const c = collect();
  if (!c) return null;
  const r = await fetcher(c.endpoint.replace(/\/+$/, '') + path, {
    method: 'POST', headers: { authorization: 'Bearer ' + c.token, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  return r.ok && r.status !== 204 ? r.json() : null;
}

// 폰에 보일 만큼만 :: 폴더 경로는 마지막 이름만
const brief = (s) => ({ id: s.id, name: s.name, folder: String(s.cwd || '').split(/[\\/]/).filter(Boolean).pop() || '', state: s.state,
  needs: s.needs, detail: s.detail ? String(s.detail).slice(0, 300) : null, canSend: !!s.canSend, lastActivity: s.lastActivity,
  branch: s.branch || null, since: s.since || null }); // since :: 작업 중이 된 시각 (ms), 폰이 경과 시간을 센다

// 세션 상세 (폰, 11/29) :: 폰이 보고 있는 세션만 (sync 응답 views), 최근 10턴 · 한 턴 1,500자, 도구는 이름 · 대상 · 성공 여부만 (출력 제외), 비밀값 가림
// 서버는 요청 후 10분이 지나면 지운다 (quantum-mate api/ccm_view.go)
const SECRET = /(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{16,}|qm[a-z]_[A-Za-z0-9_-]{12,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$))/g;
const mask = (t) => String(t || '').replace(SECRET, '••••').replace(/((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*)["']?[^\s"',]{6,}/gi, '$1••••');
// 사람이 쓰지 않은 글 :: 하네스가 세션에 넣는 알림 · 시스템 안내 · 슬래시 명령 기록 (폰 상세에서 내 지시처럼 보이던 것)
const SYS = /<(system-reminder|task-notification|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g;
const human = (t) => String(t || '').replace(SYS, '').trim();
const cut = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
function viewItems(turns, maxTurns = 10) {
  const items = [];
  for (const t of turns) {
    if (t.role === 'user') { const tx = human(t.text); if (tx) items.push({ k: 'me', text: cut(mask(tx), 1500), ts: t.ts }); }
    else if (t.role === 'assistant') items.push({ k: 'ai', text: cut(mask(t.text), 1500), ts: t.ts });
    else if (t.role === 'tool') items.push({ k: 'tool', name: t.name, text: cut(mask(String(t.text || '').split('\n')[0]), 120), ts: t.ts });
    else if (t.role === 'result') { const open = items.find((x) => x.k === 'tool' && x.ok === undefined); if (open) open.ok = !t.isError; } // 결과는 성공 여부만
  }
  let n = 0, start = 0; // 끝에서 10번째 내 지시부터
  for (let i = items.length - 1; i >= 0; i--) if (items[i].k === 'me' && ++n === maxTurns) { start = i; break; }
  return items.slice(start).slice(-150);
}

async function tick() {
  if (busy || !deps) return;
  busy = true;
  try {
    const sessions = await deps.snapshot();
    const out = done.splice(0);
    let res;
    const mac = await deps.mac?.().catch(() => null) || null; // 이름 · 사용량 (폰 머리)
    try { res = await post('/ccm/sync', { sessions: sessions.map(brief), mac, done: out }); } catch { done.unshift(...out); return; }
    for (const c of res?.commands || []) {
      const s = sessions.find((x) => x.id === c.session);
      if (!s?.canSend) { done.push({ id: c.id, ok: false, note: s ? '실행 중인 백그라운드 세션이 아닙니다' : '세션을 찾지 못했습니다' }); continue; }
      const hit = FORBID.exec(String(c.body));
      if (hit) { done.push({ id: c.id, ok: false, note: `되돌리기 어려운 일("${hit[0]}")은 폰에서 시킬 수 없습니다. PC에서 직접 해 주세요` }); deps.notice?.(`폰 지시를 막았습니다 :: ${s.name}`, String(c.body).slice(0, 200)); continue; }
      try {
        await deps.send({ short: s.id, cwd: s.cwd, text: c.body, profile: s.profile });
        done.push({ id: c.id, ok: true, note: '' });
        deps.notice?.(`폰에서 보낸 지시 :: ${s.name}`, c.body.slice(0, 200));
      } catch (e) { done.push({ id: c.id, ok: false, note: String(e.message || e).slice(0, 200) }); }
    }
    for (const short of res?.views || []) { // 폰이 보고 있는 세션의 대화
      const s = sessions.find((x) => x.id === short);
      const tr = s?.sessionId && await deps.transcript?.(s.sessionId).catch(() => null);
      if (tr) await post('/ccm/view', { session: short, items: viewItems(tr.turns || []) }).catch(() => {});
    }
  } catch { /* 창이 아직 없음 등 :: 다음 틱 */ } finally { busy = false; }
}

function setEnabled(on, d) {
  if (d) deps = d;
  clearInterval(timer); timer = null;
  if (on && deps) { timer = setInterval(tick, EVERY); tick(); }
  return !!timer;
}

// 입력 대기 · 작업 완료 → 내 알림함 (켜 둔 동안만)
function alert(kind, s) {
  if (!timer || !s?.id) return null;
  return post('/ccm/alert', { kind, session: s.id, name: s.name || '', body: String(s.body || '').slice(0, 1500) }).catch(() => null);
}

module.exports = { setEnabled, alert, tick, viewItems, mask, FORBID, setFetcher: (f) => { fetcher = f || ((...a) => fetch(...a)); } };
