'use strict';
// 예약 :: 정해 둔 시각에 이 PC 에서 Claude 백그라운드 세션을 시작하고 (data.newSession) 끝까지 지켜본다. 앱이 켜져 있을 때만 돈다 —
// 놓친 것은 다시 켰을 때 한 번만. 한 번의 실행 = 세션 하나 (runs, 최신이 앞): 화면은 renderer/sched.js, 시각 계산은 renderer/schedwhen.js.
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process');
const { swNext, swAt } = require('./renderer/schedwhen');
const MAX_MIN = 30, MAX_FAILS = 3, KEEP = 30, IDLE_STOP = 5 * 60000;
const READ = { permissionMode: 'dontAsk', tools: 'Read,Grep,Glob,WebSearch', allowedTools: 'WebSearch', strictMcp: true }; // 읽고 보고만: 고치거나 실행할 도구 자체가 없다
const EDIT = { permissionMode: 'acceptEdits' }; // 폴더 안의 파일 수정만 묻지 않는다
const KINDS = ['once', 'daily', 'weekdays', 'weekly', 'monthly'];

// what the window or CCMy asks for → { s } | { error }
function check(x, now = Date.now()) {
  const t = (v, n) => String(v ?? '').trim().slice(0, n), w = x?.when || {}, int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
  const s = { name: t(x?.name, 60), task: t(x?.task, 20000), cwd: t(x?.cwd, 1000).replace(/^~(?=$|[\\/])/, os.homedir()), model: t(x?.model, 80), perm: x?.perm === 'edit' ? 'edit' : 'read', limit: int(x?.limit, 10, 100) ? x.limit : 80 };
  if (!s.task) return { error: '할 일을 적어 주세요.' };
  if (!s.name) return { error: '이름을 적어 주세요.' };
  if (s.name.startsWith('-') || s.model.startsWith('-')) return { error: '이름과 모델은 - 로 시작할 수 없습니다.' };
  let dir = false; try { dir = path.isAbsolute(s.cwd) && fs.statSync(s.cwd).isDirectory(); } catch { /* none */ }
  if (!dir) return { error: '그 폴더가 없습니다. 있는 폴더의 전체 경로를 적어 주세요.' };
  if (!KINDS.includes(w.kind) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(w.time || '')) return { error: '언제 할지 정해 주세요.' };
  s.when = { kind: w.kind, time: w.time };
  if (w.kind === 'once') { if (!/^\d{4}-\d\d-\d\d$/.test(w.date || '')) return { error: '날짜를 정해 주세요.' }; s.when.date = w.date; }
  if (w.kind === 'weekly') { if (!int(w.dow, 0, 6)) return { error: '요일을 정해 주세요.' }; s.when.dow = w.dow; }
  if (w.kind === 'monthly') { if (!int(w.day, 1, 31)) return { error: '며칠에 할지 정해 주세요.' }; s.when.day = w.day; }
  if (!swNext(s.when, now)) return { error: `이미 지난 시각입니다 (지금은 ${swAt(now, now)}).` };
  return { s };
}

// 읽기만 하는 세션은 명령을 못 쓰므로 git 상태를 붙여 준다
const git = (cwd) => {
  const run = (...a) => new Promise((ok) => execFile('git', ['--no-optional-locks', '-C', cwd, ...a], { timeout: 8000, windowsHide: true, maxBuffer: 4e6 }, (e, o) => ok(e ? '' : String(o).trim())));
  return Promise.all([run('status', '-sb'), run('log', '--since=8 days ago', '-n', '40', '--date=format:%m/%d %H:%M', '--format=%h %ad %an :: %s', '--stat=100')]).then(([st, log]) => (st ? `\n\n[git 상태 :: CCM 이 붙임]\n${st.slice(0, 3000)}\n\n[최근 8일의 커밋]\n${log.slice(0, 9000) || '(없음)'}` : ''));
};
const NOTE = { read: '파일을 고치거나 명령을 실행할 수 없는 세션이다. 읽은 것만으로 보고한다.', edit: '이 폴더 밖은 고치지 않는다. 커밋 · 푸시 · 삭제는 할 일에 적혀 있을 때만 한다.' };
const promptOf = (s, extra) => `${s.task}\n\n[예약 실행 :: CCM 이 붙임. 사용자가 지금 화면을 보고 있지 않다]\n- ${NOTE[s.perm]}\n- 되도록 묻지 말고 끝까지 하고, 사용자만 정할 수 있는 것이 있을 때만 질문으로 끝낸다.\n- 마지막에 결과를 짧게 정리한다.${extra}`;

// deps: { file, data: { newSession, agentAction, listSessions, usage }, isOpen(sessionId), changed(), alert({ name, text, sessionId }), auto (false: only 지금 실행) }
function create(deps) {
  const now = deps.now || Date.now;
  let db = { list: [], ids: [] }, busy = false; // ids: every session a schedule started (kept out of the session list)
  try { const d = JSON.parse(fs.readFileSync(deps.file, 'utf8')); if (Array.isArray(d.list)) db = { list: d.list, ids: d.ids || [] }; } catch { /* none yet */ }
  const save = () => { fs.writeFileSync(deps.file + '.tmp', JSON.stringify(db), { mode: 0o600 }); fs.renameSync(deps.file + '.tmp', deps.file); deps.changed(); };
  const get = (id) => db.list.find((s) => s.id === id);
  const record = (s, r) => { s.runs = [r, ...(s.runs || [])].slice(0, KEEP); return r; };
  const failed = (s, r, note) => {
    Object.assign(r, { state: 'fail', end: now(), note }); s.fails = (s.fails || 0) + 1;
    if (s.fails >= MAX_FAILS && s.on) { s.on = false; s.next = null; s.why = `${MAX_FAILS}번 연속 실패해 멈춤`; }
    deps.alert({ name: s.name, sessionId: r.sessionId, text: s.why ? `${note}\n${s.why}. 고친 뒤 다시 켜 주세요.` : note });
  };
  async function start(s) {
    const old = (s.runs || []).find((r) => r.state === 'wait');
    const r = record(s, { at: now(), since: now(), state: 'run' }), d = new Date(now()); save();
    if (old) { await deps.data.agentAction('stop', old.id).catch(() => {}); old.state = 'left'; } // its question went unanswered until the next run
    try {
      const out = await deps.data.newSession({ cwd: s.cwd, name: `${s.name} ${d.getMonth() + 1}/${d.getDate()}`, model: s.model, prompt: promptOf(s, s.perm === 'read' ? await git(s.cwd) : ''), ...(s.perm === 'read' ? READ : EDIT) });
      if (!out.ok || !out.id) failed(s, r, out.untrusted ? 'Claude Code 가 아직 신뢰하지 않는 폴더입니다. 그 폴더로 새 세션을 한 번 열어 신뢰를 확인해 주세요.' : `시작하지 못했습니다 :: ${String(out.output || '').slice(0, 200)}`);
      else { r.id = out.id; db.ids = [...db.ids, out.id].slice(-3000); }
    } catch (e) { failed(s, r, `시작하지 못했습니다 :: ${String(e?.message || e).slice(0, 200)}`); }
    save(); return r;
  }
  const active = (s) => (s.runs || []).some((r) => r.state === 'run' || (r.state === 'wait' && s.perm === 'edit')); // 고치는 세션이 답을 기다리면 겹치지 않게
  async function due(s) {
    const skip = async () => { if (active(s)) return '앞 실행이 아직 끝나지 않았습니다'; const u = await deps.data.usage().catch(() => null); return s.limit < 100 && Math.max(u?.fiveHour?.pct || 0, u?.sevenDay?.pct || 0) >= s.limit ? `사용량이 ${s.limit}% 를 넘었습니다` : ''; };
    const why = await skip(), once = s.when.kind === 'once';
    s.next = swNext(s.when, now());
    if (why) {
      if (once) s.next = now() + 30 * 60000; // 한 번뿐인 일은 잃지 않게 30분 뒤 다시
      if (s.runs?.[0]?.state === 'skip' && s.runs[0].note === why) s.runs.shift();
      record(s, { at: now(), end: now(), state: 'skip', note: why }); return save();
    }
    if (once) s.on = false;
    await start(s);
  }
  async function watch(s, r, x) {
    if (!x) { if (now() - r.at > 120000) { failed(s, r, '세션을 찾지 못했습니다'); return true; } return false; }
    const note = String(x.job?.needs || x.job?.detail || x.lastReply || '').replace(/\s+/g, ' ').trim().slice(0, 200), was = r.state;
    r.sessionId = x.sessionId;
    if (x.state === 'blocked') { if (was === 'wait' && r.note === note) return false; Object.assign(r, { state: 'wait', note: note || '답을 기다립니다' }); return true; }
    if (x.state === 'done') {
      if (/^API Error/.test(x.lastReply || '')) failed(s, r, x.lastReply.slice(0, 200));
      else { Object.assign(r, { state: 'ok', end: now(), note: note || '끝났습니다' }); s.fails = 0; }
      return true;
    }
    if (x.state === 'failed') { failed(s, r, note || '세션이 오류로 끝났습니다'); return true; }
    if (x.state === 'stopped' || (!x.live && now() - r.at > 120000)) { Object.assign(r, { state: 'left', end: now(), note: '끝나기 전에 세션이 멈췄습니다' }); return true; }
    if (was === 'wait') { Object.assign(r, { state: 'run', since: now(), note: '' }); return true; }
    if (now() - r.since > MAX_MIN * 60000) { await deps.data.agentAction('stop', r.id).catch(() => {}); failed(s, r, `${MAX_MIN}분을 넘겨 멈췄습니다`); return true; }
    return false;
  }
  async function tick() {
    if (busy) return; busy = true;
    try {
      const open = db.list.flatMap((s) => (s.runs || []).filter((r) => r.id && (r.state === 'run' || r.state === 'wait')).map((r) => [s, r]));
      if (open.length) { const all = await deps.data.listSessions(); let any = false; for (const [s, r] of open) any = await watch(s, r, all.find((x) => x.short === r.id && !x.machine)) || any; if (any) save(); }
      for (const s of db.list) for (const r of s.runs || []) if (r.state === 'ok' && !r.closed && now() - r.end > IDLE_STOP) { // 끝난 세션의 프로세스를 남기지 않는다 (탭으로 열어 두었으면 사용자의 것)
        r.closed = true; if (!await deps.isOpen(r.sessionId)) await deps.data.agentAction('stop', r.id).catch(() => {}); save();
      }
      if (deps.auto !== false) for (const s of [...db.list]) if (s.on && s.next && s.next <= now()) await due(s);
    } finally { busy = false; }
  }
  // a run cut off before its session was known (the app quit in between) can never end by itself
  for (const s of db.list) for (const r of s.runs || []) if (r.state === 'run' && !r.id) Object.assign(r, { state: 'left', end: r.at, note: '시작하는 중에 앱이 꺼졌습니다' });
  return {
    tick, list: () => db.list, ids: () => new Map(db.list.flatMap((s) => (s.runs || []).map((r) => [r.id, s.name]))), started: () => db.ids,
    save(x) {
      const c = check(x, now()); if (c.error) return c;
      let s = x.id && get(x.id); if (x.id && !s) return { error: '그 예약이 없습니다. 이미 지웠을 수 있습니다.' };
      if (!s) db.list.push(s = { id: require('crypto').randomUUID(), created: now(), runs: [] });
      Object.assign(s, c.s, { on: x.on !== false, fails: 0, why: '' }); s.next = s.on ? swNext(s.when, now()) : null; save(); return { ok: true, id: s.id };
    },
    set(id, on) { const s = get(id); if (!s) return { error: '그 예약이 없습니다.' }; const n = on ? swNext(s.when, now()) : null; if (on && !n) return { error: '이미 지난 시각입니다. 고치기에서 날짜를 바꿔 주세요.' }; Object.assign(s, { on: !!on, next: n, fails: 0, why: '' }); save(); return { ok: true }; },
    remove(id) { db.list = db.list.filter((s) => s.id !== id); save(); return { ok: true }; },
    async run(id) { const s = get(id); if (!s) return { error: '그 예약이 없습니다.' }; if (active(s)) return { error: '앞 실행이 아직 끝나지 않았습니다.' }; const r = await start(s); return r.state === 'fail' ? { error: r.note } : { ok: true }; },
  };
}
module.exports = { check, create, promptOf };
