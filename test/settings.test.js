'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/settings.js'), 'utf8');

test('settings: 설정 찾기 wants every word, and puts a hit in the name first', () => {
  const find = new Function(`${/function findSettings[\s\S]*?\n}/.exec(src)[0]}; return findSettings;`)();
  const ix = [{ name: '글자 크기', text: '화면 › 터미널 글꼴 · 동작 글자 크기 투명' }, { name: '배경 투명도', text: '화면 › 터미널 글꼴 · 동작 배경 투명도' }, { name: 'GPU로 그리기', text: '화면 GPU로 그리기' }];
  assert.deepStrictEqual(find(ix, '투명').map((x) => x.name), ['배경 투명도', '글자 크기']);
  assert.deepStrictEqual(find(ix, ' gpu  화면 ').map((x) => x.name), ['GPU로 그리기']);
  assert.deepStrictEqual(find(ix, '투명 gpu'), []);
});

test('settings: every tab another part of the app opens by id is there', () => {
  const dir = path.join(__dirname, '../src/renderer'), used = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/openLook\('(\w+)'\)/g)].map((m) => m[1]));
  assert.ok(used.includes('keys'));
  for (const id of used) assert.match(src, new RegExp(`\\['${id}', '`), id);
});
