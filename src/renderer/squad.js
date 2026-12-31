'use strict';
// 편대 · 작업 무대 :: 세션이 ccm-send new 로 맡긴 하위 세션들을 그 세션 화면에서 보여 준다 (탭 줄의 가족은 app.js tabFamilies).
// 편대 = 세션 화면 위쪽의 카드 줄 — 상태 · 하는 일 · 마지막으로 오간 말 · 답하기. 작업 무대 = 편대의 ⤢ 로 여는 화면 — 하위 세션마다
// 한 줄, 역할 캐릭터가 지시 → 작업 → 질문 → 회신 자리를 옮겨 다니고, 오가는 말이 편지로 지나간다. 오간 말은 main.js sendFromSession 이 'ccm:msg' 로 알린다 (이 창이 켜진 뒤의 것)
const SQ = { msgs: [], fold: localStorage.getItem('squadFold') === '1', key: '', map: null };
const kidsOf = (id) => S.sessions.filter((x) => x.madeBy && x.madeById === id && x.sessionId !== id).sort((a, b) => (a.madeAt || 0) - (b.madeAt || 0));
const sqState = (x) => { const a = activity(x); return a === 'blocked' ? 'need' : a === 'working' ? 'work' : fresh(x) ? 'done' : x.live ? 'idle' : 'off'; };
const SQ_SAY = { need: '입력 대기', work: '작업 중', done: '완료', idle: '쉬는 중', off: '꺼짐' };
const sqCli = (x) => AGENTS[cliKey(x)].name;
const sqLogo = (cli) => agentIcon(AGENTS[cli] ? cli : Object.keys(AGENTS).find((k) => AGENTS[k].name === cli) || 'claude'); // by id or name :: the 새 세션 「누구로」 card icons
const sqAct = (x, st) => {
  const d = x.job?.detail || x.lastPrompt || x.job?.intent || '';
  return String(st === 'need' ? `? ${x.job?.needs || d || '답을 기다립니다'}` : st === 'work' ? `▸ ${d || '작업 중'}` : st === 'done' ? `✓ ${d || '끝났습니다'}`
    : st === 'idle' ? d || '다음 지시를 기다립니다' : '꺼져 있음').replace(/\s+/g, ' ');
};
const sqLast = (p, x) => SQ.msgs.findLast((m) => (m.from === x.sessionId && m.to === p) || (m.from === p && m.to === x.sessionId));
const sqGlyph = (st, cli) => el('img', { class: `logo${['done', 'idle', 'off'].includes(st) ? ' flat' : ''}`, src: sqLogo(cli), alt: '' }); // 완료 · 쉼 · 꺼짐: the logo stays, its colour goes

api.onCcmMsg((m) => {
  if (!m?.from || !m.to) return;
  SQ.msgs.push(m); if (SQ.msgs.length > 300) SQ.msgs.shift();
  renderSquad(); mapPulse(m); mapLog();
});

// the strip over the session's 터미널 · 대화 · 통계 (app.js renderDetail makes #squad; loadSessions calls this on every refresh)
function renderSquad(force) {
  const box = $('#squad'); if (!box) return;
  const s = S.view === 'sessions' ? cur() : null;
  // 하위 세션을 보고 있어도 맡긴 세션의 편대를 그대로 둔다: 카드를 누르면 아래 화면만 그 세션으로 바뀐다 (12/20)
  const up = s && !kidsOf(s.sessionId).length && s.madeBy ? S.sessions.find((x) => x.sessionId === s.madeById) : null;
  const p = up || s, kids = p ? kidsOf(p.sessionId) : [];
  const rows = kids.map((x) => { const st = sqState(x); return [x, st, sqAct(x, st), sqLast(p.sessionId, x)]; });
  const key = JSON.stringify([p?.sessionId, S.sel, SQ.fold, rows.map(([x, st, act, m]) => [x.sessionId, x.name, x.lastModel, st, act, m?.at, fmtAgo(x.lastActivity)])]);
  drawMap(); planBtnSync();
  if (key === SQ.key && !force) return; // unchanged: the cards keep running their animations
  SQ.key = key; box.hidden = !kids.length;
  if (!kids.length) return box.replaceChildren();
  const n = (st) => rows.filter((r) => r[1] === st).length;
  const sum = () => { const c = [['work', '작업'], ['need', '입력'], ['done', '완료']].filter(([k]) => n(k)); return c.length ? el('span', { class: 'sq-sum' }, ...c.map(([k, w]) => el('span', { class: k, text: `${w} ${n(k)}` }))) : null; };
  const tools = el('div', { class: 'sq-tools' },
    el('button', { class: 'sq-b', text: '⤢', 'data-tip': '작업 무대로 크게 보기 — 하위 세션마다 어디까지 왔는지, 오가는 말', onclick: () => openSquadMap(p.sessionId) }),
    el('button', { class: 'sq-b', text: SQ.fold ? '▾' : '▴', 'data-tip': SQ.fold ? '카드 펼치기' : '카드 접기 (한 줄로)', onclick: () => { SQ.fold = !SQ.fold; localStorage.setItem('squadFold', SQ.fold ? '1' : '0'); renderSquad(true); } }));
  const off = rows.filter((r) => r[1] === 'off').map((r) => r[0]);
  if (off.length > 1) tools.append(el('button', { class: 'sq-b', 'aria-label': `꺼진 하위 세션 ${off.length}개 정리`, 'data-tip': `꺼진 하위 세션 ${off.length}개를 한 번에 보관하거나 삭제`, onclick: (e) => sqTidy(e, off) }, svgIcon(ICON.trash)));
  const back = up ? el('button', { class: 'sq-up', text: '↩ 맡긴 세션', 'data-tip': `${p.name} — 아래 화면을 맡긴 세션으로`, onclick: () => openSession(p.sessionId) }) : null;
  box.className = SQ.fold ? 'fold' : '';
  if (SQ.fold) return box.replaceChildren(el('b', { class: 'sq-n', text: `하위 세션 ${kids.length}` }), sum(), back,
    el('span', { class: 'sq-dots' }, ...rows.map(([x, st]) => el('i', { class: st + (x.sessionId === S.sel ? ' on' : ''), 'data-tip': `${x.name} — ${SQ_SAY[st]} · 누르면 아래 화면이 이 세션으로`, onclick: () => openSession(x.sessionId) }))), tools);
  box.replaceChildren(
    el('div', { class: 'sq-lead' }, el('b', { text: String(kids.length) }), el('span', { class: 'sq-what', text: '하위 세션' }), sum(), back, tools),
    el('div', { class: 'sq-cards' }, ...rows.map(([x, st, act, m]) => sqCard(x, st, act, m))));
}
function sqCard(x, st, act, m) {
  const go = () => openSession(x.sessionId), cli = sqCli(x), model = modelLabel(x.lastModel || ''); // of its last answer: none before the first
  return el('div', { class: `sq-card ${st}${x.sessionId === S.sel ? ' on' : ''}`, onclick: go, oncontextmenu: (e) => showCtx(e, x), 'data-tip': `${x.name} — ${SQ_SAY[st]}\n${model ? `모델 ${model}\n` : ''}${shortPath(x.cwd)}\n누르면 아래 화면이 이 세션으로 (편대는 그대로) · 오른쪽 클릭: 보관 · 삭제 · 단독 세션으로 분리` },
    el('div', { class: `sq-av ${st}` }, st === 'work' ? el('i', { class: 'orb' }) : null, sqGlyph(st, cli), st === 'need' ? el('b', { class: 'q', text: '?' }) : null),
    el('div', { class: 'sq-meta' },
      el('div', { class: 't' }, el('span', { class: 'nm', text: x.name }), el('span', { class: `pbadge ${cli.toLowerCase()}`, text: cli }), model ? el('span', { class: 'md', text: model }) : null, el('span', { class: 'age', text: fmtAgo(x.lastActivity) })),
      el('div', { class: 'act', text: act }),
      m ? el('div', { class: 'last' }, el('i', { text: m.from === x.sessionId ? '↩' : '→' }), String(m.text).replace(/\s+/g, ' ')) : null),
    st === 'need' ? el('button', { class: 'sq-go need', text: '답하기', onclick: (e) => { e.stopPropagation(); go(); } })
      : st === 'done' ? el('button', { class: 'sq-go ok', text: '결과', onclick: (e) => { e.stopPropagation(); go(); } })
      : el('button', { class: 'sq-b sq-del', hidden: st === 'work' ? '' : null, 'aria-label': `${x.name} 정리`, 'data-tip': '보관 또는 삭제', onclick: (e) => sqTidy(e, [x]) }, svgIcon(ICON.trash)));
}
// 다 쓴 하위 세션 정리 (카드의 휴지통 · 편대의 「꺼진 것 모두」): 보관 = 기록은 두고 목록에서만, 삭제 = 세션과 대화 기록까지
function sqTidy(e, list) {
  e.stopPropagation(); hideTip();
  const r = e.currentTarget.getBoundingClientRect(); // under the button, also when pressed from the keyboard
  const many = list.length > 1, one = list[0];
  const run = async (fn) => {
    const fail = [];
    for (const x of list) { const s = S.sessions.find((y) => y.sessionId === x.sessionId); if (!s || (many && s.live)) continue; try { await fn(s); } catch (err) { fail.push(`${x.name}: ${String(err.message).replace(/^.*?Error: /, '')}`); } } // woken since the click: left alone
    await loadSessions(); if (fail.length) alert(fail.join('\n'));
  };
  showMenu({ clientX: r.left, clientY: r.bottom + 4 }, [
    el('div', { class: 'hd' }, el('b', { text: many ? `꺼진 하위 세션 ${list.length}개` : one.name })), ctxSep(),
    ctxItem(ICON.box, many ? '모두 보관' : '보관', () => run((s) => api.ccmsendArchive(s.sessionId)), '목록에서만 뺌 · 기록은 유지'),
    foreign(one) && !many && one.live ? null : ctxItem(ICON.trash, many ? '모두 삭제…' : '삭제…', async () => {
      if (!many) return deleteFlow(one, { purge: one.kind === 'background' });
      if (await askConfirm(`꺼진 하위 세션 ${list.length}개와 그 대화 기록을 모두 영구 삭제할까요?\n되돌릴 수 없습니다.\n\n${list.map((x) => `· ${x.name}`).join('\n')}`, { title: '하위 세션 삭제', ok: '삭제' })) run(async (s) => { await purgeSession(s); closeTab(s.sessionId); });
    }, '세션 + 대화 기록', 'danger'),
  ]);
}

// ---- 작업 무대: in front of the window (Esc · 바깥 · × closes; a session's lane opens it). Drawn only while open; a lane is
// kept and changed in place, so its character walks (a CSS transform) to the place its new state has ----
const STAGE = ['지시', '작업', '질문', '회신'], STAGE_X = [8, 31, 57, 84]; // % of the floor
const stageAt = (st) => ({ work: 1, need: 2, done: 3 }[st] ?? 0);
// 12 × 16 pixel characters, one per 편성표 role (hair, shirt, what they wear); a session without a role has its CLI's shirt
const GUYS = { 구현: ['#c65a2e', '#6b4fb3', 'phones'], 테스트: ['#3b2c25', '#e8edf2', 'goggles'], 검토: ['#7a5b3a', '#2f6f8f', 'glasses'], 조사: ['#4a3a2a', '#8a7a3c', 'hat'], 문서: ['#2a2a33', '#b0485e', 'beret'],
  Claude: ['#5a4030', '#d97757'], Codex: ['#2f2f36', '#7f8b99'], agy: ['#4a3a2a', '#4285f4'] };
const guyOf = (who) => GUYS[who] || ['#2a2a33', Object.values(AGENTS).find((a) => a.name === who)?.color || '#7f8b99']; // 연결한 AI :: 그 꾸러미의 색 셔츠
const WEAR = { // [x, y, w, h, colour]
  phones: [[3, 0, 6, 1, '#20242e'], [1, 3, 1, 3, '#4cc9d6'], [10, 3, 1, 3, '#4cc9d6']],
  goggles: [[2, 4, 8, 1, '#4cc9d6'], [4, 4, 1, 1, '#0d3a40'], [7, 4, 1, 1, '#0d3a40'], [5, 7, 2, 5, '#c5cdd6']],
  glasses: [[3, 4, 6, 1, '#15171c'], [4, 4, 1, 1, '#fff'], [7, 4, 1, 1, '#fff']],
  hat: [[3, 0, 6, 2, '#b08a4a'], [1, 2, 10, 1, '#8f6d36']],
  beret: [[2, 0, 7, 2, '#d9774f'], [8, 1, 3, 1, '#d9774f']] };
const BODY = ['...HHHHHH', '..HHHHHHHH', '..HSSSSSSH', '..SSESSESS', '..SSSSSSSS', '...SSSSSS', '..CCCCCCCC', '.CCCCCCCCCC', '.CCCCCCCCCC', '.SCCCCCCCCS', '..CCCCCCCC', '..PPPPPPPP', '..PPP..PPP', '..PPP..PPP', '..BBB..BBB'];
const PROPS = [ // 16 × 13: the inbox, the desk, the question sign, the letter box
  [[2, 3, 10, 10, '#4a5263'], [3, 5, 8, 1, '#7d8799'], [3, 8, 8, 1, '#7d8799'], [4, 10, 6, 2, '#0d0f14']],
  [[0, 7, 15, 2, '#6b5226'], [1, 9, 2, 4, '#4a3a1e'], [12, 9, 2, 4, '#4a3a1e'], [4, 1, 9, 6, '#2b303b'], [5, 2, 7, 4, '#4cc9d6'], [6, 3, 4, 1, '#0d3a40']],
  [[6, 6, 2, 7, '#6e6240'], [2, 0, 10, 7, '#e0b341'], [6, 1, 3, 1, '#3b2f0c'], [8, 2, 1, 1, '#3b2f0c'], [7, 3, 1, 1, '#3b2f0c'], [7, 5, 1, 1, '#3b2f0c']],
  [[2, 3, 11, 10, '#2f6b4b'], [3, 5, 9, 2, '#1c4630'], [2, 2, 11, 1, '#4caf7d']]];
const pix = new Map(); // key → a CSS url(), drawn once
function pixels(key, w, h, draw) {
  if (!pix.has(key)) {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d');
    draw((x, y, pw, ph, color) => { g.fillStyle = color; g.fillRect(x, y, pw, ph); }, (...r) => g.clearRect(...r));
    pix.set(key, `url(${c.toDataURL()})`);
  }
  return pix.get(key);
}
const propPix = (i) => pixels(`prop${i}`, 16, 13, (put) => PROPS[i].forEach((r) => put(...r)));
const guyPix = (who) => pixels(who, 36, 16, (put, clear) => { // three frames: standing · a step (also the hands at work) · a hand up
  const [hair, shirt, wear] = guyOf(who), skin = '#f0c39b', C = { H: hair, S: skin, E: '#1c1c22', C: shirt, P: '#4a5670', B: '#23262e' };
  for (let f = 0; f < 3; f++) {
    const at = f * 12;
    BODY.forEach((row, y) => [...row].forEach((ch, x) => { if (C[ch]) put(at + x, y + 1, 1, 1, C[ch]); }));
    if (f === 1) { put(at + 1, 10, 1, 1, shirt); put(at + 10, 10, 1, 1, shirt); put(at + 1, 9, 1, 1, skin); put(at + 10, 9, 1, 1, skin); clear(at + 2, 15, 3, 1); put(at + 2, 14, 3, 1, C.B); }
    if (f === 2) { clear(at + 10, 8, 2, 3); put(at + 10, 3, 1, 6, shirt); put(at + 10, 1, 1, 2, skin); }
    for (const [x, y, w, h, c] of WEAR[wear] || []) put(at + x, y, w, h, c);
  }
});
function openSquadMap(pid) {
  closeSquadMap();
  const wrap = el('div', { id: 'sqmap', onclick: (e) => { if (e.target === wrap) closeSquadMap(); } }, el('div', { class: 'sqm-card' }));
  document.body.append(wrap);
  SQ.map = { pid, wrap, key: '', ids: [] };
  drawMap();
  for (const m of SQ.msgs.filter((x) => Date.now() - x.at < 8000)) mapPulse(m); // what was said just now still crosses
}
function closeSquadMap() { SQ.map?.wrap.remove(); SQ.map = null; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && SQ.map) { e.preventDefault(); e.stopPropagation(); closeSquadMap(); } }, true);
function stageLane(x) {
  const who = GUYS[x.role] ? x.role : sqCli(x);
  const guy = el('i', { class: 'guy' }); guy.style.backgroundImage = guyPix(who);
  const floor = el('div', { class: 'floor' }, ...STAGE_X.map((at, i) => { const p = el('i', { class: 'prop' }); p.style.left = `${at}%`; p.style.backgroundImage = propPix(i); return p; }), guy, el('span', { class: 'say' }));
  return el('button', { class: 'lane', 'data-id': x.sessionId, onclick: () => { closeSquadMap(); openSession(x.sessionId); } },
    el('span', { class: 'who' }, el('img', { src: sqLogo(sqCli(x)), alt: '' }), el('span', {}, el('b'), el('em'))), floor);
}
function drawMap() {
  const M = SQ.map; if (!M) return;
  const p = S.sessions.find((x) => x.sessionId === M.pid), kids = p ? kidsOf(p.sessionId) : [];
  if (!kids.length) return closeSquadMap();
  const rows = kids.map((x) => {
    const st = sqState(x), since = st === 'work' && workingSince.get(x.sessionId), min = since ? Math.floor((Date.now() - since) / 60000) : 0;
    return [x, st, sqAct(x, st).replace(/^[?▸✓] /, '') + (min ? ` · ${min < 60 ? '' : `${Math.floor(min / 60)}시간 `}${min % 60}분` : ''), [x.role, modelLabel(x.lastModel || '') || sqCli(x)].filter(Boolean).join(' · ')];
  });
  const key = JSON.stringify([p.name, rows.map(([x, ...r]) => [x.sessionId, x.name, ...r])]);
  if (key === M.key) return;
  M.key = key;
  const ids = kids.map((x) => x.sessionId), n = (st) => rows.filter((r) => r[1] === st).length;
  if (ids.join() !== M.ids.join()) { // the first drawing, a session more or less
    M.ids = ids;
    M.wrap.firstChild.replaceChildren(el('div', { class: 'sqm-hd' }),
      el('div', { class: 'stage' }, el('div', { class: 'heads' }, el('span', { class: 'who', text: '하위 세션' }), el('div', {}, ...STAGE.map((t, i) => { const h = el('span', { text: t }); h.style.left = `${STAGE_X[i]}%`; return h; }))), ...kids.map(stageLane)),
      el('div', { class: 'sqm-ft' }, el('span', { text: '줄을 누르면 그 세션으로' })), el('div', { class: 'sqm-log' }));
    mapLog();
  }
  M.wrap.querySelector('.sqm-hd').replaceChildren(el('b', { text: p.name }), el('span', { text: `가 맡긴 하위 세션 ${ids.length}` }),
    ...[['work', '작업'], ['need', '입력'], ['done', '완료']].filter(([k]) => n(k)).map(([k, w]) => el('span', { class: `c ${k}` }, el('i'), `${w} ${n(k)}`)),
    el('button', { class: 'x', text: '×', 'aria-label': '닫기', 'data-tip': '닫기 (Esc)', onclick: closeSquadMap }));
  M.wrap.querySelectorAll('.lane').forEach((lane, i) => {
    const [x, st, say, sub] = rows[i], at = stageAt(st), was = lane.dataset.at;
    lane.className = `lane ${st}`; lane.dataset.at = at; lane.dataset.tip = `${x.name} — ${SQ_SAY[st]}\n${say}`;
    lane.style.setProperty('--x', STAGE_X[at]);
    lane.querySelector('.who b').textContent = x.name; lane.querySelector('.who em').textContent = sub;
    lane.querySelector('.say').textContent = say; lane.querySelector('.say').classList.toggle('left', at > 1);
    lane.querySelectorAll('.prop').forEach((e, k) => e.classList.toggle('on', k === at));
    if (was !== undefined && +was !== at) { const g = lane.querySelector('.guy'); g.classList.add('walk'); setTimeout(() => g.classList.remove('walk'), 1300); }
  });
}
// a message between the maker and a session: a letter along that session's floor (지시 → 오른쪽으로, 질문 · 회신 ← 맡긴 세션 쪽으로)
function mapPulse(m) {
  const M = SQ.map; if (!M) return;
  const back = m.to === M.pid, i = M.ids.indexOf(back ? m.from : m.to);
  if (i < 0 || (!back && m.from !== M.pid)) return;
  const mail = el('i', { class: `mail${back ? ' back' : ''}` });
  M.wrap.querySelectorAll('.lane')[i].querySelector('.floor').append(mail);
  setTimeout(() => mail.remove(), 1800); // by the clock: animationend never comes while the display is off
}
// under the stage: the last messages between the maker and the sessions it made
function mapLog() {
  const M = SQ.map, box = M?.wrap.querySelector('.sqm-log'); if (!box) return;
  const ids = new Set([M.pid, ...(M.ids || [])]), name = (id) => S.sessions.find((x) => x.sessionId === id)?.name || id.slice(0, 8);
  const last = SQ.msgs.filter((m) => ids.has(m.from) && ids.has(m.to)).sort((a, b) => b.at - a.at).slice(0, 6);
  box.replaceChildren(...last.map((m) => el('div', { class: m.to === M.pid ? 'back' : 'to' }, el('b', { text: `${name(m.from)} → ${name(m.to)}` }), el('span', { text: String(m.text).replace(/\s+/g, ' ') }), el('em', { text: fmtAgo(m.at) }))));
}

// 편성표 :: a session's plan for several sub-sessions (ccm-send plan → main.js planFromSession → 'plan:show'), in the middle of the
// window. The user edits the rows and starts them, sends the maker a memo to plan again, or cancels; × leaves it waiting on that
// session's 「편성」 button above its terminal (planBtn), which otherwise asks the session for a plan (the user's goal, typed in)
const PL = { list: [], cur: null };
const plClis = () => Object.entries(AGENTS).filter(([k, a]) => aiEnabled(k) && !(a.linked && isCli(k))).map(([k, a]) => [k, a.name]); // ccm-send plan 이 만들 수 있는 것 (연결한 CLI 는 아직)
const PL_ICON = '<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="M8.2 6h7.6M6 8.2v4.3a5.5 5.5 0 0 0 5.5 5.5h4.3"/>';
const plOf = (id) => PL.list.filter((p) => p.lead.sessionId === id);
function planAdd(p, shown) { p.rows = p.sessions.map((x, i) => ({ ...x, on: true, apart: false, from: i })); p.shown = shown; PL.list.push(p); planWait(p.lead.sessionId); }
api.onPlanShow((p) => { planAdd(p, false); if (!PL.cur) planOpen(p); });
function planOpen(p) {
  const d = $('#dlg-plan'); PL.cur = p; p.shown = true;
  $('#plan-title').textContent = `편성안 확인 — 하위 세션 ${p.sessions.length}개`; planSteps($('#plan-steps'), 2);
  $('#plan-lead').replaceChildren(planLead(S.sessions.find((x) => x.sessionId === p.lead.sessionId) || { ...p.lead, provider: isCli(p.lead.cli) ? p.lead.cli : undefined, profile: p.lead.cli, live: true }, p.why || '시작하면 하위 세션들의 회신을 모아 검토합니다'));
  $('#plan-memo-box').hidden = true; $('#plan-memo').value = ''; $('#plan-fix').textContent = '고쳐 달라고 하기…';
  $('#plan-err').hidden = !p.err; $('#plan-err').textContent = p.err || ''; delete p.err;
  if (!CODEX_MODELS.length) api.codexModels().then((l) => { CODEX_MODELS = l || []; }).catch(() => {});
  planRows();
  d.onclose = () => { if (d.open) return; PL.cur = null; planBtnSync(); const next = PL.list.find((x) => !x.shown); if (next) planOpen(next); }; // late: shown again since
  if (!d.open) { d.showModal(); d.focus(); } // not a field: keys the user was typing into a terminal must not edit the plan
}
// a row's model list, for select.js's themed combo (it reads __opts each time the list opens)
const planModels = (cli) => (cli === 'codex' ? CODEX_MODELS : isProfileAi(cli) ? [S.profiles.find((x) => x.id === cli)?.model].filter(Boolean).map((v) => ({ value: v, text: v })) : $('#new-member-model').__opts);
function planRows() {
  const p = PL.cur;
  $('#plan-rows').replaceChildren(...p.rows.map((r, i) => {
    const who = el('select', { class: 'pl-who', onchange: (e) => { r.cli = e.target.value; r.model = ''; planRows(); } }, ...plClis().map(([k, v]) => el('option', { value: k, text: v })));
    who.value = r.cli;
    const on = el('input', { type: 'checkbox', class: 'pl-on', onchange: (e) => { r.on = e.target.checked; planRows(); } }); on.checked = r.on;
    const apart = el('input', { type: 'checkbox', onchange: (e) => { r.apart = e.target.checked; planCheckUi(); } }); apart.checked = r.apart;
    const rec = p.sessions[r.from], tip = rec?.modelWhy ? el('div', { class: 'pl-mwhy', text: `추천 · ${rec.modelWhy}`, 'data-tip': rec.modelWhy }) : null; // why the lead chose it, while that choice stands
    const tipSync = () => { if (tip) tip.hidden = r.cli !== rec.cli || r.model !== rec.model; }; tipSync();
    const model = el('input', { class: 'pl-model' + (r.cli === 'agy' ? '' : ' combo'), value: r.model, placeholder: r.cli === 'agy' ? '기본 모델 (agy /model)' : '기본 모델', spellcheck: 'false', autocomplete: 'off', oninput: (e) => { r.model = e.target.value.trim(); tipSync(); } });
    Object.defineProperty(model, '__opts', { get: () => planModels(r.cli) });
    return el('div', { class: 'pl-row' + (r.on ? '' : ' skip') }, on, el('span', { class: 'pl-no', text: '①②③④⑤⑥⑦⑧'[i] }),
      el('div', { class: 'pl-c1' }, el('span', { class: 'pl-whobox' }, el('img', { src: sqLogo(r.cli), alt: '' }), who),
        model, tip),
      el('div', { class: 'pl-c2' }, el('input', { class: 'pl-name', value: r.name, placeholder: '세션 이름', oninput: (e) => { r.name = e.target.value; } }),
        el('textarea', { class: 'pl-task', rows: 2, text: r.task, placeholder: '첫 지시 — 무엇을 어디까지 하고 무엇을 회신할지', oninput: (e) => { r.task = e.target.value; } })),
      el('div', { class: 'pl-c3' }, el('div', { class: 'pl-roles' }, ...p.roles.map((k) => el('button', { class: k === r.role ? 'on' : '', text: k, onclick: () => { r.role = r.role === k ? '' : k; planRows(); } }))),
        el('input', { class: 'pl-dir', value: r.dir.startsWith(api.home + '/') ? '~' + r.dir.slice(api.home.length) : r.dir, placeholder: '폴더', spellcheck: 'false', 'data-tip': r.dir, oninput: (e) => { r.dir = e.target.value.trim(); planCheckUi(); } }),
        el('label', { class: 'pl-apart', 'data-tip': '같은 폴더에서 다른 세션도 파일을 고칠 때 — git worktree 로 작업 폴더를 따로 만들어 그 안에서 일하라고 지시에 붙입니다' }, apart, '작업 폴더 따로')));
  }));
  requestAnimationFrame(() => { for (const x of document.querySelectorAll('#plan-rows .pl-dir')) x.scrollLeft = x.scrollWidth; }); // the folder's end is what tells them apart
  planCheckUi();
}
const plHome = (d) => d.replace(/^~(?=$|[\\/])/, api.home);
// 처음 여는 폴더 :: Claude Code asks once per repository, which a background start cannot show. Shown here, and starting says yes (main.js trustFolder)
let plTrustAt = 0;
function planTrustUi(p, dirs, done) {
  const n = ++plTrustAt, box = $('#plan-trust'), draw = () => {
    const t = p.trust || []; box.hidden = !t.length; done();
    box.replaceChildren(el('b', { text: '처음 여는 폴더' }), ...t.map((d) => el('code', { text: shortPath(d) })), el('small', { text: '시작하면 Claude 가 이 폴더의 파일을 읽고 고치고 실행할 수 있게 됩니다. 직접 만들었거나 믿는 곳에서 받은 것인지 확인하세요. 다음부터는 묻지 않습니다.' }));
  };
  draw();
  setTimeout(async () => { if (n !== plTrustAt) return; const t = await api.planTrust(p.id, dirs).catch(() => []); if (n !== plTrustAt || PL.cur !== p) return; p.trust = t; draw(); }, 200); // after the typing in a folder field
}
function planCheckUi() { // the 시작 count, and rows that would write in one folder at once
  const p = PL.cur, on = p.rows.map((r, i) => [r, i]).filter(([r]) => r.on), n = on.length, go = $('#plan-go');
  const say = () => { go.textContent = p.trust?.length ? `신뢰하고 ${n}개 시작` : `${n}개 시작`; }; say(); go.disabled = !n;
  planTrustUi(p, on.filter(([r]) => r.cli === 'claude').map(([r]) => plHome(r.dir)), say);
  const by = new Map();
  for (const [r, i] of on) { const d = r.dir.replace(/^~(?=$|[\\/])/, api.home); if (!['검토', '조사'].includes(r.role) && !r.apart) by.set(d, [...(by.get(d) || []), i]); }
  const clash = [...by].filter(([, ix]) => ix.length > 1);
  const tops = [api.home, ...wsRoots()], top = on.filter(([r]) => tops.includes(r.dir.replace(/^~(?=$|[\\/])/, api.home).replace(/[\\/]+$/, ''))).map(([, i]) => i);
  $('#plan-warn').hidden = !clash.length && !top.length;
  $('#plan-warn').textContent = (top.length ? [`⚠ ${top.map((i) => '①②③④⑤⑥⑦⑧'[i]).join('')} 의 폴더가 여러 프로젝트가 같이 쓰는 최상위 폴더입니다 — 일할 프로젝트 폴더로 바꾸세요`] : []).concat(clash.map(([dir, ix]) => `⚠ ${ix.map((i) => '①②③④⑤⑥⑦⑧'[i]).join('')} 가 같은 폴더 (${baseName(dir)}) 에서 파일을 고칩니다 — 한쪽에 「작업 폴더 따로」 를 켜면 부딪히지 않습니다`)).join('\n');
}
function planDone(p) { PL.list = PL.list.filter((x) => x !== p); $('#dlg-plan').close(); }
$('#dlg-plan').addEventListener('cancel', () => { /* Esc = × (나중에): the plan stays on the 편성 button */ });
$('#plan-later').onclick = () => $('#dlg-plan').close();
$('#plan-add').onclick = () => { const p = PL.cur; p.rows.push({ name: '', cli: 'claude', model: '', role: '', task: '', dir: p.lead.cwd || '', on: true, apart: false, from: -1 }); planRows(); $('#plan-rows').lastChild?.querySelector('.pl-name')?.focus(); };
$('#plan-cancel').onclick = async () => { const p = PL.cur; if (!p) return; planDone(p); await api.planAnswer({ id: p.id, cancel: true }); };
$('#plan-fix').onclick = async () => {
  const box = $('#plan-memo-box'), memo = $('#plan-memo').value.trim();
  if (box.hidden) { box.hidden = false; $('#plan-fix').textContent = '메모 보내기'; $('#plan-memo').focus(); return; }
  if (!memo) { $('#plan-memo').focus(); return; }
  const p = PL.cur; if (!p) return; planDone(p);
  const r = await api.planAnswer({ id: p.id, memo }).catch((e) => ({ error: e.message }));
  if (r.error && !/이미 답한/.test(r.error)) { p.err = `메모를 보내지 못했습니다: ${r.error}`; PL.list.push(p); planOpen(p); $('#plan-memo').value = memo; $('#plan-memo-box').hidden = false; $('#plan-fix').textContent = '메모 보내기'; return; }
  if (!r.error) planWait(p.lead.sessionId, { at: Date.now(), goal: memo, mail: !!r.mail });
};
$('#plan-go').onclick = async () => {
  const p = PL.cur; if (!p) return;
  const rows = p.rows.filter((r) => r.on).map(({ name, cli, model, role, task, dir, apart, from }) => ({ name: name.trim(), cli, model, role, task: task.trim(), dir: plHome(dir), apart, from }));
  planDone(p); // making them takes a while (a Codex tab waits for its conversation): the window stays usable
  const r = await api.planAnswer({ id: p.id, rows, trust: p.trust || [] }).catch((e) => ({ error: e.message }));
  if (r.error && !/이미 답한/.test(r.error)) { p.err = r.error; PL.list.push(p); planOpen(p); return; } // a row the check refused: back to the table
  if (r.bad) askConfirm(`편성: ${r.text}`, { title: '편성', notice: true });
};
// 편성을 부탁하고 기다리는 세션 :: id → { at, goal, mail: in its inbox, not typed in }. Until its plan comes, a day at most; kept over a restart
const PW = (() => { try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem('planWait')) || {}).filter(([, w]) => Date.now() - w.at < 864e5)); } catch { return {}; } })();
function planWait(id, w) { if (w) PW[id] = w; else delete PW[id]; localStorage.setItem('planWait', JSON.stringify(PW)); planBtnSync(); }
function planBtn(s) { // above the terminal, beside 셸: the plans waiting on this session, the one it is making, else a request for one
  if (!s?.sessionId || s.local || typeof LAB_ON === 'undefined' || (!LAB_ON.has('team') && !LAB_ON.has('browser'))) return null;
  const n = plOf(s.sessionId).length, w = !n && PW[s.sessionId], min = w ? Math.floor((Date.now() - w.at) / 60000) : 0;
  const say = w && `${activity(s) === 'blocked' ? '편성 · 세션이 답을 기다림' : w.mail ? '편성 부탁 · 우편함에 넣음' : activity(s) === 'working' ? '편성안 만드는 중' : '편성안 기다리는 중'}${min ? ` · ${min < 60 ? '' : `${Math.floor(min / 60)}시간 `}${min % 60}분` : ''}`;
  const o = { 'data-id': s.sessionId, 'data-key': JSON.stringify([n, say]), onclick: (e) => planBtnClick(s.sessionId, e) };
  if (n || w) return el('button', { class: `plan-btn pill ${n ? 'ready' : 'wait'}`, ...o, 'data-tip': n ? '눌러서 편성표를 열고 확인하기' : '누르면 부탁한 내용과 시각' }, n ? svgIcon(PL_ICON) : el('i', { class: activity(s) === 'working' && !w.mail ? 'ring' : 'dot' }), n ? `편성 확인 ${n}` : say);
  return toolBtn(PL_ICON, '편성', { cls: 'plan-btn', ...o, 'data-tip': '편성 — 이 세션이 일을 하위 세션 여럿으로 나눈 편성안을 냅니다 (확인한 뒤 시작)' });
}
function planBtnSync() { for (const b of document.querySelectorAll('.plan-btn')) { const nb = planBtn(S.sessions.find((x) => x.sessionId === b.dataset.id)); if (nb && nb.dataset.key !== b.dataset.key) b.replaceWith(nb); } }
function planBtnClick(id, e) {
  const wait = plOf(id)[0], w = PW[id];
  if (wait) { if (!PL.cur) planOpen(wait); return; }
  if (!w) return planAskOpen(id);
  const r = e.currentTarget.getBoundingClientRect(); hideTip();
  showMenu({ clientX: r.left, clientY: r.bottom + 4 }, [
    el('div', { class: 'hd pw-hd' }, el('b', { text: w.mail ? '우편함에 넣었습니다' : '편성을 부탁했습니다' }), el('span', { text: `${new Date(w.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} · 편성안이 오면 편성표가 뜹니다` }), el('p', { text: w.goal })), ctxSep(),
    ctxItem(PL_ICON, '다시 부탁하기…', () => planAskOpen(id)),
    ctxItem(ICON.x, '표시 지우기', () => planWait(id), '보낸 부탁은 그대로'),
  ]);
}
// the session that hands the work out, as a card: both 편성 windows show it first
const planSteps = (box, at) => box.replaceChildren(...['부탁', '편성안 만들기', '확인', '시작'].map((t, i) => el('span', { class: i < at ? 'ok' : i === at ? 'on' : '' }, el('b', { text: i < at ? '✓' : String(i + 1) }), t)));
function planLead(s, say, btn) {
  const st = sqState(s), kids = kidsOf(s.sessionId).length;
  return el('div', { class: 'pa-lead' }, el('img', { src: sqLogo(cliKey(s)), alt: '' }),
    el('div', { class: 'g' }, el('div', { class: 'cap', text: '맡기는 세션 (부모)' }), el('div', { class: 'nm' }, el('b', { text: s.name }), el('span', { class: st }, el('i'), st === 'off' ? '꺼짐 · 보내면 다시 켭니다' : st === 'done' ? SQ_SAY.idle : SQ_SAY[st])),
      el('div', { class: 'at' }, isAway(s) ? el('em', { text: `원격 PC · ${s.machine}` }) : '이 PC', ` · ${shortPath(s.cwd || '')}${kids ? ` · 하위 세션 ${kids}개` : ''}`), el('div', { class: 'say', text: say })), btn);
}
// 나누는 방법: one line in the goal, put in and taken out by its button
const PA_HOW = { '구현 + 검토': '나누는 방법: 구현과 검토를 다른 세션에 맡기고, 검토는 가능하면 다른 AI 로', '여러 AI 로 비교 검토': '나누는 방법: 같은 내용을 여러 AI 가 따로 검토하고 의견을 비교', '조사 후 문서': '나누는 방법: 먼저 조사하고, 그 결과로 문서를 작성' };
const planGoal = (text) => text.split('\n').filter((l) => !Object.values(PA_HOW).includes(l.trim())).join('\n').trim(); // without that line
const planHow = (text, how) => [planGoal(text), text.includes(how) ? '' : how].filter(Boolean).join('\n');
const PA = { id: null, from: null, busy: false };
const planCan = (x) => !x.local && (x.live || x.kind === 'background') && (!foreign(x) || (['codex', 'agy'].includes(x.provider) && !isAway(x))); // main.js allSessions · deliver
function planAskOpen(id) {
  const s = S.sessions.find((x) => x.sessionId === id), d = $('#dlg-plan-ask'); if (!s || PA.busy) return;
  const up = s.madeBy && S.sessions.find((x) => x.sessionId === s.madeById && planCan(x)); // a sub-session: its maker is the likely parent
  Object.assign(PA, { from: s, up, id: (up || s).sessionId });
  $('#plan-ask-goal').value = localStorage.getItem('planDraft') || ''; $('#plan-ask-pick').hidden = true; $('#plan-ask-err').hidden = true;
  planSteps($('#plan-ask-steps'), 0); planAskDraw();
  if (!d.open) d.showModal(); $('#plan-ask-goal').focus();
}
function planAskDraw() {
  const s = S.sessions.find((x) => x.sessionId === PA.id) || PA.from, pick = $('#plan-ask-pick'), text = $('#plan-ask-goal').value;
  $('#plan-ask-lead').replaceChildren(planLead(s, '이 세션이 일을 나누고, 회신을 모아 검토합니다', el('button', { text: pick.hidden ? '바꾸기 ▾' : '닫기 ▴', 'aria-expanded': String(!pick.hidden), onclick: () => { pick.hidden = !pick.hidden; planAskDraw(); if (!pick.hidden) { $('#plan-ask-q').value = ''; planAskList(); $('#plan-ask-q').focus(); } } })));
  const note = s.sessionId !== PA.from.sessionId && s === PA.up ? `지금 보던 「${PA.from.name}」 는 하위 세션이라, 그 세션을 맡긴 「${s.name}」 를 골랐습니다` : s.madeBy ? '이 세션도 다른 세션이 맡긴 하위 세션입니다 — 그 아래에 하위 세션이 또 생깁니다' : PW[s.sessionId] ? '이미 부탁한 편성안을 기다리는 세션입니다 — 보내면 하나 더 부탁합니다' : '';
  $('#plan-ask-note').hidden = !note; $('#plan-ask-note').textContent = note;
  $('#plan-ask-how').replaceChildren(el('span', { class: 'hint', text: '나누는 방법' }), ...Object.entries(PA_HOW).map(([k, v]) => el('button', { text: k, 'aria-pressed': String(text.includes(v)), onclick: () => { $('#plan-ask-goal').value = planHow($('#plan-ask-goal').value, v); planAskType(); $('#plan-ask-goal').focus(); } })));
  const go = $('#plan-ask-ok'); go.disabled = PA.busy || !planGoal(text); go.textContent = PA.busy ? '보내는 중…' : `「${s.name}」 에게 부탁하기`;
}
function planAskType() { localStorage.setItem('planDraft', $('#plan-ask-goal').value); planAskDraw(); }
function planAskList() { // sessions on the same PC: sub-sessions are made where their parent is
  const q = $('#plan-ask-q').value.trim().toLowerCase(), first = [PA.up, PA.from].filter(Boolean), pc = (x) => x.machine || '';
  const rest = S.sessions.filter((x) => planCan(x) && !first.includes(x) && pc(x) === pc(PA.from)).sort((a, b) => S.tabs.includes(b.sessionId) - S.tabs.includes(a.sessionId) || (b.lastActivity || 0) - (a.lastActivity || 0));
  const hit = [...first, ...rest].filter((x) => !q || `${x.name} ${x.cwd}`.toLowerCase().includes(q)).slice(0, 60);
  $('#plan-ask-list').replaceChildren(...hit.map((x) => el('button', { class: x.sessionId === PA.id ? 'on' : '', onclick: () => { PA.id = x.sessionId; $('#plan-ask-pick').hidden = true; planAskDraw(); $('#plan-ask-goal').focus(); } },
    el('img', { src: sqLogo(cliKey(x)), alt: '' }), el('b', { text: x.name }), el('small', { text: x === PA.up ? '보던 세션을 맡긴 세션' : x === PA.from ? '지금 보던 세션' : shortPath(x.cwd || '') }), x === PA.up ? el('em', { text: '추천' }) : null)), ...(hit.length ? [] : [el('p', { class: 'hint', text: '맞는 세션이 없습니다' })]));
}
$('#plan-ask-goal').oninput = planAskType;
$('#plan-ask-q').oninput = planAskList;
$('#plan-ask-no').onclick = () => $('#dlg-plan-ask').close();
$('#plan-ask-ok').onclick = async () => { // the window stays until it is sent: what was typed is never lost
  const d = $('#dlg-plan-ask'), id = PA.id, goal = $('#plan-ask-goal').value.trim(), err = $('#plan-ask-err'); if (!planGoal(goal) || PA.busy) return;
  PA.busy = true; err.hidden = true; $('#plan-ask-goal').readOnly = true; planAskDraw();
  const r = await api.planAsk(id, goal).catch((e) => ({ error: e.message }));
  PA.busy = false; $('#plan-ask-goal').readOnly = false;
  if (r.error) { err.textContent = r.error; err.hidden = false; planAskDraw(); if (!d.open) askConfirm(r.error, { title: '편성', notice: true }); return; }
  localStorage.removeItem('planDraft'); d.close(); planWait(id, { at: Date.now(), goal, mail: !!r.mail });
  if (S.sel !== id) openSession(id); // sent to another session than the one on screen: there the wait shows
};
api.planList().then((l) => { for (const p of l || []) if (!PL.list.some((x) => x.id === p.id)) planAdd(p, true); }).catch(() => {}); // left from before a restart: on their 편성 확인 button
