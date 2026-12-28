'use strict';
// AI 연결의 등록표 :: AI 하나에 한 칸 — 이름 · 카드와 탭의 글 · 실행 인자. 항목 이름은 docs/ai-connection-standard.md 의 connection.json 과 같다.
// 순서 = 새 세션 창 「누구로」 의 카드 순서, 아이콘 = who-icons/<id>.png. 대화 읽기는 src/<id>.js (data.js CLIS)
// kind :: claude-profile = 다른 설정 폴더의 Claude Code · cli = 자기 프로그램. 없음 = Claude (바탕)
const AGENTS = {
  claude: { name: 'Claude', desc: '프로필 · 세 가지 방식', tab: 'Claude Code 세션' },
  samanda: { kind: 'claude-profile', name: 'SAMANDA', desc: '게이트웨이 프로필', tab: 'SAMANDA 프로필', iconShape: 'circle',
    run: '데몬 없이 이 탭에서 <code>claude-samanda</code> 를 바로 실행 · CCM 을 끄면 같이 끝나고, 대화는 이어가기로' },
  codex: { kind: 'cli', name: 'Codex', desc: 'OpenAI CLI', tab: 'Codex CLI 세션', tip: 'Codex CLI 세션 · 대화 · 통계 · 이어가기',
    run: '이 탭에서 <code>codex</code> 를 바로 실행 · 끝난 뒤 다시 켜면 <code>codex resume</code>',
    start: { base: ['--no-daemon'], model: ['-m', '{model}'], prompt: ['{prompt}'] }, // --no-daemon :: 이 탭의 codex 가 대화를 직접 쥔다 (main.js cliPty)
    permissions: { ask: [], auto: ['--dangerously-bypass-approvals-and-sandbox'] }, resume: ['--no-daemon', 'resume', '{id}'], resumeHint: 'codex resume' },
  samcode: { kind: 'cli', name: 'samanda-code', desc: 'SAMANDA CLI', tab: 'samanda-code 대화', tip: 'samanda-code 대화 · 터미널 탭에서 실행 · 이어가기 (-r)',
    run: '이 탭에서 <code>samanda-code</code> 를 바로 실행 · 끝난 뒤 다시 켜면 <code>samanda-code -r</code>',
    start: { model: ['-m', '{model}'], prompt: ['-i', '--', '{prompt}'] }, // -i :: 첫 프롬프트를 처리하고 대화형으로 (v0.1.7~), -- :: - 로 시작하는 프롬프트
    permissions: { ask: [], auto: ['-auto'] }, resume: ['-r', '{id}'], resumeHint: 'samanda-code -r' },
  agy: { kind: 'cli', name: 'agy', desc: 'Antigravity CLI', tab: 'Antigravity CLI 대화', tip: 'Antigravity CLI 대화 · 터미널 탭에서 agy 실행 · 이어가기',
    run: '이 탭에서 <code>agy</code> 를 바로 실행 · 모델은 그 화면의 <code>/model</code> 로', modelInTui: true,
    start: { model: ['--model', '{model}'], prompt: ['-i', '{prompt}'] },
    permissions: { ask: [], auto: ['--dangerously-skip-permissions'] }, resume: ['--conversation', '{id}'], resumeHint: 'agy --conversation' },
};
const isCli = (k) => !!k && Object.hasOwn(AGENTS, k) && AGENTS[k].kind === 'cli';
const agentFill = (args, v) => (args || []).map((a) => a.replace(/\{(\w+)\}/g, (_m, k) => v[k]));
// 새 대화 · 이어가기의 인자. 값은 언제나 인자 하나로 들어간다 (셸을 거치지 않음)
const agentStart = (k, { model, prompt, ask } = {}) => { const a = AGENTS[k]; return [...(a.start.base || []), ...a.permissions[ask ? 'ask' : 'auto'], ...(model ? agentFill(a.start.model, { model }) : []), ...(prompt ? agentFill(a.start.prompt, { prompt }) : [])]; };
const agentResume = (k, id) => agentFill(AGENTS[k].resume, { id });
if (typeof module !== 'undefined') module.exports = { AGENTS, isCli, agentStart, agentResume };
