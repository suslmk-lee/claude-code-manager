'use strict';
// CCMy's box: a quick question leaves what is being written alone, and a session picked with @ goes along by its id
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/ccmy.js'), 'utf8');
function make() {
  const sent = [], x = { S: { cliVersion: '2.1.358' }, needClaude: async () => true, CCMY: { msgs: [], briefs: [] }, sent, api: {}, Event: class {}, ccmyInput: { value: '쓰던 글', dispatchEvent() {} }, ccmyAtt: { list: [], clear() { this.list = []; } }, ccmyTo: [{ id: 'ab12', name: '기획안' }], ccmyToDraw() {}, runShown: require('../src/renderer/runcmd.js').runShown, ccmyPrompt: (t) => sent.push(t) };
  vm.runInContext(`${src.slice(src.indexOf('async function ccmyAsk('), src.indexOf('function ccmyReset('))}\nthis.ask = ccmyAsk;`, vm.createContext(x)); return x;
}
test('a quick question: the draft, its pictures and its session stay', async () => {
  const x = make(); x.ccmyAtt.list = [{}]; await x.ask('지금 상황 정리해줘');
  assert.deepEqual(x.sent, ['지금 상황 정리해줘']); assert.equal(x.ccmyInput.value, '쓰던 글'); assert.equal(x.ccmyTo.length, 1); assert.equal(x.ccmyAtt.list.length, 1);
});
test('the box: sent with the id of the session picked, then empty', async () => {
  const x = make(); await x.ask();
  assert.match(x.sent[0], /"기획안" \(id ab12\)[\s\S]*\n쓰던 글$/); assert.equal(x.CCMY.msgs[0].text, '@기획안 쓰던 글'); assert.equal(x.ccmyInput.value, ''); assert.equal(x.ccmyTo.length, 0);
  await x.ask(); assert.equal(x.sent.length, 1); // nothing written: nothing sent
});
test('no Claude Code on this PC: nothing is sent and what was typed stays', async () => {
  const x = make(); x.S.cliVersion = null; await x.ask();
  assert.equal(x.sent.length, 0); assert.equal(x.CCMY.msgs.length, 0); assert.equal(x.ccmyInput.value, '쓰던 글'); assert.equal(x.ccmyTo.length, 1);
});
test('@ opens the list after a space or at the start, not inside an address', () => {
  const at = vm.runInNewContext(/const CCMY_AT = (\/.+?\/)[,;]/.exec(src)[1]);
  assert.equal(at.exec('이거 @기획')[2], '기획'); assert.ok(at.exec('@')); assert.ok(!at.exec('a@b')); assert.ok(!at.exec('@기획 보내'));
});
