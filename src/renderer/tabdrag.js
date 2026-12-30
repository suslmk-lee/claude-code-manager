'use strict';
/* global $, el, S, SPLIT_MAX, groupTeam, addSplit, moveTab, renderTabs, refreshSessions, dropPlan, dropTo, agentIcon, cliKey */
// 탭 끌기 :: the pointer itself, not the system's drag and drop: that one moves its picture and reports at its own pace, and lost the drag when a
// refresh redrew the strip. Places are measured once, the page is touched once a frame and only where the target changed. While S.dragTab is
// set renderTabs and refreshSessions wait (app.js); tdEnd lets them run.
const TD_FAR = 5, TD_EDGE = 32; // px before a press is a drag · px at the strip's ends that scroll it
function tabPress(e, s) {
  if (e.button || e.ctrlKey || S.dragTab || e.target.closest('.x')) return;
  const strip = $('#tabs'), id = s.sessionId, pid = e.pointerId, from = [e.clientX, e.clientY];
  let [x, y] = from, on = false, raf = 0, geo, ghost, spot, mark, now = null;
  const measure = () => {
    const box = (n) => n.getBoundingClientRect(), pane = S.view === 'sessions' && S.tab === 'terminal' ? $('#session-detail > .pane.term') : null;
    geo = { bar: box($('header')), strip: box(strip), scroll: strip.scrollLeft, pane, r: pane && box(pane), cols: pane ? [...pane.querySelectorAll('.split-col[data-id]')].map((n) => ({ id: n.dataset.id, r: box(n) })) : [],
      tabs: [...strip.querySelectorAll('.tab')].map((n) => ({ n, id: n.dataset.id, r: box(n) })), groups: [...strip.querySelectorAll('.tgroup')].map((n) => ({ n, g: S.groups[n.dataset.g], r: box(n) })) };
  };
  const inside = (r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
  // → { key, node + cls (a mark in the strip) | plan (a place among the panes), go } | null
  const target = () => {
    if (y < geo.bar.bottom && y >= geo.bar.top) {
      const sx = Math.min(Math.max(x, geo.strip.left), geo.strip.right), dist = (r) => Math.max(r.left - sx, sx - r.right, 0);
      const b = geo.groups.find((k) => sx >= k.r.left && sx < k.r.right), g = b?.g;
      if (g && !groupTeam(g) && !g.ids.includes(id) && g.ids.length < SPLIT_MAX) return { key: `g${b.n.dataset.g}`, node: b.n, cls: 'drop-in', go: () => addSplit(id, g) };
      const t = geo.tabs.reduce((a, k) => (!a || dist(k.r) < dist(a.r) ? k : a), null); if (!t || t.id === id) return null;
      const after = sx > t.r.left + t.r.width / 2; return { key: t.id + after, node: t.n, cls: after ? 'drop-after' : 'drop-before', go: () => moveTab(id, t.id, after) };
    }
    if (!geo.pane || !inside(geo.r)) return null;
    const plan = dropPlan(id, x, y, geo, now?.plan); return plan && { key: `p${plan.no || [plan.layout, ...plan.ids]}`, plan, go: plan.no ? null : () => dropTo(id, plan) };
  };
  const paint = () => {
    raf = 0; if (!on) return;
    ghost.style.transform = `translate(${x + 12}px, ${y + 10}px)`;
    const way = y < geo.bar.bottom && strip.scrollWidth > strip.clientWidth ? (x < geo.strip.left + TD_EDGE ? -1 : x > geo.strip.right - TD_EDGE ? 1 : 0) : 0;
    if (way) { strip.scrollLeft += way * 9; raf = requestAnimationFrame(paint); }
    if (strip.scrollLeft !== geo.scroll || (geo.pane && !geo.pane.isConnected)) measure();
    const t = target(); if (t?.key === now?.key) { if (t) now = t; return; }
    mark?.classList.remove('drop-in', 'drop-before', 'drop-after'); mark = t?.node; mark?.classList.add(t.cls);
    if (!t?.plan) { spot?.remove(); spot = null; } else {
      if (!spot?.isConnected) geo.pane.append(spot = el('div', { class: 'drop-spot' }));
      const [l, u, w, h] = t.plan.cell || [0, 0, 1, 1]; spot.classList.toggle('no', !!t.plan.no); spot.textContent = t.plan.no || '';
      Object.assign(spot.style, { left: `calc(${l * 100}% + 6px)`, top: `calc(${u * 100}% + 6px)`, width: `calc(${w * 100}% - 12px)`, height: `calc(${h * 100}% - 12px)` });
    }
    now = t;
  };
  const start = () => {
    on = true; S.dragTab = id; measure(); strip.setPointerCapture?.(pid);
    document.body.classList.add('tab-drag'); geo.tabs.find((t) => t.id === id)?.n.classList.add('dragging');
    document.body.append(ghost = el('div', { class: 'tab-ghost' }, el('img', { src: agentIcon(cliKey(s)), alt: '' }), el('span', { text: s.name })));
  };
  const move = (ev) => {
    if (ev.pointerId !== pid) return; x = ev.clientX; y = ev.clientY;
    if (!on) { if (Math.hypot(x - from[0], y - from[1]) < TD_FAR) return; start(); }
    if (!raf) raf = requestAnimationFrame(paint);
  };
  const tdEnd = (drop) => {
    for (const [k, f] of on_) window.removeEventListener(k, f, true);
    if (!on) return;
    if (drop) { cancelAnimationFrame(raf); paint(); } // where it was let go, not where the last frame saw it
    on = false; cancelAnimationFrame(raf); if (strip.hasPointerCapture?.(pid)) strip.releasePointerCapture(pid);
    const quiet = (ev) => ev.stopPropagation(); window.addEventListener('click', quiet, true); setTimeout(() => window.removeEventListener('click', quiet, true)); // letting go is not a press
    ghost.remove(); spot?.remove(); mark?.classList.remove('drop-in', 'drop-before', 'drop-after'); document.body.classList.remove('tab-drag'); strip.querySelector('.tab.dragging')?.classList.remove('dragging');
    S.dragTab = null; const late = renderTabs.late; renderTabs.late = false;
    if (drop && now?.go) now.go(); else if (late) renderTabs();
    refreshSessions();
  };
  const on_ = [['pointermove', move], ['pointerup', (ev) => ev.pointerId === pid && tdEnd(true)], ['pointercancel', (ev) => ev.pointerId === pid && tdEnd(false)], ['blur', (ev) => ev.target === window && tdEnd(false)],
    ['keydown', (ev) => { if (ev.key === 'Escape' && on) { ev.preventDefault(); ev.stopPropagation(); tdEnd(false); } }]];
  for (const [k, f] of on_) window.addEventListener(k, f, true);
}
