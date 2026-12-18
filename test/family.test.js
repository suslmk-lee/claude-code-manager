'use strict';
const test = require('node:test'), assert = require('node:assert');
const { familyOrder } = require('../src/renderer/family.js');

const run = (tabs, made, grouped = []) => {
  const { fam, tabs: out } = familyOrder(tabs, (id) => made[id], new Set(tabs.filter((id) => !grouped.includes(id))));
  return { tabs: out, fam: Object.fromEntries(fam) };
};

test('familyOrder: the tabs a session made follow its tab; a grandchild joins the top maker with a tab', () => {
  assert.deepEqual(run(['a', 'x', 'k1', 'y', 'k2'], { k1: 'a', k2: 'a' }), { tabs: ['a', 'k1', 'k2', 'x', 'y'], fam: { a: ['k1', 'k2'] } });
  assert.deepEqual(run(['g', 'a', 'k1'], { k1: 'a', g: 'k1' }), { tabs: ['a', 'g', 'k1'], fam: { a: ['g', 'k1'] } });
  assert.deepEqual(run(['g', 'k1'], { k1: 'a', g: 'k1' }), { tabs: ['k1', 'g'], fam: { k1: ['g'] } }, 'the maker has no tab: the next one up is the root');
});

test('familyOrder: no family without the maker\'s tab, inside a 나란히 보기 group, or for a loop in the records', () => {
  assert.deepEqual(run(['x', 'k'], { k: 'z' }), { tabs: ['x', 'k'], fam: {} });
  assert.deepEqual(run(['a', 'x', 'k'], { k: 'a' }, ['a']), { tabs: ['a', 'x', 'k'], fam: {} }, 'grouped maker');
  assert.deepEqual(run(['a', 'x', 'k'], { k: 'a' }, ['k']), { tabs: ['a', 'x', 'k'], fam: {} }, 'grouped child');
  assert.deepEqual(run(['a', 'b', 'x'], { a: 'b', b: 'a' }), { tabs: ['a', 'b', 'x'], fam: {} }, 'a ↔ b: both stay');
});
