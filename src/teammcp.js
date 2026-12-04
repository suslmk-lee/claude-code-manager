'use strict';
// 협업 모드 (src/team.js): the stdio MCP server every team session gets through `claude --mcp-config`. It holds no logic:
// each tool call goes to CCM as one JSON line { me, fn, args } over a local socket (argv[2]), with the caller's session id
// from Claude Code's env, and CCM's answer comes back as the tool's text. Runs as plain Node (ELECTRON_RUN_AS_NODE).
const net = require('net');

const who = { type: 'string', description: '팀원 이름, 창 번호 (1 = 팀장) 또는 "팀장"' };
const TOOLS = [
  { name: 'team', description: '팀 구성과 각자의 상태 (작업 중 · 끝남 · 입력 대기). 누가 있는지 모를 때 먼저 부른다', inputSchema: { type: 'object', properties: {} } },
  { name: 'add_member', description: '(팀장만) 팀원 세션을 옆 창에 새로 만들고 첫 일을 맡긴다. 팀원은 최대 3명. 만든 뒤에는 wait 로 끝나기를 기다리고 read 로 결과를 본다',
    inputSchema: { type: 'object', required: ['name', 'persona', 'task'], properties: {
      name: { type: 'string', description: '짧은 이름 (예: 백엔드, 테스트). 팀 안에서 겹치지 않게' },
      role: { type: 'string', description: '역할 한 단어 (예: 개발자, 테스터, 리뷰어). 창 머리줄에 보인다' },
      persona: { type: 'string', description: '이 팀원의 성격 · 전문 분야 · 일하는 방식. 시스템 프롬프트에 들어간다' },
      task: { type: 'string', description: '첫 지시. 무엇을, 어느 파일 · 범위에서, 끝나면 무엇을 남길지까지' },
      model: { type: 'string', description: '모델 (예: sonnet, haiku, opus). 비우면 팀원 기본 모델' } } } },
  { name: 'send', description: '팀의 다른 세션에 메시지를 보낸다 ([보낸이 → 받는이] 가 붙어 그 세션의 입력으로 들어감). 상대가 일하는 중이면 끝난 뒤에 읽는다',
    inputSchema: { type: 'object', required: ['to', 'text'], properties: { to: who, text: { type: 'string' } } } },
  { name: 'read', description: '다른 세션의 최근 대화 (지시와 답)', inputSchema: { type: 'object', required: ['who'], properties: { who, turns: { type: 'number', description: '최근 몇 개 (기본 4, 최대 20)' } } } },
  { name: 'wait', description: '상대가 지금 일을 끝낼 때까지 기다린 뒤 그 마지막 답을 돌려준다. who 를 비우면 팀장 말고 모든 팀원을 기다린다. 입력 대기 (권한 · 질문) 가 되면 바로 돌아온다',
    inputSchema: { type: 'object', properties: { who, minutes: { type: 'number', description: '최대 몇 분 (기본 5, 최대 10). 넘기면 아직 작업 중이라고 돌아온다' } } } },
  { name: 'remove_member', description: '(팀장만) 팀원을 팀에서 뺀다. stop 이 true 면 그 세션도 멈춘다', inputSchema: { type: 'object', required: ['who'], properties: { who, stop: { type: 'boolean' } } } },
];
const OFF = 'CCM (Claude Code Manager) 에 닿지 않습니다. CCM 이 꺼져 있으면 협업 도구를 쓸 수 없습니다. 사용자에게 CCM 을 켜 달라고 하세요.';

function ask(sock, me, fn, args) {
  return new Promise((resolve) => {
    let buf = '', done = false;
    const end = (r) => { if (!done) { done = true; c.destroy(); resolve(r); } };
    const c = net.connect(sock, () => c.write(JSON.stringify({ me, fn, args }) + '\n'));
    c.setEncoding('utf8');
    c.on('data', (d) => { buf += d; const i = buf.indexOf('\n'); if (i !== -1) { try { end(JSON.parse(buf.slice(0, i))); } catch { end({ error: 'CCM 의 답을 읽지 못했습니다' }); } } });
    c.on('error', () => end({ error: OFF }));
    c.on('close', () => end({ error: OFF }));
  });
}

// one JSON-RPC message in → the reply to write (null for notifications)
async function handle(m, call) {
  const reply = (result) => ({ jsonrpc: '2.0', id: m.id, result });
  if (m.id === undefined || m.id === null) return null;
  if (m.method === 'initialize') return reply({ protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'ccm', version: '1' } });
  if (m.method === 'tools/list') return reply({ tools: TOOLS });
  if (m.method === 'tools/call') {
    const r = await call(m.params?.name, m.params?.arguments || {});
    return reply({ content: [{ type: 'text', text: String(r.error || r.text || '') }], ...(r.error ? { isError: true } : {}) });
  }
  return reply({}); // ping, server/discover and the rest: an empty result is enough
}

if (require.main === module) {
  const sock = process.argv[2], me = process.env.CLAUDE_CODE_SESSION_ID || '';
  const out = (r) => { if (r) process.stdout.write(JSON.stringify(r) + '\n'); };
  require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    handle(m, (fn, args) => ask(sock, me, fn, args)).then(out, (e) => out({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: e.message } }));
  });
}
module.exports = { handle, TOOLS, ask };
