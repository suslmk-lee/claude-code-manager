'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const skills = require('../src/skills');
const store = require('../src/skillstore');

Object.assign(process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-skills-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const mk = (dir, files) => { for (const [rel, body] of Object.entries(files)) { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); } };
const skill = (dir, name, desc, more = {}) => mk(path.join(dir, name), { 'SKILL.md': `---\nname: ${name}\ndescription: ${desc}\n---\n\n본문\n`, ...more });
// two PCs: this one (claude · codex) and "M4Air" (claude), whose calls go through JSON as over the wire
const here = [{ id: 'claude', label: 'Claude', dir: path.join(tmp, 'here', 'claude') }, { id: 'codex', label: 'Codex', dir: path.join(tmp, 'here', 'codex') }];
const there = [{ id: 'claude', label: 'Claude', dir: path.join(tmp, 'm4', 'claude') }];
const wire = (v) => JSON.parse(JSON.stringify(v ?? null));
const pcs = [{ name: '', call: async (fn, ...a) => skills[fn](...a, here) }, { name: 'M4Air', call: async (fn, ...a) => wire(skills[fn](...wire(a), there)) }];
const state = async (name) => Object.fromEntries((await store.overview(pcs)).skills.find((s) => s.name === name)?.at.map((x) => [x.where, x.state]) || []);

test('skills: what each place holds, told apart (mine · link · in a repo · CCM\'s), and the description', () => {
  const d = here[0].dir;
  skill(d, 'mine', '내 스킬', { 'run.sh': '#!/bin/sh\n' }); fs.chmodSync(path.join(d, 'mine', 'run.sh'), 0o755);
  skill(path.join(tmp, 'elsewhere'), 'linked', 'x'); fs.symlinkSync(path.join(tmp, 'elsewhere', 'linked'), path.join(d, 'linked'));
  skill(d, 'cloned', 'x'); fs.mkdirSync(path.join(d, 'cloned', '.git'));
  skill(d, 'ccm-show', 'x');
  mk(path.join(d, 'synced', 'abc'), { 'SKILL.md': 'x' }); // account-synced: no SKILL.md at its top
  mk(d, { 'multi/SKILL.md': '---\nname: multi\ndescription: >\n  두 줄로\n  쓴 설명\nother: 1\n---\n' });
  const got = Object.fromEntries(skills.scan(here)[0].skills.map((s) => [s.name, s]));
  assert.deepEqual(Object.keys(got).sort(), ['ccm-show', 'cloned', 'linked', 'mine', 'multi']);
  assert.deepEqual([got.mine.kind, got.linked.kind, got.cloned.kind, got['ccm-show'].kind], ['plain', 'link', 'repo', 'ccm']);
  assert.equal(got.mine.desc, '내 스킬'); assert.equal(got.multi.desc, '두 줄로 쓴 설명');
  assert.match(got.mine.hash, /^[0-9a-f]{12}$/); assert.equal(got.linked.hash, undefined);
  for (const n of ['linked', 'cloned', 'ccm-show']) assert.throws(() => skills.remove('claude', n, null, here), /손대지 않습니다/);
  fs.rmSync(d, { recursive: true }); // the store tests start from empty places
});

test('skills: a folder from another PC cannot write outside its skill or into .git, and needs SKILL.md', () => {
  const t = path.join(tmp, 'w', 'x'), b = (s) => Buffer.from(s);
  assert.throws(() => skills.writeDir(t, [{ rel: 'SKILL.md', buf: b('') }, { rel: '../evil', buf: b('') }]), /받을 수 없는 경로/);
  assert.throws(() => skills.writeDir(t, [{ rel: 'SKILL.md', buf: b('') }, { rel: '.git/config', buf: b('') }]), /받을 수 없는 경로/);
  assert.throws(() => skills.writeDir(t, [{ rel: '/etc/x', buf: b('') }]), /SKILL.md|받을 수 없는/);
  assert.throws(() => skills.writeDir(t, [{ rel: 'a.md', buf: b('') }]), /SKILL.md/);
  assert.ok(!fs.existsSync(path.join(tmp, 'w', 'evil')) && !fs.existsSync(t));
});

test('skillstore: keep from the other PC, install here, notice a change, and never lose a copy unasked', async () => {
  const bare = path.join(tmp, 'remote.git'); execFileSync('git', ['init', '-q', '--bare', bare]);
  store.init(path.join(tmp, 'userA'));
  assert.equal((await store.plan('keep', { name: 'agy', from: 'claude' }, pcs)).error.includes('skill_store'), true, 'no store yet');
  assert.ok((await store.plan('store', { url: 'not a url' }, pcs)).error);
  const s = await store.plan('store', { url: `file://${bare}` }, pcs);
  await store.run(s.run, pcs);
  assert.equal((await store.overview(pcs)).store.skills, 0);

  skill(there[0].dir, 'agy', '이미지 만들기', { 'bin/go.sh': '#!/bin/sh\necho hi\n' }); fs.chmodSync(path.join(there[0].dir, 'agy', 'bin', 'go.sh'), 0o755);
  assert.deepEqual(await state('agy'), { '@M4Air:claude': '원본 없음' });
  const k = await store.plan('keep', { name: 'agy', from: '@M4Air:claude' }, pcs);
  assert.match(k.text, /보관함 .*remote.* 에 올립니다/);
  await store.run(k.run, pcs);
  assert.match(execFileSync('git', ['--git-dir', bare, 'log', '--format=%s', '--all']).toString(), /agy: M4Air claude 에서 올림/, 'committed and pushed');
  assert.deepEqual(await state('agy'), { '@M4Air:claude': '보관본과 같음' });

  const i = await store.plan('install', { name: 'agy', to: 'claude' }, pcs);
  await store.run(i.run, pcs);
  assert.ok(fs.statSync(path.join(here[0].dir, 'agy', 'bin', 'go.sh')).mode & 0o100, 'the exec bit came along');
  assert.match((await store.plan('install', { name: 'agy', to: 'claude' }, pcs)).error, /이미 보관본과 같습니다/);

  fs.appendFileSync(path.join(here[0].dir, 'agy', 'SKILL.md'), '고침\n'); // a session edits the installed copy
  assert.equal((await state('agy')).claude, '바뀜');
  assert.match((await store.plan('install', { name: 'agy', to: 'claude' }, pcs)).error, /덮으면 그 내용이 사라집니다/);
  assert.match((await store.plan('remove', { name: 'agy', from: 'claude' }, pcs)).error, /빼면 사라집니다/);
  const k2 = await store.plan('keep', { name: 'agy', from: 'claude' }, pcs);
  fs.appendFileSync(path.join(here[0].dir, 'agy', 'SKILL.md'), '또\n'); // changed again after the card
  await assert.rejects(store.run(k2.run, pcs), /확인한 뒤에 바뀌었습니다/);
  await store.run((await store.plan('keep', { name: 'agy', from: 'claude' }, pcs)).run, pcs);
  assert.deepEqual(await state('agy'), { claude: '보관본과 같음', '@M4Air:claude': '바뀜' });

  const r = await store.plan('remove', { name: 'agy', from: '@M4Air:claude', force: true }, pcs); // the old copy there: the user said to drop it
  assert.match(r.text, /사라집니다/);
  await store.run(r.run, pcs);
  assert.ok(!fs.existsSync(path.join(there[0].dir, 'agy')));
  assert.match((await store.plan('install', { name: 'agy', to: 'codex' }, pcs)).text, /설치합니다/, 'a place whose folder does not exist yet');

  // the other PC's CCM: joined while the repo was still empty would also work — here it joins after, and sees the same
  store.init(path.join(tmp, 'userB'));
  await store.run((await store.plan('store', { url: `file://${bare}` }, pcs)).run, pcs);
  const o = await store.overview(pcs);
  assert.deepEqual([o.store.skills, o.skills.find((x) => x.name === 'agy').at.find((x) => x.where === 'claude').state], [1, '보관본과 같음']);
});

test('skillstore: two PCs that both joined the empty repo — the second picks up what the first kept', async () => {
  const bare = path.join(tmp, 'empty.git'); execFileSync('git', ['init', '-q', '--bare', bare]);
  const solo = [{ name: '', call: async (fn, ...a) => skills[fn](...a, here) }];
  store.init(path.join(tmp, 'pc2')); await store.connect(`file://${bare}`);
  store.init(path.join(tmp, 'pc1')); await store.connect(`file://${bare}`);
  skill(here[0].dir, 'solo', '하나');
  await store.run((await store.plan('keep', { name: 'solo', from: 'claude' }, solo)).run, solo);
  store.init(path.join(tmp, 'pc2'));
  await store.sync(true);
  assert.deepEqual(store.entries().map((e) => e.name), ['solo']);
});
