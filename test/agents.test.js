'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { AGENTS, isCli, agentStart, agentResume } = require('../src/renderer/agents.js');

test('agents: each CLI starts and resumes with its own arguments, a value always one argument', () => {
  const p = '- $& {id} "x"; rm', o = { model: 'm1', prompt: p };
  assert.deepEqual(agentStart('codex', o), ['--no-daemon', '--dangerously-bypass-approvals-and-sandbox', '-m', 'm1', p]);
  assert.deepEqual(agentStart('samcode', o), ['-auto', '-m', 'm1', '-i', '--', p]);
  assert.deepEqual(agentStart('agy', o), ['--dangerously-skip-permissions', '--model', 'm1', '-i', p]);
  assert.deepEqual([agentStart('codex', { ask: true }), agentStart('samcode', { ask: true }), agentStart('agy', { ask: true })], [['--no-daemon'], [], []]);
  assert.deepEqual(['codex', 'samcode', 'agy'].map((k) => agentResume(k, 'ID')), [['--no-daemon', 'resume', 'ID'], ['-r', 'ID'], ['--conversation', 'ID']]);
  assert.deepEqual([isCli('codex'), isCli('claude'), isCli('samanda'), isCli('bg'), isCli('constructor'), isCli(undefined)], [true, false, false, false, false, false]);
});

test('agents: every one has its icon and texts, and every CLI its reader', () => {
  for (const [k, a] of Object.entries(AGENTS)) {
    assert.ok(a.name && a.desc && a.tab, k); assert.ok(fs.existsSync(path.join(__dirname, '../src/renderer/who-icons', `${k}.png`)), k);
    if (!isCli(k)) continue;
    const m = require(`../src/${k}.js`); assert.ok(a.tip && a.run && a.resumeHint, k);
    for (const f of ['bin', 'owns', 'listSessions', 'find', 'ingest', 'ingestTurn']) assert.equal(typeof m[f], 'function', `${k}.${f}`);
  }
});
