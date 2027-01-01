'use strict';
const { contextBridge, ipcRenderer } = require('electron'); // sandboxed preload: no 'path' or 'fs' here

const on = (ch) => (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on(ch, h); return () => ipcRenderer.off(ch, h); };

contextBridge.exposeInMainWorld('api', {
  dev: process.env.CCM_DEV === '1', // the dev copy: marked in the header, no automatic sends
  devAuto: process.env.CCM_DEV_AUTO === '1', // …unless started with CCM_DEV_AUTO=1 (src/main.js)
  platform: process.platform, // renderer has no Node: expose what it needs for paths and shortcut labels
  home: process.env.USERPROFILE || process.env.HOME || '',
  sep: process.platform === 'win32' ? '\\' : '/',
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  sessionStats: (id) => ipcRenderer.invoke('session:stats', id),
  globalStats: (opts) => ipcRenderer.invoke('stats:global', opts),
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  codexBin: () => ipcRenderer.invoke('codex:bin'),
  codexModels: () => ipcRenderer.invoke('codex:models'),
  agyBin: () => ipcRenderer.invoke('agy:bin'),
  // AI 연결 꾸러미 (src/connections.js)
  connections: ipcRenderer.sendSync('conn:list'),
  aiOn: ipcRenderer.sendSync('ai:on'), // 켠 것: codex · agy
  aiState: (again) => ipcRenderer.invoke('ai:state', again), // { claude: { on, found, version }, codex, agy }
  aiToggle: (id, yes) => ipcRenderer.invoke('ai:toggle', id, yes),
  connState: () => ipcRenderer.invoke('conn:state'), // { id: { found, models } }
  connAdd: () => ipcRenderer.invoke('conn:add'),
  connRemove: (id) => ipcRenderer.invoke('conn:remove', id),
  onConnections: on('conn:changed'),
  cliDelete: (kind, id) => ipcRenderer.invoke('cli:delete', kind, id), // Codex · agy 대화 완전 삭제 (codex.js remove)
  agyUsage: () => ipcRenderer.invoke('agy:usage'),
  usageOn: () => ipcRenderer.invoke('usage:on'),
  cliInfo: () => ipcRenderer.invoke('cli:info'),
  claudeFlags: (opts) => ipcRenderer.invoke('claude:flags', opts),
  cliPtyOf: (pid, kind) => ipcRenderer.invoke('cli:ptyOf', pid, kind),
  scanWorkspace: (root) => ipcRenderer.invoke('workspace:scan', root),
  workmapRead: (root) => ipcRenderer.invoke('workmap:read', root),
  workmapCreate: (root) => ipcRenderer.invoke('workmap:create', root),
  workmapPlan: (root, p) => ipcRenderer.invoke('workmap:plan', { root, p }),
  workmapRegister: (root, p) => ipcRenderer.invoke('workmap:register', { root, p }),
  workmapUnplan: (root, name) => ipcRenderer.invoke('workmap:unplan', { root, name }),
  workmapRemove: (root, name) => ipcRenderer.invoke('workmap:remove', { root, name }),
  transcript: (sessionId, opts) => ipcRenderer.invoke('transcript:read', { sessionId, opts }),
  searchTranscripts: (q) => ipcRenderer.invoke('transcript:search', q),
  listProjects: () => ipcRenderer.invoke('projects:list'),
  listMemory: () => ipcRenderer.invoke('memory:list'),
  readMemory: (file) => ipcRenderer.invoke('memory:read', file),
  copyMemory: (req) => ipcRenderer.invoke('memory:copy', req),
  writeMemory: (file, text) => ipcRenderer.invoke('memory:write', { file, text }),
  deleteMemory: (file) => ipcRenderer.invoke('memory:delete', file),
  createMemory: (req) => ipcRenderer.invoke('memory:create', req),
  agentAction: (action, id, profile) => ipcRenderer.invoke('agent:action', { action, id, profile }),
  setPinned: (id, on, profile) => ipcRenderer.invoke('pins:set', { id, on, profile }),
  claudeFound: () => ipcRenderer.invoke('claude:found'),
  cliVersion: () => ipcRenderer.invoke('cli:version'),
  usage: () => ipcRenderer.invoke('usage:get'),
  account: () => ipcRenderer.invoke('account:get'),
  roomClis: () => ipcRenderer.invoke('room:clis'), roomList: () => ipcRenderer.invoke('room:list'), roomGet: (id) => ipcRenderer.invoke('room:get', id), roomStart: (o) => ipcRenderer.invoke('room:start', o), // 토론 (src/room.js)
  roomSay: (id, text) => ipcRenderer.invoke('room:say', id, text), roomMore: (id) => ipcRenderer.invoke('room:more', id), roomBuild: (id) => ipcRenderer.invoke('room:build', id), roomSkills: () => ipcRenderer.invoke('room:skills'), roomOpen: (id, rel) => ipcRenderer.invoke('room:open', id, rel), roomStop: (id) => ipcRenderer.invoke('room:stop', id), roomRemove: (id) => ipcRenderer.invoke('room:remove', id), onRoomUpdate: on('room:update'),
  claudeInstall: () => ipcRenderer.invoke('setup:install'), onClaudeInstall: on('setup:install'), // 앱 안에서 설치 · 로그인 (src/setup.js)
  claudeLogin: () => ipcRenderer.invoke('setup:login'), claudeLoginCode: (c) => ipcRenderer.invoke('setup:loginCode', c), claudeLoginCancel: () => ipcRenderer.invoke('setup:loginCancel'), onClaudeLogin: on('setup:login'),
  gitInfo: (cwd) => ipcRenderer.invoke('git:info', cwd),
  treeList: (dir) => ipcRenderer.invoke('tree:list', dir),
  treeReveal: (p) => ipcRenderer.invoke('tree:reveal', p),
  respawnAll: () => ipcRenderer.invoke('agents:respawnAll'),
  cdSession: (req) => ipcRenderer.invoke('session:cd', req),
  renameSession: (req) => ipcRenderer.invoke('session:rename', req),
  deleteTranscript: (req) => ipcRenderer.invoke('session:deleteTranscript', req),
  forkSession: (req) => ipcRenderer.invoke('session:fork', req), // 포크 { sessionId, uuid?, cwd, name, model, effort, permissionMode, worktree }
  newSession: (req) => ipcRenderer.invoke('session:new', req),
  sessionOpts: (req) => ipcRenderer.invoke('session:opts', req),
  resumeBg: (req) => ipcRenderer.invoke('session:resumeBg', req),
  endSession: (sessionId, profile) => ipcRenderer.invoke('session:end', { sessionId, profile }),
  pcDirs: (profile, dir) => ipcRenderer.invoke('pc:dirs', profile, dir),
  pickDir: () => ipcRenderer.invoke('dialog:pickDir'),
  planMove: (req) => ipcRenderer.invoke('folder:plan', req),
  moveFolder: (req) => ipcRenderer.invoke('folder:move', req),
  setBadge: (n) => ipcRenderer.send('app:badge', n),
  focusWindow: () => ipcRenderer.send('win:focus'),
  zoomApp: (d) => ipcRenderer.send('win:zoom', d), // 1 · -1 · 0 (실제 크기)
  ccmsendAutoStop: (on) => ipcRenderer.invoke('ccmsend:autoStop', on), // ccm-send 안전장치 자동 멈춤 (main.js onSafeguard)
  ccmsendPickModels: (on) => ipcRenderer.invoke('ccmsend:pickModels', on), // 하위 세션의 모델을 맡긴 세션이 고름 (ccmsend.js pickModel)
  ccmsendArchiveHours: (h) => ipcRenderer.invoke('ccmsend:archiveHours', h), // 자동 정리 (main.js sweepArchive)
  ccmsendArchive: (sessionId) => ipcRenderer.invoke('ccmsend:archive', sessionId), // 보관 · 꺼내기 (ccm-send new 로 만든 세션)
  unfork: (sessionId) => ipcRenderer.invoke('session:unfork', sessionId), // 포크를 독립 세션으로
  ccmsendSolo: (sessionId, on) => ipcRenderer.invoke('ccmsend:solo', sessionId, on), // 단독 세션으로 분리 · 다시 묶기
  ccmsendUnarchive: (sessionId) => ipcRenderer.invoke('ccmsend:unarchive', sessionId),
  ccmsendForget: (machine, short) => ipcRenderer.invoke('ccmsend:forget', machine, short),
  vaultList: () => ipcRenderer.invoke('vault:list'), // 브라우저 계정 (src/vault.js)
  vaultLog: () => ipcRenderer.invoke('vault:log'),
  vaultCheck: (c) => ipcRenderer.invoke('vault:check', c),
  vaultSave: (a) => ipcRenderer.invoke('vault:save', a),
  vaultRemove: (id) => ipcRenderer.invoke('vault:remove', id),
  vaultSite: (url) => ipcRenderer.invoke('vault:site', url), // the pane's 열쇠
  vaultLogin: (req) => ipcRenderer.invoke('vault:login', req),
  vaultCsv: () => ipcRenderer.invoke('vault:csv'), // 가져오기
  vaultCsvTake: (ids) => ipcRenderer.invoke('vault:csvTake', ids),
  vaultCsvClose: (del) => ipcRenderer.invoke('vault:csvClose', del),
  vaultReveal: (id) => ipcRenderer.invoke('vault:reveal', id),
  ptyOpen: (req) => ipcRenderer.invoke('pty:open', req),
  ptyWrite: (id, data) => ipcRenderer.send('pty:write', { id, data }),
  ptyResize: (id, cols, rows) => ipcRenderer.send('pty:resize', { id, cols, rows }),
  ptyKill: (id) => ipcRenderer.send('pty:kill', { id }),
  ptySendToSession: (short, cwd, text, profile) => ipcRenderer.invoke('pty:sendToSession', { short, cwd, text, profile }),
  watchTranscript: (sessionId) => ipcRenderer.invoke('transcript:watch', sessionId),
  unwatchTranscript: () => ipcRenderer.invoke('transcript:unwatch'),
  onTranscriptAppend: on('transcript:append'),
  onPtyData: on('pty:data'),
  onPtyExit: on('pty:exit'),
  onSessionsChanged: on('sessions:changed'),
  onRest: on('win:rest'),
  mdOpen: (file) => ipcRenderer.invoke('md:open', file), mdInfo: (url) => ipcRenderer.invoke('md:info', url), onMdChanged: on('md:changed'), dgSvg: (url) => ipcRenderer.invoke('dg:svg', url), dgText: (url, q) => ipcRenderer.invoke('dg:text', url, q), dgPng: (url, png, copy) => ipcRenderer.invoke('dg:png', url, png, copy), // 문서 보기 (src/mdview.js)
  onBrowserThumb: on('browser:thumb'), // the page a session's ccm-browser works on, small (browserctl.js thumb)
  onCcmMsg: on('ccm:msg'), // a ccm-send message between two sessions (squad.js)
  onPlanShow: on('plan:show'), // a session's 편성안 for the 편성표 (squad.js · main.js planFromSession)
  planTrust: (id, dirs) => ipcRenderer.invoke('plan:trust', { id, dirs }),
  planAnswer: (a) => ipcRenderer.invoke('plan:answer', a),
  planList: () => ipcRenderer.invoke('plan:list'),
  schedList: () => ipcRenderer.invoke('sched:list'), schedSave: (x) => ipcRenderer.invoke('sched:save', x), schedSet: (id, on) => ipcRenderer.invoke('sched:set', id, on), schedRemove: (id) => ipcRenderer.invoke('sched:remove', id), schedRun: (id) => ipcRenderer.invoke('sched:run', id), // 예약 (src/schedule.js)
  onSchedChanged: on('sched:changed'), onSchedAlert: on('sched:alert'),
  awayList: () => ipcRenderer.invoke('away:list'), awayBegin: (x) => ipcRenderer.invoke('away:start', x), awayEnd: (id, soft) => ipcRenderer.invoke('away:end', id, soft), onAwayChanged: on('away:changed'), onAwayAlert: on('away:alert'), // 맡겨 두기 (src/away.js)
  planAsk: (id, goal) => ipcRenderer.invoke('plan:ask', { id, goal }),
  onShortcut: on('shortcut'),
  chatStart: (req) => ipcRenderer.invoke('chat:start', req),
  chatSend: (key, text, images) => ipcRenderer.invoke('chat:send', { key, text, images }),
  shownRecent: (id, since) => ipcRenderer.invoke('shown:recent', id, since), shownThumb: (id, pic) => ipcRenderer.invoke('shown:thumb', id, pic), // what a session showed with ccm-show, small (ccmy.js)
  shotThumb: (file) => ipcRenderer.invoke('shots:thumb', file), // a sent picture, small (only.js)
  saveImage: (dataUrl, name, profile) => ipcRenderer.invoke('shots:saveData', { dataUrl, name, profile }),
  clipShot: (profile) => ipcRenderer.invoke('shots:clip', profile),
  chatPermission: (key, id, result) => ipcRenderer.invoke('chat:permission', { key, id, result }),
  chatInterrupt: (key) => ipcRenderer.invoke('chat:interrupt', key),
  chatClose: (key) => ipcRenderer.invoke('chat:close', key),
  chatList: () => ipcRenderer.invoke('chat:list'),
  onChatEvent: on('chat:event'),
  ccmySend: (text, model, conv, images) => ipcRenderer.invoke('ccmy:send', { text, model, conv, images }),
  onlySkills: (where) => ipcRenderer.invoke('only:skills', where),
  ccmyStartPlan: (folder, handoff) => ipcRenderer.invoke('ccmy:startPlan', { folder, handoff }),
  ccmyConfirm: (id, ok, edit) => ipcRenderer.invoke('ccmy:confirm', { id, ok, edit }),
  onlyDiff: (req) => ipcRenderer.invoke('only:diff', req),
  onlyReplies: (text) => ipcRenderer.invoke('only:replies', text),
  onlyMenu: (sessionId) => ipcRenderer.invoke('only:menu', sessionId),
  onlyKey: (req) => ipcRenderer.invoke('only:key', req),
  ccmyInterrupt: (key) => ipcRenderer.invoke('ccmy:interrupt', key),
  ccmyClose: (conv) => ipcRenderer.invoke('ccmy:close', conv),
  onCcmyEvent: on('ccmy:event'),
  ccmyNotes: () => ipcRenderer.invoke('ccmy:notes'),
  ccmyNoteAdd: (text, scope) => ipcRenderer.invoke('ccmy:noteAdd', { text, scope }),
  ccmyNoteDel: (text, scope) => ipcRenderer.invoke('ccmy:noteDel', { text, scope }),
  ccmyJournal: (req) => ipcRenderer.invoke('ccmy:journal', req),
  ccmyAway: (req) => ipcRenderer.invoke('ccmy:away', req),
  remoteSet: (on) => ipcRenderer.invoke('remote:set', on),
  onRemoteRefused: on('remote:refused'),
  remoteAlert: (kind, s) => ipcRenderer.invoke('remote:alert', { kind, s }),
  ccmyLinkScan: (sessionId) => ipcRenderer.invoke('ccmy:linkScan', sessionId),
  ccmyLinkWrite: (id, entries) => ipcRenderer.invoke('ccmy:linkWrite', { id, entries }),
  labList: () => ipcRenderer.invoke('lab:list'),
  labOptions: () => ipcRenderer.invoke('lab:options'),
  labToggle: (feature, on) => ipcRenderer.invoke('lab:toggle', feature, on),
  pluginsList: (o) => ipcRenderer.invoke('plugins:list', o), // 설정 › 플러그인 (src/plugins.js)
  pluginInstall: (o) => ipcRenderer.invoke('plugins:install', o),
  pluginUpdate: (o) => ipcRenderer.invoke('plugins:update', o),
  pluginChange: (o) => ipcRenderer.invoke('plugins:change', o), // action: enable · disable · uninstall
  pluginAddMarket: (o) => ipcRenderer.invoke('plugins:addMarket', o),
  labUnlock: (code) => ipcRenderer.invoke('lab:unlock', code),
  labLock: (feature) => ipcRenderer.invoke('lab:lock', feature),
  teamList: () => ipcRenderer.invoke('team:list'), // 협업 모드 (src/team.js)
  teamStart: (req) => ipcRenderer.invoke('team:start', req),
  teamEnd: (id) => ipcRenderer.invoke('team:end', id),
  teamRemove: (id, short) => ipcRenderer.invoke('team:remove', { id, short }),
  teamLog: (id) => ipcRenderer.invoke('team:log', id),
  onTeamChanged: on('team:changed'),
  machines: () => ipcRenderer.invoke('machines:list'), // 원격 PC (src/machines.js)
  machineAdd: (name, target) => ipcRenderer.invoke('machines:add', { name, target }),
  machineRemove: (name) => ipcRenderer.invoke('machines:remove', name),
  machineReconnect: (name) => ipcRenderer.invoke('machines:reconnect', name),
  machineRetarget: (name, target) => ipcRenderer.invoke('machines:retarget', { name, target }),
  machineTailnet: () => ipcRenderer.invoke('machines:tailnet'), // { state, peers } of this PC's Tailscale
  machineSelf: () => ipcRenderer.invoke('machines:self'),
  machineKeygen: () => ipcRenderer.invoke('machines:keygen'),
  machineAuthorize: (key) => ipcRenderer.invoke('machines:authorize', key),
  machineOpenSharing: () => ipcRenderer.invoke('machines:openSharing'),
  onMachinesChanged: on('machines:changed'),
  ccmyLinkTail: (id) => ipcRenderer.invoke('ccmy:linkTail', id),
  ccmyLinkOpen: (id) => ipcRenderer.invoke('ccmy:linkOpen', id),
  ccmyOpenHome: () => ipcRenderer.invoke('ccmy:openHome'),
  webviewPreload: ipcRenderer.sendSync('wv:preload'),
  appVersion: ipcRenderer.sendSync('app:version'),
  shortcuts: ipcRenderer.sendSync('app:shortcuts'),
  checkUpdate: (force) => ipcRenderer.invoke('update:check', !!force),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: (file) => ipcRenderer.invoke('update:install', file),
  updateAuto: ipcRenderer.sendSync('update:auto'), // installs itself (macOS app in a writable folder); otherwise the file is opened
  openReleasePage: (url) => ipcRenderer.send('update:open', url),
  onUpdate: (cb) => ipcRenderer.on('update:available', (_e, info) => cb(info)),
  onUpdateProgress: (cb) => ipcRenderer.on('update:progress', (_e, p) => cb(p)),
  trustHost: (host) => ipcRenderer.invoke('wv:trustHost', host),
  captureShot: (wcId, rect, name, data) => ipcRenderer.invoke('shots:capture', { wcId, rect, name, data }),
  openSource: (cwd, loc) => ipcRenderer.invoke('source:open', { cwd, loc }),
  onMemoryChanged: on('memory:changed'),
});
