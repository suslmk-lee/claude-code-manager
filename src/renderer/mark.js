'use strict';
/* global el, $, api, svgIcon, ICON, ONLY, pickFor, renderChips, renderToolbar, onElementPicked, onlyNote */
// 브라우저 칸에 표시하기 (12/27) :: 펜 · 네모 · 글씨로 페이지 위에 그리고 「대화에 추가」 — 표시가 든 화면이 그 세션의 다음 말에 사진으로 간다
// (CCMy 모드: 입력 칸의 사진 · Command 모드: 칸 아래 선택 목록). The marks lie over the page (.br-mark in the tab's box), never in it:
// the page gets no pointer meanwhile, and Claude's ccm-browser waits (browser.js ccmBrowserEnsure). t.mark = { tool, color, items }
const MARK_COLORS = ['#e2533a', '#2b7cd3', '#1f9d63', '#111111'], MARK_NS = 'http://www.w3.org/2000/svg';
const MARK_ICON = { box: '<rect x="4.5" y="6" width="15" height="12" rx="1.5"/>', text: '<path d="M6 6h12M12 6v12.5M9.5 18.5h5"/>', undo: '<path d="M8 8h6.5a4.2 4.2 0 0 1 0 8.4H9M8 8l3.2-3.2M8 8l3.2 3.2"/>' };
const MARK_TOOLS = [['pen', '펜', ICON.pen], ['box', '네모', MARK_ICON.box], ['text', '글씨', MARK_ICON.text]];
function markToggle(b) { const t = b.cur; if (t.mark) markOff(t); else markOn(t); renderToolbar(b); }
function markOff(t) { t.mark?.el.remove(); t.mark = null; }
function markOn(t) {
  const m = t.mark = { tool: 'pen', color: 0, items: [] }, svg = document.createElementNS(MARK_NS, 'svg'), bar = el('div', { class: 'br-marks', role: 'toolbar', 'aria-label': '표시 도구', onpointerdown: (e) => e.stopPropagation() });
  svg.setAttribute('class', 'br-mark-svg');
  const at = (e) => { const r = layer.getBoundingClientRect(); return [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top)]; };
  const bt = (label, body, onclick, on) => { const x = el('button', { type: 'button', 'aria-label': label, 'data-tip': label, onclick, ...(on == null ? {} : { 'aria-pressed': String(on) }) }); x.append(typeof body === 'string' ? svgIcon(body) : body); return x; };
  const tools = () => bar.replaceChildren(...MARK_TOOLS.map(([k, name, icon]) => bt(name, icon, () => { m.tool = k; tools(); }, m.tool === k)),
    bt('색 바꾸기', el('i', { style: `background:${MARK_COLORS[m.color]}` }), () => { m.color = (m.color + 1) % MARK_COLORS.length; tools(); }),
    bt('마지막 표시 지우기 (⌘Z)', MARK_ICON.undo, undo), el('span', { class: 'sep' }),
    el('button', { type: 'button', class: 'add', text: '대화에 추가', ...(m.items.length ? {} : { disabled: '' }), 'data-tip': m.items.length ? '표시가 든 화면을 다음 말에 사진으로 붙입니다' : '먼저 화면에 표시해 주세요', onclick: () => markAdd(t).catch((x) => { $('#br-status').textContent = '표시를 붙이지 못했습니다: ' + x.message; }) }),
    bt('표시 그만하기 (Esc)', ICON.x, () => { markOff(t); renderToolbar(t.b); }));
  const draw = () => { // the marks as SVG, redrawn whole: there are never many
    svg.replaceChildren(...m.items.map((it) => {
      const c = MARK_COLORS[it.c], n = document.createElementNS(MARK_NS, it.k === 'pen' ? 'polyline' : it.k === 'box' ? 'rect' : 'text');
      if (it.k === 'pen') n.setAttribute('points', it.pts.map((p) => p.join(',')).join(' '));
      else if (it.k === 'box') for (const [a, v] of Object.entries(markRect(it))) n.setAttribute(a, v);
      else { n.setAttribute('x', it.x); n.setAttribute('y', it.y); n.textContent = it.s; }
      n.style.cssText = it.k === 'text' ? `fill:${c}` : `stroke:${c}`; return n;
    }));
    tools();
  };
  const undo = () => { m.items.pop(); draw(); };
  const write = (x, y) => { // 글씨: a small field where it was pressed; Enter or leaving it keeps what was typed
    const c = m.color, inp = el('input', { 'aria-label': '적을 글', placeholder: '적고 Enter', style: `left:${x}px;top:${y - 14}px;color:${MARK_COLORS[c]}`, onpointerdown: (e) => e.stopPropagation(),
      onkeydown: (e) => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Enter') inp.blur(); else if (e.key === 'Escape') { inp.value = ''; inp.blur(); } },
      onblur: () => { const s = inp.value.trim(); inp.remove(); if (s) { m.items.push({ k: 'text', c, x, y: y + 5, s: s.slice(0, 200) }); draw(); } } });
    layer.append(inp); inp.focus();
  };
  const layer = m.el = el('div', { class: 'br-mark', tabindex: '0', 'aria-label': '화면에 표시하는 중. Esc 로 끝냅니다',
    onkeydown: (e) => { if (e.key === 'Escape') { markOff(t); renderToolbar(t.b); } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); } },
    onpointerdown: (e) => {
      if (e.button || layer.querySelector('input')) return;
      const [x, y] = at(e);
      if (m.tool === 'text') { e.preventDefault(); return write(x, y); }
      const it = m.tool === 'pen' ? { k: 'pen', c: m.color, pts: [[x, y]] } : { k: 'box', c: m.color, x, y, x1: x, y1: y };
      m.items.push(it); try { layer.setPointerCapture(e.pointerId); } catch { /* no such pointer: it still draws while over the layer */ }
      layer.onpointermove = (ev) => { const [a, b] = at(ev); if (it.k === 'pen') it.pts.push([a, b]); else { it.x1 = a; it.y1 = b; } draw(); };
      layer.onpointerup = () => { layer.onpointermove = layer.onpointerup = null; const r = markRect(it); if (it.k === 'pen' ? it.pts.length < 2 : r.width < 4 && r.height < 4) m.items.splice(m.items.indexOf(it), 1); draw(); }; // a bare click leaves nothing
    } }, svg, bar);
  t.w.append(layer); draw(); layer.focus();
}
const markRect = (it) => ({ x: Math.min(it.x, it.x1), y: Math.min(it.y, it.y1), width: Math.abs(it.x1 - it.x), height: Math.abs(it.y1 - it.y) });
// the page as it is now with the marks painted on, as a PNG: a canvas the size of the capture (k: capture pixels per CSS pixel)
async function markPicture(t) {
  const v = t.view, shot = await api.captureShot(v.getWebContentsId(), null, 'mark', true), img = new Image();
  img.src = shot.data; await img.decode();
  const c = document.createElement('canvas'), g = c.getContext('2d'), k = img.width / v.clientWidth;
  c.width = img.width; c.height = img.height; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0); // white under a see-through page
  g.lineCap = g.lineJoin = 'round'; g.textBaseline = 'alphabetic';
  for (const it of t.mark.items) {
    g.strokeStyle = g.fillStyle = MARK_COLORS[it.c]; g.lineWidth = 3 * k;
    if (it.k === 'pen') { g.beginPath(); it.pts.forEach(([x, y], i) => (i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k))); g.stroke(); }
    else if (it.k === 'box') { const r = markRect(it); g.strokeRect(r.x * k, r.y * k, r.width * k, r.height * k); }
    else { g.font = `600 ${16 * k}px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`; g.lineWidth = 4 * k; g.strokeStyle = '#fff'; g.strokeText(it.s, it.x * k, it.y * k); g.fillText(it.s, it.x * k, it.y * k); }
  }
  return c;
}
async function markAdd(t) {
  const b = t.b, to = pickFor(b), c = await markPicture(t), notes = t.mark.items.filter((it) => it.k === 'text').map((it) => it.s);
  if (ONLY.on && ONLY.att && ONLY.view === to.sessionId) { // CCMy 모드: a picture in that session's box, like one pasted
    await ONLY.att.take([new File([await new Promise((ok) => c.toBlob(ok, 'image/png'))], '표시한 화면.png', { type: 'image/png' })]);
    onlyNote('표시한 화면을 붙였습니다. 말을 덧붙여 보내 주세요.');
  } else {
    const small = document.createElement('canvas'); small.height = 36; small.width = Math.round(c.width * 36 / c.height); small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
    b.picks.push({ kind: 'screenshot', marked: true, notes, url: t.url, file: await api.saveImage(c.toDataURL('image/png'), 'mark', to.profile), thumb: small.toDataURL() });
    renderChips(b); if (typeof onElementPicked === 'function') onElementPicked(to);
  }
  markOff(t); renderToolbar(b);
}
