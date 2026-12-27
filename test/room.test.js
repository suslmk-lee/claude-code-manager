'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const room = require('../src/room');

test('토론: the first round is answered alone, then the PM reads everyone; 「정리:」 ends it; what the user says starts it again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-room-t-')), seen = [], updates = [];
  let wrap = false;
  const query = ({ prompt, options }) => (async function* () { // a model that says who it is; the PM wraps up when told to
    const role = /당신의 역할은 (\S+) 입니다/.exec(options.systemPrompt)[1]; seen.push({ role, prompt, tools: options.tools, model: options.model });
    yield { type: 'result', result: role === 'PM' ? (wrap ? '정리: 결과는 이렇습니다' : '쟁점은 둘입니다. @개발자 순서는?') : `${role}의 의견` };
  })();
  room.init(dir, { bins: {}, env: () => process.env, launcher: () => ({ bin: 'claude', env: {} }), query }, (r) => updates.push(r));
  const done = () => new Promise((ok) => { const t = setInterval(() => { if (updates.at(-1)?.state !== 'running' && updates.length) { clearInterval(t); ok(updates.at(-1)); } }, 20); });
  const id = room.start({ topic: '결제 모듈 구조', team: [{ role: 'pm', cli: 'claude', model: 'opus' }, { role: 'plan', cli: 'claude', model: 'sonnet' }, { role: 'dev', cli: 'claude', model: 'haiku; rm -rf' }], max: 2 });
  let r = await done();
  assert.equal(r.state, 'idle'); assert.equal(r.round, 2, 'two rounds, the limit');
  assert.deepEqual(r.msgs.map((m) => (m.who === 'user' ? '사용자' : room.ROLES[r.team[m.who].role][0])).slice(0, 4).sort(), ['PM', '개발자', '기획자', '사용자']);
  const first = seen.filter((s) => s.role !== 'PM').slice(0, 2);
  for (const s of first) { assert.match(s.prompt, /결제 모듈 구조/); assert.doesNotMatch(s.prompt, /의 의견/, 'alone: nobody else\'s answer'); assert.deepEqual(s.tools, [], 'no folder: no tools'); }
  assert.match(seen.find((s) => s.role === 'PM').prompt, /기획자의 의견[\s\S]*개발자의 의견|개발자의 의견[\s\S]*기획자의 의견/);
  assert.equal(r.team[2].model, 'haikurm-rf', 'a model name is only letters, digits and . _ : -');
  wrap = true; updates.length = 0; assert.equal(room.say(id, '순서는 상관없어요'), true);
  r = await done();
  assert.equal(r.state, 'done'); assert.match(r.msgs.at(-1).text, /^정리:/); assert.ok(seen.at(-1).prompt.includes('순서는 상관없어요'));
  assert.equal(room.list()[0].id, id); assert.equal(room.view(id).speaking.length, 0);
  assert.throws(() => room.start({ topic: 'x', team: [{ role: 'pm' }] }), /둘 이상/); assert.equal(room.get('../x'), null, 'no file outside the rooms folder is read');
  room.remove(id); assert.deepEqual(room.list(), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
