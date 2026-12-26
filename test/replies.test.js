'use strict';
// the buttons that answer for the user (CCMy만 보기): which answers get which, and what a model's list may turn into
const test = require('node:test'), assert = require('node:assert');
const { rule, clean } = require('../src/replies');

test('rule: 「…할까요?」 gets its own verb, a question it cannot tell goes to the model, the rest gets nothing', () => {
  const first = (t) => rule(t)?.[0];
  assert.deepEqual(rule('고쳤습니다.\n\n이 수정을 v0.2.13으로 릴리즈할까요? 급하지 않으시면 묶어서 내도 됩니다.'), ['릴리즈해', '아직 하지 마', '뭐가 바뀌었어?']);
  assert.equal(first('PR #21을 올렸습니다. 머지할까요?'), '머지해');
  assert.equal(first('이렇게 고쳐서 dev에 올릴까요?'), '진행해');
  assert.equal(first('**`src/main.js`를 커밋할까요?**'), '커밋해');
  for (const t of ['시안 A · B 중 어느 것이 좋을까요?', '어떻게 할까요?', '지금 할까요, 아니면 나중에 할까요?', '이 방식이 맞나요?', '머지할까요? 릴리즈할까요?']) assert.equal(rule(t), null, t);
  for (const t of ['', '릴리즈가 끝났습니다.', '무엇을 할까요?\n\n첫째 설명.\n\n둘째 설명.', '끝났습니다.\n\n```js\na ? b : c?\n```', 'https://x.dev/?a=1 에 올렸습니다.']) assert.deepEqual(rule(t), [], t);
  for (const t of ['임시 폴더를 삭제할까요?', '설정을 초기화할까요?', 'Should I delete the branch?']) assert.deepEqual(rule(t), [], t); // that yes is typed
});
test('clean: short lines only, nothing Claude Code would run as a command', () => {
  assert.deepEqual(clean('```json\n["B로 해", "B로 해", " A로 해 ", "/clear", "!rm -rf x", "다 삭제해", 3]\n```'), ['B로 해', 'A로 해']);
  assert.deepEqual(clean('["a\\nb", "' + 'x'.repeat(41) + '"]'), []);
  assert.deepEqual(clean('모르겠습니다'), []);
});
