'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const connections = require('../src/connections'), { AGENTS, setAgents, aiEnabled, isCli, isProfileAi, agentIcon, agentStart, agentResume } = require('../src/renderer/agents.js');

const icon = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '../src/renderer/who-icons/agy.png')).toString('base64')}`;
const cli = { api: 1, id: 'my-ai', kind: 'cli', name: 'My AI', desc: '사내 코딩 AI', icon, bin: 'my-ai', home: '~/.my-ai', format: 'ccm-session-1',
  start: { model: ['-m', '{model}'], prompt: ['-i', '--', '{prompt}'] }, permissions: { ask: [], auto: ['-auto'] }, resume: ['-r', '{id}'] };
const prof = { api: 1, id: 'work', kind: 'claude-profile', name: 'Work AI', desc: '게이트웨이', icon, iconShape: 'circle' };
const check = (o) => connections.check(JSON.stringify(o));

test('connections: a good package keeps only the known fields', () => {
  const c = check({ ...cli, script: 'rm -rf /', help: { install: 'x', extra: 1 } });
  assert.equal(c.script, undefined); assert.deepEqual(Object.keys(c.help), ['install', 'login']); assert.deepEqual(c.start.base, []);
  assert.equal(check(prof).bin, undefined); assert.match(connections.summary(c), /my-ai -i -- \{prompt\}[\s\S]*my-ai -auto[\s\S]*~\/\.my-ai\/sessions/);
});

test('connections: refuses what could run something else, read elsewhere, or pose as a built-in AI', () => {
  const no = (o, re) => assert.throws(() => check({ ...cli, ...o }), re);
  no({ api: 2 }, /api 1/); no({ id: 'codex' }, /쓸 수 없는 id/); no({ id: '../x' }, /id 는/); no({ kind: 'js' }, /kind/);
  for (const bin of ['/bin/x', 'a b', '../x', '-x', 'a;b']) no({ bin }, /이름만/);
  for (const bin of ['sh', 'python3', 'python3.12', 'node', 'PowerShell.exe', 'env', 'curl']) no({ bin }, /다른 프로그램/);
  for (const home of ['~/.ssh/..', '/etc', '~/Documents', '~/.a/b']) no({ home }, /home/);
  no({ start: { prompt: ['-i'] } }, /start.prompt/); no({ start: { prompt: ['x{prompt}'] } }, /start.prompt/); no({ start: { base: ['{prompt}'], prompt: ['{prompt}'] } }, /start.base/); no({ resume: ['-r', '{id}', '{id}'] }, /resume/);
  no({ name: 'a\nb' }, /name/); no({ icon: 'https://x/y.png' }, /icon/); no({ icon: 'data:image/png;base64,AAAA' }, /PNG/); no({ color: 'red;}' }, /color/); no({ models: ['-x'] }, /models/);
  assert.throws(() => connections.check('<html>'), /JSON 파일이 아닙니다/); assert.throws(() => connections.check(' '.repeat(300 * 1024)), /너무 큽니다/);
});

test('connections: kept per id, replaced, removed; a broken file is skipped at start', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conn-')), warn = console.warn; console.warn = () => {};
  try {
    assert.deepEqual(connections.init(dir), []); connections.add(check(cli)); connections.add(check(prof)); connections.add(check({ ...cli, name: 'Newer' }));
    fs.writeFileSync(path.join(dir, 'connections', 'bad.json'), '{'); fs.writeFileSync(path.join(dir, 'connections', 'other.json'), JSON.stringify(cli)); // a name that is not its id
    assert.deepEqual(connections.init(dir).map((c) => c.name), ['Newer', 'Work AI']);
    assert.deepEqual(connections.remove('my-ai').map((c) => c.id), ['work']); connections.remove('../../x'); assert.ok(!fs.existsSync(path.join(dir, 'connections', 'my-ai.json')));
  } finally { console.warn = warn; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('connections: Codex · agy are off until switched on, and off means no program and no conversations', async () => {
  const codex = require('../src/codex'), agy = require('../src/agy'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-on-')), was = process.env.CCM_CODEX_BIN;
  try {
    connections.init(dir); assert.deepEqual(['claude', 'codex', 'agy', 'my-ai', undefined].map(connections.enabled), [true, false, false, true, true]);
    connections.toggle('codex', true); connections.toggle('claude', false); connections.init(dir); // kept over a restart; Claude has no switch
    assert.deepEqual(connections.enabledList(), ['codex']); assert.equal(connections.enabled('claude'), true);
    fs.writeFileSync(path.join(dir, 'ai.json'), '{broken'); connections.init(dir); assert.equal(connections.enabled('codex'), false);
    process.env.CCM_CODEX_BIN = process.execPath; assert.equal(codex.bin(), process.execPath); // on unless told: host.js on another PC
    codex.setOn(false); agy.setOn(false);
    assert.equal(codex.bin(), null); assert.equal(codex.found(), process.execPath); assert.deepEqual([await codex.listSessions(), await agy.listSessions(), agy.bin()], [[], [], null]);
    setAgents([], ['agy']); assert.deepEqual(['claude', 'codex', 'agy'].map(aiEnabled), [true, false, true]);
  } finally { codex.setOn(true); agy.setOn(true); if (was === undefined) delete process.env.CCM_CODEX_BIN; else process.env.CCM_CODEX_BIN = was; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('connections: a linked AI joins the table, its texts cannot become markup, and it leaves again', () => {
  const p = '- $& {id} "x"; rm';
  setAgents([check({ ...cli, resume: ['<b>', '{id}'] }), check(prof)]);
  assert.deepEqual([isCli('my-ai'), isProfileAi('work'), isProfileAi('claude'), agentIcon('my-ai') === icon, agentIcon('codex')], [true, true, false, true, 'who-icons/codex.png']);
  assert.deepEqual(agentStart('my-ai', { model: 'm1', prompt: p }), ['-auto', '-m', 'm1', '-i', '--', p]); assert.deepEqual(agentStart('my-ai', { ask: true }), []); assert.deepEqual(agentResume('my-ai', 'ID'), ['<b>', 'ID']);
  assert.ok(!AGENTS['my-ai'].run.includes('<b>') && AGENTS['my-ai'].run.includes('&lt;b&gt;'));
  setAgents([]); assert.deepEqual(Object.keys(AGENTS), ['claude', 'codex', 'agy']);
});
