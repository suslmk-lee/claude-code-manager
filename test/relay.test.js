'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const relay = require('../src/relay');

const from = { sessionId: 'aaaaaaaa-0000-0000-0000-000000000001', short: 'aaaaaaaa', name: 'PM' };
const J = (o) => JSON.stringify(o) + '\n';
const cx = {
  user: (t) => J({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: t }] } }),
  say: (t) => J({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: t }] } }),
  done: (t) => J({ type: 'event_msg', payload: { type: 'task_complete', ...(t && { last_agent_message: t }) } }),
  abort: () => J({ type: 'event_msg', payload: { type: 'turn_aborted' } }),
};

test('relay: a Codex turn that read the message and ended without a (회신) is carried to the sender, once; its own (회신) cancels it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-')), file = path.join(dir, 'rollout.jsonl'), got = [];
  const target = { sessionId: 'bbbbbbbb-0000-0000-0000-000000000002', short: 'bbbbbbbb', name: '검토', provider: 'codex', file };
  const text = '[PM (aaaaaaaa) → 검토] 요약해서\n회신해 주세요';
  relay.init({ deliver: async (p, t, how) => { got.push({ t, how }); }, every: 1e9 });
  try {
    fs.writeFileSync(file, cx.user('earlier') + cx.say('earlier answer') + cx.done('earlier answer'));
    assert.equal(relay.watch({ from, target, text, size: fs.statSync(file).size }), true);
    assert.equal(relay.watch({ from, target: { ...target, provider: 'claude' }, text, size: 0 }), false, 'only Codex · agy');
    fs.appendFileSync(file, cx.done('the turn before ours')); // it was still working: that end is not ours
    await relay.tick(); assert.equal(got.length, 0);
    fs.appendFileSync(file, cx.user('[PM (aaaaaaaa) → 검토] 요약해서 회신해 주세요\n(결과를 돌려줄 때는 …)') + cx.say('작업 중'));
    await relay.tick(); assert.equal(got.length, 0);
    fs.appendFileSync(file, cx.say('요약입니다') + cx.done('요약입니다'));
    await relay.tick();
    assert.equal(got.length, 1); assert.equal(got[0].how, 'done');
    assert.match(got[0].t, /^\[검토 \(bbbbbbbb\) → PM\] \(회신\) 요약입니다\n\(CCM 이 대신 전달/);
    await relay.tick(); assert.equal(got.length, 1, 'carried once'); assert.equal(relay.pending.length, 0);
    // answered by itself during the turn: nothing carried
    relay.watch({ from, target, text, size: fs.statSync(file).size });
    fs.appendFileSync(file, cx.user(text));
    await relay.tick();
    relay.replied(target.sessionId, from.sessionId);
    fs.appendFileSync(file, cx.done('끝'));
    await relay.tick(); assert.equal(got.length, 1);
    // interrupted: the sender is told, as an (알림)
    relay.watch({ from, target, text, size: fs.statSync(file).size });
    fs.appendFileSync(file, cx.user(text) + cx.abort());
    await relay.tick();
    assert.equal(got.length, 2); assert.equal(got[1].how, 'aborted'); assert.match(got[1].t, /^\(알림\) \[CCM → PM\]/);
    // two messages read by one turn: one answer; a line holding a picture is passed over
    relay.watch({ from, target, text, size: fs.statSync(file).size }); relay.watch({ from, target, text: '[PM (aaaaaaaa) → 검토] 하나 더', size: fs.statSync(file).size });
    fs.appendFileSync(file, cx.user(text) + cx.user('[PM (aaaaaaaa) → 검토] 하나 더') + J({ type: 'response_item', payload: { type: 'x', big: 'z'.repeat(1.1e6) } }) + cx.done('둘 다 답'));
    await relay.tick();
    assert.equal(got.length, 3); assert.match(got[2].t, /둘 다 답/); assert.equal(relay.pending.length, 0);
  } finally { relay.pending.length = 0; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('relay: agy has no end-of-turn line — the last answer without tool calls, once the file is quiet and the session is not working', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-')), file = path.join(dir, 'transcript_full.jsonl'), got = [];
  const target = { sessionId: 'cccccccc-0000-0000-0000-000000000003', short: 'cccccccc', name: '조사', provider: 'agy', file };
  const text = '[PM (aaaaaaaa) → 조사] 찾아봐';
  let status = 'busy';
  relay.init({ deliver: async (p, t) => { got.push(t); }, status: async () => status, every: 1e9 });
  try {
    fs.writeFileSync(file, '');
    relay.watch({ from, target, text, size: 0 });
    fs.appendFileSync(file, J({ type: 'USER_INPUT', source: 'USER_EXPLICIT', content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>` }) + J({ type: 'PLANNER_RESPONSE', content: '찾는 중', tool_calls: [{ name: 'grep' }] }) + J({ type: 'GENERIC', source: 'MODEL', content: 'out' }));
    const later = () => Date.now() + 60000;
    await relay.tick(later()); assert.equal(got.length, 0, 'the last response still called a tool');
    fs.appendFileSync(file, J({ type: 'PLANNER_RESPONSE', content: '찾았습니다', tool_calls: [] }));
    await relay.tick(); assert.equal(got.length, 0, 'just written: not quiet yet');
    await relay.tick(later()); assert.equal(got.length, 0, 'still working by its list');
    status = 'idle';
    await relay.tick(later());
    assert.equal(got.length, 1); assert.match(got[0], /^\[조사 \(cccccccc\) → PM\] \(회신\) 찾았습니다\n/);
    assert.equal(relay.ended({ seen: true, last: 'x', open: false }, { now: 10000, mtime: 0, status: null }), true);
    assert.equal(relay.ended({ seen: false, last: 'x', open: false }, { now: 10000, mtime: 0, status: 'idle' }), false);
  } finally { relay.pending.length = 0; fs.rmSync(dir, { recursive: true, force: true }); }
});
