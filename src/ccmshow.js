'use strict';
// ccm-show: a Claude session shows a file it made (a mockup PNG · an HTML page …) in the browser pane of the CCM the user is
// looking at — which may run on another PC, where `open` would show nothing. Everything that can show it listens in
// ~/.ccm-host/show/: the host of each CCM connected over ssh (src/host.js, pc-*.sock: it sends the file up that line) and the
// CCM on this PC (src/browserctl.js, app-*.sock: a link to its team socket). The command asks them all; the session is known
// by CLAUDE_CODE_SESSION_ID (Claude Code), CODEX_THREAD_ID (Codex: ~/.codex/skills) or ANTIGRAVITY_*_ID (agy: ~/.gemini/config/skills). Run as `<node> ccmshow.js <file> [file…]` by the wrapper next to the skill.
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');

const SOCKS = path.join(os.homedir(), '.ccm-host', 'show');
const MAX = 20 << 20; // a remote PC sends the files up its ssh line, as base64 in one JSON line

const SKILL = (name, bin) => `---
name: ${name}
description: 만든 파일(시안 PNG · HTML · SVG · PDF, 문서 PPTX · DOCX · XLSX …)을 사용자가 보고 있는 CCM(Claude Code Manager) 의 브라우저 칸에 띄운다. 사용자는 다른 PC 의 CCM 에서 이 세션을 보고 있을 수 있어 \`open\` 으로 연 창은 보지 못한다 — 사용자에게 보여줄 파일은 open 대신 이것으로 보여 준다. 흐름도 · 부서별 흐름 · 시스템 구성도 · 조직도 · 일정표 같은 도표를 그리거나 고쳐 달라고 할 때도 이것을 쓴다 (그리는 법이 들어 있음).
---

# ccm-show

실행: \`"${bin}" <파일> [같이 보낼 파일…]\`

- 첫 파일이 CCM 에서 이 세션의 브라우저 칸에 새 탭으로 열립니다. 사용자가 다른 PC 의 CCM 으로 보고 있으면 그 PC 로 복사해서 엽니다 (임시 파일 · 그 CCM 을 다시 켜면 지워짐).
- 이것으로 띄운 파일은 \`open\` · 미리보기 · 브라우저로 또 열지 않습니다. 사용자 화면에는 이미 떴고, \`open\` 은 창을 하나 더 띄울 뿐입니다. 시안을 \`open\` 으로 보여 주라는 예전 기억 · 지침이 있어도 이것으로 대신합니다.
- 브라우저로 볼 수 있는 파일: PNG · JPG · GIF · WebP · SVG · HTML · PDF · 글.
- 마크다운(.md)은 목차가 있는 문서로 열립니다. 사용자가 문장을 골라 고쳐 달라고 할 수 있고, 파일을 고치면 화면이 저절로 바뀌니 다시 띄우지 않아도 됩니다.
- 도표(흐름도 · 구성도 · 조직도 · 일정표 …)를 그리거나 고칠 때는 이 스킬 폴더의 \`diagram.md\` 를 먼저 읽고 그대로 따릅니다. 사용자가 draw.io · mermaid 같은 다른 형식을 말했으면 그 형식으로 합니다.
- Office 문서 PPTX · DOCX · XLSX 도 됩니다: 미리보기 (보기 전용, 슬라이드 · 쪽 전부) 로 바뀌어 열립니다. 문서를 만들거나 고친 뒤 \`open\` 으로 PowerPoint · Word · Excel 창을 띄우지 말고 이것으로 보여 줍니다.
- 같은 이름의 파일을 다시 띄우면 그 탭이 새로 고쳐집니다 (고친 문서 · 시안을 다시 보여 줄 때). 이전 것과 나란히 비교하려면 이름을 다르게 합니다.
- HTML 이 이미지 · CSS 를 따로 쓰면 그 파일들을 뒤에 같이 적습니다 (첫 파일의 폴더 기준 상대 경로가 그대로 이어짐). 한 파일로 만들 수 있으면 한 파일이 낫습니다.
- 시안이 여러 개면 파일마다 한 번씩 부릅니다 (탭이 하나씩 생김).
- 보낸 뒤에는 무엇을 띄웠는지 사용자에게 짧게 말합니다. 실패하면 파일 경로를 알려 줍니다.
`;
// how a diagram is drawn, read only when one is asked for: 도표 보기 (src/mdview.js) needs the data-id, the rest is what came out well (12/28)
const DIAGRAM = `# 도표 그리기

도표는 SVG 파일 하나로 그립니다. 사용자는 CCM 의 브라우저 칸에서 도형을 눌러 고쳐 달라고 하고, PNG 로 복사해 공유합니다.

1. 내용을 정리합니다. 주어지지 않은 사실(담당자 · 기간 · 이름 · 수치)은 지어내지 않고, 「미지정」 같은 말도 붙이지 않습니다. 비워 두고 답에서 무엇이 비었는지 알려 줍니다.
2. 작업 폴더에 \`<내용을 알 수 있는 이름>.svg\` 로 저장합니다. 고칠 때는 같은 파일을 고칩니다.
3. ccm-show 로 띄웁니다. 그 뒤로는 파일을 고치면 화면이 저절로 바뀝니다.
4. 브라우저 조작(ccm-browser)이 되면 스크린샷으로 한 번 봅니다. 선이 도형이나 글자를 지나가는 곳, 상자를 넘친 글자가 있으면 그곳만 고칩니다.

## 규칙

- \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000">\`. 세로는 내용에 맞게 바꿉니다. 바탕색을 칠한 \`<rect>\` 를 맨 먼저 둡니다. 스크립트 · 외부 파일 · 외부 글꼴은 쓰지 않습니다.
- 글꼴 \`font-family="Pretendard, Apple SD Gothic Neo, Malgun Gothic, sans-serif"\`, 글자는 15px 이상. 글자의 \`&\` \`<\` 는 \`&amp;\` \`&lt;\` 로 씁니다.
- 도형 하나(상자 · 그 안의 글자 · 아이콘)를 \`<g data-id="영문-이름">\` 하나로 묶습니다. 이름은 겹치지 않게, 고칠 때도 그대로 둡니다. 선과 그 라벨은 이어 주는 두 도형의 이름으로 \`<g data-id="a-to-b">\` 처럼 하나씩 묶습니다. 배경 · 구역 띠에는 붙이지 않습니다.
- 그리기 전에 격자를 정합니다. 칸 너비와 간격을 고정하고 같은 줄은 같은 y, 같은 열은 같은 x. 도형 사이는 40 이상, 가장자리는 60 이상.
- 선은 도형의 변 한가운데에서 나가 변 한가운데로 들어갑니다. 가로 · 세로로만 가고 꺾이는 곳은 둥글게. 도형이나 글자를 지나가면 안 됩니다. 되돌아가는 선은 바깥쪽 빈 길로 돌립니다. 라벨은 선 위에 바탕색을 깔고 둡니다.
- 한글 한 글자는 글자 크기만큼의 폭입니다. 상자 너비를 그에 맞게 잡고, 길면 두 줄로 나눕니다.
- 색은 3~5가지로 아끼고 뜻이 있는 곳에만 씁니다. 왼쪽 위에 제목을 두고, 선이나 색에 뜻이 있으면 작은 범례를 둡니다.
- 도형이 30개를 넘으면 한 장에 몰아넣지 말고, 전체를 보여 주는 한 장과 자세한 장으로 나눕니다.

## 스타일

사용자가 고르지 않으면 종류에 맞는 것을 씁니다.

- **밝은 카드** (흐름도): 거의 흰 바탕에 흰 카드. 카드마다 선으로 그린 작은 아이콘, 담당(작게), 할 일(굵게). 판단은 마름모 대신 물음이 적힌 진한 남색 카드. 주된 길은 진한 남색 굵은 선, 되돌아가는 길은 산호색 점선.
- **어두운 기술 자료** (시스템 구성도): 짙은 남색 바탕, 층(사용자 · 접속 · 서비스 · 데이터 · 외부)마다 은은한 띠와 강조색 하나. 구성 요소는 아이콘이 든 카드.
- **잡지** (조직도): 따뜻한 미색 바탕, 큰 제목, 넉넉한 여백. 부문마다 색 하나로 칠한 큰 머리와 그 아래 가는 줄로 나눈 목록. 글자 크기 대비로 위계를 보입니다.
- **여정 지도** (부서별 흐름): 부서마다 옅은 고유 색의 가로 띠 한 줄, 시간은 왼쪽에서 오른쪽. 굵은 길 하나가 부서를 오르내리고 단계는 길 위의 번호 달린 정거장. 되돌아가는 길은 점선.
- **차분한 보고서** (일정표): 흰 바탕, 옅은 구분선, 적은 색. 일정표면 월과 주를 나누고 둥근 막대 안에 할 일과 기간, 이정표는 세로선과 깃발. 담당이 주어졌을 때만 담당마다 색 하나.
`;
// the skill's folder: SKILL.md, diagram.md, the wrapper (sh) whose command line `run` runs this file, and the open guard.
// cliNote: the folder is another CLI's (Codex · agy) — that note goes at the end, and no guard (no Claude settings.json there)
function install(dir, name, run, cliNote) {
  fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, 'ccm-show');
  fs.writeFileSync(bin, `#!/bin/sh\n${run} "$@"\n`);
  fs.chmodSync(bin, 0o755);
  fs.writeFileSync(path.join(dir, 'SKILL.md'), SKILL(name, bin) + (cliNote || ''));
  fs.writeFileSync(path.join(dir, 'diagram.md'), DIAGRAM);
  if (!cliNote) guard(dir, true);
}
// Sessions kept `open`-ing what they had just shown (a mockup in Preview, a page in a browser) despite the skill's text: a
// second window the user did not want. A PreToolUse hook (Bash) in the profile's settings.json stops a command that opens a
// local file of a kind ccm-show shows, and tells Claude to use the skill. Only while a CCM listens (*.sock in SOCKS): without
// one, open is the only way. URLs and `open -R` (reveal in Finder) pass
const GUARD = (bin) => String.raw`#!/bin/sh
# ccm-show :: CCM 이 넣은 PreToolUse 훅 (Bash). 사용자는 CCM 브라우저 칸에서 보므로, 시안 · 문서를 open 으로 또 띄우는 명령을 막는다
ls "$HOME"/.ccm-host/show/*.sock >/dev/null 2>&1 || exit 0
grep -Eio '("command" *: *"|\\n|[;&|(]) *open +[^;&|]*\.(png|jpe?g|gif|webp|svg|html?|pdf|pptx|docx|xlsx)([^a-z0-9]|$)' | grep -Evq '://| -R ' || exit 0
echo "CCM :: 사용자는 CCM 브라우저 칸에서 봅니다. 시안 · 문서는 open 으로 열지 않습니다 (창이 하나 더 뜸). '${bin}' <파일> 로 띄우세요 — 이미 띄웠으면 그대로 두면 됩니다. open 을 빼고 다시 실행하세요." >&2
exit 2
`;
const sq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
// our entry under hooks.PreToolUse in <profile>/settings.json (dir is <profile>/skills/<name>), added or taken out; the rest
// of the file stays. A settings.json that does not parse is left alone. The command does nothing once the skill is gone
function guard(dir, on) {
  const f = path.join(dir, '..', '..', 'settings.json'), sh = path.join(dir, 'open-guard');
  if (on) fs.writeFileSync(sh, GUARD(path.join(dir, 'ccm-show')));
  let s = {};
  try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code !== 'ENOENT' || !on) return; }
  if (!s || typeof s !== 'object' || Array.isArray(s)) return;
  const before = JSON.stringify(s), hooks = s.hooks && typeof s.hooks === 'object' && !Array.isArray(s.hooks) ? s.hooks : {};
  const want = JSON.stringify({ matcher: 'Bash', hooks: [{ type: 'command', command: `f=${sq(sh)}; [ -f "$f" ] || exit 0; exec /bin/sh "$f"` }] });
  const list = (Array.isArray(hooks.PreToolUse) ? hooks.PreToolUse : []).filter((e) => (on && JSON.stringify(e) === want) || !JSON.stringify(e).includes(sh));
  if (on && !list.some((e) => JSON.stringify(e) === want)) list.push(JSON.parse(want));
  if (list.length) hooks.PreToolUse = list; else delete hooks.PreToolUse;
  if (Object.keys(hooks).length) s.hooks = hooks; else delete s.hooks;
  if (JSON.stringify(s) === before) return;
  fs.writeFileSync(f + '.ccm-tmp', JSON.stringify(s, null, 2) + '\n');
  fs.renameSync(f + '.ccm-tmp', f);
}

// one listener: { text } · { error } · null when nothing is there (a CCM gone without cleaning up: its socket is removed)
const ask = (sock, q) => new Promise((resolve) => {
  const c = net.connect(sock);
  let buf = '';
  c.setEncoding('utf8');
  c.setTimeout(30000, () => { c.destroy(); resolve({ error: 'CCM 이 30초 안에 답하지 않았습니다.' }); });
  c.on('connect', () => c.write(JSON.stringify(q) + '\n'));
  c.on('data', (d) => { buf += d; });
  c.on('end', () => { try { resolve(JSON.parse(buf)); } catch { resolve({ error: 'CCM 의 답을 읽지 못했습니다.' }); } });
  c.on('error', (e) => { if (e.code === 'ECONNREFUSED' || e.code === 'ENOENT') try { fs.unlinkSync(sock); } catch { /* not ours to remove */ } resolve(null); });
});

async function main() {
  const done = (text, code) => { process[code ? 'stderr' : 'stdout'].write(String(text).replace(/\n?$/, '\n')); process.exit(code); };
  const args = process.argv.slice(2);
  if (!args.length || /^(-h|--help|help)$/.test(args[0])) done('ccm-show <파일> [같이 보낼 파일…]  —  파일을 사용자가 보고 있는 CCM 의 브라우저 칸에 띄웁니다', 0);
  const me = process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID // Codex 가 실행하는 명령에는 CODEX_THREAD_ID (= 세션 id)
    || process.env.ANTIGRAVITY_ROOT_CONVERSATION_ID || process.env.ANTIGRAVITY_CONVERSATION_ID; // agy :: 하위 에이전트면 목록에 있는 맨 위 대화로
  if (!me) done('세션 id (CLAUDE_CODE_SESSION_ID · CODEX_THREAD_ID · ANTIGRAVITY_CONVERSATION_ID) 가 없습니다. CCM 에서 보는 Claude Code · Codex · agy 세션에서만 쓸 수 있습니다.', 1);
  const files = args.map((f) => path.resolve(f));
  let size = 0;
  for (const f of files) {
    const st = fs.statSync(f, { throwIfNoEntry: false });
    if (!st?.isFile()) done(`파일이 없습니다: ${f}`, 1);
    size += st.size;
  }
  if (size > MAX) done(`파일이 너무 큽니다 (${Math.round(size / 1048576)}MB · ${MAX >> 20}MB 까지). 줄이거나 PNG 로 만들어 보내세요.`, 1);
  let socks = [];
  try { socks = fs.readdirSync(SOCKS).filter((n) => n.endsWith('.sock')).map((n) => path.join(SOCKS, n)); } catch { /* none yet */ }
  const rs = (await Promise.all(socks.map((s) => ask(s, { me, fn: 'show', args: { files } })))).filter(Boolean);
  const ok = rs.filter((r) => !r.error);
  if (ok.length) done(ok.map((r) => r.text).join('\n'), 0);
  if (!rs.length && (process.env.CODEX_SANDBOX || process.env.ANTIGRAVITY_AGENT)) done(process.env.CODEX_SANDBOX ? 'Codex 샌드박스 안이라 CCM 에 닿지 못했습니다. 샌드박스 밖 실행 승인을 요청해 다시 실행하세요 (사용자가 승인합니다).' : 'agy 의 샌드박스 안이라 CCM 에 닿지 못했을 수 있습니다. 샌드박스 밖 (BypassSandbox) 으로 다시 실행하세요 (사용자가 승인합니다).', 1);
  done(rs[0]?.error || 'CCM 에 닿지 않습니다. 이 세션을 보는 CCM 이 켜져 있지 않습니다 (다른 PC 의 CCM 이면 이 PC 에 연결되어 있어야 하고, 이 PC 의 CCM 이면 설정 › 앱 › 기능에서 「브라우저 조작」이 켜져 있어야 합니다).', 1);
}

if (require.main === module) main();
module.exports = { SOCKS, MAX, install, guard };
