'use strict';
const test = require('node:test'), assert = require('node:assert');
const { ingestTurn } = require('../src/data');

const use = (id, name, input) => JSON.stringify({ type: 'assistant', uuid: id, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const res = (id, text, toolUseResult, is_error) => JSON.stringify({ type: 'user', uuid: 'r' + id, toolUseResult, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, ...(is_error ? { is_error } : {}) }] } });
const run = (lines, ctx = {}) => { const turns = []; for (const l of lines) ingestTurn(l, turns, ctx); return ctx.todo.map((t) => `${t.id}:${t.text}:${t.status}`); };

test('할 일 목록: TaskCreate (id from its result) · TaskUpdate · a new plan after a finished one · TodoWrite', () => {
  const ctx = {};
  assert.deepEqual(run([use('a', 'TaskCreate', { subject: '로직 작성' }), res('a', 'Task #1 created successfully: 로직 작성', { task: { id: '1' } }),
    use('b', 'TaskCreate', { subject: '화면 작성' }), res('b', 'Task #2 created successfully: 화면 작성'), // older results: the id only in the text
    use('x', 'TaskCreate', { subject: '실패' }), res('x', 'error', undefined, true),
    use('c', 'TaskUpdate', { taskId: '1', status: 'completed' }), use('d', 'TaskUpdate', { taskId: '2', status: 'in_progress' }), use('e', 'TaskUpdate', { taskId: '9', status: 'completed' })], ctx),
  ['1:로직 작성:completed', '2:화면 작성:in_progress']);
  assert.deepEqual(run([use('f', 'TaskUpdate', { taskId: '2', status: 'completed' }), use('g', 'TaskCreate', { subject: '다음 일' }), res('g', '', { task: { id: '3' } })], ctx), ['3:다음 일:pending'], 'all done, then a new one: the old plan goes');
  assert.deepEqual(run([use('h', 'TaskUpdate', { taskId: '3', status: 'deleted' })], ctx), []);
  assert.deepEqual(run([use('i', 'TodoWrite', { todos: [{ content: '하나', status: 'completed' }, { content: '둘', status: 'pending' }] })], ctx), ['1:하나:completed', '2:둘:pending']);
  const turns = []; ingestTurn(use('z', 'TaskCreate', { subject: 'x' }), turns); assert.equal(turns.length, 1, 'no ctx: as before');
});

test('a compaction summary is Claude Code\'s own record, not something the user said', () => {
  const turns = [];
  ingestTurn(JSON.stringify({ type: 'user', uuid: 'c1', isCompactSummary: true, isVisibleInTranscriptOnly: true, timestamp: '2026-12-27T00:00:00Z', message: { role: 'user', content: 'This session is being continued from a previous conversation that ran out of context. Summary: …' } }), turns, {});
  ingestTurn(JSON.stringify({ type: 'user', uuid: 'u1', message: { role: 'user', content: '이어서 해 줘' } }), turns, {});
  assert.deepEqual(turns.map((t) => [t.role, t.kind || t.text]), [['meta', 'compact'], ['user', '이어서 해 줘']]);
});
