'use strict';
const test = require('node:test'), assert = require('node:assert');
const shown = require('../src/shown');
test('recent: pictures shown after `since`, a file once (its last showing), three at most, no path given out', async () => {
  shown.add('s', '/a/old.png'); await new Promise((r) => setTimeout(r, 5)); const since = Date.now() - 1;
  for (const f of ['/a/1.png', '/a/page.html', '/a/2.JPG', '/a/1.png', '/a/3.png', '/a/4.png']) shown.add('s', f);
  const l = shown.recent('s', since);
  assert.deepEqual(l.map((x) => x.name), ['1.png', '3.png', '4.png']); assert.deepEqual(Object.keys(l[0]), ['id', 'name']);
  assert.deepEqual(shown.recent('none', 0), []);
});
