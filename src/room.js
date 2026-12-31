'use strict';
// 토론 (CCMy 모드, 12/27) :: 여러 모델이 역할을 나눠 한 주제를 토론한다 — 세션 없이. 차례마다 그 모델을 한 번 불러 (Claude: Agent SDK ·
// Codex: codex exec · agy: agy -p) 지금까지의 토론을 주고 답 하나를 받는다. 방 하나 = <userData>/rooms/<id>.json
// 토론 (phase talk) 은 모두 읽기만 (Claude: Read · Grep · Glob, Codex: -s read-only, agy: 폴더 없이 글만). 구현 (phase build, 12/27 2단계) 은
// 사용자가 「시작」 을 누른 뒤에만, 파일 수정을 맡은 한 명 (team[i].write) 만 그 폴더 안에서 고친다 — Codex: -s workspace-write ·
// Claude: 편집 허용 + 샌드박스 안의 명령. 그 뒤 검토자와 PM 이 바뀐 내용을 읽고, PM 이 되돌리거나 「정리:」 로 끝낸다
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn, execFile } = require('child_process');

const ROLES = {
  pm: ['PM', '토론을 이끕니다. 나온 의견을 묶어 쟁점을 가리고, 정할 수 있는 것은 정합니다. 더 들어야 하면 누구에게 무엇을 묻는지 「@역할 질문」 으로 적습니다. 더 논의할 것이 없으면 답의 첫 줄을 「정리:」 로 시작하고 결과 · 정한 것 · 남은 것을 적습니다.'],
  plan: ['기획자', '무엇을 왜 만드는지, 요구사항과 쓰는 사람의 흐름을 정리합니다. 빠진 조건과 애매한 점을 찾아 묻습니다.'],
  dev: ['개발자', '어떻게 만들지 (구조 · 기술 · 순서) 와 걸리는 점, 위험을 구체적으로 말합니다. 이 단계에서는 설계와 판단만 하고 코드를 고치지 않습니다.'],
  qa: ['검토자', '제안의 빈틈 · 위험 · 놓친 경우를 찾습니다. 문제마다 왜 문제인지와 고칠 방향을 적습니다.'],
  research: ['리서처', '주제에 필요한 사실 · 자료 · 사례를 찾아 근거 (출처) 와 함께 정리합니다. 확인하지 못한 것은 그렇다고 말합니다.'],
  analyst: ['분석가', '자료에서 의미와 선택지를 뽑고, 선택지마다 장단점 · 위험 · 숫자를 따집니다.'],
  writer: ['작성자', '합의한 목차와 핵심 메시지로 문서를 씁니다. 읽는 사람이 한 번에 이해하도록 짧고 분명하게 씁니다.'],
  free: ['참가자', '주제에 대한 자기 판단과 근거를 말합니다.'],
};
const CLIS = { claude: 'Claude', codex: 'Codex', agy: 'Gemini' };
const clip = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + ' …(줄임)' : s; };
const nameOf = (p) => `${ROLES[p.role]?.[0] || '참가자'} (${CLIS[p.cli] || p.cli}${p.model ? ' ' + p.model : ''})`;
// 문서 스킬 (12/27 3단계) :: what this PC's Claude can make documents with — the skills of installed plugins (installed_plugins.json: the
// version in use; e.g. a company's quantum-docx · quantum-pptx) and the user's own (skills · skills/synced). → [{ name, desc, from }]
const DOC = /docx|pptx|xlsx|pdf|word|powerpoint|excel|^docs$|문서|서식|발표|보고서|슬라이드/i; // by its name: descriptions mention documents too often
function docSkills(claudeDir) {
  const out = new Map(), desc = (f) => { try { const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(fs.readFileSync(f, 'utf8'))?.[1] || ''; return [/^name:[ \t]*(.+)$/m.exec(fm)?.[1]?.trim().replace(/^["']|["']$/g, ''), (/^description:[ \t]*(.*)$/m.exec(fm)?.[1] || '').trim().replace(/^["']|["']$/g, '')]; } catch { return []; } };
  const take = (dir, from) => { let names = []; try { names = fs.readdirSync(dir); } catch { return; } for (const n of names) { const [name, d] = desc(path.join(dir, n, 'SKILL.md')); if (name && DOC.test(name) && !out.has(name)) out.set(name, { name, desc: clip(d, 120), from }); } };
  try { for (const [id, l] of Object.entries(JSON.parse(fs.readFileSync(path.join(claudeDir, 'plugins', 'installed_plugins.json'), 'utf8')).plugins || {})) for (const p of l || []) if (p.installPath) take(path.join(p.installPath, 'skills'), id.split('@')[0]); } catch { /* no plugins */ }
  take(path.join(claudeDir, 'skills'), '내 스킬');
  try { for (const a of fs.readdirSync(path.join(claudeDir, 'skills', 'synced'))) take(path.join(claudeDir, 'skills', 'synced', a), 'Claude 기본'); } catch { /* none synced */ }
  return [...out.values()];
}
const isWrap = (text) => /^\s*정리\s*[:：]/.test(String(text || ''));

// what one participant is told: its role and the rules, then the talk so far. blind: the first round — everyone answers the topic
// alone, so nobody leans on whoever spoke first
function system(room, p, mode, skills = []) {
  const [name, duty] = ROLES[p.role] || ROLES.free;
  return `여러 AI 모델이 역할을 나눠 한 주제를 토론하는 자리입니다. 당신의 역할은 ${name} 입니다: ${duty}
참가자: ${room.team.map(nameOf).join(', ')}. 사용자는 이 토론을 지켜보며 가끔 끼어듭니다.
규칙:
- 한국어로, 자기 역할의 관점에서, 짧고 구체적으로 답합니다 (보통 5~12줄, 필요하면 목록).
- 다른 참가자가 한 말은 되풀이하지 않습니다. 동의하면 한 줄로 밝히고 덧붙일 것만, 동의하지 않으면 이유와 대안을 씁니다.
- ${mode === 'build' && p.write ? `지금은 구현 단계이고, 파일을 고칠 수 있는 참가자는 당신뿐입니다. 폴더 ${room.cwd} 안에서만 만들고 고칩니다. 폴더 밖은 건드리지 않고, 파일을 지우거나 커밋 · 푸시 · 배포 · 패키지 설치는 하지 않습니다.${p.cli === 'claude' ? ` 문서 (보고서 · 발표 자료 · 표) 를 만들 때는 이 PC 의 문서 스킬을 씁니다${skills.length ? `: ${skills.map((s) => s.name).join(' · ')} — 회사 서식 스킬이 있으면 그것을 먼저 씁니다` : ''}. 쓸 수 있는 문서 스킬이 없거나 실행되지 않으면 마크다운 파일로 쓰고 그렇게 했다고 말합니다.` : ''}` : `파일을 만들거나 고치지 않고, 무엇을 바꾸는 명령도 실행하지 않습니다. ${room.cwd && p.cli !== 'agy' ? `폴더 ${room.cwd} 의 파일은 읽어도 됩니다.` : '도구를 쓰지 말고 답만 합니다.'}`}
- 인사 · 자기 소개 · 맺음말 없이 바로 내용을 씁니다. 답 앞에 역할 이름을 붙이지 않습니다.`;
}
const TASK = {
  build: () => '이제 구현 단계입니다. 합의한 내용대로 구현하세요. 가능하면 돌려 보거나 테스트해 확인하고, 무엇을 바꿨는지 · 무엇을 확인했는지 · 확인하지 못한 것을 짧게 보고하세요.',
  review: (d) => `개발자가 방금 구현했습니다. 바뀐 내용:\n${d || '(바뀐 내용을 읽지 못했습니다)'}\n\n당신의 역할 관점에서 검토하세요. 필요하면 폴더의 파일을 직접 읽어 확인합니다. 꼭 고쳐야 하는 것과 권장을 구분해 적고, 문제가 없으면 없다고 한 줄로 말합니다.`,
  judge: (d) => `개발자의 구현과 검토 의견을 보세요. 바뀐 내용:\n${d || '(바뀐 내용을 읽지 못했습니다)'}\n\n고칠 것이 남았으면 개발자에게 무엇을 고칠지 구체적으로 적습니다. 더 고칠 것이 없으면 답의 첫 줄을 「정리:」 로 시작해 결과 · 정한 것 · 남은 것을 적습니다.`,
};
function prompt(room, p, blind, mode, diff) {
  const said = room.msgs.filter((m) => m.text && (m.who === 'user' || !blind)).map((m) => `[${m.who === 'user' ? '사용자' : nameOf(room.team[m.who] || {})}]\n${clip(m.text, 6000)}`).join('\n\n');
  return `${clip(said, 80000) || `[사용자]\n${room.topic}`}\n\n이제 ${ROLES[p.role]?.[0] || '참가자'} 인 당신 차례입니다.${blind ? ' 다른 참가자의 답은 아직 보이지 않습니다. 주제에 대한 당신의 첫 의견을 말해 주세요.' : ''}${TASK[mode] ? ' ' + TASK[mode](clip(diff, 20000)) : ''}`;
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
async function ask(room, p, { blind, mode, diff } = {}, deps, signal) {
  const write = mode === 'build' && !!p.write && !!room.cwd, sys = system(room, p, mode, write && p.cli === 'claude' ? deps.skills?.() || [] : []), text = prompt(room, p, blind, mode, diff), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-room-'));
  try {
    if (p.cli === 'claude') {
      const L = deps.launcher(), ac = new AbortController(); signal?.addEventListener('abort', () => ac.abort());
      // write: + Skill, with the user's own plugins and skills loaded (settingSources) — the document skills. 리서처: the web, read-only
      const tools = [...(room.cwd ? ['Read', 'Grep', 'Glob', ...(write ? ['Edit', 'Write', 'Bash', 'Skill'] : [])] : []), ...(p.role === 'research' && !write ? ['WebSearch', 'WebFetch'] : [])];
      let out = '', bad = '';
      for await (const m of deps.query({ prompt: text, options: { cwd: room.cwd || tmp, model: p.model || 'sonnet', systemPrompt: sys, tools, allowedTools: tools, mcpServers: {}, strictMcpConfig: true, settingSources: write ? ['user'] : [], persistSession: false, maxTurns: write ? 80 : tools.length ? 16 : 1, pathToClaudeCodeExecutable: L.bin, env: L.env, abortController: ac, stderr: () => {},
        ...(write ? { permissionMode: 'acceptEdits', sandbox: { enabled: true, autoAllowBashIfSandboxed: true, failIfUnavailable: true } } : {}) } })) { // write: edits in the folder, commands only inside the sandbox
        if (m.type === 'result') { if (m.is_error) bad = String(m.result || m.subtype || '오류'); else out = m.result; }
      }
      if (!out) throw new Error(/not logged in/i.test(bad) ? '이 PC 의 Claude 로그인이 필요합니다 (오른쪽 위 계정 표시 또는 터미널의 claude auth login)' : bad || '답이 비어 있습니다');
      return out.trim();
    }
    if (p.cli === 'codex') {
      if (!deps.bins.codex) throw new Error('Codex 가 이 PC 에 없거나 설정 › AI 연결 에서 꺼져 있습니다');
      const last = path.join(tmp, 'last.txt');
      const r = await run(deps.bins.codex, ['exec', '--ephemeral', '--skip-git-repo-check', '-s', write ? 'workspace-write' : 'read-only', '-C', room.cwd || tmp, ...(p.model ? ['-m', p.model] : []), '-o', last, `${sys}\n\n${text}`], { cwd: tmp, env: deps.env(), signal, timeout: write ? 1200000 : 300000 });
      const out = fs.existsSync(last) ? fs.readFileSync(last, 'utf8').trim() : '';
      if (!out) throw new Error(clip((r.err || r.out).trim().split('\n').slice(-3).join(' '), 300) || 'Codex 가 답하지 않았습니다');
      return out;
    }
    if (p.cli === 'agy') {
      if (!deps.bins.agy) throw new Error('agy 가 이 PC 에 없거나 설정 › AI 연결 에서 꺼져 있습니다');
      const r = await run(deps.bins.agy, ['-p', `${sys}\n\n${text}`, '--output-format', 'text', '--print-timeout', '240s', ...(p.model ? ['--model', p.model] : [])], { cwd: tmp, env: deps.env(), signal, stop: (s) => /Authentication required/i.test(s) });
      if (/Authentication required/i.test(r.out + r.err)) throw new Error('이 PC 의 agy 는 로그인이 필요합니다. 터미널에서 agy 를 한 번 실행해 로그인해 주세요');
      if (!r.out.trim()) throw new Error(clip(r.err.trim().split('\n').slice(-3).join(' '), 300) || 'agy 가 답하지 않았습니다');
      return r.out.trim();
    }
    throw new Error(`모르는 CLI: ${p.cli}`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---------- what a build changed ----------
const git = (cwd, args) => new Promise((res) => execFile('git', ['-C', cwd, '-c', 'core.quotePath=false', ...args], { timeout: 15000, maxBuffer: 8 << 20, windowsHide: true }, (e, out) => res(e ? null : String(out))));
// the folder as it is before a build: in a git repository a snapshot of the working tree (git stash create makes a commit and touches
// nothing; none when it is clean → HEAD), else the time — what changed is then told from the files' dates
// the words of a Word or PowerPoint file (its XML without the tags), so a reviewer is shown what a made document says.
// shortcut: needs `unzip` (macOS · Linux); elsewhere the reviewer reads the file itself
const docText = (file) => new Promise((res) => {
  const part = /\.docx$/i.test(file) ? 'word/document.xml' : /\.pptx$/i.test(file) ? 'ppt/slides/slide*.xml' : null; if (!part) return res(null);
  execFile('unzip', ['-p', file, part], { timeout: 10000, maxBuffer: 16 << 20 }, (e, out) => res(e && !out ? null : String(out).replace(/<\/(w:p|a:p)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim() || null));
});
async function snap(cwd) { const head = (await git(cwd, ['rev-parse', 'HEAD']))?.trim(); return head ? { base: (await git(cwd, ['stash', 'create']))?.trim() || head } : { since: Date.now() }; }
async function changes(cwd, s) {
  if (s?.base) {
    const stat = (await git(cwd, ['diff', '--stat', s.base])) || '', fresh = ((await git(cwd, ['status', '--porcelain'])) || '').split('\n').filter((l) => l.startsWith('??')).map((l) => l.slice(3));
    const n = (re) => Number(re.exec(stat)?.[1] || 0), files = n(/(\d+) files? changed/) + fresh.length, list = [...((await git(cwd, ['diff', '--name-only', s.base])) || '').split('\n').filter(Boolean), ...fresh].slice(0, 30);
    // a new file is in no diff: its own text (small text files only), so a reviewer without the folder still sees it
    const made = await Promise.all(fresh.slice(0, 20).map(async (f) => { try { const p = path.join(cwd, f), st = fs.statSync(p); if (!st.isFile()) return [f, null]; const doc = await docText(p); if (doc) return [f, doc, true]; if (st.size > 200000) return [f, null]; const t = fs.readFileSync(p, 'utf8'); return [f, t.includes('\0') ? null : t]; } catch { return [f, null]; } }));
    const lines = made.reduce((a, [, t, doc]) => a + (t && !doc ? t.split('\n').filter((l, i, all) => i < all.length - 1 || l).length : 0), 0);
    return { files, list, add: n(/(\d+) insertions?\(\+\)/) + lines, del: n(/(\d+) deletions?\(-\)/), stat: clip([stat.trim(), ...fresh.map((f) => ` ${f} (새 파일)`)].filter(Boolean).join('\n'), 4000),
      text: clip((await git(cwd, ['diff', s.base])) || '', 60000) + made.map(([f, t, doc]) => `\n--- 새 파일 ${f}${doc ? ' (문서의 글만)' : ''}\n${t == null ? '(내용 생략 — 폴더에서 직접 읽어 확인하세요)' : clip(t, 8000)}`).join('') };
  }
  const out = [], walk = (d, depth) => { if (depth > 5 || out.length >= 200) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const f = path.join(d, e.name); if (e.isDirectory()) walk(f, depth + 1); else if (fs.statSync(f).mtimeMs >= (s?.since || 0)) out.push(path.relative(cwd, f)); } };
  try { walk(cwd, 0); } catch { /* unreadable: nothing to list */ }
  return { files: out.length, list: out.slice(0, 30), add: 0, del: 0, stat: out.join('\n'), text: out.length ? `바뀐 파일: ${out.join(', ')}` : '' };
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
async function turn(l, i, o = {}) { // o: { blind } · { mode: build | review | judge, diff }
  const room = l.room, p = room.team[i], t0 = Date.now();
  l.speaking = [...(l.speaking || []), i]; tell(room);
  let m;
  try { m = { who: i, text: await ask(room, p, o, deps, l.ac.signal), at: Date.now(), ms: Date.now() - t0 }; if (o.mode === 'build') { const c = await changes(room.cwd, room.snap); l.diff = c.text; m.diff = { files: c.files, add: c.add, del: c.del, stat: c.stat, list: c.list }; } } catch (e) { m = { who: i, error: l.ac.signal.aborted ? '멈췄습니다' : clip(String(e.message || e).replace(/^Claude Code returned an error result: /, ''), 400), at: Date.now() }; l.out.add(i); } // out: not asked again this time (no login, no such model)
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
      if (first) await Promise.all(can.map((i) => turn(l, i, { blind: true }))); else for (const i of can) { if (l.ac.signal.aborted) break; await turn(l, i); }
      if (l.ac.signal.aborted || !can.length) break; // nobody left to hear from
      const last = pm >= 0 && !l.out.has(pm) ? await turn(l, pm) : null;
      room.round = (room.round || 0) + 1;
      if (!last?.text || isWrap(last.text)) break; // no PM (or it could not answer): one round, then the user says when to go on
    }
  } finally {
    live.delete(room.id);
    // someone may edit and the talk has stopped (wrapped up or out of rounds): the user says whether to build. Nothing is edited before that
    room.state = l.ac.signal.aborted ? 'idle' : room.team.some((p) => p.write) ? 'gate' : isWrap(room.msgs.at(-1)?.text) ? 'done' : 'idle'; save(room); tell(room);
  }
}
// 구현 :: the writers build one after another, in the team's order (작성자, then whoever lays it out) — never two at once; the 검토자 read
// what changed, the PM sends it back or wraps up
async function make(room) {
  if (live.has(room.id)) return;
  const l = { room, ac: new AbortController(), speaking: [], out: new Set() }; live.set(room.id, l);
  const ws = room.team.map((_, i) => i).filter((i) => room.team[i].write), pm = room.team.findIndex((p) => p.role === 'pm');
  const qa = room.team.map((_, i) => i).filter((i) => !ws.includes(i) && i !== pm && room.team[i].role === 'qa');
  try {
    room.phase = 'build'; room.snap ||= await snap(room.cwd);
    for (let n = 0; n < room.max && !l.ac.signal.aborted; n++) {
      let built = null;
      for (const w of ws) { if (l.ac.signal.aborted || l.out.has(w)) continue; const m = await turn(l, w, { mode: 'build' }); if (m.text) built = m; }
      if (!built || l.ac.signal.aborted) break;
      for (const i of qa) { if (l.ac.signal.aborted || l.out.has(i)) break; await turn(l, i, { mode: 'review', diff: l.diff }); }
      const last = pm >= 0 && !l.out.has(pm) && !l.ac.signal.aborted ? await turn(l, pm, { mode: 'judge', diff: l.diff }) : null;
      room.round = (room.round || 0) + 1;
      if (!last?.text || isWrap(last.text)) break;
    }
  } finally {
    live.delete(room.id);
    room.state = !l.ac.signal.aborted && isWrap(room.msgs.at(-1)?.text) ? 'done' : 'idle'; save(room); tell(room);
  }
}
const go = (room) => (room.phase === 'build' ? make(room) : talk(room)).catch(() => {});
// 「시작」 on the question after the talk: from here the writer may edit the folder
function build(id) { const room = get(id); if (!room || live.has(id) || !room.cwd || !room.team.some((p) => p.write)) return false; room.phase = 'build'; save(room); go(room); return true; }
function start({ topic, cwd, team, max }) {
  topic = String(topic || '').trim(); if (!topic) throw new Error('주제가 필요합니다');
  team = (Array.isArray(team) ? team : []).slice(0, 6).map((p) => ({ role: ROLES[p.role] ? p.role : 'free', cli: CLIS[p.cli] ? p.cli : 'claude', model: String(p.model || '').replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 60), write: !!p.write }));
  if (team.length < 2) throw new Error('참가자가 둘 이상 필요합니다');
  if (cwd && !(path.isAbsolute(cwd) && fs.existsSync(cwd))) throw new Error('폴더를 찾지 못했습니다');
  // who may edit: never agy (it has no way to be held to a folder), and only in a folder of its own — not the home folder or a disk's root.
  // Several may: they take turns in the team's order (make), never at once
  const safe = !!cwd && ![os.homedir(), path.parse(path.resolve(cwd)).root].includes(path.resolve(cwd));
  for (const p of team) p.write = safe && p.write && p.cli !== 'agy';
  const room = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), title: topic.split('\n')[0].slice(0, 40), topic, cwd: cwd || '', team, max: Math.min(6, Math.max(1, Number(max) || 3)), round: 0, state: 'idle', phase: 'talk', at: Date.now(), msgs: [{ who: 'user', text: topic, at: Date.now() }] };
  save(room); go(room);
  return room.id;
}
// the user speaks: it joins the talk; a room that had stopped goes on from there
function say(id, text) {
  const room = get(id); text = String(text || '').trim(); if (!room || !text) return false;
  room.msgs.push({ who: 'user', text, at: Date.now() }); save(room); tell(room);
  if (!live.has(id)) go(room); // while building: what the user says goes to the writer
  return true;
}
function more(id) { const room = get(id); if (room && !live.has(id)) go(room); return !!room; }
function stop(id) { live.get(id)?.ac.abort(); return true; }
function remove(id) { stop(id); live.delete(id); fs.rmSync(fileOf(id), { force: true }); return true; }
const view = (id) => { const r = get(id); return r && { ...r, state: live.has(id) ? 'running' : r.state, speaking: live.get(id)?.speaking || [] }; };
// a file a build made, opened with its own app: only one inside the room's folder
function fileOfRoom(id, rel) { const room = get(id), f = room?.cwd && path.resolve(room.cwd, String(rel || '')); return f && f.startsWith(path.resolve(room.cwd) + path.sep) && fs.existsSync(f) ? f : null; }
function init(userData, d, send) { dir = path.join(userData, 'rooms'); deps = d; emit = send; }
module.exports = { ROLES, CLIS, init, list, get, view, start, say, more, build, stop, remove, changes, snap, docSkills, fileOfRoom, system, prompt, isWrap, nameOf, ask };
