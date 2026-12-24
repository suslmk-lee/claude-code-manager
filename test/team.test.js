'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const mcp = require('../src/teammcp');
const team = require('../src/team');

test('teammcp: initialize, tools/list, notifications and tool errors', async () => {
  const init = await mcp.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.result.protocolVersion, '2025-06-18'); assert.ok(init.result.capabilities.tools);
  assert.equal(await mcp.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const tl = await mcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(tl.result.tools.map((t) => t.name), ['team', 'add_member', 'send', 'read', 'wait', 'remove_member']);
  assert.deepEqual((await mcp.handle({ jsonrpc: '2.0', id: 3, method: 'server/discover' })).result, {});
  const ok = await mcp.handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'team', arguments: {} } }, async (fn) => ({ text: 'hi ' + fn }));
  assert.deepEqual(ok.result, { content: [{ type: 'text', text: 'hi team' }] });
  const bad = await mcp.handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'send' } }, async () => ({ error: 'nope' }));
  assert.equal(bad.result.isError, true); assert.equal(bad.result.content[0].text, 'nope');
});

function fakeDeps() {
  let n = 0;
  const d = {
    spawned: [], sent: [], stopped: [], changes: 0, agentList: [], turns: {}, pollMs: 5, graceMs: 30,
    newSession: async (o) => { d.spawned.push(o); const id = String(++n).repeat(8).slice(0, 8); d.agentList.push({ id, sessionId: id + '-0000-0000-0000-000000000000', pid: 1, status: 'busy', state: 'working' }); return { ok: true, id }; },
    send: async (o) => { d.sent.push(o); return { ok: true }; },
    tail: async (sid) => d.turns[sid] || null,
    agents: async () => d.agentList.map((a) => ({ ...a })),
    stop: async (short) => { d.stopped.push(short); return { ok: true }; },
    changed: () => { d.changes++; },
  };
  return d;
}
const uuid = (short) => short + '-0000-0000-0000-000000000000';

test('team: lead adds members, only the lead may, the fourth pane is the limit, send frames the sender', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-'));
  try {
    const d = fakeDeps(); team.init(dir, d);
    const r = await team.start({ cwd: '/w/qm', name: 'QM', persona: '나누고 합친다', model: 'opus', memberModel: 'sonnet', task: '사용량 화면', permissionMode: 'acceptEdits' });
    assert.equal(r.ok, true); assert.equal(r.id, '11111111');
    const lead = d.spawned[0];
    assert.equal(lead.name, 'QM · 팀장'); assert.equal(lead.model, 'opus'); assert.equal(lead.prompt, '사용량 화면'); assert.equal(lead.allowedTools, 'mcp__ccm'); assert.equal(lead.permissionMode, 'acceptEdits');
    assert.match(lead.appendSystemPrompt, /팀장/); assert.match(lead.appendSystemPrompt, /나누고 합친다/); assert.match(lead.appendSystemPrompt, /add_member/);
    const cfg = JSON.parse(lead.mcpConfig).mcpServers.ccm;
    assert.equal(cfg.command, process.execPath); assert.equal(cfg.env.ELECTRON_RUN_AS_NODE, '1'); assert.equal(cfg.args[0], path.join(dir, 'teammcp.js'));
    assert.ok(fs.existsSync(cfg.args[0])); // the server script is copied out of the bundle

    assert.match((await team.call('ffffffff-x', 'team', {})).error, /어느 팀에도 없습니다/); // not a team session
    const me = uuid('11111111');
    const a = await team.call(me, 'add_member', { name: '백엔드', role: '개발자', persona: 'API 담당', task: '집계 API' });
    assert.match(a.text, /2번 창/);
    const b = d.spawned[1];
    assert.equal(b.name, 'QM · 백엔드'); assert.equal(b.model, 'sonnet'); assert.equal(b.prompt, '[팀장 → 백엔드] 집계 API'); assert.equal(b.effort, ''); assert.match(b.appendSystemPrompt, /팀원 "백엔드" \(개발자\)/);
    assert.match((await team.call(me, 'add_member', { name: '백엔드', persona: 'x', task: 'y' })).error, /이미 쓰는 이름/);
    assert.match((await team.call(uuid('22222222'), 'add_member', { name: 'x', persona: 'x', task: 'y' })).error, /팀장만/); // a member cannot add
    // two at once cannot pass the limit together
    const [c, e] = await Promise.all([team.call(me, 'add_member', { name: '테스트', persona: 'p', task: 't', model: 'haiku' }), team.call(me, 'add_member', { name: '문서', persona: 'p', task: 't' })]);
    assert.ok(c.text && e.text);
    assert.match((await team.call(me, 'add_member', { name: '다섯', persona: 'p', task: 't' })).error, /3명까지/);
    assert.equal(team.list()[0].members.length, 4);

    const s = await team.call(uuid('22222222'), 'send', { to: '팀장', text: '질문 있어요' });
    assert.match(s.text, /팀장 에게 보냈습니다/);
    assert.deepEqual(d.sent.at(-1), { short: '11111111', cwd: '/w/qm', text: '[백엔드 → 팀장] 질문 있어요', profile: '' });
    await team.call(me, 'send', { to: '3', text: '시작' });
    assert.equal(d.sent.at(-1).text, '[팀장 → 테스트] 시작');
    assert.match((await team.call(me, 'send', { to: '1', text: 'x' })).error, /자기 자신/);
    assert.match((await team.call(me, 'send', { to: '누구', text: 'x' })).error, /찾지 못했습니다/);
    assert.match((await team.call(me, 'team', {})).text, /2\. 백엔드 \(개발자\) · sonnet — 작업 중/);
    assert.match(fs.readFileSync(team.logFile(r.team.id), 'utf8'), /백엔드 → 팀장: 질문 있어요/);

    // remove (lead only), then ending the team cuts every session off
    assert.match((await team.call(me, 'remove_member', { who: '문서', stop: true })).text, /뺐습니다/);
    assert.deepEqual(d.stopped, ['44444444']);
    assert.match((await team.call(me, 'remove_member', { who: '팀장' })).error, /팀장은 뺄 수 없습니다/);
    team.end(r.team.id);
    assert.match((await team.call(me, 'team', {})).error, /어느 팀에도 없습니다/);
    team.init(dir, d); assert.deepEqual(team.list(), []); // kept in teams.json
  } finally { team.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('team: wait returns when the member finishes (or is blocked) with its last reply', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-'));
  try {
    const d = fakeDeps(); team.init(dir, d);
    const r = await team.start({ cwd: '/w', task: '' });
    const me = uuid(r.id);
    await team.call(me, 'add_member', { name: 'A', persona: 'p', task: 't' });
    const a = d.agentList[1];
    d.turns[a.sessionId] = [{ role: 'user', text: '[팀장 → A] t' }, { role: 'tool', name: 'Edit', text: 'x' }, { role: 'assistant', text: '다 했습니다: 3개 파일' }];
    setTimeout(() => { a.status = 'idle'; a.state = 'done'; }, 40);
    const w = await team.call(me, 'wait', { who: 'A' });
    assert.match(w.text, /■ A — 끝남/); assert.match(w.text, /다 했습니다: 3개 파일/);
    // idle but never seen busy right after a message: waits out the grace, then counts it done
    const t0 = Date.now(); await team.call(me, 'send', { to: 'A', text: 'again' });
    assert.match((await team.call(me, 'wait', {})).text, /끝남/); assert.ok(Date.now() - t0 >= 25);
    // blocked (a permission prompt) comes back at once
    a.status = 'busy'; a.state = 'blocked'; await new Promise((res) => setTimeout(res, 10)); // past the shared `claude agents` read
    assert.match((await team.call(me, 'wait', { who: 'A', minutes: 5 })).text, /입력 대기/);
    // read: the last turns, tools left out
    const rd = await team.call(me, 'read', { who: 'A', turns: 2 });
    assert.match(rd.text, /▶ 받은 입력\n\[팀장 → A\] t/); assert.match(rd.text, /◀ 답\n다 했습니다/); assert.doesNotMatch(rd.text, /Edit/);
    assert.match((await team.call(uuid(a.id), 'wait', { who: 'A' })).error, /자기 자신/);
  } finally { team.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('teammcp ↔ team over the socket, and the answer when CCM is off', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-'));
  try {
    const d = fakeDeps(); team.init(dir, d);
    const r = await team.start({ cwd: '/w', name: 'T', task: '' });
    const sock = JSON.parse(d.spawned[0].mcpConfig).mcpServers.ccm.args[1];
    assert.match((await mcp.ask(sock, uuid(r.id), 'team', {})).text, /팀 "T"/);
    team.close(); await new Promise((res) => setTimeout(res, 20));
    assert.match((await mcp.ask(sock, uuid(r.id), 'team', {})).error, /CCM .*에 닿지 않습니다/);
  } finally { team.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('team socket: opened again after another CCM on the same folder took it and quit', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-sock-')), w = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    team.init(dir, { ...fakeDeps(), keepMs: 40 }); team.listen(); await w(20);
    const f = team.sockPath(), other = require('net').createServer((c) => { c.on('error', () => {}); c.on('data', () => c.end('{"text":"other"}\n')); });
    fs.unlinkSync(f); other.listen(f); await w(100);
    assert.equal((await mcp.ask(f, 'x', 'team', {})).text, 'other'); // a live one is left alone
    other.close(); await w(150);
    const a = await mcp.ask(f, 'x', 'team', {}); assert.doesNotMatch(a.error || '', /닿지 않습니다/);
    team.close(); await w(100); assert.equal(fs.existsSync(f), false); // switched off stays off
  } finally { team.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
