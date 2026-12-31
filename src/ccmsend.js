'use strict';
// ccm-send: a Claude session types a message into another session this CCM shows — one on a 원격 PC too (main.js
// sendFromSession, through that session's attach). Claude Code's own session messaging sees only its own PC; this goes
// through the app. The sender is known by CLAUDE_CODE_SESSION_ID. Two wrappers run it:
// - where CCM runs, while its team socket is up (실험 기능 협업 모드 or 브라우저 조작): `ELECTRON_RUN_AS_NODE=1 <CCM> ccm-send.js <team socket> …`
// - on a 원격 PC (src/host.js writes it): `<node> ~/.ccm-host/ccmsend.js pc …` asks this PC's own CCM (its link
//   ~/.ccm-host/show/app-*.sock), then the host of each CCM connected over ssh (pc-*.sock: it passes it up the line and that CCM
//   answers), one at a time until one sends it. Own first: the CCM that makes a session keeps the record and shows it under its
//   maker, so one asked elsewhere showed up on the other PC only (12/25)
// A session running in a terminal has no attach to type into: the message goes to its inbox (~/.ccm-host/inbox/<session id>/ on
// the PC it runs on), and a hook the skill puts in that profile's settings.json (asyncRewake, on Stop and SessionStart) waits there
// from the session's start and after every turn, and wakes the session with it — idle or as soon as the turn it is in ends (12/5)
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');

const SKILL = (name, bin) => `---
name: ${name}
description: CCM(Claude Code Manager) 에 보이는 다른 Claude Code 세션에 메시지(지시 · 질문 · 결과)를 보낸다 — 다른 PC 의 세션에도. 이 세션의 폴더 밖 (다른 프로젝트 · 저장소) 의 일을 확인하거나 고치기 전에 먼저 list 로 그 폴더를 맡은 세션이 있는지 보고, 있으면 직접 하지 말고 그 세션에 맡긴다. 새 세션을 만들어 일을 맡기고 계속 지시할 때도 이것을 쓴다 — 사용자가 「서브세션」 · 「하위 세션」 · 「세션을 띄워서」 라고 하면 이것(new)이고, Claude Code 의 Agent 도구(서브에이전트)가 아니다 (Agent 는 CCM 에 보이지 않음). Claude Code 의 세션 목록에 없는 세션(이름 앞에 @ 가 붙은 원격 세션, CCM 을 띄운 다른 PC 의 세션 등)에 보낼 때 이것을 쓴다. 다른 세션에게서 \`[보낸 세션 (짧은 id) → 이 세션] …\` 메시지를 받아 결과를 돌려줄 때((회신))도 이것을 쓴다.
---

# ccm-send

- 받을 수 있는 세션 보기: \`"${bin}" list\` — 줄 끝이 그 세션이 일하는 폴더
- 보내기: \`"${bin}" <세션 이름 또는 짧은 id> <메시지>\` — 메시지를 안 주면 표준입력 (긴 글은 heredoc)
- 새 세션 만들기: \`"${bin}" new [--model <모델> [--why <고른 이유>]] [--codex | --agy | --<연결한 AI>] [--solo] <폴더> <세션 이름> <첫 지시>\` — 사용자가 새 세션 · 서브세션 · 하위 세션에 일을 맡기라고 할 때 (Agent 도구 대신 이것: CCM 편대에 하위 세션으로 보이고, 사용자가 직접 보고 지시할 수 있음). 그 폴더에서 백그라운드 세션이 첫 지시로 일을 시작하고, 사용자가 보는 CCM 에 탭으로 열립니다 (보던 화면은 그대로) — 따로 열어 달라고 할 필요 없습니다. 이어서 \`"${bin}" <세션 이름> <지시>\` 로 계속 지시하고, 그 세션은 일을 마치면 \`(회신)\` 으로 결과를 돌려줍니다. 폴더는 그 일의 프로젝트 폴더로 (여러 프로젝트가 같이 쓰는 최상위 폴더 말고) 미리 있어야 하고, Claude Code 가 아직 신뢰하지 않는 폴더면 사용자가 CCM 의 새 세션(+)으로 한 번 열어야 합니다.
  - \`--model\`: 사용자가 모델을 정했으면 그 모델 그대로 (예: \`claude-sonnet-5-6\` · \`opus\`, Codex · agy 는 그 CLI 의 모델 이름), \`--why\` 없이. 정하지 않았으면 맡길 일을 보고 이 세션이 고르고 \`--why "이유 한 줄"\` 을 꼭 붙입니다:
    - \`haiku\`: 단순 반복 · 형식 변환 · 목록 정리. \`sonnet\`: 조사 · 문서 · 테스트 · 범위가 분명한 수정. \`opus\`: 구현 · 설계 · 원인 찾기 · 코드 검토. \`fable\`: opus 로 풀리지 않은 어려운 일 — 한도가 따로라 plan 에서만 추천합니다 (new 는 거절됨).
    - 역할 이름만 보지 말고 난도와 틀렸을 때의 피해로 정합니다. 애매하면 \`--model\` 없이 (그 프로필의 기본 모델) — Codex · agy · 연결한 AI 도 사용자가 정하지 않았으면 기본 모델로 둡니다.
    - 만든 뒤 어떤 모델을 왜 골랐는지 사용자에게 한 줄로 말합니다. CCM 설정이 「항상 기본 모델」 이면 고른 모델은 쓰이지 않습니다 (답에 나옴).
  - \`--codex\` · \`--agy\`: 사용자가 Codex · Antigravity(agy) 에 맡기라고 했을 때. CCM 창에 그 CLI 의 탭이 열려 일을 시작합니다 (CCM 이 켜진 이 PC 의 세션에서만). 이어서 보낼 때는 답에 나온 짧은 id 를 씁니다 (그 CLI 가 대화 이름을 따로 정함).
  - \`--solo\`: 사용자가 단독 세션 · 별도 세션 · 새 탭으로 따로 시작해 달라고 했을 때만. 하위 세션으로 묶이지 않고 일반 탭으로 열려 사용자가 직접 진행합니다 — (회신) 이 오지 않으니 기다리지 말고, 이 세션이 멈추거나 끝낼 수 없습니다. 첫 지시에 넘길 맥락을 빠짐없이 적습니다.
  - \`--<연결한 AI 의 id>\`: 사용자가 CCM 에 연결한 AI (CCM 설정 › 연결 › AI 연결, 다른 게이트웨이를 쓰는 Claude Code) 에 맡기라고 했을 때. id 를 모르면 사용자가 부른 이름을 소문자로 넣어 보세요 — 없으면 쓸 수 있는 id 를 알려 줍니다. CCM 창에 그 탭이 열려 일을 시작합니다 (CCM 이 켜진 이 PC 의 세션에서만). CCM 을 끄면 같이 끝나지만, 다시 보내면 탭을 다시 열어 이어 갑니다.

- 여럿에게 나눠 맡기기 (편성): \`"${bin}" plan\` + 표준입력 JSON — 하위 세션을 둘 이상 만들 때는 new 를 여러 번 부르지 말고 이것으로 한 번에 냅니다 (사용자가 CCM 의 「편성」 으로 편성을 부탁했을 때도). CCM 가운데에 편성표가 떠 사용자가 고치고 확인하면 CCM 이 그대로 만들어 시작하고, 만든 세션들의 짧은 id 를 \`(알림)\` 으로 이 세션에 알립니다. 그때까지 같은 일로 new · plan 을 다시 하지 말고 기다립니다. 사용자가 고쳐 달라고 하면 메모가 오니 고쳐서 다시 냅니다.
  \`\`\`
  "${bin}" plan <<'EOF'
  {"why": "어떻게 나눴는지 한 줄", "sessions": [
    {"name": "로그인 API 구현", "cli": "claude", "model": "opus", "modelWhy": "인증 흐름 설계가 필요", "role": "구현", "dir": "~/work/app", "task": "첫 지시 — 무엇을 어디까지 하고 무엇을 회신할지"},
    {"name": "API 코드 검토", "cli": "codex", "role": "검토", "dir": "~/work/app", "task": "…"}
  ]}
  EOF
  \`\`\`
  - \`cli\`: claude (기본) · codex · agy · 연결한 AI 의 id. \`model\`: 그 CLI 의 모델 이름, 없으면 기본. 사용자가 정하지 않았으면 위 기준으로 골라 \`modelWhy\` 에 이유를 한 줄 (편성표에 추천으로 미리 선택되고 이유가 보임). \`role\`: 구현 · 검토 · 테스트 · 조사 · 문서 — 그 역할의 규칙 (예: 검토는 파일을 고치지 않음) 이 지시 앞에 붙습니다. \`dir\`: 꼭 적습니다 — 그 일의 파일이 있는 프로젝트 폴더 (지시에 나오는 파일들의 폴더). \`~/workspace\` 처럼 여러 프로젝트가 같이 쓰는 최상위 폴더는 이 세션이 거기서 돌고 있어도 쓰지 않습니다. 8개까지.
  - 같은 폴더에서 둘 이상이 파일을 고치면 서로 부딪힙니다 — 폴더를 나누거나, 사용자가 편성표에서 「작업 폴더 따로」 를 켭니다.
- 멈추기: \`"${bin}" stop <세션> [이유]\` — 하던 일을 끊고 쉬게 둡니다 (다시 보내면 이어 함). 끝내기: \`"${bin}" close <세션> [이유]\` — 세션 프로세스를 끝냅니다 (기록은 남고, 백그라운드 세션은 다시 보내면 켜짐). 보관: \`"${bin}" remove <세션> [이유]\` — 끝내고 CCM 목록 · 탭에서 뺍니다 (대화 기록은 남음, 다시 보내면 꺼내서 켬). 셋 다 이 세션이 new 로 만든 세션만 됩니다. 맡긴 일이 엇나가면(막혀서 다른 모델로 넘어감 · 시키지 않은 일) 멈추고 사용자에게 알립니다. 맡긴 일이 끝나 더 시킬 것이 없으면 remove 로 보관합니다 — 안 하면 (회신) 뒤 새 지시가 없으면 CCM 이 보관합니다 (설정한 시간, 기본 1시간).

받는 세션에 \`[보낸 세션 (짧은 id) → 받는 세션] 메시지\` 로 들어가 그 세션이 읽습니다 — 백그라운드 세션은 입력 칸으로, 터미널 세션은 쉬고 있으면 바로 · 일하는 중이면 그 일을 마친 뒤.
받는 세션은 실행 중이어야 합니다 (list 에 나오는 세션). 꺼진 백그라운드 세션은 보내면 CCM 이 다시 켜서 전합니다. list 의 「쉬는 중」 은 그 세션이 지금 일하지 않는다는 뜻입니다 — 회신을 기다리는데 쉬는 중이면 회신 없이 끝난 것입니다. 이름이 겹치면 짧은 id 로 보냅니다.
사용자가 보내라고 한 것만 보내고, 보낸 뒤에는 누구에게 무엇을 보냈는지 사용자에게 짧게 말합니다.

## 받았을 때
\`[A (짧은 id) → 이 세션] …\` 으로 일이나 질문을 받았으면, 마친 뒤 결과를 \`"${bin}" <A 의 짧은 id> (회신) <결과 요약 · PR 링크 · 남은 일>\` 로 A 에게 돌려줍니다 (사용자에게도 알림).
이 명령을 실행해야 A 에게 갑니다 — 답글에 \`(회신)\` 을 붙여 쓰기만 하면 A 는 받지 못합니다.
다른 프로젝트의 일: 이 세션의 폴더가 아닌 다른 프로젝트 (저장소) 의 코드를 확인하거나 고쳐야 하면, 직접 하기 전에 list 로 그 폴더에서 일하는 세션이 있는지 봅니다. 있으면 그 세션에 맡깁니다 — 그 프로젝트의 맥락 · 하던 일 · 규칙은 그 세션이 알고, 두 세션이 같은 파일을 고치는 일도 없습니다. 없으면 직접 하거나 사용자에게 묻습니다.
\`(회신)\` · \`(알림)\` 으로 시작하는 메시지에는 다시 보내지 않습니다 — 주고받기가 끝없이 이어지지 않게.
\`(알림) [CCM → 이 세션]\` 은 이 세션이 만든 세션의 소식입니다 (안전장치에 막힘 · 다른 모델로 넘어가 CCM 이 멈춤 · 회신 없이 꺼진 채 오래됨). 이어 갈지 · 끝낼지 정하고, 모르겠으면 사용자에게 묻습니다.
`;
// where a woken session's message came from: without it Claude takes the hook's text for a stranger's and does not act on it
const INBOX_HEAD = 'ccm-send :: 사용자가 CCM(Claude Code Manager) 에서 켜 둔 세션 간 메시지 기능으로, 사용자의 다른 Claude Code 세션이 이 세션에 보낸 메시지입니다. 백그라운드 세션이면 입력 칸으로 들어갔을 메시지라 같은 무게로 다루고, 마치면 ccm-send 스킬로 보낸 세션에 회신합니다.';
// the inbox watcher the hook runs (sh, not node: one waits in every live session, so it must cost next to nothing). Takes the
// session id from the hook's JSON on stdin; exits quietly when the session is gone or the next turn's watcher took over
const INBOX_SH = `#!/bin/sh
# ccm-send 우편함 (CCM 이 넣은 Claude Code Stop · SessionStart 훅 · asyncRewake): 이 세션에 온 메시지를 기다렸다가 오면 stderr 로 내고 2 로 끝나 세션을 깨운다
sid=$(sed -n 's/.*"session_id" *: *"\\([0-9a-f-]*\\)".*/\\1/p' | head -n 1)
[ -n "$sid" ] || exit 0
d="$HOME/.ccm-host/inbox/$sid"
parent=$PPID
# 터미널 · 백그라운드 세션만 (pid 파일의 entrypoint "cli"): claude -p 와 SDK 세션 (CCM 대화 탭 · CCMy) 은 이 훅이 끝나기를 기다려 멈춘다
pf="$(dirname "$0")/../../sessions/$parent.json"
i=0; while [ ! -e "$pf" ] && [ $i -lt 10 ]; do sleep 0.5; i=$((i+1)); done
grep -Eq '"entrypoint" *: *"cli"' "$pf" 2>/dev/null || exit 0
mkdir -p "$d" || exit 0
echo $$ > "$d/.waiter"
while :; do
  [ "$(cat "$d/.waiter" 2>/dev/null)" = "$$" ] || exit 0
  kill -0 "$parent" 2>/dev/null || { rm -f "$d/.waiter"; rmdir "$d" 2>/dev/null; exit 0; }
  got=
  for f in "$d"/*.txt; do
    [ -e "$f" ] || break
    [ -n "$got" ] || echo "${INBOX_HEAD}" >&2
    cat "$f" >&2; echo >&2; rm -f "$f"; got=1
  done
  [ -n "$got" ] && exit 2
  sleep 2
done
`;
const INBOX = path.join(os.homedir(), '.ccm-host', 'inbox');
// the same watcher in node, for Windows (no /bin/sh · $PPID · kill there): the session's pid from Claude Code's own
// <profile>/sessions/<pid>.json (sessionId, entrypoint), alive by process.kill(pid, 0). → { code: 0 | 2, text (stderr) }
async function inboxWait({ input, profileDir, inbox = INBOX, poll = 2000, tries = 10 }) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  let sid = ''; try { sid = String(JSON.parse(input).session_id || ''); } catch { /* not a hook's JSON */ }
  if (!/^[0-9a-f-]{36}$/.test(sid)) return { code: 0 };
  const sdir = path.join(profileDir, 'sessions'), find = () => { for (const f of fs.readdirSync(sdir, { withFileTypes: true }).filter((e) => e.isFile() && /^\d+\.json$/.test(e.name))) { try { const j = JSON.parse(fs.readFileSync(path.join(sdir, f.name), 'utf8')); if (j.sessionId === sid && alive(j.pid)) return j; } catch { /* half written */ } } return null; };
  let me = null; for (let i = 0; i < tries && !(me = (() => { try { return find(); } catch { return null; } })()); i++) await sleep(500);
  if (!me || me.entrypoint !== 'cli') return { code: 0 }; // 터미널 · 백그라운드 세션만 (claude -p · SDK 는 이 훅을 기다려 멈춤)
  const d = path.join(inbox, sid), waiter = path.join(d, '.waiter'), mine = String(process.pid);
  try { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); fs.writeFileSync(waiter, mine); } catch { return { code: 0 }; }
  for (;;) {
    let w = ''; try { w = fs.readFileSync(waiter, 'utf8').trim(); } catch { /* gone */ }
    if (w !== mine) return { code: 0 }; // the next turn's watcher took over
    if (!alive(me.pid)) { try { fs.rmSync(waiter); fs.rmdirSync(d); } catch { /* a message came in */ } return { code: 0 }; }
    const got = fs.readdirSync(d).filter((n) => n.endsWith('.txt')).sort();
    if (got.length) {
      let text = INBOX_HEAD + '\n';
      for (const n of got) { const f = path.join(d, n); try { text += fs.readFileSync(f, 'utf8') + '\n'; fs.rmSync(f); } catch { /* raced */ } }
      return { code: 2, text };
    }
    await sleep(poll);
  }
}
// shortcut: the hook is killed after a day of waiting (timeout); a session idle longer takes messages again after its next turn
const HOOK_TIMEOUT = 86400;
const sq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
// the skill in every profile: SKILL.md, an sh wrapper whose command line `run` runs this file, the inbox watcher and its hook
function writeSkill(profiles, name, run) {
  for (const p of profiles) {
    try {
      const d = path.join(p.dir, 'skills', name), bin = path.join(d, 'ccm-send');
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(bin, `#!/bin/sh\n${run} "$@"\n`);
      fs.chmodSync(bin, 0o755);
      fs.writeFileSync(path.join(d, 'SKILL.md'), SKILL(name, bin));
      fs.writeFileSync(path.join(d, 'ccm-inbox'), INBOX_SH);
      setHook(p, name, true);
    } catch { /* a profile folder we cannot write: the others still get it */ }
  }
}
// Windows (12/18): Claude Code runs its Bash tool and hooks in Git Bash, or in PowerShell where Git Bash is not installed.
// With Git Bash the command stays an sh wrapper (bash hands each argument to CCM as it is: no cmd.exe parsing of the text);
// without it a .cmd, whose text cmd.exe reads, so multi-line or & | < > ^ % text goes by stdin. The inbox watcher is the node
// one (inboxWait) in either shell: an electron-as-node process waits per live terminal session (the sh one costs less, but
// $PPID · kill do not reach Windows pids)
// Git Bash as Claude Code finds it: CLAUDE_CODE_GIT_BASH_PATH, next to git.exe on PATH, the usual places → its path | ''
function gitBash(env = process.env, exists = fs.existsSync) {
  const w = path.win32, onPath = String(env.PATH || env.Path || '').split(';').filter(Boolean).filter((d) => exists(w.join(d, 'git.exe'))).map((d) => w.join(d, '..', 'bin', 'bash.exe'));
  return [env.CLAUDE_CODE_GIT_BASH_PATH, ...onPath, 'C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe', env.LOCALAPPDATA && w.join(env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe')]
    .find((p) => p && exists(p)) || '';
}
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;
const WIN_PS_NOTE = '\n## Windows (PowerShell)\n- 실행할 때 앞에 `&` 를 붙입니다: `& "<위 경로>" list`.\n- 여러 줄이거나 & | < > ^ % 가 든 메시지는 인자 대신 표준입력으로 보냅니다 (cmd.exe 가 인자를 다시 읽기 때문).\n';
function writeSkillWin(profiles, { name, exe, js, sock, bash }) {
  for (const p of profiles) {
    try {
      const d = path.join(p.dir, 'skills', name), sh = path.join(d, 'ccm-send'), cmd = sh + '.cmd';
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(sh, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${sq(exe)} ${sq(js)} ${sq(sock)} "$@"\n`);
      fs.writeFileSync(cmd, `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${exe}" "${js}" "${sock}" %*\r\n`);
      fs.writeFileSync(path.join(d, 'SKILL.md'), SKILL(name, (bash ? sh : cmd).split('\\').join('/')) + (bash ? '' : WIN_PS_NOTE));
      try { fs.rmSync(path.join(d, 'ccm-inbox')); } catch { /* never written here */ }
      setHook(p, name, true, { exe, js, bash });
    } catch { /* a profile folder we cannot write: the others still get it */ }
  }
}
// our one entry under hooks.Stop and hooks.SessionStart in <profile>/settings.json, added or taken out; everything else in the
// file stays as it is. SessionStart: a session (re)opened takes messages at once, without a first turn to end (12/5).
// A settings.json that does not parse is left alone (no hook there: that profile's terminal sessions just cannot receive)
const HOOK_EVENTS = ['Stop', 'SessionStart'];
function setHook(p, name, on, win = process.platform === 'win32' && {}) {
  const f = path.join(p.dir, 'settings.json'), sh = path.join(p.dir, 'skills', name, 'ccm-inbox');
  const mark = win ? `# ccm-inbox:${name}:` : sh; // how our entry is known again (a Windows path comes back JSON-escaped; the CCM exe path moves with updates)
  let s = {};
  try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') return; if (!on) return; }
  if (!s || typeof s !== 'object' || Array.isArray(s)) return;
  const before = JSON.stringify(s), hooks = s.hooks && typeof s.hooks === 'object' && !Array.isArray(s.hooks) ? s.hooks : {};
  const command = !win ? `exec /bin/sh ${sq(sh)}`
    : win.bash ? `ELECTRON_RUN_AS_NODE=1 exec ${sq(win.exe)} ${sq(win.js)} --inbox ${sq(p.dir)} ${mark}`
      : `$env:ELECTRON_RUN_AS_NODE='1'; & ${psq(win.exe)} ${psq(win.js)} --inbox ${psq(p.dir)}; exit $LASTEXITCODE ${mark}`;
  const want = on && JSON.stringify({ hooks: [{ type: 'command', command, ...(win && { shell: win.bash ? 'bash' : 'powershell' }), asyncRewake: true, timeout: HOOK_TIMEOUT }] });
  for (const ev of HOOK_EVENTS) {
    const list = (Array.isArray(hooks[ev]) ? hooks[ev] : []).filter((e) => JSON.stringify(e) === want || !JSON.stringify(e).includes(mark));
    if (want && !list.some((e) => JSON.stringify(e) === want)) list.push(JSON.parse(want));
    if (list.length) hooks[ev] = list; else delete hooks[ev];
  }
  if (Object.keys(hooks).length) s.hooks = hooks; else delete s.hooks;
  if (JSON.stringify(s) === before) return;
  fs.writeFileSync(f + '.ccm-tmp', JSON.stringify(s, null, 2) + '\n');
  fs.renameSync(f + '.ccm-tmp', f);
}
// a message into a terminal session's inbox on this PC (written whole, then renamed: the watcher never reads half of one).
// waiting: its watcher is there now (else it reads it once one is: after its next turn, or after a restart for a session started before the hook)
function post(sessionId, text) {
  if (!/^[0-9a-f-]{36}$/.test(String(sessionId))) throw new Error('bad session id');
  const d = path.join(INBOX, sessionId), f = path.join(d, `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  fs.writeFileSync(f + '.tmp', String(text));
  fs.renameSync(f + '.tmp', f + '.txt');
  let waiting = false;
  try { const pid = Number(fs.readFileSync(path.join(d, '.waiter'), 'utf8')); if (pid > 1) { process.kill(pid, 0); waiting = true; } } catch { /* nobody waits */ }
  return { waiting };
}
// into a Codex · agy session outside a CCM tab, on the PC it runs on (host.js inboxCli): only where that CLI has our hook, else nobody
// ever reads the inbox (Windows, a PC without its own CCM, both features off). Throws what the sender is told
function postCli(kind, sessionId, text) {
  let h = ''; try { h = fs.readFileSync(kind === 'agy' ? path.join(AGY_CONFIG(), 'hooks.json') : CODEX_HOOKS(), 'utf8'); } catch { /* none */ }
  if (!h.includes(kind === 'agy' ? 'ccm-agy-hook' : '--codex-hook ')) throw new Error(`CCM 탭 밖에서 도는 ${kind === 'agy' ? 'agy' : 'Codex'} 인데 그 PC 에 메시지를 읽을 훅이 없습니다. 그 PC 의 CCM 탭에서 열어 거기서 보내야 합니다`);
  return post(sessionId, text);
}
function install({ profiles, userData, sock, name }) {
  const js = path.join(userData, 'ccm-send.js'), src = fs.readFileSync(__filename, 'utf8');
  let old = null; try { old = fs.readFileSync(js, 'utf8'); } catch { /* first run */ }
  if (old !== src) fs.writeFileSync(js, src);
  if (process.platform === 'win32') {
    const o = { name, exe: process.execPath, js, sock };
    writeSkillWin(profiles, { ...o, bash: gitBash() });
    return writeCliSkillsWin(o);
  }
  const run = `ELECTRON_RUN_AS_NODE=1 exec ${sq(process.execPath)} ${sq(js)} ${sq(sock)}`;
  writeSkill(profiles, name, run);
  writeCodexSkill(name, run, `ELECTRON_RUN_AS_NODE=1 exec ${sq(process.execPath)} ${sq(js)}`);
  writeAgySkill(name, run, `ELECTRON_RUN_AS_NODE=1 exec ${sq(process.execPath)} ${sq(js)}`);
}
// Windows 의 Codex · agy (12/26) :: 스킬만 (그 CLI 가 PowerShell 로 명령을 돌려 .cmd 를 적는다). 받는 쪽은 CCM 탭에 직접 입력되어
// 훅 (CCM 밖 세션의 우편함) 은 아직 깔지 않는다. Codex 의 Windows 샌드박스는 다른 계정 (CodexSandbox*) 으로 돌아 pipe 가 거절된다
function writeCliSkillsWin({ name, exe, js, sock }, dirs = [[CODEX_SKILLS(), 'Codex', CODEX_NOTE_WIN], [path.join(AGY_CONFIG(), 'skills'), 'agy', AGY_NOTE]]) {
  for (const [root, who, note] of dirs) {
    if (!fs.existsSync(path.dirname(root))) continue; // 그 CLI 를 안 쓰는 PC
    try {
      const d = path.join(root, name), sh = path.join(d, 'ccm-send'), cmd = sh + '.cmd';
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(sh, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${sq(exe)} ${sq(js)} ${sq(sock)} "$@"\n`);
      fs.writeFileSync(cmd, `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${exe}" "${js}" "${sock}" %*\r\n`);
      fs.writeFileSync(path.join(d, 'SKILL.md'), SKILL(name, cmd.split('\\').join('/')).replace(/Claude Code 세션/g, `Claude Code · ${who} 세션`) + WIN_PS_NOTE + note);
    } catch { /* 못 쓰면 그 CLI 에서만 못 보냄 */ }
  }
}
// on a 원격 PC (host.js): this file sits in ~/.ccm-host next to it
const installPc = (profiles) => writeSkill(profiles, 'ccm-send', `exec ${sq(process.execPath)} ${sq(__filename)} pc`);
// Codex (~/.codex/skills) :: 같은 명령. 명령은 샌드박스 안에서 돌아 소켓이 막히므로 (EPERM) 승인을 받아 밖에서 돌리라고 적는다.
// 샌드박스를 푸는 규칙 (~/.codex/rules) 은 깔지 않는다 :: 승인은 사용자 몫
const CODEX_SKILLS = () => path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'skills');
const CODEX_NOTE = '\n## Codex 에서\nCodex 의 샌드박스 안에서는 CCM 에 닿지 못합니다 (소켓 EPERM). 이 명령은 처음부터 샌드박스 밖 실행 승인을 요청해 실행합니다 — 사용자가 승인합니다.\n';
const CODEX_NOTE_WIN = '\n## Codex 에서\nCodex 의 샌드박스 안에서는 CCM 에 닿지 못합니다 (샌드박스가 다른 Windows 계정으로 돌아 CCM 의 pipe 가 거절됨). 이 명령은 처음부터 샌드박스 밖 실행 승인을 요청해 실행합니다 (sandbox_permissions: require_escalated) — 사용자가 승인합니다. 승인을 요청할 수 없는 설정이면 다시 시도하지 말고, 회신을 보내지 못했다고 답에 적습니다.\n';
// a command Codex runs in its sandbox: CODEX_SANDBOX (macOS · Linux), on Windows the sandbox's own account (CodexSandboxOffline · …)
const codexBoxed = (env = process.env, user = (() => { try { return os.userInfo().username; } catch { return ''; } })()) => !!env.CODEX_SANDBOX || /^CodexSandbox/i.test(user || '');
// CCM 밖에서 도는 Codex 의 우편함 :: Codex 훅은 Claude 와 같은 모양이지만 쉬는 세션을 깨우는 asyncRewake 가 없다.
// 그래서 차례가 끝날 때 (Stop :: block + reason 으로 이어서 읽게) · 다음 입력 · 세션 시작 때 (additionalContext) 우편함을 비운다.
// ~/.codex/hooks.json 의 다른 훅 (Rex 등) 은 그대로, 우리 항목은 `--codex-hook <name>` 으로 알아본다
const CODEX_HOOKS = () => path.join(path.dirname(CODEX_SKILLS()), 'hooks.json');
const CODEX_EVENTS = ['Stop', 'UserPromptSubmit', 'SessionStart'];
function setCodexHook(name, cmd) {
  const f = CODEX_HOOKS(), mark = `--codex-hook ${name}`;
  let s = {};
  try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code !== 'ENOENT' || !cmd) return; } // 못 읽는 파일은 두고 간다
  if (!s || typeof s !== 'object' || Array.isArray(s)) return;
  const before = JSON.stringify(s), hooks = s.hooks && typeof s.hooks === 'object' && !Array.isArray(s.hooks) ? s.hooks : {};
  for (const ev of CODEX_EVENTS) {
    const list = (Array.isArray(hooks[ev]) ? hooks[ev] : []).filter((e) => !JSON.stringify(e).includes(mark));
    if (cmd) list.push({ hooks: [{ type: 'command', command: `${cmd} ${mark}`, timeout: 10 }] });
    if (list.length) hooks[ev] = list; else delete hooks[ev];
  }
  if (Object.keys(hooks).length) s.hooks = hooks; else delete s.hooks;
  if (JSON.stringify(s) === before) return;
  fs.writeFileSync(f + '.ccm-tmp', JSON.stringify(s, null, 2) + '\n');
  fs.renameSync(f + '.ccm-tmp', f);
}
// the hook itself (`ccm-send.js --codex-hook <name>`, hook JSON on stdin): this session's waiting messages, once, as Codex reads them
function codexHook(input) {
  let q = {}; try { q = JSON.parse(input); } catch { return ''; }
  const ev = q.hook_event_name || '', text = drain(q.session_id);
  if (!text) return '';
  return JSON.stringify(ev === 'Stop' ? { decision: 'block', reason: text } : { hookSpecificOutput: { hookEventName: ev, additionalContext: text } });
}
// a session's waiting messages, taken out of its inbox ('' when none): what a Codex · agy hook hands its CLI
function drain(sid) {
  if (!/^[0-9a-f-]{36}$/.test(String(sid))) return '';
  const d = path.join(INBOX, String(sid)), msgs = [];
  for (const n of (fs.existsSync(d) ? fs.readdirSync(d) : []).filter((n) => n.endsWith('.txt')).sort()) {
    try { msgs.push(fs.readFileSync(path.join(d, n), 'utf8')); fs.rmSync(path.join(d, n)); } catch { /* another hook took it */ }
  }
  return msgs.length ? `${INBOX_HEAD}\n${msgs.join('\n')}` : '';
}
function writeCodexSkill(name, run, hookCmd) {
  if (!fs.existsSync(path.dirname(CODEX_SKILLS()))) return; // Codex 를 안 쓰는 PC
  try { setCodexHook(name, hookCmd); } catch { /* hooks.json 에 못 쓰면 CCM 탭의 Codex 만 받음 */ }
  try {
    const d = path.join(CODEX_SKILLS(), name), bin = path.join(d, 'ccm-send');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(bin, `#!/bin/sh\n${run} "$@"\n`); fs.chmodSync(bin, 0o755);
    fs.writeFileSync(path.join(d, 'SKILL.md'), SKILL(name, bin).replace(/Claude Code 세션/g, 'Claude Code · Codex 세션') + CODEX_NOTE);
  } catch { /* ~/.codex 에 못 쓰면 Codex 에서만 못 보냄 */ }
}
// Antigravity CLI (agy) :: 스킬은 ~/.gemini/config/skills, 훅은 ~/.gemini/config/hooks.json (Antigravity 앱 · 다른 도구와 같이 씀: 우리 이름의 묶음만 넣고 뺀다).
// agy 가 실행하는 명령에는 ANTIGRAVITY_CONVERSATION_ID. 소켓은 샌드박스 밖에서만 닿아 (BypassSandbox) 그렇게 돌리라고 적는다
const AGY_CONFIG = () => path.join(path.dirname(process.env.AGY_HOME || path.join(os.homedir(), '.gemini', 'antigravity-cli')), 'config');
const AGY_NOTE = '\n## agy (Antigravity CLI) 에서\n샌드박스 안에서는 CCM 의 소켓에 닿지 못해 실패합니다. 이 명령은 처음부터 BypassSandbox 를 켜고 실행합니다 (run_command 의 BypassSandbox: true · 사용자가 승인).\n';
// CCM 밖에서 도는 agy 의 우편함 :: 모델을 부르기 전 (PreInvocation · 일하는 중에도 다음 단계에서) · 차례가 끝날 때 (Stop :: continue + reason) · 대화를 열 때.
// PreInvocation 은 모델 호출마다 불려 우편함이 비어 있으면 sh 에서 끝낸다 (CCM 의 node 를 띄우지 않음)
const AGY_EVENTS = ['PreInvocation', 'Stop', 'SessionStart'];
const AGY_HOOK_SH = (node) => `#!/bin/sh
# ccm-send 우편함 (CCM 이 넣은 agy 훅): 우편함에 글이 있을 때만 CCM 의 node 로 이 대화 것을 꺼낸다
for f in "$HOME"/.ccm-host/inbox/*/*.txt; do
  [ -e "$f" ] && ${node} --agy-hook
  break
done
cat >/dev/null
echo '{}'
`;
function setAgyHook(name, sh) {
  const f = path.join(AGY_CONFIG(), 'hooks.json'), ours = (g) => JSON.stringify(g || {}).includes('ccm-agy-hook');
  let s = {};
  try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code !== 'ENOENT' || !sh) return; } // 못 읽는 파일은 두고 간다
  if (!s || typeof s !== 'object' || Array.isArray(s) || (s[name] && !ours(s[name]))) return; // 같은 이름의 남의 묶음
  const before = JSON.stringify(s);
  if (sh) s[name] = Object.fromEntries(AGY_EVENTS.map((ev) => [ev, [{ type: 'command', command: `exec /bin/sh ${sq(sh)}`, timeout: 10 }]]));
  else delete s[name];
  if (JSON.stringify(s) === before) return;
  fs.writeFileSync(f + '.ccm-tmp', JSON.stringify(s, null, 2) + '\n');
  fs.renameSync(f + '.ccm-tmp', f);
}
// the hook itself (`ccm-send.js --agy-hook`, hook JSON on stdin): a message that came while working goes in as the user's next step
function agyHook(input) {
  let q = {}; try { q = JSON.parse(input); } catch { return '{}'; }
  const text = drain(q.conversationId);
  if (!text) return '{}';
  return JSON.stringify(q.hookEventName === 'Stop' ? { decision: 'continue', reason: text } : { injectSteps: [{ userMessage: text }] });
}
function writeAgySkill(name, run, node) {
  if (!fs.existsSync(path.dirname(AGY_CONFIG()))) return; // agy 를 안 쓰는 PC
  try {
    const d = path.join(AGY_CONFIG(), 'skills', name), bin = path.join(d, 'ccm-send'), sh = path.join(d, 'ccm-agy-hook');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(bin, `#!/bin/sh\n${run} "$@"\n`); fs.chmodSync(bin, 0o755);
    fs.writeFileSync(sh, AGY_HOOK_SH(node));
    fs.writeFileSync(path.join(d, 'SKILL.md'), SKILL(name, bin).replace(/Claude Code 세션/g, 'Claude Code · agy 세션') + AGY_NOTE);
    setAgyHook(name, sh);
  } catch { /* ~/.gemini/config 에 못 쓰면 agy 에서만 못 보내고 CCM 탭의 agy 만 받음 */ }
}
// a skill a host wrote (its wrapper runs a file in ~/.ccm-host) serves the CCM of the PC connected to this one: this PC's CCM
// turning its own features off leaves it (and its hook) alone — the host writes it only when it starts
const hostOwned = (dir, bin) => { try { return fs.readFileSync(path.join(dir, bin), 'utf8').includes(path.join(os.homedir(), '.ccm-host') + path.sep); } catch { return false; } };
function uninstall({ profiles, name }) {
  try { const d = path.join(CODEX_SKILLS(), name); if (!hostOwned(d, 'ccm-send')) { fs.rmSync(d, { recursive: true, force: true }); setCodexHook(name, null); } } catch { /* gone */ }
  try { setAgyHook(name, null); fs.rmSync(path.join(AGY_CONFIG(), 'skills', name), { recursive: true, force: true }); } catch { /* gone */ }
  for (const p of profiles) try {
    const d = path.join(p.dir, 'skills', name);
    if (hostOwned(d, 'ccm-send')) continue;
    setHook(p, name, false); fs.rmSync(d, { recursive: true, force: true });
  } catch { /* gone */ }
}

// under every message but a (회신): how to answer it. Sessions that never loaded the skill wrote "(회신) …" as a plain reply,
// which reaches nobody; the command has to run (12/17)
const MODEL_RE = /^[\w.][\w.:/[\]-]{0,63}$/; // a value for --model / -m, never an option of its own
// 편성 (ccm-send plan · main.js planFromSession): a session's plan for several sub-sessions, shown in the window's 편성표. A role puts
// its rule in front of the first directive
const PLAN_ROLES = {
  구현: '맡은 기능을 만들고, 돌려 보거나 테스트해 확인까지 한 뒤 회신한다.',
  검토: '코드와 변경을 읽고 문제 · 위험 · 고칠 점을 찾아 회신한다. 파일은 고치지 않는다.',
  테스트: '테스트를 만들거나 돌려 결과를 회신한다. 제품 코드는 고치지 않는다.',
  조사: '자료와 코드를 찾아 읽고 정리해 회신한다. 파일은 만들거나 고치지 않는다.',
  문서: '문서만 쓰고 고친다. 코드는 고치지 않는다.',
};
const AI_ID = /^[a-z][a-z0-9-]{1,31}$/, CIRC = '①②③④⑤⑥⑦⑧';
const APART = '작업 폴더 :: 같은 폴더에서 다른 하위 세션도 파일을 고치니, git worktree 로 작업 폴더를 따로 만들어 그 안에서 작업한다 (git 저장소가 아니면 하위 폴더를 따로 만든다).';
// a model the asking session chose itself comes with its reason (--why · modelWhy); one the user named has none and is never touched.
// pick: 설정 「하위 세션 모델을 맡긴 세션이 고름」. fable has a weekly limit of its own: only where the user confirms (the 편성표)
function pickModel({ model, why }, pick) {
  if (!pick) return { note: `모델: 기본 — CCM 설정이 「항상 기본 모델」 이라 고른 모델 (${model}) 은 쓰지 않음` };
  if (/^(claude-)?fable\b/i.test(model)) return { error: 'Fable 은 한도가 따로라 바로 시작하지 않습니다. 편성안 (ccm-send plan) 의 model · modelWhy 로 추천해 사용자가 확인하게 하거나, 다른 모델로 만드세요. 사용자가 Fable 을 정했다면 --why 없이 다시 실행하세요.' };
  return { model, note: `모델: ${model} — ${String(why).replace(/\s+/g, ' ').slice(0, 120)}` };
}
// { plan: { why, sessions: [{ name, cli, model, modelWhy, role, task, dir }] } } or { error }. dir: absolute by now (the command resolved it)
// tabs: the linked Claude profiles ({ id, name }) — known only in the app; the command checks the shape alone
function planCheck(p, tabs) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.sessions)) return { error: '편성안은 {"why": "…", "sessions": [ … ]} 모양의 JSON 이어야 합니다.' };
  if (!p.sessions.length || p.sessions.length > CIRC.length) return { error: `하위 세션은 1~${CIRC.length}개까지입니다 (${p.sessions.length}개).` };
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : ''), seen = new Set(), sessions = [];
  for (const [i, x] of p.sessions.entries()) {
    const no = `${i + 1}번째`, name = str(x?.name, 60), cli = str(x?.cli, 40).toLowerCase() || 'claude', model = str(x?.model, 64), role = str(x?.role, 20), task = str(x?.task, 8000), dir = str(x?.dir, 1000), modelWhy = model && str(x?.modelWhy, 120).replace(/\s+/g, ' ');
    if (!name) return { error: `${no}: name (세션 이름) 이 없습니다.` };
    if (seen.has(name)) return { error: `${no}: 이름 "${name}" 이 겹칩니다.` };
    if (tabs ? !['claude', 'codex', 'agy', ...tabs.map((t) => t.id)].includes(cli) : !AI_ID.test(cli)) return { error: `${no}: 모르는 cli "${cli}" (${['claude', 'codex', 'agy', ...(tabs || []).map((t) => t.id)].join(' · ')})` };
    if (model && !MODEL_RE.test(model)) return { error: `${no}: 모델 이름이 올바르지 않습니다: ${model}` };
    if (!task) return { error: `${no}: task (첫 지시) 가 없습니다.` };
    if (!path.isAbsolute(dir) && !path.win32.isAbsolute(dir)) return { error: `${no}: dir 은 절대 경로여야 합니다: ${dir || '(없음)'}` };
    seen.add(name); sessions.push({ name, cli, model, ...(modelWhy && { modelWhy }), role, task, dir });
  }
  return { plan: { why: str(p.why, 300), sessions } };
}
// the first directive a planned session gets (ccm-send new's text): its role's rule, the task, the own-folder rule
const planText = ({ role, task, apart }) => [role && `역할 · ${role}${PLAN_ROLES[role] ? ` — ${PLAN_ROLES[role]}` : ''}`, task, apart && APART].filter(Boolean).join('\n');
// what the user changed in the 편성표: rows carry from (the plan's index, -1 = added)
function planDiff(orig, rows) {
  const L = { name: '이름', cli: 'CLI', model: '모델', role: '역할', dir: '폴더' }, out = [], kept = new Set();
  rows.forEach((r, i) => {
    const o = orig[r.from], n = `${CIRC[i]} ${r.name}`;
    if (!o) { out.push(`${n} 추가`); return; }
    kept.add(r.from);
    const ch = Object.keys(L).filter((k) => (o[k] || '') !== (r[k] || '')).map((k) => `${L[k]} ${o[k] || '기본'} → ${r[k] || '기본'}`);
    if ((o.task || '') !== (r.task || '')) ch.push('할 일 고침');
    if (r.apart) ch.push('작업 폴더 따로');
    if (ch.length) out.push(`${n}: ${ch.join(', ')}`);
  });
  orig.forEach((o, i) => { if (!kept.has(i)) out.push(`「${o.name}」 뺌`); });
  return out;
}
// the 「편성」 button: the user's goal, typed into the session they are looking at, so it makes the plan
const planAsk = (name, goal) => `[CCM 편성 요청 → ${name}] 사용자가 아래 일을 하위 세션 여럿에게 나눠 맡기려 합니다.

${goal}

1. 먼저 일을 살펴 (필요하면 폴더의 파일을 읽어) 무엇을 어떤 순서로 만들지 정리합니다.
2. 역할별 하위 세션 편성안 (누구로 · 모델과 고른 이유 · 역할 · 할 일 · 폴더) 을 ccm-send 스킬의 plan 으로 냅니다. 사용자가 CCM 편성표에서 확인하고 고친 뒤 시작됩니다.
3. 편성안을 낸 뒤에는 직접 구현하지 말고, 시작 (알림) 을 받으면 하위 세션들의 회신을 모아 검토하고 다음 지시를 합니다.`;
const REPLY = (short) => `\n(결과를 돌려줄 때는 ccm-send 스킬로 \`ccm-send ${short} (회신) <결과 요약>\` 을 실행합니다 — 답글에 (회신) 만 쓰면 보낸 세션에 가지 않습니다)`;
// which session `to` names, among all the app shows (this PC's and the 원격 PCs'): { text } for list · { error } ·
// { target, text: what to type, sent: the answer }. Any running session can take it: a background one through attach, the rest by inbox
// A stopped background session (its worker gone: a restart, a crash) still takes messages: sendFromSession wakes it (respawn)
// first. Before, it left the list and senders took it for lost (12/17). The list shows those of the last 3 days
const asleep = (s) => !s.live && (s.kind === 'background' || s.wakes); // wakes: a linked profile's tab made by new (main.js withOwners), opened again when sent to
// what the session is doing, so a sender waiting for a (회신) can tell a session still working from one that stopped without one
const doing = (s) => (!s.live ? '꺼짐 · 보내면 다시 켜서 전함' : s.job?.needs || s.state === 'blocked' ? '답 기다림' : s.status === 'busy' ? '일하는 중' : '쉬는 중') + (s.mark ? ` · ${s.mark}` : '');
function resolve(all, me, { to, text, list, cwd, model, cli, act, solo, tabs = [] }, now = Date.now()) {
  const at = (s) => (s.machine ? ` @${s.machine}` : ''), line = (s) => `${s.short}  ${s.name}${at(s)}${s.kind === 'background' ? '' : s.kind === 'codex' ? ' (Codex)' : s.kind === 'agy' ? ' (agy)' : ' (터미널)'} · ${doing(s)} — ${s.cwd || ''}`;
  const open = all.filter((s) => (s.live || asleep(s) || s.archived) && s.sessionId !== me); // archived (보관): main takes it out and wakes it
  if (list) return { text: open.filter((s) => !s.archived && (s.live || now - (s.lastActivity || 0) < 3 * 864e5)).map(line).join('\n') || '(받을 수 있는 세션 없음 · 실행 중인 세션과 꺼진 백그라운드 세션만 받습니다)' };
  const want = String(to || '').replace(/^@\s*/, '').trim(), body = String(text || '').trim();
  if (!want || (!body && !act)) return { error: '받을 세션과 메시지가 필요합니다.' };
  const mine = all.find((s) => s.sessionId === me), short = mine?.short || String(me).slice(0, 8), head = (name) => `[${mine?.name || short} (${short}) → ${name}] ${body}${/^\((회신|알림)\)/.test(body) || solo ? '' : REPLY(short)}`; // solo: the user takes it from there, nobody waits for a (회신)
  const from = { sessionId: me, short, name: mine?.name || short };
  if (cwd) { // ccm-send new: a session to start in that folder, on the sender's PC and profile (a Codex · agy sender: the default one)
    if (all.some((s) => s.live && s.name === want && s.machine === mine?.machine)) return { error: `"${want}" 이름의 세션이 이미 실행 중입니다. 다른 이름으로 만드세요.` };
    // model: a value for --model / -m, never an option of its own. cli: a Codex · agy tab in this CCM's window, so not from a 원격 PC
    if (model && !MODEL_RE.test(model)) return { error: `모델 이름이 올바르지 않습니다: ${model}` };
    const link = tabs.find((t) => t.id === cli); // a linked Claude profile (AI 연결): Claude Code on that profile, in a tab (main.js newProfileTab)
    if (cli && !link && !['codex', 'agy'].includes(cli)) return { error: `모르는 AI: ${cli} (${['codex', 'agy', ...tabs.map((t) => t.id)].join(' · ')})` };
    if (cli && mine?.machine) return { error: `${link ? link.name : 'Codex · agy'} 새 세션은 CCM 이 켜진 PC 의 세션에서만 만들 수 있습니다 (CCM 창에 그 탭이 열림).` };
    if (link) return { create: { cwd, name: want, profile: link.id, tab: true, ...(model && { model }) }, text: head(want), from, machine: '' };
    const profile = cli || mine?.provider === 'codex' || mine?.provider === 'agy' ? undefined : mine?.profile;
    return { create: { cwd, name: want, profile, ...(model && { model }), ...(cli && { cli }) }, text: head(want), from, machine: mine?.machine || '' };
  }
  const named = all.filter((s) => s.sessionId !== me && (s.short === want || s.name === want || (s.machine && `${s.name}@${s.machine}` === want)));
  if (act) { // stop · close: a running session; remove: any not yet archived. main checks that the sender made it (owners)
    if (!['stop', 'close', 'remove'].includes(act)) return { error: `모르는 명령: ${act}` };
    if (act === 'remove' && named.length && named.every((s) => s.archived)) return { error: `${named[0].name}${at(named[0])} 는 이미 보관했습니다.` };
    const on = named.filter((s) => (act === 'remove' ? !s.archived : s.live));
    if (!on.length) return { error: named.length ? `${named[0].name}${at(named[0])} 는 이미 꺼져 있습니다.` : `"${want}" 세션이 없습니다. ccm-send list 로 세션을 보세요.` };
    if (on.length > 1) return { error: `"${want}" 이름의 세션이 여럿입니다. 짧은 id 로 하세요:\n${on.map(line).join('\n')}` };
    return { target: on[0], act, reason: body.slice(0, 200), from };
  }
  const hits = named.filter((s) => open.includes(s));
  if (!hits.length) return { error: named.length ? `${named[0].name}${at(named[0])} 는 꺼져 있어 받을 수 없습니다.` : `"${want}" 세션이 없습니다. ccm-send list 로 받을 수 있는 세션을 보세요.` };
  if (hits.length > 1) return { error: `"${want}" 이름의 세션이 여럿입니다. 짧은 id 나 이름@PC 로 보내세요:\n${hits.map(line).join('\n')}` };
  const t = hits[0];
  return { target: t, text: head(t.name), sent: `보냄: ${t.name}${at(t)} (${t.short})`, from, reply: /^\(회신\)/.test(body) };
}
// ccm-send new :: who made which session (12/17). stop · close are that session's, and the safeguard watch (main.js) reports to
// it. <userData>/ccmsend-owners.json, keyed "<PC>:<short id>" ('' = this PC), kept 14 days
const ownKey = (s) => `${s.machine || ''}:${s.short}`;
// why a session can't be 보관 by the user (window · phone): only one made by ccm-send new and recorded by this CCM, not 단독. null: it can
const archiveNo = (t, e) => (!t ? '세션을 찾지 못했습니다' : !e ? (t.machine ? `이 PC 에 만든 기록이 없는 세션입니다. ${t.machine} 의 CCM 에서 보관해 주세요` : 'ccm-send new 로 만든 세션이 아닙니다')
  : e.solo ? '단독 세션으로 분리한 세션이라 보관하지 않습니다' : null);
function owners(file) { try { const o = JSON.parse(fs.readFileSync(file, 'utf8')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } }
function saveOwners(file, o, now = Date.now()) {
  for (const [k, v] of Object.entries(o)) if (!v.archived && now - (v.created || 0) > 14 * 864e5) delete o[k]; // an archived one stays hidden until the user deletes it
  fs.writeFileSync(file, JSON.stringify(o, null, 1), { mode: 0o600 });
}
// answered: its last word is a (회신), nothing was sent to it since. An older (회신) says nothing about a newer job
const answered = (e) => !!e.repliedAt && e.repliedAt >= (e.lastSentAt || 0);
const waiting = (t) => t.status === 'busy' || t.state === 'blocked' || !!t.job?.needs;
// how long it must be quiet: a day at least while work it started still runs, or once the user has talked to it themselves
const quietFor = (e, t, hours) => {
  const talked = (t.provider ? t.lastActivity : t.historyLastTs) || 0; // Codex · agy keep no list of what was typed: any activity well after the last message
  return (t.bgWork || talked > Math.max(e.created || 0, e.lastSentAt || 0, e.repliedAt || 0) + 600e3 ? Math.max(hours, 24) : hours) * 3600e3;
};
// what the maker reads under a (회신): the one moment it is sure to be thinking about that session
const doneHint = (short, hours) => `\n(CCM 안내 :: 더 시킬 일이 없으면 지금 보관하세요 — ccm-send remove ${short}. 더 시킬 일이 있으면 그대로 지시하면 됩니다.${hours ? ` 새 지시가 없으면 ${hours}시간 뒤 CCM 이 보관합니다.` : ''})`;
// 회신 없이 쉬거나 꺼진 하위 세션 (12/26, a running one too since 12/31) :: whether its job is over is for the session that made it to say, so CCM only asks — once, while that
// maker rests (askedAt; a new instruction clears it). With the maker off or gone nobody can say: archived like 자동 정리.
// → { ask: [[maker, [{ e, t }]]], gone: [{ e, t }] }
// shortcut: a maker on another PC than its session looks gone while that PC is offline (new makes them on one PC since v0.2.5)
function sweepAsk(o, all, { hours, sel, now = Date.now() }) {
  const ask = new Map(), gone = [];
  if (!hours) return { ask: [], gone };
  for (const e of Object.values(o)) {
    if (answered(e) || e.archived || e.solo) continue;
    const t = all.find((s) => (s.machine || '') === (e.machine || '') && s.short === e.child);
    if (!t || (t.live && waiting(t)) || now - Math.max(e.created || 0, e.lastSentAt || 0, t.lastActivity || 0) < quietFor(e, t, hours)) continue;
    const m = all.find((s) => s.sessionId === e.owner?.sessionId);
    if (!m?.live) { if (t.sessionId !== sel) gone.push({ e, t }); } else if (!e.askedAt && !waiting(m)) ask.set(m, [...(ask.get(m) || []), { e, t }]);
  }
  return { ask: [...ask], gone };
}
const DID = { stop: '멈춤', close: '끝냄', remove: '보관' };
// what list adds after the state: refused answers, the fallback model, a stop. Plain words, no answer text
function markOf(e) {
  if (!e) return '';
  const st = e.stopped && `${e.stopped.auto ? 'CCM 이 자동으로' : `${e.stopped.by} 가`} ${DID[e.stopped.act] || '멈춤'}${e.stopped.reason ? `: ${e.stopped.reason}` : ''}`;
  return [e.refusals && `안전장치로 끊김 ${e.refusals}번`, e.fallback && `모델 바뀜 (${e.fallback.from} → ${e.fallback.to})`, st].filter(Boolean).join(' · ');
}
// safeguard events in transcript lines (12/17, field names from real transcripts, not the notice text, which may change):
// an answer that stopped (assistant stop_reason "refusal": the session went idle) and a switch to another model (system
// subtype "model_refusal_fallback": the refused answer is retracted and the session goes on, on the fallback, from then on)
function safeguards(text) {
  const out = [];
  for (const l of String(text).split('\n')) {
    if (!l.includes('refusal')) continue;
    let d; try { d = JSON.parse(l); } catch { continue; }
    if (d?.subtype === 'model_refusal_fallback') out.push({ kind: 'fallback', from: String(d.originalModel || '?'), to: String(d.fallbackModel || '?'), category: String(d.apiRefusalCategory || '') });
    else if (d?.type === 'assistant' && d.message?.stop_reason === 'refusal') out.push({ kind: 'refusal', model: String(d.message.model || '') });
  }
  return out;
}
// 자동 정리 (12/17) :: sessions made by new that sent their maker a (회신) and then had no message in and no activity for
// `hours`, and are not working, waiting for an answer or on the user's screen (sel). [{ e, t }] to archive
function sweepDue(o, all, { hours, sel, now = Date.now() }) {
  if (!hours) return [];
  const out = [];
  for (const e of Object.values(o)) {
    if (!answered(e) || e.archived || e.solo) continue; // solo: 사용자가 단독 세션으로 분리
    const t = all.find((s) => (s.machine || '') === (e.machine || '') && s.short === e.child);
    if (!t || t.sessionId === sel || waiting(t)) continue;
    if (now - Math.max(e.repliedAt, t.lastActivity || 0) >= quietFor(e, t, hours)) out.push({ e, t });
  }
  return out;
}
// the answer for a message left in a terminal session's inbox (post's { waiting })
const posted = (sent, { waiting }) => `${sent} · 터미널 세션이라 우편함에 넣음 — ${waiting ? '쉬고 있으면 바로, 일하는 중이면 그 일을 마친 뒤 읽습니다'
  : '그 세션은 아직 받을 준비가 안 됐습니다 (ccm-send 가 설치되기 전에 시작한 세션이면 다시 시작해야 함 · CCM 에서 그 세션의 「여기서 이어서」). 준비되면 읽습니다'}`;

const sockRank = (n) => (n.startsWith('pc-') ? 1 : n.endsWith('-dev.sock') ? 2 : 0);
function main() {
  const [sock, to, ...rest] = process.argv.slice(2);
  if (sock === '--agy-hook') { process.stdout.write(agyHook(fs.readFileSync(0, 'utf8')) + '\n'); return; }
  if (sock === '--codex-hook') { const out = codexHook(fs.readFileSync(0, 'utf8')); if (out) process.stdout.write(out + '\n'); return; }
  if (sock === '--inbox') { inboxWait({ input: fs.readFileSync(0, 'utf8'), profileDir: to }).then((r) => { if (r.text) process.stderr.write(r.text); process.exit(r.code); }); return; } // Windows 의 우편함 훅
  const done = (text, code) => { process[code ? 'stderr' : 'stdout'].write(String(text).replace(/\n?$/, '\n')); process.exit(code); };
  if (!to || /^(-h|--help|help)$/.test(to)) done('ccm-send list  —  받을 수 있는 세션\nccm-send <세션 이름 또는 짧은 id> <메시지>  —  메시지가 없으면 표준입력\nccm-send new [--model <모델> [--why <고른 이유>]] [--codex | --agy | --<연결한 AI>] [--solo] <폴더> <세션 이름> <첫 지시>  —  새 세션을 만들어 일을 맡김\nccm-send plan < 편성안.json  —  하위 세션 여럿을 한 번에 (CCM 편성표에서 사용자가 확인한 뒤 시작)\nccm-send stop <세션> [이유]  —  하던 일을 끊음 (이 세션이 만든 세션만)\nccm-send close <세션> [이유]  —  세션을 끝냄 (이 세션이 만든 세션만)\nccm-send remove <세션> [이유]  —  끝내고 CCM 목록에서 뺌 · 보관 (이 세션이 만든 세션만)', 0);
  const me = process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID // Codex 가 실행하는 명령에는 CODEX_THREAD_ID (= 세션 id)
    || process.env.ANTIGRAVITY_ROOT_CONVERSATION_ID || process.env.ANTIGRAVITY_CONVERSATION_ID; // agy :: 하위 에이전트면 목록에 있는 맨 위 대화로
  if (!me) done('CLAUDE_CODE_SESSION_ID 가 없습니다. CCM 에서 보는 Claude Code · Codex · agy 세션에서만 쓸 수 있습니다.', 1);
  const list = to === 'list' && !rest.length, fresh = to === 'new', act = ['stop', 'close', 'remove'].includes(to) && to;
  let plan = null;
  if (to === 'plan') { // 편성: stdin JSON → the window's 편성표 (main.js planFromSession)
    let p; try { p = JSON.parse((rest.length ? rest.join(' ') : fs.readFileSync(0, 'utf8')).trim()); } catch (e) { done(`편성안 JSON 을 읽지 못했습니다: ${e.message}`, 1); }
    for (const x of Array.isArray(p?.sessions) ? p.sessions : []) {
      if (!x || typeof x !== 'object') continue;
      if (!x.dir) done(`dir (일할 프로젝트 폴더) 이 없습니다: ${x.name || '이름 없음'}`, 1);
      x.dir = path.resolve(String(x.dir).replace(/^~(?=$|\/)/, os.homedir())); // a path on this PC, where that session starts
      if (!fs.statSync(x.dir, { throwIfNoEntry: false })?.isDirectory()) done(`폴더가 없습니다: ${x.dir} (${x.name || '이름 없음'})`, 1);
    }
    const c = planCheck(p); if (c.error) done(c.error, 1);
    plan = c.plan;
  }
  if (act && !rest[0]) done(`ccm-send ${act} <세션 이름 또는 짧은 id> [이유]`, 1);
  let model = '', cli = '', why = '', solo = false; // ccm-send new 의 옵션 :: 폴더 앞에
  while (fresh && /^--/.test(rest[0] || '')) {
    const o = rest.shift(), eq = /^--(model|why)=(.*)$/s.exec(o);
    if (eq) { if (eq[1] === 'model') model = eq[2]; else why = eq[2]; } else if (o === '--why') why = rest.shift() || ''; else if (o === '--model') model = rest.shift() || ''; else if (o === '--solo') solo = true; else if (AI_ID.test(o.slice(2))) cli = o.slice(2);
    else done(`모르는 옵션: ${o}  (--model <모델> · --why <이유> · --codex · --agy · --<연결한 AI> · --solo)`, 1);
  }
  const [folder, name] = fresh ? rest.splice(0, 2) : [];
  if (fresh && !name) done('ccm-send new [--model <모델> [--why <고른 이유>]] [--codex | --agy | --<연결한 AI>] [--solo] <폴더> <세션 이름> <첫 지시>  —  지시가 없으면 표준입력', 1);
  const cwd = fresh && path.resolve(folder.replace(/^~(?=$|\/)/, os.homedir())); // a path on this PC, where the session starts
  if (fresh && !fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) done(`폴더가 없습니다: ${cwd}`, 1);
  const target = act && rest.shift(); // stop · close: the reason is optional, never read from stdin
  const text = list || plan ? '' : act ? rest.join(' ').trim() : (rest.length ? rest.join(' ') : fs.readFileSync(0, 'utf8')).trim();
  if (!list && !act && !plan && !text) done('보낼 메시지가 없습니다.', 1);
  const pc = sock === 'pc', dir = path.join(os.homedir(), '.ccm-host', 'show');
  let socks = [sock];
  if (pc) { try { socks = fs.readdirSync(dir).filter((n) => n.endsWith('.sock')).sort((a, b) => sockRank(a) - sockRank(b)).map((n) => path.join(dir, n)); } catch { socks = []; } }
  const q = { me, fn: 'msg', args: plan ? { plan } : list ? { list: true } : act ? { act, to: target, text } : fresh ? { to: name, text, cwd, ...(model && { model }), ...(model && why && { why }), ...(cli && { cli }), ...(solo && { solo }) } : { to, text } };
  (async () => {
    let first = null;
    for (const s of socks) { // one at a time: the message must be typed once
      const r = await ask(s, q, pc);
      if (r && !r.error) done((r.text || '') + (solo ? '\n단독 세션입니다: 사용자가 직접 진행하니 회신을 기다리지 마세요.' : ''), 0);
      first ||= r;
      if (r && (fresh || plan) && path.basename(s).startsWith('app-')) break; // this PC's CCM said no: not made from another PC instead
    }
    if (!first && process.env.ANTIGRAVITY_AGENT && !pc) done('CCM 에 닿지 않습니다. agy 의 샌드박스 안에서 실행했다면 샌드박스 밖 (BypassSandbox) 으로 다시 실행하세요. 아니면 CCM 앱이 켜져 있고 설정 › 앱 › 기능에서 「협업 모드」나 「브라우저 조작」이 켜져 있는지 확인하세요.', 1);
    if (!first && !pc && codexBoxed()) done('Codex 샌드박스 안이라 CCM 소켓에 닿지 못했습니다. 샌드박스 밖 실행 승인을 요청해 다시 실행하세요 (사용자가 승인).', 1);
    done(first?.error || (pc ? 'CCM 에 닿지 않습니다. 이 PC 에 연결된 CCM 이 없습니다 (다른 PC 의 CCM 에서 이 PC 가 「됨」이어야 합니다).'
      : 'CCM 에 닿지 않습니다. CCM 앱이 켜져 있고 설정 › 앱 › 기능에서 「협업 모드」나 「브라우저 조작」이 켜져 있는지 확인하세요.'), 1);
  })();
}
// one listener: { text } · { error } · null when nobody is there (in ~/.ccm-host/show such a socket is left over: removed)
const ask = (sock, q, tidy) => new Promise((resolve) => {
  const c = net.connect(sock);
  let buf = '';
  c.setEncoding('utf8');
  c.setTimeout(90000, () => { c.destroy(); resolve({ error: 'CCM 이 90초 안에 답하지 않았습니다.' }); });
  c.on('connect', () => c.write(JSON.stringify(q) + '\n'));
  c.on('data', (d) => { buf += d; });
  c.on('end', () => { try { resolve(JSON.parse(buf)); } catch { resolve({ error: 'CCM 의 답을 읽지 못했습니다.' }); } });
  c.on('error', (e) => { if (tidy && (e.code === 'ECONNREFUSED' || e.code === 'ENOENT')) try { fs.unlinkSync(sock); } catch { /* not ours */ } resolve(null); });
});

if (require.main === module) main();
// the folder-trust question of agy and Claude Code (a linked profile) on a tab's screen (its lines): 'yes' when 「Yes, I trust this folder…」
// is the chosen line (❯ · > · ›), 'down' · 'up' to move there, null when the question is not on screen. The default differs —
// agy's is Yes, Claude Code's in a repository is 「No, exit」 — so nothing is pressed before Yes is seen chosen
function trustPick(lines) {
  const opts = (lines || []).filter((l) => /Yes, I trust this folder|No, exit/.test(l)), yes = opts.findIndex((l) => /Yes, I trust this folder/.test(l)), sel = opts.findIndex((l) => /^\s*[❯>›]/.test(l));
  return yes < 0 || sel < 0 ? null : sel === yes ? 'yes' : sel < yes ? 'down' : 'up';
}
module.exports = { WIN_PS_NOTE, writeCliSkillsWin, codexBoxed, CODEX_NOTE_WIN, pickModel, planCheck, planText, planDiff, planAsk, doneHint, PLAN_ROLES, install, installPc, uninstall, hostOwned, inboxWait, writeSkillWin, gitBash, CODEX_SKILLS, CODEX_NOTE, AGY_CONFIG, AGY_NOTE, resolve, post, postCli, posted, INBOX_SH, codexHook, agyHook, setAgyHook, ownKey, archiveNo, owners, saveOwners, markOf, safeguards, sweepDue, sweepAsk, trustPick };
