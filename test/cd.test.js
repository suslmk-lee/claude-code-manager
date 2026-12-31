'use strict';
// 작업 폴더 바꾸기 :: termDraft reads what is typed in Claude Code's input box, so /cd never lands behind a draft
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8').match(/^function termDraft[\s\S]*?^}/m)[0];
const termDraft = new Function(`${src}; return termDraft;`)();
const term = (...rows) => ({ rows: rows.length, buffer: { active: { baseY: 0, getLine: (i) => { const cells = [...rows[i]].map((c) => ({ c: c === '·' ? 'x' : c, dim: c === '·' })); return { length: cells.length, translateToString: () => cells.map((x) => x.c).join(''), getCell: (x) => ({ getChars: () => cells[x].c, isDim: () => cells[x].dim }) }; } } } });
test('termDraft: the last ❯ line, without the dim suggestion; null when no input box is on screen', () => {
  assert.equal(termDraft(term('❯ an earlier message', '● reply', '❯ ', '─ auto mode')), '');
  assert.equal(termDraft(term('❯ earlier', '❯ 쓰던 글', '─')), '쓰던 글');
  assert.equal(termDraft(term('❯ ····', '─')), '');
  assert.equal(termDraft(term('● reply', '─')), null);
});
