'use strict';
// 나란히 보기의 모양 :: which shapes n panes can take, where each pane sits, and what dropping a tab on a pane's edge makes (app.js draws it)
// tile: 2 side by side · 3 one tall left + two stacked · 4 2×2 / flip: 3 only, the tall one right / cols · rows: all in one line
(() => {
const layoutsOf = (n) => (n < 3 ? ['tile', 'rows'] : n === 3 ? ['tile', 'flip', 'cols', 'rows'] : ['tile', 'cols', 'rows']);
const layoutOn = (layout, n) => (layoutsOf(n).includes(layout) ? layout : 'tile'); // a group keeps its layout while its number of panes changes
// each pane's place as fractions of the whole [left, top, width, height]
function cellsOf(layout, n, z) {
  const l = layoutOn(layout, n), { x, y } = z;
  if (l === 'cols' || (l === 'rows' && n > 2)) {
    const f = n === 3 ? z.c : z.d; let at = 0;
    return [...f, 1 - f.reduce((a, b) => a + b, 0)].map((v) => { const p = at; at += v; return l === 'cols' ? [p, 0, v, 1] : [0, p, 1, v]; });
  }
  if (n === 2) return l === 'rows' ? [[0, 0, 1, y], [0, y, 1, 1 - y]] : [[0, 0, x, 1], [x, 0, 1 - x, 1]];
  if (n === 3) return l === 'flip' ? [[0, 0, x, y], [0, y, x, 1 - y], [x, 0, 1 - x, 1]] : [[0, 0, x, 1], [x, 0, 1 - x, y], [x, y, 1 - x, 1 - y]];
  return [[0, 0, x, y], [x, 0, 1 - x, y], [0, y, x, 1 - y], [x, y, 1 - x, 1 - y]];
}
// tab `from` dropped on the `side` (left · right · up · down) of pane `to`, the panes being ids in `layout` → { ids, layout } or null
function dropOn(ids, layout, from, to, side) {
  const i = ids.indexOf(to), n = ids.length, l = layoutOn(layout, n);
  if (i < 0 || from === to) return null;
  if (ids.includes(from) && n > 2) return { ids: ids.map((id) => (id === from ? to : id === to ? from : id)), layout: l }; // already here: the two trade places
  const flat = side === 'left' || side === 'right', two = side === 'left' || side === 'up' ? [from, to] : [to, from];
  const rest = ids.filter((id) => id !== to && id !== from), line = ids.filter((id) => id !== from).flatMap((id) => (id === to ? two : [id]));
  if (!rest.length) return { ids: two, layout: flat ? 'tile' : 'rows' };
  if (flat ? l !== 'rows' || n === 2 : l === 'rows') return { ids: line, layout: flat ? 'cols' : 'rows' };
  if (n === 2) return i ? { ids: [...rest, ...two], layout: 'tile' } : { ids: [...two, ...rest], layout: 'flip' };
  const [p, q] = rest, [a, b] = two; // 2×2: the pair in the row or the column its pane was in
  if (flat) return { ids: i ? [p, q, a, b] : [a, b, p, q], layout: 'tile' };
  return { ids: (l === 'flip' ? i < 2 : !i) ? [a, p, b, q] : [p, a, q, b], layout: 'tile' };
}
// the edge a point (fractions of the pane) is nearest to; the one shown now (was) stays until another is clearly nearer, or it would flicker on the diagonals
function sideAt(fx, fy, was) {
  const near = { left: 0.5 - fx, right: fx - 0.5, up: 0.5 - fy, down: fy - 0.5 }, best = Object.keys(near).reduce((a, b) => (near[b] > near[a] ? b : a));
  return was && near[was] > near[best] - 0.08 ? was : best;
}
const splitlay = { layoutsOf, layoutOn, cellsOf, dropOn, sideAt };
if (typeof module !== 'undefined') module.exports = splitlay; else Object.assign(globalThis, splitlay);
})();
