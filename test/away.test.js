'use strict';
// 맡겨 두기: rounds go on by themselves, what was run is read from the record, nothing is typed into a menu, limits hold
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const away = require('../src/away'), DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'away-')), MIN = 60000;
test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));
const rep = (r, more = '') => `했습니다.\n\n[회차 보고]\n결과: ${r}\n고친 것: 합계 계산\n${more}`;
function make(o = {}) {
  const x = { t: 1.8e12, sent: [], turns: [], alerts: [], usage: 10, awake: false, all: [{ sessionId: 's1', short: 'aaaaaaaa', name: '주문', cwd: o.cwd || DIR, kind: 'background', live: true, status: 'idle' }] };
  x.s = x.all[0]; x.file = o.file || path.join(DIR, `${Math.random()}.json`);
  x.make = () => away.create({ file: x.file, now: () => x.t, sessions: async () => x.all, turns: async () => x.turns, send: async (_s, text) => { x.sent.push(text); return x.fail ? { error: '못 보냄' } : { text: '' }; }, usage: async () => ({ fiveHour: { pct: x.usage } }), changed() {}, alert: (a) => x.alerts.push(a), awake: (on) => { x.awake = on; } });
  x.a = x.make();
  x.turn = (role, text, more) => { x.t += 1000; x.turns.push({ role, text, ts: new Date(x.t).toISOString(), ...more }); };
  x.rest = async () => { await x.a.tick(); x.t += 10000; await x.a.tick(); }; // noticed idle, then idle long enough
  x.say = async (text, tested) => { if (tested) { x.turn('tool', 'npm test', { id: 't', test: true }); x.turn('result', '', { test: { pass: 5, fail: 0 } }); } x.turn('assistant', text); await x.rest(); };
  x.go = (more) => x.a.start({ id: 's1', goal: '검토해 줘', hours: 3, kids: 3, perm: 'test', refs: [], ...more });
  return x;
}
test('a round ends → the next one is asked for; a claimed test without a test command is not taken as one', async () => {
  const x = make(); assert.deepEqual(await x.go(), { ok: true }); assert.ok(x.awake); assert.match(x.sent[0], /검토해 줘[\s\S]*커밋하지 않고[\s\S]*3개까지/);
  await x.say(rep('통과', '시험: 5개 통과\n결정할 것: 결제 저장소도 고칠까요'), true);
  assert.match(x.sent[1], /2회차/); assert.doesNotMatch(x.sent[1], /찾지 못했습니다/);
  await x.say(rep('통과', '시험: 다 통과함\n결정할 것: 없음'));
  assert.match(x.sent[2], /시험 명령을 찾지 못했습니다/);
  const a = x.a.list()[0]; assert.deepEqual(a.rounds.map((r) => r.seen), [{ pass: 5, fail: 0 }, null]); assert.deepEqual(a.asks, ['결제 저장소도 고칠까요']);
});
test('two rounds with nothing to fix → wrap-up → the final report ends it', async () => {
  const x = make(); await x.go(); await x.say(rep('고칠 것 없음')); await x.say(rep('고칠 것 없음'));
  assert.match(x.sent[2], /최종 보고/); await x.say('[최종 보고]\n결과: 통과\n확인하지 못한 것: 실제 결제', true);
  const a = x.a.list()[0]; assert.equal(a.phase, 'done'); assert.deepEqual(a.final.unseen, ['실제 결제']); assert.match(a.why, /연속/); assert.equal(x.alerts.at(-1).kind, 'done'); assert.ok(!x.awake); assert.equal(x.sent.length, 3);
});
test('the time, and the usage limit, start the wrap-up', async () => {
  const x = make(); await x.go(); x.t += 166 * MIN; await x.a.tick(); assert.match(x.sent[1], /거의 끝났습니다/);
  const y = make(); await y.go(); y.usage = 96; await y.a.tick(); assert.match(y.sent[1], /사용량/);
});
test('a wrap-up in the middle of a round: that round and what was kept for the user stay in the report', async () => {
  const x = make(); await x.go(); await x.say(rep('통과', '결정할 것: 취소 줄의 표시 이름'), true); await x.a.end('s1', true); x.s.status = 'busy'; await x.a.tick(); assert.match(x.sent[2], /최종 보고/); x.s.status = 'idle';
  x.turn('assistant', rep('통과', '결정할 것: 새 질문')); await x.say('[최종 보고]\n결과: 통과\n시험: `npm test`', true);
  const a = x.a.list()[0]; assert.equal(a.phase, 'done'); assert.equal(a.rounds.length, 2); assert.deepEqual(a.asks, ['취소 줄의 표시 이름', '새 질문']); assert.deepEqual(a.final.test, ['npm test']);
});
test('an open menu is never typed into: told once, goes on after the answer', async () => {
  const x = make(); await x.go(); x.turn('tool', 'rm -rf build'); x.s.state = 'blocked'; x.t += 200 * MIN - 180 * MIN; await x.rest(); await x.rest();
  assert.equal(x.sent.length, 1); assert.equal(x.alerts.filter((a) => a.kind === 'stuck').length, 1);
  x.s.state = ''; x.turn('result', ''); await x.say(rep('통과'), true); assert.equal(x.sent.length, 2);
});
test('an ask in words instead of a report is pointed back; three in a row end it · working sub-sessions are waited for', async () => {
  const x = make(); await x.go(); x.s.state = 'blocked'; x.s.job = { needs: '커밋할까요?' }; await x.say('커밋할까요?'); assert.match(x.sent[1], /회차 보고/);
  await x.say('커밋할까요?'); await x.say('커밋할까요?'); assert.equal(x.a.list()[0].phase, 'done');
  const y = make(); await y.go(); y.all.push({ sessionId: 'k', madeById: 's1', live: true, status: 'busy' }); await y.say(rep('통과'), true); assert.equal(y.sent.length, 1);
  y.all.pop(); await y.rest(); assert.equal(y.sent.length, 2);
});
test('sub-sessions: inside the number at once, over it or Fable not', async () => {
  const x = make(); assert.equal(x.a.gate('s1', [{}], x.all), null); await x.go({ kids: 2 });
  assert.deepEqual(x.a.gate('s1', [{}, {}], x.all), { ok: true }); assert.ok(x.a.gate('s1', [{}, {}, {}], x.all).no); assert.ok(x.a.gate('s1', [{ model: 'claude-fable-5-2' }], x.all).ask);
  const all = [...x.all, { sessionId: 'k', madeById: 's1', live: true, status: 'busy' }, { sessionId: 'k2', madeById: 's1', live: true, status: 'idle' }]; assert.ok(x.a.gate('s1', [{}, {}], all).no); assert.ok(x.a.gate('s1', [{}], all).ok);
});
test('kept across a restart; a session that is gone ends it; refused starts', async () => {
  const x = make(); await x.go(); x.a = x.make(); x.a.wake(); assert.ok(x.awake); x.all.length = 0; await x.a.tick(); x.t += 2 * MIN; await x.a.tick(); assert.match(x.a.list()[0].why, /꺼져서/);
  const y = make(); for (const b of [{ goal: ' ' }, { hours: 0 }, { kids: 9 }, { refs: [{ dir: '/nope-x' }] }]) assert.ok((await y.go(b)).error); y.fail = true; assert.ok((await y.go()).error); assert.equal(y.a.list().length, 0);
});
test('the end looks at git: files left, commits made, a reference folder that changed', async () => {
  const repo = (n) => { const d = path.join(DIR, n); fs.mkdirSync(d); const g = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a]); g('init', '-q'); g('commit', '-q', '--allow-empty', '-m', 'a'); return { d, g }; };
  const w = repo('work'), r = repo('ref'), x = make({ cwd: w.d }); await x.go({ refs: [{ dir: r.d, what: '문구' }, { skill: 'app-style' }] }); assert.match(x.sent[0], /문구[\s\S]*app-style/);
  fs.writeFileSync(path.join(w.d, 'a'), '1'); w.g('add', 'a'); w.g('commit', '-q', '-m', 'b'); fs.writeFileSync(path.join(w.d, 'b'), '1'); fs.writeFileSync(path.join(r.d, 'c'), '1');
  await x.a.end('s1'); assert.deepEqual(x.a.list()[0].out, { refs: [r.d], files: 1, before: 0, commits: 1, pushed: false });
});
test('the report is read through markdown and only after its last heading', () => {
  const r = away.parse('[회차 보고]\n결과: 실패\n\n다시\n**[회차 보고]**\n- **결과**: 되돌림\n- 시험: 2개 실패\n- 결정할 것: 없음'); assert.equal(r.result, 'back'); assert.deepEqual([r.test, r.asks], [['2개 실패'], []]); assert.equal(away.parse('보고할 것 없음'), null);
  const l = away.parse('[최종 보고]\n결과: 통과\n고친 것: 없음 (다 알림)\n결정할 것:\n- `max([])`: 0 으로 할지\n- 폴더 확인\n\n남은 말\n- 이것은 아님'); assert.deepEqual([l.asks, l.did], [['max([]): 0 으로 할지', '폴더 확인'], []]);
});
