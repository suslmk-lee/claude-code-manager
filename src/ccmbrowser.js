'use strict';
// ccm-browser: the command a Claude session runs to drive the CCM browser pane beside it (src/browserctl.js). The wrapper
// next to its skill runs it as `ELECTRON_RUN_AS_NODE=1 <CCM binary> ccm-browser.js <socket> <command> [args…]`; the
// session is known by CLAUDE_CODE_SESSION_ID (Claude Code), CODEX_THREAD_ID (Codex) or ANTIGRAVITY_*_ID (agy). One request, one answer, then exit (1 on an error).
const net = require('net');
const fs = require('fs');

const USAGE = `ccm-browser <명령> [인자]  —  CCM 에서 이 세션 옆 브라우저 패널을 조작합니다
  open <주소>        주소를 엶
  snapshot           페이지를 글로 읽음 · 누르거나 입력할 수 있는 것에 [번호]
  click <번호>        그 요소를 클릭
  type <번호> <글>    그 칸을 비우고 글을 입력 (select 는 그 항목을 고름)
  key <키>           Enter · Tab · Escape · Backspace · ArrowDown · PageDown …
  scroll [down|up]   한 화면만큼 스크롤
  text               페이지 전체 글
  shot               화면을 PNG 로 저장하고 경로를 알려 줌
  console            최근 콘솔 오류 · 경고
  js <코드>           페이지에서 자바스크립트를 실행하고 값을 돌려줌 (코드가 없으면 표준입력)
  back | forward | reload
  wait <초 | 글>      그 글이 보일 때까지 (최대 20초) 또는 그 초만큼 기다림
  info               지금 제목 · 주소
  reveal [이유]       브라우저 칸을 사용자 화면에 엶 (평소에는 뒤에서 조작)
  accounts           지금 사이트에 저장된 계정 라벨
  login [라벨]        저장된 계정으로 로그인 (CCM 이 ID/비밀번호를 넣음)
  tabs               탭 목록 (* 지금 탭)
  tab <번호>          그 탭으로 바꿈 · tab new [주소] · tab close <번호>
  tab <번호> <명령…>   그 탭에서 명령 하나 (예: tab 2 text)
  split <번호> <번호> [row] | split off   두 탭을 같이 띄움 · 하나로`;

const [sock, cmd, ...argv] = process.argv.slice(2);
const done = (text, code) => { process[code ? 'stderr' : 'stdout'].write(String(text).replace(/\n?$/, '\n')); process.exit(code); };
if (!cmd || /^(-h|--help|help)$/.test(cmd)) done(USAGE, 0);
const me = process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID // Codex 가 실행하는 명령에는 CODEX_THREAD_ID (= 세션 id)
  || process.env.ANTIGRAVITY_ROOT_CONVERSATION_ID || process.env.ANTIGRAVITY_CONVERSATION_ID; // agy :: 하위 에이전트면 목록에 있는 맨 위 대화로
if (!me) done('세션 id (CLAUDE_CODE_SESSION_ID · CODEX_THREAD_ID · ANTIGRAVITY_CONVERSATION_ID) 가 없습니다. CCM 에서 실행 중인 Claude Code · Codex · agy 세션에서만 쓸 수 있습니다.', 1);
if (cmd === 'js' && !argv.length) argv.push(fs.readFileSync(0, 'utf8'));
else if (cmd === 'tab' && argv[1] === 'js' && argv.length === 2) argv.push(fs.readFileSync(0, 'utf8')); // tab <n> js <<'EOF'

const c = net.connect(sock);
let buf = '';
c.setEncoding('utf8');
c.setTimeout(120000, () => done('CCM 이 2분 안에 답하지 않았습니다.', 1));
c.on('connect', () => c.write(JSON.stringify({ me, fn: 'browser', args: { cmd, argv } }) + '\n'));
c.on('data', (d) => { buf += d; });
c.on('end', () => {
  let r = null; try { r = JSON.parse(buf); } catch { done('CCM 의 답을 읽지 못했습니다.', 1); }
  if (r.error) done(r.error, 1);
  done(r.text || '', 0);
});
c.on('error', () => done(process.env.CODEX_SANDBOX || /^CodexSandbox/i.test((() => { try { return require('os').userInfo().username; } catch { return ''; } })()) ? 'Codex 샌드박스 안이라 CCM 에 닿지 못했습니다. 샌드박스 밖 실행 승인을 요청해 다시 실행하세요 (사용자가 승인합니다).' : process.env.ANTIGRAVITY_AGENT ? 'agy 의 샌드박스 안이라 CCM 에 닿지 못했을 수 있습니다. 샌드박스 밖 (BypassSandbox) 으로 다시 실행하세요 (사용자가 승인합니다).' : 'CCM 에 닿지 않습니다. CCM 앱이 켜져 있고 설정 › 앱 › 실험 기능에서 「브라우저 조작」이 켜져 있는지 확인하세요.', 1));
