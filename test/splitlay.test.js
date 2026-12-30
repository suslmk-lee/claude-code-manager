const test = require('node:test');
const assert = require('node:assert');
const { layoutsOf, cellsOf, dropOn, sideAt } = require('../src/renderer/splitlay.js');
const Z = { x: 0.6, y: 0.4, c: [0.3, 0.3], d: [0.2, 0.3, 0.1] };

test('every shape fills the whole once', () => {
  for (const n of [2, 3, 4]) for (const l of layoutsOf(n)) {
    const c = cellsOf(l, n, Z); assert.equal(c.length, n);
    for (let x = 0.05; x < 1; x += 0.1) for (let y = 0.05; y < 1; y += 0.1) assert.equal(c.filter(([a, b, w, h]) => x >= a && x < a + w && y >= b && y < b + h).length, 1, `${l} ${n}`);
  }
});
test('a dropped tab lands on that side of the pane, whatever the shape', () => {
  for (const n of [1, 2, 3]) for (const l of n === 1 ? ['tile'] : layoutsOf(n)) for (const to of [...'abc'].slice(0, n)) for (const side of ['left', 'right', 'up', 'down']) {
    const ids = [...'abc'].slice(0, n), r = dropOn(ids, l, 'z', to, side), what = `${l} ${n} ${to} ${side}`;
    assert.deepEqual([...r.ids].sort(), [...ids, 'z'].sort(), what);
    const c = cellsOf(r.layout, n + 1, Z), [x, y, w, h] = c[r.ids.indexOf('z')], [a, b, v, k] = c[r.ids.indexOf(to)], eq = (p, q) => Math.abs(p - q) < 1e-9;
    assert.ok({ left: eq(x + w, a) && eq(y, b), right: eq(a + v, x) && eq(y, b), up: eq(y + h, b) && eq(x, a), down: eq(b + k, y) && eq(x, a) }[side], what);
  }
});
test('a pane already here trades places; two turn as dropped', () => {
  assert.deepEqual(dropOn(['a', 'b', 'c'], 'flip', 'a', 'c', 'up'), { ids: ['c', 'b', 'a'], layout: 'flip' });
  assert.deepEqual(dropOn(['a', 'b'], 'tile', 'a', 'b', 'down'), { ids: ['b', 'a'], layout: 'rows' });
  assert.equal(dropOn(['a'], 'tile', 'a', 'a', 'left'), null);
});
test('sideAt', () => { assert.deepEqual([[0.1, 0.5], [0.9, 0.4], [0.5, 0.1], [0.4, 0.95], [0.5, 0.55]].map(([x, y]) => sideAt(x, y)), ['left', 'right', 'up', 'down', 'down']); assert.equal(sideAt(0.52, 0.55, 'right'), 'right'); assert.equal(sideAt(0.5, 0.7, 'right'), 'down'); }); // the side shown stays until another is clearly nearer
