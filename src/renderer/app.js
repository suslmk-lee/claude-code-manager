'use strict';
/* global Terminal, FitAddon, dropClicks, isTermReport */
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v != null) e.setAttribute(k, v); // null = attribute absent (setAttribute would write "null", e.g. disabled="null")
  }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
};
const fmtN = (n) => (n ?? 0).toLocaleString();
const fmtTok = (n = 0) => n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);
const fmtBytes = (n = 0) => n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : (n / 1e3).toFixed(0) + ' KB';
const fmtDur = (ms = 0) => { const h = Math.floor(ms / 3.6e6), m = Math.round((ms % 3.6e6) / 6e4); return h ? `${h}h ${m}m` : `${m}m`; };
const pad2 = (n) => String(n).padStart(2, '0');
// local-time formatters (the machine's zone, KST here): transcripts carry UTC ISO stamps
const fmtLocalDate = (ts) => { const d = new Date(ts); return isNaN(d) ? '' : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const fmtLocalDT = (ts) => { const d = new Date(ts); return isNaN(d) ? '' : `${fmtLocalDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const fmtLocalStamp = (ts) => { const d = new Date(ts); return isNaN(d) ? '' : `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }; // MM-DD HH:mm
const fmtAgo = (ts) => {
  if (!ts) return '';
  const d = Date.now() - ts, m = d / 6e4, h = m / 60, day = h / 24;
  return m < 1 ? '방금' : m < 60 ? `${Math.floor(m)}분 전` : h < 24 ? `${Math.floor(h)}시간 전` : `${Math.floor(day)}일 전`;
};
const isMac = api.platform === 'darwin', isWinOS = api.platform === 'win32';
document.documentElement.classList.toggle('mac', isMac); // header doubles as the title bar on macOS (see style.css)
const kbd = (s) => isMac ? s : s.replace(/⌘|⌃/g, 'Ctrl+').replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+'); // kbd('⌘S') → 'Ctrl+S' off mac
const isAbs = (p = '') => /^([/\\]|[A-Za-z]:[\\/])/.test(p); // /…, C:\…, C:/…, \\server\…
const baseName = (p = '') => p.split(/[\\/]/).filter(Boolean).pop() || p;
const shortPath = (p = '') => {
  const h = api.home || '';
  if (h && p.length >= h.length && (isWinOS ? p.slice(0, h.length).toLowerCase() === h.toLowerCase() : p.startsWith(h)) && (p.length === h.length || /[\\/]/.test(p[h.length]))) return '~' + p.slice(h.length);
  return p.replace(/^\/Users\/[^/]+|^\/home\/[^/]+|^[A-Za-z]:[\\/]Users[\\/][^\\/]+/i, '~');
};

const S = {
  view: 'sessions', sessions: [], archived: [], local: [], sel: null, groups: [], gLast: null, layout: 'tile', sizes: { x: 0.5, y: 0.5, c: [1 / 3, 1 / 3], d: [0.25, 0.25, 0.25] }, paneShells: new Set(), tab: 'terminal', tabs: [], held: [], teams: [], booted: false, unseen: new Set(),
  profiles: [], terms: new Map(), shells: new Map(), shellOpen: (() => { try { return localStorage.getItem('shellOpen') === '1'; } catch { return false; } })(), memory: null, projects: [], memSel: null, memFilter: '', memProject: '',
};
// CCMy 모드 (only.js); here so that everything loaded before it can ask ONLY.on
const ONLY = { on: false, view: 'new', timer: 0, n: -1, menu: null, sig: '', drafts: new Map(), pend: null, cwd: '', at: '', pc: '', opt: new Map() }; // cwd + at (profile): where 새 일 starts; pc: the list's filter; opt: model · 생각 깊이 · 권한 picked for a session, applied with its next message
// the user is looking at this session: its tab, or its conversation in CCMy 모드 (only.js)
const onScreen = (id) => document.hasFocus() && (ONLY.on ? ONLY.view === id : S.view === 'sessions' && id === S.sel);
const cur = () => S.sessions.find((s) => s.sessionId === S.sel) || S.local.find((s) => s.sessionId === S.sel);

// ---------- navigation ----------
function setView(v) {
  S.view = v;
  for (const k of ['memory', 'stats', 'workspace']) { $(`#btn-${k}`).classList.toggle('active', v === k); $(`#view-${k}`).classList.toggle('hidden', v !== k); }
  $('#view-sessions').classList.toggle('hidden', v !== 'sessions');
  if (typeof syncBrowserPane === 'function') syncBrowserPane(v === 'sessions' ? cur() : null);
  renderTabs();
  if (v === 'memory') loadMemory();
  if (v === 'stats') loadStats();
  if (v === 'workspace' && typeof loadWorkspace === 'function') loadWorkspace();
  if (v === 'sessions') fitCurrent();
  if (typeof renderAddr === 'function') renderAddr();
}
$('#btn-memory').onclick = () => setView(S.view === 'memory' ? 'sessions' : 'memory');
if (api.dev) { document.title += ' DEV'; $('#profile-menu').before(el('span', { class: 'dev-pill', text: 'DEV', 'data-tip': '개발용 앱 :: 설정 · CCMy 폴더가 설치된 앱과 따로이고, 자동 전송은 막혀 있습니다' })); }
$('#btn-workspace').onclick = () => setView(S.view === 'workspace' ? 'sessions' : 'workspace');
// every full-screen view (워크스페이스 · 통계 · 메모리) carries a way back: this button, Esc, or any session tab
const viewCloseBtn = () => el('button', { class: 'view-close', text: '× 세션으로', 'data-tip': '세션 화면으로 돌아가기 (Esc)', onclick: () => setView('sessions') });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || S.view === 'sessions' || e.defaultPrevented) return;
  if (document.querySelector('dialog[open], #term-look, .dd') || !ctx.classList.contains('hidden')) return; // those own Esc
  setView('sessions');
});
$('#btn-stats').onclick = () => setView(S.view === 'stats' ? 'sessions' : 'stats');
const menu = $('#sessions-menu');
// 세션 목록: 버튼을 누르면 화면 가운데 창 (마우스를 올려서는 안 열림). 바깥 (어두운 배경 = .menu::before) 클릭 · Esc 로 닫힘
$('#btn-sessions').onclick = () => menu.classList.contains('open') ? closeFlyout() : openFlyout();
const closeFlyout = () => menu.classList.remove('open');
// the rows rise in once, as the list opens (.enter): it is rebuilt about once a second while a session works, and replaying that blinked
let enterTimer;
function openFlyout() { menu.classList.add('open', 'enter'); clearTimeout(enterTimer); enterTimer = setTimeout(() => menu.classList.remove('enter'), 900); }
// capture, ahead of the right-click menu's own handlers: a click or Esc that only dismisses that menu leaves the list open
document.addEventListener('mousedown', (e) => { if (e.target === menu && ctx.classList.contains('hidden')) closeFlyout(); }, true);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !menu.classList.contains('open') || !ctx.classList.contains('hidden') || document.querySelector('dialog[open], #term-look, .dd')) return;
  if (e.target.id === 'sess-search' && e.target.value) return; // the first Esc clears the filter (transcript.js)
  e.preventDefault(); closeFlyout(); // defaultPrevented: the full-screen views' Esc stays put
}, true);

// ---------- sessions ----------
// 새 Codex · agy 탭 (local-…) :: 시작할 땐 대화 id 를 모른다. 그 탭의 터미널 아래에서 대화를 쓰는 codex · agy (잠금을 연 pid) 가 보이면 탭을 그 세션으로
// 바꾼다 (목록에 같은 대화가 두 줄로 남지 않게). 터미널은 그대로, 끝난 뒤 다시 켜면 codex resume · agy --conversation
async function adoptCliTabs() {
  const locals = S.local.filter((l) => foreign(l) && S.terms.get(l.sessionId)?.ptyId);
  for (const s of locals.length ? S.sessions.filter((x) => foreign(x) && x.live && x.pid && !S.tabs.includes(x.sessionId)) : []) {
    const pty = await api.cliPtyOf(s.pid, s.provider).catch(() => null), l = pty && locals.find((x) => x.local && x.provider === s.provider && S.terms.get(x.sessionId)?.ptyId === pty);
    if (!l) continue;
    const from = l.sessionId, to = s.sessionId, swap = (x) => (x === from ? to : x);
    S.terms.set(to, S.terms.get(from)); S.terms.delete(from);
    if (S.shells.has(from)) { S.shells.set(to, S.shells.get(from)); S.shells.delete(from); }
    if (S.paneShells.delete(from)) S.paneShells.add(to);
    S.tabs = S.tabs.map(swap); S.sel = swap(S.sel); for (const g of S.groups) g.ids = g.ids.map(swap);
    Object.assign(l, { sessionId: to, local: false }); // 터미널 칸이 쥔 세션 객체 :: 이제 그 대화 (다시 켜기 = codex resume · agy --conversation)
    S.local = S.local.filter((x) => x !== l);
    renderSessionList(); renderTabs(); renderDetail();
  }
}
async function loadSessions(quiet) { // quiet: from a file change or the clock, drawn only when something shown differs
  const before = S.sessions, panesBefore = panesOn();
  [S.sessions, S.cliVersion, S.profiles, S.teams] = await Promise.all([api.listSessions(), api.cliVersion(), api.listProfiles().catch(() => S.profiles), api.teamList().catch(() => S.teams)]);
  S.archived = S.sessions.filter((s) => s.archived); S.sessions = S.sessions.filter((s) => !s.archived); // 보관 (ccm-send new 로 만든 세션): 보관함에만, 탭은 아래에서 빠짐
  const key = JSON.stringify([S.sessions, S.archived, S.cliVersion, S.profiles, S.teams, S.local, S.tabs, S.sel, S.view, S.tab, S.terms.get(S.sel)?.ptyId, Math.floor(Date.now() / 60000)], // the minute: 「5분 전」
    (k, v) => (k === 'size' || k === 'mtime' ? undefined : v));
  if (quiet === true && key === loadSessions.key) return;
  loadSessions.key = key;
  renderVersionBar();
  if (!S.booted) { // tabs from the last run come back; only a first run (nothing saved) opens every running session
    S.booted = true;
    const saved = loadTabs();
    S.tabs = saved?.tabs || S.sessions.filter((s) => s.live).map((s) => s.sessionId);
    if (saved?.sel) S.sel = saved.sel;
    if (Array.isArray(saved?.held)) S.held = saved.held.filter((h) => typeof h?.id === 'string' && h.machine);
    { const ok = (ids) => Array.isArray(ids) && ids.length >= 1 && ids.length <= SPLIT_MAX && ids.every((id) => typeof id === 'string'), old = saved?.group || saved?.pair; // one: a team with only its lead (pruned below otherwise)
      S.groups = (Array.isArray(saved?.groups) ? saved.groups : ok(old) ? [{ ids: old }] : []).filter((g) => ok(g?.ids)) // group · pair: one group, before 묶음 여러 개
        .map((g) => ({ ids: [...g.ids], name: typeof g.name === 'string' && g.name ? g.name : undefined, color: GCOL.includes(g.color) ? g.color : null,
          layout: ['cols', 'rows', 'flip'].find((l) => l === (g.layout || saved.layout)) || 'tile', sizes: sizesOf(g.sizes || saved.sizes) })); } // before: one layout and sizes for all
    if (Array.isArray(saved?.paneShells)) S.paneShells = new Set(saved.paneShells);
  }
  trackNeedsInput();
  const selBefore = S.sel;
  for (const s of S.sessions) if (s.continuedIn && !s.live && S.sessions.some((x) => x.sessionId === s.continuedIn)) followContinuation(s.sessionId, s.continuedIn);
  S.local =S.local.filter((l) => !S.sessions.some((s) => s.sessionId === l.sessionId)); // a new chat's placeholder gives way to the real session
  adoptCliTabs();
  // 원격 PC 의 탭 :: 다시 켠 직후나 그 PC 가 잠든 동안엔 그 PC 의 세션이 목록에 없다. 버리지 않고 S.held 에서 기다리다 그 PC 의 목록이 오면 제자리로
  const known = (id) => S.sessions.some((s) => s.sessionId === id) || S.local.some((s) => s.sessionId === id);
  const listed = new Set(S.sessions.map((s) => s.machine).filter(Boolean)); // shortcut: a PC with no session at all never counts as listed, so a gone tab of it waits (unseen) until it has one
  S.tabs.forEach((id, at) => { const machine = before.find((s) => s.sessionId === id)?.machine; if (machine && !known(id) && !S.held.some((h) => h.id === id)) S.held.push({ id, at, machine }); });
  for (const h of [...S.held].sort((a, b) => a.at - b.at)) if (known(h.id) && !S.tabs.includes(h.id)) S.tabs.splice(Math.min(h.at, S.tabs.length), 0, h.id);
  S.held = S.held.filter((h) => !known(h.id) && !listed.has(h.machine));
  S.tabs = S.tabs.filter(known);
  if (!S.tabs.includes(S.sel)) S.sel = S.tabs[0] || null;
  { const seen = new Set(); for (const g of S.groups) g.ids = g.ids.filter((id) => !seen.has(id) && seen.add(id) && (S.tabs.includes(id) || S.held.some((h) => h.id === id))); pruneGroups(); } // a pane of a 원격 PC not connected yet keeps its place in the group
  syncTeam();
  renderSessionList();
  renderTabs(); paintFolds();
  for (const a of document.getAnimations()) if (a.animationName === 'ripple' && a.playState === 'running') a.startTime = 0; // the rebuilt dots ripple on one shared clock: restarting each refresh (~1s, the ripple is 2s) made them blink
  const s = cur(); renderAddr(); // live refresh touches the tool row only, so the terminal keeps focus
  if (typeof renderSquad === 'function') renderSquad(); // the cards of the sessions it made, redrawn only when they changed
  // the other terminal ran /background (or ←): the session is now daemon-owned, so swap the live log for the real TUI
  // the shown terminal has no TUI yet but the session is now a live background one (e.g. a /background hand-off whose daemon
  // worker came up after the tab switched): attach. Never auto-resume a stopped session, never undo the user's detach.
  for (const x of S.terms.values()) x.setLabel(); // 「백그라운드로」 shows once the tab's own Claude is in the list; 붙기 → 이어가기 once a CLI that ended here leaves the live list
  const st = s && S.terms.get(s.sessionId);
  if (st && S.view === 'sessions' && S.tab === 'terminal' && !st.ptyId && !st.detached && !st.btn.disabled && attachArgs(s)?.[0] === 'attach') attach(s);
  // render when the selection changed (a hand-off) or nothing is shown for it yet (first load with a remembered selection)
  if (S.sel !== selBefore || (s && !$('#session-detail .tabs')) || panesOn() !== panesBefore) renderDetail(); // panes: a 원격 PC's pane came back (or left)
  else { codexStrip(); if (typeof refreshTerminalActivity === 'function') refreshTerminalActivity(); }
}
// `/background` (or ←) in another terminal ends that interactive session and continues it under a new daemon id
// (transcript record `continued-in`). The tab follows in place; resuming the old id would fork the conversation.
function followContinuation(oldId, newId) {
  const i = S.tabs.indexOf(oldId);
  if (i === -1) return;
  const t = S.terms.get(oldId);
  if (t) { if (t.ptyId) api.ptyKill(t.ptyId); t.term.dispose(); S.terms.delete(oldId); }
  const h = S.shells.get(oldId); // the shell is just a pty in that folder: it follows the tab to the new id
  if (h) { S.shells.delete(oldId); if (S.shells.has(newId)) { if (h.ptyId) api.ptyKill(h.ptyId); h.term.dispose(); } else S.shells.set(newId, h); }
  if (S.tabs.includes(newId)) S.tabs.splice(i, 1); else S.tabs[i] = newId;
  if (S.sel === oldId) S.sel = newId;
  for (const g of S.groups) g.ids = g.ids.map((id) => (id === oldId ? newId : id));
  if (S.paneShells.delete(oldId)) S.paneShells.add(newId);
  saveTabs();
}
// ---------- needs-input: notify on the transition, badge until the tab is opened ----------
// 입력 대기 해제: a question that no longer needs an answer. Remembered in this app only (localStorage), keyed by the question:
// the session and its files stay as they are, and a new question from the same session shows up again.
const needsOff = (() => { try { return JSON.parse(localStorage.getItem('needsOff')) || {}; } catch { return {}; } })();
const needsKey = (s) => s.job?.needs || s.job?.detail || s.state || '';
const needsInput = (s) => !!(s.job?.needs || s.state === 'blocked') && needsOff[s.sessionId] !== needsKey(s);
function setNeedsOff(ids, off = true) {
  for (const id of ids) { const s = S.sessions.find((x) => x.sessionId === id); if (off && s) needsOff[id] = needsKey(s); else delete needsOff[id]; }
  try { localStorage.setItem('needsOff', JSON.stringify(needsOff)); } catch { /* this run only */ }
  trackNeedsInput(); renderSessionList(); renderTabs();
}
// what the dot, the list group and the card counts show for a live session: its current activity (daemon status busy/idle),
// not the job's own long-term state — a job says "working" while follow-ups are pending even as its process sits idle at the prompt.
// A stopped session keeps the job's last state (done / working) so a hollow ring still tells how it was left.
const activity = (s) => needsInput(s) ? 'blocked' : s.live ? (s.status === 'busy' ? 'working' : 'idle') : (s.state === 'blocked' ? 'idle' : s.state || s.status || ''); // a released wait reads as idle
let prevNeeds = null; // null until the first load, so sessions already waiting at startup do not fire
// 원격 PC 의 세션은 그 PC 가 붙을 때(켠 뒤 · 다시 연결) 한꺼번에 온다: 그 전부터 기다리던 것은 새 일이 아니니 알리지 않는다
const bootAt = Date.now(), pcSeen = new Map(); let pcsBefore = new Set(); // 원격 PC → when its list was last here · the PCs listed last time
// 작업 완료 알림 (설정 › 알림): a session that worked for a while and is now idle/done. Short turns (< 10 s) and the session
// on screen in the focused window stay quiet; needs-input has its own notification above.
const workingSince = new Map(); // sessionId → when it was first seen working
const workStart = new Map(); // sessionId → when its last working stretch began (kept after it stops: noteBody checks the job record against it)
// finished while the user was looking elsewhere, and not opened since: the green dot and the 완료 pill (a resting session is grey)
const freshDone = new Set();
const fresh = (s) => (freshDone.has(s.sessionId) && !needsInput(s) ? ' fresh' : '');
let doneBooted = false;
function trackDone() {
  for (const s of S.sessions) {
    const a = activity(s), id = s.sessionId;
    if (a === 'working') { freshDone.delete(id); if (!workingSince.has(id)) workingSince.set(id, Date.now()); continue; }
    const since = workingSince.get(id);
    workingSince.delete(id);
    if (since) workStart.set(id, since);
    if (!since || !doneBooted) continue;
    // CCMy 작업 일지: work of 10 s or more that ended, or stopped on a question (a bare wait may be a permission menu mid-work)
    if (!foreign(s) && Date.now() - since >= 10000 && (a !== 'blocked' || s.job?.needs) && !(typeof LOOK !== 'undefined' && LOOK.ccmyJournal === 'off')) api.ccmyJournal({ sessionId: id, name: s.name, cwd: s.cwd, fallback: s.job?.detail || s.lastPrompt || '' }).catch(() => {});
    if (a === 'blocked') continue;
    if (awayOn(id)) continue; // 맡겨 둔 세션: a stop is the end of a round, its end is told by away.js
    if (typeof ccmyChainFire === 'function' && !foreign(s)) ccmyChainFire(s); // CCMy 연결: "when this one finishes, give that one …"
    if (Date.now() - since < 10000) continue;
    if (onScreen(id) || (!ONLY.on && document.hasFocus() && S.view === 'sessions' && groupShown() && curG().ids.includes(id))) continue;
    freshDone.add(id);
    if (typeof ccmyDone === 'function') ccmyDone(s); // the CCMy card stays even with the OS notification switched off
    if (typeof LOOK !== 'undefined' && LOOK.doneNotify === 'off') continue;
    try {
      const n = new Notification(`작업 완료: ${s.name}`, { body: noteBody(s, since), silent: typeof ccmySoundOn === 'function' && ccmySoundOn() && LOOK.ccmy !== 'off' });
      n.onclick = () => { api.focusWindow(); openSession(id); };
    } catch { /* notifications unavailable */ }
  }
  doneBooted = true;
}
function trackNeedsInput() {
  trackDone();
  const now = new Set(S.sessions.filter(needsInput).map((s) => s.sessionId));
  const t = Date.now(), news = (s) => !s.machine || pcsBefore.has(s.machine) || (s.lastActivity || 0) > (pcSeen.get(s.machine) ?? bootAt);
  if (prevNeeds) for (const id of now) { const s = S.sessions.find((x) => x.sessionId === id); if (!prevNeeds.has(id) && news(s)) notifyNeedsInput(s); }
  pcsBefore = new Set(S.sessions.map((s) => s.machine).filter(Boolean)); for (const m of pcsBefore) pcSeen.set(m, t);
  for (const id of [...S.unseen]) if (!now.has(id)) S.unseen.delete(id);
  for (const id of [...freshDone]) if (!S.sessions.some((s) => s.sessionId === id)) freshDone.delete(id);
  prevNeeds = now;
  api.setBadge(now.size);
  renderSessBtn(now.size);
  if (typeof ccmyRender === 'function') { ccmyRender(); ccmyTick(); }
  if (typeof onlyRender === 'function') onlyRender();
}
// the counts on the 세션 icon's corner, one badge split in two: yellow = waiting for an answer, green = finished and not looked at yet
function renderSessBtn(needs = S.sessions.filter(needsInput).length) {
  const done = S.sessions.filter((s) => fresh(s)).length, b = $('#btn-sessions');
  b.dataset.tip = ['세션', needs && `입력 대기 ${needs}`, done && `끝났고 안 본 세션 ${done}`].filter(Boolean).join(' · ');
  b.replaceChildren(b.querySelector('svg'), needs || done ? el('span', { class: 'cnt' }, needs ? el('i', { text: String(needs) }) : '', done ? el('i', { class: 'ok', text: String(done) }) : '') : '');
}
function notifyNeedsInput(s) {
  if (awayOn(s.sessionId)) return; // 맡겨 둔 세션: away.js tells when it really waits
  S.unseen.add(s.sessionId);
  // a 원격 PC's session gets no tab here: that PC's own CCM opens it there, and a tab here comes back at every reconnect (S.held)
  if (!s.machine && !s.sched && !S.tabs.includes(s.sessionId)) S.tabs.push(s.sessionId); // 예약 실행 :: 예약 창의 「답하기」 로
  if (typeof ccmyAlert === 'function') ccmyAlert(s, '입력 대기');
  try {
    const n = new Notification(`입력 대기: ${s.name}`, { body: noteBody(s, workStart.get(s.sessionId), '세션이 입력을 기다립니다'), silent: typeof ccmySoundOn === 'function' && ccmySoundOn() && LOOK.ccmy !== 'off' });
    n.onclick = () => { api.focusWindow(); openSession(s.sessionId); };
  } catch { /* notifications unavailable: the badge still shows */ }
}

// Installed Claude Code version vs. the version each running background session was started with.
const outdated = () => S.sessions.filter((s) => s.live && s.kind === 'background' && s.version && S.cliVersion && s.version !== S.cliVersion);
function renderVersionBar() {
  const bar = $('#version-bar'), old = outdated(), bg = S.sessions.filter((s) => s.live && s.kind === 'background');
  bar.replaceChildren(...[ // native replaceChildren would print a null as "null"
    el('span', { class: 'msg' }, el('span', { class: 'ver-link', text: `Manager v${api.appVersion}`, 'data-tip': '누르면 새 버전이 있는지 확인합니다', onclick: (e) => { e.stopPropagation(); checkUpdateInline(e.currentTarget.nextSibling); } }), el('span', { id: 'ver-status-bar' }), ` · Claude Code v${S.cliVersion || '?'} · 실행 중인 bg 세션 ${bg.length}개`),
    old.length ? el('span', { class: 'pill', text: `구버전 ${old.length}개`, 'data-tip': '설치된 것보다 낮은 Claude Code 로 돌고 있는 세션입니다. 「모두 재시작」 을 누르면 새 버전으로 이어집니다' }) : null,
    el('button', { text: '모두 재시작', 'data-tip': '실행 중인 백그라운드 세션을 지금 설치된 Claude Code 로 다시 시작 (claude respawn --all)', disabled: bg.length ? null : 'true', onclick: async () => {
      const names = (old.length ? old : bg).map((s) => `· ${s.name} (v${s.version || '?'})`).join('\n');
      if (!(await askConfirm(`실행 중인 백그라운드 세션을 모두 현재 Claude Code v${S.cliVersion}로 재시작할까요?\n대화는 그대로 이어지고, 붙어 있던 터미널은 떨어졌다가 다시 붙을 수 있습니다.\n\n${names}`, { title: '모두 재시작', ok: '재시작', danger: false }))) return;
      const r = await api.respawnAll();
      if (!r.ok) alert(r.output || 'respawn 실패');
      setTimeout(loadSessions, 1500);
    } })].filter(Boolean));
}

// open tabs, their order and the selected one persist across restarts
const loadTabs = () => { try { return JSON.parse(localStorage.getItem('openTabs')); } catch { return null; } };
const saveTabs = () => { if (S.booted) try { localStorage.setItem('openTabs', JSON.stringify({ tabs: S.tabs, held: [...S.held, ...S.tabs.flatMap((id, at) => { const machine = S.sessions.find((s) => s.sessionId === id)?.machine; return machine ? [{ id, at, machine }] : []; })], sel: S.sel, groups: S.groups, paneShells: [...S.paneShells] })); } catch { /* fine */ } };
function renderTabs() {
  if (S.dragTab) { renderTabs.late = true; return; } // a tab is being dragged: its strip stays as it is until it is let go (tabdrag.js)
  arcStrips();
  { const seen = new Set(); S.tabs = S.tabs.filter((id) => !seen.has(id) && seen.add(id)); } // one tab per session, whatever path added it
  for (const g of S.groups) { // each group's tabs sit together, in pane order, where its first tab was
    const first = S.tabs.findIndex((id) => g.ids.includes(id)), rest = S.tabs.filter((id) => !g.ids.includes(id));
    if (first !== -1) { rest.splice(first, 0, ...g.ids.filter((id) => S.tabs.includes(id))); S.tabs = rest; }
  }
  const fam = tabFamilies();
  saveTabs();
  const all = [...S.local, ...S.sessions];
  if (S.sel !== renderTabs.sel) { renderTabs.sel = S.sel; renderTabs.at = Date.now(); }
  const just = Date.now() - (renderTabs.at || 0) < 250; // just chosen: its background fades in (a re-render inside that window keeps the class)
  const shown = S.tabs.map((id) => all.find((s) => s.sessionId === id)).filter(Boolean);
  const open = curG() || (S.groups.includes(S.gLast) ? S.gLast : S.groups[0]); S.gLast = open; // the group shown, else the last one: unfolded
  const folded = new Set([...fam.values()].flat()), forkName = forkLabels(shown.filter((s) => !folded.has(s.sessionId)).map((s) => ({ id: s.sessionId, name: s.name, from: s.fork && s.madeById })));
  const els = shown.map((s) => {
    const st = activity(s), g = gOf(s.sessionId);
    const n = S.tabs.indexOf(s.sessionId) + 1;
    const t = el('div', { class: 'tab glass' + (s.sessionId === S.sel && S.view === 'sessions' ? ' active' + (just ? ' just' : '') : '') + (S.unseen.has(s.sessionId) || fresh(s) ? ' hot' : '') + (g ? ' paired' : '') + (isAway(s) ? ' away' : '') + (s.madeBy ? ' sub' : '') + (forkName.has(s.sessionId) ? ' fk' : ''), 'data-id': s.sessionId, 'data-tip': isAway(s) ? `원격 PC ${s.machine || s.profile.slice(1)} 의 세션` : null,
      // a cut-off name drifts to show the rest while hovered
      onmouseenter: (e) => { const l = e.currentTarget.querySelector('.label'); const over = l.scrollWidth - l.clientWidth; if (over > 4) { l.style.setProperty('--shift', `-${over}px`); l.style.setProperty('--dur', `${Math.max(2.5, over / 30)}s`); l.classList.add('marquee'); } else l.classList.remove('marquee'); }, 'data-tip': `${forkName.has(s.sessionId) ? `${s.name}\n` : ''}${n <= 9 ? `${kbd('⌘' + n)} · ` : ''}${shortPath(s.cwd)}\n${s.job?.needs || s.job?.detail || ''}`.trim(), onclick: (e) => (e.altKey ? peekSession(s.sessionId) : openSession(s.sessionId)), oncontextmenu: (e) => showCtx(e, s),
      onpointerdown: (e) => tabPress(e, s), ondragstart: (e) => e.preventDefault() }, // drag: tabdrag.js (the logo's own picture drag kept out)
      subTwig(s),
      tabIcon(s, st, n),
      el('span', { class: 'label' }, el('span', { class: 'txt', text: forkName.get(s.sessionId) || s.name })), // inner span: the marquee moves it with transform, so the tab's width never follows
      !isAway(s) && cliKey(s) === 'claude' ? profileBadge(s) : null, // Claude 의 다른 프로필은 그 이름도 // a remote session: just '@' before the name (CSS); the '@PC' badge left no room for the name in a narrow tab
      typeof brDriving === 'function' && brDriving(s.sessionId) && !(brSeen(s.sessionId) && BR.get(s.sessionId)?.open) ? el('span', { class: 'pill ag', text: '▸ 브라우저', 'data-tip': `${agentName(s)} 가 이 세션의 브라우저를 조작하는 중` }) : null, // browser.js
      awayPill(s.sessionId),
      S.unseen.has(s.sessionId) ? el('span', { class: 'pill', text: '입력' }) : fresh(s) ? el('span', { class: 'pill ok', text: '완료' }) : null,
      fam.has(s.sessionId) ? famRing(s, fam.get(s.sessionId)) : null,
      el('span', { class: 'x', text: '×', 'data-tip': '탭 닫기 (세션은 계속 실행)', onclick: (e) => { e.stopPropagation(); closeTab(s.sessionId); } }));
    return t;
  });
  // 나란히 보기: 함께 보는 탭은 테두리 하나로 묶은 한 덩어리. 끝의 × 는 나란히 보기만 풀고 탭은 그대로 둔다
  // 묶음이 여럿이면 펼친 묶음 (보는 것, 아니면 마지막에 본 것) 말고는 접혀서 한 칸 (이름 · 창 수). 누르면 그 묶음을 본다
  const box = (g, tabs, mem) => {
    const gt = groupTeam(g), fold = g !== open, see = () => openSession(g.ids.includes(S.sel) ? S.sel : mem[0].sessionId); // 협업 모드: the team's colour, its × ends the team
    const label = gt ? '협업' : S.groups.length > 1 || g.name ? gName(g) : null, wait = mem.some((x) => S.unseen.has(x.sessionId)), done = mem.some((x) => fresh(x));
    return el('div', { class: 'tgroup' + (gt ? ' team' : '') + (fold ? ' fold' + (wait ? ' ask' : done ? ' done' : '') : '') + (S.view === 'sessions' && g.ids.includes(S.sel) ? ' on' : ''), style: g.color && !gt ? `--acc:${g.color}` : null,
      'data-g': S.groups.indexOf(g) }, // a tab dragged onto it joins as the last pane (tabdrag.js)
      el('span', { class: 'gicon', 'data-tip': fold ? `${gName(g)} · 누르면 이 묶음을 봅니다\n${mem.map((x) => `· ${x.name}${S.unseen.has(x.sessionId) ? ' — 입력 대기' : fresh(x) ? ' — 완료' : ''}`).join('\n')}` : gt ? `협업 · ${gt.name} · 누르면 팀 기록 (누가 누구에게 무엇을)` : '나란히 보기 · 누르면 이 묶음을 봅니다 · 오른쪽 클릭: 이름 · 색 · 풀기 · 다른 탭을 끌어 놓으면 묶음에 들어갑니다',
        onclick: () => (fold || !gt ? see() : api.teamLog(gt.id)), oncontextmenu: gt ? null : (e) => groupCtx(e, g, see) },
      // folded: each window's status dot (the one its tab has) in place of a count, so a question or a finished job shows from here
      svgIcon(gt ? ICON.team : ICON.grid), label ? el('b', { text: label }) : null, fold ? el('span', { class: 'gdots' }, ...mem.map((x) => el('span', { class: `glyph ${activity(x)}${fresh(x)} ${x.live || x.local ? 'live' : 'off'}` }))) : null,
      fold && (wait || done) ? el('span', { class: 'pill' + (wait ? '' : ' ok'), text: wait ? '입력' : '완료' }) : null),
      ...(fold ? [] : [...tabs,
        el('span', { class: 'x', text: '×', 'data-tip': gt ? '협업 끝내기 · 세션과 탭은 그대로, 팀 도구만 끊김' : '묶음 풀기 (탭은 그대로)', onclick: (e) => { e.stopPropagation(); if (gt) endTeam(gt); else setGroup(null, g); } }),
        el('i', { class: 'tg-ink' })]));
  };
  const famBox = (r, [top, ...kids], ks) => { // 탭 가족: 만든 세션 탭 한 칸 (뒤에 겹친 카드). 하위 탭은 그리지 않고, 하위 사이는 아래 편대 카드로
    const at = S.view !== 'sessions' ? -1 : ks.findIndex((k) => k.sessionId === S.sel);
    if (at !== -1) { // 접힌 채 하위 세션을 보는 중: 만든 세션 탭이 「만든 › 하위」 (하위 사이는 아래 편대 카드로)
      const kt = kids[at];
      top.classList.add('active', 'crumb'); top.dataset.tip = kt.dataset.tip;
      const ic = kt.querySelector('.tic'), kn = top.querySelector('.tic .kn'); ic.querySelector('.kn')?.remove(); if (kn) ic.append(kn); top.querySelector('.tic').replaceWith(ic); // 하위의 로고 · 상태, 번호는 이 탭 것
      top.querySelector('.label').replaceWith(el('span', { class: 'par', text: r.name, 'data-tip': `${r.name} 로 돌아가기` }), el('span', { class: 'sep', text: '›' }), kt.querySelector('.label'));
      top.addEventListener('click', (e) => { if (!e.target.closest('.par, .x')) e.stopPropagation(); }, true); // 하위 이름 · 빈 곳은 그대로, 앞의 이름이 만든 세션으로
    }
    top.querySelector('.tic').after(top.querySelector('.fring')); // the others' logos tuck in behind the leading one
    return el('div', { class: 'tfam', 'data-root': r.sessionId }, top);
  };
  const out = [];
  for (let i = 0, j; i < shown.length; i = j) { // a group's tabs sit together (above): their run becomes one block
    const g = gOf(shown[i].sessionId), fk = !g && fam.get(shown[i].sessionId);
    if (fk) { j = i + 1 + fk.length; out.push(famBox(shown[i], els.slice(i, j), shown.slice(i + 1, j))); continue; } // its kids follow it (tabFamilies)
    for (j = i + 1; g && j < shown.length && gOf(shown[j].sessionId) === g;) j++;
    out.push(g ? box(g, els.slice(i, j), shown.slice(i, j)) : els[i]);
  }
  $('#tabs').replaceChildren(...out);
  // the group's underline: from where it was to the tab now chosen (the strip is drawn anew each time, so its place is kept here)
  const ink = $('#tabs .tg-ink'), on = $('#tabs .tgroup .tab.active');
  if (ink && on) {
    const at = [on.offsetLeft + 12, on.offsetTop + on.offsetHeight - 3, on.offsetWidth - 24];
    const put = ([x, y, w]) => { ink.style.transform = `translate(${x}px, ${y}px)`; ink.style.width = `${w}px`; };
    if (tgInk?.[3] === open) { ink.style.transition = 'none'; put(tgInk); ink.classList.add('on'); void ink.offsetWidth; ink.style.transition = ''; } // already showing: no fade-in on a redraw
    put(at); ink.classList.add('on'); tgInk = [...at, open];
  } else tgInk = null;
  cancelAnimationFrame(renderTabs.raf); // one waiting frame at most: none runs while the display is off, and each held its refresh's whole session list (12/24)
  renderTabs.raf = requestAnimationFrame(() => { ($('#tabs .tab.active') || $('#tabs .pill')?.closest('.tab, .tgroup'))?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); updateTabArrows(); });
}
let tgInk = null; // [x, y, width, group] of the group's underline as last drawn (another group's: no slide from there)
// 탭 가족 :: ccm-send new 로 만든 세션의 탭은 만든 세션 탭 바로 뒤로 모이고 (S.tabs 의 순서도), 평소엔 만든 세션 탭 하나로 접힌다 — 상태 고리 ·
// 뒤에 겹친 카드. 하위 세션을 보면 그 탭이 「만든 › 하위」 (펼치지 않음: 하위 사이는 아래 편대 카드로). 손자는 맨 위 만든 세션의 가족. 나란히 보기 묶음의 탭은 빼고.
// 포크는 접지 않는다: 맡긴 일이 아니라 사용자가 이어 가는 대화 (편대 카드에도 없어 접히면 돌아갈 길이 없었다) — 원본 옆의 자기 탭
function tabFamilies() {
  const byId = new Map([...S.local, ...S.sessions].map((s) => [s.sessionId, s]));
  const { fam, tabs } = familyOrder(S.tabs, (id) => { const s = byId.get(id); return s?.fork && !s.madeBy ? null : s?.madeById; }, new Set(S.tabs.filter((id) => !gOf(id)))); // family.js
  S.tabs = tabs;
  return fam;
}
// the maker's tab: the logos of what it made, each edged in its state's colour (작업 · 입력 · 완료 · 쉼); the one on screen larger
function famRing(s, ids) {
  const k = ids.map((id) => S.sessions.find((x) => x.sessionId === id)).filter(Boolean);
  const back = S.view === 'sessions' && k.some((x) => x.sessionId === S.sel) ? [s, ...k.filter((x) => x.sessionId !== S.sel)] : k; // a kid on screen leads (its logo first): the maker and the other kids go behind
  const rank = (x) => (activity(x) === 'working' ? 0 : activity(x) === 'blocked' ? 1 : fresh(x) ? 2 : 3);
  const tone = ['var(--acc)', 'var(--warn)', 'var(--ok)', 'color-mix(in srgb, var(--dim) 70%, transparent)'], say = (x) => ['작업 중', '입력 대기', '완료', x.live ? '쉬는 중' : '꺼짐'][rank(x)];
  return el('span', { class: 'fring',
    'data-tip': `하위 세션 ${ids.length} · 아래 편대 카드로 오갑니다\n${k.map((x) => `· ${x.name} — ${say(x)}`).join('\n')}` },
    ...back.slice(0, 4).map((x) => el('img', { src: agentIcon(cliKey(x)), alt: '', style: `--st:${tone[rank(x)]}` })),
    back.length > 4 ? el('b', { text: `+${back.length - 4}` }) : null);
}
function moveTab(from, to, after) { // ⌘1-9 follow the new order
  if (!from || from === to || !S.tabs.includes(to)) return;
  const g = gOf(from), tg = gOf(to), vis = (x) => x.ids.filter((id) => S.tabs.includes(id)); // not a pane still waiting for its 원격 PC
  if (g && g === tg) { if (groupTeam(g)) return; const arr = g.ids.filter((x) => x !== from); arr.splice(arr.indexOf(to) + (after ? 1 : 0), 0, from); g.ids = arr; renderTabs(); renderDetail(); return; } // inside the group: the panes' order
  if (tg) to = after ? vis(tg).at(-1) : vis(tg)[0]; // onto a full group: before or after it as a whole
  const move = g ? vis(g) : [from], arr = S.tabs.filter((x) => !move.includes(x)); // a group tab dragged out takes the whole group along
  arr.splice(arr.indexOf(to) + (after ? 1 : 0), 0, ...move);
  S.tabs = arr;
  renderTabs();
}
// the strip scrolls (hidden scrollbar); arrows appear only when tabs overflow it
function updateTabArrows() {
  const t = $('#tabs'), over = t.scrollWidth > t.clientWidth + 1;
  $('#tabs-prev').hidden = $('#tabs-next').hidden = !over;
  $('#tabs-prev').disabled = t.scrollLeft <= 0;
  $('#tabs-next').disabled = t.scrollLeft + t.clientWidth >= t.scrollWidth - 1;
}
{
  const strip = $('#tabs');
  strip.onwheel = (e) => { if (!e.deltaX && e.deltaY) strip.scrollLeft += e.deltaY; }; // mouse wheel scrolls the strip sideways
  strip.onscroll = updateTabArrows;
  new ResizeObserver(updateTabArrows).observe(strip);
  $('#tabs-prev').onclick = () => strip.scrollBy({ left: -strip.clientWidth * 0.7, behavior: 'smooth' });
  $('#tabs-next').onclick = () => strip.scrollBy({ left: strip.clientWidth * 0.7, behavior: 'smooth' });
}
function openSession(id) {
  if (ONLY.on) return onlyOpen(id); // CCMy 모드 (only.js)
  if (!S.tabs.includes(id)) S.tabs.push(id);
  S.picker = false;
  S.sel = id;
  syncTeam(true);
  S.unseen.delete(id); if (freshDone.delete(id)) renderSessBtn();
  closeFlyout();
  if (S.view !== 'sessions') setView('sessions');
  renderSessionList(); renderTabs(); renderDetail();
}
function closeTab(id) {
  if (typeof chatOnTabClose === 'function') chatOnTabClose(id); // an SDK chat on this tab ends with it (transcript stays)
  const t = S.terms.get(id);
  if (t) { if (t.ptyId) api.ptyKill(t.ptyId); t.term.dispose(); S.terms.delete(id); } // detach only: the session itself keeps running
  const h = S.shells.get(id);
  if (h) { if (h.ptyId) api.ptyKill(h.ptyId); h.term.dispose(); S.shells.delete(id); }
  S.tabs = S.tabs.filter((x) => x !== id);
  S.paneShells.delete(id);
  S.local = S.local.filter((s) => s.sessionId !== id);
  if (S.sel === id) S.sel = S.tabs[S.tabs.length - 1] || null;
  { const g = gOf(id); if (g) { g.ids = g.ids.filter((x) => x !== id); pruneGroups(); } }
  renderSessionList(); renderTabs(); renderDetail();
}
// ---------- 나란히 보기: 2 ~ 4 sessions as a fixed group, in order (terminal sub-tab only) ----------
// The group shows whenever one of its tabs is selected, always in the same order; the selected one is the active pane
// (header, sub-tabs, shell and browser follow it). Any other tab shows alone; coming back to a grouped tab brings the group back.
// Layouts: splitlay.js (tile · flip · cols · rows). A tab dropped on a pane's edge goes there (dropTab).
// Borders drag (sizes: x / y = the column / row split, c / d = the first two of three / three of four in a line); a double click evens them out.
// Each group keeps its own layout and sizes (zOf); the empty pane picked from a lone tab uses S's.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sum = (a) => a.reduce((x, y) => x + y, 0);
function sizesOf(z) { // saved sizes, checked: anything off is even
  const ok = (v) => v > 0.1 && v < 0.9, cols = (c, k) => Array.isArray(c) && c.length === k && [...c, 1 - sum(c)].every(ok), s = { x: 0.5, y: 0.5, c: [1 / 3, 1 / 3], d: [0.25, 0.25, 0.25] };
  if (z && ok(z.x) && ok(z.y) && cols(z.c, 2)) Object.assign(s, { x: z.x, y: z.y, c: [...z.c] });
  if (cols(z?.d, 3)) s.d = [...z.d];
  return s;
}
const zOf = () => { const g = curG(); if (g && !g.sizes) Object.assign(g, { layout: 'tile', sizes: sizesOf() }); return g || S; }; // a new group starts even, in tiles
const layOf = (n) => layoutOn(zOf().layout, n);
const inLine = (n) => n > 2 && ['cols', 'rows'].includes(layOf(n)); // three or four in a line: sizes c / d
const colsOf = (n) => (n === 3 ? zOf().sizes.c : zOf().sizes.d); // the last column takes the rest
function applySplitSizes(pane, n) {
  const z = zOf().sizes, fr = (...f) => f.map((v) => `minmax(0, ${v}fr)`).join(' ');
  const line = inLine(n) && fr(...colsOf(n), 1 - sum(colsOf(n))), rows = layOf(n) === 'rows';
  pane.style.gridTemplateColumns = rows ? fr(1) : line || fr(z.x, 1 - z.x);
  pane.style.gridTemplateRows = rows ? line || fr(z.y, 1 - z.y) : n > 2 && !line ? fr(z.y, 1 - z.y) : '';
}
function placeGrips(pane) { // each grip sits on the gap between the two panes it divides
  const k = [...pane.querySelectorAll('.split-col')].map((c) => c.getBoundingClientRect()), p = pane.getBoundingClientRect(), n = k.length;
  for (const g of pane.querySelectorAll('.split-grip')) {
    const key = g.dataset.k, l = layOf(n), i = +key[1] || 0;
    if (g.classList.contains('h')) { const [a, b, w = a] = l === 'rows' ? [k[i], k[i + 1]] : l === 'flip' ? [k[0], k[1]] : n === 3 ? [k[1], k[2]] : [k[0], k[2], k[1]]; Object.assign(g.style, { top: `${(a.bottom + b.top) / 2 - p.top - 4}px`, left: `${a.left - p.left}px`, width: `${w.right - a.left}px` }); }
    else { const [a, b] = [k[i], k[l === 'flip' ? 2 : i + 1]]; Object.assign(g.style, { left: `${(a.right + b.left) / 2 - p.left - 4}px`, top: `${k[0].top - p.top}px`, height: `${k[n - 1].bottom - k[0].top}px` }); }
  }
}
function splitGrip(pane, key, n) {
  const flat = key === 'y' || layOf(n) === 'rows', g = el('div', { class: 'split-grip ' + (flat ? 'h' : 'v'), 'data-k': key, 'data-tip': '끌어서 크기 조절 · 두 번 눌러 균등하게' });
  const set = (fx, fy) => {
    const z = zOf().sizes;
    if (key === 'x') z.x = clamp(fx, 0.2, 0.8); else if (key === 'y') z.y = clamp(fy, 0.2, 0.8);
    else { // grip ci sits between panes i and i+1: only those two trade room
      const c = colsOf(n), i = +key[1], pair = c[i] + (c[i + 1] ?? 1 - sum(c));
      c[i] = clamp((flat ? fy : fx) - sum(c.slice(0, i)), 0.15, pair - 0.15);
      if (i + 1 < c.length) c[i + 1] = pair - c[i];
    }
    applySplitSizes(pane, n); placeGrips(pane);
  };
  g.onmousedown = (e) => {
    e.preventDefault();
    const r = pane.getBoundingClientRect(), pad = parseFloat(getComputedStyle(pane).paddingLeft) || 0;
    document.body.classList.add('resizing', flat ? 'row' : 'col');
    const move = (ev) => set((ev.clientX - r.left - pad) / (r.width - 2 * pad), (ev.clientY - r.top - pad) / (r.height - 2 * pad));
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.body.classList.remove('resizing', 'row', 'col'); saveTabs(); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  };
  g.ondblclick = () => { if (key === 'x' || key === 'y') set(0.5, 0.5); else { colsOf(n).fill(1 / n); applySplitSizes(pane, n); placeGrips(pane); } saveTabs(); };
  return g;
}
const SPLIT_MAX = 4;
// 묶음 여러 개 (S.groups: { ids, name, color }): a tab is in one group at most; the group of the selected tab is the one on screen
const GCOL = [null, '#5b9dff', '#4fc28a', '#c792ea', '#f2c94c', '#8b93a1']; // a group's colour: null = the theme's accent
const gOf = (id) => S.groups.find((g) => g.ids.includes(id)) || null;
const curG = () => gOf(S.sel);
const gName = (g) => g.name || `묶음 ${S.groups.indexOf(g) + 1}`;
const pruneGroups = () => { S.groups = S.groups.filter((g) => g.ids.length >= (groupTeam(g) ? 1 : 2)); };
const groupShown = () => !!(S.view === 'sessions' && S.tab === 'terminal' && groupSessions()); // panes on screen (a team with only its lead shows alone)
const panesOn = () => (groupShown() && groupSessions()?.map((s) => s.sessionId).join()) || ''; // the panes on screen now
const groupSessions = () => { const all = [...S.local, ...S.sessions], g = (curG()?.ids || []).map((id) => all.find((s) => s.sessionId === id)).filter(Boolean); return g.length >= 2 ? g : null; };
function setGroup(ids, g = curG(), layout) { // the panes of group g (null: a new group); null or fewer than two ends it. The tabs leave any other group
  ids = [...new Set(ids || [])].slice(0, SPLIT_MAX);
  if (!S.groups.includes(g)) g = null; // gone while its menu was open: a new group
  for (const x of S.groups) if (x !== g) x.ids = x.ids.filter((id) => !ids.includes(id));
  if (!g && ids.length >= 2) S.groups.push(g = { ids, color: GCOL.find((c) => !S.groups.some((x) => x.color === c)) ?? null });
  if (g) g.ids = ids;
  if (g && layout) Object.assign(g, { layout, sizes: g.sizes || sizesOf() });
  pruneGroups();
  if (ids.length >= 2) { for (const id of ids) if (!S.tabs.includes(id) && !S.held.some((h) => h.id === id)) S.tabs.push(id); if (!ids.includes(S.sel)) S.sel = ids.filter((id) => S.tabs.includes(id)).at(-1) ?? S.sel; S.tab = 'terminal'; if (S.view !== 'sessions') setView('sessions'); }
  renderTabs(); renderDetail();
}
const addSplit = (id, g = curG()) => setGroup(g ? [...g.ids.filter((x) => x !== id), id] : [S.sel, id], g); // joins as the last pane
// tab `from` over the terminals at x, y: what letting go here makes and the place it would take; { no } says why not. at: the places as measured
// (tabdrag.js), was: the plan shown now
function dropPlan(from, x, y, at, was) {
  const g = curG(), ids = groupSessions()?.map((s) => s.sessionId) || [S.sel]; // only the panes on screen
  if (ids.length < 2 && from === S.sel) return { no: '지금 보고 있는 세션입니다. 다른 탭을 끌어 오세요' };
  if (groupTeam(g) || teamOf(from)) return { no: '협업 묶음은 끌어서 바꿀 수 없습니다' };
  if (!ids.includes(from) && (g?.ids.length || 1) >= SPLIT_MAX) return { no: `나란히 보기는 ${SPLIT_MAX}개까지입니다` };
  const far = ({ r }) => Math.max(r.left - x, x - r.right, 0) + Math.max(r.top - y, y - r.bottom, 0), col = at.cols.reduce((a, c) => (!a || far(c) < far(a) ? c : a), null); // over a gap: the nearest pane
  const to = col ? col.id : S.sel, r = col ? col.r : at.r; if (from === to) return null;
  const side = sideAt((x - r.left) / r.width, (y - r.top) / r.height, was?.to === to ? was.side : null), plan = dropOn(ids, zOf().layout, from, to, side);
  return plan && { ...plan, to, side, cell: cellsOf(plan.layout, plan.ids.length, g ? zOf().sizes : sizesOf())[plan.ids.indexOf(from)] };
}
function dropTo(id, p) {
  const g = curG();
  S.picker = false; S.sel = id; S.unseen.delete(id); if (freshDone.delete(id)) renderSessBtn();
  setGroup([...p.ids, ...(g?.ids || []).filter((x) => !p.ids.includes(x))], g, p.layout); // a pane waiting for its 원격 PC stays in the group
}
const dropSplit = (id) => { const g = gOf(id); setGroup(g.ids.filter((x) => x !== id), g); };
// 협업 모드 (src/team.js): a team is the group — lead first, in the team's order (the numbers its tools use). The selected tab's team
// takes the group when opened (force); otherwise a team already shown just follows its members (one added, one taken out)
const teamOf = (id) => { const s = S.sessions.find((x) => x.sessionId === id); return s ? S.teams.find((t) => t.members.some((m) => m.short === s.short)) : null; };
const teamMember = (t, id) => { const s = S.sessions.find((x) => x.sessionId === id); return s && t.members.find((m) => m.short === s.short); };
const teamIds = (t) => t.members.map((m) => S.sessions.find((s) => s.short === m.short)?.sessionId).filter(Boolean);
const groupTeam = (g = curG()) => (g?.ids || []).map(teamOf).find(Boolean) || null;
function syncTeam(force) {
  for (const t of new Set([...S.groups.map((g) => groupTeam(g)), force && teamOf(S.sel)].filter(Boolean))) {
    const ids = teamIds(t), g = S.groups.find((x) => groupTeam(x) === t);
    if (!ids.length) continue;
    for (const id of ids) if (!S.tabs.includes(id)) S.tabs.push(id);
    for (const x of S.groups) if (x !== g) x.ids = x.ids.filter((id) => !ids.includes(id));
    if (g) g.ids = ids; else S.groups.push({ ids, color: null });
  }
  pruneGroups();
}
async function endTeam(t) { // the sessions and tabs stay; their ccm tools answer that the team is over
  const ids = teamIds(t);
  S.teams = await api.teamEnd(t.id);
  S.groups = S.groups.filter((g) => !g.ids.some((id) => ids.includes(id)));
  renderTabs(); renderDetail();
}
// ⌘\ or the ＋ 창 button opens an empty pane with a picker: the user chooses which tab or session goes there
function toggleSplit() {
  if (S.picker) { S.picker = false; return renderDetail(); }
  if (curG()) return setGroup(null);
  if (cur()) openPicker();
}
function openPicker() { S.picker = true; S.tab = 'terminal'; if (S.view !== 'sessions') setView('sessions'); renderDetail(); }
function pickSplit(id) { S.picker = false; const g = curG(), ids = g ? [...g.ids, id] : [S.sel, id]; S.sel = id; setGroup(ids, g); } // the new pane becomes the active one
function pickerPane(taken) {
  const all = [...S.local, ...S.sessions].filter((x) => !taken.includes(x.sessionId) && !x.starting);
  const list = el('div', { class: 'pick-list' });
  const row = (x) => el('div', { class: 'pick-row', onclick: () => pickSplit(x.sessionId) },
    el('span', { class: `glyph ${activity(x)}${fresh(x)} ${x.live || x.local ? 'live' : 'off'}` }), el('span', { class: 'name', text: x.name }), el('span', { class: 'path', text: shortPath(x.cwd) }));
  const draw = (q = '') => {
    const hit = all.filter((x) => !q || `${x.name} ${x.cwd}`.toLowerCase().includes(q.toLowerCase()));
    const open = S.tabs.map((id) => hit.find((x) => x.sessionId === id)).filter(Boolean), rest = hit.filter((x) => !S.tabs.includes(x.sessionId)).slice(0, 60);
    list.replaceChildren(...(open.length ? [el('h4', { text: '열린 탭' }), ...open.map(row)] : []), ...(rest.length ? [el('h4', { text: '다른 세션' }), ...rest.map(row)] : []),
      ...(!open.length && !rest.length ? [el('div', { class: 'empty', text: '고를 세션이 없습니다' })] : []));
  };
  const input = el('input', { placeholder: '이 창에 열 세션 검색…', oninput: () => draw(input.value),
    onkeydown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); toggleSplit(); } else if (e.key === 'Enter') list.querySelector('.pick-row')?.click(); } });
  draw();
  requestAnimationFrame(() => input.focus());
  return el('div', { class: 'split-col picker' }, input, list, el('div', { class: 'split-tools' }, el('button', { 'data-tip': '취소 (Esc)', onclick: toggleSplit }, svgIcon(ICON.x))));
}
// the active pane moves to the first place (the tall one in the 1+2 tile); already first → it trades with the second
function swapSplit(id = S.sel) {
  const g = gOf(id);
  if (!g || groupTeam(g)) return;
  const rest = g.ids.filter((x) => x !== id);
  g.ids = g.ids[0] === id ? [rest[0], id, ...rest.slice(1)] : [id, ...rest];
  renderTabs(); renderDetail();
}
const LAY = { tile: (n) => (n === 2 ? ['halves', '좌우'] : n === 3 ? ['tile', '긴 창 왼쪽 + 짧은 창 2'] : ['grid', '2×2']), flip: () => ['tileR', '긴 창 오른쪽 + 짧은 창 2'], cols: (n) => ['cols', `세로로 긴 창 ${n}열`], rows: (n) => ['rows', n === 2 ? '위아래' : `가로로 긴 창 ${n}줄`] };
const nextLay = (n) => { const l = layoutsOf(n); return l[(l.indexOf(layOf(n)) + 1) % l.length]; };
function toggleLayout() { const n = (groupSessions()?.length || 1) + (S.picker ? 1 : 0); if (n < 2) return; zOf().layout = nextLay(n); saveTabs(); renderDetail(); }
// the active side follows focus (a click into the other terminal, or ⌘⌥←/→) without rebuilding the pane
function activatePane(id, refocus = true) { // refocus false: the click already put focus where the user wants it (terminal or its shell)
  const t = S.terms.get(id);
  if (id === S.sel || !curG()?.ids.includes(id)) { if (refocus) t?.term.focus(); return; }
  const was = S.sel;
  S.sel = id; S.unseen.delete(id); if (freshDone.delete(id)) renderSessBtn();
  const paint = () => {
    renderTabs(); renderSessionList();
    for (const c of document.querySelectorAll('.split-col')) c.classList.toggle('on', c.dataset.id === id);
    const s = cur(); renderAddr();
    renderShellPanel(); if (typeof syncBrowserPane === 'function') syncBrowserPane(s);
    $('#session-detail .shell-toggle')?.replaceWith(shellToggleBtn());
    if (refocus) t?.term.focus();
  };
  // the browser comes, goes or changes hands: the panes fold and unfold round it (browser.js slide)
  if (typeof BR !== 'undefined' && (BR.get(was)?.open || BR.get(id)?.open)) slide(paint); else paint();
}
// 나란히 보기 with the browser: a pane folded below the one using it shows its head — state, 「입력」, what it is doing
function paintFolds() {
  const all = [...S.local, ...S.sessions];
  for (const f of document.querySelectorAll('.split-col > .fold')) {
    const id = f.parentElement.dataset.id, x = all.find((s) => s.sessionId === id);
    if (x) f.replaceChildren(el('span', { class: `glyph ${activity(x)}${fresh(x)} ${x.live || x.local ? 'live' : 'off'}` }), el('b', { text: `${'①②③④'[curG()?.ids.indexOf(id)] || ''} ${x.name}` }),
      ...(S.unseen.has(id) ? [el('span', { class: 'pill', text: '입력' })] : []), el('small', { text: x.job?.needs || x.job?.detail || '' })); // replaceChildren would print a null
  }
}
function focusSplit(dir) { const g = groupShown() && groupSessions()?.map((s) => s.sessionId); if (!g) return; const n = g.length, i = g.indexOf(S.sel); activatePane(g[(i + (dir === 'right' ? 1 : n - 1)) % n]); } // wraps around; only the panes on screen
// 세션 목록의 범위 :: 로컬 (이 PC, 기본) · 원격 (원격 PC 의 세션) · 전체. 원격 세션이 하나도 없으면 고를 것이 없어 숨긴다. 숫자는 지금 찾는 말에 맞는 것
const sessScope = () => { try { return localStorage.getItem('sessScope') || 'local'; } catch { return 'local'; } };
function sessHead(scope, here, far, shown) {
  const seg = $('#sess-scope'); seg.hidden = !S.sessions.some(isAway);
  seg.replaceChildren(...[['local', '로컬', here], ['remote', '원격', far], ['all', '전체', here + far]].map(([k, t, n]) => el('button', { type: 'button', 'aria-pressed': String(k === scope), 'data-k': k,
    onclick: () => { try { localStorage.setItem('sessScope', k); } catch { /* this run only */ } renderSessionList(); $(`#sess-scope [data-k="${k}"]`)?.focus(); } }, t, el('small', { text: String(n) }))));
  const live = shown.filter((s) => s.live).length;
  $('#sess-sum').textContent = `${shown.length}개${live ? ` · 실행 중 ${live}` : ''}`;
}
// 예약이 만든 세션은 예약 창의 기록에 있다: 목록에는 답을 기다리거나 탭으로 연 것만 (찾기에는 모두)
const schedQuiet = (s) => s.sched && !needsInput(s) && !S.tabs.includes(s.sessionId);
function renderSessionList() {
  const list = $('#session-list');
  list.replaceChildren();
  const group = (title, arr) => {
    if (!arr.length) return;
    const rows = [], add = (s, depth = 0, last = false) => { // a maker's sessions follow it, whatever their own group
      const k = depth < 4 ? kids.get(s.sessionId) || [] : [];
      rows.push(sessionRow(s, { depth, last, subs: k.length }));
      k.forEach((c, i) => add(c, depth + 1, i === k.length - 1));
    };
    for (const s of arr) add(s);
    list.append(el('div', { class: 'group-title' }, title, el('span', { text: String(rows.length) })));
    for (const r of rows) { r.style.setProperty('--i', list.childElementCount); list.append(r); } // stagger index
  };
  const bucket = (s) => s.pinned ? 'pinned' : needsInput(s) ? 'needs'
    : activity(s) === 'working' ? 'working' : s.job ? 'done' : 'other';
  const by = {};
  const q = (S.sessFilter || '').toLowerCase();
  const match = (s) => !q || `${s.name} ${s.cwd} ${s.profile || ''} ${s.state || ''} ${s.status || ''} ${s.job?.needs || s.job?.detail || ''}`.toLowerCase().includes(q);
  const found = S.sessions.filter((s) => match(s) && (q || !schedQuiet(s))), far = found.filter(isAway).length, scope = S.sessions.some(isAway) ? sessScope() : 'all';
  const shown = scope === 'all' ? found : found.filter((s) => isAway(s) === (scope === 'remote')), ids = new Set(shown.map((s) => s.sessionId)), kids = new Map(); // maker → the sessions it made (ccm-send new), in the list
  for (const s of shown) if (s.madeById && s.madeById !== s.sessionId && ids.has(s.madeById)) { if (!kids.has(s.madeById)) kids.set(s.madeById, []); kids.get(s.madeById).push(s); }
  const nested = new Set([...kids.values()].flat().map((s) => s.sessionId));
  for (const s of shown) if (!nested.has(s.sessionId)) (by[bucket(s)] ||= []).push(s); // a maker missing from the list (ended, filtered): its sessions stay where they are, with ↳
  group('핀', by.pinned || []);
  group('입력 대기', by.needs || []);
  group('작업 중', by.working || []);
  group('완료', by.done || []);
  group('지난 대화', by.other || []); // only its transcript is left
  sessHead(scope, found.length - far, far, shown);
  if (!shown.length) list.append(el('div', { class: 'empty', text: q ? '찾는 세션이 없습니다' : '이 범위에 세션이 없습니다' }));
  renderCleanupBtn(); renderArchiveBtn();
  if (S.booted && !cur()) drawHome();
}
function drawHome() { // redrawn at every refresh: the scroll and the focused row stay
  const sec = $('#session-detail'), old = sec.querySelector('.home'), at = old ? [...old.querySelectorAll('button, .sess')].indexOf(document.activeElement) : -1, top = old?.scrollTop || 0;
  const home = homeView(); sec.replaceChildren(home); home.scrollTop = top;
  if (at >= 0) home.querySelectorAll('button, .sess')[at]?.focus({ preventScroll: true });
}
// no tab open: what waits, what runs, what was last touched
function homeView() {
  const all = S.sessions.filter((s) => !schedQuiet(s)).sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));
  const needs = all.filter(needsInput), work = all.filter((s) => !needs.includes(s) && activity(s) === 'working'), rest = all.filter((s) => !needs.includes(s) && !work.includes(s)).slice(0, 8);
  const box = (title, rows) => rows.length ? el('section', {}, el('h2', {}, title, el('span', { text: String(rows.length) })), el('div', { class: 'home-list' }, ...rows.map((s) => sessionRow(s)))) : null;
  const title = needs.length ? `${needs.length}개 세션이 답을 기다립니다` : work.length ? `${work.length}개 세션이 작업 중입니다` : all.length ? '이어서 할 세션을 고르세요' : '첫 세션을 시작해 보세요';
  return el('div', { class: 'home' }, el('h1', { text: title }),
    el('div', { class: 'home-acts' },
      el('button', { class: 'primary', text: `새 세션  ${kbd('⌘N')}`, onclick: () => openNewSession() }),
      el('button', { text: `세션 찾기  ${kbd('⌘K')}`, onclick: (e) => { e.stopPropagation(); $('#btn-sessions').click(); } }),
      el('button', { text: '워크스페이스', onclick: () => setView('workspace') })),
    box('답을 기다림', needs), box('작업 중', work), box('최근', rest));
}
// a branch label with how far it is from its upstream: dev* ↑6 ↓6. Paints what it already knew at once (no flicker on a re-render), then asks again.
const GIT = new Map(); // cwd → last answer (null: not a repository)
function gitMark(node, cwd, fallback = '', none = fallback) {
  const paint = (g) => { node.classList.toggle('dirty', !!g?.dirty); node.replaceChildren(...(g ? [g.branch + (g.dirty ? '*' : ''),
    g.ahead ? el('span', { class: 'g-up', text: ` ↑${g.ahead}`, 'data-tip': `올리지 않은 커밋 ${g.ahead}개 (push 필요)` }) : null,
    g.behind ? el('span', { class: 'g-dn', text: ` ↓${g.behind}`, 'data-tip': `원격에만 있는 커밋 ${g.behind}개 (pull 필요) · 마지막 fetch 기준` }) : null] : [g === null ? none : fallback]).filter(Boolean)); };
  paint(GIT.get(cwd));
  if (cwd) api.gitInfo(cwd).then((g) => { GIT.set(cwd, g); paint(g); }).catch(() => {});
  return node;
}
const projName = (s) => { const h = sessionHome(s); return h ? h.split(/[\\/]/).filter(Boolean).pop() || h : ''; };
function showProject(dir) { // the workspace, at that folder's card (the running ones sit at the top)
  setView('workspace');
  setTimeout(() => { const c = [...document.querySelectorAll('#workspace-detail [data-path]')].find((x) => x.dataset.path === dir); if (c) { c.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.classList.add('ws-flash'); setTimeout(() => c.classList.remove('ws-flash'), 1600); } }, 80);
}
function linksLabel(job) {
  if (!job) return '';
  const n = job.prs?.length || 0;
  const pr = n > 1 ? `${n} PRs` : n === 1 ? (job.prs[0].href?.includes('/merge_requests/') ? '!' : '#') + job.prs[0].id : '';
  return [pr, job.frames ? '⧉' + (job.frames > 1 ? job.frames : '') : ''].filter(Boolean).join(' ');
}
const isAway = (s) => String(s?.profile || '').startsWith('@'); // 원격 PC 의 세션 (src/machines.js): 폴더 · git 은 그 PC 에 있다
const hereDir = (s, d) => (isAway(s) ? null : d); // gitMark 가 이 PC 의 같은 경로를 읽지 않게
const isCodex = (s) => s?.provider === 'codex'; // Codex CLI 세션 :: 대화 · 통계 보기만 (1단계)
const isAgy = (s) => s?.provider === 'agy'; // Antigravity CLI 대화 (src/agy.js)
const noLimits = (s) => foreign(s) && !isCodex(s) && !isAgy(s); // 연결한 AI :: 한도 정보 없음
const foreign = (s) => isCli(s?.provider); // Claude 가 아닌 세션 :: CCMy · 메모리 · Claude 한도 · 채팅 없음
const cliName = (s) => (foreign(s) ? AGENTS[s.provider].name : 'Claude');
const agentName = cliName; // who works in that session (browser pane: who drives it)
// Mate 팀앱 「Claude 작업」 탭이 실행한 세션 (data.js mate): 이어 쓸 수는 있지만 여기서 쓴 내용은 Mate 화면에 안 나옴
const MATE_NOTE = 'Mate 팀앱 「Claude 작업」 탭이 실행한 세션입니다. 여기서 이어 쓴 내용은 Mate 화면에 보이지 않으니, 같은 세션에 Mate 와 동시에 지시하지 마세요.';
const mateBadge = (s) => s.mate ? el('span', { class: 'pbadge mate', text: 'Mate', 'data-tip': MATE_NOTE }) : null;
// 다른 세션이 ccm-send new 로 만든 세션 (main.js withOwners 의 madeBy · madeById): 사용자가 만든 것과 구별. 탭 위의 보라 선 · ↳, 목록은 만든 세션 밑 트리
const subTip = (s) => s.fork ? `포크 :: 「${S.sessions.find((x) => x.sessionId === s.madeById)?.name || '지운 세션'}」 의 대화를 복사해 갈라진 세션` : `${s.madeBy} 가 하위 일을 맡기려고 만든 세션 (ccm-send new)\n일이 끝나면 보관될 수 있습니다 · 오른쪽 클릭 › 보관`;
const subTwig = (s) => { if (!s.madeBy && !s.fork) return null; const i = svgIcon(s.fork ? ICON.fork : ICON.twig); i.classList.add('twig'); i.dataset.tip = subTip(s); return i; };
const SUBTREE = { mid: '<path d="M5 0v12a5 5 0 0 0 5 5h8"/><path d="M5 12v18"/>', last: '<path d="M5 0v12a5 5 0 0 0 5 5h8"/>' };
const profileBadge = (s) => foreign(s) ? el('span', { class: `pbadge ${AGENTS[s.provider].linked ? 'ai' : s.provider}`, ...(AGENTS[s.provider].linked && { style: `--ai:${AGENTS[s.provider].color}` }), text: cliName(s), 'data-tip': AGENTS[s.provider].tip })
  : (s.profile && s.profile !== 'default' ? el('span', { class: 'pbadge', text: s.profile, 'data-tip': `프로파일 ${s.profile} (${(S.profiles.find((p) => p.id === s.profile) || {}).dir || ''})` }) : null);
const cliKey = (s) => (foreign(s) ? s.provider : isProfileAi(s.profile) ? s.profile : 'claude'); // AGENTS 의 id
// 탭 맨 앞: 에이전트 로고가 상태 점을 겸함 — 작업 중이면 둘레를 호가 돌고, 입력 대기 · 완료는 테두리 색, 꺼지면 흑백. ⌘ 를 누르고 있으면 오른쪽 아래에 번호
// the turning ring of a working tab (style.css .arc): 33 steps drawn side by side, once per colour and shape, again when the theme's colours change
function arcStrips() {
  const css = getComputedStyle(document.documentElement), col = { '': css.getPropertyValue('--acc'), 'team-': css.getPropertyValue('--team'), 'dim-': css.getPropertyValue('--dim') };
  const key = JSON.stringify(col); if (key === arcStrips.key) return; arcStrips.key = key;
  const N = 33, W = 23, R = 3; // steps · css px of one · device px drawn for each css px (zoom, Retina)
  for (const [name, c] of Object.entries(col)) for (const [shape, r] of [['sq', 7.1], ['ro', W / 2]]) {
    const cv = Object.assign(document.createElement('canvas'), { width: N * W * R, height: W * R }), g = cv.getContext('2d'); g.scale(R, R);
    for (let i = 0; i < N; i++) {
      const ring = new Path2D(), x = i * W; ring.roundRect(x, 0, W, W, r); ring.roundRect(x + 1.75, 1.75, W - 3.5, W - 3.5, r - 1.75);
      const cone = g.createConicGradient((i / N) * 2 * Math.PI - Math.PI / 2, x + W / 2, W / 2), [lo, hi] = name === 'dim-' ? [0.08, 0.7] : [0.14, 1];
      for (const [at, a] of [[0, lo], [0.3, lo], [1, hi]]) cone.addColorStop(at, `rgba(${rgbOf(c)}, ${a})`);
      g.fillStyle = cone; g.fill(ring, 'evenodd');
    }
    document.documentElement.style.setProperty(`--arc-${name}${shape}`, `url(${cv.toDataURL()})`);
  }
}
const rgbOf = (c) => { const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d'); g.fillStyle = c.trim(); g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).join(','); };
const tabIcon = (s, st, n) => { const k = cliKey(s), bg = s.bgWork && st === 'idle' && !fresh(s); // bg: the turn is over but background work it started still runs
  const spin = (s.live || s.local) && (st === 'working' || st === 'busy' || bg), lap = bg ? 5500 : 2750; // the arc keeps the clock's phase, so a redrawn tab goes on turning instead of starting over
  return el('span', { class: `tic ${k}${AGENTS[k].iconShape === 'circle' ? ' round' : ''} ${st}${fresh(s)} ${s.live || s.local ? 'live' : 'off'}${bg ? ' bgw' : ''}`, 'data-tip': AGENTS[k].tab + (bg ? '\n턴은 끝남 · 백그라운드 작업 진행 중' : '') },
  el('img', { src: agentIcon(k), alt: '' }), spin ? el('i', { class: 'arc', style: `--tic-t:-${Date.now() % lap}ms` }) : null, n <= 9 ? el('span', { class: 'kn', text: String(n) }) : null); };
const brName = (s) => (s.gitBranch && s.gitBranch !== 'HEAD' ? s.gitBranch : '');
function sessionRow(s, { depth = 0, last = false, subs = 0 } = {}) { // depth · last · subs: the tree of sessions made by ccm-send new (renderSessionList)
  const st = activity(s);
  const detail = s.job?.needs || s.job?.detail || s.lastPrompt || s.job?.intent || '';
  const tree = depth ? (() => { const t = document.createElement('span'); t.innerHTML = `<svg class="tree" viewBox="0 0 18 30" style="margin-left:${(depth - 1) * 16}px">${last ? SUBTREE.last : SUBTREE.mid}</svg>`; t.firstChild.dataset.tip = subTip(s); return t.firstChild; })() : subTwig(s);
  return el('div', { class: 'sess' + (s.sessionId === S.sel ? ' sel' : '') + (depth ? ' child' : ''), 'data-tip': `${shortPath(s.cwd)}\n${detail}`, onclick: (e) => (e.altKey ? peekSession(s.sessionId) : openSession(s.sessionId)), oncontextmenu: (e) => showCtx(e, s),
    tabindex: '0', role: 'button', onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); openSession(s.sessionId); } } },
    el('span', { class: 'name' }, tree, el('span', { class: `glyph ${st}${fresh(s)} ${s.live ? 'live' : 'off'}` }), pickWho(s), pickPc(s), s.name, subs ? el('span', { class: 'subs', text: `sub ${subs}`, 'data-tip': `이 세션이 만들었거나 (ccm-send new) 여기서 포크한 세션 ${subs}개가 아래에 있습니다` }) : null, mateBadge(s), cliKey(s) === 'claude' && !isAway(s) ? profileBadge(s) : null, fresh(s) ? el('span', { class: 'pill ok', text: '완료' }) : null),
    // which project and branch: rows of one repository read alike without being grouped; the name leads to that folder in the workspace
    el('span', { class: 'proj' }, projName(s) ? el('u', { text: projName(s), 'data-tip': `${shortPath(sessionHome(s))}\n누르면 워크스페이스에서 이 폴더를 엽니다`, onclick: (e) => { e.stopPropagation(); menu.classList.remove('open'); showProject(sessionHome(s)); } }) : null,
      s.live ? gitMark(el('span', { class: 'pb' }), hereDir(s, sessionDir(s)), brName(s)) : el('span', { class: 'pb', text: brName(s) })), // only running sessions ask git: the list holds every old transcript too
    el('span', { class: 'detail', text: detail }),
    el('span', { class: 'links', text: linksLabel(s.job) }),
    el('span', { class: 'age', text: fmtAgo(s.lastActivity) }));
}

// ---- status line under the header: model | branch* | context/window | 5h % (reset) | 7d % | mode | MR ----
const modelLabel = (m = '') => { const x = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(m); return x ? `${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}${x[3] ? '.' + x[3] : ''}` : (m || ''); };
const fmtUntil = (iso) => { const ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return ''; const h = Math.floor(ms / 36e5), m = Math.floor((ms % 36e5) / 6e4); return h >= 24 ? `${Math.floor(h / 24)}d${h % 24}h` : h ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`; };
let usageCache = { at: 0, v: null };
async function getUsage() { if (Date.now() - usageCache.at > 60000) { usageCache = { at: Date.now(), v: await api.usage().catch(() => null) }; } return usageCache.v; }
// ---- account usage strip (sub-tab row): 5h / 7d / per-model (Fable) windows as mini gauges, refreshed every minute ----
function renderUsageStrip(box, u) {
  if (!u) { box.replaceChildren(el('span', { class: 'msg', text: '사용량 캐시 없음' })); return; }
  const items = u.cli ? u.scoped.map((s) => [s.label, s, s.desc]) // Codex 세션을 볼 때 :: Codex 계정 한도만
    : [['5h', u.fiveHour, '5시간 창'], ['7d', u.sevenDay, '7일 창'], ...(u.scoped || []).map((s) => [`${s.name} ${s.group === 'weekly' ? '7d' : s.group}`, s, `${s.name} 모델 ${s.group === 'weekly' ? '주간' : s.group} 한도`])];
  box.replaceChildren(...[...items.filter(([, w]) => w && typeof w.pct === 'number').map(([label, w, desc]) => {
    const cls = w.pct >= 90 ? 'bad' : w.pct >= 70 ? 'warn' : '';
    return el('span', { class: 'ug', 'data-tip': `${desc} 사용률 ${w.pct}%${w.resetsAt ? ` · ${fmtUntil(w.resetsAt) || '곧'} 뒤 초기화` : ''}${u.fetchedAt ? (u.cli ? `\n${u.cli === 'agy' ? 'agy usage' : 'Codex 기록'} ${fmtAgo(Date.parse(u.fetchedAt))} 기준 · ${u.cli === 'agy' ? '1분마다' : 'Codex 가 응답할 때마다'} 갱신` : `\n사용량 캐시 ${fmtAgo(u.fetchedAt)} 갱신 · Claude Code가 세션 중에 갱신`) : ''}` },
      el('span', { class: 'ug-l', text: label }), el('span', { class: 'ub' }, el('i', { class: cls, style: `width:${Math.min(100, w.pct)}%` })),
      el('b', { class: cls, text: `${w.pct}%` }), w.resetsAt ? el('span', { class: 'ug-r', text: fmtUntil(w.resetsAt) || '곧' }) : null);
  }), u.fallback ? el('span', { class: 'ug ug-note', text: u.scoped?.length ? '⚠ 오래된 값' : '⚠ 모델별 한도 못 읽음',
    'data-tip': `${u.fallback}\n${u.scoped?.length ? '' : '지금 값은 상태줄 캐시에서 온 것이라 모델별 한도(Fable 등)가 없습니다.\n'}${u.fetchedAt ? `마지막 갱신 ${fmtAgo(u.fetchedAt)}\n` : ''}세션에서 /usage 를 한 번 열면 갱신됩니다. 계속되면 /login 을 다시 해 주세요.` }) : null].filter(Boolean));
}
function usageStrip() { const box = el('div', { class: 'usage-strip' }); if (noLimits(cur())) return box; if (isAgy(cur())) agyUsage().then((u) => renderUsageStrip(box, u)); else if (isCodex(cur())) renderUsageStrip(box, codexUsage()); else getUsage().then((u) => renderUsageStrip(box, u)); return box; }
// Codex 계정 한도 :: Codex 기록의 token_count.rate_limits (Codex /status 와 같은 값), 가장 최근에 기록된 세션 것. 창 길이로 5h · 7d 를 붙인다
function codexUsage() {
  const l = S.sessions.filter((s) => isCodex(s) && s.codexLimits).map((s) => s.codexLimits).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  if (!l) return null;
  const win = (w) => w && typeof w.used_percent === 'number' ? { pct: Math.round(w.used_percent), resetsAt: w.resets_at ? new Date(w.resets_at * 1000).toISOString() : null, min: w.window_minutes } : null;
  const ws = [win(l.primary), win(l.secondary)].filter(Boolean), label = (m) => (m === 300 ? '5h' : m === 10080 ? '7d' : m >= 1440 ? `${Math.round(m / 1440)}d` : `${Math.round(m / 60)}h`);
  return { cli: 'Codex', fetchedAt: l.at, scoped: ws.map((w) => ({ ...w, label: `Codex ${label(w.min)}`, desc: `Codex ${label(w.min)} 한도` })) };
}
// the shown Codex strip follows the session list (its limits come with it), drawn again only when a number or the time left differs
function codexStrip() {
  const box = $('.usage-strip'); if (!box || !isCodex(cur())) return;
  const u = codexUsage(), say = JSON.stringify(u && u.scoped.map((w) => [w.label, w.pct, fmtUntil(w.resetsAt)]));
  if (box.dataset.say !== say) { box.dataset.say = say; renderUsageStrip(box, u); }
}
// agy 계정 한도 :: agy usage (src/agy.js usage) 를 1분 캐시. 묶음 이름 (Gemini Models) · 창 (weekly → 7d)
let agyUsageCache = { at: 0, p: null };
async function agyUsage() {
  if (Date.now() - agyUsageCache.at > 60000) agyUsageCache = { at: Date.now(), p: api.agyUsage().catch(() => null) }; // the promise: the strip and the account popover share one run
  const l = await agyUsageCache.p, win = (w) => ({ weekly: '7d', daily: '1d' }[w] || w);
  return l && { cli: 'agy', fetchedAt: l.at, scoped: l.windows.map((w) => ({ ...w, label: `${w.name.replace(/ Models?$/, '')} ${win(w.window)}`, desc: `agy ${w.name} ${win(w.window)} 한도` })) };
}
setInterval(() => { const box = $('.usage-strip'); if (!box || isCodex(cur()) || noLimits(cur())) return; if (isAgy(cur())) { agyUsage().then((u) => renderUsageStrip(box, u)); return; } usageCache.at = 0; getUsage().then((u) => renderUsageStrip(box, u)); }, 60000);
function statusLine(s) {
  const sep = () => el('span', { class: 'sl-sep', text: '|' });
  const line = el('div', { class: 'statusline' });
  const win = s.ctxWindow || (/haiku/.test(s.lastModel || '') ? 200000 : 1000000);
  const jobPr = s.job?.prs?.length ? s.job.prs[s.job.prs.length - 1] : null; // the daemon's link scan covers the whole transcript
  const pr = s.pr || (jobPr ? { number: jobPr.id, url: jobPr.href } : null);
  const ctxPct = s.lastContext ? s.lastContext / win : 0;
  line.append(...[
    el('span', { class: 'sl-model', text: modelLabel(s.lastModel) || '모델 ?' }), sep(),
    el('span', { class: 'sl-branch', text: s.gitBranch && s.gitBranch !== 'HEAD' ? s.gitBranch : '…' }), sep(),
    s.lastContext ? el('span', { class: 'sl-ctx' + (ctxPct > 0.8 ? ' warn' : ''), 'data-tip': '현재 대화의 컨텍스트 크기 (마지막 응답의 입력 토큰) / 모델 컨텍스트 한도', text: `${fmtTok(s.lastContext)}/${fmtTok(win)}` }) : el('span', { class: 'sl-ctx', text: '컨텍스트 ?' }), sep(),
    s.profile && s.profile !== 'default' ? el('span', { class: 'sl-usage', text: `프로파일 ${s.profile}`, 'data-tip': '이 세션은 별도 설정 폴더(프로파일)에서 실행됩니다 · 계정 사용량은 기본 프로파일만' }) : el('span', { class: 'sl-usage', text: '5h · 7d …' }),
    s.permissionMode ? [sep(), el('span', { class: 'sl-mode' + (s.permissionMode === 'auto' ? ' auto' : ''), text: `${s.permissionMode} mode` })] : null,
    pr?.url ? [sep(), el('a', { class: 'sl-pr', href: pr.url, target: '_blank', 'data-tip': pr.url, text: `${/merge_requests/.test(pr.url) ? 'MR !' : 'PR #'}${pr.number}` })] : null,
    (s.job?.prs?.length || 0) > 1 ? el('span', { class: 'msg', text: ` (+${s.job.prs.length - 1})` }) : null,
  ].flat().filter((x) => x != null));
  gitMark(line.querySelector('.sl-branch'), hereDir(s, s.workCwd || s.cwd), brName(s) || '…', brName(s) || 'no git');
  if (!s.profile || s.profile === 'default') getUsage().then((u) => { const e = line.querySelector('.sl-usage'); if (!e) return; if (!u) { e.textContent = '사용량 캐시 없음'; return; }
    e.replaceChildren(
      el('span', { 'data-tip': `5시간 창 사용률 · ${fmtUntil(u.fiveHour.resetsAt) || '곧'} 뒤 초기화` }, '5h ', el('b', { class: u.fiveHour.pct >= 80 ? 'warn' : '', text: `${u.fiveHour.pct}%` }), ` (${fmtUntil(u.fiveHour.resetsAt)})`),
      ' | ',
      el('span', { 'data-tip': `7일 창 사용률 · ${fmtUntil(u.sevenDay.resetsAt) || '곧'} 뒤 초기화` }, '7d ', el('b', { class: u.sevenDay.pct >= 80 ? 'warn' : '', text: `${u.sevenDay.pct}%` }), ` (${fmtUntil(u.sevenDay.resetsAt)})`)); });
  const last = el('div', { class: 'statusline last-prompt' }, el('span', { class: 'sl-sep', text: '▸' }), ` ${s.historyLastTs ? new Date(s.historyLastTs).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''} ${(s.lastPrompt || '').replace(/\s+/g, ' ').slice(0, 160)}`);
  return [line, s.lastPrompt ? last : null];
}

function buildHead(s) {
  const actions = [];
  if (s.kind === 'background' && s.live) {
    actions.push(el('button', { text: '중지', onclick: () => act('stop', s) }), el('button', { text: '재시작', onclick: () => act('respawn', s) }));
  } else if (s.kind === 'background') {
    actions.push(el('button', { text: '재시작', onclick: () => act('respawn', s) }), el('button', { class: 'danger', text: '삭제', onclick: () => deleteFlow(s) }));
  }
  if (s.job) actions.unshift(el('button', { text: s.pinned ? '★ 핀 해제' : '☆ 핀', onclick: () => api.setPinned(s.short, !s.pinned, s.profile).then(loadSessions) }));
  if (!s.local || s.chatNew) actions.unshift(el('button', { class: typeof BR !== 'undefined' && brOn(s) ? 'toggled' : '', text: '브라우저', 'data-tip': '오른쪽에 브라우저 패널 (요소 선택 → Claude에 전달)', onclick: () => toggleBrowser(s) }));
  return el('div', { class: 'detail-head', id: 'detail-head' },
    el('h2', {}, s.name, mateBadge(s), profileBadge(s)),
    el('span', { class: 'path', text: `${shortPath(s.cwd)}  ·  ${s.sessionId}` }),
    el('span', { class: 'badge' + (s.live ? ' live' : ''), text: (typeof CH !== 'undefined' && CH.has(s.sessionId)) ? `live · 챗 (SDK) · ${s.status || ''}` : s.live ? `live · ${s.kind} · ${s.status || ''} ${s.state || ''}` : (s.kind || 'transcript') }),
    s.version ? el('span', { class: 'badge' + (S.cliVersion && s.version !== S.cliVersion ? ' warn' : ''), text: `v${s.version}`, 'data-tip': S.cliVersion && s.version !== S.cliVersion ? `설치된 Claude Code는 v${S.cliVersion} · 세션 목록 위쪽에서 재시작` : '이 세션이 실행 중인 Claude Code 버전' }) : null,
    s.size ? el('span', { class: 'badge', text: fmtBytes(s.size) }) : null,
    s.prompts ? el('span', { class: 'badge', text: `${s.prompts} prompts` }) : null,
    el('span', { class: 'actions' }, ...actions),
    ...(s.local ? [] : statusLine(s)));
}
// Motion on a switch. The page is rebuilt on every render, so nothing can transition by itself: the sub-tab marker is a separate
// element that slides from where it was, and the pane comes in from the side the new tab or sub-tab lies on.
const SUBTABS = ['terminal', 'transcript', 'stats', 'memory'];
function moveIn(seg, pane, s) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, ease = 'cubic-bezier(.16,1,.3,1)', was = moveIn.was || {};
  const b = seg?.querySelector('button.active');
  if (b) {
    const cs = getComputedStyle(b), ind = el('i', { class: 'seg-ind' }), to = { left: b.offsetLeft + 'px', width: b.offsetWidth + 'px' };
    Object.assign(ind.style, { background: cs.background, boxShadow: cs.boxShadow, borderRadius: cs.borderRadius, top: b.offsetTop + 'px', height: b.offsetHeight + 'px', ...to });
    seg.classList.add('has-ind'); seg.prepend(ind);
    if (!calm && was.ind && was.ind.left !== to.left) {
      const glide = { duration: 260, easing: 'cubic-bezier(.4,0,.2,1)' }, dim = getComputedStyle(seg.querySelector('button:not(.active)')).color, lit = cs.color; // lit is read now: cs is live and turns dim once the label starts fading in
      // even pace: an ease-out jumps most of the way in the first frames
      ind.animate([was.ind, to], glide);
      b.animate([{ color: dim }, { color: lit }], glide); // the labels trade brightness while the marker travels
      seg.querySelectorAll('button')[SUBTABS.indexOf(was.tab)]?.animate([{ color: lit }, { color: dim }], glide);
    }
    moveIn.ind = to;
  }
  const now = { id: s.sessionId, tab: S.tab, ind: moveIn.ind };
  const dir = was.id && was.id !== now.id ? Math.sign(S.tabs.indexOf(now.id) - S.tabs.indexOf(was.id)) || 1 : was.tab !== now.tab && was.id ? Math.sign(SUBTABS.indexOf(now.tab) - SUBTABS.indexOf(was.tab)) : 0;
  // the terminal only slides: fading it from nothing shows whatever is behind it for a moment (the desktop, with a see-through window), which reads as a flash
  const term = pane.classList.contains('term');
  if (!calm && dir) pane.animate([{ ...(term ? {} : { opacity: 0 }), transform: `translateX(${dir * (term ? 10 : 16)}px)` }, { ...(term ? {} : { opacity: 1 }), transform: 'none' }], { duration: term ? 180 : 220, easing: ease });
  moveIn.was = now;
}
// claude.ai artifacts the shown session made (data.js s.arts) :: asked when it is opened, then once a minute at most while its transcript grows
const ARTS = new Map(); // sessionId → { mtime, at, list }
function artsOf(s) {
  if (s.local || foreign(s)) return [];
  const c = ARTS.get(s.sessionId) || { list: [] };
  const left = 60000 - (Date.now() - (c.at || 0));
  if (c.mtime !== s.mtime && left > 0) c.wait ||= setTimeout(() => { c.wait = 0; if (S.sel === s.sessionId) renderAddr(); }, left);
  else if (c.mtime !== s.mtime) {
    ARTS.set(s.sessionId, { list: c.list, mtime: s.mtime, at: Date.now() });
    api.sessionStats(s.sessionId).then((st) => { const list = st?.arts || [], e = ARTS.get(s.sessionId), same = JSON.stringify(list) === JSON.stringify(e.list); e.list = list; if (!same && S.sel === s.sessionId) renderAddr(); }).catch(() => {});
  }
  return c.list;
}
const artLink = (a, text) => el('a', { class: 'art', href: a.url, target: '_blank', 'data-tip': `${a.title}\nclaude.ai 아티팩트 · 기본 브라우저에서 열기`, text });
// the address pill of the tool row: where the shown session lives and how it is doing; a click unfolds the full head under it
const VIEW_NAME = { memory: '메모리', stats: '통계', workspace: '워크스페이스' };
// the tool row's right side and the row under it: icon buttons like the left side's; the name is in the tooltip, a count on the corner
const toolBtn = (icon, name, { cls = '', n = 0, ...o } = {}) => el('button', { class: `icon sq tool ${cls}`, 'aria-label': n ? `${name} ${n}` : name, 'data-tip': name, ...o }, svgIcon(icon), n ? el('span', { class: 'cnt' }, el('i', { text: String(n) })) : null);
const artIcon = (a) => { const x = artLink(a, ''); x.classList.add('icon'); x.setAttribute('aria-label', '아티팩트'); x.dataset.tip = `아티팩트 · ${x.dataset.tip}`; x.append(svgIcon(ICON.art)); return x; };
function renderAddr() {
  const s = S.view === 'sessions' ? cur() : null, a = $('#addr'), pop = $('#addr-pop');
  if (!s) { S.addrOpen = false; a.disabled = true; a.replaceChildren(el('span', { class: 'an', text: VIEW_NAME[S.view] || '세션을 고르면 여기에 폴더와 상태가 보입니다' })); $('#addr-acts').replaceChildren(); pop.hidden = true; a.classList.remove('open'); return; }
  const win = s.ctxWindow || (/haiku/.test(s.lastModel || '') ? 200000 : 1000000), branch = el('span', { class: 'ab', text: brName(s) });
  if (!s.local) gitMark(branch, hereDir(s, s.workCwd || s.cwd), brName(s));
  a.classList.toggle('swap', renderAddr.id !== s.sessionId); renderAddr.id = s.sessionId; // only another session slides in, not every refresh
  a.disabled = false; a.classList.toggle('open', !!S.addrOpen); a.setAttribute('aria-expanded', String(!!S.addrOpen)); a.dataset.tip = S.addrOpen ? '' : `${s.name}\n누르면 세션 정보를 펼칩니다`;
  a.replaceChildren(isAway(s) ? profileBadge(s) : '', el('span', { class: 'ap', text: shortPath(s.cwd) }), branch, // 원격 PC 의 세션: 경로가 그 PC 의 것임을 앞에
    el('span', { class: 'badge' + (s.live ? ' live' : ''), text: s.live ? `live · ${s.status || s.state || ''}`.replace(/ · $/, '') : (s.kind || 'transcript') }),
    el('span', { class: 'ar' }, modelLabel(s.lastModel) || '', s.lastContext ? el('span', { class: s.lastContext / win > 0.8 ? 'warn' : '', text: `${fmtTok(s.lastContext)}/${fmtTok(win)}` }) : null, s.permissionMode ? el('span', { class: s.permissionMode === 'auto' ? 'auto' : '', text: `${s.permissionMode} mode` }) : null),
    el('span', { class: 'ac', text: S.addrOpen ? '⌃' : '⌄' }));
  const arts = artsOf(s);
  $('#addr-acts').replaceChildren(...[
    arts.length === 1 ? artIcon(arts[0]) : arts.length ? toolBtn(ICON.art, '아티팩트', { cls: 'art', n: arts.length, onclick: () => { S.addrOpen = true; renderAddr(); } }) : null,
    !s.local || s.chatNew ? brButton(s) : null,
    s.job ? toolBtn(ICON.star, s.pinned ? '핀 해제' : '핀', { cls: s.pinned ? 'pinned' : '', onclick: () => api.setPinned(s.short, !s.pinned, s.profile).then(loadSessions) }) : null].filter(Boolean));
  pop.hidden = !S.addrOpen; if (S.addrOpen) pop.replaceChildren(buildHead(s), arts.length ? el('div', { class: 'arts' }, el('span', { text: '아티팩트' }), ...[...arts].reverse().map((a) => artLink(a, a.title))) : '');
}
$('#addr').onclick = () => { S.addrOpen = !S.addrOpen; renderAddr(); };
document.addEventListener('mousedown', (e) => { if (S.addrOpen && !$('#addr-wrap').contains(e.target)) { S.addrOpen = false; renderAddr(); } }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.addrOpen) { S.addrOpen = false; renderAddr(); } });
function renderDetail() {
  if (typeof treeSync === 'function') treeSync();
  renderAddr();
  const s = cur();
  const sec = $('#session-detail');
  if (!s) { drawHome(); if (typeof syncBrowserPane === 'function') syncBrowserPane(null); return; }
  if (S.tab === 'shell') S.tab = 'terminal'; // the shell is a bottom panel now, not a sub-tab
  if (foreign(s) && S.tab === 'memory') S.tab = 'transcript'; // 메모리는 Claude 것
  const tabs = el('div', { class: 'tabs' }, el('div', { class: 'seg' }, ...(foreign(s) ? [['terminal', '터미널'], ['transcript', '대화'], ['stats', '통계']] : [['terminal', '터미널'], ['transcript', '대화'], ['stats', '통계'], ['memory', '메모리']]).map(([k, label]) =>
    el('button', { class: k === S.tab ? 'active' : '', text: label, onclick: () => { S.tab = k; renderDetail(); } }))),
    usageStrip(), typeof planBtn === 'function' ? planBtn(s) : null, shellToggleBtn()); // 편성 (squad.js)
  const pane = el('div', { class: 'pane' + (S.tab === 'terminal' ? ' term' : '') });
  const squad = el('div', { id: 'squad' }); squad.hidden = true; // 편대: 이 세션이 맡긴 하위 세션 카드 (squad.js)
  sec.replaceChildren(squad, tabs, pane); // the session head lives in the tool row now (renderAddr)
  if (typeof renderSquad === 'function') renderSquad(true);
  moveIn(tabs.querySelector('.seg'), pane, s);
  renderShellPanel();
  if (typeof syncBrowserPane === 'function') syncBrowserPane(s);
  const group = S.tab === 'terminal' ? groupSessions() : null;
  const picking = S.tab === 'terminal' && S.picker && (group?.length || 1) < SPLIT_MAX;
  if (!picking) S.picker = false;
  if (group || picking) {
    const shown = group || [s], n = shown.length + (picking ? 1 : 0);
    pane.classList.add('split', `n${n}`, `lay-${layOf(n)}`);
    if (group && curG().color) pane.style.setProperty('--gc', curG().color); // the panes' band in the group's colour
    applySplitSizes(pane, n);
    tabs.insertBefore(el('button', { class: 'split-layout ico', 'data-tip': `배치 바꾸기 (⌘⌥\\) · 지금: ${LAY[layOf(n)](n)[1]} → ${LAY[nextLay(n)](n)[1]}\n탭을 터미널 가장자리로 끌어다 놓아도 됩니다`, onclick: toggleLayout }, svgIcon(ICON[LAY[layOf(n)](n)[0]])), tabs.lastChild);
    const gt = group && groupTeam();
    if (group && !picking && n < SPLIT_MAX && !gt) tabs.insertBefore(el('button', { class: 'split-layout ico', 'data-tip': '창 추가 · 빈 창을 열고 세션을 골라 넣기', onclick: openPicker }, svgIcon(ICON.addPane)), tabs.lastChild);
    shown.forEach((x, i) => {
      const tm = gt && teamMember(gt, x.sessionId);
      const col = el('div', { class: 'split-col' + (x.sessionId === S.sel ? ' on' : '') + (isAway(x) ? ' away' : '') + (tm ? ' team' : ''), 'data-id': x.sessionId, onfocusin: () => { if (x.sessionId !== S.sel) activatePane(x.sessionId, false); },
        onclick: () => { if (x.sessionId !== S.sel && pane.classList.contains('focus')) activatePane(x.sessionId); } }, el('div', { class: 'fold' })); // a folded pane: its head opens it
      col.style.viewTransitionName = `split-${i}`; // style.css: slides as one picture
      pane.append(col);
      showTerminal(x, col, x.sessionId === S.sel && !picking);
      const bar = S.terms.get(x.sessionId)?.bar; // the pane's head: ① · name · 원격 PC (hidden by CSS when the terminal shows alone: the address row names it)
      if (bar) { bar.querySelector('.pane-id')?.remove(); bar.children[0].after(el('span', { class: 'pane-id' }, el('span', { class: 'num', text: '①②③④'[i] }), el('span', { class: 'name', text: x.name }),
        tm ? el('span', { class: 'role' + (tm.lead ? ' lead' : ''), text: tm.role }) : null, tm?.model ? el('span', { class: 'model', text: tm.model }) : null,
        isAway(x) ? el('span', { class: 'mach', 'data-tip': `원격 PC ${x.machine} 의 세션` }, svgIcon(ICON.pc), x.machine) : null)); }
      if (group && S.paneShells.has(x.sessionId)) { const f = S.focusShell === x.sessionId; col.append(shellPanel(x, col, { key: 'shellHPane', def: 170, min: 80, room: 100, focus: f })); }
      if (group) col.append(el('div', { class: 'split-tools' },
        el('button', { class: S.paneShells.has(x.sessionId) ? 'toggled' : '', 'data-tip': '이 창의 셸 열기/숨기기 (⌃`)', onclick: () => toggleShell(x.sessionId) }, svgIcon(ICON.shell)),
        i && !gt ? el('button', { 'data-tip': '첫 번째 자리로', onclick: () => swapSplit(x.sessionId) }, svgIcon(ICON.first)) : null,
        tm ? el('button', { 'data-tip': tm.lead ? '협업 끝내기 (세션과 탭은 그대로)' : '팀에서 빼기 (세션과 탭은 그대로)', onclick: () => (tm.lead ? endTeam(gt) : api.teamRemove(gt.id, tm.short)) }, svgIcon(ICON.x))
          : el('button', { 'data-tip': '나란히 보기에서 빼기 (탭은 그대로)', onclick: () => dropSplit(x.sessionId) }, svgIcon(ICON.x))));
    });
    S.focusShell = null;
    if (group && !picking) { pane.style.setProperty('--folds', n - 1); pane.classList.toggle('focus', typeof BR !== 'undefined' && !!BR.get(S.sel)?.open); paintFolds(); }
    if (picking) pane.append(pickerPane(shown.map((x) => x.sessionId)));
    pane.append(...(inLine(n) ? colsOf(n).map((_, i) => 'c' + i) : n > 2 ? ['x', 'y'] : [layOf(n) === 'rows' ? 'y' : 'x']).map((k) => splitGrip(pane, k, n)));
    new ResizeObserver(() => pane.isConnected && placeGrips(pane)).observe(pane);
  } else if (S.tab === 'terminal') showTerminal(s, pane);
  else if (S.tab === 'transcript') showTranscript(s, pane);
  else if (S.tab === 'stats') showStats(s, pane);
  else showSessionMemory(s, pane);
}
async function act(action, s) {
  const r = await api.agentAction(action, s.short, s.profile);
  if (!r.ok) alert(r.output || `${action} 실패`);
  await loadSessions();
}
// a session running in some terminal (this PC's or a 원격 PC's): CCM can only watch it. 「여기서 이어서」 ends that Claude and opens the
// same conversation again as a background session attached here (it then also reads hooks added since, like ccm-send's inbox) (12/5)
const termRun = (s) => !foreign(s) && s.live && s.kind !== 'background' && !s.local && !(typeof CH !== 'undefined' && CH.has(s.sessionId));
async function endTerminal(s, here, tab) { // tab: the Claude runs in this app's own terminal tab (백그라운드로 옮기기)
  const busy = activity(s) === 'working';
  const what = tab ? `"${s.name}" — 이 탭에서 띄운 Claude 를 끝내고, 같은 대화를 백그라운드 세션으로 다시 띄워 여기서 이어 갑니다.\nCCM 을 닫아도 계속 돌고, 다른 세션이 ccm-send 로 보낸 메시지도 입력 칸으로 바로 들어갑니다.`
    : `"${s.name}" 을 실행 중인 터미널의 Claude 를 끝냅니다 (대화 기록은 그대로).${here ? '\n같은 대화를 백그라운드로 다시 띄워 여기서 이어 갑니다.' : ''}`;
  if (!(await askConfirm(what + (busy ? '\n\n지금 일하는 중이라 이번 턴의 진행분은 잃습니다.' : ''),
    { title: tab ? '백그라운드로 옮기기' : here ? '여기서 이어서' : '터미널 세션 끝내기', ok: tab ? '옮기기' : here ? '끝내고 이어서' : '끝내기', danger: busy || !here }))) return;
  const r = await api.endSession(s.sessionId, s.profile).catch((e) => ({ ok: false, output: e.message }));
  if (!r.ok) { alert(r.output || '끝내지 못했습니다'); return; }
  if (here) await resumeHere(s); else await loadSessions();
}

// ---------- embedded terminal ----------
function attachArgs(s) {
  if (foreign(s)) return s.local ? s.args : s.live ? null : agentResume(s.provider, s.sessionId); // 다른 곳에서 실행 중이면 보기만 (붙기가 없음)
  if (s.local) return s.args;
  if (typeof CH !== 'undefined' && CH.has(s.sessionId)) return null; // an SDK chat owns this session; no TUI exists
  if (s.live && s.kind === 'background') return ['attach', s.short];
  if (s.live) return null;
  return ['--resume', s.sessionId];
}
// xterm setup shared by the Claude terminal and the plain shell: font/theme, fit addon, key handling, auto-fit on resize
// clicks on a Claude terminal stay local unless 설정 › 화면 › 터미널 글꼴 · 동작 → 「마우스 클릭을 Claude 터미널에 전달」 is on
const clicksLocal = () => !(typeof LOOK !== 'undefined' && LOOK.termClicks === 'on');
// Draws a terminal with the GPU (half the CPU of xterm's own way) while it is on screen: each one holds a graphics context, Chromium keeps 16, and
// about 16MB. Returns set(visible). A lost or missing context leaves xterm's own drawing until the terminal is shown again.
function gpuDraw(term) {
  let gl = null, failed = false;
  const off = () => { const g = gl, ctx = g?._renderer?._gl; gl = null; g?.dispose(); ctx?.getExtension('WEBGL_lose_context')?.loseContext(); }; // given back now, not at the next garbage collection
  return (visible) => {
    if (!visible) failed = false;
    const want = visible && !failed && LOOK.gpu !== 'off';
    if (want === !!gl) return;
    if (!want) return off();
    try {
      gl = new WebglAddon.WebglAddon();
      gl.onContextLoss(() => { failed = true; off(); });
      term.loadAddon(gl);
      // addon 0.18 paints dim and italic text's default background opaque: black boxes on a see-through terminal. Internals, guarded; the version is pinned
      const rr = gl._renderer?._rectangleRenderer?.value, draw = rr?._updateRectangle;
      if (draw) rr._updateRectangle = function (v, o, fg, bg, x0, x1, y) { return draw.call(this, v, o, fg, bg, x0, !(bg & 0x3000000) && !(fg & 0x4000000) ? x0 : x1, y); }; // colour mode default, not inverse → no width
    } catch (e) { console.warn('GPU 그리기를 켜지 못함', e); failed = true; off(); }
  };
}
// localClicks: a function saying whether this terminal keeps mouse clicks to itself (the Claude terminal) — then drag-selection
// stays on even while the program tracks the mouse. Omitted (the shell panel) = xterm's default: the program owns the drag.
function newXterm({ localClicks, swallow } = {}) {
  const term = new Terminal({ cursorBlink: true, scrollback: 5000, ...xtermOptions() }); // theme + font from termlook.js (user-chosen, persisted)
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  const gpu = gpuDraw(term), fitNow = fit.fit.bind(fit);
  fit.fit = () => { gpu(box.isConnected && box.clientHeight > 0); fitNow(); }; // first: its cells are a little narrower, and measuring before it would resize the program twice at every tab switch
  // xterm 5.5 keeps a record for every link drawn, and a fullscreen TUI's screen never scrolls them away: a redrawn link added about 1KB each
  // time, for as long as the tab was open. The address as its id makes a redraw reuse the record it has. xterm internals, guarded.
  const links = term._core?._oscLinkService;
  if (links?.registerLink) { const reg = links.registerLink.bind(links); links.registerLink = (d) => reg(d.id ? d : { ...d, id: d.uri }); }
  const box = el('div', { class: 'term-box' });
  term.open(box);
  term.attachCustomKeyEventHandler((e) => {
    if (e.altKey && !e.metaKey && !e.ctrlKey && /^Digit[0-9]$/.test(e.code)) return false; // ⌥digit = tab switch, not terminal input
    if (swallow && swallow(e)) return false;
    if (!isMac && e.type === 'keydown' && e.ctrlKey && !e.altKey && !e.metaKey) { // Windows Terminal style clipboard
      const k = e.key.toLowerCase();
      if (k === 'c' && (e.shiftKey || term.hasSelection())) { e.preventDefault(); if (term.hasSelection()) navigator.clipboard.writeText(term.getSelection()).catch(() => {}); return false; } // plain Ctrl+C without selection = ^C
      if (k === 'v' && e.shiftKey) { e.preventDefault(); navigator.clipboard.readText().then((t) => t && term.paste(t)).catch(() => {}); return false; }
      if (k === 'v') return false; // not preventDefault: the browser paste event reaches xterm
    }
    return true;
  });
  new ResizeObserver(() => (box.isConnected && box.clientHeight ? fit.fit() : gpu(false))).observe(box); // also fires when the box leaves the page
  // xterm switches its own drag-selection off whenever the program enables mouse reporting (the fullscreen TUI does) and
  // expects the program to handle the drag. When clicks never reach the program there is nothing to hand the drag to, so
  // selection is switched back on after every protocol change (xterm disables it there first). xterm 5.5 internals, guarded.
  const sel = term._core?._selectionService, mouse = term._core?.coreMouseService;
  const syncSelection = () => { if (!localClicks || !sel || !mouse) return; if (mouse.areMouseEventsActive && !localClicks()) sel.disable(); else sel.enable(); };
  if (localClicks && sel && mouse?.onProtocolChange && mouse.triggerMouseEvent) {
    mouse.onProtocolChange(syncSelection); box.classList.add('local-clicks');
    // and the reports themselves are stopped at the source: a report counts as user input, on which xterm clears the
    // selection (the mouse-up report would wipe the drag just made). Wheel reports (button 4) still go to the program.
    const send = mouse.triggerMouseEvent.bind(mouse);
    mouse.triggerMouseEvent = (e) => (e.button !== 4 && localClicks() ? false : send(e));
  }
  return { term, fit, box, syncSelection };
}
function createTerm(s) {
  // ← in an empty prompt backgrounds the session and opens Claude's agents view: kept out while the count says the prompt is empty
  const leftGuard = (e) => {
    if (e.key !== 'ArrowLeft' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || LOOK.leftGuard === 'off' || !t.ptyId || !promptEmpty(t.prompt)) return false;
    if (e.type === 'keydown') { clearTimeout(t.noteTimer); const was = t.noteWas ?? t.status.textContent; t.noteWas = was; t.status.textContent = '← 를 막았습니다 :: 빈 입력창의 ← 는 세션을 agents 화면으로 넘깁니다 (설정 › 화면 › 터미널 글꼴 · 동작에서 끌 수 있음)'; t.noteTimer = setTimeout(() => { t.status.textContent = t.noteWas; t.noteWas = null; }, 3500); }
    return true;
  };
  // 원격 PC 의 세션에 붙인 캡처 (12/5) :: 그 PC 의 Claude 는 Ctrl+V 로 그 PC 의 클립보드만 읽어 이 PC 의 캡처가 안 붙는다 → 이 PC 의
  // 클립보드 이미지를 그 PC 로 올리고 (~/.ccm-host/shots) 그 경로를 붙여 넣음 (Claude Code 가 이미지로 받음). 이미지가 없으면 Ctrl+V 는 그대로
  const away = () => String(s.profile || '').startsWith('@');
  const pasteShot = async (orKey) => {
    const p = t.ptyId && await api.clipShot(s.profile).catch((e) => { t.status.textContent = '캡처를 그 PC 로 보내지 못했습니다: ' + e.message; return null; });
    if (p) term.paste(p + ' '); else if (orKey && t.ptyId) api.ptyWrite(t.ptyId, orKey);
  };
  const shotKey = (e) => {
    if (!(isMac && away() && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'v')) return false; // Windows: Ctrl+V is the paste below
    if (e.type === 'keydown') pasteShot('\x16');
    return true;
  };
  const { term, fit, box, syncSelection } = newXterm({ localClicks: clicksLocal, swallow: (e) => leftGuard(e) || shotKey(e) });
  box.addEventListener('paste', (e) => { // ⌘V (or Windows Ctrl+V) with an image and no text on the clipboard
    const cd = e.clipboardData;
    if (!away() || !t.ptyId || !cd || cd.getData('text') || ![...cd.items].some((i) => i.type.startsWith('image/'))) return;
    e.preventDefault(); e.stopImmediatePropagation(); pasteShot();
  }, true);
  const status = el('span', { text: '연결 안 됨' });
  const btn = el('button', { class: 'ico', onclick: () => { t.detached = !!t.ptyId; return t.ptyId ? api.ptyKill(t.ptyId) : attach(fresh()); } }); // detached = the user let go: no auto re-attach · fresh: s may say 꺼짐 while a Codex · agy now runs elsewhere (→ live log, not a 2nd CLI)
  const fresh = () => S.sessions.find((x) => x.sessionId === s.sessionId) || s; // s is the object from when the tab was built
  const move = el('button', { text: '백그라운드로', 'data-tip': '이 탭의 Claude 를 끝내고 같은 대화를 백그라운드 세션으로 다시 띄워 붙습니다 · CCM 을 닫아도 계속 돌고 ccm-send 메시지도 입력 칸으로', onclick: () => endTerminal(fresh(), true, true) });
  const t = { term, fit, box, btn, status, syncSelection, ptyId: null, prompt: promptStart(), bar: el('div', { class: 'term-bar' }, btn, move, status) }; // 설정 lives behind the toolbar's 설정 button
  // one button toggles: detach only ends the `claude attach` client, the background session keeps running — but a pty that
  // runs Claude itself (t.direct: a local --resume or a new session) ends Claude with it
  t.setLabel = () => {
    const x = fresh();
    const [icon, tip] = t.ptyId ? (t.direct ? [ICON.stop, `끝내기 · 이 탭에서 띄운 ${cliName(x)} 를 끝냄 (대화 기록은 그대로)`] : x.live ? [ICON.detach, '떼기 (detach) · 세션은 계속 실행'] : [ICON.stop, '터미널 닫기']) : (x.live ? [ICON.attach, '붙기 (attach)'] : [ICON.play, '이어가기 (resume)']);
    btn.replaceChildren(svgIcon(icon)); btn.dataset.tip = tip;
    move.hidden = !(t.ptyId && t.direct && termRun(x)) || isCodex(x); // 백그라운드 세션은 Claude 만
  };
  t.setLabel();
  // Claude Code draws attached background sessions with its fullscreen renderer (alt screen, own scrolling; not switchable):
  // after a wheel-up, auto-follow pauses and typing no longer brings the prompt back into view. So the first keystroke after
  // a wheel-up is preceded by its scroll:bottom key (Ctrl+End), which jumps to the latest message and re-enables auto-follow.
  // Mouse (SGR `\e[<`, X10 `\e[M`) and focus (`\e[I`/`\e[O`) reports are not keystrokes.
  // However the view got there (wheel, PageUp, drag-selecting past the edge, clicking the "earlier prompt" row), the TUI
  // shows a "Jump to bottom" / "N new messages" button while scrolled up: look for it on screen at each keystroke.
  const SCROLLED_UP_HINT = /Jump to bottom|\d+ new messages?/;
  const tuiScrolledUp = () => { const b = term.buffer.active; for (let i = b.viewportY, end = Math.min(b.length, b.viewportY + term.rows); i < end; i++) if (SCROLLED_UP_HINT.test(b.getLine(i)?.translateToString(true) || '')) return true; return false; };
  term.onData((d) => {
    if (!t.ptyId) return;
    // replies to the TUI's own queries ride this path too (Claude Code 2.1.328+ polls the cursor position several times a
    // second): they are not typing, so neither the catch-up below nor the wheeled-up reset may fire on them
    if (isTermReport(d)) { if (/^\x1b\[<64;/.test(d)) t.wheeledUp = true; } // SGR button 64 = wheel up
    else {
      t.prompt = promptTrack(t.prompt, d);
      const b = term.buffer.active;
      if (b.type === 'alternate') { if (t.wheeledUp || tuiScrolledUp()) api.ptyWrite(t.ptyId, '\x1b[1;5F'); }
      else if (b.viewportY < b.baseY) term.scrollToBottom(); // classic renderer: xterm's own scrollback
      t.wheeledUp = false;
    }
    if (clicksLocal()) { d = dropClicks(d); if (!d) return; } // wheel reports pass
    api.ptyWrite(t.ptyId, d);
  });
  term.onResize(({ cols, rows }) => t.ptyId && api.ptyResize(t.ptyId, cols, rows));
  return t;
}
// Sessions with no TUI to attach to (an SDK chat in this app, or an interactive session in another terminal)
// get a read-only live log in the terminal instead: recent turns, then the transcript tail as it grows.
const ansiWrap = (s) => String(s || '').replace(/\r?\n/g, '\r\n');
function turnToAnsi(t, cols = 80) {
  // user/assistant: Markdown -> ANSI with the TUI's 2-col hanging indent; one-line tool/meta rows are cut to width with …
  if (t.role === 'user') return `\r\n${mdToAnsi(t.text, { cols, first: '\x1b[1;33m❯\x1b[0m ' })}${t.images ? ` \x1b[90m[이미지 ${t.images}장]\x1b[0m` : ''}\r\n`;
  if (t.role === 'assistant') return `\r\n${mdToAnsi(t.text, { cols, first: '\x1b[1;32m●\x1b[0m ' })}\r\n`;
  const one = (s, pre) => truncW(pre + String(s ?? '').replace(/\s+/g, ' '), cols - 1);
  if (t.role === 'tool') return `\x1b[90m${one(t.text, `  ⚙ ${t.name}: `)}\x1b[0m\r\n`;
  if (t.role === 'result') return `\x1b[90m  ↳ ${t.isError ? '\x1b[31m오류 \x1b[90m' : ''}결과 ${(t.text || '').length}자\x1b[0m\r\n`;
  if (t.role === 'meta') return t.kind === 'duration' ? `\x1b[32m✱\x1b[0m \x1b[90m완료 · ${((t.ms || 0) / 1000).toFixed(1)}s\x1b[0m\r\n` : `\x1b[90m${one(t.text, '※ recap: ')}\x1b[0m\r\n`;
  return '';
}
async function startLogMode(s, t) {
  t.logMode = true; t.btn.style.display = 'none';
  t.status.textContent = foreign(s) ? `실시간 로그 · 다른 터미널에서 실행 중인 ${cliName(s)} 세션 (그 터미널을 끝내면 여기서 이어가기)` : (typeof CH !== 'undefined' && CH.has(s.sessionId)) ? '실시간 로그 · 이 앱의 챗 세션입니다 (입력은 대화 탭에서, 터미널이 필요하면 "터미널로 넘기기")' : '실시간 로그 · 다른 터미널에서 열린 세션 — 「여기서 이어서」 나 그 터미널에서 /background (또는 ←) 하면 여기로 넘어와 TUI로 이어집니다';
  if (termRun(s)) { t.take ||= el('button', { text: '여기서 이어서', 'data-tip': '그 터미널의 Claude 를 끝내고 같은 대화를 백그라운드로 다시 띄워 여기서 이어 갑니다', onclick: () => endTerminal(S.sessions.find((x) => x.sessionId === s.sessionId) || s, true) }); t.bar.insertBefore(t.take, t.status); t.take.hidden = false; }
  t.term.reset();
  const r = await api.transcript(s.sessionId, { limit: 40 }).catch(() => null);
  if (r) { if (r.from > 0) t.term.write(`\x1b[90m… 이전 ${fmtN(r.from)}턴은 대화 탭에서\x1b[0m\r\n`); for (const x of r.turns) t.term.write(turnToAnsi(x, t.term.cols)); }
  api.watchTranscript(s.sessionId);
}
// An xterm box that leaves the DOM (tab switch, panel hide) comes back with its viewport scrollTop reset to 0 while
// xterm still believes it sits at its old line: the next wheel notch then jumps by that whole gap and the bottom
// becomes unreachable. Moving one line away and back makes xterm's Viewport rewrite scrollTop from its own state.
function resyncViewport(term) {
  const b = term.buffer.active;
  if (b.type !== 'normal' || b.baseY === 0) return;
  const y = b.viewportY;
  term.scrollLines(y > 0 ? -1 : 1);
  term.scrollToLine(y);
}
function showTerminal(s, pane, focus = true) {
  if (s.starting) { pane.append(el('div', { class: 'starting' }, el('span', { class: 'spin' }), el('span', { text: `"${s.name}" 세션을 시작하는 중… (claude --bg${s.profile !== 'default' ? ` · ${s.profile}` : ''})` }))); return; }
  let t = S.terms.get(s.sessionId);
  if (!t) { t = createTerm(s); S.terms.set(s.sessionId, t); }
  pane.append(t.bar, t.box);
  requestAnimationFrame(() => {
    t.fit.fit(); resyncViewport(t.term); if (focus) t.term.focus();
    if (t.ptyId) return;
    if (!attachArgs(s) && (s.live || (typeof CH !== 'undefined' && CH.has(s.sessionId)))) { if (!t.logMode) startLogMode(s, t); else api.watchTranscript(s.sessionId); }
    else if (s.local || s.live) attach(s);
  });
}
async function attach(s) {
  const t = S.terms.get(s.sessionId);
  if (!t || t.ptyId) return;
  const args = attachArgs(s);
  if (!args) { if (!t.logMode) startLogMode(s, t); return; }
  if (t.logMode) { t.logMode = false; t.btn.style.display = ''; t.term.reset(); if (t.take) t.take.hidden = true; }
  t.fit.fit();
  t.btn.disabled = true; // until the pty is up, so a double click cannot spawn two clients
  t.ptyId = await api.ptyOpen({ args, cwd: s.cwd, cols: t.term.cols, rows: t.term.rows, profile: s.profile, name: s.name }); // name: a remote session turned on with --bg --resume keeps it
  t.direct = args[0] !== 'attach' && (foreign(s) || !isAway(s)); t.cli = cliName(s); // a 원격 PC's --resume is turned into an attach by main
  t.btn.disabled = false;
  t.setLabel();
  t.status.textContent = s.mate ? `⚠ ${MATE_NOTE}` : ''; // 이어 쓰는 그 순간에 보이게
  if (s.sessionId === S.sel) t.term.focus(); // the other side of a pair attaches without taking focus
}
// ---------- plain shell in the session's working folder (its own pty; nothing goes into the conversation) ----------
// A session checked out under <project>/.claude/worktrees/<name> still gets its shell at <project> (user preference);
// the bar offers a one-click cd into the worktree and back.
const WORKTREE_RE = /^(.*)\/\.claude\/worktrees\/[^/]+(?:\/|$)/;
const sessionDir = (s) => s.workCwd || s.cwd;
const shellCwd = (s) => { const m = WORKTREE_RE.exec(sessionDir(s) || ''); return m ? m[1] : sessionDir(s); };
const shq = (p) => `'${String(p).replace(/'/g, `'\\''`)}'`;
function createShell(s) {
  const { term, fit, box } = newXterm();
  const status = el('span');
  const btn = el('button', { class: 'ico', onclick: () => (h.ptyId ? api.ptyKill(h.ptyId) : openShell(s)) });
  const hide = el('button', { class: 'ico', 'data-tip': '숨기기 (⌃`) · 셸은 계속 실행', onclick: () => toggleShell(s.sessionId) }, svgIcon(ICON.down));
  const wt = WORKTREE_RE.test(sessionDir(s) || '') ? sessionDir(s) : null;
  const cdBtn = wt && el('button', { class: 'ico', onclick: () => { if (!h.ptyId) return; h.atWorktree = !h.atWorktree; api.ptyWrite(h.ptyId, `cd ${shq(h.atWorktree ? wt : shellCwd(s))}\r`); h.setCd(); h.term.focus(); } });
  const h = { term, fit, box, btn, status, ptyId: null, exited: false, atWorktree: false, bar: el('div', { class: 'term-bar' }, el('b', { class: 'shell-title', text: '셸' }), btn, cdBtn, status, hide) };
  h.setLabel = () => { btn.replaceChildren(svgIcon(h.ptyId ? ICON.stop : ICON.play)); btn.dataset.tip = h.ptyId ? '셸 닫기' : '셸 다시 열기'; };
  h.setCd = () => { if (!cdBtn) return; cdBtn.replaceChildren(svgIcon(h.atWorktree ? ICON.folder : ICON.branch)); cdBtn.dataset.tip = h.atWorktree ? '프로젝트 루트로 cd' : `워크트리로 cd · 세션은 여기서 작업 중: ${shortPath(wt)}`; }; // the icon shows where a click goes
  h.setCd();
  h.setLabel();
  term.onData((d) => h.ptyId && api.ptyWrite(h.ptyId, d));
  term.onResize(({ cols, rows }) => h.ptyId && api.ptyResize(h.ptyId, cols, rows));
  return h;
}
async function openShell(s, focus = true) {
  const h = S.shells.get(s.sessionId);
  if (!h || h.ptyId) return;
  if (h.exited) { h.exited = false; h.term.reset(); h.atWorktree = false; h.setCd(); }
  h.fit.fit();
  h.btn.disabled = true;
  h.ptyId = await api.ptyOpen({ shell: true, cwd: shellCwd(s), cols: h.term.cols, rows: h.term.rows, profile: s.profile });
  h.btn.disabled = false;
  h.setLabel();
  h.status.textContent = `셸 · ${shortPath(shellCwd(s))} · 이 세션의 대화에는 기록되지 않습니다`;
  if (focus) h.term.focus();
}
// Bottom panel (VS Code style): one shell per session tab, shown under whatever sub-tab is open; hiding keeps the pty.
const ICON = { // 24×24 stroke icons for the terminal bar and the pane tools
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  fork: '<path d="M3 12h6l8-7M9 12l8 7"/><path d="M12.5 5H17v4.5M12.5 19H17v-4.5"/>', // 포크 (transcript.js)
  twig: '<path d="M5 3v7a5 5 0 0 0 5 5h9"/><path d="M15 11l4 4-4 4"/>', // 다른 세션이 만든 세션 (subTwig)
  solo: '<path d="M10 5H5v14h14v-5"/><path d="M14 4h6v6M20 4l-9 9"/>', // 단독 세션으로 분리
  box: '<path d="M3.5 6.5h17v4h-17z"/><path d="M5 10.5V19h14v-8.5M10 14h4"/>', // 보관
  web: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5s1.2-6.1 3.8-8.5z"/>', // 도구 줄 · 브라우저
  star: '<path d="M12 4l2.4 5 5.5.7-4 3.8 1 5.4-4.9-2.6-4.9 2.6 1-5.4-4-3.8 5.5-.7z"/>', // 핀
  art: '<rect x="4" y="4" width="11" height="11" rx="2"/><path d="M9 18.5a1.5 1.5 0 0 0 1.5 1.5H18a2 2 0 0 0 2-2v-7.5A1.5 1.5 0 0 0 18.5 9"/>', // 아티팩트
  shell: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 10l3 2-3 2M12.5 15H17"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', // 새 세션 › 실행 방식이 정해진 것
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>', // 새 세션 › 세부 설정
  first: '<path d="M5 5v14M19 12H9M13 7l-5 5 5 5"/>', x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  attach: '<path d="M10.5 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M13.5 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  detach: '<path d="M10.5 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M13.5 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/><path d="M4 4l16 16"/>', // the link, struck through
  down: '<path d="M6 9.5l6 6 6-6"/>', folder: '<path d="M3.5 8a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  branch: '<circle cx="7" cy="6" r="2"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="8" r="2"/><path d="M7 8v8M17 10c0 3.5-5 3-9 5"/>',
  addPane: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M12 9v6M9 12h6"/>', pc: '<rect x="3" y="5" width="18" height="11" rx="2"/><path d="M8 20h8M12 16v4"/>',
  tileR: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M12 5v14M3 12h9"/>', tile: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M12 5v14M12 12h9"/>', grid: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M12 5v14M3 12h18"/>', cols: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M9 5v14M15 5v14"/>',
  crown: '<path d="M4 18h16M5 15l-1-8 5 4 3-6 3 6 5-4-1 8z"/>',
  team: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M14.5 14.6c.8-.4 1.6-.6 2.5-.6 2.2 0 3.8 1.4 4.3 4"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>', stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
  // the browser pane (browser.js)
  key: '<circle cx="8" cy="15.5" r="3.8"/><path d="M10.8 12.7L18.5 5M15.5 8l2.8 2.8"/>', back: '<path d="M14.5 6l-6 6 6 6"/>', fwd: '<path d="M9.5 6l6 6-6 6"/>', reload: '<path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19.2 4.5v3.8h-3.8"/>',
  pick: '<path d="M9 4.5H6A1.5 1.5 0 0 0 4.5 6v3M4.5 15v3A1.5 1.5 0 0 0 6 19.5h3M15 4.5h3A1.5 1.5 0 0 1 19.5 6v3"/><path d="M12 12l7.5 2.6-3.1 1.3-1.3 3.1z"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.6-2h5.4l1.6 2h2.2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.3"/>',
  search: '<circle cx="11" cy="11" r="6.2"/><path d="M15.7 15.7L20 20"/>', compose: '<path d="M12 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19h11a1.5 1.5 0 0 0 1.5-1.5V12"/><path d="M10 14l.6-2.8 7.6-7.6 2.2 2.2-7.6 7.6z"/>', globe: '<circle cx="12" cy="12" r="8.2"/><path d="M3.8 12h16.4M12 3.8c2.6 2.4 3.6 5.2 3.6 8.2s-1 5.8-3.6 8.2c-2.6-2.4-3.6-5.2-3.6-8.2s1-5.8 3.6-8.2z"/>',
  code: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5"/>', plus: '<path d="M12 5.5v13M5.5 12h13"/>', minus: '<path d="M5.5 12h13"/>',
  // the right-click menu
  tab: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3 9.5h18"/>', eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  pen: '<path d="M4.5 19.5h4l10-10-4-4-10 10z"/><path d="M13 7l4 4"/>', trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/>',
  unlink: '<path d="M9 15l6-6M10 6l1-1a4 4 0 0 1 6 6l-1 1M14 18l-1 1a4 4 0 0 1-6-6l1-1"/>', pin: '<path d="M9 4.5h6M10 4.5v5l-3 3.5h10l-3-3.5v-5M12 13v6.5"/>',
  bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5h-14z"/><path d="M10 20.5h4"/>', moon: '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z"/>',
  enter: '<path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14M9.5 16.5L14 12 9.5 7.5M14 12H3.5"/>', list: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  doc: '<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4M9.5 12.5h5M9.5 16h5"/>',
  spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z"/>', copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  mini: '<path d="M21 11V7.500A2.500 2.500 0 0 0 18.500 5h-13A2.500 2.500 0 0 0 3 7.500v9A2.500 2.500 0 0 0 5.500 19H10"/><rect x="13" y="14" width="8" height="6" rx="1.500"/>',
  rows: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 12h18"/>', halves: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M12 5v14"/>',
};
const svgIcon = (d) => { const w = document.createElement('span'); w.innerHTML = `<svg viewBox="0 0 24 24">${d}</svg>`; return w.firstChild; };
// In 나란히 보기 each pane has its own shell under its terminal (S.paneShells, toggled per pane); the bottom panel is for a single session.
const shellOn = () => (groupShown() ? S.paneShells.has(S.sel) : S.shellOpen);
const shellToggleBtn = () => toolBtn(ICON.shell, '셸', { cls: 'shell-toggle' + (shellOn() ? ' active' : ''), 'aria-pressed': String(shellOn()), 'data-tip': `${groupShown() ? '이 창의 셸' : '하단 셸 패널'} ${shellOn() ? '숨기기' : '열기'} (⌃\`) · 세션 폴더의 zsh, 대화에는 기록되지 않음`, onclick: () => toggleShell() });
function toggleShell(id = S.sel) {
  if (groupShown() && curG().ids.includes(id)) { // this pane's shell only
    const on = !S.paneShells.delete(id);
    if (on) { S.paneShells.add(id); S.focusShell = id; }
    if (id !== S.sel) { S.sel = id; renderTabs(); if (typeof treeSync === 'function') treeSync(); }
    saveTabs(); renderDetail();
    return;
  }
  S.shellOpen = !S.shellOpen;
  try { localStorage.setItem('shellOpen', S.shellOpen ? '1' : ''); } catch { /* fine */ }
  $('#session-detail .shell-toggle')?.replaceWith(shellToggleBtn());
  renderShellPanel();
  if (!S.shellOpen) S.terms.get(S.sel)?.term.focus();
}
// a session's shell as a panel with a draggable top edge; host = what it sits in (the detail section, or one pane of a group)
function shellPanel(s, host, { key = 'shellH', def = 260, min = 120, room = 160, focus = true } = {}) {
  let h = S.shells.get(s.sessionId);
  if (!h) { h = createShell(s); S.shells.set(s.sessionId, h); }
  const saved = (() => { try { return Number(localStorage.getItem(key)) || def; } catch { return def; } })();
  const panel = el('div', { class: 'shell-panel', 'data-id': s.sessionId, style: `height:${Math.max(min, saved)}px` });
  const grip = el('div', { class: 'shell-grip', 'data-tip': '끌어서 높이 조절' });
  grip.onmousedown = (e) => { // drag the top edge; the xterm refits through its ResizeObserver
    e.preventDefault();
    const startY = e.clientY, startH = panel.offsetHeight, max = host.clientHeight - room;
    document.body.classList.add('resizing');
    const move = (ev) => { panel.style.height = `${Math.min(max, Math.max(min, startH + (startY - ev.clientY)))}px`; };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.body.classList.remove('resizing'); try { localStorage.setItem(key, String(panel.offsetHeight)); } catch { /* fine */ } };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  };
  panel.append(grip, h.bar, h.box);
  requestAnimationFrame(() => { if (!panel.isConnected) return; h.fit.fit(); resyncViewport(h.term); if (focus) h.term.focus(); if (!h.ptyId && !h.exited) openShell(s, focus); }); // an exited shell stays as it was until "다시 열기"
  return panel;
}
function renderShellPanel() {
  const sec = $('#session-detail'), s = cur(), old = sec.querySelector(':scope > .shell-panel');
  if (!S.shellOpen || !s || S.view !== 'sessions' || groupShown()) { old?.remove(); return; }
  if (old?.dataset.id === s.sessionId) return;
  old?.remove();
  sec.append(shellPanel(s, sec));
}
function fitCurrent() { for (const t of [S.terms.get(S.sel), ...(curG()?.ids || []).map((id) => S.terms.get(id)), S.shells.get(S.sel)]) if (t?.box.isConnected) requestAnimationFrame(() => t.fit.fit()); }
api.onPtyData(({ id, data }) => { for (const t of [...S.terms.values(), ...S.shells.values()]) if (t.ptyId === id) t.term.write(data); });
api.onPtyExit(({ id, code }) => {
  for (const t of S.terms.values()) if (t.ptyId === id) {
    t.ptyId = null; t.btn.disabled = false; t.setLabel(); t.status.textContent = `${t.direct ? '끝남' : '떼어냄'} (code ${code})`;
    t.term.write(`\r\n\x1b[90m[${t.direct ? `${t.cli || 'Claude'} 끝남 · 대화 기록은 그대로 · 이어가려면 위 버튼` : '떼어냄 · 세션은 계속 실행 중 · 다시 붙으려면 위 버튼'}]\x1b[0m\r\n`);
  }
  for (const h of S.shells.values()) if (h.ptyId === id) {
    h.ptyId = null; h.exited = true; h.btn.disabled = false; h.setLabel(); h.status.textContent = `셸 종료 (code ${code})`;
    h.term.write(`\r\n\x1b[90m[셸 종료 · 다시 열려면 위 버튼]\x1b[0m\r\n`);
  }
});
window.addEventListener('resize', fitCurrent);

// ---------- stats ----------
async function showStats(s, pane) {
  pane.textContent = '집계 중…';
  const st = await api.sessionStats(s.sessionId);
  if (!st) { pane.textContent = '트랜스크립트 파일이 없습니다'; return; }
  if (typeof renderSessionStats === 'function') return renderSessionStats(st, pane, s); // stats.js: same dashboard pieces as 전체 통계
  const tk = st.tokens;
  const tile = (k, v) => el('div', { class: 'tile glass' }, el('div', { class: 'k', text: k }), el('div', { class: 'v', text: v }));
  const table = (title, obj, limit = 15) => {
    const rows = Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, limit);
    if (!rows.length) return null;
    return el('div', {}, el('h4', { text: title }), el('table', {}, ...rows.map(([k, v]) => el('tr', {}, el('td', { text: k }), el('td', { class: 'num', text: fmtN(v) })))));
  };
  pane.replaceChildren(
    el('div', { class: 'stats' },
      tile('사용자 메시지', fmtN(st.userMessages)), tile('어시스턴트 메시지', fmtN(st.assistantMessages)),
      tile('서브에이전트 메시지', fmtN(st.sidechainMessages)), tile('도구 호출', fmtN(st.toolCalls)),
      tile('총 토큰', fmtTok(st.totalTokens)), tile('출력 토큰', fmtTok(tk.output)), tile('thinking 토큰', fmtTok(tk.thinking)),
      tile('입력(비캐시)', fmtTok(tk.input)), tile('캐시 읽기', fmtTok(tk.cacheRead)), tile('캐시 생성', fmtTok(tk.cacheCreate)),
      tile('기간', fmtDur(st.durationMs)), tile('파일', fmtBytes(st.size))),
    el('p', { class: 'msg', text: `${fmtLocalDT(st.firstTs)} → ${fmtLocalDT(st.lastTs)}  ·  branch ${st.gitBranch || '-'}  ·  ${shortPath(st.cwd || '')}` }),
    table('모델별 응답 수', st.models), table('effort', st.efforts), table('도구별 호출 수', st.tools), table('Claude Code 버전', st.versions, 6));
}

// ---------- memory ----------
const pkey = (p) => `${p.profile || 'default'}|${p.dir}`, unpkey = (k) => { const i = k.indexOf('|'); return { profile: k.slice(0, i), dir: k.slice(i + 1) }; }; // a project = (profile, encoded dir)
async function ensureMemory() {
  if (S.memory) return;
  [S.memory, S.projects] = await Promise.all([api.listMemory(), api.listProjects()]);
  const sel = $('#mem-project');
  sel.replaceChildren(el('option', { value: '', text: '모든 프로젝트' }),
    ...S.projects.filter((p) => p.memoryCount).map((p) => el('option', { value: pkey(p), text: `${shortPath(p.cwd)} (${p.memoryCount})${p.profile !== 'default' ? ` · ${p.profile}` : ''}` })));
  sel.value = S.memProject;
}
async function loadMemory() { S.memory = null; await ensureMemory(); renderMemoryList(); selectMemory(S.memory.find((m) => m.file === S.memSel?.file) || S.memory[0] || null); }
function memRow(m, onclick) {
  return el('div', { class: 'mem' + (m.file === S.memSel?.file ? ' sel' : ''), onclick },
    el('div', { class: 'name', text: m.name }), el('div', { class: 'desc', text: m.description || m.base }),
    el('div', { class: 'meta', 'data-tip': shortPath(m.project) },
      el('span', { text: `${shortPath(m.project).split(/[\\/]/).filter(Boolean).pop() || '-'} · ${m.type || '-'}${m.copiedFrom ? ' · 복사본' : ''}` }), el('span', { text: fmtAgo(m.mtime) })));
}
function renderMemoryList() {
  const q = S.memFilter.toLowerCase();
  const rows = S.memory.filter((m) => (!S.memProject || pkey({ profile: m.profile, dir: m.projectDir }) === S.memProject) &&
    (!q || `${m.name} ${m.description} ${m.project} ${m.base}`.toLowerCase().includes(q)));
  $('#memory-list').replaceChildren(...rows.map((m) => memRow(m, () => selectMemory(m))));
}
$('#mem-search').oninput = (e) => { S.memFilter = e.target.value; renderMemoryList(); };
$('#mem-close').onclick = () => setView('sessions');
$('#mem-project').onchange = (e) => { S.memProject = e.target.value; renderMemoryList(); };

async function selectMemory(m) {
  S.memSel = m;
  renderMemoryList();
  const sec = $('#memory-detail');
  if (!m) { sec.replaceChildren(el('div', { class: 'empty', text: '메모리를 선택하세요' })); return; }
  const body = await api.readMemory(m.file);
  const origin = m.originSessionId && S.sessions.find((s) => s.sessionId === m.originSessionId);
  sec.replaceChildren(
    el('div', { class: 'detail-head' },
      el('h2', { text: m.name }),
      el('span', { class: 'path', text: shortPath(m.file) }),
      el('span', { class: 'badge', text: m.type || 'memory' }),
      m.originSessionId ? el('button', { text: `원본 세션: ${origin ? origin.name : m.originSessionId.slice(0, 8)}`, onclick: () => origin && openSession(origin.sessionId) }) : null,
      m.copiedFrom ? el('span', { class: 'badge', text: `복사 원본: ${m.copiedFrom}` }) : null,
      el('span', { class: 'actions' },
        el('button', { text: '편집', onclick: () => editMemory(m, body) }),
        el('button', { class: 'danger', text: '삭제', onclick: async () => {
          if (!(await askConfirm(`"${m.name}" 메모리를 삭제할까요?\n${shortPath(m.file)}\nMEMORY.md 인덱스 줄도 함께 지웁니다.`, { title: '메모리 삭제', ok: '삭제' }))) return;
          await api.deleteMemory(m.file).catch((e) => alert(e.message));
          S.memSel = null; S.memory = null; loadMemory();
        } }))),
    el('div', { class: 'pane' }, m.description ? el('p', { class: 'mem-desc', text: m.description }) : null,
      mdBody(body.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '')), copyBar(m)));
}
function editMemory(m, body) {
  const sec = $('#memory-detail');
  const ta = el('textarea', { class: 'md-edit', spellcheck: 'false' });
  ta.value = body;
  const msg = el('span', { class: 'msg' });
  const save = async () => {
    msg.className = 'msg'; msg.textContent = '저장 중…';
    try {
      await api.writeMemory(m.file, ta.value);
      S.memory = null; await ensureMemory();
      selectMemory(S.memory.find((x) => x.file === m.file) || null);
    } catch (e) { msg.className = 'msg err'; msg.textContent = e.message; }
  };
  ta.onkeydown = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } };
  sec.replaceChildren(
    el('div', { class: 'detail-head' }, el('h2', { text: `편집: ${m.name}` }), el('span', { class: 'path', text: shortPath(m.file) }),
      el('span', { class: 'actions' }, msg, el('button', { text: '취소', onclick: () => selectMemory(m) }), el('button', { class: 'primary', text: `저장 (${kbd('⌘S')})`, onclick: save }))),
    el('div', { class: 'pane edit-pane' }, el('p', { class: 'hint', text: 'frontmatter(name · description)을 바꾸면 MEMORY.md 인덱스 줄도 같이 갱신됩니다.' }), ta));
  ta.focus();
}
function copyBar(m) {
  const sel = el('select', {}, ...S.projects.filter((p) => !(p.dir === m.projectDir && p.profile === m.profile)).map((p) => el('option', { value: pkey(p), text: `${shortPath(p.cwd)}${p.profile !== 'default' ? ` · ${p.profile}` : ''}` })));
  const c = cur(), current = c?.projectDir && pkey({ profile: c.profile, dir: c.projectDir }); // default target: the project of the session tab you are working in
  if (current && S.projects.some((p) => pkey(p) === current && !(p.dir === m.projectDir && p.profile === m.profile))) sel.value = current;
  const msg = el('span', { class: 'msg' });
  const go = async () => {
    msg.className = 'msg'; msg.textContent = '복사 중…';
    const dest = unpkey(sel.value);
    let r = await api.copyMemory({ src: m.file, destProjectDir: dest.dir, destProfile: dest.profile }).catch((e) => ({ error: e.message }));
    if (r.exists && await askConfirm('대상 프로젝트에 같은 이름의 메모리가 있습니다. 덮어쓸까요?', { title: '메모리 복사', ok: '덮어쓰기', danger: false })) r = await api.copyMemory({ src: m.file, destProjectDir: dest.dir, destProfile: dest.profile, overwrite: true }).catch((e) => ({ error: e.message }));
    if (r.error) { msg.className = 'msg err'; msg.textContent = r.error; }
    else if (r.exists) { msg.textContent = '취소됨'; }
    else { msg.className = 'msg ok'; msg.textContent = `복사됨 → ${shortPath(r.dest)}  (MEMORY.md 인덱스 갱신)`; S.memory = null; }
  };
  return el('div', { class: 'copybar' }, el('span', { class: 'msg', text: '이 메모리를 다른 프로젝트로 복사:' }), sel, el('button', { text: '복사', onclick: go }), msg);
}
async function showSessionMemory(s, pane) {
  pane.textContent = '불러오는 중…';
  await ensureMemory();
  const mine = S.memory.filter((m) => m.originSessionId === s.sessionId);
  const proj = S.memory.filter((m) => m.projectDir === s.projectDir && m.originSessionId !== s.sessionId);
  const open = (m) => () => { setView('memory'); selectMemory(m); };
  pane.replaceChildren(
    el('h4', { text: `이 세션이 만든 메모리 (${mine.length})` }),
    mine.length ? el('div', {}, ...mine.map((m) => memRow(m, open(m)))) : el('p', { class: 'msg', text: '없음' }),
    el('h4', { text: `같은 프로젝트의 다른 메모리 (${proj.length})` }),
    proj.length ? el('div', {}, ...proj.map((m) => memRow(m, open(m)))) : el('p', { class: 'msg', text: '없음' }));
}

// ---------- new memory ----------
const dlgMem = $('#dlg-memory');
$('#btn-new-memory').onclick = async () => {
  await ensureMemory();
  const sel = $('#nm-project');
  sel.replaceChildren(...S.projects.map((p) => el('option', { value: pkey(p), text: `${shortPath(p.cwd)}${p.profile !== 'default' ? ` · ${p.profile}` : ''}` })));
  const c = cur();
  sel.value = S.memProject || (c?.projectDir ? pkey({ profile: c.profile, dir: c.projectDir }) : '') || (S.projects[0] ? pkey(S.projects[0]) : ''); // the filtered project, else the session you're in
  $('#nm-name').value = ''; $('#nm-desc').value = '';
  dlgMem.showModal();
};
dlgMem.onclose = async () => {
  if (dlgMem.returnValue !== 'ok') return;
  const dest = unpkey($('#nm-project').value);
  const req = { projectDir: dest.dir, profile: dest.profile, name: $('#nm-name').value, type: $('#nm-type').value, description: $('#nm-desc').value };
  try {
    const r = await api.createMemory(req);
    S.memory = null; await ensureMemory();
    const m = S.memory.find((x) => x.file === r.file);
    if (m) { renderMemoryList(); S.memSel = m; editMemory(m, r.text); }
  } catch (e) { alert(e.message); }
};

// ---------- new session ----------
const dlg = $('#dlg-new');
const OPTS = { profile: '#new-profile', model: '#new-model', effort: '#new-effort', permissionMode: '#new-permission', agent: '#new-agent', mode: '#new-mode', persona: '#new-persona', memberModel: '#new-member-model', codexYolo: '#new-codex-yolo' };
// 누구로 (Claude · Codex · agy · 연결한 AI) → 실행 방식: Claude 만 백그라운드 · 챗 · 협업 중에서 고르고, 나머지는 이 터미널 탭에서 바로.
// #new-mode 는 둘을 합친 값 (bg · chat · team · AI 의 id) 이라 시작하는 쪽 (dlg.onclose) 은 그대로. 협업 모드 (실험 기능
// 'team') draws the team as its four panes — the lead is set here (persona · model · Effort), the members are the lead's to make —
// and moves the name down next to the first directive
const whoOf = (m) => (Object.hasOwn(AGENTS, m) ? m : 'claude');
const RUN_NAME = { bg: '백그라운드', chat: '챗', team: '협업' }; // 나머지 AI 는 터미널 탭
const drawWho = () => $('#new-who').replaceChildren(...Object.entries(AGENTS).map(([k, a]) => el('button', { type: 'button', 'data-w': k, ...(k === 'claude' ? {} : { hidden: '' }) }, // 있는 것만 openNewSession 이 보인다
  el('span', { class: 'wic' }, el('img', { src: agentIcon(k), alt: '', class: a.iconShape === 'circle' ? 'round' : '' })), el('span', { class: 'radio' }), el('b', { text: a.name }), el('small', { text: a.desc }))));
drawWho();
api.onConnections(({ list, on }) => { setAgents(list, on); drawWho(); if (dlg.open) dlg.close('cancel'); renderTabs(); loadSessions(); if (typeof connChanged === 'function') connChanged(); }); // 설정 › AI 연결 에서 꾸러미를 연결 · 해제
const RUN_DESC = { // constant markup (innerHTML)
  bg: '<code>claude --bg</code> · CCM 을 꺼도 계속 돌고, 언제든 다시 붙습니다',
  chat: '앱 안에서 말풍선으로 대화합니다 (SDK) · 터미널 없이',
  team: '팀장 세션이 팀원을 옆 창에 만들고 지시합니다 (실험 기능)',
};
const GO = { bg: '백그라운드로 시작', chat: '챗 시작', team: '팀 시작' };
let claudeRun = 'bg'; // 누구로 › Claude 로 돌아오면 고르던 실행 방식
const PERSONAS = {
  lead: { name: '팀장', text: '너는 이 팀의 팀장이다. 일을 쪼개 팀원을 만들어 맡기고, 결과를 읽고 검토해 다음 지시를 내린다. 직접 코드를 고치기보다 나누고 합친다.' },
  arch: { name: '설계자', text: '너는 설계자 겸 팀장이다. 먼저 구조와 인터페이스를 정해 문서로 남기고, 그 경계대로 팀원에게 나눠 맡긴다. 결과가 설계와 맞는지 검토한다.' },
  pm: { name: 'PM', text: '너는 PM 겸 팀장이다. 요구를 작은 일로 정리해 팀원에게 맡기고, 각 결과를 사용자의 요구에 비춰 검수한다. 기술 결정은 팀원의 의견을 듣고 정한다.' },
};
let CODEX_MODELS = []; // 새 세션 창을 열 때 받아 둠 (api.codexModels)
let CONN = {}; // 연결한 AI 가 이 PC 에 있는지와 모델 (api.connState)
const connModels = (k) => (CONN[k]?.models || []).map((v) => ({ value: v, text: v }));
function teamFields() {
  const form = $('#dlg-new form'), inp = $('#new-model'), tb = $('#new-run [data-m="team"]');
  let m = $('#new-mode').value || 'bg';
  { const ps = $('#new-profile'), link = isProfileAi(m); // 연결한 Claude 프로필 :: 프로파일은 그것으로 고정 (나가면 원래 값으로) — 원격 PC 인지 보기 전에
    if (link && ps.value !== m) { if (!isProfileAi(ps.value)) ps.dataset.prev = ps.value; ps.value = m; inp.value = ''; modelHint(); }
    else if (!link && ps.dataset.prev !== undefined) { ps.value = ps.dataset.prev; delete ps.dataset.prev; inp.value = ''; modelHint(); }
  }
  const away = $('#new-profile').value.startsWith('@'); // 원격 PC :: 협업은 이 PC 만
  tb.disabled = away; tb.dataset.tip = away ? '협업은 이 PC 의 세션만 됩니다' : '';
  if (m === 'team' && away) m = 'bg';
  const on = m === 'team', who = whoOf(m);
  $('#new-mode').value = m; if (who === 'claude') claudeRun = m;
  for (const b of form.querySelectorAll('#new-who button')) b.classList.toggle('sel', b.dataset.w === who);
  for (const b of form.querySelectorAll('#new-run button')) b.classList.toggle('active', b.dataset.m === m);
  $('#new-run').hidden = who !== 'claude'; $('#new-run-fixed').hidden = who === 'claude';
  $('#new-run-desc').innerHTML = RUN_DESC[m] || AGENTS[m]?.run || '';
  $('#new-team').hidden = !on;
  for (const x of form.querySelectorAll('.team-only')) x.hidden = !on;
  for (const x of form.querySelectorAll('.no-team')) x.hidden = on;
  for (const x of form.querySelectorAll('.no-codex')) x.hidden = isCli(m) || (on && x.classList.contains('no-team')); // Codex :: 모델 · 이름 · 첫 프롬프트만 · agy :: 이름 · 첫 프롬프트만
  $('#new-model').closest('label').hidden = !!AGENTS[m]?.modelInTui; // agy 모델은 그 TUI 의 /model 로
  for (const x of form.querySelectorAll('.codex-only')) x.hidden = !isCli(m); // 권한 (YOLO) :: Codex · agy · 연결한 CLI
  // Codex :: 프로파일 (Claude 설정 폴더) 은 숨기고, 모델은 Codex 목록. Claude 쪽 모델 이름은 넘기지 않는다 (codex -m sonnet)
  const linked = isCli(m) && AGENTS[m].linked, cx = m === 'codex' || linked, own = linked ? connModels(m) : CODEX_MODELS, codexIds = own.map((o) => o.value); // 연결한 CLI 도 Codex 처럼 자기 목록만 (Claude 이름은 그쪽에 없는 모델)
  drawProfiles(who);
  if (cx) { inp.__opts = own; if (inp.value && !codexIds.includes(inp.value)) inp.value = ''; }
  else { if ([...CODEX_MODELS, ...Object.keys(CONN).flatMap(connModels)].some((o) => o.value === inp.value)) inp.value = ''; applyModelOptions(); }
  if (cx) inp.placeholder = linked ? `${AGENTS[m].name} 기본값` : 'Codex 기본값 (~/.codex/config.toml)'; else modelHint(); // 그 프로파일의 모델 안내
  if (on) $('#new-prompt-label').before($('#new-name-label')); else $('#new-profile').after($('#new-name-label'));
  $('#new-name').placeholder = on ? '선택 · 창 머리줄에 「팀 · 팀장」' : '세션 이름 (선택)';
  $('#new-name-cap').textContent = on ? '팀 이름' : '이름';
  $('#new-model-cap').textContent = on ? '팀장 모델' : '모델';
  $('#new-permission-cap').textContent = on ? '권한 모드 (팀 전체)' : '권한 모드';
  $('#new-prompt-cap').textContent = on ? '첫 지시' : '첫 프롬프트';
  $('#new-prompt').placeholder = on ? '팀장에게 줄 첫 지시 · 팀장이 일을 나눠 팀원을 만듭니다' : '비워두면 터미널에서 직접 입력';
  $('#new-ok').replaceChildren(svgIcon(ICON.play), GO[m] || `${AGENTS[m].name} 시작`); $('#new-ok').classList.toggle('team', on);
  $('#new-bg-hint').hidden = m !== 'bg';
  $('#new-adv').hidden = !!AGENTS[m]?.modelInTui; // agy: 이름 · 첫 프롬프트만
  if (on && !$('#new-persona').value.trim()) $('#new-persona').value = PERSONAS.lead.text;
  newPcDir(); drawTeam(); nsSummary();
}
// 프로필 · 원격 PC: 알약 묶음, 고를 게 둘 이상일 때만. 연결한 프로필은 여기 없이 누구로 의 카드로 (select 는 값만 쥔다)
function drawProfiles(who) {
  const ps = $('#new-profile'), list = [...ps.options].filter((o) => !isProfileAi(o.value));
  $('#new-profile-row').hidden = who !== 'claude' || list.length < 2;
  $('#new-profiles').replaceChildren(...list.map((o) => el('button', { type: 'button', class: o.value === ps.value ? 'active' : '', 'data-tip': o.textContent,
    text: o.value ? S.profiles.find((p) => p.id === o.value)?.name || o.value : '이 PC', onclick: () => { ps.value = o.value; ps.onchange(); teamFields(); } })));
}
// 머리줄 한 줄 (어디서 · 누구로 · 어떻게) 과 접힌 세부 설정의 요약
function nsSummary() {
  const m = $('#new-mode').value, cwd = $('#new-cwd').value, ps = $('#new-profile'), away = whoOf(m) === 'claude' && ps.value.startsWith('@');
  $('#new-sum').replaceChildren(`${cwd ? baseName(cwd) : '폴더를 고르세요'} 에서 · `, ...(away ? [el('b', { text: S.profiles.find((p) => p.id === ps.value)?.name || ps.value }), ' 의 '] : []),
    el('b', { text: AGENTS[whoOf(m)].name }), ' · ', el('b', { text: RUN_NAME[m] || '터미널 탭' }));
  const v = (id) => $(id).value.trim();
  $('#new-adv-sum').textContent = (isCli(m) ? [!AGENTS[m].modelInTui ? v('#new-model') || '기본 모델' : '', v('#new-codex-yolo') === 'ask' ? `${AGENTS[m].name} 설정대로` : 'YOLO']
    : [v('#new-model') || '기본 모델', !$('#new-effort').disabled && v('#new-effort') ? `Effort ${v('#new-effort')}` : '', v('#new-permission') ? `권한 ${v('#new-permission')}` : '권한 기본',
      m !== 'team' && v('#new-agent') ? `Agent ${v('#new-agent')}` : '', m === 'team' && v('#new-member-model') ? `팀원 ${v('#new-member-model')}` : '']).filter(Boolean).join(' · ');
}
for (const id of ['#new-model', '#new-effort', '#new-permission', '#new-agent', '#new-member-model', '#new-codex-yolo', '#new-cwd']) { $(id).addEventListener('input', nsSummary); $(id).addEventListener('change', nsSummary); }
function drawTeam() { // the chip follows the text; the panes show the lead's persona and model, and the members' default model
  const text = $('#new-persona').value.trim(), k = Object.keys(PERSONAS).find((x) => PERSONAS[x].text === text) || 'own';
  for (const b of $('#new-persona-chips').children) b.classList.toggle('on', b.dataset.k === k);
  const lead = $('#new-model').value.trim() || '기본 모델', member = $('#new-member-model').value.trim() || '기본 모델';
  $('#new-slots').replaceChildren(
    el('div', { class: 'slot lead' }, el('div', { class: 'n' }, '①', el('span', { class: 'r', text: '팀장' })), el('div', { text: k === 'own' ? '직접 쓴 페르소나' : `${PERSONAS[k].name} 페르소나` }), el('span', { class: 'm', text: lead })),
    ...['②', '③', '④'].map((n) => el('div', { class: 'slot' }, el('div', { class: 'n', text: n }), el('div', { text: '팀장이 만듦' }), el('span', { class: 'm', text: member }))));
}
$('#new-who').onclick = (e) => { const b = e.target.closest('button[data-w]'); if (b) { $('#new-mode').value = b.dataset.w === 'claude' ? claudeRun : b.dataset.w; teamFields(); } };
$('#new-run').onclick = (e) => { const b = e.target.closest('button[data-m]'); if (b && !b.disabled) { $('#new-mode').value = b.dataset.m; teamFields(); } };
$('#new-adv').onclick = () => { const open = $('#new-adv-body').hidden; $('#new-adv-body').hidden = !open; $('#new-adv').setAttribute('aria-expanded', String(open)); };
$('#new-persona-chips').onclick = (e) => { const b = e.target.closest('button[data-k]'); if (!b) return; $('#new-persona').value = PERSONAS[b.dataset.k]?.text || ''; drawTeam(); if (b.dataset.k === 'own') $('#new-persona').focus(); };
for (const id of ['#new-persona', '#new-model', '#new-member-model']) $(id).addEventListener('input', drawTeam);
$('#dlg-new .ic-lead').replaceWith(svgIcon(ICON.crown)); $('#dlg-new .ic-team').replaceWith(svgIcon(ICON.team));
for (const [c, d] of Object.entries({ plus: ICON.plus, lock: ICON.lock, gear: ICON.gear, down: ICON.down })) $(`#dlg-new .ic-${c}`)?.replaceWith(svgIcon(d)); // ?. :: 아이콘 자리를 html 에서 빼도 이후 초기화(세션 목록 …)가 멈추지 않게
function readOpts() { const o = {}; for (const [k, sel] of Object.entries(OPTS)) o[k] = $(sel).value.trim(); return o; }
$('#btn-new').onclick = () => openNewSession();
function openNewSession(cwd, { addDirs = [] } = {}) {
  dlg.__pc = isAbs(cwd) ? '' : pcOf(cur()?.profile); dlg.__dirs = {}; // whose folder the field starts with (pcdir.js) // cwd: preset folder (the workspace view's "여기서 새 세션"); addDirs: more folders it may read (--add-dir, 업무 건)
  $('#new-cwd').value = isAbs(cwd) ? cwd : isAbs(cur()?.cwd) ? cur().cwd : '';
  newAddDirs(addDirs.filter(isAbs));
  const ps = $('#new-profile');
  ps.replaceChildren(...S.profiles.map((p) => el('option', { value: p.id === 'default' ? '' : p.id, text: p.id === 'default' ? 'Claude (기본 · ~/.claude)' : `${p.name}${p.model ? ` · ${p.model}` : ''} (${shortPath(p.dir)})` })));
  delete ps.dataset.prev; // 연결한 프로필을 고르기 전의 프로필: 이 창을 열 때마다 새로
  let last = {};
  try { last = JSON.parse(localStorage.getItem('newSessionOpts') || '{}'); for (const [k, sel] of Object.entries(OPTS)) $(sel).value = last[k] || ''; } catch { /* no saved options */ }
  if (cur()?.profile && cur().profile !== 'default') ps.value = cur().profile; // follow the session you are looking at
  if (isAbs(cwd) && ps.value.startsWith('@')) ps.value = ''; // a folder of this PC was asked for
  // a remembered model must not leak into another profile: `--model` would override that profile's own model
  if ((last.profile || '') !== ps.value) $('#new-model').value = '';
  modelHint();
  if (ps.value && isAnthropicModel($('#new-model').value)) $('#new-model').value = ''; // a Claude model name saved with a gateway profile (an older leak)
  if (!['bg', 'chat', 'team'].includes($('#new-mode').value) && !Object.hasOwn(AGENTS, $('#new-mode').value)) $('#new-mode').value = 'bg'; // 지난번에 고른 AI 의 연결을 끊었음
  for (const k of Object.keys(AGENTS).filter(isProfileAi)) { const on = S.profiles.some((p) => p.id === k); $(`#new-who [data-w="${k}"]`).hidden = !on; if (!on && $('#new-mode').value === k) $('#new-mode').value = 'bg'; }
  // 연결한 프로필은 프로필 알약이 아니라 카드 :: 그 세션을 보며 열었거나 지난번에 그 프로필이었으면 그 카드로 (Claude 로 바꾸면 기본 프로필)
  if (isProfileAi(ps.value)) { if (whoOf($('#new-mode').value) === 'claude') $('#new-mode').value = ps.value; ps.dataset.prev = ''; }
  $('#new-adv-body').hidden = true; $('#new-adv').setAttribute('aria-expanded', 'false'); // 세부 설정은 접어 둔 채로
  api.agyBin().then((b) => { $('#new-who [data-w="agy"]').hidden = !b; if (!b && $('#new-mode').value === 'agy') { $('#new-mode').value = 'bg'; teamFields(); } });
  api.connState().then((st) => { CONN = st; for (const k of Object.keys(AGENTS).filter((x) => AGENTS[x].linked && isCli(x))) { $(`#new-who [data-w="${k}"]`).hidden = !st[k]?.found; if (!st[k]?.found && $('#new-mode').value === k) $('#new-mode').value = 'bg'; } teamFields(); }); // its models may come last: drawn again
  api.codexBin().then(async (b) => { $('#new-who [data-w="codex"]').hidden = !b; if (b) CODEX_MODELS = await api.codexModels(); if (!b && $('#new-mode').value === 'codex') $('#new-mode').value = 'bg'; teamFields(); });
  { const lab = typeof LAB_ON !== 'undefined' && LAB_ON.has('team'); $('#new-run [data-m="team"]').hidden = !lab; if (!lab && $('#new-mode').value === 'team') $('#new-mode').value = 'bg'; }
  teamFields();
  dlg.showModal();
};
$('#new-pick').onclick = async () => { const d = await (dlg.__pc ? pickPcDir(dlg.__pc, $('#new-cwd').value) : api.pickDir()); if (d) { $('#new-cwd').value = d; nsSummary(); } };
// 함께 여는 폴더 (--add-dir): a line under 작업 폴더, each with × — 백그라운드 세션만 (다른 실행 방식은 이 폴더 없이 시작)
function newAddDirs(list) {
  dlg.__addDirs = list; const box = $('#new-adddirs'); box.hidden = !list.length;
  box.replaceChildren(...(list.length ? [el('span', { 'data-tip': '백그라운드나 연결한 Claude 프로필로 시작할 때 이 폴더도 읽을 수 있게 엽니다 (claude --add-dir)', text: '함께 여는 폴더 (--add-dir) ' }), ...list.map((d) => el('span', { class: 'pbadge', 'data-tip': d }, shortPath(d), el('button', { type: 'button', class: 'x', text: '×', onclick: () => newAddDirs(list.filter((x) => x !== d)) })))] : []));
}
// the model field is per profile: switching profiles clears it, the placeholder names what an empty field means, and the
// list offers that profile's models — the default profile's aliases (the datalist in index.html) or the other profile's
// settings.json model — plus the models its sessions have actually used (from the stats, fetched once per profile).
const seenModels = new Map(); // profile id → models seen in its transcripts, most used first
function modelChoices(id, later) { // later: called once when the profile's used models have come in
  const inp = $('#new-model'), p = S.profiles.find((x) => x.id === id);
  if (!inp.__aliases) inp.__aliases = (inp.__opts || []).map((o) => o.value); // what select.js read from the datalist
  if (!seenModels.has(id)) {
    seenModels.set(id, []);
    api.globalStats({ profile: id }).then((g) => { seenModels.set(id, Object.entries(g.byModel || {}).filter(([m]) => m !== '<synthetic>').sort((a, b) => b[1].output - a[1].output).map(([m]) => m)); later(); }).catch(() => {});
  }
  return [...new Set([...(baseProfile(id) === 'default' ? inp.__aliases : [p?.model].filter(Boolean)), ...seenModels.get(id)])];
}
function applyModelOptions() {
  const id = $('#new-profile').value || 'default';
  $('#new-model').__opts = modelChoices(id, () => { if (($('#new-profile').value || 'default') === id) applyModelOptions(); }).map((v) => ({ value: v, text: v }));
}
const isAnthropicModel = (m) => !!m && (/^claude-/.test(m) || ($('#new-model').__aliases || []).includes(m));
const baseProfile = (id) => id.replace(/^@[^/]+\/?/, '') || 'default'; // '@pc' = 그 PC 의 기본 프로필, '@pc/x' = 그 PC 의 x
function modelHint() {
  const id = $('#new-profile').value || 'default', p = S.profiles.find((x) => x.id === id), other = baseProfile(id) !== 'default';
  $('#new-model').placeholder = other ? `비워 두면 프로파일 모델 (${p?.model || '설정값'})` : '기본값 (settings.json)';
  applyModelOptions();
  // effort is an Anthropic-model setting (thinking budget): meaningless for a gateway profile's model, so it is left off
  const eff = $('#new-effort'); eff.disabled = other; if (other) eff.value = '';
  eff.closest('label').classList.toggle('off', other);
  eff.closest('label').title = other ? `${p?.model || '이 프로파일의 모델'}에는 effort 설정이 적용되지 않습니다` : '';
}
$('#new-profile').onchange = () => { $('#new-model').value = ''; modelHint(); };
dlg.onclose = async () => {
  if (dlg.returnValue !== 'ok') return;
  let cwd = $('#new-cwd').value.trim(); const name = $('#new-name').value.trim(), prompt = $('#new-prompt').value.trim();
  if (!cwd) return alert('작업 폴더를 선택하세요');
  if (dlg.__pc) { // typed by hand, on a PC whose folders only that PC knows: asked before anything starts, and the form comes back as it was
    const d = await api.pcDirs(dlg.__pc, cwd).catch((e) => ({ error: String(e.message).replace(/^.*?Error: /, '') }));
    if (d.error || d.missing) { alert(d.error || `${dlg.__pc.slice(1)} 에 이 폴더가 없습니다.\n${d.dir}`); dlg.returnValue = ''; dlg.showModal(); return; }
    cwd = d.dir;
  }
  const { mode, persona, memberModel, codexYolo, ...opts } = readOpts();
  const addDirs = dlg.__addDirs || []; // 함께 여는 폴더 (업무 건): 백그라운드 · 연결한 프로필의 claude 에 --add-dir
  try { localStorage.setItem('newSessionOpts', JSON.stringify({ ...opts, mode, persona, memberModel, codexYolo })); } catch { /* fine */ }
  if (mode === 'team' && String(opts.profile).startsWith('@')) return alert('협업 모드는 이 PC 의 세션만 됩니다');
  if (!isCli(mode) && !dlg.__pc && await needClaude(() => { dlg.returnValue = ''; dlg.showModal(); })) return;
  if (mode === 'chat') { newChatTab({ cwd, name, prompt, opts }); return; }
  if (isCli(mode)) { const local = cliLocal(mode, { cwd, name, prompt, model: AGENTS[mode].modelInTui ? '' : opts.model, codexYolo }); S.local.push(local); S.tab = 'terminal'; openSession(local.sessionId); return; }
  if (isProfileAi(mode)) { // 이 탭에서 claude-<id> 를 직접 :: 그 프로필의 데몬 (상시 서비스가 없음) 을 쓰지 않는다. id 를 정해 주어 탭이 곧 그 세션 (끝난 뒤 이어가기 = --resume)
    const id = crypto.randomUUID();
    let flags; try { flags = await api.claudeFlags({ name, model: opts.model, effort: opts.effort, permissionMode: opts.permissionMode, agent: opts.agent, addDirs }); } catch (e) { return alert(e.message); }
    const local = { sessionId: id, short: id.slice(0, 8), local: true, profile: mode, name: name || `${baseName(cwd)} (${AGENTS[mode].name})`, cwd, args: ['--session-id', id, ...flags, ...(prompt ? ['--', prompt] : [])] };
    S.local.push(local); S.tab = 'terminal'; openSession(local.sessionId); return;
  }
  // instant feedback: a placeholder tab while `claude --bg` boots the worker (≈1–3 s), swapped for the real session
  const ph = { sessionId: 'starting-' + Date.now(), local: true, starting: true, name: name || baseName(cwd), cwd, profile: opts.profile || 'default' };
  S.local.push(ph); S.tab = 'terminal'; openSession(ph.sessionId);
  const dropPlaceholder = (replaceWith) => { const i = S.tabs.indexOf(ph.sessionId); S.local = S.local.filter((x) => x !== ph); if (replaceWith && i !== -1 && !S.tabs.includes(replaceWith)) S.tabs[i] = replaceWith; else S.tabs = S.tabs.filter((x) => x !== ph.sessionId); if (S.sel === ph.sessionId) S.sel = replaceWith || S.tabs[0] || null; }; // the session may already be a tab (opened from the list meanwhile)
  const r = await (mode === 'team' ? api.teamStart({ cwd, name, task: prompt, persona, memberModel, ...opts }) : api.newSession({ cwd, name, prompt, ...opts, addDirs })).catch((e) => ({ ok: false, output: e.message }));
  const notTrusted = !r.ok && /Added folder not trusted: (.+?)\. Leave out/.exec(r.output || ''); // claude --bg 는 신뢰하지 않은 --add-dir 폴더면 시작을 거부
  if (notTrusted) {
    dropPlaceholder(); renderSessionList(); renderTabs(); renderDetail();
    const go = await askConfirm(`함께 여는 폴더를 Claude Code 가 아직 신뢰하지 않습니다.\n${notTrusted[1]}\n\n이 폴더 없이 시작할까요? 그 폴더에서 claude 를 한 번 열어 신뢰하면 다음부터 함께 열 수 있습니다.`, { title: '새 세션', ok: '빼고 시작', danger: false });
    if (go) { dlg.__addDirs = addDirs.filter((d) => d !== notTrusted[1]); dlg.onclose(); } // the form still holds what was typed: start again without it
    return;
  }
  if (r.ok) {
    await loadSessions();
    const s = S.sessions.find((x) => x.short === r.id);
    dropPlaceholder(s?.sessionId);
    if (s) { S.tab = 'terminal'; openSession(s.sessionId); } else { renderSessionList(); renderTabs(); renderDetail(); }
    return;
  }
  dropPlaceholder(); renderSessionList(); renderTabs(); renderDetail();
  if (!r.untrusted || mode === 'team') return alert(r.output || '세션 생성 실패'); // a team needs a folder Claude Code already trusts
  if (String(opts.profile).startsWith('@')) return alert('원격 PC 가 아직 이 폴더를 신뢰하지 않습니다. 그 PC 에서 이 폴더로 claude 를 한 번 열어 신뢰해 주세요.'); // ssh 안의 대화형 claude 는 그 Mac 의 키체인 로그인을 못 읽는다
  // Untrusted folder: open claude interactively in our terminal so the trust prompt can be answered.
  const flags = Object.entries({ name, ...opts }).flatMap(([k, v]) => { const f = { name: '--name', model: '--model', effort: '--effort', permissionMode: '--permission-mode', agent: '--agent' }[k]; return v && f ? [f, v] : []; });
  const local = { sessionId: 'local-' + Date.now(), local: true, name: name || baseName(cwd), cwd, profile: opts.profile || 'default', args: [...flags, ...addDirs.flatMap((d) => ['--add-dir', d]), ...(prompt ? [...(addDirs.length ? ['--'] : []), prompt] : [])] }; // --add-dir takes several values: -- ends them
  S.local.push(local);
  S.tab = 'terminal';
  openSession(local.sessionId);
};

// a Codex · agy tab (the 새 세션 dialog's, ccm-send new --codex · --agy): a terminal that runs the CLI in cwd. Codex: --no-daemon
// so this tab's codex holds the conversation itself (main.js cliPty). Both YOLO unless the dialog was set to ask (agy: else its Auto
// mode, whose safety check stops even a (회신) to the session that made it). Its conversation,
// once there, takes the tab over (adoptCliTabs)
function cliLocal(cli, { cwd, name, prompt, model, codexYolo }) {
  const args = agentStart(cli, { model, prompt, ask: codexYolo === 'ask' });
  return { sessionId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, local: true, provider: cli, profile: cli, name: name || `${baseName(cwd)} (${AGENTS[cli].name})`, cwd, args };
}
// ccm-send new --codex · --agy (main.js newCliFromSession): that tab added beside the others without taking the screen, its
// terminal started at once (sized when first shown). → its pty id
async function ccmNewCli({ cli, cwd, name, prompt, model }) {
  let codexYolo; try { codexYolo = JSON.parse(localStorage.getItem('newSessionOpts') || '{}').codexYolo; } catch { /* default */ }
  const s = cliLocal(cli, { cwd, name, prompt, model, codexYolo });
  S.local.push(s); S.tabs.push(s.sessionId);
  S.terms.set(s.sessionId, createTerm(s));
  await attach(s);
  renderSessionList(); renderTabs();
  return S.terms.get(s.sessionId)?.ptyId || null;
}

// ccm-send new --<연결한 프로필> · a message to one that ended (main.js profileTab): claude-<id> in a tab beside the others, the screen
// staying where it is — that AI's 새 세션 tab, with the id main gave. A tab still there for it (ended) is replaced. → its pty id
async function ccmProfileTab({ id, cwd, name, args, profile }) { // profile 'default' :: CCMy start_session in a folder Claude Code trusts only one above
  const old = S.terms.get(id); if (old) { if (old.ptyId) api.ptyKill(old.ptyId); old.term.dispose(); S.terms.delete(id); }
  const s = { sessionId: id, short: id.slice(0, 8), local: true, profile, name, cwd, args };
  S.local = S.local.filter((x) => x.sessionId !== id); S.local.push(s); if (!S.tabs.includes(id)) S.tabs.push(id);
  S.terms.set(id, createTerm(s));
  await attach(s);
  renderSessionList(); renderTabs(); if (S.sel === id) renderDetail();
  return S.terms.get(id)?.ptyId || null;
}
// main.js confirmTrust: the lines on screen of the tab whose terminal is that pty (a tab not shown still keeps its screen)
function ccmPtyScreen(ptyId) {
  const t = [...S.terms.values()].find((x) => x.ptyId === ptyId); if (!t) return null;
  const b = t.term.buffer.active, out = [];
  for (let i = b.baseY; i < b.baseY + t.term.rows; i++) out.push(b.getLine(i)?.translateToString(true) || '');
  return out;
}
// main.js trustFolder: the lines a program drew, from its raw output (a terminal no tab shows)
const ccmTextScreen = (text, cols, rows) => new Promise((ok) => { const t = new Terminal({ cols, rows, allowProposedApi: true }); t.write(text, () => { const b = t.buffer.active; ok(Array.from({ length: rows }, (_, i) => b.getLine(b.baseY + i)?.translateToString(true) || '')); t.dispose(); }); });
// main.js cdSession: what the user has typed and not sent ('' none, null no input box on screen). Dim text there is Claude Code's own suggestion
function termDraft(t) {
  const b = t.buffer.active;
  for (let i = b.baseY + t.rows - 1; i >= b.baseY; i--) {
    const l = b.getLine(i); if (!/^\s*❯/.test(l?.translateToString(true) || '')) continue;
    let end = i + 1; while (end < b.baseY + t.rows && !/^\s*─/.test(b.getLine(end)?.translateToString(true) || '')) end++;
    if (end === b.baseY + t.rows) end = i + 1; // no lower edge in sight: this line only
    let s = ''; for (let y = i; y < end; y++) { const r = b.getLine(y); for (let x = 0; x < r.length; x++) { const c = r.getCell(x); if (!c.isDim() && !(c.isInverse() && r.getCell(x + c.getWidth())?.isDim())) s += c.getChars(); } } // the cursor stands on the suggestion's first letter: not dim
    return s.replace('❯', '').trim();
  }
  return null;
}
const ccmPtyDraft = (ptyId) => { const t = [...S.terms.values()].find((x) => x.ptyId === ptyId); return t ? termDraft(t.term) : null; };
const ccmTextDraft = (text, cols, rows) => new Promise((ok) => { const t = new Terminal({ cols, rows, allowProposedApi: true }); t.write(text, () => { ok(termDraft(t)); t.dispose(); }); });
// ccm-send new (main.js sendFromSession): the session another session just started gets a tab beside the others, the screen
// staying where it is (it showed only in the list). The list may not have it yet: a few reloads. short id; profile picks among equal ones
async function ccmAddTab(short, profile) {
  for (let i = 0; i < 8; i++) {
    await loadSessions();
    const hits = S.sessions.filter((x) => x.short === short), s = hits.find((x) => x.profile === profile) || hits[0];
    if (s) { if (!S.tabs.includes(s.sessionId)) { S.tabs.push(s.sessionId); renderTabs(); } return true; }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

// ---------- right-click menu on a session row or tab ----------
const ctx = $('#ctx');
function hideCtx() { ctx.classList.add('hidden'); }
// a row: icon (an ICON path or a node) · text · a dim note on the right; cls 'danger' = red
const ctxItem = (icon, text, fn, note, cls = '') => el('div', { class: 'item ' + cls, onclick: () => { hideCtx(); fn(); } }, icon instanceof Node ? icon : svgIcon(icon), el('span', { text }), note ? el('span', { class: 'k', text: note }) : null);
const ctxSep = () => el('div', { class: 'sep' }), ctxSec = (text) => el('div', { class: 'sec', text });
const forkItem = (s) => (canFork(s) ? el('div', { class: 'item has-sub' }, svgIcon(ICON.fork), el('span', { text: '포크' }), el('span', { class: 'k chev', text: '›' }),
  el('div', { class: 'sub' }, ctxSec('지금까지의 대화를 복사해 새 세션'), ...FORK_WAYS.map(([wt, text, note]) => { const i = ctxItem(ICON.fork, text, () => forkFrom(s, null, wt)); i.dataset.tip = note; return i; }))) : null);
const ctxSection = (title, rows) => (rows.some(Boolean) ? [ctxSep(), ctxSec(title), ...rows] : []);
function showMenu(e, items) { // a separator is never doubled or last
  ctx.replaceChildren(...items.filter(Boolean).filter((x, i, a) => !(x.classList.contains('sep') && (!a[i + 1] || a[i + 1].classList.contains('sep')))));
  ctx.classList.remove('hidden', 'flip');
  const w = ctx.offsetWidth, h = ctx.offsetHeight;
  ctx.style.left = Math.min(e.clientX, innerWidth - w - 8) + 'px';
  ctx.style.top = Math.min(e.clientY, innerHeight - h - 8) + 'px';
  ctx.classList.toggle('flip', ctx.getBoundingClientRect().right + 230 > innerWidth); // its side menu opens to the left
}
// ccm-send new 로 만든 세션을 만든 세션의 가족에서 떼고 (탭은 그 가족 바로 뒤에) 다시 묶는다 (main.js ccmsend:solo)
async function setSolo(s, on) {
  try { await api.ccmsendSolo(s.sessionId, on); } catch (x) { return alert(String(x.message).replace(/^.*?Error: /, '')); }
  if (on && !S.tabs.includes(s.sessionId)) { const i = S.tabs.indexOf(s.madeById); S.tabs.splice(i < 0 ? S.tabs.length : i + 1, 0, s.sessionId); }
  await loadSessions();
}
function showCtx(e, s) {
  e.preventDefault(); e.stopPropagation(); hideTip();
  const t = S.terms.get(s.sessionId), id = s.sessionId;
  const bg = s.kind === 'background';
  const head = [el('div', { class: 'hd' }, el('span', { class: `glyph ${activity(s)}${fresh(s)} ${s.live || s.local ? 'live' : 'off'}` }), el('b', { text: s.name }), el('span', { class: 'tag', text: s.local ? '새 세션' : !s.live ? '꺼짐' : bg ? '백그라운드' : '실행 중' })),
    s.cwd ? el('div', { class: 'path', text: (isAway(s) ? `${s.machine || s.profile.slice(1)} · ` : '') + shortPath(s.cwd) }) : null, ctxSep()];
  const open = [S.tabs.includes(id) && id === S.sel ? null : ctxItem(ICON.tab, '탭으로 열기', () => openSession(id)), id === S.sel ? null : ctxItem(ICON.eye, '엿보기', () => peekSession(id), kbd('⌥ 클릭'))];
  const close = S.tabs.includes(id) ? ctxItem(ICON.x, '탭 닫기', () => closeTab(id)) : null;
  // 나란히 보기: a tab is in one group at most. 새 묶음 = this tab with the one on screen (when that one is in none)
  const sg = gOf(id), into = S.groups.filter((g) => g !== sg && !groupTeam(g) && g.ids.length < SPLIT_MAX);
  const group = ctxSection('나란히 보기', [
    sg ? ctxItem(ICON.x, '묶음에서 빼기', () => dropSplit(id), '탭은 그대로') : null,
    sg ? ctxItem(ICON.unlink, '묶음 풀기', () => setGroup(null, sg), gName(sg)) : null,
    !sg && !curG() && id !== S.sel && cur() ? ctxItem(ICON.halves, '새 묶음 만들기', () => addSplit(id, null), '지금 탭과') : null,
    into.length ? el('div', { class: 'item has-sub' }, svgIcon(ICON.addPane), el('span', { text: sg ? '다른 묶음으로' : '묶음에 추가' }), el('span', { class: 'k chev', text: '›' }),
      el('div', { class: 'sub' }, ctxSec('어느 묶음에'), ...into.map((g) => ctxItem(el('span', { class: 'gdot', style: `background:${g.color || 'var(--acc)'}` }), gName(g), () => addSplit(id, g), `${g.ids.length} / ${SPLIT_MAX}`)))) : null]);
  const lead = s.soloFrom && S.sessions.find((x) => x.sessionId === s.soloFrom);
  const kin = s.madeBy ? ctxItem(ICON.solo, '단독 세션으로 분리', () => setSolo(s, true), '묶음에서 나와 일반 탭으로') : lead ? ctxItem(ICON.twig, '다시 묶기', () => setSolo(s, false), `「${lead.name.length > 16 ? lead.name.slice(0, 15) + '…' : lead.name}」 밑으로`) : null;
  const free = s.fork && !s.madeBy ? ctxItem(ICON.solo, '새 세션으로 독립…', () => renameFlow(s, true), '기억은 그대로') : null;
  const items = foreign(s) ? [ // Codex · agy 세션 :: 이어가기는 codex resume · agy --conversation, 이름 변경 · 삭제 · 백그라운드는 Claude 경로라 뺀다
    ...head, ...open,
    t?.ptyId ? ctxItem(ICON.stop, '끝내기', () => api.ptyKill(t.ptyId), `이 탭의 ${cliName(s)} · 기록은 그대로`)
      : !s.live && !s.local ? ctxItem(ICON.play, '이어가기', () => { openSession(id); S.tab = 'terminal'; renderDetail(); attach(s); }, AGENTS[s.provider].resumeHint) : null,
    ctxSep(), close, kin,
    s.live || s.local || isAway(s) ? null : ctxItem(ICON.trash, '완전 삭제…', () => deleteFlow(s), '세션 + 대화 기록', 'danger'),
  ] : [
    ...head, ...open,
    t?.ptyId ? ctxItem(t.direct ? ICON.stop : ICON.detach, t.direct ? '끝내기' : s.live ? '떼기' : '터미널 닫기', () => api.ptyKill(t.ptyId), t.direct ? '이 탭의 Claude · 기록은 그대로' : s.live ? 'detach' : null)
      : (!s.live || bg) ? ctxItem(s.live ? ICON.attach : ICON.play, s.live ? '붙기' : '이어가기', () => { openSession(id); S.tab = 'terminal'; renderDetail(); attach(s); }, s.live ? 'attach' : 'resume')
      : termRun(s) ? ctxItem(ICON.enter, '여기서 이어서', () => endTerminal(s, true), '터미널의 Claude 를 끝내고') : null,
    t?.ptyId && t.direct && termRun(s) ? ctxItem(ICON.moon, '백그라운드로 옮기기', () => endTerminal(s, true, true), 'CCM 을 닫아도 계속') : null,
    ...(teamOf(id) ? (() => { const t = teamOf(id), m = teamMember(t, id); return ctxSection('협업', [m.lead ? null : ctxItem(ICON.x, '팀에서 빼기', () => api.teamRemove(t.id, m.short), '세션은 그대로'), ctxItem(ICON.list, '팀 기록 열기', () => api.teamLog(t.id)), ctxItem(ICON.team, '협업 끝내기', () => endTeam(t), '세션은 그대로')]); })() : group),
    ctxSep(),
    s.local ? null : ctxItem(ICON.pen, '이름 변경…', () => renameFlow(s)),
    s.profile === 'default' && !s.local ? ctxItem(ICON.folder, '작업 폴더 바꾸기…', () => cdFlow(s), '대화는 그대로') : null,
    forkItem(s), free,
    awayItem(s),
    needsInput(s) ? ctxItem(ICON.bell, '입력 대기 해제', () => setNeedsOff([id]), '답할 필요 없음') : id in needsOff ? ctxItem(ICON.bell, '입력 대기 다시 표시', () => setNeedsOff([id], false)) : null,
    s.job ? ctxItem(ICON.pin, s.pinned ? '핀 해제' : '핀 고정', () => api.setPinned(s.short, !s.pinned, s.profile).then(loadSessions), s.pinned ? null : '맨 위로') : null,
    bg && s.live ? ctxItem(ICON.stop, '중지', () => act('stop', s)) : termRun(s) && !(t?.ptyId && t.direct) ? ctxItem(ICON.stop, '터미널 세션 끝내기', () => endTerminal(s, false)) : null, // a tab's own Claude: 끝내기 above
    bg ? ctxItem(ICON.reload, '재시작', () => act('respawn', s), 'respawn') : null,
    ctxSep(), close,
    kin,
    s.madeBy ? ctxItem(ICON.box, '보관', () => api.ccmsendArchive(s.sessionId).then(loadSessions, (x) => alert(String(x.message).replace(/^.*?Error: /, ''))), `${s.madeBy} 가 만든 세션 · 끝내고 목록에서 뺌 · 기록은 유지`) : null,
    s.local || (s.live && !bg) ? null : ctxItem(ICON.trash, bg ? '세션 삭제…' : '트랜스크립트 삭제…', () => deleteFlow(s), bg ? '대화 기록은 유지' : null, 'danger'),
    bg && s.file && !s.local ? ctxItem(ICON.trash, '완전 삭제…', () => deleteFlow(s, { purge: true }), '세션 + 대화 기록', 'danger') : null,
  ];
  showMenu(e, items);
}
// right-click on a group's icon: show it, its name and colour, ungroup or close its tabs
function groupCtx(e, g, see) {
  e.preventDefault(); e.stopPropagation(); hideTip();
  const paint = (c) => { g.color = c; hideCtx(); renderTabs(); if (g === curG()) renderDetail(); };
  showMenu(e, [
    el('div', { class: 'hd', style: g.color ? `--acc:${g.color}` : null }, svgIcon(ICON.grid), el('b', { text: gName(g) }), el('span', { class: 'tag', text: `창 ${g.ids.length}개` })), ctxSep(),
    g === curG() && S.view === 'sessions' ? null : ctxItem(ICON.eye, '이 묶음 보기', see),
    ctxItem(ICON.pen, '이름 바꾸기…', () => renameGroup(g)),
    ctxSec('색'), el('div', { class: 'sw' }, ...GCOL.map((c) => el('i', { class: c === g.color ? 'on' : '', style: `background:${c || 'var(--acc)'}`, 'data-tip': c ? null : '테마 색', onclick: () => paint(c) }))),
    ctxSep(),
    ctxItem(ICON.unlink, '묶음 풀기', () => setGroup(null, g), '탭은 그대로'),
    ctxItem(ICON.x, '묶음 닫기', () => { for (const id of [...g.ids]) closeTab(id); }, '탭도 닫음', 'danger'),
  ]);
}
function renameGroup(g) { // the session rename dialog, for a group's name (empty: back to 「묶음 N」)
  $('#rename-name').value = gName(g); $('#rename-hint').textContent = '나란히 보기 묶음의 이름 · 비우면 「묶음 N」';
  dlgRename.returnValue = ''; // Esc keeps the last value
  dlgRename.onclose = () => { if (dlgRename.returnValue === 'ok') { g.name = $('#rename-name').value.trim() || undefined; renderTabs(); } };
  dlgRename.showModal(); $('#rename-name').select();
}
document.addEventListener('mousedown', (e) => { if (!ctx.contains(e.target)) hideCtx(); }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideCtx(); }, true);
window.addEventListener('blur', () => ctx.classList.add('hidden')); // app lost focus: drop the menu, leave the list as is

const dlgRename = $('#dlg-rename');
// free: 포크를 원본과 상관없는 세션으로 (새 이름을 정하고, main.js 의 포크 기록만 지운다 — 대화 · 폴더는 그대로)
function renameFlow(s, free) {
  const inp = $('#rename-name'), oks = dlgRename.querySelectorAll('button[value="ok"]');
  inp.value = free ? '' : s.name; inp.placeholder = free ? '이 세션에서 할 일' : '';
  inp.oninput = () => { for (const b of oks) b.disabled = !inp.value.trim(); }; inp.oninput(); // the hidden one too: Enter
  dlgRename.querySelector('h3').textContent = free ? '새 세션으로 독립' : '이름 변경'; oks[1].textContent = free ? '독립' : '변경';
  dlgRename.returnValue = '';
  $('#rename-hint').textContent = free ? '지금까지의 대화와 작업 폴더는 그대로 두고, 원본과의 연결만 끊습니다. 목록에서도 원본 밑이 아니라 따로 나옵니다. 다시 포크로 되돌릴 수는 없습니다.' : s.live
    ? '실행 중인 세션: 붙어 있는 터미널에 /rename 을 보내고, 기록 파일(job · custom-title)도 함께 갱신합니다.'
    : '기록 파일(job 이름 · respawn 플래그 · custom-title.json)을 갱신합니다.';
  dlgRename.onclose = async () => {
    const name = inp.value.trim(), fail = (e) => { alert(String(e.message).replace(/^.*?Error: /, '')); return true; };
    if (dlgRename.returnValue !== 'ok' || !name || (name === s.name && !free)) return;
    const no = await api.renameSession({ sessionId: s.sessionId, projectDir: s.projectDir, profile: s.profile, name }).then(() => false, fail);
    if (free && (no || await api.unfork(s.sessionId).then(() => false, fail))) return loadSessions();
    if (free && S.tabs.includes(s.sessionId) && !gOf(s.sessionId)) { S.tabs = S.tabs.filter((id) => id !== s.sessionId); besideSource(s.sessionId, s.madeById); if (!S.tabs.includes(s.sessionId)) S.tabs.push(s.sessionId); } // behind the forks that stay
    if (s.live) {
      const t = S.terms.get(s.sessionId);
      if (t?.ptyId) api.ptyWrite(t.ptyId, `/rename ${name}\r`);
      else if (s.kind === 'background') { // ponytail: attach, give the TUI a moment to come up, then send the slash command
        openSession(s.sessionId); S.tab = 'terminal'; renderDetail(); await attach(s);
        const tt = S.terms.get(s.sessionId);
        setTimeout(() => tt?.ptyId && api.ptyWrite(tt.ptyId, `/rename ${name}\r`), 2500);
      }
    }
    setTimeout(async () => { await loadSessions(); if (S.view === 'workspace' && typeof renderWorkspace === 'function' && WS.data) renderWorkspace({ still: true }); }, 800); // the card line follows the new name
  };
  dlgRename.showModal();
  inp.select();
}
// 작업 폴더 바꾸기 (main.js cdSession): the talk goes on in another folder; the files stay where they are
function cdFlow(s) {
  const own = s.kind !== 'background' && S.terms.get(s.sessionId)?.ptyId; // its Claude runs in this tab
  if (s.kind !== 'background' && !(own && s.live)) return askConfirm(s.live ? 'CCM 밖의 터미널에서 실행 중인 세션입니다. 메뉴의 「여기서 이어서」로 가져온 뒤 다시 해 주세요.' : '꺼진 세션입니다. 메뉴의 「이어가기」로 연 뒤 다시 해 주세요.', { title: '작업 폴더 바꾸기', notice: true });
  const d = $('#dlg-cd'), inp = $('#cd-dir'), ok = $('#cd-ok'), hint = $('#cd-hint'), no = $('#cd-no'); let busy = false;
  const say = (t, bad) => { hint.textContent = t; hint.style.color = bad ? 'var(--bad)' : ''; };
  const info = '대화를 그대로 이어 가면서 일하는 폴더만 바꿉니다. 파일은 옮기지 않습니다. 이 세션이 쓰던 메모리는 새 폴더로 복사하고, 앞으로도 그곳에 저장하게 합니다.' + (s.live ? '' : ' 꺼진 세션이라 잠깐 켰다가 다시 끕니다.');
  const lock = (on) => { busy = on; inp.disabled = no.disabled = $('#cd-pick').disabled = on; ok.disabled = on || !inp.value.trim(); ok.textContent = on ? '옮기는 중…' : '옮기기'; };
  $('#cd-from').textContent = shortPath(s.cwd); inp.value = ''; say(info); lock(false);
  $('#cd-dirs').replaceChildren(...[...new Set([...S.sessions].sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0)).filter((x) => !isAway(x) && x.cwd && x.cwd !== s.cwd && !/[\\/]\.claude[\\/]worktrees[\\/]/.test(x.cwd)).map((x) => x.cwd))].slice(0, 20).map((c) => el('option', { value: shortPath(c) })));
  inp.oninput = () => { say(info); lock(false); };
  $('#cd-pick').onclick = async () => { const p = await api.pickDir(); if (p) { inp.value = p; inp.oninput(); } };
  no.onclick = () => d.close(); d.oncancel = (e) => { if (busy) e.preventDefault(); };
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault(); if (busy || !inp.value.trim()) return;
    say(info); lock(true);
    const r = await api.cdSession({ sessionId: s.sessionId, ptyId: own, dir: plHome(inp.value.trim()) }).catch((x) => ({ error: String(x.message).replace(/^.*?Error: /, '') }));
    lock(false); if (r.error) return say(r.error, true);
    d.close(); await loadSessions();
    if (r.warn) alert(r.warn);
  };
  d.showModal(); inp.focus();
}
// in-app confirm: native confirm() looks foreign and can leave the window without keyboard focus on macOS. 취소 is the first
// (default) button, so Enter never confirms by accident; only the 확인 button resolves true (Esc, 취소, backdrop → false)
function askConfirm(body, { title = '확인', ok = '확인', danger = true, notice = false } = {}) { // notice: just a report, 확인 only
  const d = $('#dlg-confirm'), b = $('#confirm-ok'), c = $('#confirm-cancel');
  $('#confirm-title').textContent = title; $('#confirm-body').textContent = body; b.textContent = ok; b.classList.toggle('danger', danger); c.hidden = notice;
  return new Promise((res) => { d.onclose = () => res(d.returnValue === 'ok'); d.returnValue = ''; d.showModal(); (notice ? b : c).focus(); });
}
async function deleteFlow(s, { purge = false } = {}) {
  if (foreign(s)) {
    if (!(await askConfirm(`"${s.name}" ${cliName(s)} 세션과 대화 기록을 영구 삭제할까요?\n이 세션은 더 이상 이어갈 수 없습니다.`, { title: '완전 삭제', ok: '삭제' }))) return;
    try { await purgeSession(s); } catch (e) { return alert(String(e.message).replace(/^.*?Error: /, '')); }
  } else if (s.kind === 'background') {
    const what = purge ? '세션과 대화 기록(트랜스크립트)을 모두 영구 삭제할까요?\n이 세션은 더 이상 이어갈 수 없습니다.' : '백그라운드 세션을 삭제할까요?\n대화 기록(트랜스크립트)은 남아 「트랜스크립트만」 그룹에서 다시 이어갈 수 있습니다.';
    if (!(await askConfirm(`"${s.name}" ${s.live ? '(실행 중이라 먼저 중지합니다) ' : ''}${what}`, { title: purge ? '완전 삭제' : '세션 삭제', ok: '삭제' }))) return;
    if (s.live) await api.agentAction('stop', s.short, s.profile);
    const r = await api.agentAction('rm', s.short, s.profile);
    if (!r.ok) { alert(r.output || 'rm 실패'); return; }
    if (purge && s.file) await api.deleteTranscript({ sessionId: s.sessionId, projectDir: s.projectDir, profile: s.profile }).catch((e) => alert(e.message));
  } else {
    if (!(await askConfirm(`"${s.name}" 의 트랜스크립트(${fmtBytes(s.size)})를 영구 삭제할까요?\n이 세션은 더 이상 이어갈 수 없습니다.`, { title: '트랜스크립트 삭제', ok: '삭제' }))) return;
    await api.deleteTranscript({ sessionId: s.sessionId, projectDir: s.projectDir, profile: s.profile }).catch((e) => alert(e.message));
  }
  api.ccmsendForget(s.machine, s.short);
  closeTab(s.sessionId);
  loadSessions();
}

// ---------- 세션 정리 (세션 목록 › 정리): 후보는 cleanup.js 가 이유별로 찾고, 지우는 길은 deleteFlow 의 완전 삭제와 같음 ----------
const CL = { days: 30, pick: new Set(), open: new Set() }; // open: the groups unfolded in the dialog
const cleanupFind = () => cleanupGroups(S.sessions, { open: S.tabs, days: CL.days, archived: S.archived });
function renderCleanupBtn() {
  const n = cleanupFind().filter((g) => g.on).reduce((a, g) => a + g.items.length, 0);
  $('#btn-cleanup').replaceChildren(svgIcon(ICON.trash), '정리', n ? el('span', { class: 'pill', text: String(n), 'data-tip': `지워도 될 만한 세션 ${n}개` }) : '');
}
function openCleanup() {
  CL.pick = new Set(cleanupFind().filter((g) => g.on).flatMap((g) => g.items.filter((s) => s.archived || (!foreign(s) && !needsInput(s))).map((s) => s.sessionId))); // one that waits for an answer is not over; Codex · agy · 연결한 AI: one or two prompts is a whole job there, so the user checks them
  CL.open = new Set(); renderCleanup(); $('#dlg-cleanup').showModal();
}
function renderCleanup() {
  const groups = cleanupFind(), all = groups.flatMap((g) => g.items), picked = all.filter((s) => CL.pick.has(s.sessionId));
  const box = (n, of, onclick) => el('i', { class: 'cb' + (n && n === of ? ' on' : n ? ' part' : ''), onclick });
  const size = (arr) => fmtBytes(arr.reduce((a, s) => a + (s.size || 0), 0));
  $('#cleanup-body').replaceChildren(...(groups.length ? groups.map((g) => {
    const n = g.items.filter((s) => CL.pick.has(s.sessionId)).length, unfolded = CL.open.has(g.key);
    const all = (e) => { e.stopPropagation(); for (const s of g.items) n === g.items.length ? CL.pick.delete(s.sessionId) : CL.pick.add(s.sessionId); renderCleanup(); };
    const days = g.key === 'old' && el('span', { class: 'why' }, el('select', { onclick: (e) => e.stopPropagation(), onchange: (e) => { CL.days = +e.target.value; renderCleanup(); } },
      ...[30, 60, 90].map((d) => el('option', { value: d, text: `${d}일`, selected: d === CL.days ? '' : null }))), ' 넘게');
    return el('div', { class: 'cl-grp' },
      el('div', { class: 'cl-head', onclick: () => { unfolded ? CL.open.delete(g.key) : CL.open.add(g.key); renderCleanup(); } },
        box(n, g.items.length, all), el('b', { text: g.title }), days || el('span', { class: 'why', text: g.why }),
        el('span', { class: 'n', text: n && n < g.items.length ? `${g.items.length}개 중 ${n}개 · ${size(g.items.filter((s) => CL.pick.has(s.sessionId)))}` : `${g.items.length}개 · ${size(g.items)}` }), el('span', { class: 'chev', text: unfolded ? '▾' : '▸' })),
      ...(unfolded ? g.items.map((s) => el('div', { class: 'cl-it', 'data-tip': `${shortPath(sessionDir(s) || '')}\n${s.firstPrompt || s.lastPrompt || ''}`.trim(), onclick: () => { CL.pick.has(s.sessionId) ? CL.pick.delete(s.sessionId) : CL.pick.add(s.sessionId); renderCleanup(); } },
        box(+CL.pick.has(s.sessionId), 1), el('span', { class: 'nm' }, s.name, profileBadge(s)), el('span', { class: 'f', text: shortPath(sessionDir(s) || '') }),
        el('span', { class: 't', text: fmtAgo(s.lastActivity) }), el('span', { class: 's', text: fmtBytes(s.size || 0) }))) : []));
  }) : [el('p', { class: 'msg', text: '지울 만한 세션이 없습니다' })]));
  $('#cleanup-sum').textContent = picked.length ? `선택 ${picked.length}개 · ${size(picked)}` : '';
  const ok = $('#cleanup-ok'); ok.disabled = !picked.length; ok.textContent = picked.length ? `${picked.length}개 삭제` : '삭제';
}
// ---------- 보관함 (ccm-send new 로 만든 세션을 보관한 것, main.js archive): 꺼내기 · 완전 삭제 ----------
function renderArchiveBtn() {
  const b = $('#btn-archive'), n = S.archived.length;
  b.hidden = !n; b.replaceChildren(svgIcon(ICON.box), '보관함', n ? el('span', { class: 'pill', text: String(n) }) : '');
  if ($('#dlg-archive').open) renderArchive();
}
function renderArchive() {
  const list = [...S.archived].sort((a, b) => (b.archived.at || 0) - (a.archived.at || 0));
  $('#archive-body').replaceChildren(...(list.length ? list.map((s) => el('div', { class: 'ar-it' },
    el('span', { class: 'nm' }, el('b', { text: s.name }), profileBadge(s)),
    el('span', { class: 'f', text: `${s.madeBy} 가 만듦 · ${shortPath(sessionDir(s) || '')}` }),
    el('span', { class: 'f', text: `${fmtAgo(s.archived.at)} · ${s.archived.auto ? 'CCM 자동 정리' : s.archived.by}${s.archived.reason ? ` — ${s.archived.reason}` : ''}` }),
    el('span', { class: 'acts' },
      el('button', { type: 'button', text: '꺼내기', 'data-tip': '세션 목록으로 돌려놓음 (켜지는 않음)', onclick: () => api.ccmsendUnarchive(s.sessionId).then(loadSessions) }),
      el('button', { type: 'button', class: 'danger', text: '완전 삭제', onclick: () => deleteFlow(s, { purge: s.kind === 'background' }) }))))
    : [el('p', { class: 'msg', text: '보관한 세션이 없습니다' })]));
}
$('#btn-archive').onclick = () => { renderArchive(); $('#dlg-archive').showModal(); };
$('#archive-purge').onclick = async () => { // 모두 삭제 :: 정리 창과 같은 길 (purgeSession)
  const list = S.archived.filter((s) => !s.live);
  if (!list.length || !(await askConfirm(`보관한 세션 ${list.length}개와 대화 기록을 영구 삭제할까요?\n더 이상 이어갈 수 없습니다.`, { title: '보관함 모두 삭제', ok: '삭제' }))) return;
  const fail = [];
  for (const s of list) try { await purgeSession(s); } catch (e) { fail.push(`${s.name}: ${e.message}`); }
  await loadSessions();
  if (fail.length) alert(`${fail.length}개는 지우지 못했습니다\n${fail.join('\n')}`);
};
// main.js archive :: a session just archived leaves the tabs (even the one on screen) and the list
function ccmArchived(id) { if (S.tabs.includes(id)) closeTab(id); return loadSessions(); }
async function purgeSession(s) { // not live
  if (foreign(s)) return api.cliDelete(s.provider, s.sessionId);
  if (s.kind === 'background') { const r = await api.agentAction('rm', s.short, s.profile); if (!r.ok) throw new Error(r.output || 'rm 실패'); }
  if (s.file) await api.deleteTranscript({ sessionId: s.sessionId, projectDir: s.projectDir, profile: s.profile });
  api.ccmsendForget(s.machine, s.short); // 누가 만들었는지 적은 기록도 (ccmsend-owners.json)
}
// background: claude rm (out of the daemon's list) and its transcript; others: the transcript. Then the list reloads, so the
// deleted sessions leave every view at once (list · tabs · workspace · stats)
async function runCleanup() {
  const list = cleanupFind().flatMap((g) => g.items).filter((s) => CL.pick.has(s.sessionId)), ok = $('#cleanup-ok'), fail = []; // still a candidate now: one that went live or got a tab since is left alone
  ok.disabled = true;
  for (const [i, s] of list.entries()) {
    ok.textContent = `삭제 중… ${i}/${list.length}`;
    try {
      await purgeSession(s);
      S.tabs = S.tabs.filter((id) => id !== s.sessionId);
    } catch (e) { fail.push(`${s.name}: ${e.message}`); }
  }
  $('#dlg-cleanup').close();
  await loadSessions();
  if (fail.length) alert(`${fail.length}개는 지우지 못했습니다\n${fail.join('\n')}`);
}
$('#btn-cleanup').onclick = openCleanup;
$('#cleanup-ok').onclick = runCleanup;

// ---------- tooltip: one element drawn by us instead of the native (light) title bubble ----------
const tip = el('div', { id: 'tip' });
document.body.append(tip);
let tipTimer, tipFor = null, tipX = 0; // tipFor: the element the tip is for, shown or still waiting out the delay
function hideTip() { clearTimeout(tipTimer); tip.style.display = 'none'; tipFor = null; }
function showTip(target, x) {
  tip.textContent = target.dataset.tip;
  tip.style.display = 'block';
  const r = target.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(x - 16, innerWidth - w - 8)) + 'px';
  tip.style.top = (r.bottom + h + 8 > innerHeight ? r.top - h - 6 : r.bottom + 6) + 'px';
  tipFor = target;
}
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest('[data-tip]');
  if (t === tipFor) return;
  // tabs and list rows are rebuilt on every list refresh (about once a second while a session works), so a still pointer finds a new
  // element under it: when the old one is gone, carry the tip over (new text) instead of hiding it and waiting again — that blinked
  if (t && t.dataset.tip && tipFor && !tipFor.isConnected) { tipFor = t; if (tip.style.display === 'block') showTip(t, tipX); return; }
  hideTip();
  if (t && t.dataset.tip) { tipFor = t; tipX = e.clientX; tipTimer = setTimeout(() => tipFor && showTip(tipFor, tipX), 350); }
});
document.addEventListener('mouseout', (e) => {
  const t = e.target.closest('[data-tip]');
  if (t && !t.contains(e.relatedTarget)) hideTip();
});
for (const ev of ['scroll', 'mousedown', 'keydown']) document.addEventListener(ev, hideTip, true);
// before something only this PC's Claude Code can do: true = it is not installed, and the user was told (「설치하기」 → 처음 설정 › 준비 확인). back: what to put back on screen first
async function needClaude(back) {
  if (S.cliVersion || await api.claudeFound()) return false;
  const go = await askConfirm('이 PC 에 Claude Code 가 설치되어 있지 않습니다.\nClaude 세션과 CCMy 는 Claude Code 를 설치하고 로그인해야 쓸 수 있습니다.', { title: 'Claude Code 설치 필요', ok: '설치하기', danger: false });
  back?.(); if (go) openOnboard(3);
  return true;
}

// ---------- account chip (header, right) ----------
const pmenu = $('#profile-menu'), ppop = $('#profile-pop');
const avatarColor = (s = '') => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${h % 360} 45% 48%)`; };
const planLabel = (a) => ({ team: 'Claude Team', max: 'Claude Max', pro: 'Claude Pro', enterprise: 'Claude Enterprise' }[a.plan] || a.plan || (a.seatTier ? a.seatTier.replace(/_tier_\d+$/, '') : '') || '');
async function renderProfile() {
  const [a, found] = await Promise.all([api.account().catch(() => null), api.claudeFound()]);
  S.account = found ? a : { ...a, loggedIn: false };
  const btn = $('#btn-profile');
  if (!found || !a?.loggedIn) { btn.classList.add('off'); btn.querySelector('.avatar').textContent = '!'; btn.querySelector('.profile-text').textContent = found ? '로그인 필요' : 'Claude Code 설치 필요'; btn.dataset.tip = found ? '로그인 필요 · 누르면 로그인 화면을 엽니다' : 'Claude Code 설치 필요 · 누르면 설치 화면을 엽니다'; return; }
  delete btn.dataset.tip;
  btn.classList.remove('off');
  const av = btn.querySelector('.avatar'); av.textContent = (a.name || a.email || '?').trim()[0].toUpperCase(); av.style.background = avatarColor(a.email || a.name || '');
  btn.querySelector('.profile-text').textContent = [a.name, a.org].filter(Boolean).join(' · ');
}
async function renderProfilePop() {
  const a = S.account, [u, ci] = await Promise.all([getUsage(), api.cliInfo().catch(() => ({}))]);
  if (!a || !a.loggedIn) { ppop.replaceChildren(el('h4', { text: '로그인되어 있지 않습니다' }), el('p', { class: 'msg', text: '터미널에서 claude 를 실행해 로그인하면 여기에 계정이 표시됩니다.' })); return; }
  const lvl = (p) => (p >= 90 ? 'bad' : p >= 70 ? 'warn' : 'ok'), plan = planLabel(a);
  // one line per window: its name · a bar of 20 cells · % · when it starts over
  const line = (name, w, tip, pre = '') => (typeof w?.pct === 'number' ? el('div', { class: 'pp-line', 'data-tip': tip },
    el('span', { text: name }), el('span', { class: `pp-seg ${lvl(w.pct)}` }, Array.from({ length: 20 }, (_, i) => el('i', { class: i < Math.round(w.pct / 5) ? 'f' : '' }))),
    el('b', { class: lvl(w.pct), text: `${w.pct}%` }), w.resetsAt ? el('small', { text: `${pre}${fmtUntil(w.resetsAt) || '곧'} 뒤 초기화` }) : null) : null);
  // 설치된 CLI 의 칸 (없으면 통째로 빠짐): 탭과 같은 C · A 표시 · 계정 · 요금제 · 버전, 그 아래 한도
  const cli = (kind, name, who, tag, ver, lines, note) => [el('hr'),
    el('div', { class: 'pp-cli' }, el('span', { class: `pbadge ${kind}`, text: kind === 'codex' ? 'C' : 'A' }), el('b', { text: name }), el('span', { class: 'who', text: who }),
      tag ? el('span', { class: 'tag', text: tag }) : null, ver ? el('span', { class: 'ver', text: `v${ver}` }) : null),
    ...lines.filter(Boolean), el('div', { class: 'pp-note', text: note })];
  const cu = ci.codex && codexUsage(), au = ci.agy && await agyUsage(), win = (m) => (m === 300 ? '5시간' : m === 10080 ? '7일' : m >= 1440 ? `${Math.round(m / 1440)}일` : `${Math.round(m / 60)}시간`);
  const ca = ci.codex?.account, clis = [
    ...(ci.codex ? cli('codex', 'Codex', ca?.email || (ca?.apiKey ? 'API 키' : '로그인 필요 · 터미널에서 codex login'), ca?.plan, ci.codex.version,
      (cu?.scoped || []).map((w) => line(win(w.min), w, w.desc)), cu ? `최근 Codex 세션 기준 · ${fmtAgo(Date.parse(cu.fetchedAt))}` : 'Codex 세션을 한 번 쓰면 한도가 보입니다') : []),
    ...(ci.agy ? cli('agy', 'agy', 'Antigravity CLI', null, ci.agy.version,
      (au?.scoped || []).map((w) => line(w.name.replace(/ Models?$/, ''), w, w.desc, `${{ weekly: '7일', daily: '1일' }[w.window] || w.window} 창 · `)), au ? `agy usage · ${fmtAgo(Date.parse(au.fetchedAt))}` : '한도를 읽지 못했습니다 · agy 에 로그인되어 있나요?') : [])];
  ppop.replaceChildren(
    el('div', { class: 'pp-head' }, el('span', { class: 'avatar', style: `background:${avatarColor(a.email || a.name || '')}`, text: (a.name || a.email || '?').trim()[0].toUpperCase() }),
      el('div', {}, el('h4', { text: a.name || a.email }), el('div', { class: 'msg', text: a.email || '' })),
      el('span', { class: 'pp-plan', 'data-tip': plan + (a.billing === 'stripe_subscription' ? ' (구독)' : ''), text: plan.replace(/^Claude /, '') })),
    el('hr'),
    el('div', { class: 'pp-sub', text: '사용량' }),
    ...(u ? [line('5시간', u.fiveHour, '5시간 창'), line('7일', u.sevenDay, '7일 창'), ...(u.scoped || []).map((x) => line(x.name, x, `${x.name} 모델 ${x.group === 'weekly' ? '주간' : x.group} 한도`))].filter(Boolean) // replaceChildren would print a null
      : [el('div', { class: 'msg', text: '사용량 캐시 없음 · 세션에서 /usage 를 한 번 열면 생깁니다' })]),
    ...clis,
    el('hr'),
    el('div', { class: 'pp-chips' }, el('span', { text: `${a.org || '-'}${a.role ? ` · ${a.role.replace('membership_', '')}` : ''}` }), el('span', { text: a.authMethod || 'claude.ai' }), el('span', { text: `Claude Code v${S.cliVersion || '?'}` })),
    el('div', { class: 'pp-foot' }, el('i', { class: 'dot' + (u?.fallback ? ' warn' : ''), 'data-tip': u?.fallback || null }),
      el('span', { text: u ? `${u.fetchedAt ? fmtAgo(u.fetchedAt) + ' 갱신' : '갱신 시각 모름'} · ${u.source === 'app' ? '앱이 직접 조회' : u.source === 'statusline' ? 'Claude Code 상태줄 캐시' : 'Claude Code가 세션 중에 갱신'}` : '사용량 캐시 없음' }),
      el('button', { 'data-tip': '다시 읽기', 'aria-label': '다시 읽기', onclick: () => { usageCache.at = 0; agyUsageCache.at = 0; renderProfile().then(renderProfilePop); } }, svgIcon(ICON.reload))));
}
$('#btn-profile').onclick = () => { if (S.account && !S.account.loggedIn && !$('#dlg-onboard')) return openOnboard(3); /* 로그인 필요: 처음 설정의 준비 확인 (설치 · 로그인 버튼) */ pmenu.classList.toggle('open'); if (pmenu.classList.contains('open')) renderProfilePop(); }; // click pins it open
pmenu.onmouseenter = () => renderProfilePop(); // the flyout opens on hover (CSS): refresh its contents then, no click needed
document.addEventListener('mousedown', (e) => { if (!pmenu.contains(e.target)) pmenu.classList.remove('open'); }, true);
renderProfile().then(renderProfilePop); // filled up front, so the hover flyout is never an empty box

// ---------- keyboard shortcuts (menu accelerators via main, ⌥digit directly; Ctrl+Shift+N/K/W and Ctrl+Alt+1-4 off mac) ----------
function selectTabN(n) { const id = n === 0 ? S.tabs[S.tabs.length - 1] : S.tabs[n - 1]; if (id) openSession(id); }
function stepTab(d) { if (!S.tabs.length) return; const i = S.tabs.indexOf(S.sel); openSession(S.tabs[(i + d + S.tabs.length) % S.tabs.length]); }
function runAction(action, arg) {
  if (ONLY.on && onlyAction(action, arg)) return;
  if (action === 'tab') selectTabN(arg);
  else if (action === 'next') stepTab(1);
  else if (action === 'prev') stepTab(-1);
  else if (action === 'close') { if (S.sel && S.view === 'sessions') closeTab(S.sel); }
  else if (action === 'new') $('#btn-new').click();
  else if (action === 'search') { openFlyout(); $('#sess-search').focus(); $('#sess-search').select(); }
  else if (action === 'sub') { if (S.view !== 'sessions') setView('sessions'); if (cur()) { S.tab = arg; renderDetail(); } }
  else if (action === 'split') toggleSplit();
  else if (action === 'splitFocus') focusSplit(arg);
  else if (action === 'splitSwap') swapSplit();
  else if (action === 'splitLayout') { if (groupShown()) toggleLayout(); }
  else if (action === 'needs') { if (S.view !== 'sessions') setView('sessions'); ccmyNextWaiting(); }
  else if (action === 'keys') openLook('keys');
  else if (action === 'settings') openLook();
  else if (action === 'tree') $('#btn-tree').click();
  else if (action === 'shell') { if (S.view !== 'sessions') setView('sessions'); if (cur()) toggleShell(); }
  else if (action === 'palette') openPalette();
  else if (action === 'zoom') zoomFocused(arg);
}
// 보기 › 확대 · 축소 (⌘+ · ⌘-) :: the terminal with focus changes the terminal font size (설정 › 화면, 9–24),
// the browser pane its page, anything else the whole app. arg 0 = 실제 크기
function zoomFocused(d) {
  const a = document.activeElement;
  if (a?.tagName === 'WEBVIEW') return brZoomView(a, d) || a.setZoomLevel(d ? a.getZoomLevel() + d * 0.5 : 0);
  if (a?.closest?.('.xterm')) { LOOK.size = d ? Math.min(24, Math.max(9, (Number(LOOK.size) || 13) + d)) : 13; return applyLook(); }
  api.zoomApp(d);
}
api.onShortcut(({ action, arg }) => runAction(action, arg));
document.addEventListener('keydown', (e) => {
  if (e.altKey && !e.metaKey && !e.ctrlKey && /^Digit[0-9]$/.test(e.code)) { e.preventDefault(); if (ONLY.on) return onlyAction('tab', Number(e.code.slice(5))); selectTabN(Number(e.code.slice(5))); }
}, true);
// ⌘ (Ctrl elsewhere) held alone for a moment shows each tab's ⌘1–9; the wait keeps ⌘C · ⌘V from flashing them
{
  const root = document.documentElement, mod = isMac ? 'Meta' : 'Control';
  let timer = null;
  const off = () => { clearTimeout(timer); root.classList.remove('keys-held'); };
  window.addEventListener('keydown', (e) => {
    if (e.key === mod) { if (!e.repeat) { clearTimeout(timer); timer = setTimeout(() => root.classList.add('keys-held'), 300); } return; }
    clearTimeout(timer); // a quick shortcut: no hints for it
    if (!/^Digit[0-9]$/.test(e.code)) root.classList.remove('keys-held'); // the hints stay while digits pick tabs
  }, true);
  window.addEventListener('keyup', (e) => { if (e.key === mod) off(); }, true);
  window.addEventListener('blur', off); // ⌘Tab away: the key-up never arrives here
}

// the address bar's 브라우저 button: opens the pane; while Claude works it in the background, it says what it is doing
function brButton(s) {
  const b = typeof BR !== 'undefined' && BR.get(s.sessionId), bg = !!b && !b.open && brDriving(s.sessionId);
  if (!bg) { const on = typeof BR !== 'undefined' && !!brOn(s); return toolBtn(ICON.web, '브라우저', { cls: on ? 'active' : '', 'aria-pressed': String(on), 'data-tip': '브라우저 · 오른쪽에 패널을 엽니다 (요소 선택 → Claude에 전달)', onclick: () => toggleBrowser(s) }); }
  return el('button', { class: 'br-bg', 'data-tip': `${agentName(s)} 가 브라우저를 뒤에서 조작 중 · ${b.agent.what} · 누르면 보기 (직접 하기 · 멈추기)`, onclick: () => toggleBrowser(s) },
    el('i', { class: 'ring' }), '브라우저', el('span', { class: 'br-act', text: b.agent.label || '' }));
}

// ---------- live updates ----------
let refreshing = null, refreshAgain = false; // changes that come while the list is being read make one more read, not one each
function refreshSessions() {
  if (S.dragTab) return; // asked again when the tab is let go (tabdrag.js)
  if (refreshing) { refreshAgain = true; return; }
  refreshing = loadSessions(true).catch((e) => console.error(e)).finally(() => { refreshing = null; if (refreshAgain) { refreshAgain = false; refreshSessions(); } });
}
api.onSessionsChanged(refreshSessions);
setInterval(refreshSessions, 60000); // 「5분 전」 · 걸린 시간 move on when no file changes
api.onRest((on) => document.documentElement.classList.toggle('rest', on));
api.onTeamChanged(() => loadSessions()); // 협업 모드: a member added or taken out (src/team.js)
api.onMemoryChanged(() => { S.memory = null; if (S.view === 'memory') loadMemory(); });
function refreshAll() { S.memory = null; loadSessions(); if (S.view === 'memory') loadMemory(); } // 설정 › 앱, palette
// ---------- 설정 › 앱 › 단축키: the menu's own table (main.js SHORTCUTS) plus the few keys handled in the page ----------
const accLabel = (a) => a.split('+').map((k) => (isMac ? { CmdOrCtrl: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Left: '←', Right: '→' } : { CmdOrCtrl: 'Ctrl', Left: '←', Right: '→' })[k] || k).join(isMac ? '' : '+');
function keysPage() {
  const rows = [...api.shortcuts.filter((k) => !/^[2-9]번째 탭$/.test(k.label)).map((k) => (/^1번째 탭$/.test(k.label) ? { ...k, label: '1 ~ 9번째 탭', acc: k.acc.replace(/1$/, '1…9') } : k)),
    { group: '세션 · 탭', label: '1 ~ 9번째 탭 (다른 방법)', acc: 'Alt+1…9' }, { group: '기타', label: '세션 화면으로 돌아가기 · 메뉴 닫기', acc: 'Esc' }, { group: '기타', label: '대화상자 확인', acc: 'Enter' }];
  const groups = [...new Set(rows.map((r) => r.group))];
  return el('div', { class: 'keys-body' }, ...groups.flatMap((g) => [el('h4', { text: g }), el('div', { class: 'keys-grid' }, ...rows.filter((r) => r.group === g).flatMap((r) => [el('span', { text: r.label }), el('kbd', { text: accLabel(r.acc) })]))]),
    el('p', { class: 'hint', text: '터미널에 포커스가 있어도 동작합니다. 같은 목록이 상단 메뉴 「탭」에도 있습니다.' }));
}
// ---------- app update: the header's version chip (누르면 확인 · 마지막 확인 · ⚠ 실패 이유 · 개발 빌드) and, when a GitHub Release is
// newer, an 「업데이트 vX」 button. Both open one dialog: 바뀐 점 first (the versions since this one), then 「지금 업데이트」 runs
// 내려받기 → 체크섬 확인 → 앱 꺼내기 · 확인 → 다시 열기 inside it (macOS and Windows install themselves; elsewhere the installer is opened). ----------
let UPD = null, UPD_BUSY = false, UPD_AT = 0, lastCheck = null;
const UPD_STEPS = api.updateAuto ? ['내려받기', '체크섬 확인', isMac ? '앱 꺼내기 · 확인' : '설치 준비', '다시 열기'] : ['내려받기', '체크섬 확인', '설치 파일 열기'];
const verChip = $('#ver-chip');
function paintChip() {
  if (api.dev) { verChip.textContent = '개발 빌드'; verChip.dataset.tip = `v${api.appVersion} · npm start 로 띄운 개발 실행이라 업데이트를 확인하지 않습니다`; return; }
  const c = lastCheck;
  verChip.classList.toggle('warn', !!c?.error);
  verChip.textContent = `${c?.error ? '⚠ ' : ''}v${api.appVersion}`;
  verChip.dataset.tip = !c ? '누르면 새 버전이 있는지 확인합니다'
    : `${c.error ? `업데이트 확인 실패 · ${c.error}` : UPD?.newer ? `새 버전 v${UPD.version} 있음` : c.none ? '게시된 릴리스 없음' : '최신 버전'} · ${fmtAgo(c.at)} 확인\n누르면 다시 확인합니다`;
}
verChip.addEventListener('pointerenter', paintChip); // "N분 전" as of now
verChip.onclick = async () => {
  if (api.dev || UPD_BUSY) return;
  verChip.textContent = '확인 중…';
  const r = await api.checkUpdate(true);
  showUpdate(r);
  if (r?.newer) { openUpdate(); return; }
  verChip.textContent = r?.error ? '⚠ 확인 실패' : r?.none ? '릴리스 없음' : '최신 버전';
  setTimeout(paintChip, 2500);
};
// every check result (the 3-hourly one from main, 설정's 업데이트 확인, the chip): a failed check keeps what the last good one said
function showUpdate(info) {
  if (!info) return;
  lastCheck = { at: info.checkedAt || Date.now(), error: info.error || null, none: !!info.none };
  if (!info.error) UPD = info;
  const b = $('#btn-update');
  if (!UPD_BUSY) { b.hidden = !UPD?.newer; if (UPD?.newer) { b.textContent = `업데이트 v${UPD.version}`; b.dataset.tip = '누르면 바뀐 점을 보여 줍니다'; } }
  paintChip();
}
api.onUpdate(showUpdate);
// the release body (scripts/release-notes.js): "## vX · YYYY-MM-DD", "### 새 기능 | 고친 점 | …", "- 한 줄"; anything else as a line
function updNotes(md) {
  const out = []; let ul = null, m;
  for (const line of String(md || '').split('\n')) {
    if ((m = /^## (v[\d.]+)(?: · \d{4}-(\d\d)-(\d\d))?/.exec(line))) { ul = null; out.push(el('h4', {}, m[1], m[2] ? el('span', { text: `${+m[2]}/${+m[3]}` }) : null)); }
    else if ((m = /^### (.+)/.exec(line))) { ul = null; out.push(el('h5', { class: /고친/.test(m[1]) ? 'fix' : '', text: m[1] })); }
    else if ((m = /^\s*[-*] (.+)/.exec(line))) { if (!ul) out.push(ul = el('ul')); ul.append(el('li', { text: m[1] })); }
    else if (line.trim()) { ul = null; out.push(el('p', { text: line.replace(/\*\*/g, '') })); }
  }
  return out.length ? out : [el('p', { class: 'dim', text: '바뀐 점이 적혀 있지 않습니다' })];
}
function updStep(i, label, n = '', pct = 100) {
  UPD_AT = i;
  $('#upd-phase').textContent = label; $('#upd-n').textContent = n; $('#upd-bar').style.width = `${pct}%`;
  $('#upd-steps').replaceChildren(...UPD_STEPS.map((s, k) => el('span', { class: k < i ? 'done' : k === i ? 'now' : '', text: `${k < i ? '✓' : '①②③④'[k]} ${s}` })));
}
function updIdle() {
  const auto = api.updateAuto && UPD.asset;
  $('#upd-prog').hidden = true; $('#upd-x').hidden = false;
  $('#upd-later').hidden = false; $('#upd-later').textContent = '나중에';
  const go = $('#upd-go'); go.hidden = false; go.disabled = false; go.textContent = !UPD.asset ? '릴리스 페이지 열기' : auto ? '지금 업데이트' : '내려받아 열기';
  $('#upd-foot').textContent = !UPD.asset ? '이 플랫폼용 설치 파일이 릴리스에 없습니다.' : auto ? '앱이 잠시 닫혔다가 새 버전으로 다시 열립니다. 실패하면 원래 버전이 그대로 남습니다.' : '설치 파일을 ~/Downloads 에 받아 엽니다.';
}
function openUpdate() {
  if (!UPD?.newer) return;
  const d = $('#dlg-update');
  $('#upd-title').textContent = `새 버전 v${UPD.version}`;
  $('#upd-meta').textContent = [`지금 v${api.appVersion}`, UPD.publishedAt && `${fmtLocalDate(UPD.publishedAt)} 배포`, UPD.asset?.size && fmtBytes(UPD.asset.size)].filter(Boolean).join(' · ');
  $('#upd-notes').replaceChildren(...updNotes(UPD.notes));
  $('#upd-keep').hidden = !(api.updateAuto && UPD.asset);
  if (!UPD_BUSY) updIdle();
  if (!d.open) { d.showModal(); $('#upd-go').focus(); }
}
$('#dlg-update').addEventListener('cancel', (e) => { if (UPD_BUSY) e.preventDefault(); }); // Esc can't leave a half-done update
$('#upd-x').onclick = $('#upd-later').onclick = () => $('#dlg-update').close();
api.onUpdateProgress((p) => {
  if (p.phase === 'download') updStep(0, '내려받는 중', p.total ? `${Math.round(p.got / p.total * 100)}% · ${fmtBytes(p.got)} / ${fmtBytes(p.total)}` : fmtBytes(p.got), p.total ? p.got / p.total * 100 : 100);
  else if (p.phase === 'verify') updStep(1, '체크섬 확인 중');
});
async function runUpdate() {
  if (!UPD.asset) { api.openReleasePage(UPD.url); $('#dlg-update').close(); return; }
  const b = $('#btn-update'), go = $('#upd-go');
  const idle = () => { UPD_BUSY = false; b.disabled = false; b.textContent = `업데이트 v${UPD.version}`; $('#upd-x').hidden = false; $('#upd-later').hidden = false; $('#upd-later').textContent = '닫기'; };
  const fail = (msg) => { idle(); $('#upd-steps').children[UPD_AT]?.classList.replace('now', 'bad'); $('#upd-prog').classList.add('bad'); $('#upd-phase').textContent = '멈춤'; $('#upd-err').textContent = msg; $('#upd-err').hidden = false; go.disabled = false; go.textContent = '다시 시도'; $('#upd-foot').textContent = '원래 버전이 그대로 남아 있습니다.'; };
  UPD_BUSY = true; b.disabled = true; b.textContent = '업데이트 중…';
  $('#upd-prog').hidden = false; $('#upd-prog').classList.remove('bad'); $('#upd-err').hidden = true; $('#upd-x').hidden = true; $('#upd-later').hidden = true;
  go.disabled = true; go.textContent = '업데이트 중…'; $('#upd-foot').textContent = '실패하면 원래 버전이 그대로 남습니다.';
  updStep(0, '내려받는 중', '', 0);
  const r = await api.downloadUpdate();
  if (r?.error) return fail(`${UPD_AT ? '확인' : '내려받기'} 실패 · ${r.error}${r.file ? `\n${r.file}` : ''}`);
  if (!r.auto) { // opened by hand: a dmg in Finder (drag the app over the installed one) · an exe runs
    updStep(UPD_STEPS.length, '설치 파일을 열었습니다'); idle(); go.hidden = true;
    $('#upd-foot').textContent = `${r.file}\n열린 설치 이미지의 앱을 /Applications 에 끌어 넣어 덮어쓴 뒤 이 앱을 다시 실행하면 v${UPD.version} 입니다.`;
    return;
  }
  updStep(2, isMac ? '새 버전을 꺼내 확인하는 중' : '설치 준비 중');
  const i = await api.installUpdate(r.file);
  if (i?.error) return fail(`설치 실패 · ${i.error}`);
  updStep(3, '다시 여는 중…');
}
$('#upd-go').onclick = () => { if (!UPD_BUSY) runUpdate(); };
$('#btn-update').onclick = openUpdate;
paintChip();
// the 업데이트 확인 buttons (설정) and the version label in the 세션 flyout bar are the check buttons: a click asks GitHub now and writes the verdict
// beside the version — 최신, 릴리스 없음, or "vX 있음" with a 바뀐 점 보기 button (the header button appears too)
function renderCheckResult(statusEl, r) {
  showUpdate(r);
  if (!r || r.error) { statusEl.replaceChildren(`· 확인 실패${r?.error ? ` (${r.error})` : ''}`); return; }
  if (!r.newer) { statusEl.replaceChildren(r.none ? '· 게시된 릴리스 없음' : `· 최신 (릴리스 ${r.tag})`); return; }
  statusEl.replaceChildren(`· v${r.version} 있음 `, el('button', { class: 'chk', text: '바뀐 점 보기', onclick: openUpdate }));
}
async function checkUpdateInline(statusEl) { statusEl.replaceChildren('· 확인 중…'); renderCheckResult(statusEl, await api.checkUpdate(true)); }

// ---------- boot ----------
const q = new URLSearchParams(location.hash.slice(1)); // dev aid: #tab=stats&sel=<short id>&view=memory
if (q.get('tab')) S.tab = q.get('tab');
loadSessions().then(() => {
  const s = q.get('sel') && S.sessions.find((x) => x.short === q.get('sel'));
  if (s) openSession(s.sessionId);
  setView(q.get('view') || 'sessions');
  if (q.get('flyout')) menu.classList.add('open');
  if (q.get('tip')) setTimeout(() => $('.sess')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 120, clientY: 120 })), 500);
  if (q.get('ctx')) setTimeout(() => $('.sess')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 140 })), 500);
  if (q.get('new')) setTimeout(() => $('#btn-new').click(), 300);
  if (q.get('cleanup')) setTimeout(() => { openCleanup(); for (const g of cleanupFind()) CL.open.add(g.key); renderCleanup(); }, 2500); // #cleanup=1 :: 정리 창 (묶음 펼침)
  if (q.get('profile')) setTimeout(() => $('#btn-profile').click(), 800);
  if (q.get('look')) setTimeout(() => openLook(q.get('look')), 500); // #look=plugins :: 설정의 그 페이지
  if (q.get('browser')) setTimeout(() => { const s = cur(); if (s) { toggleBrowser(s); go(brState(s), q.get('browser')); } }, 300);
});
