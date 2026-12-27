'use strict';
// 토론 (CCMy 모드, 12/27) :: 여러 모델이 역할을 나눠 한 주제를 토론한다 — 세션 없이. 차례마다 그 모델을 한 번 불러 (Claude: Agent SDK ·
// Codex: codex exec · agy: agy -p) 지금까지의 토론을 주고 답 하나를 받는다. 1단계: 모두 읽기 전용 — 아무도 파일을 고치지 않는다
// (Claude: Read · Grep · Glob 만, Codex: -s read-only, agy: 폴더 없이 글만). 방 하나 = <userData>/rooms/<id>.json
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');

const ROLES = {
  pm: ['PM', '토론을 이끕니다. 나온 의견을 묶어 쟁점을 가리고, 정할 수 있는 것은 정합니다. 더 들어야 하면 누구에게 무엇을 묻는지 「@역할 질문」 으로 적습니다. 더 논의할 것이 없으면 답의 첫 줄을 「정리:」 로 시작하고 결과 · 정한 것 · 남은 것을 적습니다.'],
  plan: ['기획자', '무엇을 왜 만드는지, 요구사항과 쓰는 사람의 흐름을 정리합니다. 빠진 조건과 애매한 점을 찾아 묻습니다.'],
  dev: ['개발자', '어떻게 만들지 (구조 · 기술 · 순서) 와 걸리는 점, 위험을 구체적으로 말합니다. 이 단계에서는 설계와 판단만 하고 코드를 고치지 않습니다.'],
  qa: ['검토자', '제안의 빈틈 · 위험 · 놓친 경우를 찾습니다. 문제마다 왜 문제인지와 고칠 방향을 적습니다.'],
  free: ['참가자', '주제에 대한 자기 판단과 근거를 말합니다.'],
};
const CLIS = { claude: 'Claude', codex: 'Codex', agy: 'Gemini' };
const clip = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + ' …(줄임)' : s; };
const nameOf = (p) => `${ROLES[p.role]?.[0] || '참가자'} (${CLIS[p.cli] || p.cli}${p.model ? ' ' + p.model : ''})`;
const isWrap = (text) => /^\s*정리\s*[:：]/.test(String(text || ''));

// what one participant is told: its role and the rules, then the talk so far. blind: the first round — everyone answers the topic
// alone, so nobody leans on whoever spoke first
function system(room, p) {
  const [name, duty] = ROLES[p.role] || ROLES.free;
  return `여러 AI 모델이 역할을 나눠 한 주제를 토론하는 자리입니다. 당신의 역할은 ${name} 입니다: ${duty}
참가자: ${room.team.map(nameOf).join(', ')}. 사용자는 이 토론을 지켜보며 가끔 끼어듭니다.
규칙:
- 한국어로, 자기 역할의 관점에서, 짧고 구체적으로 답합니다 (보통 5~12줄, 필요하면 목록).
- 다른 참가자가 한 말은 되풀이하지 않습니다. 동의하면 한 줄로 밝히고 덧붙일 것만, 동의하지 않으면 이유와 대안을 씁니다.
- 파일을 만들거나 고치지 않고, 무엇을 바꾸는 명령도 실행하지 않습니다. ${room.cwd && p.cli !== 'agy' ? `폴더 ${room.cwd} 의 파일은 읽어도 됩니다.` : '도구를 쓰지 말고 답만 합니다.'}
- 인사 · 자기 소개 · 맺음말 없이 바로 내용을 씁니다. 답 앞에 역할 이름을 붙이지 않습니다.`;
}
function prompt(room, p, blind) {
  const said = room.msgs.filter((m) => m.text && (m.who === 'user' || !blind)).map((m) => `[${m.who === 'user' ? '사용자' : nameOf(room.team[m.who] || {})}]\n${clip(m.text, 6000)}`).join('\n\n');
  return `${clip(said, 80000) || `[사용자]\n${room.topic}`}\n\n이제 ${ROLES[p.role]?.[0] || '참가자'} 인 당신 차례입니다.${blind ? ' 다른 참가자의 답은 아직 보이지 않습니다. 주제에 대한 당신의 첫 의견을 말해 주세요.' : ''}`;
}

// ---------- one call: { cli, model } + system + prompt → the answer's text. deps: { bins: { codex, agy }, launcher, query } ----------
const run = (bin, args, { cwd, env, signal, timeout = 300000, stop }) => new Promise((res, rej) => {
  let out = '', err = '', p;
  try { p = spawn(bin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { return rej(e); }
  const kill = () => { try { p.kill(); } catch { /* gone */ } };
  const t = setTimeout(() => { err += '\n시간이 너무 걸려 멈췄습니다'; kill(); }, timeout);
  signal?.addEventListener('abort', kill);
  const take = (which) => (d) => { if (which) out += d; else err += d; if (stop?.(out + err)) kill(); };
  p.stdout.on('data', take(true)); p.stderr.on('data', take(false));
  p.on('error', (e) => { clearTimeout(t); rej(e); });
  p.on('close', (code) => { clearTimeout(t); res({ code, out, err }); });
});
async function ask(room, p, blind, deps, signal) {
  const sys = system(room, p), text = prompt(room, p, blind), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-room-'));
  try {
    if (p.cli === 'claude') {
      const L = deps.launcher(), ac = new AbortController(); signal?.addEventListener('abort', () => ac.abort());
      const tools = room.cwd ? ['Read', 'Grep', 'Glob'] : [];
      let out = '', bad = '';
      for await (const m of deps.query({ prompt: text, options: { cwd: room.cwd || tmp, model: p.model || 'sonnet', systemPrompt: sys, tools, allowedTools: tools, mcpServers: {}, strictMcpConfig: true, settingSources: [], persistSession: false, maxTurns: room.cwd ? 16 : 1, pathToClaudeCodeExecutable: L.bin, env: L.env, abortController: ac, stderr: () => {} } })) {
        if (m.type === 'result') { if (m.is_error) bad = String(m.result || m.subtype || '오류'); else out = m.result; }
      }
      if (!out) throw new Error(/not logged in/i.test(bad) ? '이 PC 의 Claude 로그인이 필요합니다 (오른쪽 위 계정 표시 또는 터미널의 claude auth login)' : bad || '답이 비어 있습니다');
      return out.trim();
    }
    if (p.cli === 'codex') {
      if (!deps.bins.codex) throw new Error('이 PC 에 Codex 가 없습니다');
      const last = path.join(tmp, 'last.txt');
      const r = await run(deps.bins.codex, ['exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-C', room.cwd || tmp, ...(p.model ? ['-m', p.model] : []), '-o', last, `${sys}\n\n${text}`], { cwd: tmp, env: deps.env(), signal });
      const out = fs.existsSync(last) ? fs.readFileSync(last, 'utf8').trim() : '';
      if (!out) throw new Error(clip((r.err || r.out).trim().split('\n').slice(-3).join(' '), 300) || 'Codex 가 답하지 않았습니다');
      return out;
    }
    if (p.cli === 'agy') {
      if (!deps.bins.agy) throw new Error('이 PC 에 agy 가 없습니다');
      const r = await run(deps.bins.agy, ['-p', `${sys}\n\n${text}`, '--output-format', 'text', '--print-timeout', '240s', ...(p.model ? ['--model', p.model] : [])], { cwd: tmp, env: deps.env(), signal, stop: (s) => /Authentication required/i.test(s) });
      if (/Authentication required/i.test(r.out + r.err)) throw new Error('이 PC 의 agy 는 로그인이 필요합니다. 터미널에서 agy 를 한 번 실행해 로그인해 주세요');
      if (!r.out.trim()) throw new Error(clip(r.err.trim().split('\n').slice(-3).join(' '), 300) || 'agy 가 답하지 않았습니다');
      return r.out.trim();
    }
    throw new Error(`모르는 CLI: ${p.cli}`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---------- rooms ----------
let dir = null, deps = null, emit = () => {};
const live = new Map(); // id → { room, ac }: a room that is talking now
const ID = /^[a-z0-9]{6,20}$/;
const fileOf = (id) => { if (!ID.test(String(id))) throw new Error('bad id'); return path.join(dir, `${id}.json`); };
const save = (room) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(fileOf(room.id), JSON.stringify(room)); };
function get(id) { const l = live.get(id); if (l) return l.room; try { return JSON.parse(fs.readFileSync(fileOf(id), 'utf8')); } catch { return null; } }
function list() {
  let names = []; try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { /* none yet */ }
  return names.map((n) => get(n.slice(0, -5))).filter(Boolean).map((r) => ({ id: r.id, title: r.title, at: r.msgs.at(-1)?.at || r.at, state: live.has(r.id) ? 'running' : r.state })).sort((a, b) => b.at - a.at);
}
const tell = (room) => emit({ ...room, state: live.has(room.id) ? 'running' : room.state, speaking: live.get(room.id)?.speaking || [] });
// one participant's turn: its answer (or why there is none) joins the talk
async function turn(l, i, blind) {
  const room = l.room, p = room.team[i], t0 = Date.now();
  l.speaking = [...(l.speaking || []), i]; tell(room);
  let m;
  try { m = { who: i, text: await ask(room, p, blind, deps, l.ac.signal), at: Date.now(), ms: Date.now() - t0 }; } catch (e) { m = { who: i, error: l.ac.signal.aborted ? '멈췄습니다' : clip(String(e.message || e).replace(/^Claude Code returned an error result: /, ''), 400), at: Date.now() }; l.out.add(i); } // out: not asked again this time (no login, no such model)
  l.speaking = l.speaking.filter((x) => x !== i);
  if (!(l.ac.signal.aborted && m.error)) room.msgs.push(m);
  save(room); tell(room);
  return m;
}
// rounds until the PM wraps up, the limit is reached or it is stopped: the others first (the very first time all at once, each
// alone), then the PM, who reads everyone
async function talk(room) {
  if (live.has(room.id)) return;
  const l = { room, ac: new AbortController(), speaking: [], out: new Set() }; live.set(room.id, l);
  const pm = room.team.findIndex((p) => p.role === 'pm'), others = room.team.map((_, i) => i).filter((i) => i !== pm);
  try {
    for (let n = 0; n < room.max && !l.ac.signal.aborted; n++) {
      const first = !room.msgs.some((m) => m.who !== 'user');
      const can = others.filter((i) => !l.out.has(i));
      if (first) await Promise.all(can.map((i) => turn(l, i, true))); else for (const i of can) { if (l.ac.signal.aborted) break; await turn(l, i, false); }
      if (l.ac.signal.aborted || !can.length) break; // nobody left to hear from
      const last = pm >= 0 && !l.out.has(pm) ? await turn(l, pm, false) : null;
      room.round = (room.round || 0) + 1;
      if (!last?.text || isWrap(last.text)) break; // no PM (or it could not answer): one round, then the user says when to go on
    }
  } finally {
    live.delete(room.id);
    room.state = isWrap(room.msgs.at(-1)?.text) ? 'done' : 'idle'; save(room); tell(room);
  }
}
function start({ topic, cwd, team, max }) {
  topic = String(topic || '').trim(); if (!topic) throw new Error('주제가 필요합니다');
  team = (Array.isArray(team) ? team : []).slice(0, 6).map((p) => ({ role: ROLES[p.role] ? p.role : 'free', cli: CLIS[p.cli] ? p.cli : 'claude', model: String(p.model || '').replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 60) }));
  if (team.length < 2) throw new Error('참가자가 둘 이상 필요합니다');
  if (cwd && !(path.isAbsolute(cwd) && fs.existsSync(cwd))) throw new Error('폴더를 찾지 못했습니다');
  const room = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: topic.split('\n')[0].slice(0, 40), topic, cwd: cwd || '', team, max: Math.min(6, Math.max(1, Number(max) || 3)), round: 0, state: 'idle', at: Date.now(), msgs: [{ who: 'user', text: topic, at: Date.now() }] };
  save(room); talk(room).catch(() => {});
  return room.id;
}
// the user speaks: it joins the talk; a room that had stopped goes on from there
function say(id, text) {
  const room = get(id); text = String(text || '').trim(); if (!room || !text) return false;
  room.msgs.push({ who: 'user', text, at: Date.now() }); save(room); tell(room);
  if (!live.has(id)) talk(room).catch(() => {});
  return true;
}
function more(id) { const room = get(id); if (room && !live.has(id)) talk(room).catch(() => {}); return !!room; }
function stop(id) { live.get(id)?.ac.abort(); return true; }
function remove(id) { stop(id); live.delete(id); fs.rmSync(fileOf(id), { force: true }); return true; }
const view = (id) => { const r = get(id); return r && { ...r, state: live.has(id) ? 'running' : r.state, speaking: live.get(id)?.speaking || [] }; };
function init(userData, d, send) { dir = path.join(userData, 'rooms'); deps = d; emit = send; }
module.exports = { ROLES, CLIS, init, list, get, view, start, say, more, stop, remove, system, prompt, isWrap, nameOf, ask };
