'use strict';
/* global $, el, S, api, shortPath, modelChoices, wmIco */
// CCMy 의 새 세션 카드 두 장이 함께 쓰는 것 (업무 등록 = workmap.js wmWorkCard, 새 세션 = 아래 pcStartCard):
// ① 누구로 (모델) ② 어디에 (이름 · 폴더) ③ 할 일. 할 일에는 이름 · 폴더를 쓰지 않고, 정해진 값은 본체가 첫 지시 뒤에 붙인다
// (src/ccmy.js withInfo) — 여기서는 같은 줄들을 보여 주기만 하므로 폴더를 바꿔도 글과 어긋나지 않는다.

// 할 일에 남은 옛 폴더 이름 · 경로를 지금 것으로: 따로 떨어진 이름만 (samanda 속의 manda 는 그대로). was: [{ doc, folder }], now: { doc, folder } (abs: 전체 경로)
function pcSwap(text, was, now) {
  const to = new Map([now.abs, now.doc, now.folder].map((x) => [x, x])); // 지금 이름은 그대로 둔다 (그 안에 옛 이름이 있어도)
  for (const w of was) for (const k of ['abs', 'doc', 'folder']) if (w[k] && !to.has(w[k])) to.set(w[k], now[k]);
  const keys = [...to.keys()].filter(Boolean).sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return keys.length ? text.replace(new RegExp(`(?<![A-Za-z0-9_-])(?:${keys.join('|')})(?![A-Za-z0-9_-])`, 'g'), (s) => to.get(s)) : text;
}

const pcSec = (n, title, hint) => el('div', { class: 'wmr-sec' }, el('i', { text: n }), el('b', { text: title }), hint ? el('small', { text: hint }) : null);
const pcRow = (label, ...x) => el('div', { class: 'wmr-row' }, el('label', { text: label }), ...x);
const pcInput = (label, value, set, opt = {}) => el('input', { class: 'wmr-in' + (opt.mono ? ' mono' : ''), 'aria-label': label, value, placeholder: opt.ph || '', spellcheck: false, readonly: opt.lock ? '' : undefined, oninput: (e) => set(e.target.value) });
// ① 모델: 새 세션 창과 같은 목록. 고르지 않으면 새 세션 창에서 마지막으로 쓴 값 (o.model). 고른 값은 이 세션에만
function pcWho(o, value, set) {
  const id = o.profile || 'default', p = S.profiles.find((x) => x.id === id), sel = el('select', { class: 'wmr-in', 'aria-label': '모델', onchange: (e) => { value = e.target.value; set(value); } });
  value = value ?? o.model ?? '';
  const fill = () => { sel.replaceChildren(...['', ...new Set([value, ...modelChoices(id, fill)].filter(Boolean))].map((v) => el('option', { value: v, text: v || `기본값${id !== 'default' && p?.model ? ` (${p.model})` : ''}` }))); sel.value = value; };
  fill();
  return [pcSec(1, '누구로', `권한 ${o.permissionMode || '기본'}${id !== 'default' ? ` · 프로필 ${p?.name || id}` : ''}`), pcRow('모델', sel)];
}
// ③ 할 일 + 자동으로 붙는 정보 + 옛 이름 알림 → { node, draw(info, was, now) }
function pcTask(value, set, ph) {
  const ta = el('textarea', { class: 'wmr-in', 'aria-label': '할 일', rows: 5, placeholder: ph, spellcheck: false, text: value, oninput: (e) => { value = e.target.value; set(value); } });
  const info = el('div', { class: 'wmr-info' }), warn = el('div', { class: 'wmr-old', hidden: true });
  return { node: el('div', { class: 'wmr-task' }, ta, info, warn), draw(rows, was, now) {
    info.hidden = !rows?.length; if (typeof rows === 'string') { info.replaceChildren(rows); info.classList.add('wait'); warn.hidden = true; return; } info.classList.remove('wait'); // 이름을 고르기 전
    info.replaceChildren(el('small', { text: value.trim() ? '자동으로 붙는 정보 · 위에서 바꾸면 따라 바뀝니다' : '만들 것' }), ...(rows || []).map(([k, v]) => el('div', {}, el('span', { text: k }), el('p', { text: v }))));
    const next = pcSwap(value, was, now), old = was.map((w) => w.folder).filter((f) => f && f !== now.folder).at(-1);
    warn.hidden = next === value;
    warn.replaceChildren(el('span', { text: old ? `할 일에 남은 옛 폴더 이름 :: ${old}` : '할 일에 옛 폴더 위치가 남아 있습니다' }),
      el('button', { text: '새 이름으로 바꾸기', onclick: () => { value = ta.value = next; was.push(now); set(value); } }));
  } };
}

// 한글 이름 → 폴더 이름 (로마자 표기, 소리 바뀜은 보지 않음 — 폴더 칸에서 고칠 수 있다): 등대 → deungdae
const PC_RO = ['g kk n d tt r m b pp s ss  j jj ch k t p h', 'a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i', ' k k k n n n t l k m l l l p l m p p t t ng t t k t p t'].map((s) => s.split(' '));
const pcSlug = (s) => s.normalize('NFC').replace(/[가-힣]/g, (c) => { const n = c.charCodeAt(0) - 0xac00; return PC_RO[0][Math.floor(n / 588)] + PC_RO[1][Math.floor(n / 28) % 21] + PC_RO[2][n % 28]; }).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');
const PC_WAIT = '이름을 정하면 폴더 위치가 여기에 보입니다';
// 「이름부터」 칸: 이름 없이 시작하는 새 앱일 때만. list: 후보 (src/ccmy.js freeNames), tmp: 「나중에 정하기」에 쓸 { name, folder }, set(name, folder): 고른 값 ('' = 아직)
function pcNames(list, tmp, set) {
  let on = null, page = 0, later = false;
  const box = el('div', { class: 'wmr-names' }), own = el('input', { class: 'wmr-in', 'aria-label': '이름 직접 입력', placeholder: '직접 입력', maxlength: 60, spellcheck: false, oninput: () => { on = null; draw(); set(own.value.trim(), pcSlug(own.value)); } });
  const opts = el('div', { class: 'wmr-opts', role: 'group', 'aria-label': '이름 후보' }), pages = Math.ceil(list.length / 4);
  const pick = (c) => { on = c; own.value = ''; draw(); set(c.name, c.folder); };
  const swap = (v) => { later = v; on = null; own.value = ''; draw(); if (v) set(tmp.name, tmp.folder); else set('', ''); };
  const head = el('div', {}, el('b', { text: '이름부터 정해 주세요' }), el('small', { text: '폴더 이름이 되고, 시작한 뒤에는 바꾸기 어렵습니다' }));
  const more = pages > 1 ? el('button', { text: '다른 후보', onclick: () => { page = (page + 1) % pages; draw(); } }) : null;
  const foot = [el('div', { class: 'wmr-own' }, own, more), el('button', { class: 'wmr-later', text: '이름은 나중에 정하기', onclick: () => swap(true) })];
  const draw = () => {
    box.classList.toggle('later', later);
    if (later) return box.replaceChildren(el('div', {}, el('b', { text: '이름은 나중에 정합니다' }), el('small', { text: `폴더는 ${tmp.folder} 로 두고, 앱 이름이 정해져도 그대로 씁니다` })), el('button', { text: '지금 정하기', onclick: () => swap(false) }));
    opts.replaceChildren(...list.slice(page * 4, page * 4 + 4).map((c) => el('button', { class: c === on ? 'on' : '', 'aria-pressed': String(c === on), onclick: () => pick(c) }, el('i'), el('b', { text: c.name }), el('code', { text: c.folder }), el('small', { text: c.why }))));
    if (opts.parentNode !== box) box.replaceChildren(head, opts, ...foot); // 직접 입력 중인 칸은 그대로 둔다
  };
  draw();
  return box;
}

// 새 세션 카드 (CCMy start_session): 이름 · 폴더 · 모델 · 할 일을 고치고 시작한다. 폴더를 고칠 때마다 본체가 다시 본다 (ccmy.js startPlan)
const PC_LIVE = new WeakMap(); // 대기 중인 카드 → 그 DOM: 스레드가 다시 그려져도 입력 중인 칸을 잃지 않게
function pcStartCard(m, answer) {
  if (PC_LIVE.has(m)) return PC_LIVE.get(m);
  const ed = m.edit || (m.edit = { name: m.inp.name, prompt: m.inp.prompt, ...(m.inp.model !== undefined ? { model: m.inp.model } : {}) });
  let pl = m.start, bad = '', timer = 0, seq = 0;
  const at = () => ({ abs: pl.dir, doc: shortPath(pl.dir), folder: pl.dir.split(/[\\/]/).pop() }), was = m.was || (m.was = [at()]);
  const wait = () => !!m.names && (!ed.name.trim() || ed.folder === ''), tmp = { name: ed.name, folder: pl.dir };
  if (m.names) ed.name = ed.folder = '';
  const err = el('div', { class: 'wmr-err', hidden: true }), fresh = el('small', { class: 'wmr-fresh' });
  const draw = () => {
    task.draw(wait() ? PC_WAIT : [['이름', ed.name.trim()], ...pl.info, ...(pl.memo ? [['이전 메모', pl.memo]] : [])], was, at());
    why.hidden = !wait(); fresh.textContent = bad || wait() ? '' : pl.fresh ? '새로 만듦' : '있는 폴더'; err.hidden = !bad; err.textContent = bad;
    for (const b of [only, open]) b.disabled = !!bad || wait() || !ed.name.trim() || !ed.prompt.trim();
  };
  const go = (o) => { m.text = `폴더 :: ${pl.dir}${pl.fresh ? ' (새로 만듦)' : ''}\n이름 :: ${ed.name.trim()}\n모델 :: ${(ed.model ?? m.opts.model) || '기본값'}\n\n${ed.prompt}`; m.name = at().folder; answer(m, true, { ...ed, name: ed.name.trim() }, o); };
  const only = el('button', { text: '시작만', onclick: () => go(false) }), open = el('button', { class: 'p', text: '시작하고 열기', onclick: () => go(true) });
  const task = pcTask(ed.prompt, (v) => { ed.prompt = v; draw(); }, '이 세션이 할 일');
  const why = el('small', { class: 'wmr-why', text: '이름을 먼저 정해 주세요' }), nameIn = pcInput('이름', ed.name, (v) => { ed.name = v; draw(); });
  const folder = (v) => { ed.folder = v.trim(); if (m.names && !ed.folder) { clearTimeout(timer); seq++; bad = ''; return draw(); } bad = '폴더를 확인하는 중…'; only.disabled = open.disabled = true; clearTimeout(timer); const n = ++seq; timer = setTimeout(async () => {
    const r = await api.ccmyStartPlan(ed.folder, m.inp.handoff).catch((e) => ({ error: e.message })); if (n !== seq) return;
    bad = r.error || ''; if (!bad) pl = m.start = r; draw();
  }, 250); };
  const dirIn = pcInput('폴더', m.names ? '' : shortPath(pl.dir), folder, { mono: true, lock: pl.away, ph: m.names ? '이름을 정하면 채워집니다' : '' });
  const names = m.names ? pcNames(m.names, { ...tmp, folder: at().folder }, (n, f) => { const dir = f && tmp.folder.replace(/[^\\/]+$/, () => f); ed.name = nameIn.value = n; dirIn.value = shortPath(dir); folder(dir); }) : null;
  const card = el('div', { class: 'ccmy-msg confirm wmr' },
    el('div', { class: 'wmr-head' }, el('span', { class: 'wmr-ic' }, wmIco('play')), el('div', {}, el('b', { text: '새 세션' }), el('small', { text: '아직 아무것도 바뀌지 않았습니다' })), el('span', { class: 'wmr-need', text: '확인하면 실행' })),
    names, ...pcWho(m.opts, ed.model, (v) => { ed.model = v; }),
    pcSec(2, '어디에'), pcRow('이름', nameIn), pcRow('폴더', dirIn, fresh), err,
    pcSec(3, '할 일', '이름과 폴더는 적지 않아도 됩니다'), task.node, why,
    el('div', { class: 'ccmy-acts' }, el('button', { text: '취소', onclick: () => answer(m, false) }), only, open));
  draw(); PC_LIVE.set(m, card);
  return card;
}
if (typeof module !== 'undefined') module.exports = { pcSwap, pcSlug };
