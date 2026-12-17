'use strict';
// Antigravity CLI (agy) 대화 :: 색인 (SQLite) · 실행 로그 · transcript 를 CCM 모양으로 (src/agy.js)
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-agy-'));
process.env.AGY_HOME = home;
const agy = require('../src/agy');
const { DatabaseSync } = require('node:sqlite');

const HEADLESS = '5699cc37-53a2-4efd-a7f4-3acc637819c2', TUI = 'b795d432-2847-455f-989f-7857d58c650d', SUB = 'c0000000-0000-4000-8000-000000000001', EMPTY = 'd0000000-0000-4000-8000-000000000002';
const db = new DatabaseSync(path.join(home, 'conversation_summaries.db'));
db.exec("create table conversation_summaries (conversation_id text primary key, title text not null default '', preview text not null default '', workspace_uris text not null, status text not null default '', not_fully_idle numeric not null default false, parent_conversation_id text not null default '')");
const row = db.prepare('insert into conversation_summaries values (?, ?, ?, ?, ?, ?, ?)');
row.run(HEADLESS, '', 'a.js 를 읽어', '["file:///w/lab"]', 'CASCADE_RUN_STATUS_IDLE', 0, ''); // headless :: 색인에 폴더
row.run(TUI, '터미널 Sleep 명령어 실행', '터미널에서 sleep', '', 'CASCADE_RUN_STATUS_RUNNING', 1, ''); // TUI :: 폴더는 실행 로그에
row.run(SUB, '', 'sub', '["file:///w/lab"]', '', 0, HEADLESS); // 하위 에이전트
row.run(EMPTY, '', 'nothing yet', '["file:///w/lab"]', '', 0, ''); // transcript 없음
db.close();
const log = (id) => { const d = path.join(home, 'brain', id, '.system_generated', 'logs'); fs.mkdirSync(d, { recursive: true }); return path.join(d, 'transcript_full.jsonl'); };
const L = [
  { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-13T01:05:25Z', content: '<USER_REQUEST>\na.js 를 읽어\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: x\n</ADDITIONAL_METADATA>' },
  { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-12-13T01:05:25Z', model: 'gemini-4-hydrogen-high', input_tokens: 100, cache_read_tokens: 0, output_tokens: 10, tool_calls: [{ name: 'read_file', args: { Path: '/w/lab/a.js' } }] },
  { step_index: 2, source: 'MODEL', type: 'GENERIC', created_at: '2026-12-13T01:05:29Z', content: 'Created At: 2026-12-13T10:05:29+09:00\nCompleted At: 2026-12-13T10:05:29+09:00\n1: console.log(1+1)' },
  { step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-12-13T01:05:35Z', model: 'gemini-4-hydrogen-high', input_tokens: 20, cache_read_tokens: 80, output_tokens: 5, content: '`2` 를 출력합니다.' },
].map((x) => JSON.stringify(x)).join('\n') + '\n';
fs.writeFileSync(log(HEADLESS), L);
fs.writeFileSync(log(TUI), L.split('\n')[0] + '\n');
fs.writeFileSync(log(SUB), L);
fs.mkdirSync(path.join(home, 'log'));
fs.writeFileSync(path.join(home, 'log', 'cli-20261213_100613.log'), `I1213 server.go:347] Creating CLI server backend\nI1213 manager.go:750] Initializing CLI store manager for workspace /w/tui dir\nI1213 server.go:1432] Created conversation ${TUI} (backend=X)\n`);

test('agy: lists conversations from the index, folders from the index or the run log, no subagents or empty ones', async () => {
  const list = await agy.listSessions(), by = Object.fromEntries(list.map((s) => [s.sessionId, s]));
  assert.deepEqual(Object.keys(by).sort(), [HEADLESS, TUI].sort());
  const h = by[HEADLESS];
  assert.equal(h.provider, 'agy'); assert.equal(h.cwd, '/w/lab'); assert.equal(h.name, 'a.js 를 읽어'); assert.equal(h.live, false); assert.equal(h.status, null);
  assert.equal(h.prompts, 1); assert.equal(h.lastPrompt, 'a.js 를 읽어'); assert.equal(h.lastModel, 'gemini-4-hydrogen-high'); assert.equal(h.lastReply, '`2` 를 출력합니다.');
  assert.equal(by[TUI].cwd, '/w/tui dir'); assert.equal(by[TUI].name, '터미널 Sleep 명령어 실행');
  assert.equal(await agy.find(HEADLESS), h.file); assert.ok(agy.isAgy(h.file)); assert.equal(await agy.find('../x'), null);
});

test('agy: transcript turns in CCM shape (request wrapper and step times stripped)', () => {
  const turns = [];
  for (const l of L.split('\n')) if (l) agy.ingestTurn(l, turns);
  assert.deepEqual(turns.map((t) => [t.role, t.name || '', t.text]), [
    ['user', '', 'a.js 를 읽어'], ['tool', 'read_file', '{"Path":"/w/lab/a.js"}'], ['result', '', '1: console.log(1+1)'], ['assistant', '', '`2` 를 출력합니다.'],
  ]);
  assert.equal(new Set(turns.map((t) => t.uuid)).size, turns.length);
});

test('agy: stats per response step, cache reads apart from input', () => {
  const data = require('../src/data');
  const s = data.emptyStats(), bucket = () => ({ msgs: 0, tools: 0, input: 0, cacheRead: 0, cacheCreate: 0, output: 0 });
  const addUsage = (b, u, tools) => { b.msgs++; b.tools += tools; b.input += u.input_tokens; b.cacheRead += u.cache_read_input_tokens; b.output += u.output_tokens; };
  for (const l of L.split('\n')) if (l) agy.ingest(l, s, addUsage, bucket, () => '2026-12-13');
  assert.deepEqual(s.tokens, { input: 120, cacheRead: 80, cacheCreate: 0, output: 15, thinking: 0 });
  assert.equal(s.userMessages, 1); assert.equal(s.assistantMessages, 2); assert.equal(s.toolCalls, 1); assert.deepEqual(s.tools, { read_file: 1 });
  assert.deepEqual(s.byModel['gemini-4-hydrogen-high'], { msgs: 2, tools: 1, input: 120, cacheRead: 80, cacheCreate: 0, output: 15 });
});

test('agy folder trust: the folders in its settings.json trustedWorkspaces, exactly', () => {
  assert.equal(agy.trusts('/w/site'), false); // no settings.json yet
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ trustedWorkspaces: ['/w/site'] }));
  assert.equal(agy.trusts('/w/site'), true);
  assert.equal(agy.trusts('/w/site/'), true);
  assert.equal(agy.trusts('/w'), false);
  assert.equal(agy.trusts('/w/site/sub'), false);
});
