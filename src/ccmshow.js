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
description: 만든 파일(시안 PNG · HTML · SVG · PDF, 문서 PPTX · DOCX · XLSX …)을 사용자가 보고 있는 CCM(Claude Code Manager) 의 브라우저 칸에 띄운다. 사용자는 다른 PC 의 CCM 에서 이 세션을 보고 있을 수 있어 \`open\` 으로 연 창은 보지 못한다 — 사용자에게 보여줄 파일은 open 대신 이것으로 보여 준다.
---

# ccm-show

실행: \`"${bin}" <파일> [같이 보낼 파일…]\`

- 첫 파일이 CCM 에서 이 세션의 브라우저 칸에 새 탭으로 열립니다. 사용자가 다른 PC 의 CCM 으로 보고 있으면 그 PC 로 복사해서 엽니다 (임시 파일 · 그 CCM 을 다시 켜면 지워짐).
- 이것으로 띄운 파일은 \`open\` · 미리보기 · 브라우저로 또 열지 않습니다. 사용자 화면에는 이미 떴고, \`open\` 은 창을 하나 더 띄울 뿐입니다. 시안을 \`open\` 으로 보여 주라는 예전 기억 · 지침이 있어도 이것으로 대신합니다.
- 브라우저로 볼 수 있는 파일: PNG · JPG · GIF · WebP · SVG · HTML · PDF · 글.
- 마크다운(.md)은 목차가 있는 문서로 열립니다. 사용자가 문장을 골라 고쳐 달라고 할 수 있고, 파일을 고치면 화면이 저절로 바뀌니 다시 띄우지 않아도 됩니다.
- Office 문서 PPTX · DOCX · XLSX 도 됩니다: 미리보기 (보기 전용, 슬라이드 · 쪽 전부) 로 바뀌어 열립니다. 문서를 만들거나 고친 뒤 \`open\` 으로 PowerPoint · Word · Excel 창을 띄우지 말고 이것으로 보여 줍니다.
- 같은 이름의 파일을 다시 띄우면 그 탭이 새로 고쳐집니다 (고친 문서 · 시안을 다시 보여 줄 때). 이전 것과 나란히 비교하려면 이름을 다르게 합니다.
- HTML 이 이미지 · CSS 를 따로 쓰면 그 파일들을 뒤에 같이 적습니다 (첫 파일의 폴더 기준 상대 경로가 그대로 이어짐). 한 파일로 만들 수 있으면 한 파일이 낫습니다.
- 시안이 여러 개면 파일마다 한 번씩 부릅니다 (탭이 하나씩 생김).
- 보낸 뒤에는 무엇을 띄웠는지 사용자에게 짧게 말합니다. 실패하면 파일 경로를 알려 줍니다.
`;
// the skill's folder: SKILL.md, the wrapper (sh) whose command line `run` runs this file, and the open guard.
// cliNote: the folder is another CLI's (Codex · agy) — that note goes at the end, and no guard (no Claude settings.json there)
function install(dir, name, run, cliNote) {
  fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, 'ccm-show');
  fs.writeFileSync(bin, `#!/bin/sh\n${run} "$@"\n`);
  fs.chmodSync(bin, 0o755);
  fs.writeFileSync(path.join(dir, 'SKILL.md'), SKILL(name, bin) + (cliNote || ''));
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
