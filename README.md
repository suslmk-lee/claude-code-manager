# Claude Code Manager

Electron desktop UI over the local Claude Code state in `~/.claude`.
No database of its own: sessions, status, transcripts, jobs and memory are read straight from
Claude Code's files, and lifecycle actions are delegated to the `claude` CLI.

```
npm install     # macOS: rebuilds node-pty for Electron; Windows: uses node-pty's N-API prebuilds (no compiler needed)
npm start       # run from source
npm test        # node:test (`node --test`, auto-discovers test/*.test.js), no Electron needed
npm run pack    # macOS: dist/mac-arm64/Claude Code Manager.app  (unsigned, runs from Dock)
                # Windows: dist/win-unpacked/Claude Code Manager.exe  (unsigned)
npm run dist    # macOS: dist/Claude Code Manager-<version>-arm64.dmg
                # Windows: dist/Claude Code Manager Setup <version>.exe  (NSIS, per-user, pick the folder)
npm run install-app   # sync-sdk + pack + quit the running copy + replace the installed app + relaunch
                      #   (--no-launch to skip launching, --dry-run to print the steps only)
npm run sync-sdk      # pin the Agent SDK to the installed Claude Code's patch number
npm run pack:mac / dist:mac / pack:win / dist:win   # explicit per-platform targets
# only dist (and so release) runs scripts/bump-version.js: patch +1 in package.json + package-lock.json (--dry-run to preview).
# pack / install-app keep the committed version and leave package.json + package-lock.json as they were (sync-sdk's pin is
# put back), so a local install on one PC never conflicts with the next git pull; release commits the bump and the pin.
```

Install (macOS): drag the .app from the DMG (or `cp -R "dist/mac-arm64/Claude Code Manager.app" /Applications/`).
`install-app` puts it in `/Applications`.
Install (Windows): run the NSIS setup, or `npm run install-app`, which copies `dist/win-unpacked` to
`%LOCALAPPDATA%\Programs\Claude Code Manager` (a running copy is closed first, `taskkill /F` after 5s) and
creates a Start Menu shortcut. No code signing, so SmartScreen may warn on a setup downloaded elsewhere.
Windows pack/dist pass `-c.npmRebuild=false`: node-pty ships prebuilt binaries, so no Python / VS Build Tools.
macOS builds are signed with `CCM Signing` (`build.mac.identity`), a self-signed code-signing cert in the login keychain of
the Mac that builds releases (MAC_M1, trusted for code signing, valid to 2036). Its designated requirement pins that cert,
so the keychain (Safe Storage) and folder (Desktop · Documents) permissions a user grants survive updates; an ad-hoc
signature changed every build and was asked again each time. Building where the cert is missing fails (no silent ad-hoc).
Not Apple-notarized: Gatekeeper still warns on the first open of a downloaded dmg. A build made on this machine carries
no quarantine flag and opens normally. An update goes in only when the new app meets the running one's designated requirement, i.e. the
same certificate: after a certificate change (Developer ID …) everyone installs that one release by hand. Windows checks the `.sha256` only. node-pty's native binaries are unpacked from asar so the embedded terminal works when packaged.
The app icon is drawn in `build/icon.html` (SVG); `npm run icon` renders it to `build/icon.png`, which
electron-builder converts to `icon.icns` (macOS) / `icon.ico` (Windows) at pack time. Dev runs (`npm start`) set the Dock icon from the PNG.
The Agent SDK's optional platform packages (`@anthropic-ai/claude-agent-sdk-<platform>`, a bundled Claude
binary of ~230MB) are excluded from the bundle: the app always runs the Claude Code you installed.

## What it shows

- **세션** (the list icon at the left of the toolbar; click — the dimmed backdrop or Esc closes it) — a centered panel (title, a count line, and with 원격 PC sessions a 로컬 · 원격 · 전체 switch, 로컬 by default, kept in `sessScope`; its numbers follow the search) listing every session (running background agents, your
  interactive terminals, old transcripts) grouped like `claude agents`: 핀 (`jobs/pins.json`, toggle
  from the header) → 입력 대기 (`needs`/blocked) → 작업 중 → 완료 → 트랜스크립트만. Each row: name,
  last detail or pending question, PR/artifact links (`children` in `jobs/<id>/state.json`), age.
  **정리** (next to the search box, with a count) opens a cleanup dialog: candidates grouped by reason
  (`src/renderer/cleanup.js`) — archived sub-sessions (보관함), stopped background sessions without a transcript, sessions opened in a temp folder,
  sessions that ended after one or two prompts, and (unchecked) sessions idle for 30/60/90 days. Codex, agy and
  linked-AI sessions, and ones waiting for an answer, are offered unchecked (an archived one is checked). Running, pinned, open-tab and remote sessions are
  never offered. Deleting = `claude rm` for background ones plus the transcript (like 완전 삭제), or that CLI's own way; the list then reloads, so they leave every view at once.
- **Account chip** (header, right): initials avatar + "이름 · 조직" from the profile Claude Code stores after
  login (`~/.claude.json` oauthAccount) and `claude auth status`; the popover shows email, org/role, plan,
  auth method, CLI version and the 5h/7d usage bars. Shows "로그인 필요" when logged out. Below them, one block per
  CLI that is installed on this PC (none → no block): **Codex** (email · plan read from the `auth.json` id_token —
  the tokens stay put —, version, 5h/7d from the latest Codex session) and **agy** (version, `agy usage` limits).
- **Status line** under the session header, like the TUI's: model (last assistant record), git branch with `*`
  when dirty (live `git` in the cwd), context size / window (input + cache tokens of the last response),
  5h / 7d account usage with time to reset (from Claude Code's cached utilization, statusline cache as
  fallback), permission mode, the linked PR/MR (`pr-link` records), and the last prompt with its time.
- **아티팩트** — claude.ai artifacts the session made: 「⧉ 아티팩트」 beside the address row (several: their titles in the unfolded head),
  opened in the default browser (the browser pane may not be signed in). Found by the statistics scan (`arts` in `sessionStats`, so a
  원격 PC's too) from `frame-link` records and, for background sessions, the results of the claude-artifacts tools that write.
- **Right-click** a row or tab for 열기 / 붙기·떼기 / 이름 변경 / 작업 폴더 바꾸기 (`cdSession`: Claude Code's own `/cd` typed into this PC's background session or the tab's own Claude; refused while it works, waits or holds a draft; `carryMemory` copies the memories it wrote or opened, and the session is told to save in the new folder's from then on) / 핀 / 중지 / 재시작 / 삭제 (a head with state · name · folder, icon rows with a dim note on the right, 나란히 보기 · 협업 as titled sections, deletes in red at the bottom). Rename writes
  `jobs/<id>/state.json` (name + respawn `--name`) and the session's `custom-title.json`; a live session also
  gets `/rename` typed into its attached terminal. Delete is `claude rm` for background sessions, or removes
  the transcript file for sessions that only exist as a transcript.
- **통계** — everything aggregated: tiles, a daily bar chart (output/total tokens, responses, tool calls;
  30/90 days or all), per-project and per-model tables, top tools, and an API-rate estimate from an
  editable price table (USD per MTok, stored in localStorage; subscription usage is not billed this way).
  Per-session scans keep per-model and per-day buckets, so the whole page is a sum of cached scans.
- **A linked Claude profile in a tab** — a package of kind `claude-profile` (see AI 연결) with its folder (`~/.claude-<id>`): its 새 세션 card runs `claude-<id> --session-id <new id>`
  (+ 이름 · 모델 · 권한 · Agent flags, `claude:flags` = the `--bg` check) straight in a terminal tab: no daemon (that profile's daemon has
  no service behind it and quits when idle), the launcher prepares its gateway each time, and the tab is that session from the start
  (the id is given, nothing to pair). It ends with CCM; 이어가기 is `--resume` in the tab, 「백그라운드로」 hands it to the daemon.
- **Codex CLI sessions** (`src/codex.js`) — 새 세션 › **Codex** runs `codex --no-daemon` in a terminal tab. 권한: **YOLO** (default,
  `--dangerously-bypass-approvals-and-sandbox`: no approvals, no sandbox, so ccm-send reaches CCM without asking) or Codex's own
  `~/.codex/config.toml`; the choice is remembered. Only the first run gets it: 이어가기 (`codex resume`) uses the config.
  Every Codex tab (new or 이어가기) also gets `-c features.omit_skill_descriptions=false` when that Codex has the feature
  (`codex.skillDescArgs`, asked once per binary — an unknown feature would stop codex): since 0.179 its model sees skill names only,
  so it never knew ccm-browser · ccm-show were the pane and the files beside it.
- **Antigravity CLI (`agy`) conversations** (`src/agy.js`) — listed beside Claude and Codex sessions with an `agy` badge:
  터미널 · 대화 · 통계 tabs, no chat / CCMy. The usage strip shows `agy usage --json` (remaining share per model group, every minute).
  ccm-send both ways: CCM puts the skill in `~/.gemini/config/skills/<name>` (an agy command knows its sender by
  `ANTIGRAVITY_ROOT_CONVERSATION_ID`; it must run outside agy's sandbox, `BypassSandbox`, to reach the socket) and one hook group
  `<name>` in `~/.gemini/config/hooks.json` (shared with the Antigravity app and other tools: only that group is added or removed).
  An agy in a CCM tab gets messages typed into its terminal; any other agy gets them from its inbox through the hook —
  PreInvocation (as the user's next step, mid-turn too), Stop (`decision: continue`), SessionStart. PreInvocation runs before every
  model call, so the hook script exits in sh when no inbox has mail. An idle agy outside CCM reads it at its next input. 새 세션 › **agy** (shown when `agy` is installed: `~/.local/bin`,
  Homebrew, `CCM_AGY_BIN`) runs `agy [--dangerously-skip-permissions] [-i <first prompt>]` in a terminal tab in the folder (권한 as for
  Codex: YOLO by default — agy's own Auto mode stopped even a (회신) to the session that made it — or agy's settings); once that agy holds a conversation's
  presence lock the tab becomes that conversation (`cli:ptyOf`, like Codex tabs). 이어가기 = `agy --conversation <id>`;
  while agy runs it in another terminal the tab shows the live log instead. The list, titles and run state come from agy's own
  index `~/.gemini/antigravity-cli/conversation_summaries.db` (built-in `node:sqlite`, `mode=ro`, or `immutable=1` when agy
  is off and the `-shm` is gone); turns and tokens from `brain/<id>/.system_generated/logs/transcript_full.jsonl`. The index
  has the folder only for `agy -p`; a TUI conversation's folder comes from the run log `log/cli-*.log` (its workspace line and
  the conversation ids it names), then `cache/last_conversations.json`. Running = a process holds `presence/<id>.lock` open
  (lsof, like Codex's locks; on Windows `src/winproc.js`, one hidden PowerShell that also gives the parent pids); working = index status `RUNNING` / `not_fully_idle`. The index's WAL writes give no file
  events while agy runs, so the list reloads on `jetbox_summaries_proto.pb`, which agy swaps in at each start and finish.
  `AGY_HOME` points it elsewhere (tests).
- **Codex · agy are off until switched on** (설정 › 연결 › AI 연결 › 사용할 AI; `<userData>/ai.json`) — a new CCM starts with Claude only. The
  switch works when the CLI is found on this PC (「다시 확인」 looks again, with the login shell's PATH). Off = `codex.js` / `agy.js` answer
  no program and no conversations, so its card, sessions (a remote PC's too), usage, 토론 · 편성표 choices are gone and `ccm-send new --codex`
  says where to switch it on; nothing is deleted. It cannot be switched off while one of its CCM tabs runs.
- **AI 연결** (설정 › 연결 › AI 연결; `src/connections.js`, `docs/ai-connection-standard.md`) — other AIs are linked with one package file
  (`….ccm.json`: name, icon, how to start it; a declaration, never code). It is checked strictly (known fields only, `bin` a bare name
  and not a shell or interpreter, argument arrays, PNG icon ≤ 64KB), the user is shown what will run and agrees, and it is kept in the app's data
  folder (`connections/<id>.json`). Kind `claude-profile` = Claude Code on `~/.claude-<id>`; kind `cli` = its own program, whose
  conversations (`<home>/sessions/<id>.json`, running state `<home>/run/<id>.json`) `src/ccmsession.js` reads: badge, 터미널 · 대화 · 통계
  tabs, 이어가기. No ccm-send, CCMy, 포크 or usage limits for a linked CLI. Unlinking removes the card (and a CLI's conversations from the
  lists); the program and its files stay. 원격 PCs get the list when they connect (`host.js` `setConnections`), nothing is installed there.
- **대화 tab: tool rows hidden by default** — ⚙ tool calls (Bash, Write, …) and their 도구 결과 rows are hidden
  unless the 도구 호출 checkbox in the bar is on (remembered). A full-text search hit inside a tool row reveals them.
- **워크스페이스 view (folder icon in the toolbar)** — the folders under one or more root dirs (default `~/workspace`, change/add with
  the folder picker; remembered). First-level folders are categories, repos (a `.git`, `package.json`, `CLAUDE.md`,
  `.claude`…) are cards, and sessions attach to the deepest folder containing their working dir (worktrees count for
  their repo). A card shows a state dot, session counts (working/needs input), the latest session's summary, branch,
  memory count and output tokens; expanding it lists the sessions and offers 여기서 새 세션. Folders without sessions
  collapse into chips; sessions outside every root appear under 기타.
- **Profiles (several Claude Code config dirs)** — besides `~/.claude`, any sibling dir named `~/.claude-<id>` that
  holds a `settings.json` or `projects/` is a profile (e.g. `~/.claude-work`: the same Claude Code pointed at another
  model/gateway, with its own sessions, transcripts, jobs and memory). Sessions, memory and stats from every profile
  appear together; sessions from a non-default profile carry a small badge (flyout, tab, head, status line). Every
  action on such a session (attach, resume, stop, respawn, rename, pin, chat send, SDK chat, the 셸 panel) runs with
  that profile's `CLAUDE_CONFIG_DIR`; when a `claude-<id>` launcher exists on PATH it is used for launches, so a
  launcher that prepares things (a local proxy, say) keeps working. 새 세션 gets 프로필 pills under 누구로 › Claude (hidden with one
  profile; a linked one is not among them — it has its own 누구로 card), 통계 a profile filter, and memory copy/create target a (profile, project) pair.
- **App themes (설정 button in the toolbar, or ⌘, → 앱 테마)** — 14 chrome themes with window-style preview
  swatches: 기본 그라파이트 (주황/파랑/초록), 모노크롬, Dracula, Nord, Tokyo Night, Catppuccin Mocha, Gruvbox, Rosé Pine,
  Solarized Dark, and light ones (라이트, Solarized Light, Catppuccin Latte). A theme sets ~12 base colours; buttons,
  hovers, selections and borders are derived with CSS color-mix. The 기본 terminal theme follows the app background.
- **Deleting sessions (right-click)** — a background session offers 세션 삭제 (removes the daemon's job; the transcript
  stays and the session reappears under 트랜스크립트만, resumable) and 완전 삭제 (job + transcript, gone for good); a
  transcript-only session offers 트랜스크립트 삭제. Running sessions are stopped first; interactive sessions open in
  another terminal cannot be deleted from here.
- **Terminal look (설정 › 화면)** — a theme gallery with preview swatches (Dracula, One Dark,
  Tokyo Night, Catppuccin, Nord, Gruvbox, Solarized, Flexoki, Kanagawa, Everforest, Night Owl, Rosé Pine, Cobalt2,
  Octocat, Hacker …) and a font picker: installed monospace families are detected (canvas width probe), any other
  family can be typed, plus size, and on macOS a 투명도 slider (30–100%) that makes the terminal and shell backgrounds
  see-through (the window is created transparent; text and the rest of the UI stay opaque). Applies live to every
  open terminal and shell; saved in localStorage.
  Terminals on screen are drawn with the GPU (`@xterm/addon-webgl`, about half the CPU); hidden ones give their graphics
  context back. 「터미널을 GPU로 그리기」 in the same settings turns it off.
- **셸 panel (bottom, VS Code style)** — a plain terminal (your login shell) started in the session's working folder,
  for commands you want to run next to the session without them entering the conversation (unlike `!cmd` in the
  prompt). Toggle with ⌃` (menu 탭 → 셸 패널), or the 셸 button at the right of the sub-tab row; it sits under
  whichever sub-tab is open, drag its top edge to resize (height remembered), and hiding keeps the shell running.
  One shell per session tab; `exit` or 닫기 ends it, 다시 열기 starts a fresh one. Open/closed state is remembered.
  A session working inside `<project>/.claude/worktrees/<name>` gets its shell at `<project>`; the 워크트리로 cd
  button in the bar jumps into the worktree and back.
- **Terminal tab and Claude Code's fullscreen renderer** — Claude Code (2.1.30x) always draws attached background
  sessions with its fullscreen renderer (alternate screen, in-app scrolling; the `tui` setting and
  `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN` do not apply to them). Wheel scrolling therefore scrolls the TUI, and after a
  wheel-up its auto-follow pauses. The app sends the TUI's `scroll:bottom` key (Ctrl+End) ahead of the first keystroke
  after a wheel-up, so typing, ↑ for history or Enter lands back at the prompt like a classic terminal. The TUI's own
  "Jump to bottom" button is clickable too.
- **Terminal tab, live-log mode** — when there is no TUI to attach to (an SDK chat owned by this app, or an
  interactive session open in another terminal) the terminal shows a read-only live log instead: the last
  40 turns rendered terminal-style (❯ prompt, ● reply, ⚙ tool, ↳ result, ✱ 완료), then the transcript tail
  as it grows. Attaching (background sessions) resets the terminal and takes over.
- **여기서 이어서 · 터미널 세션 끝내기** — a session running in some terminal (this PC's or a 원격 PC's) can be taken over:
  the live-log bar, the 대화 tab's hint and the right-click menu offer 「여기서 이어서」, which ends that terminal's Claude
  (`data.endSession`: SIGTERM to the pid in `<profile>/sessions/<pid>.json`, only while that file names this session as
  interactive and the process start time matches its `procStart`, UTC; waits until it is gone) and opens the same conversation
  again with `--bg --resume`, attached here (`resumeHere`, shared with the 챗 → 터미널 hand-off). 「터미널 세션 끝내기」 only
  ends it. A confirm first, with a warning while it is working (that turn's progress is lost).
  A conversation resumed in CCM's own terminal tab runs Claude in that tab's pty (`t.direct`: a local `--resume` or a new
  session), so its bar button reads 「끝내기」, not 떼기; 「백그라운드로」 (bar and right-click: 백그라운드로 옮기기) does the same
  takeover for it, so it outlives CCM and takes ccm-send messages by attach.
- **대화 (transcript viewer)** — a session's conversation without attaching: user / Claude text rendered as
  Markdown (`marked`, GFM tables, raw HTML escaped, only http/mailto links which open in the browser;
  `**bold**` also closes before Korean particles), the TUI's turn footer (✱ 완료 · 24.7s · 10:32, from
  `system/turn_duration`) and the ※ recap line (`system/away_summary`, consecutive repeats folded), tool calls
  (one line each), tool results (collapsed). Paged from the end (200 turns, "더 보기" prepends and keeps your
  place), in-conversation filter, subagent chatter skipped. The session flyout's search box filters rows as
  you type; Enter runs a full-text search over every transcript (grep narrows files, then parsed turns give
  role-aware snippets) and a hit opens that session at that turn.
- **나란히 보기** — 2 to 4 sessions' terminals at once (terminal sub-tab), in as many groups (묶음) as you like; a tab is in
  one group at most. Right-click a tab or session row → 나란히 보기 · 새 묶음 만들기 (지금 탭과) starts a group with the selected one;
  묶음에 추가 › picks a group (colour dot · n / 4) and appends up to four. A group is fixed and ordered; its tabs sit together
  as one outlined block in pane order (drag inside it to reorder the panes, drag another tab onto it — or onto a folded one — to add
  that one; its × ends the group and leaves the tabs). The group on screen (else the last one seen) is unfolded; the others fold to
  one chip (name · each window's status dot · 「입력」 / 「완료」; the chip's frame turns yellow while one waits for an answer,
  green when one finished unseen; its tooltip says which) — click it to see that group. With several groups each shows its name
  (묶음 N until renamed). Right-click a group's icon: 이 묶음 보기 · 이름 바꾸기 · 색 (the block, its panes' bands and border) ·
  묶음 풀기 (tabs stay) · 묶음 닫기 (closes its tabs). Each group remembers its own layout and sizes.
  A 원격 PC's pane keeps its place while that PC reconnects after a restart.
  Selecting a grouped tab (or clicking into a terminal) only moves the active pane — header, shell and browser follow it.
  Any other tab shows alone and the group returns when one of its tabs is selected. Drag a tab onto a
  terminal's left, right, top or bottom edge: the place it would take lights up, and dropping it there makes or joins the group
  (`src/renderer/splitlay.js`; the middle does nothing, a pane already in the group trades places). Layouts, also by the layout button
  (⌘⌥\): 2 = side by side or stacked; 3 = one tall (left or right) + two stacked; 4 = 2×2; 3 and 4 also all in columns or all in rows.
  Drag a border to resize (double-click evens it out; sizes are remembered). Per pane: ⇤ moves it to the first place, × takes it out.
  When the active pane has its 브라우저 open, the group slides into 브라우저 배치: that pane fills the left, the page the right
  (50%, 56% on a 16:10+ window; dragging the edge is remembered), the others fold to their heads below it (state, 「입력」,
  what they are doing) — click a head to go there. A pane without the browser slides the grid back.
  ⌘\\ (or ＋ 창 once a group exists) opens an empty pane with a picker — open tabs first, then other sessions, with a
  search box (Enter takes the first hit, Esc cancels); the chosen session fills that pane and becomes the active one.
  Each pane has its own shell under its terminal (the pane's shell icon, or ⌃` for the active pane; drag its top edge);
  the full-width bottom shell panel is for a single session.
  Shortcuts: ⌘\\ toggle, ⌘⌥← / ⌘⌥→ previous / next pane, ⌘⇧\\ active pane to first, ⌘⌥\\ layout. Remembered with the tabs.
- **설정** — 「⚙ 설정」 at the right of the toolbar (or ⌘,) opens one large window, pages grouped as 화면 (앱 테마 · 카드 스타일 ·
  터미널 테마 · 글꼴 · 투명도) · 알림 · CCMy (알림 · CCMy · 기억) · 연결 (원격 PC) · 앱 (단축키 · 정보 · 업데이트 · 기능).
  Changes apply and save at once. 통계 and 메모리 are the icons beside 폴더 트리.
- **첫 화면** — with no tab open: the sessions waiting for an answer, the working ones and the eight last touched (`homeView` in app.js).
- **설정** (⌘,) — `src/renderer/settings.js`: seven pages (화면 · 알림 · CCMy · 세션 · 연결 · 플러그인 · 앱), their tabs as pills, one
  setting a row, the long explanation behind 「?」. 세션, 원격 PC and 브라우저 로그인 show only with their 실험 기능 on. 「설정 찾기」 reads the
  rows off the tabs themselves, so a new `setRow` is found without a list to keep. `openLook(<tab id>)` opens a tab directly.
- **단축키 안내** — 설정 › 앱 › 단축키 (also 탭 menu) lists every shortcut; the list and the menu come from one table (`SHORTCUTS` in main.js).
- **작업 완료 알림** — a session that worked 10 s or longer and then stops fires a notification (not for the session on screen);
  설정 › 알림 turns it off. Needs-input notifications are separate and always on.
- **App update** — the header's version chip (click: check now; tooltip: 최신 · when it last asked · ⚠ why a check failed;
  `npm start` shows 「개발 빌드」 and never checks) and, when a newer GitHub release exists (checked 10 s after start, then
  every 3 h), a 「업데이트 vX」 button. Both open a dialog with 바뀐 점 first — the release body's sections for every version
  above this one — then 「지금 업데이트」 runs 내려받기 → 체크섬 확인 (the release's `<installer>.sha256`) → 앱 꺼내기 · 확인
  (same bundle ID, a signature that verifies) → 다시 열기 inside it. macOS downloads to a temp folder and swaps the bundle in
  place once the app quits (`src/update.js` `installMac`; if it hasn't quit in 60 s the swap is dropped). Windows (installed copy in a writable
  folder) downloads the Setup exe and, once the app quits, runs it silently (`installWin`: `/S --force-run`, which relaunches).
  Elsewhere the installer goes to ~/Downloads and is opened. `npm run release` writes the body from commit subjects
  (`scripts/release-notes.js`: 새 기능 · 고친 점 · 그 밖의 변경, the last 5 versions) and uploads a `.sha256` per installer.
  Then `dist/` keeps the installers of the newest 3 versions (`scripts/prune-dist.js`; only released ones are removed).
  The Windows Setup exe (+ `.sha256`) is attached by CI (`.github/workflows/release-windows.yml`) when a release is published, or by
  hand with a `tag` to backfill; a local Windows `npm run release` would mint a different version.
- **Weekly release** — since v0.2.20 one release a week, Friday 18:00; in between, work is only pushed to dev (a bug fix may go out at once).
  `scripts/weekly-release.sh`, run by a launchd agent on the Mac that holds the signing certificate (`~/Library/LaunchAgents/com.ccm.weekly-release.plist`,
  `StartCalendarInterval` Weekday 5 · Hour 18, log `~/Library/Logs/ccm-weekly-release.log`), skips a week with no commit since the last tag;
  otherwise it starts a background Claude session 「주간 릴리즈 MM-DD」 with `scripts/weekly-release.md`: tests, a DEV start, the notes
  draft — then it asks, and releases only after the user answers in that session.
- **목록 새로고침** — file changes call `refreshSessions` (app.js): changes during a read make one more read, and nothing is redrawn when
  the list and what is on screen are the same (a minute's tick moves 「5분 전」). Endless animations run in `steps()`, about 30 a second,
  and move by transform only: each frame redraws the whole window.
- **화면 다시 열기** — a window process that dies (`render-process-gone`) is loaded again, once a minute at most; background sessions are the
  daemon's and stay, a CLI running inside a tab ends as on a reload.
- **성능 기록** (`src/perflog.js`) — CCM's own memory and CPU, a line every 10 minutes in `<userData>/perf.jsonl` (version, minutes
  up, tabs · terminals · browser pages open, MB and CPU % (100 = one core) of the window · main · GPU · page processes; no names; newest ~2 weeks,
  this PC only). The window past 2 GB: one notification per run suggests a restart.
- **CCMy** — a floating agent in the corner (`src/ccmy.js`, Agent SDK, haiku, not saved as a session). 대화: ask about
  sessions or tell it what a session should do; its only tools are list sessions, read a session's recent turns, open a
  session, and type into a running background session — the last one only after a 보내기 click on the confirm card. A
  needs-input / finished alert is handed to it, so it reads the session and briefs (one-line peek beside the bubble; the
  panel opens on a click only). A question of its own with two to four answers comes as buttons (`[[선택: …]]` at the end of
  the reply, one marked 추천; a click says that answer, typing one still works). The cards for a new or resumed session
  offer 시작만 (a tab only) and 시작하고 열기 (goes to it, unless the user typed or moved to another tab or screen meanwhile);
  once done they keep 세션 열기 · 엿보기. ⤢ in the head makes the panel large (kept). Its face (설정 › CCMy › 캐릭터: 씨미 by default, 미엘 · 보라 · 설이 · 비니 · 포모 · 타니) follows the sessions: resting, working, an answer needed, done (`ccmyMood`; `ccmy-faces/<id>-*.png`).
  Its box starts as one line and grows as the words need more (`pickFlow`, the same in CCMy 모드's 새 일, sessions and 토론); `@` picks the session they are for (its id goes along), quick questions
  sit over the box with how many sessions wait or have finished, and a draft is kept across a restart (not its pictures).
  The list icon in the head, or the strip under it (답을 기다리는 세션 N개, shown only while something waits or has just finished), opens the session list. Answers are plain text; only what needs a reply is a card. Drag to move; 설정 › CCMy hides it or turns the briefing off.
- **Without Claude Code** — CCM starts, but only a linked CLI or Codex · agy can run. The account button says 「Claude Code 설치 필요」, 설정 › AI
  연결 says so on Claude's row, and starting a Claude session or writing to CCMy asks 「설치하기」 (`needClaude` in app.js; what was typed stays);
  each opens 처음 설정 › 준비 확인 with the install button (macOS) or the guide's link (Windows).
- **처음 설정** (`src/renderer/onboard.js`) — on a new install (no saved look yet), once: Command 모드 or CCMy 모드 (below), CCMy's character, a theme, and
  whether Claude Code is installed and signed in — with 「설치」 and 「로그인」 buttons there (`src/setup.js`, macOS · Linux): Anthropic's own
  installer after a yes, and `claude auth login` in a hidden pty, which opens the user's browser; CCM waits, offers the address and takes the
  code the browser may show, and never sees a password or token. A login that ends within a week gets 「다시 로그인」; the account button's
  「로그인 필요」 opens this step. Closing it halfway by quitting shows it again; 설정 › 앱 › 버전 opens it any time.
- **CCMy 모드의 진행 표시** (`src/renderer/only.js`) — over the progress line of a session's conversation: 할 일 (`onlyTodo`), the session's own plan
  as its TaskCreate · TaskUpdate (older: TodoWrite) calls leave it (`data.js` keeps it while reading the transcript and `transcript()` returns
  `todo`), shown while it works or something is left, folded to one line on a click; and at the right of the line the page its ccm-browser
  works on (`onlyThumb`): `browserctl.js thumb` captures it after a command (PNG, 720 px wide, at most one every 1.5 s, in memory only) and sends
  `browser:thumb` — hovered or focused it shows large with its address and the last three things done, pressed it opens the browser pane.
  Under the box: the folder, 로컬 or the PC, the branch (`onlyAt`).
- **브라우저 칸에 표시하기** (`src/renderer/mark.js`) — the pen button of the pane's bar puts a layer over the page (the page gets no pointer
  and Claude's ccm-browser waits): 펜 · 네모 · 글씨, four colours, ⌘Z. 「대화에 추가」 paints the marks on a capture of the page and gives it to
  the session the pane belongs to — in CCMy 모드 a picture in its box, otherwise a 「표시한 화면」 item of the pane's 선택 목록 (file path, the
  words written, and a line saying the user marked it), which goes with the next message like a picked element.
- **토론** (`src/room.js`, `src/renderer/room.js`, CCMy 모드) — several models discuss one topic in one conversation, each in a role (PM · 기획자 ·
  개발자 · 검토자 · 참가자), without sessions: at its turn a model is called once with the talk so far — Claude through the Agent SDK
  (no transcript kept), Codex by `codex exec --ephemeral -s read-only`, agy by `agy -p` — and its answer joins the room
  (`<userData>/rooms/<id>.json`). The first round is answered alone and at once, later rounds in turn; the PM reads everyone and ends with
  「정리:」; three rounds at most by itself, 「한 바퀴 더」 · 「멈춤」 · the user's own words at any time. The talk is read-only — with a folder Claude
  gets Read · Grep · Glob and Codex its read-only sandbox, agy only the text. A participant that cannot answer (no login, no such model)
  says so and is left out of that run.
  구현 (stage 2): one role may be given 「파일 수정」 (one at most, never agy, never the home folder). When the talk stops the room asks
  「구현을 시작할까요?」; only after 「시작」 does that one participant edit, inside the room's folder — Codex in `-s workspace-write`, Claude with
  Edit · Write and Bash only inside the SDK sandbox (`permissionMode: acceptEdits`). What changed since the start (`git stash create` as the
  base in a repository, file dates elsewhere) goes under its answer and, as text, to the 검토자 and the PM, who sends it back or ends with 「정리:」.
  문서 (stage 3): roles 리서처 (a Claude one may search the web, read-only) · 분석가 · 작성자 and a 「문서 팀」 preset beside 「개발 팀」. Several
  roles may hold 「파일 수정」: they build one after another in the team's order, never at once. A Claude writer runs with the user's plugins
  and skills loaded and the Skill tool, and is told this PC's document skills (`docSkills`: installed plugins' and the user's own, by name —
  a company's quantum-docx · quantum-pptx before the generic ones); the setup screen lists them and points to 설정 › 플러그인 when there is
  none. The files a build made are listed under its answer, each with 「열기」 (its own app, only inside the room's folder).
- **문서 보기** (`src/mdview.js`, `src/renderer/mdview.js`) — a `.md` opens in the browser pane as a page: 목차, tables, check lists, 문서 / 원문, in the
  app's colours. From 「문서 보기」 on the result card (CCMy 모드), 「문서로 보기」 in the 폴더 트리 menu, or a session's ccm-show. Select a phrase and
  a box comes up under it (더 짧게 · 쉽게 · 표로 · 질문하기 or own words): it goes straight to the pane's session as file · line · phrase, with the
  words to save the change (or, for a question, not to). Every block carries its line (`data-l`); the file is watched and the page redrawn in
  place, what changed lit for a moment. The page runs no script (CSP), raw HTML is cut to plain formatting, and only pages made here take
  part (`md:info`). A document from another PC is a copy: it can be asked about, but does not follow the file. A background session in a git
  repository edits in a worktree of its own, so its change shows in that copy, not in the original.
- **도표** (`src/mdview.js`, `src/renderer/mdview.js`, `DIAGRAM` in `src/ccmshow.js`) — a diagram is an SVG file whose shapes carry `data-id`, drawn by
  the session as the ccm-show skill's `diagram.md` says (rules · five styles). It opens in the browser pane: press a shape to ask for a change or to
  change its words by hand (written straight to the file), 「스타일」 for another look, 「그림 복사」 · 「PNG로 저장」 to share. 「도표 만들기」 under the box
  of 새 일 (CCMy 모드) starts one. Needs 브라우저 조작. A diagram from a remote PC is a copy: its session is asked to show it again.
- **답변의 명령 실행** (`src/renderer/runcmd.js`) — a code block marked as a shell's in an answer (CCMy 모드's session chat, CCMy) has 「실행」: a card with
  the whole command, folder and PC, then its own terminal inside the answer (the user's login shell, in the session's folder and on its PC; several
  lines stop at the first that fails). Every run asks again; deleting, force-push, sudo and the like are warned about in red (known words only).
  What it printed reaches the AI only through 「결과 전달」, shown first for editing. The AI cannot start one. Quitting CCM ends it. Not on Windows yet.
- **포크** (`data.forkSession`, `src/renderer/transcript.js`) — 「포크」 under an answer (대화 tab, CCMy 모드) or a session's right-click
  menu: the conversation up to that answer (from the menu: all of it) copied to a new idle session, `<name> (fork)`, listed under its source.
  In the same folder, or in its own git worktree (`.claude/worktrees/fork-<id>`, from the last commit). Only Claude sessions of this PC's
  default profile. Its tab stands beside its source's
  (never folded into it) and reads 「포크」 · 「포크 2」 while it is there with the name it was given (`forkLabels`), its full name anywhere else.
  Right-click › 「새 세션으로 독립…」 asks for a name and drops the fork record (`session:unfork`): the conversation and folder stay, the tie to the source goes.
  A fork is not a 하위 세션: its source cannot stop, close or archive it (`forks.json`, apart from ccm-send's records).
- **CCMy 모드** (`src/renderer/only.js`) — the window icon in CCMy's head, or the command palette: the same window with CCM's
  own screens covered (kept alive underneath, so terminals and polling go on); kept over a restart, 「Command 모드」 goes back. Left:
  the sessions as a work list. Right: 새 일 (pick a folder and it starts a session with that text; otherwise CCMy picks and asks),
  the conversation with CCMy, or one session's conversation, where typed text goes to that session as it is (a stopped one is
  switched on first). Every row shows which AI it is (its logo) and, for a 원격 PC, the PC's name; with 원격 PCs the list can be
  narrowed to one. The boxes (`src/renderer/pick.js`, CCMy's own panel too) have 모델 · 생각 깊이 · 권한: for 새 일 they are the
  options of the 새 세션 dialog, and the folder may be one on a 원격 PC; for a session they are written into its respawn flags and
  applied by a respawn with the next message (`data.sessionOpts`; not `/model`, which would change the user's default); for CCMy
  its model, which starts the conversation over. A leading / lists the skills there (`only:skills`). CCMy sees attached pictures
  and gets their paths to hand on. A permission or choice menu is a card: 이번만 허용 · 거절 · the choices, sent only while that very menu is
  still up (`only:key`); a command too long to show whole can only be allowed in CCM. Text is never typed under an open menu.
  When the last answer asks something, up to three replies over the box, sent with one click (`src/replies.js`): 「…할까요?」 by rule,
  other questions by a one-shot haiku (once per question), none for deleting or resetting. While a session works, the line over the
  box says what it is doing (the Bash description, the file it reads or edits) and for how long.
  중지 (Esc) before any answer: Claude Code puts the text back in its input box, so it is cleared there.
  Under the last answer, a result card: files changed (`data.repoDiff`: git, not the tool log, since sessions also edit with shell
  commands; commits made between the request and the answer + what lies uncommitted and was touched since; nothing in a folder
  without git), the last test run (`data.testSum`: counted only when the output has a known shape: node, jest/vitest, pytest, cargo,
  go), and a localhost address in the answer or a page already in the session's browser pane. They open on the right; the preview is
  the usual browser pane. 「커밋해 달라고 하기」 only sends that sentence. Pictures (paste, drop, 사진) go as file paths (`saveImage`).
- **CCMy 도구 (추가)** — `check_repo`: read-only git facts of a session's folder (branch, uncommitted files, change
  size, last commits, one file's diff), so a session's "done" is checked rather than believed. `start_session` /
  `resume_session` / `stop_session`: each waits for a click on its card, chat conversation only; a new session takes the
  options last used in the new-session dialog, a stopped background job restarts in place (respawn). `start_session`'s folder
  may be new (`folderFor`): a bare name goes right under the first workspace root, a new absolute path only inside the home
  folder with its parent there; the card says 새로 만듦, and it is made on the click. The card (`plancard.js`, shared with 업무 등록 below) asks ① 모델 (for this session only)
  ② 이름 · 폴더 ③ 할 일, all editable: the task text carries no name or path, CCM attaches the final ones under it when it starts (`ccmy.js` startPlan · withInfo), so
  changing the folder cannot contradict the text; a leftover old folder name in the text is pointed out with a button that swaps it (`pcSwap`).
  A new app with no name yet: CCMy passes `names` (up to ten candidates, those already taken dropped by `freeNames`) and both cards start with 「이름부터 정해 주세요」 (`pcNames`): pick one, type one (its folder name is romanized),
  or 「나중에 정하기」 for the working name; nothing can be made before that. A folder Claude Code does not trust yet but
  trusts one above (the workspace) starts as a CCM tab whose trust question CCM answers (`tabSession`, trustGate's rule). With 업무 건 on, only company work (고객 ·
  협력사 · 제품) goes through `register_work` into `biz/`; a personal project, study or experiment starts as a plain folder.
  `discard_session` undoes a start that went wrong: only while the session's folder holds no file (empty subfolders and a
  `git init` with no commit are what CCM made; `firstFile`) and it is not working, no other session uses the folder, and it
  is not home or the workspace root. The card lists what goes: the session (stopped, `rm`, transcript, tab), the folder,
  and for an 업무 건 its WORKMAP.md row and empty `sandbox/` code folder (a clone stays; a row with 하위 건 is refused). A
  folder that got a file after the card is left, and then the row stays too. The 업무 건 view's detail panel has 「삭제…」
  for an item with no session: the same check (`workmap.unplan` · `unregister`; any file in its 문서 or `sandbox/` folder
  refuses it), a dialog listing what goes, and the plan is made again on the click.
- **CCMy 감시** — no model call (설정 › 알림): a session that reads as working but wrote nothing for 15 min rings once
  (and is briefed like any alert), 5 h / 7 d usage at 90 % rings once per window; at 95 % of the 5 h window
  맡겨 두기 rests until the reset (or wraps up, as chosen) and 조율 stops. `usage` tool for "사용량 얼마나 남았어".
- **맡겨 두기** — `src/away.js` · `renderer/away.js` (실험 기능 `away`; tab menu, or CCMy: 「3시간 동안 맡아 줘」 opens the window filled in; otherwise it
  starts with a general goal, `AW_GOAL`, or the session's last one). One
  running background session (one running in a CCM tab is moved to the background at the start) repeats 검토 → 개선 → 시험 for a set time; no extra model call. Each reply ends with a
  `[회차 보고]` block; when the session stops CCM records the round and types the next one with the time left. Whether tests ran is
  read from the transcript (`data.js` `TEST_CMD`), not from the report: none found → 「시험 기록 없음」 and the next round tests
  first. Ends after two rounds with nothing to fix or in the last 15 minutes: one wrap-up turn, then
  the report. Sub-sessions within the chosen number start without the 편성표; an untrusted folder or Fable is kept there
  for the user. 참고할 것: skills of this PC and other source folders (read only, told so). Text is never typed into a
  permission or choice menu: it is reported and waited for. "No push · deploy · delete" is an instruction, not a block: at the
  end git is read and commits, pushes and changed reference folders are shown. Kept in `away.json` across restarts; system sleep is
  held off while one runs (a closed lid still sleeps).
  At 95 % of the 5 h window (99 % of the week), or when Claude Code says the limit is hit, it rests instead: nothing is sent until
  the reset, the end moves back by as long as it rested, then it goes on (a reset more than 6 h away, or 「정리하고 끝내기」
  chosen: wrap up). With no known reset it tries every 30 min, at most 12 times; a lost login rests the same way; a Claude API error is
  tried again after a minute, then every 5 min, for an hour. A linked account
  (no background service) stays in its tab: typed into only while the input box is empty, and it ends with the tab. With 폰 원격 on,
  the rest, a stop for an answer and the final report (`brief`, secrets masked) also go to the phone as alerts.
- **CCMy 연결 · 유지 · 자리 비움** — `when_done` (card) + `relay`: "when A finishes, give B this"; the agent reads A and
  sends the instruction plus A's result to B without asking again (one shot, 24 h; words from the forbidden list that
  were not in the approved instruction go back to a confirm card). `send_to_session` takes `also` for several sessions
  on one card. 연결 and 협업 are kept in localStorage `ccmyState` and picked up after a restart. Handoff memo:
  the journal call also writes 한 일 / 남은 일 / 막힌 점 to `handoff/<folder>.md` (last 5), appended to the first
  prompt of a session CCMy starts there. 설정 › 알림 › 자리 비움 알림: alerts as `{ text }` to a webhook, only after N
  idle minutes (`powerMonitor`); session name only unless the body option is on.
- **CCMy 협업** — `link_sessions` (card): two background sessions that develop together. A session ends a reply with
  `@@협업 요청|알림|참고|완료 … @@끝`; when it stops the app reads the block from its transcript, appends it to
  `~/.claude/ccmy/links/<id>.md` and types it into the partner once that one is idle (`src/ccmylink.js`, no model in
  between). 10 deliveries / 4 h by default, ends when both said 완료; kept across restarts. A file both sessions write
  was tried first and dropped: a background session edits inside its own git worktree.
- **CCMy 다듬기** — session cards redraw only when they change and keep their scroll; the thread follows the bottom only
  while the user is there and is kept across restarts (`ccmyMsgs`, screen only); alerts within 2.5 s get one chime and one
  briefing, and briefings run in their own conversation (`event`, restarted every 8) with the last few handed to the
  chat; usage past its reset time neither warns nor stops 조율; `list_tasks` / `end_task` switch 맡겨 두기 ·
  연결 · 협업 off by voice; restored 연결 · 조율 wait a minute before acting; one journal line per piece of work
  (10 min merge); phone commands (`src/remote.js`) are refused when they touch the forbidden list.
- **CCMy 조율 협업** — `coordinate_sessions` (card): a link with `lead: true`. The two sessions do not talk to each
  other; a coordinator conversation (`lead`, its own model: 설정 › CCMy › 조율 모델) is called whenever one of them stops, reads
  both (`read_session`, `check_repo`) and gives the next piece of work with `direct` — no confirmation, within a
  directive count (12), a time limit, the usage limit, only to a running idle session, never on the forbidden list —
  or hands over with `lead_ask`, or ends with `lead_done`. Every directive and its reason goes into the link record.
  The forbidden-word check (조율 · 연결, `forbidden`) skips a word under a "not" — 「머지 · 푸시는 하지 마세요」 stalled the
  first run, and sessions that end every reply 「푸시는 하지 않았습니다」 made it refuse every time — only that span:
  「배포는 안 했습니다. 배포할까요?」 still stops. Every automatic send carries `SAFE_NOTE` (don't merge · push · deploy · delete,
  ask instead), so a bare 「진행할까요?」 that meant such work comes back as a plain question. A `lead_ask` question also goes to the chat's 최근 알림, so the
  user answers in the chat and it goes on to the session with a 보내기 card; once that session stops the coordinator looks again.
- **기능 · 실험 기능** (설정 › 앱 › 기능) — `src/lab.js`: features that ship but stay off, kept per computer in `<userData>/lab.json`.
  Off means absent: the tools are not registered and the prompt does not mention them. Switched there without a code (`OPEN`):
  스킬 보관함 (`skills`), CCMy 조율 협업 (`lead`), 업무 건 (`workmap`) — their old codes no longer work. Still behind a code
  (실험 기능; only the code's SHA-256 is in the source): 원격 PC (`remote`), 협업 모드 (`team`), 브라우저 조작 (`browser`),
  맡겨 두기 (`away`; switched off, what was already handed over still runs to its end).
  Switching one either way starts CCMy's conversations over (their tool lists follow).
- **업무 건** (설정 › 앱 › 기능 `workmap`, 워크스페이스 › 업무 건 / 폴더) — `<첫 루트>/WORKMAP.md` as cards: each table row is one work item,
  its 문서 folder (`biz/<구분>/<건>`) and sources (remote paths; local by rule at `repos/<remote path>`, `group/*` = that group;
  a clone that was in the workspace before the rule — outside `repos`, `biz` and dot folders, three levels deep — is found by its
  origin and joined too, left out of the `repos/` checks),
  joined with the sessions that started in those folders (deepest folder wins, as in the folder view). The file stays the
  one source of truth (the workmap skill and Claude sessions edit it too): `src/workmap.js` reads it and runs the same seven
  checks as the skill's check.py — 문서 매핑 없음 · 문서 폴더 없음 · 문서 폴더 안 저장소 · 원격 없음 · 경로 ≠ 원격 · 소스 매핑 없음 ·
  clone 없음 (origins read from `.git/config`, normalised to host/path with any credentials dropped). A card opens a panel
  with its sessions, repos, folders and problems, and starts a session in the 문서 folder with the sources added
  (`--add-dir`, 백그라운드 · a linked profile; an added folder Claude Code does not trust yet is offered to be left out), in the
  documents only, or in the sources. No WORKMAP.md: a card explains it and creates one in the same format (the four
  category tables, 소스만 있는 것, 예외), writing in any `biz/<구분>/<건>` folders already there (and the workspace folder itself
  if it does not exist yet); it never overwrites.
  CCMy registers new work from a sentence ("…회의 및 시연을 준비할 거다. 폴더 만들고 세션 시작하자"): `read_workmap`, then
  `register_work` — a sub-item under a matching row (its folder inside that row's 문서 folder, its row right after it) or a
  new item (`biz/<구분>/<folder>`, at the end of that table), subfolders CCMy picks for the job, an optional code folder
  (`clone` into `repos/<remote path>`, reused if already there with that origin or if a clone with that origin is elsewhere in the workspace · `local` = `sandbox/<folder>` with `git init`,
  noted in 비고) and an optional new session in the 문서 folder with the code folder added. The confirm card asks ① 모델 ② 어디에 ③ 할 일 and
  shows the lines attached to the first prompt (업무 · 작업 폴더 · 하위 폴더 · 코드 = `plan().info`). It lets the user choose 위치 (새 건 with its 구분 · 기존 건 아래 with the parent from a list · 개인 폴더 = `own`: a folder right under the
  workspace, not in WORKMAP.md), 코드 · names · the first prompt, or drop a subfolder; CCMy fills in its best guess instead of asking; every change is re-planned by `src/workmap.js` (an existing folder or item blocks the buttons), and what was changed
  goes back to CCMy as the user's choice. On an empty PC (no workspace folder, no WORKMAP.md) it does not stop: the card says
  which workspace it uses and that the folder and WORKMAP.md will be made, and they are made first, in the same format. Typing a message instead closes the card so CCMy re-plans from it, keeping what was already changed on the card (`talked`). Nothing is
  overwritten; after it runs, a result card links to the item in 업무 건, Finder, the new session — or, when Claude Code does not
  trust the folder yet, opens the new-session dialog there with the name and prompt filled in.
  The view's 「새 업무」 (and 「하위 건」 on a card, parent filled in) opens the same card empty in a dialog and runs the same code
  (`ccmy.registerWork`) without the model; an empty 할 일 makes no session.
- **스킬 보관함** (설정 › 앱 › 기능 `skills`, CCMy) — skills a session wrote straight into a skills folder have no other copy; CCMy
  shows where every skill sits and keeps those in the user's own git repo (private, e.g. `github.com/<me>/ccm-skills`).
  `src/skills.js` reads and writes the places of one PC — each Claude profile's `skills`, `~/.codex/skills`, agy's
  `skills` (when that CLI's folder exists) — and the 원격 PC's host.js runs the same file there (`skillScan` · `skillRead` ·
  `skillWrite` · `skillRemove`). A skill is a folder with `SKILL.md`, told apart as CCM's own (ccm-send · ccm-show ·
  ccm-browser), a link, inside a git repo, or plain; only plain ones are ever written or removed. `src/skillstore.js` clones
  the repo to `<userData>/skills` (`<userData>/skills.json` holds its address), one top folder per skill, fetching before it
  reads (30 s at most) and committing + pushing on every keep (a PC that pushed first: rebase, push again), so another PC's
  CCM joined to the same repo sees the same. CCMy: `list_skills` (per skill: kept or not, and per place 보관본과 같음 · 바뀜
  · 원본 없음 · 링크 · 저장소 있음 · CCM 스킬; a place not listed = not installed), and behind a confirm card `skill_store`
  (the repo), `keep_skill` (a place's copy → the repo, a new version over an old one), `install_skill` (repo → a place) and
  `remove_skill`. The card's plan is what runs: it carries the hash of what it saw, and a copy changed in between is left
  alone. Overwriting a copy that differs from the repo, or removing one the repo does not hold, is refused unless `force`
  (the user said to drop it). Plugins are not handled here: see 플러그인.
- **플러그인** (설정 › 플러그인) — the plugins of every marketplace registered in this PC's Claude Code, per profile:
  tabs 설치됨 (updates first, x.y.z → a.b.c) · 둘러보기 (search, categories from `marketplace.json`) · 마켓플레이스 (a field to add
  one). A row opens in place (full description, maker, versions, homepage); its ••• menu has 끄기/켜기 and 삭제 (asks first, keeps the
  plugin's data; `--scope user`, so a project's own install only shows). One a marketplace no longer lists still shows. `src/plugins.js`
  runs only `claude plugin …` (the same commands QuantumMate uses, so either side sees the other's installs): `marketplace update`
  before every check, install and update (a plugin added to a marketplace after it was registered is not found otherwise),
  then `install` / `update <name>@<marketplace>`. The newest version comes from the marketplace folder (`marketplace.json`,
  else each `plugin.json`); installed versions from `plugin list --json` (`@builtin` left out). Git runs with prompts off
  (`GIT_TERMINAL_PROMPT=0`, ssh `BatchMode`) and a time limit, so a private repo uses the PC's own credentials or fails with
  its reason. Names and addresses are checked and passed as arguments, never through a shell. Changes apply to Claude Code
  sessions started afterwards. Remote PCs are not covered yet.
- **협업 모드** (실험 기능 `team`, 새 세션 › 실행 방식) — a lead session that makes up to three member sessions next to it and
  directs them, each with its own persona and model. Every team session is a `claude --bg` with `--append-system-prompt`
  (team, role, persona, rules), `--model` and the `ccm` MCP server (`--mcp-config`, tools allowed by `--allowedTools mcp__ccm`):
  `src/teammcp.js`, copied to `<userData>` and run by the app binary as Node (`ELECTRON_RUN_AS_NODE`), forwards each call over
  a local socket (`<userData>/team.sock`) to `src/team.js`, which knows the caller by `CLAUDE_CODE_SESSION_ID`. Tools: `team`
  (members and states), `send` (typed into the other session as `[보낸이 → 받는이] …`), `read` (its recent turns), `wait`
  (until it finishes, is waiting on the user, or the minutes run out; then its last reply), and for the lead `add_member`
  (name, role, persona, task, model) and `remove_member`. No confirmations: the limits are the four panes, the team log
  (`<userData>/teams/<id>.md`, click 협업 on the block) and ending the team — × on the purple 「협업」 block (or the lead's
  pane) keeps every session and tab but its tools answer that the team is over. A team is shown as the 나란히 보기 group, lead
  first, panes headed with role and model; × on a member's pane takes it out of the team. Teams are kept in `<userData>/teams.json`.
- **브라우저 조작** (실험 기능 `browser`) — a session's Claude drives the 브라우저 pane beside it, like ego-browser drives a real
  browser: `ccm-browser open | snapshot | click N | type N text | key K | scroll | text | shot | console | js | back | forward |
  reload | wait | info`, and for tabs `tabs | tab N | tab new [url] | tab close N | tab N <command…> | split N M [row] | split off`
  (commands without a tab number work the toolbar's tab; a click that opens a tab says so). While on, every profile gets the skill `<profile>/skills/ccm-browser/` (SKILL.md + a wrapper that runs
  `src/ccmbrowser.js` with the app binary as Node); the command sends one request over the team socket, known by
  `CLAUDE_CODE_SESSION_ID`. `src/browserctl.js` asks the window for that session's webview (opened if needed; on screen only
  when that session is) and works it through the DevTools Protocol: `snapshot` numbers what can be pressed or typed into,
  clicks and keys are real input events, `shot` saves a PNG under `<userData>/shots`. Logins are the pane's own (`persist:browser`).
  No confirmations, but it shows: a cursor travels to what Claude presses (a slow halo, a double ripple as it clicks, a bubble with
  the user's CCMy character saying what it does), a light runs round the page's edge (strong outside, fading inward, so text stays readable) while Claude has control, and a bar at the bottom carries 직접 하기 (Claude's commands
  wait until 「Claude 에게 돌려주기」) and 멈추기 (they refuse until 다시 허용); a tab being driven shows 「▸ 브라우저」. While the
  net shows the page is locked to the user (a clear layer takes the mouse, the page loses key focus) so the two don't act at once;
  a click on it is 직접 하기. Claude's input goes to the page through the protocol, past the layer.
  Off screen there is no cursor and no wait. All of it fades 15 s after the last command.
  A pane off screen keeps a 1100×800 viewport (closed panes have no width rather than `display:none`), and one Claude has
  driven is still drawn, transparent, so screenshots work there too. The DEV app installs `ccm-browser-dev` instead.
  **브라우저 계정** (`src/vault.js`, 설정 › 연결 › 브라우저 로그인) — test accounts per site (origin, https or localhost) for `ccm-browser
  accounts [--json]` · `login [label or role]`: the app types the ID/password itself, the session sees the name, the role and
  the last login's outcome (and the ID only where the user ticked it). Passwords are encrypted with safeStorage. A name or role
  holding the account's password is refused on save; one saved before is marked in settings and hidden from sessions. `login`
  records its outcome on the account: still on the password form 6 s after submitting = 「거절된 듯」, so the next session does
  not try again. An account can list other sites whose login goes to its origin (SSO): `accounts` there shows it. Settings
  lists the sites on the left and the chosen one's accounts on the right: a status dot, role chip, 고치기 (name · role · note ·
  new password · 매번 묻기 · SSO sites · ID visible) with its own log, 복제 and 지우기 behind •••; 「이름 바꾸기」 gathers the accounts
  whose name or role holds the password (dots everywhere in settings, `leak` in the view), 「기록」 the log. The pane's 「저장할까요?」 is a card with a named box each and
  checks the name against the password as you type. **열쇠** in the pane's address row (https · localhost pages; green when the site has
  accounts): its card logs in with a click (`browserctl.userLogin`, the same filling as `login`, that exact origin only; a 「매번 묻기」
  account asks for Touch ID), adds an account, copies an ID, changes a password; a refused login opens 「바꾸고 로그인」. No password
  copy: any session can read the clipboard. The dialog a session's 「매번 묻기」 login opens has 「1시간 동안 묻지 않기」 (that session and
  account, in memory, dropped when the account is edited). **가져오기** (settings) reads a CSV export of Chrome · Edge · Firefox ·
  1Password … in the main process (`vault.openCsv` · `takeCsv`): the window sees addresses and IDs, nothing is ticked, new ones are
  named 「계정 N」 with the export's title in the note and always ask; then it offers to delete the file.
- **Codex · agy 에서 ccm-show · ccm-browser** — with the browser feature on, both skills are also written to `~/.codex/skills`
  and `~/.gemini/config/skills` (where ccm-send's Codex · agy copies live), each only on a PC that has that CLI: the commands
  name the session by `CODEX_THREAD_ID` (Codex) or `ANTIGRAVITY_ROOT_CONVERSATION_ID` · `ANTIGRAVITY_CONVERSATION_ID` (agy, a
  sub-agent's commands naming the top conversation) when there is no `CLAUDE_CODE_SESSION_ID` — the id the tab is listed under,
  so its own pane opens. No `open` guard there (no Claude settings.json); the SKILL.md says how to view a `shot` there and that
  inside the CLI's sandbox the socket is refused, so the command runs outside it (Codex: asks approval · agy: BypassSandbox) —
  the error says so too. The pane's bar and the 브라우저 button say 「Codex 가 조작 중」 · 「agy 가 조작 중」.
- **ccm-show** — a session shows a file it made (a mockup PNG, an HTML page) in the 브라우저 pane of the CCM the user is
  looking at, which may be on another PC where `open` shows nothing: `ccm-show <file> [files it uses…]` opens the first file in
  a new tab of that session's pane (a notification when the session is off screen; not the pane's remembered address).
  `src/ccmshow.js` asks every socket in `~/.ccm-host/show/`: `pc-<pid>.sock` from the host.js of each CCM connected over ssh
  (it sends the files up as `{ev:'show'}`; that CCM writes them under `<userData>/shown`, emptied at each start, keeping the
  paths relative to the first file so an HTML's images work), and `app-ccm-show.sock`, a link to this PC's team socket while
  협업 모드 or 브라우저 조작 is on (`browserctl.link`; the file opens where it is, 브라우저 조작 only). The skill `ccm-show` is written by both (DEV: `ccm-show-dev`); 20 MB per
  call; not on Windows. The same name shown again (the file made anew) reloads its tab instead of adding one.
  Shown only there: sessions kept also `open`-ing the mockup (a Preview or browser window more) despite the skill's text, so
  the skill comes with a PreToolUse hook (Bash) in the profile's `settings.json` (`ccmshow.guard`, script `open-guard` beside
  it): while a CCM listens in `~/.ccm-host/show/`, a command that `open`s a local PNG · JPG · GIF · WebP · SVG · HTML · PDF ·
  PPTX · DOCX · XLSX is stopped (exit 2) and Claude is told to use `ccm-show`. URLs and `open -R` pass; taking the skill away
  (브라우저 조작 off) takes the hook out too.
  Office documents (PPTX · DOCX · XLSX) open as a preview made by the viewing CCM (`browserctl.viewable`: macOS Quick Look,
  `qlmanage -p -o`, its HTML with images beside it, titled after the document, slides fit to the pane's width) — view only;
  so the session does not `open` PowerPoint · Word · Excel windows. Closer to Office: the shapes Quick Look draws as PDF
  images (blank in Chromium) are made PNG at 3x with `sips`; the fonts Office keeps inside its app (맑은 고딕, Calibri, Aptos …,
  listed in its `applicationfontmetadata.json`) are pointed at with `@font-face`; a filled box's outline takes its fill colour
  (Quick Look draws every one black). Still off: a shape from an earlier slide sometimes shows again on a later one (Quick Look). HWPX is not yet (a candidate: rhwp, Rust + WebAssembly).
- **ccm-send** — a session sends a message to another session this CCM shows, a 원격 PC's included (Claude Code's own
  session messaging sees only its own PC): `ccm-send list` · `ccm-send <name | short id | name@PC> <message>` (no message:
  stdin). `src/ccmsend.js` goes over the team socket (fn `msg`); main.js picks the session among this PC's and the 원격 PCs'
  (`ccmsend.resolve`: running sessions and stopped background ones, not the sender; a name shared by several asks for the short
  id; `list` adds what each is doing — 일하는 중 · 쉬는 중 · 답 기다림 — and background sessions stopped in the last 3 days as
  「꺼짐 · 보내면 다시 켜서 전함」: a message to one respawns it first, so a restart that took its worker no longer loses it;
  `ccm-send stop | close <session> [reason]` — only by the session that made it with `new` (CCM records who made what in
  `<userData>/ccmsend-owners.json`): stop is an Esc into it (background through attach, a CCM tab, a Codex · agy tab), close
  ends its process (`claude stop`, or the terminal's Claude by pid); no confirm, a Mac notification and a line in
  `ccmsend-stops.log`, and the next message to it says who stopped it and why. 안전장치 감시: every 10 s CCM reads on in the
  transcripts of this PC's sessions made by `new` — an assistant `stop_reason: "refusal"` (it stopped) tells the maker; a system
  `subtype: "model_refusal_fallback"` (it goes on, on a fallback model) is stopped on the spot (설정 › 세션, 기본 켬), the
  maker gets a `(알림)` and the Mac a notification; list shows 안전장치로 끊김 N번 · 모델 바뀜 · who stopped it.
  A session made by `new` is told apart from the user's own: its tab has a violet → teal line on top and a `↳`; in the session
  list it sits under its maker on a tree line (the maker shows `sub N`), or keeps its place with `↳` when the maker is not listed.
  탭 가족 (family.js · app.js tabFamilies): while the maker has a tab, the tabs of the sessions it made (grandchildren too) sit
  right after it and fold into it — their logos tucked in behind the maker's, each edged in its state's colour (작업 · 입력 · 완료 · 쉼;
  four, then +N). The family never unfolds into tabs: while one of them is on screen the maker's tab reads
  「maker › kid」 (that kid's logo and state in front, the maker's and the other kids' behind it; the maker's name goes back to the maker), and the 편대 cards below move
  between the kids. Tabs in a 나란히 보기 group stay out of families.
  편대 (squad.js): the maker's session view has a strip of cards above 터미널 · 대화 · 통계, one per session it made (in the order
  made, `madeAt`): its state, the model of its last answer, what it does or asks, the last message between the two (main.js sends each ccm-send message as
  `ccm:msg`; only those since the window opened), and 답하기 / 결과. Each card is its own container and drops time, 결과, the CLI
  badge, the last message and the button as it narrows; ▴ folds the strip to one line of dots. A card opens that session below
  and the strip stays (a made session's view shows its maker's strip, its card outlined, with 「↩ 맡긴 세션」 back). ⤢ opens 작업 무대: a lane per
  session it made, whose pixel character (drawn in squad.js, one per 편성표 role, `role` on the owner record; without a role, the CLI's
  shirt) walks to the place of its state — 지시 (쉼 · 꺼짐) → 작업 → 질문 → 회신 — with what it does and for how long above it. A letter
  crosses the lane for each message, the last six messages are listed below; a lane opens that session, Esc closes. CSS motion only,
  nothing runs while it is closed, and the endless part holds still while CCM is not in front.
  A card that is not working or asking has a bin (보관 · 삭제 = session and transcript, asked first); with two or more ended ones the
  strip has one for all of them. Codex · agy sessions are deleted by their own command
  (`codex delete`, `agy conversations clean`; `codex.js remove`; a linked AI has none, so its file is removed), never while running.
  `ccm-send new --solo` makes one outside the family from the start (no `(회신)` asked for).
  단독 세션으로 분리 (right-click on its tab, list row or card; `solo` in ccmsend-owners.json, IPC `ccmsend:solo`): the session leaves the
  family for a tab of its own right after it, is out of 자동 정리 and the safeguard reports, and its maker can no longer stop · close ·
  remove it (messages still pass). 「다시 묶기」 in the same menu puts it back. A running maker hears of both by (알림).
  보관 (sessions made by `new` only): `ccm-send remove <session> [reason]` by its maker, 「보관」 in its menu by the user, or 자동 정리 —
  every 10 min, a session that sent its maker a `(회신)` and then had no message in and no activity for 1 h (설정 › 세션: 끔 · 1 ·
  6 · 12 · 24 · 72; a day at least if the user talked to it or work it started still runs), skipping one that works, waits for an answer or is the tab on screen. A `(회신)` carries a line telling the maker to remove it now if nothing is left. One that rests or is off without a `(회신)` for
  as long is the maker's call (`sweepAsk`): a resting maker gets one (알림) listing them — remove, send on, or leave; a new instruction
  lets it be asked again — and with the maker off or gone it is archived the same way. It ends (Codex · agy with their tab), its
  tab closes (remove: even the one on screen), and it leaves the list, ccm-send list, 폰 원격 and CCMy (`archived` in
  ccmsend-owners.json, kept past the 14 days); the transcript stays. 세션 목록 › 보관함 lists them with 꺼내기 and 완전 삭제 (the
  user's only way to delete a transcript, as before); a message to one takes it out, wakes it and says who archived it) and puts
  `[sender (short id) → receiver] message` in: a background session through its attach, the way CCMy and 폰 원격 do; a terminal
  session (no attach) in its inbox `~/.ccm-host/inbox/<session id>/` on the PC it runs on (`ccmsend.post`, on a 원격 PC through
  host fn `inbox`). The skill also puts one hook under Stop and SessionStart in each profile's `settings.json` (`asyncRewake`,
  the rest of the file untouched, taken out again with the skill): from the session's start and after every turn it runs
  `ccm-inbox`, an sh loop that waits for that session's inbox and wakes it with the message (exit 2) — idle, or right after the
  turn it is in; it takes its empty inbox away when the session is gone. It runs only for terminal and background sessions
  (`"entrypoint":"cli"` in the session's pid file): `claude -p` and SDK sessions wait for their hooks and would hang. A session started before the hook gets it on restart
  (「여기서 이어서」 does that from CCM). The skill tells a session to answer a request with `ccm-send <sender> (회신) …`, and not to answer a `(회신)`.
  On Windows (`writeSkillWin`, 12/18) Claude Code runs its Bash tool and hooks in Git Bash, else in PowerShell (`gitBash` finds it
  as Claude Code does). With Git Bash the command stays the sh wrapper (bash passes each argument as it is); without, `ccm-send.cmd`,
  and the skill says to put `&` before it and send multi-line or `& | < > ^ %` text by stdin (cmd.exe reads the arguments again). The
  hook (`"shell": "bash"` or `"powershell"`) runs the node watcher instead (`ccm-send.js --inbox <profile>`, `inboxWait`): it
  finds the session's pid by its id in `<profile>/sessions/*.json` and checks it with `process.kill(pid, 0)`, as `$PPID` · `kill`
  do not reach Windows pids. Our entry is known by a `# ccm-inbox:<name>:` comment, since the exe path moves with updates. Codex
  and agy get the skill there too (`writeCliSkillsWin`, `.cmd`), but no hook: they receive in a CCM tab only.
  A Codex · agy outside this CCM's tabs gets its message in the inbox of the PC it runs on (`postCli`, over ssh `inboxCli`), only where
  that CLI has our hook; where nobody would read it the sender is told it was not sent.
  Every message but a `(회신)` also carries that line itself (`REPLY`), and the skill's description names receiving one: sessions
  that never loaded the skill wrote "(회신) …" as a plain answer, which reaches nobody.
  `ccm-send new <folder> <name> <first message>` starts a session for a job instead (the folder resolved on the sender's PC, which must
  exist): main.js calls `data.newSession` on the sender's PC and profile with the first message headed like any other, so the new
  session works in the background, gets a tab in that CCM beside the others (`ccmAddTab`: the screen stays where it is; before,
  it showed only in the list), takes further messages by name and answers with `(회신)` when done.
  Options before the folder: `--model <m>` (Claude `--model`, Codex `-m`, agy `--model`; a value only, never starting with
  `-`), and `--codex` / `--agy` for a job the user gives to Codex or Antigravity: those have no background sessions, so
  `newCliFromSession` asks the window's `ccmNewCli` for the same tab as the 새 세션 dialog's (`cliLocal`), added without
  taking the screen, its terminal started at once; the answer names the conversation (the codex · agy under that tab's pty,
  within 30 s; a folder the CLI does not trust yet waits on its question) by short id, which further messages use (the CLI
  names it itself). Only from a session on the PC whose CCM window it is. `--<id>` of a linked Claude profile (12/17): its 새 세션 tab
  (`claude-<id> --session-id <id given by main>`, no daemon) through the window's `ccmProfileTab`, recorded at once; it ends
  with CCM, and a message to it then opens the tab again with `--resume <id> -- <message>` (`wakes`: list shows it as 꺼짐 ·
  보내면 다시 켜서 전함). auto mode's server-side check does not pass such a gateway, so every command the session runs
  waits for the user's approval in its tab — except ccm-send itself: both opening and reopening pass `--allowedTools` with the
  skill's command (`ccm-send` and `ccm-send-dev`, quoted or not; `sendAllow`), so its `(회신)` goes on its own. Nothing else is
  allowed and no settings file is touched.
  편성 (`ccm-send plan`, 12/21): a session that would make two or more sub-sessions sends them at once — JSON on stdin
  (`{"why", "sessions": [{name, cli: claude·codex·agy·a linked profile's id, model, role, task, dir}]}`, 1–8 rows, `dir` required and resolved on its PC;
  `planCheck`). main.js `planFromSession` shows it in the window's 편성표 (squad.js `planOpen`, a Mac notification when the window is
  not in front) and answers at once, so nothing times out while the user is away. One row per session: 누구로 · 모델 · 이름 · 첫 지시 ·
  역할 (구현 · 검토 · 테스트 · 조사 · 문서: `PLAN_ROLES` puts that role's rule — 검토 · 조사 never edit files — before the task) ·
  폴더 · 「작업 폴더 따로」 (tells the session to work in its own git worktree); rows can be switched off or added, and two that would
  write in one folder get a warning. 「N개 시작」 runs every row through `sendFromSession` as if the maker had sent `new` (same checks,
  trust questions and tabs; a row the check refuses brings the table back with the error), then tells the maker by `(알림)` what was
  made — each answer with its short id — and what the user changed (`planDiff`). 「고쳐 달라고 하기」 sends the user's memo to the
  maker to plan again; 취소 tells it nothing was made; × leaves the plan waiting on that session's 「편성 확인 N」 button. That
  button (「편성」, above every session's terminal while ccm-send is on) otherwise asks the session for a plan: the user writes what
  to build and how to split it, and it is typed into the session (`planAsk`) with the steps — look first, send a plan, don't build it.
  The request window (`planAskOpen`) shows that parent as a card (`planLead`, also on top of the 편성표) and can hand it to another
  session of the same PC (sub-sessions are made where their parent is); opened on a sub-session it takes its maker. It closes only once
  sent, and the text is kept (`planDraft`). Then the button says 만드는 중 · 우편함에 넣음 · 편성 확인 N (`planWait`, a day at most).
  Plans not answered yet survive a restart (`<userData>/plans.json`, 7 days) on that button.
  모델 고르기 (12/22): when the user names no model, the skill has the asking session pick one by the work (haiku · sonnet · opus;
  Codex · agy · linked AIs stay on their default) and say why — `new --model X --why "…"`, `modelWhy` in a plan (shown as 추천 under
  the model until it is changed). No reason = the user's own choice, never touched. `ccmsend.pickModel` refuses fable from `new`
  (its weekly limit is separate: only through the 편성표) and, with 설정 › 세션 off, starts on the default instead.
  폴더 신뢰, Claude's own (12/31): `claude --bg` refuses a folder it does not trust (each repository is asked about once, a trusted folder above does not count; a worktree
  follows its repository: `data.untrusted`). The 편성표 names such folders and its button says 「신뢰하고 N개 시작」; `new` without a plan asks in a dialog (once per repository) and
  tells the maker by `(알림)`; a schedule asks when it is saved. After a yes `trustFolder` answers Claude Code's question in a terminal nobody sees and starts the session. A 원격 PC's folder: still opened there by hand.
  폴더 신뢰 (`--agy` · a linked profile, `trustGate`): both ask on a folder's first run (agy in a non-empty folder; Claude Code's
  default in a repository is 「No, exit」), and in a tab nobody watches the job just waited. Before starting: the tool trusts the
  folder (agy `trustedWorkspaces`, the profile's `.claude.json`) → go; Claude Code (default profile) trusts it or a folder above → go
  and answer the question; else a Mac notification and a dialog ask the user, the maker hears the outcome as an `(알림)` and its
  `new` returns at once. Answering reads the tab's screen (`ccmPtyScreen`) until 「Yes, I trust this folder…」 is the chosen line
  (`ccmsend.trustPick`, arrows to move there), then Enter — nothing is pressed otherwise; the tool records the trust itself. Codex (every tab, 12/28): in a folder
  Claude Code trusts, `codex.trustArgs` passes the trust for that run only (`-c projects=…`; its config.toml is not written, and an answer already there wins); elsewhere it asks in its tab. A 원격 PC's session's `new` reaches the CCM too:
  host.js passes up its folder and options (before, only `to` and `text` went, so the name was taken for a session to send to).
  The skill `ccm-send`
  (DEV: `ccm-send-dev`) is in every profile while the team socket is up (협업 모드 or 브라우저 조작). A 원격 PC's session sends
  too: host.js writes `ccm-send` there (`ccmsend.js pc`), which asks that PC's own CCM first (`~/.ccm-host/show/app-*.sock`),
  then the host of each connected CCM (`pc-*.sock`), one at a time — so a session made with `new` is recorded and shown on the PC it
  runs on, and when that CCM refuses a `new` no other PC makes it; the host passes it up as `{ev:'msg', id}` and the CCM answers with `msgDone(id, …)`.
  That PC's own CCM, starting with both features off, leaves a `ccm-send` / `ccm-show` the host wrote (`ccmsend.hostOwned`: the
  wrapper runs a file in `~/.ccm-host`); and while connected the host watches each profile's `skills` folder (`fs.watch`, no
  polling) and writes back whichever of the two goes missing (e.g. that CCM's own copy, removed when its features go off).
- **예약** (12/29, clock icon · CCMy 모드 「예약」): a Claude background session started at a set time on this PC (한 번 · 매일 · 평일 ·
  매주 · 매월). `src/schedule.js` checks, stores (`schedules.json` in userData), starts and watches it (a tick every 20 s, only while
  CCM is on; what was missed runs once at the next start); `renderer/schedwhen.js` works out the times for both sides,
  `renderer/sched.js` is the window (list · form · 실행 기록). 읽고 보고만 = `--permission-mode dontAsk --tools Read,Grep,Glob,WebSearch
  --strict-mcp-config`: no tool to write or run with, so the git state and the last 8 days' commits are put into the prompt.
  파일 수정 허용 = `acceptEdits`: other commands ask, and the run waits (답 기다림). Skipped while the last run still works (or, with
  file edits, waits) or over the usage limit; stopped after its time limit (`max`, 30 min – 8 h); off after 3 failures in a row.
  알아서 끝까지 = `auto` in the run's own worktree and branch (`makeTree`: `sched-<id>-<date>`, from the upstream of the folder's
  branch), told to test, commit and open one draft PR (`r.pr`). Merge, release, force push and a push to the base are denied by
  `--disallowedTools` as well (patterns on the command text, so not airtight). Before the next run `dropTree` removes a finished
  run's worktree only when nothing is changed and every commit is on a remote or another branch. The form's 정비 견본 (`SC_TPL`)
  fill in weekly maintenance goals with it. A finished run's process is
  stopped 5 minutes later unless its tab is open. Its sessions stay out of the session list (`s.sched`, `schedQuiet`) but are found by
  search. CCMy `schedule_task` makes one by its confirm card. DEV never starts one by itself. Claude's default profile only.
- **원격 PC** (실험 기능 `remote`, 설정 › 연결 › 원격 PC) — another PC's sessions in this app, running on that PC. `src/machines.js`
  keeps one ssh connection per registered PC (`<userData>/machines.json`: name + `user@host` or an ssh-config alias;
  BatchMode key auth, ControlMaster `~/.ssh/ccm-%C` shared with the terminals) and copies `src/data.js` + `src/ccmshow.js` + `src/host.js` to
  `~/.ccm-host/` there when they change (needs Node and Claude Code on that PC). `host.js` answers JSON lines on stdio with an
  allowlist of data.js calls (list, transcript, stats, pin, rename, delete, stop/rm/respawn, new, resume) and pushes
  `changed` / `append` events. Its sessions come back with profile `@name` (`@name/<profile>`) and data.js routes every call
  for such a profile or session there (`data.setRemote`); the terminal is `ssh -tt … claude attach`, a stopped session is
  respawned (or `--bg --resume`d) on that PC first. On macOS an ssh login cannot read the keychain, so a daemon started from
  ssh is logged out: host.js installs a LaunchAgent (`com.ccm.claude-daemon`, `claude daemon run` in the GUI session) and
  `launchctl kickstart`s it before new · resume · respawn, so sessions run on the subscription with gh working. A daemon an ssh
  `claude attach` already started (`origin: transient` in `claude daemon status`) is logged out too: the service takes over from it
  (Claude Code's own handover, sessions re-adopted), retried every 2 s for up to 10 s. The PC must
  have a user logged in (a locked screen is fine). Same network: `user@<name>.local`; elsewhere: the Tailscale address.
  A PC can have several addresses (`alts`, up to 5 in all; 「주소」 edits them, comma-separated; the name, so its sessions (`@name`)
  and tabs, stay): `connect` tries the one that worked last, then the others in order. The other PC's own Tailscale address is added
  once it has connected (`info.tailscale`). Every other address must show the first one's ssh host key (`HostKeyAlias`), so a
  different PC answering there is refused. 「Tailscale 에서 찾기」 lists the tailnet's Macs · Linux PCs (`tailscale status --json`,
  the installed app's CLI; nothing is bundled), and an unreachable PC's row says whether Tailscale sees it off or on (`why`).
  The page also checks this PC for being registered (Remote Login, node, claude, daemon service), shows its address and
  public key, and adds another PC's public key to `~/.ssh/authorized_keys`. Global stats, memory and the folder tree stay
  local; a folder the remote has not trusted must be opened there once.
  새 세션 with such a PC chosen (`renderer/pcdir.js`): the folder field belongs to one PC at a time (another PC → the project of the
  same name among its recent folders, else empty) and may be typed into; 「선택…」 lists that PC's recent folders and goes through its
  folders (`host.js` `dirs`: names only, no hidden ones). A folder it does not have stops the start with a message.
- **CCMy 기억** — plain files in `~/.claude/ccmy` (`src/ccmymem.js`), editable by hand and under 설정 › CCMy › 기억. `notes.md`:
  지침 CCMy follows after a restart, `# 전체` for everything and `# <folder>` for sessions in that folder;
  saved from the conversation only after a 저장 click, never from a 조율 decision, and they cannot lift
  the forbidden list. `journal/YYYY-MM-DD.md`: one line per finished piece of work (10 s or more; a one-shot haiku call
  summarises the last turns), which answers "어제 뭐 했지" / "이번 주 한 일".
- **폰 원격 (QuantumMate 모바일)** — 설정 › 연결 › 폰 (off by default, `src/remote.js`). Every 15 s the session list
  (name, folder name, state, question; no full paths) goes to the QuantumMate server (`POST {endpoint}/ccm/sync`, the same
  collect.json token as below) and instructions sent from the phone come back; they are typed only into running background
  sessions (like a chat-tab send), a macOS notification says so, and the result goes back on the next sync. Instructions
  older than 10 min are dropped by the server. 입력 대기 · 작업 완료 also go to `POST /ccm/alert` (the user's QuantumMate alerts).
  A session the phone can type into whose last reply ends with a question also carries that question's tail (`ask`: the
  closing paragraph plus an adjacent option list, at most 600 chars, secrets masked; read from the transcript's last 256 KB
  and cached by size/mtime) and its PR links (`prs`, https only), so the phone can offer 머지해 · 진행해 · 1번 buttons.
  Replies that are not questions are not uploaded. An alert syncs first, so the phone reads the fresh question.
  Besides the 15 s tick, a held request (`POST /ccm/wait`, up to 25 s) wakes the app as soon as the phone sends an
  instruction or opens a session, so those land in 1–2 s; a server without that route (404) is retried every 10 min.
  Menus (permission prompts, single-choice questions) are answered with keys, not text: Claude Code's permission menu
  defaults to "1. Yes", digits pick without Enter and Esc rejects, so typing text there would approve. A blocked
  session's pending tool call (the last tool_use with no result) goes up as `menu`; the phone sends `kind: key`
  (`1@<tool id>` / `esc@<tool id>`), pressed only while that same menu is up; approving a call that hits the forbidden
  list, "always allow" and plan approval stay on the Mac. Text sent to a session with a menu up is refused.
  The server takes this from one main PC only: any other CCM gets a 409 whose `error` is shown in 설정 › 연결 › 폰 (no
  notification); its 15 s tick goes on, so it joins by itself once it is the main PC. Sessions of a 원격 PC go up too, with that
  PC's name (`pc`); instructions, menus, 켜기 · 끄기 and the conversation go over to that PC, except to a Codex session there.
  A sub-session (`ccm-send new`) carries its maker's name (`madeBy`; null for a 단독 one) and the phone can put it away (`kind: archive`,
  the same as `ccm-send remove`, by 「폰」). Only what this CCM recorded: one made by the CCM of a 원격 PC goes up without `madeBy`.
  Pictures a session put up with ccm-show (`src/shown.js` keeps the last 20 per session in `userData/shown.json`, only those that
  opened) sit in the phone's conversation as `k: show` items (name and time, never the path; png · jpg · webp · gif). When the
  phone taps one, the sync answer's `files` asks for it and it goes up as raw bytes (`POST /ccm/file`), at most 900 KB: a larger
  PNG · JPEG is turned into a JPEG (quality first, then size); an unknown id, a deleted file or a large WebP · GIF gets a one-line `error`.
  Server side: quantum-mate `server/internal/api/ccm.go`.
- **사내 앱 사용 기록** — the packaged app posts `{ app: "claude-code-manager", version, minutes }` to the QuantumMate
  server (`{endpoint}/apps/usage`, bearer token from `~/Library/Application Support/ai.quantumcns.quantummate/collect.json`,
  written by the QuantumMate team app): 0 on start, 5 per five 1-minute ticks, the rest on quit. No file → nothing is
  sent; failures are dropped silently. 설정 › 앱 › 버전 shows what goes and whether it does. Spec: quantum-mate `docs/app-usage-client.md`.
- **Respawn after a Claude Code update** — the flyout's top bar shows the installed CLI version and how many
  running background sessions were started on an older build (from `~/.claude/sessions/*.json`); "모두 재시작"
  runs `claude respawn --all` after a confirm. A session's header shows its version badge (yellow when stale).
- **Session head** (title, badges, actions, status line) is collapsed to a thin strip under the tabs; hovering the strip slides it down over the pane (fade/slide animation, short open/close delays), so the terminal never reflows.
- **Tab strip**: open tabs, their order and the selected tab are remembered across restarts (only a first run with nothing saved opens every running session); each tab leads with its agent's logo (Claude · Codex · agy · a linked AI's), which is also its state: an arc runs round it while it works (dim and slow once the turn is over but background work it started — a background command, background agents — still runs), a yellow edge while it waits for an answer, a green edge when it finished and you have not looked yet, grey when it is off; drag a tab to reorder (⌘1–9 follow the new order; hold ⌘ — Ctrl elsewhere — for a moment to see each tab's number on the logo's corner); when tabs overflow, ‹ › arrows appear at both ends and the mouse wheel scrolls the strip sideways.
- **Shortcuts** (app menu "탭", so they work while the terminal has focus): ⌘1–9 / ⌘0 switch tabs (⌥digit
  too, fleet-style), ⌃Tab / ⌃⇧Tab next/previous, ⌘W closes the tab (never the window), ⌘N new session,
  ⌘K opens the session list with the search box focused, ⌘⇧1–4 switch 터미널 / 대화 / 통계 / 메모리, ⌃` toggles the shell panel.
  Windows variant: Ctrl+Shift+N / K / W new session / search / close tab, Ctrl+1–9 tabs, Ctrl+Alt+1–4 sub-views,
  Ctrl+Shift+C / V copy / paste in the terminal.
- **Needs-input alerts** — when a background session flips to blocked/`needs`, a macOS notification fires
  (click → that tab), the tab gets an 입력 badge until opened, and the Dock icon plus the 세션 icon show
  how many sessions are waiting. Sessions already waiting at launch are counted but not re-notified.
  A 원격 PC's session that starts waiting gets no tab here (count and notification only): that PC's own CCM opens it there,
  and a remote tab here would come back at every reconnect.
- **Tabs** — running sessions open as tabs at start; picking a session in the flyout adds a tab.
  Closing a tab only detaches. The tab body shows live status from `~/.claude/sessions` and
  `~/.claude/jobs`, token/tool/model stats scanned
  incrementally from the transcript JSONL, and an embedded terminal that runs
  `claude attach <id>` (live background session) or `claude --resume <id>` (stopped one).
- **메모리** — all `~/.claude/projects/*/memory/*.md` across projects, filter by project,
  jump to the session that wrote it, and copy a memory into another project
  (adds `copiedFrom:` to its frontmatter and a line to that project's `memory/MEMORY.md`). Edit (whole
  file, frontmatter included, ⌘S) and delete are in the detail header; both keep the `memory/MEMORY.md`
  index line in sync (rewritten only when name/description change, removed on delete). ＋ next to the project
  filter creates a new memory (project, slug, type, one-line description) with the same frontmatter Claude Code
  writes, adds the index line, and opens it in the editor.
- **AI 연결** (12/28) — `src/renderer/agents.js` is the one table of the AIs (name, card and tab texts, start · permission · resume
  arguments); the 새 세션 cards, badges, tab logos and terminal arguments come from it, and `data.js` `CLIS` holds their transcript
  readers (same functions each). `docs/ai-connection-standard.md` is what an AI has to provide; linked packages join the same table
  (`setAgents`). A 원격 PC's stopped Codex · agy · linked-CLI conversation resumes with that PC's own program.
- **새 세션** — 누구로 (cards: Claude · Codex · agy · linked AIs, the ones installed) → 실행 방식 (Claude only: 백그라운드 ·
  챗 · 협업; the others always run in a terminal tab, shown as a fixed 「터미널 탭」 with why) → folder · 프로필 · name →
  세부 설정 (folded each time, its one-line summary beside it) → first prompt; the header line and the start button say
  what will start. 백그라운드 is `claude --bg --name <name>` in a folder you pick, then attaches. Optional model (alias or full id,
  `[1m]` suffix for the 1M context), effort, permission mode and agent map 1:1 to the CLI flags; the last
  choices are remembered per machine (localStorage). Opened while looking at a linked profile's session, it starts on that card.
  If the folder is not trusted yet, `claude` is opened interactively in the embedded terminal instead.

## Browser pane (web development)

In a session tab, "브라우저" (right of the sub-tabs) opens a browser panel beside the terminal or chat: a
persistent `<webview>` (its own cookie store, URL remembered per project, draggable divider, devtools).
A sub-session (편대) whose own browser is closed keeps its maker's on screen (`brOn`, not in a 나란히 보기 group), marked 「↩ maker」 in
the toolbar; what is picked there goes to the session being looked at, and closing it closes the maker's.
작게 띄우기 (toolbar, per session, `b.mini`) turns the pane into a small card over the session: only scaled, so the page is not loaded or
laid out again and Claude's clicks and screenshots stay right. Click it to grow it back, drag it to move it; `ccm-browser reveal` grows it.
Tabs: up to 8 per session above the toolbar (＋, ×, middle-click); a link or `window.open` that opens a window opens a
tab instead (`main.js` turns the popup into `ccmBrowserPopup`), except a sized `window.open` (a sign-in popup: Google · Apple
on claude.ai): that one is a real popup window on the same cookie store, so it keeps `window.opener` and can hand the sign-in
back (as a tab it stopped blank at accounts.google.com/gsi/transform). 「⬓ 나란히 · 위아래」 / 「⬒ 좌우」 shows two tabs at once with
a grip between them, e.g. a sheet above and the page it should match below; the toolbar works the outlined half (click a
half to pick it), a tab from outside the pair takes that half, and the lit button again goes back to one. Each tab is a box
in `#br-views` holding its own webview, never moved; hidden ones keep 1100×800 like another session's. Only the toolbar's
tab's URL is remembered. 「− 100% +」 in the toolbar (also ⌘+ / ⌘− and 보기 › 실제 크기 when the page has focus) zooms the
toolbar's tab, each tab its own (`zoomTab`, kept across reloads); a slide preview zooms its slides itself (100% = fit to
the pane, the page's `ccmZoom`), any other page gets Chromium's page zoom. A trackpad pinch zooms on top (up to 4×,
`setVisualZoomLevelLimits`). Google's sign-in refuses embedded browsers ("브라우저 또는 앱이 안전하지 않을 수 있습니다"), so
pages that need a Google login open only if shared without one. "요소 선택" injects a picker into the page: hover highlights, click captures the element
and suppresses the page's own click (Shift+click keeps picking, Esc cancels). Each pick becomes a chip with
selector, text, size and whatever source hints the page carries (`data-v-inspector` / Vite & Vue inspector
attributes, React dev fiber component chain + `_debugSource`, Vue component chain). The chips are prepended
as a `[선택한 요소]` block to the next chat message, or pasted into the attached terminal (bracketed paste,
so it lands in the prompt without sending). `src/webview-preload.js` is the picker; it is unpacked from asar.
Each pick also saves a cropped screenshot (📷 saves the whole page) under the app's `shots/` folder and puts
the path in the block, so Claude can Read the image from either chat or terminal. Console errors/warnings
are collected per session (toolbar badge) and attached as a block on click. "소스 열기" on a chip opens the
hinted file at its line via the VS Code CLI (`code -g`), falling back to the default app. Load failures show
an inline error with a hint; certificate errors can be allowed per host for internal sites.

## SDK chat (stage 5)

In the 대화 tab, a session that is not running (transcript-only, or a stopped background session) gets a
composer: Enter sends, Shift+Enter breaks a line, 중단 interrupts the turn. Assistant text streams into the
last turn, tool calls and results render like the transcript viewer, and the transcript on disk is reloaded
after each turn. Tool permissions show a card (허용 / 이 세션에서 항상 허용 / 거부); Claude's questions
show their options as buttons (multi-select and free text supported). A pending card on a non-active tab
adds the 입력 badge and a notification. Closing the tab ends the chat process; the transcript remains and
can be resumed in the terminal or by sending another message. 새 세션 → 실행 방식 "챗" opens a placeholder
tab in the chosen folder (model / effort / permission / agent apply, name becomes the session title); the
first message creates the session and the tab takes the real session id. Print-mode sessions do not need
the folder to be trusted first.

While a turn runs, an activity row at the bottom shows a spinner, the current phase (생각 중 / 답변 작성 중 /
<tool> 실행 중 · Ns / 결과 검토 중 / 권한 대기 / 컨텍스트 압축 중), elapsed seconds and output tokens; each
tool line carries a spinner that turns into ✓/✖ when its result lands, and the turn ends with the same
✱ 완료 · Ns footer as the TUI. Running terminal sessions show the daemon's current activity text instead.

Permission cards show why Claude Code asked (`decisionReason`, e.g. a path outside the working directory
or a compound command the auto-mode classifier would not approve) and offer 허용 (this call), 항상 허용
(the suggested rules), <tool> 전체 허용 (every call of that tool for this session, nothing written to
settings) and 거부. In auto mode the classifier approves most calls itself; only escalations reach a card.

Images: paste or drop them into either composer (up to 8, long side shrunk to 1568px). In SDK chat they go
as image blocks ahead of the text and the user turn shows thumbnails (the on-disk transcript shows a
🖼 badge); for running terminal sessions they are saved under the app's `shots/` folder and the paths are
appended as `[첨부 이미지] <path>` lines, which Claude reads with its Read tool. A 원격 PC's session reads that PC's disk:
its images go there instead (host fn `putShot` → `~/.ccm-host/shots/`, cleared after a day) and that path is sent. Its
terminal tab also takes a screenshot from this PC: Claude Code's own Ctrl+V reads the clipboard of the PC it runs on, so for a
원격 PC's session CCM takes Ctrl+V (and ⌘V with only an image) itself, puts the clipboard image there the same way and pastes
the path, which Claude Code turns into `[Image #n]`; with no image on the clipboard Ctrl+V goes through as before.

Running background sessions are two-way live without stopping them: the 대화 tab tails the transcript
file (new turns appear as the session writes them, from either surface) and its composer types the message
into the session's `claude attach` client — one attach pty per session, shared with the terminal tab (a
hidden one is opened on demand and reused when the terminal tab is shown). Sends are disabled while the
session waits for a permission/question (answer in the terminal tab). "챗으로 전환" still stops the session
and continues through the SDK when you want permission/question cards. Sessions open in another terminal
are read-only live.

Hand-off both ways: "터미널로 넘기기" closes the chat process, waits for it to exit, runs
`claude --bg --resume <id>` (same id, daemon-managed; `--name` only for sessions that never had a daemon job,
because a job's saved options plus any flag make the daemon start a copy) and attaches the terminal tab; in a
folder the daemon does not trust yet it falls back to a local `claude --resume` in the terminal tab, where the
trust prompt can be answered; on a running
background session the 대화 tab offers "중지하고 여기서 이어가기" (stop, then the composer appears).

`src/chat.js` drives a session through `@anthropic-ai/claude-agent-sdk` (pinned exactly; its patch number
tracks the CLI's — `0.3.N` ↔ `2.1.N`; `npm run sync-sdk` pins it to the installed CLI when that version is
published, and `install-app` runs it first (`scripts/sync-sdk.js`, plain Node, also on Windows); the chat shows a warning banner while they drift): one
long-lived `query()` per session fed by a message queue, running the installed `claude` binary with the
terminal's PATH so hooks, plugins, settings and transcripts are identical. Every SDK message is relayed to
the renderer as `chat:event`; tool permissions and Claude's questions (`AskUserQuestion`) arrive as
`permission_request` and are answered over `chat:permission` (`allow` with `updatedPermissions` /
`updatedInput.answers`, or `deny`). Verified with real sessions: multi-turn in one process, streaming
partials, Bash tool round-trip, host-side deny, question answered. Chat is only for sessions the app
owns (new, or resumed non-live ones) — a live background session keeps its single daemon process.

## Layout

| File | Role |
|---|---|
| `src/data.js` | all reads/writes of `~/.claude` and `claude` CLI calls; plain Node, unit-tested |
| `src/main.js` | Electron main: IPC, `fs.watch` change notifications, node-pty terminals, app menu |
| `src/chat.js` | SDK-driven chat sessions (queue → `query()`, permission/question round-trip) |
| `src/preload.js` | the `window.api` bridge |
| `src/renderer/` | vanilla HTML/CSS/JS + xterm.js, no bundler |

Dev aid: `CCM_DEV_AUTO=1 npm start` lets the dev copy send on its own (맡겨 두기 · 연결 · 협업 · 조율) while keeping its own
folders — `CCM_DEV=0` would run it as the installed app, its folders and skills included. `CCM_SCREENSHOT=out.png CCM_VIEW='tab=terminal&sel=<short id>' npm start` captures a screenshot and quits (`view=memory` for the memory page, `flyout=1` to open the session menu).

Sessions spawned by the app (terminal, chat, CLI calls) get a cleaned environment: the markers a parent
Claude Code session leaves in its children's env (`CLAUDE_CODE_CHILD_SESSION`, session id, messaging
socket/token, …) are dropped, otherwise an app started from inside a Claude Code session would run its
sessions as "child sessions" with transcript saving off.

The `~/.claude` file formats are Claude Code internals and change between versions;
`data.js` only reads the handful of fields it needs and tolerates unknown lines.
