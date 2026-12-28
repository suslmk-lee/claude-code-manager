'use strict';
const test = require('node:test'), assert = require('node:assert');
const { familyOrder, forkLabels } = require('../src/renderer/family.js');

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

test('forkLabels: short only right behind the source, for forks that kept their given name', () => {
  const t = (id, name, from) => ({ id, name, from }), run = (...tabs) => Object.fromEntries(forkLabels(tabs));
  assert.deepEqual(run(t('a', 'A'), t('f', 'A (fork)', 'a'), t('g', 'A (fork 2)', 'a'), t('x', 'X')), { f: '포크', g: '포크 2' });
  assert.deepEqual(run(t('a', 'A'), t('f', 'A (fork)', 'a'), t('g', 'A (fork 2)', 'f')), { f: '포크', g: '포크 2' }, 'a fork of the fork');
  assert.deepEqual(run(t('a', 'renamed'), t('f', 'A (fork)', 'a')), { f: '포크' }, 'the source was renamed');
  assert.deepEqual(run(t('a', 'A'), t('x', 'X'), t('f', 'A (fork)', 'a')), {}, 'moved away');
  assert.deepEqual(run(t('f', 'A (fork)', 'a'), t('g', 'A (fork 2)', 'a')), {}, 'the source has no tab');
  assert.deepEqual(run(t('a', 'A'), t('f', '새 일', 'a')), {}, 'renamed fork');
  assert.deepEqual(run(t('a', 'A'), t('n', 'A (fork)', undefined)), {}, 'only looks like one');
});
