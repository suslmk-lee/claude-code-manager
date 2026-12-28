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
// 도표 보기 :: the same for a shape pressed in a diagram, or for all of it (스타일). A copy from another PC is not watched: that session shows it again
const DG_QUICK = [['뒤에 단계 추가', '이 뒤에 단계를 하나 추가해 줘. 무엇을 넣을지는 흐름을 보고 제안해 줘'], ['빼기', '이 도형을 빼고 앞뒤를 자연스럽게 이어 줘']];
const DG_STYLES = [['밝은 카드', '흰 카드와 아이콘'], ['어두운 기술 자료', '층마다 강조색'], ['잡지', '큰 글자와 색면'], ['여정 지도', '부서를 잇는 굵은 길'], ['차분한 보고서', '옅은 선과 적은 색']];
const dgText = (i, s, ask) => `[도표에서 고른 부분] ${i.copied ? i.name : i.file} · ${s.style ? '전체' : `도형 ${s.id.replace(/\s+/g, '-')}`}\n> ${s.style ? '도표 전체' : s.text || '(글자 없음)'}\n\n${ask}\n${/\?\s*$/.test(ask) ? MD_ASK
  : `(이 도표 :: ccm-show 스킬의 diagram.md 를 따라 같은 파일을 고쳐 저장해 주세요. ${s.style ? '도형 · 글자 · 순서 같은 내용과 data-id 는 그대로 둡니다' : '고른 부분에 필요한 만큼만 고치고, 나머지 도형의 위치 · 모양 · 색은 그대로 둡니다'}${i.copied ? '. 저장한 뒤 ccm-show 로 다시 띄워 주세요' : ''})`}`;
// the SVG drawn at twice its size, by this window: what is copied and saved is a plain picture. Read as HTML, so a small slip in it does no harm
async function dgPng(svg) {
  const root = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg'), vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const w = vb[2] || parseFloat(root.getAttribute('width')) || 1600, h = vb[3] || parseFloat(root.getAttribute('height')) || 1000, k = Math.min(2, 8000 / Math.max(w, h));
  root.setAttribute('width', w * k); root.setAttribute('height', h * k);
  const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`;
  await img.decode().catch(() => { throw new Error('그림으로 바꾸지 못했습니다'); });
  const c = el('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/png'))).arrayBuffer());
}
async function dgAct(t, { act, rect }) {
  if (act === 'style') return mdAsk(t, { style: true, rect });
  const url = t.view.getURL(), say = (x) => { try { t.view.send('dgsay', x); } catch { /* closed meanwhile */ } };
  try {
    const svg = await api.dgSvg(url); if (!svg) return; // not a diagram made here
    const r = await api.dgPng(url, await dgPng(svg), act === 'copy');
    if (r.error) throw new Error(r.error);
    if (r.ok) say(act === 'copy' ? '그림을 복사했습니다. PPT나 메신저에 붙여 넣으세요.' : `저장했습니다: ${r.name}`);
  } catch (e) { say(`하지 못했습니다. ${e.message}`); }
}
async function mdAsk(t, s) { // s: null = nothing selected any more
  t.md?.remove(); t.md = null; const n = t.mdN = (t.mdN || 0) + 1;
  if (!s || t.mark || t.picking) return;
  const i = await api.mdInfo(t.view.getURL()).catch(() => null); if (!i || n !== t.mdN) return; // not a document made here
  const dg = i.kind === 'dg'; let words = false; // words: the box holds the shape's own text, to be changed as it is
  const inp = el('input', { placeholder: s.style ? '원하는 모양새를 적어도 됩니다' : dg ? '이 도형을 어떻게 할까요?' : '이 부분을 어떻게 할까요?', 'aria-label': '고른 부분에 대한 지시', onkeydown: (e) => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Enter' && inp.value.trim()) send(inp.value.trim()); else if (e.key === 'Escape') mdAsk(t, null); } });
  const note = el('p', { role: 'status', hidden: '' });
  const fail = (why) => { for (const x of box.querySelectorAll('button, input')) x.disabled = false; note.hidden = false; note.textContent = why; };
  const send = async (ask) => {
    if (words && !i.copied) { const r = await api.dgText(t.view.getURL(), { ...s.edit, to: ask }).catch((e) => ({ error: e.message })); if (n === t.mdN) if (r.error) fail(r.error); else mdAsk(t, null); return; }
    if (words) ask = `글자 「${s.edit.old}」를 「${ask}」로 바꿔 줘`; else if (s.style && !DG_STYLES.some(([x]) => ask.includes(`「${x}」`))) ask = `모양새를 이렇게 바꿔 줘: ${ask}`;
    const id = pickFor(t.b).sessionId; for (const x of box.querySelectorAll('button, input')) x.disabled = true;
    let ok = false, why = '';
    try { const text = (dg ? dgText : mdText)(i, s, ask); ok = ONLY.on && ONLY.view === id ? await onlySend(id, text, []) : await onlySendNow(id, text, [], Date.now()); } catch (e) { why = e.message; }
    if (n !== t.mdN) return;
    if (ok) { box.replaceChildren(el('p', { role: 'status', text: i.copied ? '세션에 보냈습니다.' : '세션에 보냈습니다. 고치면 이 화면이 바로 바뀝니다.' })); setTimeout(() => { if (n === t.mdN) mdAsk(t, null); }, 2200); return; }
    fail(`보내지 못했습니다. ${why || '세션이 답을 기다리는 중이거나 다른 터미널에서 실행 중일 수 있습니다.'}`);
  };
  const box = t.md = el('div', { class: 'md-ask', role: 'dialog', 'aria-label': '고른 부분에 지시하기' }, el('div', { class: 'md-in' }, inp, el('button', { class: 'ccmy-go', 'aria-label': '보내기', onclick: () => inp.value.trim() && send(inp.value.trim()) })),
    s.style ? el('div', { class: 'md-q dg-styles' }, ...DG_STYLES.map(([name, hint]) => el('button', { onclick: () => send(`모양새를 「${name}」 스타일로 바꿔 줘`) }, el('b', { text: name }), el('small', { text: hint })))) : el('div', { class: 'md-q' }, dg && s.edit ? el('button', { text: '글자 바꾸기', 'data-tip': i.copied ? '세션에 부탁해 바꿉니다' : 'AI 없이 바로 바꿉니다', onclick: () => { words = true; inp.value = s.edit.old; inp.setAttribute('aria-label', '새 글자'); inp.focus(); inp.select(); } }) : null, ...(dg ? DG_QUICK : MD_QUICK).map(([name, ask]) => el('button', { text: name, onclick: () => send(ask) })), el('button', { text: '질문하기', 'data-tip': '파일은 고치지 않고 답만 받습니다', onclick: () => send(`${(inp.value.trim() || '이 부분을 설명해 줄래').replace(/\?+$/, '')}?`) }), dg ? null : el('span', { text: s.a === s.b ? `${s.a}번째 줄` : `${s.a}~${s.b}번째 줄` })), note);
  const z = t.view.getZoomFactor(), W = t.w.clientWidth, H = t.w.clientHeight, top = (s.rect.y + s.rect.h) * z + 8;
  t.w.append(box);
  box.style.left = `${Math.max(8, Math.min(s.rect.x * z, W - box.offsetWidth - 8))}px`;
  box.style.top = `${top + box.offsetHeight + 8 <= H ? top : Math.max(8, Math.min(s.rect.y * z - box.offsetHeight - 8, H - box.offsetHeight - 8))}px`; // no room under it: over it
}
api.onMdChanged((m) => { for (const b of BR.values()) for (const t of b.tabs) if (String(t.url).split('#')[0] === m.url) try { t.view.send('md', m); } catch { /* not attached */ } });
