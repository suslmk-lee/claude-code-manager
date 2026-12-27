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

test('토론 → 구현: nothing is edited before 시작; then one writer, in the folder; reviewers and the PM read what changed', { skip: process.platform === 'win32' }, async () => {
  const { execFileSync } = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-room-b-')), repo = path.join(dir, 'repo'), seen = [], updates = [];
  fs.mkdirSync(repo); execFileSync('git', ['init', '-q', repo]); fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.']); execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'a']);
  const query = ({ prompt, options }) => (async function* () {
    const role = /당신의 역할은 (\S+) 입니다/.exec(options.systemPrompt)[1], build = /구현 단계이고/.test(options.systemPrompt); seen.push({ role, build, prompt, sys: options.systemPrompt, sources: options.settingSources, tools: options.tools, sandbox: options.sandbox, mode: options.permissionMode });
    if (build) { fs.appendFileSync(path.join(options.cwd, 'a.txt'), 'two\n'); fs.writeFileSync(path.join(options.cwd, 'b.txt'), 'new\n'); }
    yield { type: 'result', result: role === 'PM' ? '정리: 좋습니다' : `${role}의 말` };
  })();
  room.init(dir, { bins: {}, env: () => process.env, skills: () => [{ name: 'quantum-docx' }], launcher: () => ({ bin: 'claude', env: {} }), query }, (r) => updates.push(r));
  const stopped = () => new Promise((ok) => { const t = setInterval(() => { if (updates.length && updates.at(-1).state !== 'running') { clearInterval(t); ok(updates.at(-1)); } }, 20); });
  const id = room.start({ topic: 'a.txt 에 한 줄 더', cwd: repo, team: [{ role: 'pm', cli: 'claude' }, { role: 'dev', cli: 'claude', write: true }, { role: 'qa', cli: 'agy', write: true }, { role: 'plan', cli: 'claude', write: true }] });
  let r = await stopped();
  assert.equal(r.state, 'gate'); assert.deepEqual(r.team.map((p) => !!p.write), [false, true, false, true], 'who asked may write, but never agy');
  assert.ok(seen.every((s) => !s.build && !s.tools.includes('Edit')), 'the talk is read-only for everyone'); assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'one\n');
  updates.length = 0; seen.length = 0; assert.equal(room.build(id), true);
  r = await stopped();
  assert.equal(r.state, 'done'); assert.equal(r.phase, 'build');
  const dev = seen.find((s) => s.build); assert.deepEqual(dev.tools, ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'Skill']); assert.match(dev.sys, /문서 스킬을 씁니다: quantum-docx/); assert.equal(dev.mode, 'acceptEdits'); assert.equal(dev.sandbox.enabled, true);
  assert.deepEqual(seen.filter((s) => s.build).map((s) => s.role), ['개발자', '기획자'], 'the writers build in the team\'s order, one after another'); assert.ok(seen.filter((s) => !s.build).every((s) => !s.tools.includes('Edit')));
  const built = r.msgs.find((m) => m.diff); assert.deepEqual([built.diff.files, built.diff.add, built.diff.list], [2, 2, ['a.txt', 'b.txt']], 'a.txt +1 and the one line of the new file'); assert.equal(room.fileOfRoom(id, 'b.txt'), path.join(repo, 'b.txt')); assert.equal(room.fileOfRoom(id, '../../etc/passwd'), null); assert.match(built.diff.stat, /a\.txt[\s\S]*b\.txt \(새 파일\)/);
  const pmSaw = seen.find((s) => s.role === 'PM').prompt; assert.ok(pmSaw.includes('+two') && pmSaw.includes('새 파일 b.txt\nnew'), 'the PM is shown what changed, a new file\'s text too');
  room.start({ topic: 'x', cwd: os.homedir(), team: [{ role: 'pm' }, { role: 'dev', write: true }] }); // it starts, but:
  const home = room.list().find((x) => x.title === 'x'); assert.equal(room.get(home.id).team.some((p) => p.write), false, 'nobody edits the home folder'); room.stop(home.id); room.remove(home.id);
  room.remove(id); fs.rmSync(dir, { recursive: true, force: true });
});

test('문서 스킬: installed plugins (the version in use) and the user\'s own, by name', () => {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-room-s-')), mk = (d, name, desc) => { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n`); };
  mk(path.join(c, 'plugins/cache/q/q/0.5.0/skills/quantum-pptx'), 'quantum-pptx', '회사 발표 서식'); mk(path.join(c, 'plugins/cache/q/q/0.5.0/skills/commit'), 'commit', '커밋 메시지'); mk(path.join(c, 'plugins/cache/q/q/0.4.1/skills/old-docx'), 'old-docx', '옛 버전');
  mk(path.join(c, 'skills/ccm-show'), 'ccm-show', '문서 PPTX 를 띄운다'); mk(path.join(c, 'skills/synced/acct/xlsx'), 'xlsx', '"spreadsheets"');
  fs.writeFileSync(path.join(c, 'plugins/installed_plugins.json'), JSON.stringify({ plugins: { 'q@m': [{ installPath: path.join(c, 'plugins/cache/q/q/0.5.0') }] } }));
  assert.deepEqual(room.docSkills(c).map((s) => [s.name, s.from]), [['quantum-pptx', 'q'], ['xlsx', 'Claude 기본']]);
  assert.deepEqual(room.docSkills(path.join(c, 'none')), []); fs.rmSync(c, { recursive: true, force: true });
});

