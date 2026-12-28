'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'linked-'));
process.env.HOME = process.env.USERPROFILE = home; // the package's home is always ~/.<name>
const conn = { id: 'my-ai', kind: 'cli', name: 'My AI', bin: 'my-ai', home: '~/.my-ai', models: ['pkg-1'] };
const ai = require('../src/ccmsession').make(conn);
const { streamLines } = require('../src/codex');

const RUN = path.join(ai.HOME, 'run');
const conv = (messages) => ({ id: '20261222-151738.385', dir: '/work/p', model: 'model-a', updated: '2026-12-22T15:17:47+09:00', stat: { In: 100, Out: 20 }, messages });
const write = (d) => { const f = path.join(ai.HOME, 'sessions', `${d.id}.json`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d)); return f; };

test('linked AI: one JSON per conversation, rewritten whole — turns are added once, stats counted afresh', async () => {
  const f = write(conv([{ role: 'system', content: 's' }, { role: 'user', content: '하이' }, { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read', arguments: '{"p":1}' } }] }, { role: 'tool', content: 'ok' }]));
  const turns = [], ctx = {};
  let off = await streamLines(f, 0, (t) => ai.ingestTurn(t, turns, ctx));
  assert.deepStrictEqual(turns.map((t) => [t.role, t.name || t.text]), [['user', '하이'], ['tool', 'read'], ['result', 'ok']]);
  write(conv([{ role: 'system', content: 's' }, { role: 'user', content: '하이' }, { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read', arguments: '{}' } }] }, { role: 'tool', content: 'ok' }, { role: 'assistant', content: '끝' }]));
  off = await streamLines(f, off, (t) => ai.ingestTurn(t, turns, ctx));
  assert.deepStrictEqual(turns.at(-1), { ts: '2026-12-22T15:17:47+09:00', uuid: 'cs-4', role: 'assistant', who: 'My AI', model: 'model-a', text: '끝' });
  assert.strictEqual(turns.length, 4);
  const s = { tokens: {}, tools: {} }, bucket = () => ({ msgs: 0, tools: 0, input: 0, output: 0 }), add = (b, u, n) => { b.msgs++; b.tools += n; b.input += u.input_tokens; b.output += u.output_tokens; };
  for (let i = 0; i < 2; i++) await streamLines(f, 0, (t) => ai.ingest(t, s, add, bucket, () => '2026-12-22'));
  assert.deepStrictEqual([s.userMessages, s.assistantMessages, s.toolCalls, s.tokens.input, s.tokens.output, s.tools.read], [1, 2, 1, 100, 20, 1]);
});

test('linked AI: list, find by id only, short ids that differ within a day', async () => {
  const list = await ai.listSessions();
  assert.strictEqual(list.length, 1);
  assert.deepStrictEqual([list[0].provider, list[0].short, list[0].cwd, list[0].firstPrompt], ['my-ai', '51738385', '/work/p', '하이']);
  assert.ok(await ai.find('20261222-151738.385'));
  for (const bad of ['../x', '20261222-151738.385.json', '-r']) assert.strictEqual(await ai.find(bad), null);
});

test('linked AI: run/<id>.json marks it running (busy · idle · ask), only while its pid lives', async () => {
  fs.mkdirSync(RUN, { recursive: true });
  const run = (o) => fs.writeFileSync(path.join(RUN, '20261222-151738.385.json'), JSON.stringify(o));
  const one = async () => (await ai.listSessions())[0];
  assert.strictEqual((await one()).live, false);
  run({ pid: process.pid, dir: '/work/p', state: 'busy' });
  assert.deepStrictEqual([(await one()).live, (await one()).status, (await one()).state], [true, 'busy', undefined]);
  run({ pid: process.pid, dir: '/work/p', state: 'ask' });
  assert.deepStrictEqual([(await one()).status, (await one()).state], ['idle', 'blocked']);
  run({ pid: 2 ** 22 + 12345, dir: '/work/p', state: 'busy' }); // a pid that is not running (left by a SIGKILL)
  assert.strictEqual((await one()).live, false);
});

test('linked AI: models come from the package, models.json and past conversations — never its config file', async () => {
  fs.writeFileSync(path.join(ai.HOME, 'config.json'), '{"model":"secret-1"}'); fs.writeFileSync(path.join(ai.HOME, 'models.json'), '["file-1", "-bad", 3]');
  assert.deepStrictEqual(await ai.models(), ['pkg-1', 'file-1', 'model-a']);
});
