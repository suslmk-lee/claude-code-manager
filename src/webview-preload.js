'use strict';
// Runs inside the browser pane's page (isolated world). Implements the element picker:
// hover highlight, click capture, and a description (selector, text, html, framework source hints) sent to the host.
const { ipcRenderer } = require('electron');

let picking = false, box = null, label = null, lastEl = null;

function ensureOverlay() {
  if (box) return;
  box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #d97757;background:rgba(217,119,87,.12);border-radius:3px;transition:all .04s;display:none';
  label = document.createElement('div');
  label.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;background:#d97757;color:#fff;font:11px/1.4 -apple-system,Helvetica,sans-serif;padding:1px 6px;border-radius:3px;max-width:60vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:none';
  document.documentElement.append(box, label);
}
function short(el) { return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + [...el.classList].slice(0, 2).map((c) => '.' + c).join(''); }
function highlight(el) {
  const r = el.getBoundingClientRect();
  Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  Object.assign(label.style, { display: 'block', left: Math.max(0, r.left) + 'px', top: (r.top > 22 ? r.top - 20 : r.bottom + 2) + 'px' });
  label.textContent = `${short(el)}  ${Math.round(r.width)}×${Math.round(r.height)}`;
}
function cssPath(el) {
  const parts = [];
  for (let e = el, n = 0; e && e.nodeType === 1 && n < 8; e = e.parentElement, n++) {
    if (e.id) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
    let p = e.tagName.toLowerCase() + [...e.classList].slice(0, 2).map((c) => '.' + CSS.escape(c)).join('');
    const sib = e.parentElement ? [...e.parentElement.children].filter((x) => x.tagName === e.tagName) : [];
    if (sib.length > 1) p += `:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`;
    parts.unshift(p);
    if (e.tagName === 'BODY') break;
  }
  return parts.join(' > ');
}
function sourceInfo(el) {
  for (const a of ['data-v-inspector', 'data-source', 'data-locator', 'data-loc', 'data-inspector-location', 'data-sourceloc']) {
    const host = el.closest(`[${a}]`);
    if (host) return { kind: a, loc: host.getAttribute(a), chain: [] };
  }
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  if (key) {
    const chain = []; let src = null; let f = el[key];
    for (let n = 0; f && n < 60; f = f.return, n++) {
      const t = f.type;
      const name = typeof t === 'function' ? (t.displayName || t.name) : t && typeof t === 'object' ? (t.displayName || t.render?.displayName || t.render?.name || t.type?.name) : null;
      if (name && !/^(Fragment|Suspense|Provider|Consumer)$/.test(name)) chain.push(name);
      if (!src && f._debugSource) src = `${f._debugSource.fileName}:${f._debugSource.lineNumber}`;
    }
    return { kind: 'react', chain: chain.slice(0, 6).reverse(), loc: src };
  }
  const v = el.__vueParentComponent || el.__vue__;
  if (v) {
    const chain = []; let c = v;
    for (let n = 0; c && n < 8; c = c.parent || c.$parent, n++) { const name = c.type?.name || c.type?.__name || c.$options?.name; if (name) chain.push(name); }
    return { kind: 'vue', chain: chain.reverse(), loc: v.type?.__file || v.$options?.__file || null };
  }
  return null;
}
function describe(el) {
  const r = el.getBoundingClientRect();
  return {
    url: location.href, title: document.title, selector: cssPath(el), tag: el.tagName.toLowerCase(), id: el.id || '',
    classes: [...el.classList].slice(0, 10), text: (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 200),
    html: el.outerHTML.slice(0, 1500), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, source: sourceInfo(el),
  };
}
function onMove(e) { const el = document.elementFromPoint(e.clientX, e.clientY); if (el && el !== lastEl && el !== box && el !== label) { lastEl = el; highlight(el); } }
function onClick(e) {
  if (!picking) return;
  e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
  const el = document.elementFromPoint(e.clientX, e.clientY) || lastEl;
  if (!el || el === box || el === label) return;
  ipcRenderer.sendToHost('picked', describe(el));
  if (!e.shiftKey) setPicking(false); // shift-click keeps picking for multiple elements
}
function onKey(e) { if (e.key === 'Escape' && picking) { setPicking(false); ipcRenderer.sendToHost('pick-cancel'); } }
function setPicking(on) {
  picking = on; ensureOverlay();
  if (on) { document.addEventListener('mousemove', onMove, true); document.addEventListener('click', onClick, true); document.addEventListener('keydown', onKey, true); document.documentElement.style.cursor = 'crosshair'; }
  else { document.removeEventListener('mousemove', onMove, true); document.removeEventListener('click', onClick, true); document.removeEventListener('keydown', onKey, true); document.documentElement.style.cursor = ''; box.style.display = 'none'; label.style.display = 'none'; lastEl = null; }
  ipcRenderer.sendToHost('picking', on);
}
// 브라우저 계정 :: a login submitted here (a filled password field) is offered to the window, which asks whether to save it
// (src/vault.js). Logins CCM typed itself are already saved: the window drops them. Top frame only (preloads do not run in iframes)
let lastCred = '';
function grab() {
  const pw = [...document.querySelectorAll('input[type=password]')].find((e) => e.value);
  if (!pw) return;
  const user = [...(pw.form || document).querySelectorAll('input')].filter((e) => /^(text|email|tel|)$/.test(e.getAttribute('type') || '') && e.value && (e.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING)).pop();
  const c = { url: location.href, user: user ? user.value : '', pw: pw.value }, key = c.user + '\n' + c.pw;
  if (key === lastCred) return;
  lastCred = key;
  ipcRenderer.sendToHost('cred', c);
}
document.addEventListener('submit', grab, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && e.target.type === 'password') grab(); }, true);
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('button,input[type=submit],[role=button]')) grab(); }, true);
ipcRenderer.on('pick', (_e, on) => setPicking(!!on));
ipcRenderer.on('ping', () => ipcRenderer.sendToHost('ready'));
ipcRenderer.sendToHost('ready');

// ---------- 문서 보기 (src/mdview.js 가 만든 쪽, body.ccm-md) :: the page runs no script, so its 목차 · 문서/원문 · updates are done here, and a
// phrase selected in it goes to the host with its lines. The host acts only on pages the app made (api.mdInfo): any page can carry the class
const $m = (q) => document.querySelector(q);
const isMd = () => !!document.body?.classList.contains('ccm-md');
function mdLine(node, offset) {
  const el = (node.nodeType === 1 ? node : node.parentElement)?.closest('[data-l]'); if (!el) return 0;
  const l = Number(el.dataset.l), tr = el.tagName === 'TABLE' && (node.nodeType === 1 ? node : node.parentElement).closest('tr');
  if (tr) return l + (tr.rowIndex ? tr.rowIndex + 1 : 0); // the line of dashes under the head
  if (!/^(P|PRE|LI)$/.test(el.tagName)) return l;
  const r = document.createRange(); r.setStart(el, 0); r.setEnd(node, offset);
  return l + (el.dataset.code === '1' ? 1 : 0) + (r.toString().match(/\n/g) || []).length;
}
let mdHad = false;
function mdSel() {
  const s = getSelection(), text = s && !s.isCollapsed ? s.toString().trim() : '', main = $m('main');
  if (!text || !main.contains(s.anchorNode) || !main.contains(s.focusNode)) { if (mdHad) { mdHad = false; ipcRenderer.sendToHost('mdsel', null); } return; }
  const r = s.getRangeAt(0); let end = r.endContainer, off = r.endOffset;
  if (off === 0) { // a triple click ends at the start of the next block
    const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT); let last = null;
    for (let n = w.nextNode(); n && n !== end && !(end.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING); n = w.nextNode()) if (n.data.trim()) last = n;
    if (last) { end = last; off = last.data.trimEnd().length; }
  }
  const a = mdLine(r.startContainer, r.startOffset), b = Math.max(a, mdLine(end, off)), q = r.getBoundingClientRect();
  mdHad = true; ipcRenderer.sendToHost('mdsel', { text: text.slice(0, 4000), a, b, rect: { x: q.x, y: q.y, w: q.width, h: q.height } });
}
const mdUnits = () => [...document.querySelectorAll('#doc :is(h1,h2,h3,h4,h5,h6,p,li,tr,pre)')].filter((e) => !e.querySelector('p,li,pre'));
function mdSpy() { const hs = [...document.querySelectorAll('#toc button')], on = hs.findLast((x) => (document.getElementById(x.dataset.to)?.getBoundingClientRect().top ?? 1e9) < 90) || hs[0]; for (const x of hs) x.classList.toggle('on', x === on); }
addEventListener('DOMContentLoaded', () => {
  if (!isMd()) return;
  document.addEventListener('mouseup', () => setTimeout(mdSel, 10)); document.addEventListener('keyup', (e) => { if (e.shiftKey || /^(Arrow|Escape)/.test(e.key)) mdSel(); });
  document.addEventListener('mousedown', () => { if (mdHad) { mdHad = false; ipcRenderer.sendToHost('mdsel', null); } });
  let tick = 0; addEventListener('scroll', () => { if (mdHad) { mdHad = false; ipcRenderer.sendToHost('mdsel', null); } if (!tick) tick = requestAnimationFrame(() => { tick = 0; mdSpy(); }); }, { passive: true });
  document.addEventListener('click', (e) => {
    const to = e.target.closest('[data-to]'), view = e.target.closest('[data-view]'), a = e.target.closest('a[href^="#"]');
    if (a) e.preventDefault(); // <base> would send it to the folder
    const id = to ? to.dataset.to : a ? decodeURIComponent(a.getAttribute('href').slice(1)) : null;
    if (id != null) { $m('#raw').hidden || $m('[data-view=doc]').click(); document.getElementById(id)?.scrollIntoView(); }
    if (view) { const raw = view.dataset.view === 'raw'; $m('#raw').hidden = !raw; $m('#doc').hidden = raw; for (const x of document.querySelectorAll('[data-view]')) x.setAttribute('aria-pressed', String(x === view)); }
  });
  mdSpy();
});
// ---------- 도표 보기 (body.ccm-dg) :: a shape (its data-id group) pressed goes to the host with its words and, when one piece of text was
// meant, which one it is; 스타일 · 그림 복사 · PNG로 저장 are the host's to do
const isDg = () => !!document.body?.classList.contains('ccm-dg');
const dgTexts = (el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = []; for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.trim() && !n.parentElement.closest('style')) out.push(n); return out; };
const dgSay = (s) => s.map((n) => n.data.trim().replace(/\s+/g, ' ')).join(' ');
const dgRect = (el) => { const q = el.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height }; };
function dgOff() { document.querySelector('#dg .on')?.classList.remove('on'); if (mdHad) { mdHad = false; ipcRenderer.sendToHost('mdsel', null); } }
const dgFar = (n, p) => { const r = document.createRange(); r.selectNode(n); const q = r.getBoundingClientRect(); return Math.hypot(Math.max(q.left - p.x, 0, p.x - q.right), Math.max(q.top - p.y, 0, p.y - q.bottom)); };
function dgPick(el, at) { // at: where it was pressed (the nearest text is the one meant); null from the keyboard
  dgOff(); el.classList.add('on');
  const all = dgTexts(el), hit = at ? all.toSorted((a, b) => dgFar(a, at) - dgFar(b, at))[0] : all[0];
  let edit = null;
  if (hit) { const old = hit.data.trim(), same = dgTexts(document.querySelector('#dg svg')).filter((n) => n.data.trim() === old); edit = { old, at: same.indexOf(hit), of: same.length }; }
  mdHad = true; ipcRenderer.sendToHost('mdsel', { id: el.dataset.id.slice(0, 80), text: dgSay(all).slice(0, 600), edit, rect: dgRect(el) });
}
let dgWas = new Map(); // id → its markup as drawn, before the attributes below
function dgMarkup() { const all = [...document.querySelectorAll('#dg [data-id]')]; dgWas = new Map(all.map((e) => [e.dataset.id, e.outerHTML])); for (const e of all) { e.setAttribute('tabindex', '0'); e.setAttribute('role', 'button'); e.setAttribute('aria-label', dgSay(dgTexts(e)).slice(0, 120) || e.dataset.id); } }
addEventListener('DOMContentLoaded', () => {
  if (!isDg()) return;
  dgMarkup();
  document.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]'), el = e.target.closest('#dg [data-id]');
    if (e.target.closest('a')) e.preventDefault();
    if (act) { dgOff(); ipcRenderer.sendToHost('dgact', { act: act.dataset.act, rect: dgRect(act) }); } else if (el) dgPick(el, { x: e.clientX, y: e.clientY }); else dgOff();
  });
  document.addEventListener('keydown', (e) => { const el = e.target.closest?.('#dg [data-id]'); if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); dgPick(el, null); } else if (e.key === 'Escape') dgOff(); });
  addEventListener('scroll', dgOff, { passive: true });
});
ipcRenderer.on('dgsay', (_e, text) => { if (isDg()) document.querySelector('#info').textContent = text; });
function dgDraw(m) {
  const box = document.querySelector('#dg'), was = dgWas, y = scrollY;
  box.innerHTML = m.body; document.querySelector('#info').textContent = m.info;
  const now = [...box.querySelectorAll('[data-id]')].filter((e) => was.get(e.dataset.id) !== e.outerHTML);
  dgMarkup();
  for (const e of now) if (!now.some((x) => x !== e && e.contains(x))) e.classList.add('new'); // the innermost that changed
  scrollTo({ top: y, behavior: 'instant' });
}
ipcRenderer.on('md', (_e, m) => { // the file changed: drawn again where it was, what is new lit for a moment
  if (isDg()) return dgDraw(m);
  if (!isMd()) return;
  const was = new Set(mdUnits().map((e) => e.textContent)), y = scrollY, fresh = [];
  $m('#doc').innerHTML = m.body; $m('#toc').innerHTML = m.toc; $m('#raw').textContent = m.raw; $m('#info').textContent = m.info;
  for (const e of mdUnits()) if (!was.has(e.textContent)) { e.classList.add('new'); fresh.push(e); }
  scrollTo({ top: y, behavior: 'instant' }); mdSpy();
  if (fresh.length && !fresh.some((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })) fresh[0].scrollIntoView({ block: 'center' }); // it changed out of sight
});
