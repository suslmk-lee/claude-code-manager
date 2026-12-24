'use strict';
// 협업 모드 (실험 기능 'team'): a lead session that makes up to three member sessions next to it and directs them. Each team
// session is a `claude --bg` with its own persona (--append-system-prompt), its own model and the ccm MCP server
// (src/teammcp.js), whose tool calls arrive here over a local socket; the caller is known by its session id.
// No confirmations (the user chose 자동): the guard rails are the member limit, the team log (<userData>/teams/<id>.md)
// and ending the team (× in the app), after which every tool call of its sessions fails.
const fs = require('fs');
const path = require('path');
const net = require('net');
const os = require('os');
const crypto = require('crypto');

const MAX = 4; // the lead + 3 members = the four panes of 나란히 보기
const SAY = { off: '꺼짐', busy: '작업 중', blocked: '입력 대기 (권한 · 질문 · 사용자가 답해야 함)', idle: '끝남 · 다음 지시를 기다림' };
let dir = null, sock = null, script = null, server = null, deps = null, teams = [];

const clip = (s, n) => { s = String(s ?? '').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
const one = (s, n) => clip(String(s ?? '').replace(/\s+/g, ' '), n); // names and labels: one line
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const label = (m) => (m.lead ? '팀장' : m.name);
const save = () => { try { fs.writeFileSync(path.join(dir, 'teams.json'), JSON.stringify(teams, null, 1)); } catch { /* kept for this run */ } };
const logFile = (id) => path.join(dir, 'teams', `${id}.md`);
function log(t, line) {
  try { fs.mkdirSync(path.join(dir, 'teams'), { recursive: true }); fs.appendFileSync(logFile(t.id), `- ${new Date().toTimeString().slice(0, 5)} ${line.replace(/\s*\n\s*/g, ' ⏎ ')}\n`); } catch { /* the log is a record, not state */ }
}

function init(userDir, d) {
  dir = userDir; deps = d;
  try { teams = JSON.parse(fs.readFileSync(path.join(dir, 'teams.json'), 'utf8')); } catch { teams = []; }
  if (!Array.isArray(teams)) teams = [];
}
// the socket the MCP servers call into, and the server script copied out of the app bundle (a path that survives updates).
// ccm-browser (src/browserctl.js, 실험 기능 'browser') shares it: its requests carry fn 'browser'; ccm-show's carry fn 'show'; ccm-send's carry fn 'msg'.
function listen() {
  if (server) return;
  const tag = crypto.createHash('sha256').update(dir).digest('hex').slice(0, 8); // the DEV app has its own userData, so its own socket
  sock = process.platform === 'win32' ? `\\\\.\\pipe\\ccm-team-${tag}` : path.join(dir, 'team.sock');
  if (sock.length > 100) sock = path.join(os.tmpdir(), `ccm-team-${tag}.sock`); // unix socket paths stop at ~104 bytes
  if (process.platform !== 'win32') try { fs.unlinkSync(sock); } catch { /* none left over */ }
  script = path.join(dir, 'teammcp.js');
  const src = fs.readFileSync(path.join(__dirname, 'teammcp.js'), 'utf8');
  let old = null; try { old = fs.readFileSync(script, 'utf8'); } catch { /* first run */ }
  if (old !== src) fs.writeFileSync(script, src);
  server = net.createServer((c) => {
    let buf = '', got = false;
    c.setEncoding('utf8');
    c.on('error', () => {});
    c.on('data', async (d) => {
      if (got) return;
      buf += d;
      const i = buf.indexOf('\n');
      if (i === -1) { if (buf.length > 1 << 20) c.destroy(); return; }
      got = true;
      let r; try { const q = JSON.parse(buf.slice(0, i)); r = await (q.fn === 'browser' ? deps.browser(q.me, q.args || {}) : q.fn === 'show' ? deps.show(q.me, q.args || {}) : q.fn === 'msg' ? deps.msg(q.me, q.args || {}) : call(q.me, q.fn, q.args || {})); } catch (e) { r = { error: e.message }; }
      if (!c.destroyed) c.end(JSON.stringify(r) + '\n');
    });
  });
  server.on('error', () => { server = null; });
  server.listen(sock);
  keeper ||= setInterval(keep, deps?.keepMs ?? 10000); keeper.unref();
}
// Another CCM on the same settings folder (one run from source as the installed app, CCM_DEV=0) takes the socket's path, and the file
// goes when that one quits: every ccm-send here then fails until a restart. So: nobody answers there → open it again
let keeper = null;
function keep() {
  const c = net.connect(sock, () => c.destroy());
  c.on('error', (e) => { if (keeper && (e.code === 'ENOENT' || e.code === 'ECONNREFUSED')) { stop(); listen(); } });
}
function stop() { if (server) { server.close(); server = null; } }
function close() { clearInterval(keeper); keeper = null; stop(); }
const mcpConfig = () => JSON.stringify({ mcpServers: { ccm: { type: 'stdio', command: process.execPath, args: [script, sock], env: { ELECTRON_RUN_AS_NODE: '1' } } } });

function brief(t, m) {
  return [
    `[CCM 협업 모드] 너는 "${t.name}" 팀의 ${m.lead ? '팀장' : `팀원 "${m.name}" (${m.role})`}이다. 같은 폴더에서 여러 Claude Code 세션이 한 팀으로 일하고, 사용자는 CCM 에서 모두를 나란히 본다.`,
    m.persona && `페르소나: ${m.persona}`,
    `협업 도구 (ccm 서버): team (구성 · 상태) · send (메시지) · read (대화 읽기) · wait (끝나기 기다리기)${m.lead ? ' · add_member (팀원 만들기, 최대 3명) · remove_member' : ''}.`,
    m.lead
      ? '팀장으로서: 일을 나눠 add_member 로 팀원에게 맡기고, wait 로 끝나기를 기다린 뒤 read 로 결과를 검토하고 send 로 다음 지시를 한다. 두 팀원이 같은 파일을 동시에 고치지 않게 범위를 나눈다. 작은 일은 직접 해도 된다. 다 끝나면 사용자에게 결과를 정리해 보고한다.'
      : '팀원으로서: "[팀장 → 너]" 로 시작하는 입력이 지시다. 맡은 범위 밖의 파일은 고치지 않는다. 일이 끝나면 마지막 답에 한 일과 결과를 짧게 정리한다 (팀장이 wait · read 로 읽는다). 막히거나 결정이 필요하면 send 로 팀장에게 묻는다.',
    '"[누구 → 누구]" 로 시작하는 입력은 팀 안의 다른 세션이 보낸 것이다.',
  ].filter(Boolean).join('\n').replace(/\s*\n\s*/g, process.platform === 'win32' ? ' ' : '\n'); // a claude.cmd runs through cmd.exe, where a newline ends the argument
}
async function spawn(t, m, prompt) {
  const r = await deps.newSession({ cwd: t.cwd, profile: t.profile, name: `${t.name} · ${label(m)}`, model: m.model, permissionMode: t.permissionMode, effort: m.lead ? t.effort : '',
    appendSystemPrompt: brief(t, m), mcpConfig: mcpConfig(), allowedTools: 'mcp__ccm', prompt }).catch((e) => ({ ok: false, output: e.message }));
  if (!r.ok || !r.id) return { error: r.untrusted ? 'Claude Code 가 아직 신뢰하지 않는 폴더입니다. 이 폴더로 새 세션을 한 번 열어 신뢰해 주세요' : `세션을 만들지 못했습니다: ${clip(r.output, 300)}`, untrusted: r.untrusted };
  m.short = r.id; m.at = Date.now();
  return {};
}

// ---- the team's sessions, as Claude Code sees them ----
const agentsCache = new Map(); // profile → { at, p }: several waits poll at once, one `claude agents` per poll serves them all
function agents(t) {
  const c = agentsCache.get(t.profile);
  if (c && Date.now() - c.at < (deps.pollMs ?? 2000) * 0.75) return c.p;
  const p = deps.agents(t.profile).catch(() => []);
  agentsCache.set(t.profile, { at: Date.now(), p });
  return p;
}
const stateOf = (a) => (!a || !a.pid ? 'off' : a.state === 'blocked' ? 'blocked' : a.status === 'busy' || a.state === 'working' ? 'busy' : 'idle');
async function states(t) { const list = await agents(t); return new Map(t.members.map((m) => { const a = list.find((x) => x.id === m.short); if (a?.sessionId) m.sid = a.sessionId; return [m, stateOf(a)]; })); }
async function turnsOf(t, m) {
  if (!m.sid) await states(t);
  return (m.sid && (await deps.tail(m.sid).catch(() => null))) || [];
}
const lastReply = async (t, m) => (await turnsOf(t, m)).filter((u) => u.role === 'assistant').at(-1)?.text || '';

function find(t, who) {
  const w = String(who ?? '').trim();
  if (/^[1-4]$/.test(w)) return t.members[+w - 1];
  if (['팀장', 'lead', 'leader'].includes(w.toLowerCase())) return t.members.find((m) => m.lead);
  return t.members.find((m) => m.name === w || m.short === w) || t.members.find((m) => m.name.toLowerCase() === w.toLowerCase());
}
const notFound = (who) => ({ error: `"${who}" 를 팀에서 찾지 못했습니다. team 으로 구성을 보세요` });

// ---- tool calls from the team's sessions (src/teammcp.js) ----
async function call(me, fn, args) {
  const mine = (m) => !!m.short && typeof me === 'string' && me.length >= 8 && me.startsWith(m.short);
  const t = teams.find((x) => x.members.some(mine));
  if (!t) return { error: '이 세션은 지금 어느 팀에도 없습니다 (팀이 끝났거나 팀에서 빠졌습니다). 협업 도구는 그만 쓰고, 하던 일을 정리해 사용자에게 알리세요.' };
  const self = t.members.find(mine);
  self.sid = me;
  if (fn === 'team') return { text: await describe(t, self) };
  if (fn === 'send') return send(t, self, args);
  if (fn === 'read') return read(t, args);
  if (fn === 'wait') return wait(t, self, args);
  if (fn === 'add_member' || fn === 'remove_member') {
    if (!self.lead) return { error: '팀원을 만들고 빼는 것은 팀장만 할 수 있습니다. 필요하면 send 로 팀장에게 말하세요' };
    return fn === 'add_member' ? add(t, args) : remove(t, args);
  }
  return { error: `없는 도구: ${fn}` };
}
async function describe(t, self) {
  const st = await states(t);
  return [`팀 "${t.name}" · 폴더 ${t.cwd}`, ...t.members.map((m, i) => `${i + 1}. ${label(m)}${m.lead ? '' : ` (${m.role})`} · ${m.model || '기본 모델'} — ${SAY[st.get(m)]}${m === self ? '  ← 나' : ''}`),
    `팀원 자리: ${MAX - t.members.length}개 남음`].join('\n');
}
async function add(t, { name, role, persona, task, model }) {
  name = one(name, 20); persona = clip(persona, 4000); task = clip(task, 20000);
  if (!name || !persona || !task) return { error: 'name · persona · task 가 모두 있어야 합니다' };
  if (t.members.length >= MAX) return { error: `팀원은 ${MAX - 1}명까지입니다. remove_member 로 한 명을 빼고 만드세요` };
  if (find(t, name) || /^[1-4]$/.test(name)) return { error: `"${name}" 은(는) 이미 쓰는 이름입니다. 다른 이름으로` };
  const m = { name, role: one(role, 12) || '팀원', persona, model: one(model, 60) || t.memberModel || '' };
  t.members.push(m); // the place is taken before the slow start, so two add_member calls at once cannot pass the limit together
  const r = await spawn(t, m, `[팀장 → ${name}] ${task}`);
  if (r.error) { t.members = t.members.filter((x) => x !== m); return r; }
  if (!teams.includes(t)) return { error: '그 사이 팀이 끝났습니다' };
  save(); deps.changed();
  log(t, `팀원 추가 ${name} (${m.role} · ${m.model || '기본 모델'}) — ${clip(task, 300)}`);
  return { text: `${t.members.indexOf(m) + 1}번 창에 "${name}" 을(를) 만들고 첫 일을 맡겼습니다. wait("${name}") 로 끝나기를 기다린 뒤 결과를 보세요.` };
}
async function remove(t, { who, stop }) {
  const m = find(t, who);
  if (!m) return notFound(who);
  if (m.lead) return { error: '팀장은 뺄 수 없습니다' };
  t.members = t.members.filter((x) => x !== m); save(); deps.changed();
  log(t, `팀원 뺌 ${m.name}${stop ? ' (세션 멈춤)' : ''}`);
  if (stop) await deps.stop(m.short, t.profile).catch(() => {});
  return { text: `"${m.name}" 을(를) 팀에서 뺐습니다${stop ? ' (세션도 멈춤)' : ' (세션은 그대로 남음)'}.` };
}
async function send(t, self, { to, text }) {
  const m = find(t, to);
  if (!m) return notFound(to);
  if (m === self) return { error: '자기 자신에게는 보낼 수 없습니다' };
  text = clip(text, 20000);
  if (!text) return { error: 'text 가 비어 있습니다' };
  const st = (await states(t)).get(m);
  if (st === 'off') return { error: `${label(m)} 세션이 꺼져 있어 보낼 수 없습니다` };
  await deps.send({ short: m.short, cwd: t.cwd, text: `[${label(self)} → ${label(m)}] ${text}`, profile: t.profile });
  m.sentAt = Date.now();
  log(t, `${label(self)} → ${label(m)}: ${clip(text, 500)}`);
  return { text: `${label(m)} 에게 보냈습니다.${st === 'busy' ? ' 지금 작업 중이라 하던 일 뒤에 읽습니다.' : st === 'blocked' ? ' 지금 입력 대기 (권한 · 질문) 라 사용자가 답한 뒤에 읽습니다.' : ''}` };
}
async function read(t, { who, turns }) {
  const m = find(t, who);
  if (!m) return notFound(who);
  const st = (await states(t)).get(m);
  const list = (await turnsOf(t, m)).filter((u) => u.role === 'user' || u.role === 'assistant').slice(-Math.min(20, Math.max(1, +turns || 4)));
  if (!list.length) return { text: `${label(m)} — ${SAY[st]} · 아직 대화가 없습니다` };
  return { text: `${label(m)} — ${SAY[st]}\n\n${list.map((u) => `${u.role === 'user' ? '▶ 받은 입력' : '◀ 답'}\n${clip(u.text, 4000)}`).join('\n\n')}` };
}
async function wait(t, self, { who, minutes }) {
  const targets = who != null && String(who).trim() ? [find(t, who)] : t.members.filter((m) => !m.lead && m !== self);
  if (!targets[0]) return who ? notFound(who) : { text: '기다릴 팀원이 없습니다' };
  if (targets.includes(self)) return { error: '자기 자신은 기다릴 수 없습니다' };
  const t0 = Date.now(), end = t0 + Math.min(10, Math.max(0.2, +minutes || 5)) * 60000, seen = new Set();
  // idle counts as done once it was seen working, or 15 s after the last message to it (a message takes a moment to start a turn)
  const settled = (m, s) => s !== 'busy' && (s !== 'idle' || seen.has(m) || Date.now() - Math.max(m.sentAt || 0, m.at || 0) > (deps.graceMs ?? 15000));
  let st;
  for (;;) {
    if (!teams.includes(t)) return { error: '팀이 끝났습니다' };
    st = await states(t);
    for (const m of targets) if (st.get(m) === 'busy') seen.add(m);
    if (targets.every((m) => settled(m, st.get(m))) || targets.some((m) => st.get(m) === 'blocked') || Date.now() >= end) break;
    await sleep(deps.pollMs ?? 2000);
  }
  const mins = Math.round((Date.now() - t0) / 60000);
  const parts = await Promise.all(targets.map(async (m) => {
    const s = st.get(m), last = s === 'busy' ? '' : await lastReply(t, m);
    return `■ ${label(m)} — ${s === 'busy' ? `아직 작업 중 (${mins}분 기다림, 다시 wait 하거나 read 로 진행을 보세요)` : SAY[s]}${last ? `\n마지막 답:\n${clip(last, targets.length > 1 ? 3000 : 8000)}` : ''}`;
  }));
  return { text: parts.join('\n\n') };
}

// ---- the app's side (src/main.js → the window) ----
const list = () => teams;
async function start(o) {
  if (String(o.profile || '').startsWith('@')) return { ok: false, output: '협업 모드는 이 PC 의 세션만 됩니다' };
  listen();
  const t = { id: Date.now().toString(36), name: one(o.name, 30) || path.basename(o.cwd || '') || '팀', cwd: o.cwd, profile: o.profile || '', memberModel: one(o.memberModel, 60), effort: o.effort || '', permissionMode: o.permissionMode || '', members: [] };
  const m = { name: '팀장', role: '팀장', lead: true, persona: clip(o.persona, 4000), model: one(o.model, 60) };
  t.members.push(m);
  const r = await spawn(t, m, clip(o.task, 20000));
  if (r.error) return { ok: false, output: r.error, untrusted: r.untrusted };
  teams.push(t); save(); deps.changed();
  try { fs.mkdirSync(path.join(dir, 'teams'), { recursive: true }); fs.appendFileSync(logFile(t.id), `# ${t.name} · ${new Date().toLocaleString()} · ${t.cwd}\n\n`); } catch { /* record only */ }
  log(t, `팀 시작 (팀장 ${m.model || '기본 모델'} · 팀원 기본 ${t.memberModel || '기본 모델'})${o.task ? ` — ${clip(o.task, 300)}` : ''}`);
  return { ok: true, id: m.short, team: t };
}
function end(id) {
  const t = teams.find((x) => x.id === id);
  if (t) { teams = teams.filter((x) => x !== t); save(); log(t, '팀 끝 (사용자) · 세션은 그대로 남음'); deps.changed(); }
  return teams;
}
function removeMember(id, short) {
  const t = teams.find((x) => x.id === id), m = t?.members.find((x) => x.short === short && !x.lead);
  if (m) { t.members = t.members.filter((x) => x !== m); save(); log(t, `팀원 뺌 ${m.name} (사용자)`); deps.changed(); }
  return teams;
}
module.exports = { init, listen, close, list, start, end, removeMember, logFile, call, brief, MAX, sockPath: () => sock };
