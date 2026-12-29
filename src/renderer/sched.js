'use strict';
/* global $, el, S, api, shortPath, modelChoices, askConfirm, openSession, needsInput, isAway, foreign, swNext, swSay, swAt, SW_DOW, CCMY, ccmyThreadRender, ccmyPeek, onlyRoot, ONLY */
// 예약 창 :: 목록 · 등록 · 실행 기록 (한 dialog 안에서 바뀐다). 실행은 본체가 한다 (src/schedule.js)
const SC = { list: [], view: 'list', id: null, ed: null, auto: true };
const SC_ST = { ok: '완료', run: '실행 중', wait: '답 기다림', fail: '실패', skip: '건너뜀', left: '멈춤' }, SC_KIND = [['once', '한 번'], ['daily', '매일'], ['weekdays', '평일'], ['weekly', '매주'], ['monthly', '매월']];
const SC_PERM = { read: '읽고 보고만', edit: '파일 수정 허용', auto: '알아서 끝까지' };
const SC_MAX = [[30, '30분'], [60, '1시간'], [120, '2시간'], [240, '4시간'], [480, '8시간']];
// 정비 견본: 목표만 적는다 (어떻게 할지는 세션이 정한다). 공통 규칙 — 작업 폴더 · 시험 · 초안 PR — 은 본체가 붙인다
const SC_TPL = [['불안정한 시험 고치기', '될 때도 있고 안 될 때도 있는 시험을 찾아 근본 원인을 고쳐 줘. CI 기록이 있으면 그것으로 찾고, 없으면 여러 번 돌려서 찾아 줘. 기다리는 시간만 늘리거나 재시도로 덮지 마.', 1],
  ['안 쓰는 코드 지우기', '아무 데서도 쓰지 않는 코드 · 파일 · 의존성을 찾아 지워 줘. 이름으로 불러 쓰는 곳 (설정 · 동적 호출) 까지 확인하고, 확실한 것만 지워 줘. 애매한 것은 지우지 말고 목록으로 알려 줘.', 2],
  ['문서 최신화', '문서 (README 포함) 가 지금 코드와 다른 곳을 찾아 고쳐 줘. 명령 · 옵션 · 경로 · 설정 이름은 코드에서 확인해 줘. 새 문서는 만들지 마.', 3],
  ['CI 시간 줄이기', '최근 CI 기록을 보고 가장 오래 걸리는 단계를 찾아 줄여 줘. 시험을 빼거나 검사를 약하게 하지 말고, 줄이기 전과 뒤의 시간을 재서 알려 줘.', 4]];
const scMin = (r) => (r.end && r.state !== 'skip' ? `${Math.max(1, Math.round((r.end - r.at) / 60000))}분` : '');
const scDot = (r) => el('span', { class: `sc-s ${r.state}` }, el('i'), SC_ST[r.state]);
const scLogo = () => el('img', { src: 'who-icons/claude.png', alt: 'Claude' });
const scLeft = (t) => { const m = Math.max(1, Math.round((t - Date.now()) / 60000)), h = Math.floor(m / 60); return h >= 48 ? `${Math.floor(h / 24)}일 뒤` : h ? `${h}시간 ${m % 60}분 뒤` : `${m}분 뒤`; };
const scGet = () => SC.list.find((s) => s.id === SC.id);
const scGo = (view, id = null) => { SC.view = view; SC.id = id; schedDraw(); };

function scOpenRun(r) { // the session may be missing from the list for a moment, or deleted
  const s = S.sessions.find((x) => x.sessionId === r.sessionId || (x.short === r.id && !isAway(x)));
  if (!s) return askConfirm('그때의 세션이 없습니다. 지웠거나 보관했을 수 있습니다.', { title: '세션 없음', notice: true });
  $('#dlg-sched').close(); openSession(s.sessionId);
}
const scOpenBtn = (r) => (r.id ? el('button', { class: r.state === 'wait' ? 'warn' : '', text: r.state === 'wait' ? '답하기' : '열기', onclick: (e) => { e.stopPropagation(); scOpenRun(r); } }) : el('span'));
async function scRun(id, at = id) {
  const r = await api.schedRun(id); if (r.error) await askConfirm(r.error, { title: '실행하지 못했습니다', notice: true });
  if (at) scGo('runs', id);
}

function scListView() {
  const next = SC.list.filter((s) => s.on && s.next).sort((a, b) => a.next - b.next)[0];
  return [el('div', { class: 'sc-hd' }, el('h3', { text: '예약' }), el('small', { text: `이 PC 에서 도는 예약 ${SC.list.length}개` }), el('span', { class: 'g' }), el('button', { class: 'primary', text: '+ 새 예약', onclick: () => scEdit() }), scX()),
    SC.auto ? null : el('div', { class: 'sc-next', text: '개발용 앱(DEV)에서는 시각이 되어도 실행하지 않습니다. 「지금 실행」만 됩니다.' }),
    next ? el('div', { class: 'sc-next' }, el('small', { text: '다음 실행' }), el('b', { text: `${swAt(next.next)} · ${next.name}` }), el('small', { text: scLeft(next.next) })) : null,
    el('div', { class: 'sc-body' }, ...SC.list.map((s) => { const r = s.runs[0];
      return el('div', { class: 'sc-row' + (s.on ? '' : ' off') }, scLogo(), el('button', { class: 'nm', 'aria-label': `${s.name} 기록 보기`, onclick: () => scGo('runs', s.id) }, el('b', { text: s.name }), el('small', { text: `${SC_PERM[s.perm]} · ${shortPath(s.cwd)}` })),
        el('div', {}, swSay(s.when), el('small', { text: s.on && s.next ? `다음 ${swAt(s.next)}` : s.when.kind === 'once' && r ? '실행함' : '꺼 둠' })),
        el('div', {}, s.why ? el('span', { class: 'sc-s fail' }, el('i'), s.why) : r ? el('div', {}, scDot(r), el('small', { text: [swAt(r.at), scMin(r)].filter(Boolean).join(' · ') })) : el('small', { text: '아직 실행 전' })),
        el('input', { type: 'checkbox', class: 'st-sw', 'aria-label': `${s.name} 켜기`, checked: s.on ? '' : undefined, onchange: async (e) => { const x = await api.schedSet(s.id, e.target.checked); if (x.error) { await askConfirm(x.error, { title: '켜지 못했습니다', notice: true }); schedDraw(); } } })); }),
    SC.list.length ? null : el('div', { class: 'sc-none' }, el('b', { text: '아직 예약이 없습니다' }), el('p', { text: '아침마다 저장소 점검, 매주 할 일 정리처럼 되풀이하는 일을 맡겨 보세요. CCMy 에게 말로 부탁해도 됩니다.' }))),
    el('div', { class: 'sc-ft' }, el('small', { text: 'CCM 이 켜져 있을 때 실행합니다 · 놓친 예약은 다시 켰을 때 한 번만 실행합니다' }))];
}
const scX = () => el('button', { class: 'pl-x', 'aria-label': '닫기', text: '×', onclick: () => $('#dlg-sched').close() });

function scRunsView() {
  const s = scGet(); if (!s) { SC.view = 'list'; return scListView(); }
  const did = s.runs.filter((r) => r.state !== 'skip'), ok = did.filter((r) => r.state === 'ok'), mins = ok.map((r) => r.end - r.at).sort((a, b) => a - b), mid = mins[mins.length >> 1], top = Math.max(1, ...s.runs.map((r) => (r.end || r.at) - r.at));
  const cell = (k, v) => el('div', {}, el('small', { text: k }), el('b', { text: v }));
  return [el('div', { class: 'sc-hd' }, el('button', { class: 'pl-x back', 'aria-label': '예약 목록으로', text: '‹', onclick: () => scGo('list') }), scLogo(), el('div', { class: 'g' }, el('h3', { text: s.name }), el('small', { text: `${swSay(s.when)} · ${SC_PERM[s.perm]} · ${shortPath(s.cwd)}` })),
    el('button', { text: '고치기', onclick: () => scEdit(s) }), el('button', { text: '지금 실행', disabled: s.runs[0]?.state === 'run' ? '' : undefined, onclick: (e) => { e.target.disabled = true; scRun(s.id); } }), scX()),
  el('div', { class: 'sc-next sum' }, cell(`최근 ${did.length}번`, `${ok.length}번 완료`), mid ? cell('보통 걸린 시간', `${Math.max(1, Math.round(mid / 60000))}분`) : null, cell('다음', s.on && s.next ? swAt(s.next) : s.why || '꺼 둠'),
    el('div', { class: 'sc-bars', 'aria-hidden': 'true' }, ...s.runs.slice(0, 14).reverse().map((r) => { const b = el('i', { class: r.state }); b.style.height = `${r.state === 'skip' ? 5 : 8 + 26 * (((r.end || r.at) - r.at) / top)}px`; return b; }))),
  el('div', { class: 'sc-body' }, ...s.runs.map((r) => el('div', { class: 'sc-run' }, el('span', { class: 'at', text: swAt(r.at) }), scDot(r), el('span', { class: 'nt', text: r.note || (r.state === 'run' ? '실행하고 있습니다' : ''), 'data-tip': (r.note || '').length > 40 ? r.note : undefined }), el('small', { text: scMin(r) || '—' }), el('span', { class: 'bt' }, r.pr ? el('button', { text: 'PR', 'data-tip': r.pr, onclick: () => window.open(r.pr) }) : null, scOpenBtn(r)))),
    s.runs.length ? null : el('div', { class: 'sc-none' }, el('p', { text: '아직 실행한 적이 없습니다.' }))),
  el('div', { class: 'sc-ft' }, el('small', { class: 'g', text: '열면 그때의 세션에서 이어서 물을 수 있습니다' }), el('button', { class: 'danger', text: '예약 지우기', onclick: async () => { if (await askConfirm(`"${s.name}" 예약을 지울까요?\n지금까지 실행한 세션과 대화 기록은 남고, 세션 찾기에서 이름으로 찾을 수 있습니다.`, { title: '예약 지우기', ok: '지우기' })) { await api.schedRemove(s.id); scGo('list'); } } }))];
}

function scEdit(s) {
  const d = new Date(Date.now() + 864e5), ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, last = S.sessions.find((x) => x.sessionId === S.sel && !isAway(x));
  SC.ed = s ? { id: s.id, on: s.on, name: s.name, task: s.task, cwd: shortPath(s.cwd), model: s.model, perm: s.perm, limit: s.limit, max: s.max || 30, when: { date: ymd, dow: 1, day: 1, ...s.when } }
    : { name: '', task: '', cwd: last?.cwd ? shortPath(last.cwd) : '', model: '', perm: 'read', limit: 80, max: 30, when: { kind: 'weekdays', time: '09:00', date: ymd, dow: 1, day: 1 } };
  scGo('edit', s?.id || null);
}
function scEditView() {
  const e = SC.ed, w = e.when, err = el('div', { class: 'pl-err', hidden: '' }), calc = el('div', { class: 'sc-calc' }), extra = el('span', { class: 'sc-ex' });
  const set = (k) => (x) => { e[k] = x.target.value; }, sel = (label, value, opts, fn) => { const n = el('select', { 'aria-label': label, onchange: (x) => fn(x.target.value) }, ...opts.map(([v, t]) => el('option', { value: v, text: t }))); n.value = String(value); return n; };
  const when = () => { // the next three, as it will really run
    const at = []; try { for (let t = Date.now(); at.length < (w.kind === 'once' ? 1 : 3);) { t = swNext(w, t); if (!t) break; at.push(swAt(t)); } } catch { /* a time half typed */ }
    calc.textContent = at.length ? `다음 실행: ${at.join(' · ')}` : '이미 지난 시각입니다'; calc.classList.toggle('bad', !at.length);
  };
  const more = () => { extra.replaceChildren(...[w.kind === 'once' ? el('input', { type: 'date', 'aria-label': '날짜', value: w.date, oninput: (x) => { if (x.target.value) { w.date = x.target.value; when(); } } })
    : w.kind === 'weekly' ? sel('요일', w.dow, SW_DOW.map((t, i) => [i, `${t}요일`]), (v) => { w.dow = Number(v); when(); }) : w.kind === 'monthly' ? sel('며칠', w.day, Array.from({ length: 31 }, (_, i) => [i + 1, `${i + 1}일`]), (v) => { w.day = Number(v); when(); }) : null].filter(Boolean)); when(); };
  const pick = (list, now, fn, cls) => { const box = el('div', { class: cls, role: 'group' }, ...list.map(([v, ...x]) => el('button', { type: 'button', 'aria-pressed': String(v === now), onclick: (ev) => { for (const b of box.children) b.setAttribute('aria-pressed', String(b === ev.currentTarget)); fn(v); } }, ...x))); return box; };
  const max = sel('시간 한도', e.max, SC_MAX, (v) => { e.max = Number(v); });
  const cwd = el('input', { class: 'mono', 'aria-label': '폴더', value: e.cwd, spellcheck: false, placeholder: '~/workspace/…', oninput: set('cwd') });
  const model = el('select', { 'aria-label': '모델', onchange: set('model') }), fill = () => { model.replaceChildren(...['', ...new Set([e.model, ...modelChoices('default', fill)].filter(Boolean))].map((v) => el('option', { value: v, text: v || '기본 모델' }))); model.value = e.model; };
  const save = async (over = {}) => { err.hidden = true; const r = await api.schedSave({ ...e, ...over }).catch((x) => ({ error: x.message })); if (r.error) { err.hidden = false; err.textContent = r.error; return null; } return r.id; };
  fill(); more();
  const tpl = ([name, task, dow]) => { // text of the user's own stays: the example goes under it
    const own = e.task.trim() && !SC_TPL.some((t) => t[1] === e.task); Object.assign(e, { name: e.name && !SC_TPL.some((t) => t[0] === e.name) ? e.name : name, task: own ? `${e.task.trim()}\n${task}` : task, perm: 'auto', max: Math.max(e.max, 120) }); Object.assign(w, { kind: 'weekly', dow, time: '07:00' }); schedDraw();
  };
  return [el('div', { class: 'sc-hd' }, el('h3', { class: 'g', text: e.id ? '예약 고치기' : '새 예약' }), scX()),
    el('div', { class: 'sc-body form' }, e.id ? null : el('div', { class: 'sc-tpl' }, el('small', { text: '정비 견본' }), ...SC_TPL.map((t) => el('button', { type: 'button', 'aria-pressed': String(e.task === t[1]), text: t[0], onclick: () => tpl(t) }))), el('label', { text: '할 일', for: 'sc-task' }), el('textarea', { id: 'sc-task', rows: 4, text: e.task, placeholder: '예: 최근 커밋을 읽고 위험해 보이는 부분을 정리해 줘', oninput: set('task') }),
      el('div', { class: 'two' }, el('div', {}, el('label', { text: '이름' }), el('input', { 'aria-label': '이름', maxlength: 60, value: e.name, placeholder: '아침 저장소 점검', oninput: set('name') })),
        el('div', {}, el('label', { text: '폴더' }), el('div', { class: 'sc-dir' }, cwd, el('button', { type: 'button', text: '찾기', onclick: async () => { const p = await api.pickDir(); if (p) e.cwd = cwd.value = shortPath(p); } })))),
      el('label', { text: '언제' }), el('div', { class: 'sc-line' }, pick(SC_KIND, w.kind, (v) => { w.kind = v; more(); }, 'sc-chips'), el('span', { class: 'g' }), extra, el('input', { type: 'time', 'aria-label': '시각', value: w.time, oninput: (x) => { if (x.target.value) { w.time = x.target.value; when(); } } })), calc,
      el('label', { text: '누구로' }), el('div', { class: 'sc-line' }, el('span', { class: 'sc-who' }, scLogo(), 'Claude'), el('span', { class: 'g' }), model),
      el('label', { text: '어디까지 허용할까요' }), pick([['read', el('b', { text: SC_PERM.read }), el('small', { text: '파일을 고치거나 명령을 실행하지 못합니다 · 웹 검색은 합니다' })], ['edit', el('b', { text: SC_PERM.edit }), el('small', { text: '이 폴더 안의 파일을 묻지 않고 고칩니다 (삭제 포함) · 그 밖의 명령은 물어봅니다' })], ['auto', el('b', { text: SC_PERM.auto }), el('small', { text: '별도 폴더와 브랜치에서 명령 · 시험 · 커밋까지 묻지 않고, 초안 PR 로 올립니다 · 머지는 하지 않습니다' })]], e.perm, (v) => { e.perm = v; if (v === 'auto' && e.max < 120) { e.max = 120; max.value = '120'; } }, 'sc-opts'),
      el('label', { text: '안전장치' }), el('div', { class: 'sc-safe' }, el('span', { text: '✓ 앞 실행이 안 끝났으면 건너뜀' }), el('span', { text: '✓ 3번 연속 실패하면 멈춤' }), el('span', {}, '✓ ', max, ' 넘으면 멈추고 알림'), el('span', {}, '✓ Claude 사용량이 ', sel('사용량 한도', e.limit, [60, 70, 80, 90, 100].map((n) => [n, n === 100 ? '넘어도 실행' : `${n}% 넘으면 건너뜀`]), (v) => { e.limit = Number(v); }))), err),
    el('div', { class: 'sc-ft' }, el('button', { text: '지금 한 번 시험', 'data-tip': e.id ? '고친 내용을 저장하고 바로 한 번 실행합니다' : '꺼 둔 채로 저장하고 바로 한 번 실행합니다. 결과를 본 뒤 목록에서 켜세요', onclick: async (ev) => { const b = ev.currentTarget; b.disabled = true; const id = await save(e.id ? {} : { on: false }); b.disabled = false; if (id) scRun(id); } }), el('span', { class: 'g' }), el('button', { text: '취소', onclick: () => (e.id ? scGo('runs', e.id) : scGo('list')) }), el('button', { class: 'primary', text: e.id ? '저장' : '예약하기', onclick: async () => { if (await save()) scGo('list'); } }))];
}

function schedDraw() {
  const d = $('#dlg-sched'); if (!d.open) return;
  const y = d.querySelector('.sc-body')?.scrollTop || 0, was = d.dataset.view; d.dataset.view = SC.view;
  d.replaceChildren(...(SC.view === 'edit' ? scEditView() : SC.view === 'runs' ? scRunsView() : scListView()).filter(Boolean));
  if (was === SC.view) d.querySelector('.sc-body').scrollTop = y;
}
function schedBadge() { // how many runs wait for an answer
  const n = SC.list.filter((s) => s.runs.some((r) => r.state === 'wait')).length, b = $('#btn-sched');
  b.dataset.tip = `예약${n ? ` · 답을 기다림 ${n}` : ''}`; b.replaceChildren(b.querySelector('svg'), n ? el('span', { class: 'cnt' }, el('i', { text: String(n) })) : '');
}
async function schedLoad() {
  try { Object.assign(SC, await api.schedList()); } catch { return; }
  schedBadge(); if (SC.view !== 'edit') schedDraw(); // a half-written form stays
}
function schedOpen() { SC.view = 'list'; const d = $('#dlg-sched'); if (!d.open) d.showModal(); schedDraw(); schedLoad(); }
$('#btn-sched').onclick = schedOpen;
api.onSchedChanged(schedLoad);
api.onSchedAlert(({ name, text, sessionId }) => { // what the session itself cannot tell: could not start, stopped for time, turned off
  CCMY.msgs.push({ who: 'bot', text, sessionId, cap: `예약 · ${name}`, kind: 'needs', at: Date.now() }); ccmyThreadRender(); ccmyPeek(`예약 · ${name}`);
  try { new Notification(`예약: ${name}`, { body: text }).onclick = () => { api.focusWindow(); schedOpen(); }; } catch { /* notifications unavailable */ }
});
schedLoad();
