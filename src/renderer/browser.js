'use strict';
/* global ccmyChar, ccmyIcon, LAB_ON, moreMenu, openLook, ONLY, onlySess, onlyPane, $, el, S, api, cur, shortPath, renderDetail, renderAddr, renderTabs, loadSessions */
// Right-hand browser pane per session: tabs, each a persistent <webview> in its own box (never re-attached, only shown or
// hidden), two of them at once (나란히), an element picker, and picked-element chips that ride along with the next chat
// message or get pasted into the terminal.

const BR = new Map(); // sessionId → { open, s, tabs: [t], cur: t (the toolbar's tab), prev, split: { a, b, dir, f } | null, picks: [], … }
const MAX_TABS = 8;
const pane = $('#browser-pane');
const urlKey = (s) => 'browserUrl:' + (s.projectDir || s.cwd || s.sessionId);
// the toolbar, status and cursor are shared: a page not on screen (e.g. one Claude drives) must not draw over the one that is
const vis = (t) => !!t?.w && !t.w.classList.contains('hidden') && !pane.classList.contains('hidden');
const shown = (b) => vis(b.cur);
const inSplit = (t) => !!t.b.split && (t === t.b.split.a || t === t.b.split.b);

function brState(s) {
  let b = BR.get(s.sessionId);
  if (!b) {
    let url = 'http://localhost:3000';
    try { url = localStorage.getItem(urlKey(s)) || url; } catch { /* default */ }
    b = { open: false, url, tabs: [], cur: null, prev: null, split: null, picks: [], s };
    BR.set(s.sessionId, b);
  }
  return b;
}
// the browser on screen for s: its own when open, else that of the session that made it (편대: a card changes only what is below it)
function brOn(s) {
  const own = s && BR.get(s.sessionId);
  if (!s || own?.open || !s.madeBy || gOf(s.sessionId)) return own?.open ? own : null;
  const up = BR.get(s.madeById);
  return up?.open ? up : null;
}
const brCur = () => (ONLY.on ? onlySess() : cur()); // the session on screen (CCMy 모드 has its own, only.js)
const brSeen = (sid) => (ONLY.on || S.view === 'sessions') && (brCur()?.sessionId === sid || brOn(brCur())?.s.sessionId === sid);
const pickFor = (b) => (brOn(brCur()) === b ? brCur() : b.s); // what is picked goes to the session being looked at
// its own when it is being driven behind the maker's: the button then says so
function toggleBrowser(s) { const own = brState(s), b = driving(own) ? own : brOn(s) || own; slide(() => { if (b.open && b.mini) b.mini = null; else { b.open = !b.open; b.mini = null; } renderDetail(); }); } // renderDetail syncs the pane; a small one grows back first
// the pane comes and goes (and 나란히 보기 folds or unfolds round it) by sliding between a picture of before and after (a view
// transition, style.css): the real layout changes at once, so terminals and the page resize once instead of on every frame
function slide(fn) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return fn();
  document.startViewTransition(fn);
}
// 최소화: the pane as a small card over the session (b.mini = the page's size when it was made small). Only scaled, so the page is not
// laid out or loaded again, and a click Claude makes lands where it did. The card itself takes no clicks into the page: one grows it back
const MINI = (() => { try { return { r: 20, b: 150, ...JSON.parse(localStorage.getItem('browserMini') || '{}') }; } catch { return { r: 20, b: 150 }; } })();
function placeMini(b) {
  const { w, h } = b.mini, k = Math.min(380 / w, 300 / h, 1), st = pane.style;
  MINI.r = Math.max(8, Math.min(MINI.r, innerWidth - w * k - 8)); MINI.b = Math.max(8, Math.min(MINI.b, innerHeight - h * k - 44)); // clear of the title bar
  for (const [n, v] of [['--mw', `${w}px`], ['--mh', `${h}px`], ['--ms', k], ['--mk', 1 / k], ['--mr', `${MINI.r}px`], ['--mb', `${MINI.b}px`]]) st.setProperty(n, v);
}
function setMini(b, on) { const v = $('#br-views'); slide(() => { b.mini = on ? { w: v.clientWidth, h: v.clientHeight } : null; renderDetail(); }); }
function closePane(b) { slide(() => { b.open = false; b.mini = null; renderDetail(); }); }
addEventListener('resize', () => { const b = brOn(brCur()); if (b?.mini) placeMini(b); });
const ensureTab = (b) => b.cur || brNewTab(b, b.url);
const ready = (t) => (t.domReady ? null : new Promise((r) => { t.view.addEventListener('dom-ready', r, { once: true }); setTimeout(r, 15000); }));
// redraw the pane if this session's is the one on screen
function refresh(b) { if (brSeen(b.s.sessionId)) syncBrowserPane(brCur()); }

// 브라우저 계정 (src/vault.js) :: 「저장할까요?」 over the page after the user logged in by hand (webview-preload.js grab).
// The password stays in this closure until 저장 · 안 함; logins CCM typed are already saved and never ask
async function offerSave(t, c) {
  if (!LAB_ON.has('browser') || !c?.pw) return;
  const r = await api.vaultCheck(c).catch(() => null);
  if (r && r.state !== 'same' && r.state !== 'skip') saveCard(t, c, r);
}
const vaultErr = (e) => String(e?.message || e).replace(/^.*?Error: /, '');
const bareSite = (o) => o.replace(/^https:\/\//, '');
// r: { state: 'new' | 'update', origin, id, label } (vault.check's answer, or the 열쇠 card's). No c.pw: it is typed here. then: after saving
function saveCard(t, c, r, { title, then } = {}) {
  closeCard(t);
  const close = () => bar.remove(), upd = r.state === 'update', typed = !c.pw;
  // each box has its name above it (a bare box beside the ID read as the password box: passwords landed in labels, 12/17)
  const field = (name, input, tip) => { const err = el('span', { class: 'err' }); return { input, err, box: el('label', { class: 'br-field' }, el('span', { class: 'nm', text: name }), input, tip ? el('span', { class: 'tip', text: tip }) : null, err) }; };
  const user = field('ID', el('input', { value: c.user || '', autocomplete: 'off', spellcheck: 'false' }));
  const pw = field(upd ? '새 비밀번호' : '비밀번호', el('input', { type: 'password', autocomplete: 'new-password' })), pwv = () => c.pw || pw.input.value;
  const label = field('이 계정을 부를 이름 — 세션(AI)에게 보입니다', el('input', { placeholder: '예: 프로젝트 편집자 · 조직 관리자', maxlength: '40', autocomplete: 'off' }), '비밀번호는 넣지 마세요. 역할이나 사람 이름을 적습니다');
  const policy = field('세션이 쓸 때', el('select', {}, el('option', { value: '', text: '기본 (관리자는 매번 묻기)' }), el('option', { value: 'auto', text: '자동으로 넣기' }), el('option', { value: 'ask', text: '매번 나에게 묻기' })));
  const msg = el('span', { class: 'err', role: 'alert' });
  const leak = () => !!pwv() && !!label.input.value && (pwv().length >= 4 ? label.input.value.includes(pwv()) : label.input.value === pwv()); // same rule as vault.leaks
  const look = () => { label.err.textContent = leak() ? '비밀번호와 같은 글이 들어 있습니다. 이름만 적어 주세요' : ''; };
  label.input.addEventListener('input', look); pw.input.addEventListener('input', look);
  const save = async () => {
    if (!upd && leak()) return label.input.focus();
    if (!pwv()) return pw.input.focus();
    try { await api.vaultSave(upd ? { id: r.id, pw: pwv() } : { url: c.url, user: user.input.value, label: label.input.value, policy: policy.input.value || undefined, pw: pwv() }); close(); await loadSite(t); then?.(); }
    catch (e) { msg.textContent = vaultErr(e); }
  };
  const bar = el('div', { class: 'br-save', role: 'dialog', 'aria-label': title || '계정 저장', onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'Enter' && !e.isComposing && e.target.matches('input')) save(); } },
    el('div', { class: 'hd' }, el('b', { text: title || (upd ? '저장한 비밀번호가 바뀌었습니다' : '이 계정을 저장할까요?') }), el('span', { class: 'site', text: bareSite(r.origin) })),
    upd ? (typed ? el('div', { class: 'fields' }, el('p', { text: `"${r.label}" 계정` }), pw.box) : el('p', { text: `"${r.label}" 계정의 비밀번호를 방금 넣은 것으로 바꿀까요?` })) : el('div', { class: 'fields' }, user.box, typed ? pw.box : null, label.box, policy.box),
    el('div', { class: 'acts' }, msg, el('button', { text: typed ? '닫기' : '안 함', onclick: close }), el('button', { class: 'primary', text: upd ? (then ? '바꾸고 로그인' : '바꾸기') : '저장', onclick: save })));
  t.w.append(bar);
  (upd ? (typed ? pw.input : bar.querySelector('.primary')) : c.user ? label.input : user.input).focus();
}
// 열쇠 (주소 줄) :: the accounts saved for the page's exact site; a click logs in with one (src/browserctl.js userLogin types it, the password never
// comes here). t.site: { origin, mine, via } | null (a page that takes no account). No 비밀번호 복사: every session here can read the clipboard
const closeCard = (t) => t.w.querySelector('.br-save')?.remove();
async function loadSite(t) {
  const url = t.url, site = await api.vaultSite(url).catch(() => null);
  if (t.url !== url) return; // moved on meanwhile: that page asks for itself
  t.site = site; if (t === t.b.cur) renderToolbar(t.b);
}
async function keyCard(t) {
  if (t.w.querySelector('.br-keys')) return closeCard(t);
  await loadSite(t); if (!t.site) return;
  closeCard(t);
  const { origin, mine, via } = t.site, name = (a) => (a.leak.includes('label') ? '••••••' : a.label), msg = el('span', { class: 'err', role: 'alert' });
  const change = (a, o) => saveCard(t, { url: origin }, { state: 'update', origin, id: a.id, label: name(a) }, o);
  const login = async (a) => {
    msg.textContent = ''; card.inert = true; card.classList.add('busy');
    try {
      const { refused } = await api.vaultLogin({ wcId: t.view.getWebContentsId(), id: a.id });
      card.remove(); await loadSite(t);
      if (refused) change(a, { title: '로그인이 거절된 것 같습니다', then: () => keyCard(t).then(() => [...t.w.querySelectorAll('.br-keys .who')].find((x) => x.dataset.id === a.id)?.click()) });
    } catch (e) { msg.textContent = vaultErr(e); card.inert = false; card.classList.remove('busy'); }
  };
  const card = el('div', { class: 'br-save br-keys', role: 'dialog', 'aria-label': '저장한 계정으로 로그인', onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); card.remove(); $('#br-toolbar .br-key')?.focus(); } } },
    el('div', { class: 'hd' }, el('b', { text: mine.length ? '저장한 계정으로 로그인' : '저장한 계정이 없습니다' }), el('span', { class: 'site', text: bareSite(origin) })),
    mine.length ? el('div', { class: 'rows' }, ...mine.map((a) => el('div', { class: 'row' },
      el('button', { class: 'who', 'data-id': a.id, onclick: () => login(a) }, el('b', { text: name(a) }), el('small', { text: [a.user, a.note, a.policy === 'ask' && '확인 후 넣기', a.last?.result === 'rejected' && '지난번 거절됨'].filter(Boolean).join(' · ') })),
      moreMenu(name(a), [['ID 복사', () => navigator.clipboard.writeText(a.user)], ['비밀번호 바꾸기', () => change(a)]])))) : null,
    via.length ? el('p', { text: `이 사이트는 다른 주소에서 로그인합니다: ${[...new Set(via.map((a) => bareSite(a.origin)))].join(' · ')}` }) : null,
    el('div', { class: 'acts' }, msg, el('button', { text: '계정 관리', onclick: () => { card.remove(); openLook('accounts'); } }), el('button', { class: mine.length ? '' : 'primary', text: '+ 계정 추가', onclick: () => saveCard(t, { url: origin }, { state: 'new', origin }, { title: '계정 추가' }) })));
  t.w.append(card);
  card.querySelector('.who, .primary').focus();
}

function brNewTab(b, url, bg) {
  const t = { b, url, title: '', console: [] };
  const v = t.view = el('webview', { src: url, preload: api.webviewPreload, partition: 'persist:browser', allowpopups: '', class: 'wv' }); // popups reach main.js, which makes them tabs
  // while Claude works this page (light running round its edge) the user's mouse lands here, not in the page; a click hands it over (= 직접 하기)
  const lock = el('div', { class: 'lock', 'data-tip': '누르면 직접 조작합니다 (그동안 Claude 는 기다림)', onmousedown: (e) => { e.preventDefault(); b.mode = 'user'; renderAgent(b); renderTabs(); v.focus(); } },
    el('i', { class: 'edge' }), ...['t', 'r', 'b', 'l'].map((x) => el('i', { class: `flow ${x}` })), el('span', { class: 'tag' }, el('i'), 'CCM 이 조작 중'));
  t.w = el('div', { class: 'tabv hidden' }, v, lock);
  const bar = () => { if (t === b.cur) renderToolbar(b); }, strip = () => { if (shown(b)) renderBrTabs(b); };
  const clearError = () => { t.error = null; t.w.querySelector('.br-error')?.remove(); };
  v.addEventListener('ipc-message', (e) => {
    if (e.channel === 'picked') { const p = { kind: 'element', ...e.args[0] }; b.picks.push(p); renderChips(b); shotElement(t, p); if (typeof onElementPicked === 'function') onElementPicked(pickFor(b)); } // 'picking' reports whether the picker stayed on (shift-click)
    else if (e.channel === 'picking') { t.picking = !!e.args[0]; bar(); }
    else if (e.channel === 'ready') { t.ready = true; bar(); }
    else if (e.channel === 'pick-cancel') { t.picking = false; bar(); }
    else if (e.channel === 'cred') offerSave(t, e.args[0]);
    else if (e.channel === 'mdsel') mdAsk(t, e.args[0]); // 문서 보기 (mdview.js)
    else if (e.channel === 'dgact') dgAct(t, e.args[0]); // 도표 보기 (mdview.js)
  });
  v.addEventListener('focus', () => { t.w.querySelector('.br-keys:not(.busy)')?.remove(); if (b.cur !== t) brFocusTab(t); }); // a click into the other half of 나란히 makes it the toolbar's
  v.addEventListener('did-navigate', (e) => {
    t.url = e.url; t.ready = false; clearError(); if (t.site && new URL(e.url).origin !== t.site.origin) { t.site = null; t.w.querySelector('.br-keys:not(.busy)')?.remove(); } loadSite(t);
    if (t === b.cur && !t.shown && /^(https?|file):/i.test(e.url)) try { localStorage.setItem(urlKey(b.s), e.url); } catch { /* fine */ }
    bar(); strip(); setTimeout(() => { try { v.send('ping'); } catch { /* not attached */ } }, 400); // new document: ask the picker if it is there
  });
  v.addEventListener('did-navigate-in-page', (e) => { t.url = e.url; bar(); });
  v.addEventListener('page-title-updated', (e) => { t.title = e.title; strip(); });
  v.addEventListener('did-fail-load', (e) => { if (e.isMainFrame !== false && e.errorCode !== -3) showLoadError(t, e.errorCode, e.errorDescription, e.validatedURL); });
  v.addEventListener('did-start-loading', () => { clearError(); if (t === b.cur && shown(b)) $('#br-status').textContent = '로딩…'; });
  v.addEventListener('did-stop-loading', () => { if (t === b.cur && shown(b) && !t.error) $('#br-status').textContent = ''; });
  v.addEventListener('dom-ready', () => { mdAsk(t, null); mdTheme(t); t.domReady = true; v.setVisualZoomLevelLimits(1, 4); if (t.pendingUrl) { const u = t.pendingUrl; t.pendingUrl = null; v.loadURL(u); } }); // 1–4: trackpad pinch
  v.addEventListener('did-finish-load', () => { if ((t.zoom || 1) !== 1) applyZoom(t); }); // a new page (or a slide preview made anew) keeps the tab's zoom
  v.addEventListener('console-message', (e) => { // Electron levels: 0 verbose, 1 info, 2 warning, 3 error
    if (e.level < 2 || /^%cElectron Security Warning/.test(e.message)) return;
    t.console.push({ level: e.level === 3 ? 'error' : 'warn', message: String(e.message).slice(0, 500), source: e.sourceId ? `${e.sourceId.split(/[\\/]/).pop()}:${e.line}` : '', ts: Date.now() });
    if (t.console.length > 50) t.console.shift();
    bar();
  });
  b.tabs.push(t);
  $('#br-views').append(t.w);
  if (!bg || !b.cur) pick(t);
  return t;
}
// − 100% + · ⌘+ ⌘− · 보기 › 실제 크기: each tab its own (t.zoom). A slide preview zooms its slides itself, 100% = fit to the pane
// (browserctl.viewable's ccmZoom; page zoom would only make it fit again); any other page gets Chromium's page zoom
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
function zoomTab(t, d) {
  const z = t.zoom || 1;
  t.zoom = !d ? 1 : (d > 0 ? ZOOMS.find((x) => x > z + 0.01) : ZOOMS.findLast((x) => x < z - 0.01)) || z;
  applyZoom(t);
  if (t === t.b.cur) renderToolbar(t.b);
}
function applyZoom(t) {
  const z = t.zoom || 1;
  t.view.executeJavaScript(`window.ccmZoom?.(${z}) || false`).then((own) => t.view.setZoomFactor(own ? 1 : z)).catch(() => { /* not loaded yet: did-finish-load applies it */ });
}
function brZoomView(v, d) { for (const b of BR.values()) { const t = b.tabs.find((x) => x.view === v); if (t) return zoomTab(t, d) ?? true; } return false; } // app.js zoomFocused
// t becomes the toolbar's tab; under 나란히 a tab from outside the pair takes the half that had the toolbar
function pick(t) {
  const b = t.b;
  if (b.cur === t) return;
  if (b.split && !inSplit(t)) b.split[b.cur === b.split.a ? 'a' : 'b'] = t;
  b.prev = b.cur; b.cur = t;
}
function brFocusTab(t) { pick(t); refresh(t.b); }
function brCloseTab(t) {
  const b = t.b, i = b.tabs.indexOf(t);
  if (i < 0 || b.tabs.length < 2) return;
  const other = inSplit(t) ? (t === b.split.a ? b.split.b : b.split.a) : null;
  b.tabs.splice(i, 1); t.w.remove(); // its page goes with it
  if (other) b.split = null;
  if (b.prev === t) b.prev = null;
  if (b.cur === t) b.cur = other || b.tabs[Math.min(i, b.tabs.length - 1)];
  refresh(b);
}
// 나란히: the toolbar's tab and the one seen before it, in tab order (one tab: a new one beside it). The lit button again: back to one
function setSplit(b, dir) {
  if (b.split?.dir === dir) b.split = null;
  else if (b.split) b.split.dir = dir;
  else {
    const was = b.cur, other = (b.tabs.includes(b.prev) && b.prev !== was && b.prev) || b.tabs.find((t) => t !== was) || brNewTab(b, 'about:blank');
    const [x, y] = [was, other].sort((p, q) => b.tabs.indexOf(p) - b.tabs.indexOf(q));
    b.split = { a: x, b: y, dir, f: 0.5 };
  }
  refresh(b);
  if (b.cur.url === 'about:blank') $('#br-toolbar .br-url')?.focus();
}

// Show the pane for this session (its tab, or the two of 나란히, visible; every other page hidden) or hide it.
function syncBrowserPane(s) {
  if (ONLY.on) s = onlySess();
  const b = brOn(s);
  const open = !!b && (ONLY.on || S.view === 'sessions');
  const mini = open && !!b.mini;
  if (ONLY.on) onlyPane(open && !mini);
  pane.classList.toggle('hidden', !open); pane.classList.toggle('mini', mini);
  if (mini) placeMini(b);
  // 나란히 보기: the pane using the browser takes the left, the others fold to their heads below it (app.js renderDetail)
  $('#session-detail .pane.split')?.classList.toggle('focus', open && !mini && !S.picker && !!gOf(s.sessionId));
  if (!open) return;
  ensureTab(b);
  const sp = b.split, views = $('#br-views');
  for (const x of BR.values()) for (const t of x.tabs) {
    t.w.classList.toggle('hidden', x !== b || !(t === b.cur || inSplit(t)));
    t.w.classList.toggle('focus', t === b.cur);
    t.w.style.order = t.w.style.flex = '';
  }
  if (sp) views.dataset.split = sp.dir; else delete views.dataset.split;
  if (sp) { sp.a.w.style.order = 1; sp.b.w.style.order = 3; sp.a.w.style.flex = `${sp.f} 1 0`; sp.b.w.style.flex = `${1 - sp.f} 1 0`; }
  renderBrTabs(b); renderToolbar(b); renderChips(b); renderAgent(b);
}

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const ib = (icon, tip, onclick, cls = '') => el('button', { class: `icon sq ${cls}`, 'data-tip': tip, 'aria-label': tip, onclick }, svgIcon(ICON[icon])); // the top bar's icon buttons
function renderBrTabs(b) {
  if (!shown(b)) return;
  const sp = b.split, full = b.tabs.length >= MAX_TABS;
  $('#br-tabs').replaceChildren(
    ...b.tabs.map((t, i) => {
      const h = hostOf(t.url), name = (t.title && t.title !== t.url ? t.title : h) || '새 탭';
      return t.tabEl = el('div', { class: 'btab' + (t === b.cur ? ' on' : inSplit(t) ? ' sp' : '') + (driving(b) && b.tab === t ? ' ag' : ''), 'data-tip': `${i + 1} · ${name}\n${t.url}`, onclick: () => brFocusTab(t), onauxclick: (e) => { if (e.button === 1) brCloseTab(t); } },
        el('i', { class: 'fav', text: h ? name[0].toUpperCase() : '', style: h ? `background:hsl(${[...h].reduce((n, c) => n + c.charCodeAt(0), 0) * 47 % 360} 45% 42%)` : null }),
        el('span', { class: 'tt', text: name }),
        b.tabs.length > 1 ? el('span', { class: 'x', text: '×', 'data-tip': '탭 닫기', onclick: (e) => { e.stopPropagation(); brCloseTab(t); } }) : null);
    }),
    Object.assign(ib('plus', full ? `탭은 ${MAX_TABS}개까지` : '새 탭', () => { brNewTab(b, 'about:blank'); refresh(b); $('#br-toolbar .br-url')?.focus(); }, 'plus'), { disabled: full }),
    el('span', { class: 'gap' }),
    el('span', { class: 'lbl', text: '나란히' }),
    ib('rows', '두 탭을 위아래로 같이 보기 · 경계를 끌어 크기 조절 · 다시 누르면 하나로', () => setSplit(b, 'col'), sp?.dir === 'col' ? 'active' : ''),
    ib('halves', '두 탭을 좌우로 같이 보기 · 다시 누르면 하나로', () => setSplit(b, 'row'), sp?.dir === 'row' ? 'active' : ''));
}

function renderToolbar(b) {
  if (!shown(b)) return;
  const t = b.cur, v = t.view, was = $('#br-toolbar .br-url');
  // the page's events redraw the bar: what is being typed in the address stays, with the caret
  const typing = was && document.activeElement === was && was.tab === t ? [was.value, was.selectionStart, was.selectionEnd] : null;
  const url = el('input', { class: 'br-url', value: typing ? typing[0] : t.url === 'about:blank' ? '' : t.url, placeholder: '주소', spellcheck: 'false' });
  url.tab = t; url.onkeydown = (e) => { if (e.key === 'Enter') go(b, url.value); }; url.onfocus = () => url.select();
  const n = t.console.filter((c) => c.level === 'error').length, w = t.console.length - n;
  $('#br-toolbar').replaceChildren(
    ib('back', '뒤로', () => v.canGoBack() && v.goBack()),
    ib('fwd', '앞으로', () => v.canGoForward() && v.goForward()),
    ib('reload', '새로고침', () => v.reload()),
    el('div', { class: 'br-urlw' }, pickFor(b).sessionId === b.s.sessionId ? null : el('span', { class: 'br-up', text: `↩ ${b.s.name}`, 'data-tip': `맡긴 세션 「${b.s.name}」 의 브라우저입니다\n선택한 요소는 지금 보는 세션에 전달됩니다` }),
      t.site ? ib('key', t.site.mine.length ? `저장한 계정 ${t.site.mine.length}개로 로그인` : '이 사이트의 계정 추가', () => keyCard(t), 'br-key' + (t.site.mine.length ? ' has' : '')) : null, url, el('span', { id: 'br-status', text: t.error ? `로드 실패 ${t.error.desc || t.error.code}` : '' })),
    el('div', { class: 'br-zoom' }, ib('minus', '축소 (⌘−)', () => zoomTab(t, -1)),
      el('button', { class: 'pct' + ((t.zoom || 1) === 1 ? ' one' : ''), text: `${Math.round((t.zoom || 1) * 100)}%`, 'data-tip': '누르면 100% (슬라이드는 칸 너비에 맞춤)\n트랙패드 핀치로도 확대됩니다', onclick: () => zoomTab(t, 0) }),
      ib('plus', '확대 (⌘+)', () => zoomTab(t, 1))),
    el('button', { class: 'icon br-pick' + (t.picking ? ' active' : '') + (t.ready ? '' : ' wait'), 'data-tip': t.ready ? '페이지에서 요소를 클릭하면 선택됩니다. Shift+클릭으로 여러 개' : '선택기 준비 중 (페이지가 다 열리면 됩니다)', onclick: () => { t.picking = !t.picking; v.send('pick', t.picking); renderToolbar(b); } },
      svgIcon(ICON.pick), t.picking ? '선택 중 · Esc' : '요소 선택'),
    ib('pen', t.mark ? '표시 그만하기' : '화면에 표시해서 지시하기 · 펜 · 네모 · 글씨로 짚고 「대화에 추가」', () => markToggle(b), t.mark ? 'active' : ''), // mark.js
    ib('camera', '페이지 스크린샷을 찍어 선택 목록에 추가', () => shotPage(b)),
    el('button', { class: 'icon sq', 'data-tip': t.console.length ? t.console.slice(-8).map((c) => `${c.level === 'error' ? '✖' : '▲'} ${c.message}${c.source ? ` (${c.source})` : ''}`).join('\n') + '\n\n누르면 선택 목록에 추가' : '콘솔 오류·경고 없음', onclick: () => attachConsole(b) },
      svgIcon(ICON.shell), n || w ? el('b', { class: 'n' + (n ? ' bad' : ''), text: String(n || w) }) : null),
    ib('code', '개발자 도구', () => v.openDevTools()),
    ib('mini', '작게 띄우기 (작은 창을 누르면 다시 크게)', () => setMini(b, true)),
    ib('x', '칸 닫기 · 백그라운드로 (Claude 의 조작은 뒤에서 계속, 주소 줄 「브라우저」로 다시 열기)', () => closePane(b)));
  if (typing) { url.focus(); url.setSelectionRange(typing[1], typing[2]); }
}

// ---- 브라우저 조작 (실험 기능 'browser', src/browserctl.js): main calls these around each ccm-browser command. What Claude does
// shows the way a person would see it: a cursor that travels to what it presses (and says what it is doing), light running round the
// edge of the page it works (b.tab) with 「CCM 이 조작 중」, and a bar with 직접 하기 / 멈추기; a tab whose pane is being driven carries 「▸ 브라우저」.
const AGENT_IDLE = 15000; // no command for this long: the glow, cursor and bar go
const driving = (b) => !!b && !b.mode && !!b.agent && (b.busy || Date.now() - b.agent.at < AGENT_IDLE);
function brDriving(id) { return driving(BR.get(id)); } // app.js renderTabs
function renderAgent(b) {
  if (!shown(b)) return; // the cursor and the bar are shared, like the toolbar: they show the pane on screen
  const views = $('#br-views'), on = driving(b), t = b.tab;
  for (const x of b.tabs) {
    const mine = on && x === t; // its page is locked (style.css .lock): keys typed into it would race Claude's too
    x.w.classList.toggle('agent-on', mine); x.tabEl?.classList.toggle('ag', mine);
    if (mine && document.activeElement === x.view) x.view.blur();
  }
  let c = $('#br-cursor');
  if (!c) { c = el('div', { id: 'br-cursor' }); c.innerHTML = '<i class="halo"></i><i class="ripple"></i><svg viewBox="0 0 24 24"><path d="M4 2.5l15 8.2-6.6 1.6-3.1 6.4z"/></svg><span class="tip"><b></b></span>'; views.append(c); }
  c.hidden = !on || !vis(t);
  if (!c.hidden) {
    const w = t.w.clientWidth, h = t.w.clientHeight, x = b.cx ?? w / 2, y = b.cy ?? h / 2; // page coordinates, in its half under 나란히
    c.style.transform = `translate(${Math.round(t.w.offsetLeft + x)}px, ${Math.round(t.w.offsetTop + y)}px)`;
    c.classList.toggle('left', x > w - 240); c.classList.toggle('up', y > h - 150); // the bubble stays inside the page
    c.querySelector('.tip b').textContent = b.agent.label;
    if (c.dataset.who !== ccmyChar()) { c.dataset.who = ccmyChar(); c.querySelector('.ccmy-ico')?.remove(); c.querySelector('.tip').prepend(ccmyIcon('work')); } // the user's CCMy character rides with the arrow
  }
  $('#br-mini .act').textContent = on ? `${agentName(b.s)} 가 조작 중 · ${b.agent.what}` : b.mode === 'user' ? '내가 조작 중' : b.mode === 'stopped' ? '조작을 멈춤' : '';
  let bar = $('#br-ctl');
  if (!bar) { bar = el('div', { id: 'br-ctl' }); views.append(bar); }
  const set = (mode) => () => { b.mode = mode; if (!mode) b.agent = null; renderAgent(b); renderTabs(); };
  const ti = (s) => el('div', { class: 'ti' }, el('b', { text: b.s.name || '세션' }), el('span', { text: s }));
  const who = agentName(b.s); // the session driving it (ccm-browser from a Codex · agy tab too)
  bar.hidden = !on && !b.mode; bar.className = b.mode || '';
  bar.replaceChildren(...(on ? [el('i', { class: 'ring' }), ti(`${who} 가 조작 중`), el('span', { class: 'act', text: b.agent.what }),
    el('button', { text: '직접 하기', 'data-tip': `내가 잠시 조작합니다. 그동안 ${who} 의 명령은 기다리게 합니다`, onclick: set('user') }),
    el('button', { class: 'stop', text: '멈추기', 'data-tip': `${who} 에게 브라우저 조작을 그만두라고 알립니다`, onclick: set('stopped') })]
    : b.mode === 'user' ? [el('i', { class: 'ring' }), ti('내가 조작 중 · Claude 는 기다림'), el('button', { text: 'Claude 에게 돌려주기', onclick: set(null) })]
    : b.mode === 'stopped' ? [el('i', { class: 'dot' }), ti('Claude 의 조작을 멈췄습니다'), el('button', { text: '다시 허용', onclick: set(null) })] : []));
}
// a command starts: find (or open) the session's pane and hand main the page of tab n (none: the toolbar's tab)
async function ccmBrowserEnsure(sid, what, label, n) {
  const find = () => S.sessions.find((x) => x.sessionId === sid);
  let s = find();
  if (!s) { await loadSessions(); s = find(); }
  if (!s) return { error: 'CCM 세션 목록에 이 세션이 없습니다. CCM 에 보이는 세션에서만 쓸 수 있습니다.' };
  const b = brState(s);
  if (b.mode === 'stopped') return { error: '사용자가 이 세션의 브라우저 조작을 멈췄습니다. 조작을 그만두고 사용자에게 물어보세요.' };
  if (b.mode === 'user') return { error: '사용자가 지금 이 브라우저를 직접 조작하고 있습니다. 사용자가 돌려줄 때까지 잠시 기다렸다가 다시 하거나, 다 됐는지 사용자에게 물어보세요.' };
  if (b.tabs.some((x) => x.mark)) return { error: '사용자가 지금 이 브라우저 화면에 표시를 하고 있습니다. 잠시 기다렸다가 다시 하세요.' }; // mark.js
  ensureTab(b);
  const t = n ? b.tabs[n - 1] : b.cur;
  if (!t) return { error: `${n}번 탭이 없습니다 (탭 ${b.tabs.length}개 · tabs 로 목록을 보세요).` };
  const was = driving(b), opening = !b.open;
  if (b.tab !== t) b.cx = b.cy = null;
  if (LOOK.browserOpen === 'always') b.open = true; // 기본은 백그라운드: the pane opens only when the user should look (ccmBrowserReveal)
  b.busy = true; b.agent = { what, label, at: Date.now() }; b.tab = t;
  if (brSeen(sid)) { const show = () => { syncBrowserPane(brCur()); renderAddr(); }; if (opening && b.open) slide(show); else show(); }
  if (!vis(t)) t.w.classList.add('hidden', 'agent'); // style.css: drawn while hidden (until AGENT_IDLE passes: ccmBrowserDone)
  renderAgent(b);
  if (!was) renderTabs();
  await ready(t);
  return { wcId: t.view.getWebContentsId(), console: t.console.slice(-20), tabs: b.tabs.length };
}
// tabs · tab <n> · tab new · tab close <n> · split <n> <m> [row] · split off (browserctl.js), after ccmBrowserEnsure
async function ccmBrowserTab(sid, op, n, m, dir) {
  const b = BR.get(sid), T = (k) => b.tabs[k - 1];
  const bad = [n, m].find((k) => k && !T(k));
  if (bad) return { error: `${bad}번 탭이 없습니다 (탭 ${b.tabs.length}개).` };
  let wcId = null;
  if (op === 'new') {
    if (b.tabs.length >= MAX_TABS) return { error: `탭은 ${MAX_TABS}개까지입니다. tab close <번호> 로 닫고 다시 하세요.` };
    const t = brNewTab(b, 'about:blank'); b.tab = t; refresh(b); await ready(t); wcId = t.view.getWebContentsId();
  } else if (op === 'close') {
    if (b.tabs.length < 2) return { error: '마지막 탭은 닫을 수 없습니다.' };
    brCloseTab(T(n));
  } else if (op === 'focus') brFocusTab(T(n));
  else if (op === 'split') {
    if (n && n === m) return { error: '서로 다른 두 탭이 필요합니다.' };
    b.split = n ? { a: T(n), b: T(m), dir, f: 0.5 } : null;
    if (b.split && !inSplit(b.cur)) { b.prev = b.cur; b.cur = b.split.a; }
    refresh(b);
  }
  const side = (t) => (!inSplit(t) ? '' : ` (나란히 · ${t === b.split.a ? (b.split.dir === 'row' ? '왼쪽' : '위') : (b.split.dir === 'row' ? '오른쪽' : '아래')})`);
  return { wcId, n: b.tabs.length, text: b.tabs.map((t, i) => `${t === b.cur ? '*' : ' '} ${i + 1}  ${t.title || hostOf(t.url) || '새 탭'} — ${t.url}${side(t)}`).join('\n') + '\n(* 지금 탭 · 번호 없는 명령은 이 탭에서)' };
}
// ccm-show (browserctl.js · main.js): a file the session made opens in a new tab of its pane, in front. It is not the pane's
// remembered address (a remote PC's file is temporary); off screen, a notification leads to it. The same name again (the file
// made anew) reloads its tab instead. name: the file as the session named it (an Office document comes as its preview's url)
async function ccmBrowserShow(sid, url, name = decodeURIComponent(url.split('/').pop())) {
  const find = () => S.sessions.find((x) => x.sessionId === sid);
  let s = find();
  if (!s) { await loadSessions(); s = find(); }
  if (!s) return { error: 'CCM 세션 목록에 이 세션이 없습니다.' };
  const b = brState(s), again = b.tabs.find((t) => t.shown === name);
  if (!again && b.tabs.length >= MAX_TABS) { // the oldest shown file makes room; the user's own pages stay
    const old = b.tabs.find((t) => t.shown && t !== b.cur);
    if (!old) return { error: `브라우저 칸의 탭이 가득합니다 (${MAX_TABS}개). 사용자에게 탭을 닫아 달라고 하세요.` };
    brCloseTab(old);
  }
  const t = again || brNewTab(b, url);
  if (again) { pick(t); t.url = url; if (t.domReady) t.view.loadURL(url); else t.pendingUrl = url; }
  t.shown = name;
  const opening = !b.open;
  b.open = true;
  if (brSeen(sid)) { const show = () => { syncBrowserPane(brCur()); renderAddr(); }; if (opening) slide(show); else show(); }
  else try { new Notification(`${s.name}: ${name}`, { body: '브라우저 칸에 띄웠습니다', silent: true }).onclick = () => { api.focusWindow(); openSession(sid); }; } catch { /* the tab is there */ }
  return { text: `CCM 브라우저 칸에 띄웠습니다: ${name}${again ? ' (같은 이름의 탭을 새로 고침)' : ''}` };
}
// a link that opens a window (target=_blank, window.open) opens a tab after its page's; false: main opens it in that page (full)
function ccmBrowserPopup(wcId, url, bg) {
  for (const b of BR.values()) for (const t of b.tabs) {
    let id = null; try { id = t.view.getWebContentsId(); } catch { /* not attached yet */ }
    if (id !== wcId) continue;
    if (b.tabs.length >= MAX_TABS) return false;
    brNewTab(b, url, bg); refresh(b);
    return true;
  }
  return false;
}
// before a click or typing: the cursor travels to (x, y) in the page; main presses once it has arrived (at once off screen)
async function ccmBrowserCursor(sid, x, y, label) {
  const b = BR.get(sid);
  if (!b) return;
  b.cx = x; b.cy = y; if (b.agent) b.agent.label = label;
  if (!shown(b) || !vis(b.tab)) return;
  renderAgent(b);
  await new Promise((r) => setTimeout(r, 480));
  const c = $('#br-cursor'); c.classList.remove('click'); void c.offsetWidth; c.classList.add('click'); // the ripple, as the press lands
}
// ccm-browser key · type (browserctl keysTo): keys sent to a page land wherever this window's keyboard focus is (once a session's
// terminal: the text went into that conversation). So that page's webview takes the focus first, or nothing is sent; then it goes back
// The move waits for a pause in the user's typing (≤ 3 s): a key pressed in the terminal during those milliseconds would land in the page
let keysPrev = null, lastKeyAt = 0;
window.addEventListener('keydown', (e) => { if (!(e.target instanceof HTMLElement && e.target.tagName === 'WEBVIEW')) lastKeyAt = Date.now(); }, true);
async function ccmBrowserKeys(sid, wcId, on) {
  const t = BR.get(sid)?.tabs.find((x) => { try { return x.view.getWebContentsId() === wcId; } catch { return false; } });
  if (!on) {
    const a = document.activeElement;
    if (t && keysPrev?.isConnected && (a === t.view || a === document.body || !a)) keysPrev.focus(); // renderAgent may have blurred the page to <body>
    keysPrev = null; return { ok: true };
  }
  if (!t) return { ok: false };
  if (document.activeElement !== t.view) {
    for (let i = 0; i < 30 && Date.now() - lastKeyAt < 500; i++) await new Promise((r) => setTimeout(r, 100));
    keysPrev = document.activeElement; t.view.focus();
  }
  return { ok: document.activeElement === t.view };
}
// a command ends: the pane stays in Claude's hands (glow, bar) until AGENT_IDLE passes with no new one
function ccmBrowserDone(sid) {
  const b = BR.get(sid);
  if (!b) return;
  b.busy = false; if (b.agent) b.agent.at = Date.now();
  renderAgent(b);
  if (brSeen(sid)) renderAddr();
  clearTimeout(b.idleT); b.idleT = setTimeout(() => {
    if (!driving(b)) for (const x of b.tabs) x.w.classList.remove('agent'); // off screen and idle: no longer drawn (a page drawn for nothing costs GPU)
    renderAgent(b); renderTabs(); if (brSeen(sid)) renderAddr();
  }, AGENT_IDLE + 100);
}
// ccm-browser reveal · a login that needs the user: open the pane (the user should look). Off screen: a notification leads to it
async function ccmBrowserReveal(sid, why) {
  const s = S.sessions.find((x) => x.sessionId === sid), b = s && BR.get(sid);
  if (!b) return { error: '이 세션의 브라우저가 없습니다.' };
  const opening = !b.open || !!b.mini;
  b.open = true; b.mini = null;
  if (b.tab && b.tab !== b.cur) brFocusTab(b.tab);
  if (brSeen(sid)) { const show = () => { syncBrowserPane(brCur()); renderAddr(); }; if (opening) slide(show); else show(); }
  else try { new Notification(`${s.name}: 브라우저를 봐 주세요`, { body: why || 'Claude 가 브라우저 칸을 열었습니다', silent: true }).onclick = () => { api.focusWindow(); openSession(sid); }; } catch { /* it is open there */ }
  return { text: '브라우저 칸을 열었습니다. 사용자가 보고 있습니다.' };
}
const sameUrl = (a, b) => { try { return new URL(a).href === new URL(b).href; } catch { return a === b; } };
function go(b, url) {
  url = url.trim(); if (!url) return;
  if (!/^[a-z]+:\/\//i.test(url)) url = (/^localhost|^\d+\.\d+\.\d+\.\d+|^[\w.-]+:\d+/.test(url) ? 'http://' : 'https://') + url;
  try { localStorage.setItem(urlKey(b.s), url); } catch { /* fine */ }
  const t = ensureTab(b);
  t.url = url;
  if (t.domReady) t.view.loadURL(url);
  else if (!sameUrl(t.view.getAttribute('src'), url)) t.pendingUrl = url; // created earlier with another src: navigate once dom-ready fires
}

const LOAD_HINTS = {
  '-105': '호스트 이름을 찾을 수 없습니다. 주소의 오타를 확인하세요.',
  '-102': '연결이 거부됐습니다. 개발 서버가 떠 있는지, 포트가 맞는지 확인하세요.',
  '-7': '응답이 없습니다 (시간 초과).',
  '-106': '네트워크에 연결돼 있지 않습니다.',
};
// drawn over the tab's own page (its box), so 나란히 shows each half's error in that half
function showLoadError(t, code, desc, url) {
  t.error = { code, desc, url };
  if (t === t.b.cur && shown(t.b)) $('#br-status').textContent = `로드 실패 ${desc || code}`;
  const isCert = /CERT|SSL/i.test(desc || '');
  t.w.querySelector('.br-error')?.remove();
  t.w.append(el('div', { class: 'br-error' },
    el('div', { class: 'code', text: `${desc || ''} (${code})` }),
    el('div', { class: 'url', text: url || t.url }),
    el('div', { class: 'msg', text: isCert ? '이 사이트의 인증서를 확인할 수 없습니다. 사내 자체 서명 인증서라면 허용하고 다시 열 수 있습니다.' : (LOAD_HINTS[String(code)] || '') }),
    isCert ? el('button', { class: 'primary', text: '이 호스트의 인증서 오류 허용 후 다시 열기', onclick: async () => { await api.trustHost(new URL(url || t.url).host); t.view.loadURL(url || t.url); } }) : null,
    el('button', { text: '다시 시도', onclick: () => t.view.loadURL(url || t.url) })));
}

// ---- picked elements → context block ----
function elementBlock(p) {
  if (p.kind === 'screenshot' && p.marked) return `[표시한 화면] ${p.url}\n파일: ${p.file}\n사용자가 이 화면 위에 펜 · 네모 · 글씨로 고칠 곳을 표시했습니다. 파일을 열어 표시를 보세요.${p.notes?.length ? `\n적은 글: ${p.notes.map((s) => `"${s}"`).join(' · ')}` : ''}`;
  if (p.kind === 'screenshot') return `[페이지 스크린샷] ${p.url}\n파일: ${p.file}`;
  if (p.kind === 'console') return `[콘솔 오류·경고] ${p.url}\n${p.items.map((c) => `${c.level === 'error' ? 'ERROR' : 'WARN'} ${c.message}${c.source ? ` (${c.source})` : ''}`).join('\n')}`;
  const src = p.source;
  const lines = [`[선택한 요소] ${p.url}`, `선택자: ${p.selector}`];
  if (p.text) lines.push(`텍스트: "${p.text}"`);
  lines.push(`크기: ${p.rect.w}×${p.rect.h} @ (${p.rect.x}, ${p.rect.y})`);
  if (src) {
    if (src.chain?.length) lines.push(`컴포넌트: ${src.chain.join(' > ')}`);
    if (src.loc) lines.push(`소스: ${src.loc}`);
  }
  lines.push(`HTML: ${p.html.length > 600 ? p.html.slice(0, 600) + '…' : p.html}`);
  if (p.file) lines.push(`스크린샷: ${p.file}`);
  return lines.join('\n');
}

// element crop / page screenshot → PNG file under userData/shots (Claude reads it by path)
async function shotElement(t, p) {
  try {
    const r = p.rect, v = t.view;
    const w = v.clientWidth, h = v.clientHeight;
    const rect = { x: Math.max(0, r.x - 8), y: Math.max(0, r.y - 8), width: Math.min(w, r.w + 16), height: Math.min(h, r.h + 16) };
    if (rect.width < 4 || rect.height < 4 || r.y > h || r.x > w) return;
    const shot = await api.captureShot(v.getWebContentsId(), rect, p.tag + (p.id ? '-' + p.id : ''));
    p.file = shot.file; p.thumb = shot.thumb;
    renderChips(t.b);
  } catch (e) { console.warn('element shot failed', e); }
}
async function shotPage(b) {
  try {
    const shot = await api.captureShot(b.cur.view.getWebContentsId(), null, 'page');
    b.picks.push({ kind: 'screenshot', url: b.cur.url, file: shot.file, thumb: shot.thumb });
    renderChips(b); if (typeof onElementPicked === 'function') onElementPicked(pickFor(b));
  } catch (e) { $('#br-status').textContent = '스크린샷 실패: ' + e.message; }
}
function attachConsole(b) {
  const t = b.cur;
  if (!t.console.length) return;
  b.picks.push({ kind: 'console', url: t.url, items: t.console.slice(-20) });
  t.console = []; renderToolbar(b); renderChips(b); if (typeof onElementPicked === 'function') onElementPicked(pickFor(b));
}
async function openSource(b, p) {
  const r = await api.openSource(b.s.cwd, p.source.loc);
  $('#br-status').textContent = r.ok ? `열림 (${r.via})` : r.error || '열기 실패';
}
const picksOf = (id) => brOn(S.sessions.find((x) => x.sessionId === id)) || BR.get(id);
function pickedBlock(sessionId) { const b = picksOf(sessionId); return b?.picks.length ? b.picks.map(elementBlock).join('\n\n') : ''; }
function takePickedBlock(sessionId) { const t = pickedBlock(sessionId); const b = picksOf(sessionId); if (b) { b.picks = []; renderChips(b); } return t; }

function renderChips(b) {
  const box = $('#br-chips');
  if (!b.picks.length) { box.replaceChildren(); return; }
  const to = pickFor(b).sessionId, t = S.terms.get(to);
  box.replaceChildren(
    el('div', { class: 'chips-head' },
      el('span', { text: `선택한 요소 ${b.picks.length}개 · 다음 챗 메시지에 함께 전달됩니다` }),
      t?.ptyId ? el('button', { text: '터미널에 붙여넣기', 'data-tip': '프롬프트 입력란에 블록으로 붙입니다 (전송은 직접)', onclick: () => { api.ptyWrite(t.ptyId, '\x1b[200~' + pickedBlock(to) + '\n\x1b[201~'); b.picks = []; renderChips(b); } }) : null,
      el('button', { text: '지우기', onclick: () => { b.picks = []; renderChips(b); } })),
    ...b.picks.map((p, i) => el('div', { class: 'chip', 'data-tip': elementBlock(p) },
      p.thumb ? el('img', { class: 'chip-thumb', src: p.thumb }) : null,
      p.kind === 'screenshot' ? el('span', { class: 'chip-sel', text: p.marked ? '✎ 표시한 화면' : '📷 페이지 스크린샷' })
        : p.kind === 'console' ? el('span', { class: 'chip-sel', text: `콘솔 ${p.items.length}건` })
        : el('span', { class: 'chip-sel', text: `${p.tag}${p.id ? '#' + p.id : ''}${p.classes.slice(0, 2).map((c) => '.' + c).join('')}` }),
      p.kind === 'element' && p.source?.chain?.length ? el('span', { class: 'chip-src', text: p.source.chain.slice(-2).join(' > ') + (p.source.loc ? ` · ${p.source.loc.split(/[\\/]/).pop()}` : '') }) : (p.source?.loc ? el('span', { class: 'chip-src', text: p.source.loc.split(/[\\/]/).pop() }) : null),
      p.kind === 'element' && p.source?.loc && /\.[a-z]+(:\d+)?(:\d+)?$/i.test(p.source.loc) ? el('button', { class: 'mini', text: '소스 열기', 'data-tip': p.source.loc, onclick: (e) => { e.stopPropagation(); openSource(b, p); } }) : null,
      p.kind === 'element' && p.text ? el('span', { class: 'chip-text', text: `"${p.text.slice(0, 40)}${p.text.length > 40 ? '…' : ''}"` }) : p.kind === 'console' ? el('span', { class: 'chip-text', text: p.items[p.items.length - 1].message }) : null,
      el('span', { class: 'x', text: '×', onclick: () => { b.picks.splice(i, 1); renderChips(b); } }))));
}

// ---- the small card: drag to move, a plain click grows it back ----
(() => {
  const grow = $('#br-mini .grow');
  grow.onpointerdown = (e) => {
    if (e.button) return;
    const x0 = e.clientX, y0 = e.clientY, { r, b: b0 } = MINI; let moved = false;
    grow.setPointerCapture(e.pointerId);
    grow.onpointermove = (m) => { if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return; const b = brOn(brCur()); if (!b?.mini) return; moved = true; MINI.r = r - (m.clientX - x0); MINI.b = b0 - (m.clientY - y0); placeMini(b); };
    grow.onpointerup = grow.onpointercancel = () => { grow.onpointermove = grow.onpointerup = grow.onpointercancel = null; grow.dragged = moved; if (moved) try { localStorage.setItem('browserMini', JSON.stringify({ r: MINI.r, b: MINI.b })); } catch { /* not kept */ } };
  };
  grow.onclick = () => { if (grow.dragged) { grow.dragged = false; return; } const b = brOn(brCur()); if (b) setMini(b, false); };
  $('#br-mini .x').onclick = () => { const b = brOn(brCur()); if (b) closePane(b); };
})();
// ---- divider drag ----
(() => {
  const div = $('#br-divider'); let dragging = false;
  div.onmousedown = (e) => { dragging = true; e.preventDefault(); document.body.classList.add('dragging'); };
  window.addEventListener('mousemove', (e) => { if (!dragging) return; const w = Math.min(Math.max(window.innerWidth - e.clientX, 320), window.innerWidth * 0.8); pane.style.width = w + 'px'; });
  // kept as a share of the window, so it fits the next window too (style.css: 50% · 56% on a wide window until dragged)
  window.addEventListener('mouseup', () => { if (!dragging) return; dragging = false; document.body.classList.remove('dragging'); const f = pane.getBoundingClientRect().width / window.innerWidth; pane.style.width = `${(f * 100).toFixed(1)}%`; try { localStorage.setItem('browserW', f.toFixed(3)); } catch { /* not kept */ } });
  try { const f = +localStorage.getItem('browserW'); if (f > 0.15 && f < 0.85) pane.style.width = `${(f * 100).toFixed(1)}%`; } catch { /* default width */ }
})();
// 나란히: the grip between the two halves sets their shares
(() => {
  const views = $('#br-views'); let b = null;
  $('#br-grip').onmousedown = (e) => { b = brOn(brCur()); if (!b?.split) { b = null; return; } e.preventDefault(); document.body.classList.add('dragging', b.split.dir === 'row' ? 'cols' : 'rows'); };
  window.addEventListener('mousemove', (e) => {
    if (!b?.split || !document.body.classList.contains('dragging')) return;
    const r = views.getBoundingClientRect(), sp = b.split;
    sp.f = Math.min(0.85, Math.max(0.15, sp.dir === 'row' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height));
    sp.a.w.style.flex = `${sp.f} 1 0`; sp.b.w.style.flex = `${1 - sp.f} 1 0`;
  });
  window.addEventListener('mouseup', () => { if (!b) return; b = null; document.body.classList.remove('dragging', 'cols', 'rows'); });
})();
