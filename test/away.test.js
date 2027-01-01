'use strict';
// 맡겨 두기: rounds go on by themselves, what was run is read from the record, nothing is typed into a menu, limits hold
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const away = require('../src/away'), DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'away-')), MIN = 60000;
test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));
const rep = (r, more = '') => `했습니다.\n\n[회차 보고]\n결과: ${r}\n고친 것: 합계 계산\n${more}`;
function make(o = {}) {
  const x = { t: 1.8e12, sent: [], turns: [], alerts: [], usage: 10, awake: false, all: [{ sessionId: 's1', short: 'aaaaaaaa', name: '주문', cwd: o.cwd || DIR, kind: 'background', live: true, status: 'idle' }] };
  x.s = x.all[0]; x.file = o.file || path.join(DIR, `${Math.random()}.json`);
  x.make = () => away.create({ file: x.file, now: () => x.t, sessions: async () => x.all, turns: async () => x.turns, send: async (_s, text) => { x.sent.push(text); return x.fail ? { error: '못 보냄', draft: x.draft } : { text: '' }; }, usage: async () => (await x.onUsage?.(), x.u === undefined ? { fiveHour: { pct: x.usage } } : x.u), inTab: async () => x.tab, esc: async () => { x.sent.push('ESC'); }, changed() {}, alert: (a) => x.alerts.push(a), awake: (on) => { x.awake = on; } });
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
  assert.match(x.sent[1], /이미 모아 둔[\s\S]*결제 저장소/); await x.say(rep('통과', '시험: 다 통과함\n결정할 것: 결제 저장소도 고칠까요? (지난번과 같음)'));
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

const at = (t) => new Date(t).toISOString(), HIT = "You've hit your session limit · resets 3am";
test('a full 5 h window: the round is finished, then a rest until the reset; the end moves back by as long', async () => {
  const x = make(); await x.go(); const end = x.a.list()[0].until, reset = x.t + 90 * MIN; x.u = { fiveHour: { pct: 96, resetsAt: at(reset) } };
  x.s.status = 'busy'; await x.a.tick(); assert.equal(x.sent.length, 1); x.s.status = 'idle';
  await x.say(rep('통과'), true); assert.equal(x.sent.length, 1); assert.equal(x.alerts.at(-1).kind, 'wait'); assert.ok(x.a.gate('s1', [{}], x.all).no);
  const from = x.a.list()[0].wait.at; x.a = x.make(); x.t = reset - MIN; await x.rest(); assert.equal(x.sent.length, 1);
  x.u = { fiveHour: { pct: 0, resetsAt: at(reset + 300 * MIN) } }; x.t = reset + 5000; await x.a.tick(); assert.equal(x.sent.length, 1); x.t = reset + 2 * MIN; await x.a.tick(); assert.match(x.sent[1], /2회차/); const a = x.a.list()[0]; assert.ok(!a.wait); assert.equal(a.until, end + x.t - from); assert.equal(a.rounds.length, 1);
  await x.say(rep('통과'), true); assert.equal(a.rounds.length, 2); assert.equal(a.rounds[1].rest, a.rest);
});
test('the limit hit in the middle: picked up where it broke off; the menu is closed first; already going on by itself: nothing sent', async () => {
  const x = make(); await x.go(); const reset = x.t + 60 * MIN; x.u = { fiveHour: { pct: 100, resetsAt: at(reset) } }; x.s.state = 'blocked'; await x.say(HIT);
  assert.ok(x.a.list()[0].wait.hit); assert.ok(!x.a.list()[0].stuck); x.s.state = ''; x.t = reset + 2 * MIN; await x.a.tick(); assert.equal(x.sent[1], 'ESC'); assert.match(x.sent[2], /먼저 확인/);
  const y = make(); await y.go(); y.u = { fiveHour: { pct: 100, resetsAt: at(y.t + 60 * MIN) } }; await y.say(HIT); y.t += 62 * MIN; y.turn('assistant', rep('통과')); await y.a.tick(); assert.equal(y.sent.length, 1); await y.rest(); assert.match(y.sent[1], /2회차/);
});
test('no reset known: tried every half hour, not for ever · a raised limit ends the rest early · a lost login', async () => {
  const x = make(); x.u = null; await x.go(); for (let i = 0; i < 20 && x.a.on().length; i++) { await x.say(HIT); x.t += 31 * MIN; await x.a.tick(); }
  assert.match(x.a.list()[0].why, /한도에 닿아/); assert.equal(x.sent.filter((t) => t !== 'ESC').length, 13); assert.equal(x.alerts.filter((a) => a.kind === 'wait').length, 1);
  const y = make(); await y.go(); y.u = { fiveHour: { pct: 97, resetsAt: at(y.t + 200 * MIN) } }; await y.say(rep('통과')); y.u = { fiveHour: { pct: 3, resetsAt: at(y.t + 200 * MIN) } }; await y.a.tick(); assert.match(y.sent[1], /2회차/);
  const z = make(); await z.go(); await z.say('Login reached its time limit · Please run /login'); assert.ok(z.a.list()[0].wait.login); assert.equal(z.alerts.at(-1).kind, 'stuck');
});
test('wrapped up instead of resting: chosen so, or the week is full for days; hit then: ended', async () => {
  const x = make(); await x.go({ limit: 'stop' }); x.u = { fiveHour: { pct: 96, resetsAt: at(x.t + 60 * MIN) } }; await x.a.tick(); assert.match(x.sent[1], /5시간 사용량[\s\S]*최종 보고/);
  const y = make(); await y.go(); y.u = { fiveHour: { pct: 20 }, sevenDay: { pct: 99, resetsAt: at(y.t + 3000 * MIN) } }; await y.a.tick(); assert.match(y.sent[1], /주간 사용량/); assert.match((await y.go({})).error, /이미/);
  await y.say(HIT); assert.equal(y.a.list()[0].phase, 'done'); assert.match((await y.go()).error, /주간/);
  const z = make(); await z.go(); z.u = { fiveHour: { pct: 100, resetsAt: at(z.t + 60 * MIN) } }; await z.say(HIT); await z.a.end('s1', true); await z.a.tick(); assert.match(z.a.list()[0].why, /쉬던 중/); assert.ok(!z.a.list()[0].wait);
});
test('a figure from before its reset is not a full window', () => { const t = 1.8e12; assert.equal(away.full({ fiveHour: { pct: 99, resetsAt: at(t - 1) } }, t), null); assert.equal(away.full(null, t), null); assert.equal(away.full({ fiveHour: { pct: 99, resetsAt: at(t + 5) }, sevenDay: { pct: 100, resetsAt: at(t + 9) } }, t).name, '주간'); });
test('a session in a CCM tab: only there; a tool without its result is a menu; the report for a phone', async () => {
  const x = make(); x.s.kind = 'interactive'; assert.ok((await x.go()).error); x.tab = true; assert.deepEqual(await x.go(), { ok: true });
  x.turn('tool', 'npm test'); x.t += 5 * MIN; await x.rest(); assert.equal(x.sent.length, 1); assert.equal(x.alerts.at(-1).kind, 'stuck');
  x.turn('result', ''); await x.say(rep('통과', '결정할 것: 이름'), true); assert.match(x.sent[1], /2회차/); await x.a.end('s1'); assert.match(away.brief(x.a.list()[0]), /1회차 · 고친 것 1건 · 마지막 시험 5개 통과[\s\S]*결정할 것 1개\n- 이름/);
});

test('stopped while a look at it was under way: nothing more is sent, no rest begins', async () => {
  const x = make(); await x.go(); x.turn('assistant', rep('통과')); await x.a.tick(); x.t += 10000; x.onUsage = async () => { x.onUsage = null; await x.a.end('s1'); }; await x.a.tick();
  assert.equal(x.sent.length, 1); const a = x.a.list()[0]; assert.equal(a.phase, 'done'); assert.ok(!a.wait); assert.equal(x.alerts.length, 1);
});
test('during a rest: a menu does not run the time out; a limit met by another message still closes its menu first', async () => {
  const x = make(); await x.go({ hours: 1 }); const reset = x.t + 200 * MIN; x.u = { fiveHour: { pct: 96, resetsAt: at(reset) } }; await x.say(rep('통과'));
  x.t += 100 * MIN; x.s.state = 'blocked'; x.turn('tool', 'rm x'); await x.a.tick(); assert.equal(x.a.list()[0].phase, 'run'); assert.ok(x.a.list()[0].stuck);
  x.turn('result', ''); x.turn('assistant', HIT); x.t = reset + 2 * MIN; await x.a.tick(); assert.equal(x.sent[1], 'ESC'); assert.match(x.sent[2], /먼저 확인/);
});
test('a tab: the limit menu is a rest, words left in the box are waited for and told once, a login lost after a limit is told', async () => {
  const x = make(); x.s.kind = 'interactive'; x.tab = true; x.s.status = 'busy'; x.turn('tool', 'npm test'); assert.deepEqual(await x.go(), { ok: true }); x.turn('result', '');
  x.s.status = 'waiting'; x.u = { fiveHour: { pct: 100, resetsAt: at(x.t + 30 * MIN) } }; await x.say("You're out of extra usage · resets 3am"); assert.ok(x.a.list()[0].wait);
  x.t += 32 * MIN; x.s.status = 'idle'; x.fail = x.draft = true; await x.a.tick(); for (let i = 0; i < 20; i++) { x.t += MIN; await x.rest(); } const a = x.a.list()[0];
  assert.equal(a.phase, 'run'); assert.equal(x.alerts.filter((q) => q.kind === 'stuck').length, 1); x.fail = false; x.t += 2 * MIN; await x.rest(); assert.ok(!a.held); await x.say('Login expired · Please run /login'); assert.match(x.alerts.at(-1).text, /로그인/);
});
test('ways of saying there is nothing', () => {
  const r = away.parse('[최종 보고]\n고친 것: 앞 회차에 다 있어서, 새로 알릴 것은 없습니다.\n결정할 것:\n- 새로 생긴 것 없음 (아래는 이미 모아 둠)\n- 취소 시험이 없습니다. 만들까요\n- 새로 만든 함수에 시험이 없음'); assert.deepEqual([r.did, r.asks.length], [[], 2]);
});
test('the limit menu is closed before anything typed: a report before it, a wrap-up, a stop', async () => {
  const esc = (x) => x.sent.findIndex((v, i) => i && v === 'ESC');
  const x = make(); await x.go(); x.turn('assistant', rep('통과')); await x.say(HIT); assert.equal(esc(x), 1); assert.match(x.sent[2], /2회차/);
  const y = make(); await y.go({ limit: 'stop' }); y.u = { fiveHour: { pct: 100, resetsAt: at(y.t + 60 * MIN) } }; y.turn('assistant', HIT); await y.a.tick(); assert.equal(esc(y), 1); assert.match(y.sent[2], /최종/);
});
test('it always ends: a menu nobody answers during a rest, a command that never returns; a refused start tells nobody', async () => {
  const x = make(); await x.go(); x.u = { fiveHour: { pct: 96, resetsAt: at(x.t + 60 * MIN) } }; await x.say(rep('통과')); x.turn('tool', 'rm x'); x.s.state = 'blocked'; for (let i = 0; i < 30; i++) { x.t += 10 * MIN; await x.a.tick(); } assert.equal(x.a.list()[0].phase, 'done'); assert.ok(!x.awake);
  const y = make(); await y.go(); y.s.status = 'busy'; for (let i = 0; i < 24; i++) { y.t += 10 * MIN; await y.a.tick(); } assert.match(y.a.list()[0].why, /멈추지 않아/);
  const z = make(); z.s.kind = 'interactive'; z.tab = z.fail = z.draft = true; assert.ok((await z.go()).error); assert.equal(z.alerts.length, 0);
});
test('many random nights: nothing after the end or into a menu, no round twice, the end moves by the rest alone', async () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let run = 0; run < 150; run++) {
    const x = make(), tab = run % 2; x.s.kind = tab ? 'interactive' : 'background'; x.tab = true; let said = 0, n = 0, menu = false, limit = false;
    const real = x.sent.push.bind(x.sent); x.sent.push = (v) => { assert.ok(!menu, `run ${run}: typed into a menu`); if (v === 'ESC') limit = false; else assert.ok(!limit, `run ${run}: typed into the limit menu`); return real(v); };
    await x.go({ hours: 2 }); const a = x.a.list()[0], end = a.until, wasAt = x.t;
    for (let i = 0; i < 400 && a.phase !== 'done'; i++) {
      const k = rnd(12); x.t += (1 + rnd(4)) * MIN;
      if (menu) { if (k < 4) { menu = false; x.s.state = ''; x.s.status = 'idle'; x.turn('result', ''); } } else if (k < 5) { x.s.status = 'idle'; x.turn('assistant', `${rep(['통과', '실패', '고칠 것 없음'][rnd(3)])}\n시험: ${n++}`); said++; limit = false; } else if (k === 5) { x.s.status = 'idle'; x.turn('assistant', HIT); limit = true; x.u = { fiveHour: { pct: 100, resetsAt: at(x.t + (20 + rnd(200)) * MIN) } }; } else if (k === 6) { x.turn('tool', 'x'); menu = true; limit = false; x.s.state = 'blocked'; x.s.status = tab ? 'waiting' : 'idle'; } else if (k === 7 && !limit) x.s.status = 'busy'; else if (k === 8) x.u = { fiveHour: { pct: 5 } }; else if (k === 9 && !rnd(4)) x.u = null;
      await x.a.tick(); x.t += 10000; await x.a.tick(); const b = x.a.list()[0];
      assert.equal(b.until - (b.rest || 0), end, `run ${run}: the end drifted`); assert.ok(b.rounds.length <= said);
    }
    const b = x.a.list()[0]; assert.equal(b.phase, 'done', `run ${run}: never ended`); assert.ok(x.t - wasAt <= 120 * MIN + (b.rest || 0) + 60 * MIN, `run ${run}: ended late`); const c = x.sent.length; await x.rest(); assert.equal(x.sent.length, c);
  }
});
test('a service error: tried again every five minutes for an hour, forgotten once a round ends', async () => {
  const x = make(); await x.go(); for (let i = 0; i < 5; i++) { await x.say('API Error: 529 Overloaded'); assert.equal(x.sent.length, 1 + i); x.t += 6 * MIN; await x.a.tick(); } assert.match(x.sent[1], /오류로 멈췄던/);
  await x.say(rep('통과')); assert.equal(x.a.list()[0].rounds.length, 1); for (let i = 0; i < 14; i++) { await x.say('API Error: 529'); x.t += 6 * MIN; await x.a.tick(); } assert.match(x.a.list()[0].why, /되풀이되어/); assert.equal(x.sent.length, 7 + 12); // the five before the report do not count
});
test('a service error after a report, past the end, or that asks for a login; a dry start; a cut secret', async () => {
  const x = make(); await x.go(); x.turn('assistant', rep('통과')); x.t += 1000; await x.say('API Error: 529'); assert.equal(x.a.list()[0].rounds.length, 1); assert.match(x.sent[1], /2회차/);
  const y = make(); await y.go({ hours: 1 }); y.t += 46 * MIN; await y.a.tick(); const end = y.a.list()[0].until; for (let i = 0; i < 20 && y.a.on().length; i++) { await y.say('API Error: 529'); y.t += 6 * MIN; await y.a.tick(); } assert.equal(y.a.on().length, 0); assert.ok(y.t <= end + 45 * MIN);
  const z = make(); await z.go(); await z.say('API Error: 401 · Please run /login'); assert.ok(z.a.list()[0].wait.login);
  const b = make(); await b.go(); b.s.state = 'blocked'; await b.say('API Error: 529'); b.t += 6 * MIN; await b.a.tick(); assert.equal(b.sent.length, 2); assert.ok(!b.a.list()[0].stuck);
  const d = make(); assert.deepEqual(await d.go({ dry: true }), { ok: true }); assert.equal(d.sent.length + d.a.list().length, 0); assert.ok((await d.go({ dry: true, goal: '' })).error);
  const key = 'sk-' + 'a1B2'.repeat(12); assert.ok(!away.brief({ why: '', rounds: [], asks: ['가'.repeat(145) + ' ' + key] }).includes('sk-a'));
});
test('several reports in one go: one round, and all of what they say', async () => {
  const x = make(); await x.go(); const r = (did, ask) => `[회차 보고]\n결과: 통과\n고친 것: ${did}\n결정할 것: ${ask}`;
  x.turn('assistant', r('하나', '가를 정해 주세요')); x.turn('assistant', r('하나', '없음')); await x.say(r('둘', '나를 정해 주세요'));
  const a = x.a.list()[0]; assert.equal(a.rounds.length, 1); assert.equal(a.rounds[0].did, '하나 · 둘'); assert.deepEqual(a.asks.sort(), ['가를 정해 주세요', '나를 정해 주세요']);
});
test('no decision is lost: beside a "none", on a wrapped line, in other brackets', () => {
  const asks = (s) => away.parse(`[회차 보고]\n결과: 통과\n${s}`).asks;
  for (const s of ['없음. 다만 색인을 추가할지 정해야 합니다', '키를 바꿀지 정해 주세요. 그 밖에 더 정할 것은 없습니다']) assert.deepEqual(asks(`결정할 것: ${s}`), [s]);
  for (const s of ['없음', '없음.', '없음 (이미 모아 둔 것만 있습니다)', '새로 생긴 것 없음 (아래는 이미 적음)']) assert.deepEqual(asks(`결정할 것: ${s}`), []);
  assert.deepEqual(asks('결정할 것:\n- 첫 질문\n  까닭\n- 둘째 질문\n끝말\n- 딴 목록'), ['첫 질문 까닭', '둘째 질문']);
});
test('no report is lost: two before the wrap-up, two final ones, one before a stop; fixed then nothing more counts as fixed', async () => {
  const r = (did, ask, head = '회차') => `[${head} 보고]\n결과: 통과\n고친 것: ${did}\n결정할 것: ${ask}`;
  const x = make(); await x.go({ hours: 1 }); x.s.status = 'busy'; x.turn('assistant', r('하나', '가 (주문)')); x.turn('assistant', r('둘', '가 (결제)')); await x.a.end('s1', true); await x.a.tick(); x.s.status = 'idle'; x.t += 1000;
  x.turn('assistant', r('셋', '나', '최종')); await x.say(r('넷', '다', '최종')); const a = x.a.list()[0];
  assert.equal(a.phase, 'done'); assert.equal(a.rounds.length, 1); assert.equal(a.rounds[0].did, '하나 · 둘'); assert.deepEqual(a.final.did, ['셋', '넷']); assert.deepEqual([...a.asks].sort(), ['가 (결제)', '가 (주문)', '나', '다']);
  const y = make(); await y.go(); y.s.status = 'busy'; y.turn('assistant', r('하나', '가')); await y.a.end('s1'); assert.equal(y.a.list()[0].rounds.length, 1); assert.deepEqual(y.a.list()[0].asks, ['가']);
  const z = make(); await z.go(); z.turn('assistant', r('하나', '없음')); await z.say(rep('고칠 것 없음')); assert.equal(z.a.list()[0].rounds[0].result, 'ok');
});
test('the first service error is tried again after a minute', async () => {
  const x = make(); await x.go(); await x.say('API Error: 529'); x.t += 2 * MIN; await x.a.tick(); assert.equal(x.sent.length, 2); await x.say('API Error: 529'); x.t += 2 * MIN; await x.a.tick(); assert.equal(x.sent.length, 2);
});
