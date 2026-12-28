'use strict';
/* global S, $, el, api, LOOK, applyLook, svgIcon, ICON, modelLabel, isAnthropicModel, isAway, ccmyModel, ccmyApplyLook, ccmyNewOpts, cliKey */
// What the boxes to type in share (CCMy 모드 and CCMy's own panel): the menu that opens over them, the choice of model · 생각 깊이 ·
// 권한, and the list of skills after a leading /.
let pickPop = null;
function pickClose() { if (!pickPop) return; const p = pickPop; pickPop = null; p.box.remove(); p.at.setAttribute?.('aria-expanded', 'false'); document.removeEventListener('mousedown', p.out, true); removeEventListener('resize', pickClose); removeEventListener('blur', pickClose); }
// rows: { text, note, icon, on, fn } · { title } · { foot } · { seg: [{ text, on, fn }] } (one line of choices; picking one leaves the menu open); at: the button it belongs to. The focus goes in, and back to `at` on Esc.
function pickMenu(at, rows, { keepFocus = false, cls = '' } = {}) {
  const again = pickPop?.at === at && !keepFocus; pickClose(); if (again) return null;
  const done = (r) => { pickClose(); if (!keepFocus) (at.closest('.ccmy-ask')?.querySelector('textarea') || at).focus(); r.fn(); };
  const box = el('div', { class: `pick ${cls}`, role: 'menu', onkeydown: (e) => {
    const all = [...box.querySelectorAll('button')], i = all.indexOf(document.activeElement);
    if (/^Arrow/.test(e.key)) { e.preventDefault(); all[(i + (/Down|Right/.test(e.key) ? 1 : -1) + all.length) % all.length]?.focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); pickClose(); at.focus?.(); }
  } }, ...rows.filter(Boolean).map((r) => r.title ? el('h6', { text: r.title }) : r.foot ? el('p', { class: r.warn ? 'warn' : '', text: r.foot })
    : r.seg ? el('div', { class: 'pick-seg' }, ...r.seg.map((x) => el('button', { role: 'menuitemradio', 'aria-checked': String(!!x.on), text: x.text, onclick: (e) => { for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); x.fn(); } })))
    : el('button', { role: r.on == null ? 'menuitem' : 'menuitemradio', ...(r.on == null ? {} : { 'aria-checked': String(!!r.on) }), onclick: () => done(r) },
      r.icon || null, el('span', {}, el('b', { text: r.text }), r.note ? el('small', { text: r.note }) : null), r.on ? svgIcon(ICON.check) : null)));
  document.body.append(box);
  const r = at.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, up = r.top - h - 6;
  box.style.left = `${Math.max(8, Math.min(keepFocus || r.left + w < innerWidth - 8 ? r.left : r.right - w, innerWidth - w - 8))}px`;
  box.style.top = `${up >= 8 ? up : Math.min(r.bottom + 6, innerHeight - h - 8)}px`;
  const out = (e) => { if (!box.contains(e.target) && !at.contains(e.target)) pickClose(); };
  pickPop = { box, at, out }; at.setAttribute?.('aria-expanded', 'true');
  document.addEventListener('mousedown', out, true); addEventListener('resize', pickClose); addEventListener('blur', pickClose);
  if (!keepFocus) (box.querySelector('[aria-checked=true]') || box.querySelector('button'))?.focus();
  return box;
}

// The box round a textarea. One line to begin with, the buttons at its ends. Words that no longer fit take the whole width over the
// buttons: the line glides from behind them to the top left, and the box grows with each line (style.css .ccmy-ask). Where the buttons
// leave too little room for words it has the two rows from the start. box.fit(): after the text changed
function pickFlow(ta, { top = [], left = [], right = [] }) {
  const l = el('div', { class: 'ccmy-ask-row' }, ...left), r = el('div', { class: 'ccmy-ask-row' }, ...right);
  const box = el('div', { class: 'ccmy-ask', onclick: (e) => { if (!e.target.closest('button, .att')) ta.focus(); } }, el('div', { class: 'ccmy-ask-top' }, ...top), ta, l, r);
  let moves = [], sig = '';
  const at = () => { const b = box.getBoundingClientRect(), t = ta.getBoundingClientRect(), p = getComputedStyle(ta); return { h: b.height, x: t.left + parseFloat(p.paddingLeft), y: t.top + parseFloat(p.paddingTop) - b.bottom }; };
  box.fit = (move = true) => {
    for (const a of moves) a.cancel(); moves = [];
    const was = at(), scroll = ta.scrollTop;
    box.classList.remove('tall'); ta.style.height = 'auto';
    box.classList.toggle('tall', ta.clientWidth < 170 || (!!ta.value && ta.scrollHeight > 44)); // 44: a second line at the width between the buttons
    ta.style.height = ta.scrollHeight + 'px'; ta.scrollTop = scroll; // max-height stops it, then it scrolls
    const now = at(), o = { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' };
    if (!move || !was.h || Math.abs(was.h - now.h) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    moves = [box.animate([{ height: was.h + 'px' }, { height: now.h + 'px' }], o), ta.animate([{ transform: `translate(${was.x - now.x}px, ${was.y - now.y}px)` }, { transform: 'none' }], o)];
  };
  // shown, another width, or a button that says something else now (a folder, a model)
  const ro = new ResizeObserver(() => { const w = [box, l, r].map((x) => x.clientWidth).join(); if (box.clientWidth && w !== sig) { sig = w; box.fit(false); } });
  for (const x of [box, l, r]) ro.observe(x);
  return box;
}

const PICK_FOR = { fable: '가장 어렵고 긴 일', opus: '대부분의 개발 작업', sonnet: '빠르고 가벼운 작업', haiku: '간단한 일, 사용량이 가장 적음' };
const PICK_EFFORT = { low: '낮음', medium: '중간', high: '높음', xhigh: '아주 높음', max: '최대' };
const PICK_PERM = { auto: ['자동', '안전한 일은 묻지 않고, 위험해 보이면 멈춥니다'], acceptEdits: ['파일 수정 허용', '파일은 바로 고치고, 명령은 물어봅니다'], plan: ['계획 먼저', '고치기 전에 계획을 보여 줍니다'], manual: ['매번 묻기', '고치거나 실행할 때마다 물어봅니다'] };
const pickPerm = (v) => ({ default: '매번 묻기', bypassPermissions: '모두 허용', dontAsk: '묻지 않음' })[v] || PICK_PERM[v]?.[0] || '';
const pickFamily = (m) => /^(?:claude-)?([a-z]+)/.exec(m || '')?.[1] || '';
const pickModels = () => ($('#new-member-model').__opts || []).map((o) => o.value).filter((v) => /^claude-/.test(v)); // the 새 세션 list, newest of each family first
const pickName = (m) => { const f = pickFamily(m); return /^claude-/.test(m) ? modelLabel(m) : PICK_FOR[f] ? f[0].toUpperCase() + f.slice(1) : m; };
const pickLogo = (k) => el('img', { class: 'who', src: agentIcon(k), alt: '' });
const pickBtn = (cls, tip, open) => el('button', { type: 'button', class: 'pick-bt ' + cls, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-tip': tip, onclick: (e) => open(e.currentTarget) });
const pickFace = (b, ...kids) => { const sig = kids.map((k) => k?.textContent ?? k).join('|'); if (b.dataset.sig === sig) return; b.dataset.sig = sig; b.replaceChildren(...kids.filter(Boolean), svgIcon(ICON.down)); };

// the two buttons at the right of a box. get() → { model, effort, permissionMode, last? }; set(part): what was picked
function pickOpts(get, set, foot) {
  const model = pickBtn('p-model', '모델과 생각 깊이', (at) => {
    const o = get(), ids = pickModels(), top = ids.filter((m, i) => ids.findIndex((x) => pickFamily(x) === pickFamily(m)) === i), old = ids.filter((m) => !top.includes(m));
    const row = (m) => ({ text: modelLabel(m), note: top.includes(m) ? PICK_FOR[pickFamily(m)] : '', on: o.model ? o.model === m || (!/^claude-/.test(o.model) && top.includes(m) && pickFamily(o.model) === pickFamily(m)) : o.last === m, fn: () => put({ model: m }) });
    pickMenu(at, [{ title: '생각 깊이' }, { seg: [...('last' in o ? [] : [['', '기본']]), ...Object.entries(PICK_EFFORT)].map(([v, t]) => ({ text: t, on: (o.effort || '') === v, fn: () => put({ effort: v }) })) }, { title: '모델' }, 'last' in o ? null : { text: '기본 모델', note: 'Claude Code 설정을 따릅니다', on: !o.model, fn: () => put({ model: '' }) }, ...top.map(row), ...(old.length ? [{ title: '이전 모델' }, ...old.map(row)] : []),
      foot ? { foot } : null])?.classList.add('wide');
  });
  const perm = pickBtn('p-perm', '권한: 묻지 않고 해도 되는 범위', (at) => {
    const o = get();
    pickMenu(at, [{ title: '권한' }, 'last' in o ? null : { text: '기본', note: 'Claude Code 설정을 따릅니다', on: !o.permissionMode, fn: () => put({ permissionMode: '' }) },
      ...Object.entries(PICK_PERM).map(([v, [t, n]]) => ({ text: t, note: n, on: o.permissionMode === v || (v === 'manual' && o.permissionMode === 'default'), fn: () => put({ permissionMode: v }) })), foot ? { foot } : null]);
  });
  const draw = () => { const o = get(); pickFace(model, el('span', { text: pickName(o.model || o.last || '') || '기본 모델' }), o.effort ? el('em', { text: PICK_EFFORT[o.effort] || o.effort }) : null); pickFace(perm, el('span', { text: pickPerm(o.permissionMode) || '기본 권한' })); };
  const put = (part) => { set(part); draw(); };
  draw();
  return { model, perm, draw };
}
// a new session on this PC or a 원격 PC: the options kept by the 새 세션 dialog, which CCMy starts sessions with too
function pickNew() { const o = ccmyNewOpts(); return { model: isAnthropicModel(o.model) || PICK_FOR[pickFamily(o.model)] ? o.model : '', effort: o.effort || '', permissionMode: o.permissionMode || '' }; }
function pickNewSet(part) {
  let o = {}; try { o = JSON.parse(localStorage.getItem('newSessionOpts') || '{}'); } catch { /* none kept */ }
  localStorage.setItem('newSessionOpts', JSON.stringify({ ...o, mode: 'bg', profile: '', ...pickNew(), ...part }));
}
// CCMy's own model
function pickCcmy() {
  const b = pickBtn('p-model', 'CCMy가 쓰는 모델', (at) => pickMenu(at, [{ title: 'CCMy의 모델' }, ...['haiku', 'sonnet', 'opus', 'fable'].map((m) => ({ text: pickName(m), note: PICK_FOR[m], on: ccmyModel() === m, fn: () => { if (ccmyModel() === m) return; LOOK.ccmyModel = m; applyLook(); ccmyApplyLook(true); } })),
    { foot: '바꾸면 지금 대화를 비우고 새로 시작합니다', warn: true }]));
  return { model: b, draw: () => pickFace(b, el('span', { text: pickName(ccmyModel()) })) };
}

// ---------- skills after a leading / ----------
const pickSkillsKept = new Map(); // where → { at, list }
async function pickSkills(where) {
  const key = `${where.profile || ''}:${where.cwd || ''}`, had = pickSkillsKept.get(key);
  if (had && Date.now() - had.at < 60000) return had.list;
  const list = await api.onlySkills(where).catch(() => []); pickSkillsKept.set(key, { at: Date.now(), list }); return list;
}
// a list that follows what is typed. find() → the menu's rows (or a promise of them), null: nothing to list now.
// Returns the key handler the box calls first: true = the key was for the list
function pickTyped(ta, find) {
  let box = null, sel = 0, n = 0;
  const close = () => { if (box && pickPop?.box === box) pickClose(); box = null; };
  const mark = () => { const all = [...box.querySelectorAll('button')]; all.forEach((b, i) => b.classList.toggle('sel', i === sel)); all[sel]?.scrollIntoView({ block: 'nearest' }); };
  const show = async () => {
    const my = ++n, rows = await find(); if (my !== n || !ta.isConnected) return;
    close(); if (!rows) return;
    box = pickMenu(ta.closest('.ccmy-ask'), rows, { keepFocus: true, cls: 'skills' }); // its height is known before its place is
    sel = 0; if (box.querySelector('button')) mark();
  };
  ta.addEventListener('input', show); ta.addEventListener('blur', () => setTimeout(() => { if (box && !box.contains(document.activeElement)) close(); }, 150));
  return (e) => {
    if (!box || pickPop?.box !== box || e.isComposing) return false;
    const all = box.querySelectorAll('button');
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return true; }
    if (!all.length) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length; mark(); return true; }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); all[sel].click(); return true; }
    return false;
  };
}
// which AI, and on which PC: the same marks wherever a session is listed
const pickWho = (s) => el('img', { class: 'who', src: agentIcon(cliKey(s)), alt: AGENTS[cliKey(s)].name });
const pickPc = (s) => (isAway(s) ? el('span', { class: 'pc', 'data-tip': `원격 PC ${s.machine || s.profile.slice(1)} 에서 도는 세션` }, svgIcon(ICON.pc), s.machine || s.profile.slice(1).split('/')[0]) : null);
// where() → { profile, cwd } or null (no skills here)
const pickSlash = (ta, where) => pickTyped(ta, async () => {
  const m = /^\/([^\s/]*)$/.exec(ta.value), w = m && where(); if (!w) return null;
  const list = await pickSkills(w), q = m[1].toLowerCase(), hit = list.filter((s) => s.name.toLowerCase().includes(q)).sort((a, b) => b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q));
  return hit.length ? [{ title: '스킬' }, ...hit.slice(0, 40).map((s) => ({ text: '/' + s.name, note: s.desc, fn: () => { ta.value = `/${s.name} `; ta.dispatchEvent(new Event('input')); ta.focus(); } }))] : [{ foot: list.length ? '맞는 스킬이 없습니다' : '이 세션에서 쓸 스킬이 없습니다' }];
});
