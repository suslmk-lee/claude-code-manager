'use strict';
// a safeguard refusal in one of the app's own CCMy conversations: it starts over, the turn is asked once more, then the user is told
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/ccmy.js'), 'utf8');
const cut = src.slice(src.indexOf('const ccmyRefusal ='), src.indexOf('async function ccmyAsk('));
const AUP = "API Error: Sonnet 5.6's safeguards flagged this message (https://www.anthropic.com/legal/aup). …";
function make() {
  const log = [], CCMY = { turns: [], msgs: [], closing: {}, links: new Map(), eventN: 3, status: '' };
  const c = vm.createContext({ CCMY, Date, api: { ccmyClose: (k) => log.push(`close ${k}`), ccmySend: async (t, m, k) => { log.push(`send ${k} ${t}`); } },
    ccmyAutoModel: () => 'sonnet', ccmyModel: () => 'haiku', ccmyThreadRender() {}, ccmyLeadFree: (id) => log.push(`free ${id}`) });
  vm.runInContext(`${cut}\nthis.f = { ccmyRefusal, ccmyRefused, ccmyPrompt };`, c);
  return { ...c.f, CCMY, log, refuse: (k) => { const i = CCMY.turns.findIndex((t) => t.conv === k); c.f.ccmyRefused(k, CCMY.turns.splice(i, 1)[0]); } };
}
test('only the safeguard error counts as a refusal', () => {
  const { ccmyRefusal } = make();
  assert.ok(ccmyRefusal(AUP)); assert.ok(!ccmyRefusal('API Error: 529 overloaded')); assert.ok(!ccmyRefusal(`세션이 "${AUP}" 를 만났습니다`)); assert.ok(!ccmyRefusal(undefined));
});
test('알림 요약: starts over, asks again once with what waited behind it, then says so', () => {
  const x = make(); x.ccmyPrompt('A', { event: true, sessionId: 'a', cap: '작업 완료 · a' }); x.ccmyPrompt('B', { event: true, sessionId: 'b' }); x.log.length = 0;
  x.refuse('event');
  assert.deepEqual(x.log, ['close event', 'send event A', 'send event B']);
  assert.ok(x.CCMY.turns.every((t) => t.at > x.CCMY.closing.event)); // the old conversation's 'closed' must not drop them
  x.refuse('event');
  assert.equal(x.CCMY.msgs.length, 1); assert.equal(x.CCMY.msgs[0].sessionId, 'a'); assert.deepEqual(x.CCMY.turns.map((t) => t.text), ['B']);
});
test('조율: already sent → never asked again, the link is free', () => {
  const y = make(); y.CCMY.links.set('l', { count: 1 }); y.ccmyPrompt('A', { lead: true, link: 'l' }); y.CCMY.links.get('l').count++; y.log.length = 0; y.refuse('lead');
  assert.deepEqual(y.log, ['close lead', 'free l']);
});
test('the chat is not thrown away', () => { const x = make(); x.ccmyPrompt('A'); x.log.length = 0; x.refuse('chat'); assert.deepEqual(x.log, []); assert.equal(x.CCMY.msgs[0].who, 'error'); });
