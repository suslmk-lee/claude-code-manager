'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { swNext, swSay } = require('../src/renderer/schedwhen'), schedule = require('../src/schedule'), data = require('../src/data');
const at = (...a) => +new Date(...a), DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sched-'));
test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));

test('next time: each kind, today only while it is still ahead, a short month on its last day', () => {
  const fri = at(2027, 0, 1, 9, 0); // 2027-01-01 = 금
  assert.equal(swNext({ kind: 'daily', time: '09:00' }, fri), at(2027, 0, 2, 9)); assert.equal(swNext({ kind: 'daily', time: '09:01' }, fri), at(2027, 0, 1, 9, 1));
  assert.equal(swNext({ kind: 'weekdays', time: '09:00' }, fri), at(2027, 0, 4, 9)); assert.equal(swNext({ kind: 'weekly', time: '10:00', dow: 5 }, fri), at(2027, 0, 1, 10)); assert.equal(swNext({ kind: 'weekly', time: '08:00', dow: 5 }, fri), at(2027, 0, 8, 8));
  assert.equal(swNext({ kind: 'monthly', time: '08:00', day: 31 }, at(2027, 0, 31, 8)), at(2027, 1, 28, 8)); assert.equal(swNext({ kind: 'once', time: '08:59', date: '2027-01-01' }, fri), null);
  assert.equal(swSay({ kind: 'weekly', time: '10:00', dow: 1 }), '매주 월 10:00');
});

const make = (o = {}) => {
  const x = { t: at(2027, 0, 4, 8, 0), calls: [], sess: [], alerts: [], pct: 10, open: [], n: 0 };
  x.make = () => schedule.create({ file: o.file || path.join(DIR, `${Math.random()}.json`), now: () => x.t, changed() {}, alert: (a) => x.alerts.push(a), isOpen: async (id) => x.open.includes(id), data: {
    newSession: async (p) => { x.calls.push(p); if (x.bad) return { ok: false, output: 'boom' }; const id = String(++x.n).padStart(8, '0'); x.sess.push({ short: id, sessionId: id + '-full', live: true, state: 'working' }); return { ok: true, id }; },
    agentAction: async (a, id) => { x.calls.push([a, id]); return { ok: true }; }, listSessions: async () => x.sess, usage: async () => ({ fiveHour: { pct: x.pct }, sevenDay: { pct: 1 } }) } });
  x.s = x.make(); return x;
};
const JOB = { name: '점검', task: '읽어 줘', cwd: DIR, when: { kind: 'daily', time: '09:00' } };

test('due once a day, watched to its end, its process stopped later; what it may do is in the flags', async () => {
  const x = make(); assert.ok(x.s.save(JOB).ok); await x.s.tick(); assert.equal(x.calls.length, 0);
  x.t = at(2027, 0, 4, 9, 0, 5); await x.s.tick(); await x.s.tick(); assert.equal(x.calls.length, 1);
  const f = data.sessionFlags(x.calls[0]); assert.equal(f[f.indexOf('--tools') + 1], 'Read,Grep,Glob,WebSearch'); assert.ok(f.includes('--strict-mcp-config') && f.includes('dontAsk'));
  const s = x.s.list()[0]; assert.equal(s.next, at(2027, 0, 5, 9)); assert.equal(s.runs[0].state, 'run');
  Object.assign(x.sess[0], { state: 'done', job: { detail: '변경 6건' } }); x.t += 60000; await x.s.tick(); assert.equal(s.runs[0].state, 'ok'); assert.equal(s.runs[0].note, '변경 6건');
  x.t += 6 * 60000; await x.s.tick(); await x.s.tick(); assert.deepEqual(x.calls.slice(1), [['stop', '00000001']]);
});
test('missed days run once; still running or over the usage limit is skipped; a one-time run is tried again', async () => {
  const x = make(); x.s.save(JOB); x.t = at(2027, 0, 9, 12); await x.s.tick(); assert.equal(x.calls.length, 1);
  x.t = at(2027, 0, 9, 12, 10); x.s.list()[0].next = x.t; await x.s.tick(); assert.equal(x.calls.length, 1); assert.match(x.s.list()[0].runs[0].note, /끝나지/);
  const y = make(); y.pct = 85; y.s.save({ ...JOB, when: { kind: 'once', time: '09:00', date: '2027-01-04' } }); y.t = at(2027, 0, 4, 9); await y.s.tick(); const s = y.s.list()[0]; assert.equal(y.calls.length, 0); assert.ok(s.on && s.next > y.t);
  y.pct = 5; y.t = s.next; await y.s.tick(); assert.equal(y.calls.length, 1); assert.equal(s.on, false);
});
test('three failures in a row turn it off; too long is stopped; an unanswered question gives way to the next run', async () => {
  const x = make(); x.bad = true; x.s.save(JOB); for (let d = 4; d < 8; d++) { x.t = at(2027, 0, d, 9); await x.s.tick(); } const s = x.s.list()[0]; assert.equal(x.calls.length, 3); assert.equal(s.on, false); assert.match(s.why, /3번/); assert.equal(x.alerts.length, 3);
  const y = make(); y.s.save(JOB); y.t = at(2027, 0, 4, 9); await y.s.tick(); y.t += 31 * 60000; await y.s.tick(); assert.equal(y.s.list()[0].runs[0].state, 'fail'); assert.deepEqual(y.calls.at(-1), ['stop', '00000001']);
  y.t = at(2027, 0, 5, 9); await y.s.tick(); Object.assign(y.sess[1], { state: 'blocked', job: { needs: '어느 쪽?' } }); y.t += 60000; await y.s.tick(); assert.equal(y.s.list()[0].runs[0].state, 'wait');
  y.t = at(2027, 0, 6, 9); await y.s.tick(); assert.deepEqual(y.s.list()[0].runs.slice(0, 2).map((r) => r.state), ['run', 'left']);
});
test('auto: its own branch and folder, no merge in the flags; the folder goes only when nothing would be lost', async () => {
  const { execFileSync } = require('child_process'), git = (d, ...a) => String(execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: ['ignore', 'pipe', 'ignore'] })).trim();
  const up = path.join(DIR, 'up.git'), repo = path.join(DIR, 'repo'), sub = path.join(repo, 'app'); fs.mkdirSync(repo); git(DIR, 'init', '-q', '--bare', '-b', 'dev', up); git(repo, 'init', '-q', '-b', 'dev'); fs.mkdirSync(sub); fs.writeFileSync(path.join(sub, 'a'), '1'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'a'); git(repo, 'remote', 'add', 'origin', up); git(repo, 'push', '-qu', 'origin', 'dev');
  assert.match(schedule.check({ ...JOB, perm: 'auto' }, at(2027, 0, 4, 8)).error, /git/);
  const x = make(), run = async () => { await x.s.tick(); const r = x.s.list()[0].runs[0], c = x.calls.filter((k) => k.cwd).at(-1); return { r, c }; }, end = async () => { Object.assign(x.sess.at(-1), { state: 'done', pr: { url: 'https://x/1' } }); x.t += 60000; await x.s.tick(); };
  assert.ok(x.s.save({ ...JOB, cwd: sub, perm: 'auto' }).ok); assert.equal(x.s.list()[0].max, 120);
  x.t = at(2027, 0, 4, 9); const a = await run(); assert.equal(path.basename(a.c.cwd), 'app'); assert.ok(a.c.cwd.includes(a.r.tree.branch) && a.c.permissionMode === 'auto'); assert.match(a.c.prompt, /--draft --base dev/);
  const f = data.sessionFlags(a.c), deny = f[f.indexOf('--disallowedTools') + 1]; assert.ok(deny.includes('Bash(gh pr merge*)') && deny.includes('Bash(git push* dev)'));
  fs.writeFileSync(path.join(a.c.cwd, 'b'), '2'); git(a.r.tree.tree, 'add', '.'); git(a.r.tree.tree, 'commit', '-qm', 'b'); await end(); assert.equal(a.r.pr, 'https://x/1');
  x.t = at(2027, 0, 5, 9); const b = await run(); assert.ok(fs.existsSync(a.r.tree.tree), 'a commit nobody else has stays'); await end(); git(a.r.tree.tree, 'push', '-q', 'origin', a.r.tree.branch); const [ta, tb] = [a.r.tree.tree, b.r.tree.tree]; assert.ok(fs.existsSync(tb));
  x.open = [b.r.sessionId]; x.t = at(2027, 0, 6, 9); await run(); assert.ok(!fs.existsSync(ta)); assert.ok(fs.existsSync(tb), 'open in a tab'); assert.equal(git(repo, 'status', '--porcelain', '-uno'), '');
});
test('bad input is refused; what is saved comes back', () => {
  for (const b of [{ task: '' }, { cwd: '/nope-x' }, { name: '--x' }, { when: { kind: 'daily', time: '25:00' } }, { when: { kind: 'weekly', time: '09:00' } }, { when: { kind: 'once', time: '07:00', date: '2027-01-04' } }]) assert.ok(schedule.check({ ...JOB, ...b }, at(2027, 0, 4, 8)).error, JSON.stringify(b));
  const x = make({ file: path.join(DIR, 'keep.json') }); x.s.save(JOB); assert.equal(x.make().list()[0].name, '점검');
});
