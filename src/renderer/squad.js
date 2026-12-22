'use strict';
// 편대 · 별자리 :: 세션이 ccm-send new 로 맡긴 하위 세션들을 그 세션 화면에서 보여 준다 (탭 줄의 가족은 app.js tabFamilies).
// 편대 = 세션 화면 위쪽의 카드 줄 — 상태 · 하는 일 · 마지막으로 오간 말 · 답하기. 별자리 = 편대의 ⤢ 로 여는 지도 — 맡긴 세션과
// 하위 세션이 선으로 이어지고, 오가는 말이 빛 알갱이로 지나간다. 오간 말은 main.js sendFromSession 이 'ccm:msg' 로 알린다 (이 창이 켜진 뒤의 것)
const SQ = { msgs: [], fold: localStorage.getItem('squadFold') === '1', key: '', map: null };
const kidsOf = (id) => S.sessions.filter((x) => x.madeById === id && x.sessionId !== id).sort((a, b) => (a.madeAt || 0) - (b.madeAt || 0));
const sqState = (x) => { const a = activity(x); return a === 'blocked' ? 'need' : a === 'working' ? 'work' : fresh(x) ? 'done' : x.live ? 'idle' : 'off'; };
const SQ_SAY = { need: '입력 대기', work: '작업 중', done: '완료', idle: '쉬는 중', off: '꺼짐' };
const sqCli = (x) => (isCodex(x) ? 'Codex' : isAgy(x) ? 'agy' : x.profile === 'samanda' ? 'SAMANDA' : 'Claude');
const sqLogo = (cli) => `who-icons/${cli.toLowerCase()}.png`; // the 새 세션 「누구로」 card icons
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
  const up = s && !kidsOf(s.sessionId).length && s.madeById ? S.sessions.find((x) => x.sessionId === s.madeById) : null;
  const p = up || s, kids = p ? kidsOf(p.sessionId) : [];
  const rows = kids.map((x) => { const st = sqState(x); return [x, st, sqAct(x, st), sqLast(p.sessionId, x)]; });
  const key = JSON.stringify([p?.sessionId, S.sel, SQ.fold, rows.map(([x, st, act, m]) => [x.sessionId, x.name, x.lastModel, st, act, m?.at, fmtAgo(x.lastActivity)])]);
  drawMap();
  if (key === SQ.key && !force) return; // unchanged: the cards keep running their animations
  SQ.key = key; box.hidden = !kids.length;
  if (!kids.length) return box.replaceChildren();
  const n = (st) => rows.filter((r) => r[1] === st).length;
  const sum = () => { const c = [['work', '작업'], ['need', '입력'], ['done', '완료']].filter(([k]) => n(k)); return c.length ? el('span', { class: 'sq-sum' }, ...c.map(([k, w]) => el('span', { class: k, text: `${w} ${n(k)}` }))) : null; };
  const tools = el('div', { class: 'sq-tools' },
    el('button', { class: 'sq-b', text: '⤢', 'data-tip': '별자리로 크게 보기 — 맡긴 세션과 하위 세션, 오가는 말', onclick: () => openSquadMap(p.sessionId) }),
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
  const many = list.length > 1, one = list[0], dels = list.filter((x) => !foreign(x)); // Codex · agy: CCM has no way to delete them
  const run = async (fn) => {
    const fail = [];
    for (const x of list) { const s = S.sessions.find((y) => y.sessionId === x.sessionId); if (!s || (many && s.live)) continue; try { await fn(s); } catch (err) { fail.push(`${x.name}: ${String(err.message).replace(/^.*?Error: /, '')}`); } } // woken since the click: left alone
    await loadSessions(); if (fail.length) alert(fail.join('\n'));
  };
  showMenu({ clientX: r.left, clientY: r.bottom + 4 }, [
    el('div', { class: 'hd' }, el('b', { text: many ? `꺼진 하위 세션 ${list.length}개` : one.name })), ctxSep(),
    ctxItem(ICON.box, many ? '모두 보관' : '보관', () => run((s) => api.ccmsendArchive(s.sessionId)), '목록에서만 뺌 · 기록은 유지'),
    dels.length ? ctxItem(ICON.trash, many ? '모두 삭제…' : '삭제…', async () => {
      if (!many) return deleteFlow(one, { purge: one.kind === 'background' });
      if (await askConfirm(`꺼진 하위 세션 ${dels.length}개와 그 대화 기록을 모두 영구 삭제할까요?\n되돌릴 수 없습니다.\n\n${dels.map((x) => `· ${x.name}`).join('\n')}${dels.length < list.length ? '\n\nCodex · agy 세션은 삭제할 수 없어 그대로 둡니다 (보관은 됩니다).' : ''}`, { title: '하위 세션 삭제', ok: '삭제' })) run(async (s) => { if (foreign(s)) return; await purgeSession(s); closeTab(s.sessionId); });
    }, '세션 + 대화 기록', 'danger') : null,
  ]);
}

// ---- 별자리: the map in front of the window (Esc · 바깥 · × closes; a session's dot opens it) ----
const SVGNS = 'http://www.w3.org/2000/svg', sqEsc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clip = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
function openSquadMap(pid) {
  closeSquadMap();
  const wrap = el('div', { id: 'sqmap', onclick: (e) => { if (e.target === wrap) closeSquadMap(); } }, el('div', { class: 'sqm-card' }));
  document.body.append(wrap);
  SQ.map = { pid, wrap, key: '' };
  drawMap();
  for (const m of SQ.msgs.filter((x) => Date.now() - x.at < 8000)) mapPulse(m); // what was said just now still crosses
}
function closeSquadMap() { SQ.map?.wrap.remove(); SQ.map = null; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && SQ.map) { e.preventDefault(); e.stopPropagation(); closeSquadMap(); } }, true);
function drawMap() {
  const M = SQ.map; if (!M) return;
  const p = S.sessions.find((x) => x.sessionId === M.pid), kids = p ? kidsOf(p.sessionId) : [];
  if (!kids.length) return closeSquadMap();
  const rows = kids.map((x) => [x, sqState(x)]);
  const key = JSON.stringify([p.name, rows.map(([x, st]) => [x.sessionId, x.name, x.lastModel, st, sqAct(x, st)])]);
  if (key === M.key) return;
  M.key = key;
  const n = kids.length, W = 880, H = Math.max(360, n * 66 + 80), px = 118, py = H / 2;
  const at = kids.map((_, i) => { const y = n === 1 ? py : 48 + (i * (H - 96)) / (n - 1), t = (y - py) / (H / 2); return [px + 160 + 160 * Math.sqrt(Math.max(0, 1 - t * t)), y]; }); // an arc round the maker
  M.at = at; M.ids = kids.map((x) => x.sessionId);
  const edge = ([x, y]) => `M${px + 30},${py} C${px + 130},${py} ${x - 110},${y} ${x - 25},${y}`;
  const glyph = (st, cli) => `<image href="${sqLogo(cli)}" x="-13" y="-13" width="26" height="26" style="clip-path:circle(50%)${['done', 'idle', 'off'].includes(st) ? ';filter:grayscale(1);opacity:.7' : ''}"/>${st === 'need' ? '<circle class="qb" cx="13" cy="13" r="7.5"/><text class="q" x="13" y="17" text-anchor="middle">?</text>' : ''}`;
  const node = ([x, st], [cx, cy]) => { const cli = sqCli(x); return `<g class="nd ${st}" data-id="${sqEsc(x.sessionId)}" transform="translate(${cx} ${cy})">
    <circle class="core" r="17"/>${st === 'work' ? '<circle class="spin" r="21.5"/>' : st === 'done' || st === 'idle' ? '<circle class="ring" r="21.5"/>' : ''}${glyph(st, cli)}
    <text class="nm" x="33" y="-3">${sqEsc(clip(x.name, 34))}</text><text class="sub" x="33" y="14">${sqEsc(clip([cli, modelLabel(x.lastModel || ''), sqAct(x, st)].filter(Boolean).join(' · '), 52))}</text></g>`; };
  const cnt = (st) => rows.filter((r) => r[1] === st).length;
  M.wrap.firstChild.innerHTML = `<div class="sqm-hd"><b>${sqEsc(p.name)}</b><span>가 맡긴 하위 세션 ${n}</span>
      ${[['work', '작업'], ['need', '입력'], ['done', '완료']].filter(([k]) => cnt(k)).map(([k, w]) => `<span class="c ${k}"><i></i>${w} ${cnt(k)}</span>`).join('')}<button class="x" data-tip="닫기 (Esc)">×</button></div>
    <svg viewBox="0 0 ${W} ${H}"><defs>
      <linearGradient id="sqm-eg" gradientUnits="userSpaceOnUse" x1="${px}" y1="0" x2="${px + 300}" y2="0"><stop offset="0" class="s-acc"/><stop offset=".35" class="s-sub"/><stop offset="1" class="s-sub2"/></linearGradient>
      <radialGradient id="sqm-core" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#ffc2a6"/><stop offset=".55" class="s-acc"/><stop offset="1" stop-color="#7a3720"/></radialGradient>
      <radialGradient id="sqm-aura"><stop offset="0" class="s-acc" stop-opacity=".26"/><stop offset="1" class="s-acc" stop-opacity="0"/></radialGradient>
      <filter id="sqm-glow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <pattern id="sqm-dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".9" class="dot"/></pattern>
      ${at.map((a, i) => `<path id="sqm-e${i}" d="${edge(a)}"/>`).join('')}</defs>
      <rect width="${W}" height="${H}" fill="url(#sqm-dots)"/><circle cx="${px}" cy="${py}" r="300" class="orbit-far"/><circle cx="${px}" cy="${py}" r="80" fill="url(#sqm-aura)"/>
      ${rows.map(([, st], i) => `<use href="#sqm-e${i}" class="eg ${st}"/>${st === 'work' || st === 'need' ? `<use href="#sqm-e${i}" class="flow ${st}"/>` : ''}`).join('')}
      <g class="pts" filter="url(#sqm-glow)"></g>
      <g class="pn" transform="translate(${px} ${py})"><circle class="orbit" r="32"/><circle r="24" fill="url(#sqm-core)"/><path class="g" d="M0,-10v20M-10,0h20M-7,-7l14,14M7,-7l-14,14"/>
        <text class="nm" y="52" text-anchor="middle">${sqEsc(clip(p.name, 22))}</text><text class="sub" y="68" text-anchor="middle">맡긴 세션</text></g>
      ${rows.map((r, i) => node(r, at[i])).join('')}</svg>
    <div class="sqm-ft"><span><i class="to"></i>지시</span><span><i class="back"></i>질문 · 회신</span><span class="sp">점을 누르면 그 세션으로</span></div><div class="sqm-log"></div>`;
  M.wrap.querySelector('.x').onclick = closeSquadMap;
  M.wrap.querySelector('svg').onclick = (e) => { const g = e.target.closest('.nd'); if (g) { closeSquadMap(); openSession(g.dataset.id); } else if (e.target.closest('.pn')) closeSquadMap(); };
  mapLog();
}
// a message on one of the map's lines: a short trail of light along it (지시 → 보라, 질문 · 회신 ← 청록), the dot it reaches flashes
function mapPulse(m) {
  const M = SQ.map; if (!M?.ids) return;
  const back = m.to === M.pid, i = M.ids.indexOf(back ? m.from : m.to);
  if (i < 0 || (!back && m.from !== M.pid)) return;
  const g = M.wrap.querySelector('.pts'); if (!g) return;
  for (let k = 0; k < 3; k++) {
    const c = document.createElementNS(SVGNS, 'circle'), a = document.createElementNS(SVGNS, 'animateMotion'), mp = document.createElementNS(SVGNS, 'mpath');
    c.setAttribute('r', String(3.6 - k * 0.8)); c.setAttribute('class', back ? 'pt back' : 'pt'); c.setAttribute('opacity', '0');
    a.setAttribute('dur', '1.6s'); a.setAttribute('begin', 'indefinite'); a.setAttribute('fill', 'freeze');
    if (back) { a.setAttribute('keyPoints', '1;0'); a.setAttribute('keyTimes', '0;1'); a.setAttribute('calcMode', 'linear'); }
    mp.setAttribute('href', `#sqm-e${i}`); a.append(mp); c.append(a); g.append(c);
    setTimeout(() => { c.setAttribute('opacity', String(1 - k * 0.25)); a.beginElement(); }, k * 110);
    setTimeout(() => c.remove(), 1800 + k * 110);
  }
  setTimeout(() => { const d = back ? M.wrap.querySelector('.pn') : M.wrap.querySelectorAll('.nd')[i]; d?.classList.remove('hit'); void d?.getBBox(); d?.classList.add('hit'); }, 1500);
}
// under the map: the last messages between the maker and the sessions it made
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
const PL_CLI = { claude: 'Claude', codex: 'Codex', agy: 'agy', samanda: 'SAMANDA' };
const PL_ICON = '<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="M8.2 6h7.6M6 8.2v4.3a5.5 5.5 0 0 0 5.5 5.5h4.3"/>';
const plOf = (id) => PL.list.filter((p) => p.lead.sessionId === id);
api.onPlanShow((p) => {
  p.rows = p.sessions.map((x, i) => ({ ...x, on: true, apart: false, from: i }));
  PL.list.push(p); planBtnSync();
  if (!PL.cur) planOpen(p);
});
function planOpen(p) {
  const d = $('#dlg-plan'); PL.cur = p; p.shown = true;
  $('#plan-lead').src = sqLogo(p.lead.cli);
  $('#plan-title').textContent = `「${p.lead.name}」 가 하위 세션 ${p.sessions.length}개로 나눠 맡기려 합니다`;
  $('#plan-why').textContent = p.why || '';
  $('#plan-memo-box').hidden = true; $('#plan-memo').value = ''; $('#plan-fix').textContent = '고쳐 달라고 하기…';
  $('#plan-err').hidden = !p.err; $('#plan-err').textContent = p.err || ''; delete p.err;
  if (!CODEX_MODELS.length) api.codexModels().then((l) => { CODEX_MODELS = l || []; }).catch(() => {});
  planRows();
  d.onclose = () => { if (d.open) return; PL.cur = null; planBtnSync(); const next = PL.list.find((x) => !x.shown); if (next) planOpen(next); }; // late: shown again since
  if (!d.open) { d.showModal(); d.focus(); } // not a field: keys the user was typing into a terminal must not edit the plan
}
// a row's model list, for select.js's themed combo (it reads __opts each time the list opens)
const planModels = (cli) => (cli === 'codex' ? CODEX_MODELS : cli === 'samanda' ? [S.profiles.find((x) => x.id === 'samanda')?.model].filter(Boolean).map((v) => ({ value: v, text: v })) : $('#new-member-model').__opts);
function planRows() {
  const p = PL.cur;
  $('#plan-rows').replaceChildren(...p.rows.map((r, i) => {
    const who = el('select', { class: 'pl-who', onchange: (e) => { r.cli = e.target.value; r.model = ''; planRows(); } }, ...Object.entries(PL_CLI).map(([k, v]) => el('option', { value: k, text: v })));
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
function planCheckUi() { // the 시작 count, and rows that would write in one folder at once
  const p = PL.cur, on = p.rows.map((r, i) => [r, i]).filter(([r]) => r.on), n = on.length, go = $('#plan-go');
  go.textContent = `${n}개 시작`; go.disabled = !n;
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
  const p = PL.cur; if (!p) return; planDone(p); await api.planAnswer({ id: p.id, memo });
};
$('#plan-go').onclick = async () => {
  const p = PL.cur; if (!p) return;
  const home = (d) => d.replace(/^~(?=$|[\\/])/, api.home);
  const rows = p.rows.filter((r) => r.on).map(({ name, cli, model, role, task, dir, apart, from }) => ({ name: name.trim(), cli, model, role, task: task.trim(), dir: home(dir), apart, from }));
  planDone(p); // making them takes a while (a Codex tab waits for its conversation): the window stays usable
  const r = await api.planAnswer({ id: p.id, rows }).catch((e) => ({ error: e.message }));
  if (r.error && !/이미 답한/.test(r.error)) { p.err = r.error; PL.list.push(p); planOpen(p); return; } // a row the check refused: back to the table
  if (r.bad) askConfirm(`편성: ${r.text}`, { title: '편성', notice: true });
};
function planBtn(s) { // above the terminal, beside 셸: the plans waiting on this session, else a request for one
  if (!s?.sessionId || s.local || typeof LAB_ON === 'undefined' || (!LAB_ON.has('team') && !LAB_ON.has('browser'))) return null;
  const n = plOf(s.sessionId).length;
  return el('button', { class: 'plan-btn' + (n ? ' wait' : ''), 'data-id': s.sessionId, onclick: () => planBtnClick(s.sessionId),
    'data-tip': n ? `편성 확인 대기 ${n} — 눌러서 편성표 열기` : '편성 — 이 세션에게 할 일을 적어 보내면, 하위 세션 여럿으로 나눈 편성안을 냅니다 (편성표에서 확인한 뒤 시작)' },
  svgIcon(PL_ICON), n ? `편성 확인 ${n}` : '편성');
}
function planBtnSync() { for (const b of document.querySelectorAll('.plan-btn')) { const nb = planBtn(S.sessions.find((x) => x.sessionId === b.dataset.id)); if (nb) b.replaceWith(nb); } }
function planBtnClick(id) {
  const wait = plOf(id)[0];
  if (wait) { if (!PL.cur) planOpen(wait); return; }
  const s = S.sessions.find((x) => x.sessionId === id), d = $('#dlg-plan-ask'); if (!s) return;
  $('#plan-ask-to').textContent = s.name; $('#plan-ask-goal').value = '';
  d.onclose = async () => {
    const goal = $('#plan-ask-goal').value.trim(); if (d.returnValue !== 'ok' || !goal) return;
    const r = await api.planAsk(id, goal).catch((e) => ({ error: e.message }));
    if (r.error) askConfirm(r.error, { title: '편성', notice: true });
  };
  d.returnValue = ''; d.showModal(); $('#plan-ask-goal').focus();
}
