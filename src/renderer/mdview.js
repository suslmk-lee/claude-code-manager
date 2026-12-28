'use strict';
/* global el, $, api, S, ONLY, cur, svgIcon, ICON, pickFor, ccmBrowserShow, onlySend, onlySendNow, onlyNote, renderToolbar, BR */
// 문서 보기, the window's side (src/mdview.js makes the page, webview-preload.js reads the selection): a phrase selected in a document of
// the pane brings up a small box under it; what is asked goes to the pane's session with the file, the lines and the phrase
const MD_PAGE = /\/shown\/md-[^/]+\/[^/]+\.html(?:#.*)?$/;
const MD_QUICK = [['더 짧게', '더 짧게 줄여 줘'], ['쉽게', '더 쉬운 말로 바꿔 줘'], ['표로', '표로 정리해 줘']];
async function mdShow(sid, file) {
  const r = await api.mdOpen(file).catch((e) => ({ error: e.message })), x = r.error ? r : await ccmBrowserShow(sid, r.url, r.name);
  if (x.error) { if (ONLY.on) onlyNote(x.error); else alert(x.error); }
}
// the app's own colours, so the document reads as part of it (a page made here only)
function mdTheme(t) {
  if (!MD_PAGE.test(t.view.getURL())) return;
  const p = el('i', { hidden: '' }); document.body.append(p);
  const c = (v) => { p.style.color = ''; p.style.color = `var(--${v})`; return getComputedStyle(p).color; };
  const css = `:root{${['bg', 'fg', 'dim', 'line', 'acc', 'link'].map((v) => `--${v}:${c(v)}!important`).join(';')};--soft:color-mix(in srgb,${c('fg')} 8%,${c('bg')})!important}`;
  p.remove(); t.view.insertCSS(css).catch(() => { /* gone meanwhile */ });
}
// said outright, or a session may answer with the new sentence and leave the file as it is (only.js onlyMe leaves these lines out)
const MD_FIX = '(이 파일에서 고른 부분만 고쳐 저장해 주세요. 나머지는 그대로 둡니다)', MD_ASK = '(질문입니다. 파일은 고치지 말고 답만 해 주세요)';
const mdText = (i, s, ask) => `[문서에서 고른 부분] ${i.copied ? i.name : i.file} · ${s.a === s.b ? s.a : `${s.a}~${s.b}`}번째 줄\n${(s.text.length > 1500 ? s.text.slice(0, 1500) + ' …(뒤를 줄임)' : s.text).split('\n').map((l) => `> ${l}`).join('\n')}\n\n${ask}\n${/\?\s*$/.test(ask) ? MD_ASK : MD_FIX}`;
async function mdAsk(t, s) { // s: null = nothing selected any more
  t.md?.remove(); t.md = null; const n = t.mdN = (t.mdN || 0) + 1;
  if (!s || t.mark || t.picking) return;
  const i = await api.mdInfo(t.view.getURL()).catch(() => null); if (!i || n !== t.mdN) return; // not a document made here
  const inp = el('input', { placeholder: '이 부분을 어떻게 할까요?', 'aria-label': '고른 부분에 대한 지시', onkeydown: (e) => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Enter' && inp.value.trim()) send(inp.value.trim()); else if (e.key === 'Escape') mdAsk(t, null); } });
  const note = el('p', { role: 'status', hidden: '' });
  const send = async (ask) => {
    const id = pickFor(t.b).sessionId; for (const x of box.querySelectorAll('button, input')) x.disabled = true;
    let ok = false, why = '';
    try { const text = mdText(i, s, ask); ok = ONLY.on && ONLY.view === id ? await onlySend(id, text, []) : await onlySendNow(id, text, [], Date.now()); } catch (e) { why = e.message; }
    if (n !== t.mdN) return;
    if (ok) { box.replaceChildren(el('p', { role: 'status', text: '세션에 보냈습니다. 고치면 이 화면이 바로 바뀝니다.' })); setTimeout(() => { if (n === t.mdN) mdAsk(t, null); }, 2200); return; }
    for (const x of box.querySelectorAll('button, input')) x.disabled = false;
    note.hidden = false; note.textContent = `보내지 못했습니다. ${why || '세션이 답을 기다리는 중이거나 다른 터미널에서 실행 중일 수 있습니다.'}`;
  };
  const box = t.md = el('div', { class: 'md-ask', role: 'dialog', 'aria-label': '고른 부분에 지시하기' }, el('div', { class: 'md-in' }, inp, el('button', { class: 'ccmy-go', 'aria-label': '보내기', onclick: () => inp.value.trim() && send(inp.value.trim()) })),
    el('div', { class: 'md-q' }, ...MD_QUICK.map(([name, ask]) => el('button', { text: name, onclick: () => send(ask) })), el('button', { text: '질문하기', 'data-tip': '파일은 고치지 않고 답만 받습니다', onclick: () => send(`${(inp.value.trim() || '이 부분을 설명해 줄래').replace(/\?+$/, '')}?`) }), el('span', { text: s.a === s.b ? `${s.a}번째 줄` : `${s.a}~${s.b}번째 줄` })), note);
  const z = t.view.getZoomFactor(), W = t.w.clientWidth, H = t.w.clientHeight, top = (s.rect.y + s.rect.h) * z + 8;
  t.w.append(box);
  box.style.left = `${Math.max(8, Math.min(s.rect.x * z, W - box.offsetWidth - 8))}px`;
  box.style.top = `${top + box.offsetHeight + 8 <= H ? top : Math.max(8, Math.min(s.rect.y * z - box.offsetHeight - 8, H - box.offsetHeight - 8))}px`; // no room under it: over it
}
api.onMdChanged((m) => { for (const b of BR.values()) for (const t of b.tabs) if (String(t.url).split('#')[0] === m.url) try { t.view.send('md', m); } catch { /* not attached */ } });
