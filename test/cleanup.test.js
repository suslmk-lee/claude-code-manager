'use strict';
const test = require('node:test'), assert = require('node:assert');
const { cleanupGroups } = require('../src/renderer/cleanup.js');

const now = Date.parse('2026-12-13T12:00:00Z'), DAY = 864e5;
const s = (id, o = {}) => ({ sessionId: id, profile: 'default', cwd: '/Users/me/workspace/app', lastActivity: now - 2 * DAY, prompts: 9, file: `/p/${id}.jsonl`, ...o });
const ids = (gs, key) => (gs.find((g) => g.key === key)?.items || []).map((x) => x.sessionId);

test('cleanupGroups: one group per session, by reason, protected sessions left out', () => {
  const list = [
    s('bg-empty', { kind: 'background', file: undefined }), // stopped background, no transcript
    s('tmp', { cwd: '/private/tmp/claude-501/x/scratchpad/menu', prompts: 1 }), // temp beats short
    s('temp-dir', { cwd: '/Users/me/workspace/temp/01/app', prompts: 40 }),
    s('enc', { cwd: '-Users-me-proj', workCwd: '/tmp/ccm-test' }), // transcript cwd wins over the encoded dir label
    s('enc-tmp', { cwd: '-private-tmp-ccm-check' }), // only the encoded dir is known
    s('enc-name', { cwd: '-Users-me-my-tmp-app' }), // 'tmp' inside a name is not a temp folder
    s('short', { prompts: 2 }),
    s('short-today', { prompts: 1, lastActivity: now - 3600e3 }), // still fresh: not a candidate
    s('no-history', { prompts: undefined }), // prompt count unknown: not "short"
    s('old', { lastActivity: now - 40 * DAY }),
    s('live', { cwd: '/tmp/x', live: true }), s('pinned', { cwd: '/tmp/x', pinned: true }), s('open-tab', { cwd: '/tmp/x' }),
    s('remote', { cwd: '/tmp/x', machine: 'air', profile: '@air' }), s('codex', { provider: 'codex', prompts: 1 }), s('agy', { provider: 'agy', lastActivity: now - 40 * DAY }), // Codex · agy too (cli:delete)
    s('local', { cwd: '/tmp/x', local: true }),
    s('kept', {}), // a normal recent working session
  ];
  const archived = [s('arch', { archived: { at: now }, prompts: 1 }), s('arch-live', { archived: { at: now }, live: true })];
  const gs = cleanupGroups(list, { now, open: ['open-tab'], days: 30, archived });
  assert.deepEqual(gs.map((g) => [g.key, g.on]), [['archived', true], ['stopped', true], ['temp', true], ['short', true], ['old', false]]);
  assert.deepEqual(ids(gs, 'archived'), ['arch']); // first group, not also in short; a live one is left out
  assert.deepEqual(ids(gs, 'stopped'), ['bg-empty']);
  assert.deepEqual(ids(gs, 'temp'), ['tmp', 'temp-dir', 'enc', 'enc-tmp']);
  assert.deepEqual(ids(gs, 'short'), ['short', 'codex']);
  assert.deepEqual(ids(gs, 'old'), ['old', 'agy']);
  const all = gs.flatMap((g) => g.items.map((x) => x.sessionId));
  for (const k of ['enc-name', 'live', 'pinned', 'open-tab', 'remote', 'local', 'arch-live', 'kept', 'short-today', 'no-history']) assert.ok(!all.includes(k), k);
  assert.equal(new Set(all).size, all.length); // no session in two groups
  // a longer threshold shrinks the old group; empty groups are left out
  assert.deepEqual(cleanupGroups(list, { now, open: ['open-tab'], days: 60 }).map((g) => g.key), ['stopped', 'temp', 'short']); // no archived given
  assert.deepEqual(cleanupGroups([s('kept')], { now }), []);
});
