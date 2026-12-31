'use strict';
// AI 연결의 등록표 :: AI 하나에 한 칸 — 이름 · 카드와 탭의 글 · 실행 인자. 항목 이름은 docs/ai-connection-standard.md 의 connection.json 과 같다.
// 여기 있는 것은 CCM 에 든 AI 이고, 나머지는 사용자가 연결한 꾸러미 (src/connections.js, setAgents) 가 뒤에 붙는다.
// 순서 = 새 세션 창 「누구로」 의 카드 순서. 대화 읽기는 src/<id>.js, 연결한 것은 src/ccmsession.js (data.js CLIS)
// kind :: claude-profile = 다른 설정 폴더의 Claude Code · cli = 자기 프로그램. 없음 = Claude (바탕)
const AGENTS = {
  claude: { name: 'Claude', desc: '프로필 · 세 가지 방식', tab: 'Claude Code 세션' },
  codex: { kind: 'cli', name: 'Codex', desc: 'OpenAI CLI', tab: 'Codex CLI 세션', tip: 'Codex CLI 세션 · 대화 · 통계 · 이어가기',
    run: '이 탭에서 <code>codex</code> 를 바로 실행 · 끝난 뒤 다시 켜면 <code>codex resume</code>',
    start: { base: ['--no-daemon'], model: ['-m', '{model}'], prompt: ['{prompt}'] }, // --no-daemon :: 이 탭의 codex 가 대화를 직접 쥔다 (main.js cliPty)
    permissions: { ask: [], auto: ['--dangerously-bypass-approvals-and-sandbox'] }, resume: ['--no-daemon', 'resume', '{id}'], resumeHint: 'codex resume' },
  agy: { kind: 'cli', name: 'agy', desc: 'Antigravity CLI', tab: 'Antigravity CLI 대화', tip: 'Antigravity CLI 대화 · 터미널 탭에서 agy 실행 · 이어가기',
    run: '이 탭에서 <code>agy</code> 를 바로 실행 · 모델은 그 화면의 <code>/model</code> 로', modelInTui: true,
    start: { model: ['--model', '{model}'], prompt: ['-i', '{prompt}'] },
    permissions: { ask: [], auto: ['--dangerously-skip-permissions'] }, resume: ['--conversation', '{id}'], resumeHint: 'agy --conversation' },
};
const BUILTIN = Object.keys(AGENTS);
const agentEsc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// 연결한 꾸러미 → 등록표. run 은 innerHTML 로 들어가므로 꾸러미의 글은 모두 막는다
let AI_ON = new Set(); // Codex · agy 가운데 설정 › AI 연결 에서 켠 것
const aiEnabled = (k) => k === 'claude' || !BUILTIN.includes(k) || AI_ON.has(k);
function setAgents(list, on = []) {
  AI_ON = new Set(on);
  for (const k of Object.keys(AGENTS)) if (!BUILTIN.includes(k)) delete AGENTS[k];
  for (const c of list) {
    if (BUILTIN.includes(c.id)) continue;
    const hint = c.resume && [c.bin, ...c.resume.filter((a) => a !== '{id}')].join(' ');
    AGENTS[c.id] = { ...c, linked: true, tab: `${c.name} ${c.kind === 'cli' ? '대화' : '프로필'}`, tip: `${c.name} 대화 · 터미널 탭에서 실행 · 이어가기`, resumeHint: hint,
      run: c.kind === 'cli' ? `이 탭에서 <code>${agentEsc(c.bin)}</code> 를 바로 실행 · 끝난 뒤 다시 켜면 <code>${agentEsc(hint)}</code>`
        : `데몬 없이 이 탭에서 <code>claude-${agentEsc(c.id)}</code> 를 바로 실행 · CCM 을 끄면 같이 끝나고, 대화는 이어가기로` };
  }
}
const isProfileAi = (k) => !!k && Object.hasOwn(AGENTS, k) && AGENTS[k].kind === 'claude-profile';
const agentIcon = (k) => AGENTS[k]?.icon || `who-icons/${k}.png`;
const isCli = (k) => !!k && Object.hasOwn(AGENTS, k) && AGENTS[k].kind === 'cli';
const agentFill = (args, v) => (args || []).map((a) => a.replace(/\{(\w+)\}/g, (_m, k) => v[k]));
// 새 대화 · 이어가기의 인자. 값은 언제나 인자 하나로 들어간다 (셸을 거치지 않음)
const agentStart = (k, { model, prompt, ask } = {}) => { const a = AGENTS[k]; return [...(a.start.base || []), ...(a.permissions[ask ? 'ask' : 'auto'] || []), ...(model && a.start.model ? agentFill(a.start.model, { model }) : []), ...(prompt ? agentFill(a.start.prompt, { prompt }) : [])]; };
const agentResume = (k, id) => agentFill(AGENTS[k].resume, { id });
if (typeof api !== 'undefined') setAgents(api.connections || [], api.aiOn);
if (typeof module !== 'undefined') module.exports = { AGENTS, setAgents, aiEnabled, isCli, isProfileAi, agentIcon, agentStart, agentResume };
