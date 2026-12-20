'use strict';
// 편대 · 별자리 :: 세션이 ccm-send new 로 맡긴 하위 세션들을 그 세션 화면에서 보여 준다 (탭 줄의 가족은 app.js tabFamilies).
// 편대 = 세션 화면 위쪽의 카드 줄 — 상태 · 하는 일 · 마지막으로 오간 말 · 답하기. 별자리 = 편대의 ⤢ 로 여는 지도 — 맡긴 세션과
// 하위 세션이 선으로 이어지고, 오가는 말이 빛 알갱이로 지나간다. 오간 말은 main.js sendFromSession 이 'ccm:msg' 로 알린다 (이 창이 켜진 뒤의 것)
const SQ = { msgs: [], fold: localStorage.getItem('squadFold') === '1', key: '', map: null };
const kidsOf = (id) => S.sessions.filter((x) => x.madeById === id && x.sessionId !== id).sort((a, b) => (a.madeAt || 0) - (b.madeAt || 0));
const sqState = (x) => { const a = activity(x); return a === 'blocked' ? 'need' : a === 'working' ? 'work' : fresh(x) ? 'done' : x.live ? 'idle' : 'off'; };
const SQ_SAY = { need: '입력 대기', work: '작업 중', done: '완료', idle: '쉬는 중', off: '꺼짐' };
const sqCli = (x) => (isCodex(x) ? 'Codex' : isAgy(x) ? 'agy' : 'Claude');
const sqAct = (x, st) => {
  const d = x.job?.detail || x.lastPrompt || x.job?.intent || '';
  return String(st === 'need' ? `? ${x.job?.needs || d || '답을 기다립니다'}` : st === 'work' ? `▸ ${d || '작업 중'}` : st === 'done' ? `✓ ${d || '끝났습니다'}`
    : st === 'idle' ? d || '다음 지시를 기다립니다' : '꺼져 있음').replace(/\s+/g, ' ');
};
const sqLast = (p, x) => SQ.msgs.findLast((m) => (m.from === x.sessionId && m.to === p) || (m.from === p && m.to === x.sessionId));
const SQ_D = { spark: '<path d="M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3 6.3 17.7"/>', ask: '<path d="M9 9.2a3 3 0 1 1 4 2.8c-.8.3-1 .9-1 1.6v.6M12 17.4v.2"/>', ok: '<path d="M6 12.5l4 4L18 8.5"/>' };
const sqGlyph = (st, cli) => (st === 'need' ? svgIcon(SQ_D.ask) : st === 'done' || st === 'idle' ? svgIcon(SQ_D.ok) : cli === 'Claude' ? svgIcon(SQ_D.spark) : el('b', { text: cli[0].toUpperCase() }));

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
  const key = JSON.stringify([p?.sessionId, S.sel, SQ.fold, rows.map(([x, st, act, m]) => [x.sessionId, x.name, st, act, m?.at, fmtAgo(x.lastActivity)])]);
  drawMap();
  if (key === SQ.key && !force) return; // unchanged: the cards keep running their animations
  SQ.key = key; box.hidden = !kids.length;
  if (!kids.length) return box.replaceChildren();
  const n = (st) => rows.filter((r) => r[1] === st).length;
  const sum = () => { const c = [['work', '작업'], ['need', '입력'], ['done', '완료']].filter(([k]) => n(k)); return c.length ? el('span', { class: 'sq-sum' }, ...c.map(([k, w]) => el('span', { class: k, text: `${w} ${n(k)}` }))) : null; };
  const tools = el('div', { class: 'sq-tools' },
    el('button', { class: 'sq-b', text: '⤢', 'data-tip': '별자리로 크게 보기 — 맡긴 세션과 하위 세션, 오가는 말', onclick: () => openSquadMap(p.sessionId) }),
    el('button', { class: 'sq-b', text: SQ.fold ? '▾' : '▴', 'data-tip': SQ.fold ? '카드 펼치기' : '카드 접기 (한 줄로)', onclick: () => { SQ.fold = !SQ.fold; localStorage.setItem('squadFold', SQ.fold ? '1' : '0'); renderSquad(true); } }));
  const back = up ? el('button', { class: 'sq-up', text: '↩ 맡긴 세션', 'data-tip': `${p.name} — 아래 화면을 맡긴 세션으로`, onclick: () => openSession(p.sessionId) }) : null;
  box.className = SQ.fold ? 'fold' : '';
  if (SQ.fold) return box.replaceChildren(el('b', { class: 'sq-n', text: `하위 세션 ${kids.length}` }), sum(), back,
    el('span', { class: 'sq-dots' }, ...rows.map(([x, st]) => el('i', { class: st + (x.sessionId === S.sel ? ' on' : ''), 'data-tip': `${x.name} — ${SQ_SAY[st]} · 누르면 아래 화면이 이 세션으로`, onclick: () => openSession(x.sessionId) }))), tools);
  box.replaceChildren(
    el('div', { class: 'sq-lead' }, el('b', { text: String(kids.length) }), el('span', { class: 'sq-what', text: '하위 세션' }), sum(), back, tools),
    el('div', { class: 'sq-cards' }, ...rows.map(([x, st, act, m]) => sqCard(x, st, act, m))));
}
function sqCard(x, st, act, m) {
  const go = () => openSession(x.sessionId), cli = sqCli(x);
  return el('div', { class: `sq-card ${st}${x.sessionId === S.sel ? ' on' : ''}`, onclick: go, 'data-tip': `${x.name} — ${SQ_SAY[st]}\n${shortPath(x.cwd)}\n누르면 아래 화면이 이 세션으로 (편대는 그대로)` },
    el('div', { class: `sq-av ${st}` }, st === 'work' ? el('i', { class: 'orb' }) : st === 'need' ? el('i', { class: 'halo' }) : null, sqGlyph(st, cli)),
    el('div', { class: 'sq-meta' },
      el('div', { class: 't' }, el('span', { class: 'nm', text: x.name }), el('span', { class: `pbadge ${cli.toLowerCase()}`, text: cli }), el('span', { class: 'age', text: fmtAgo(x.lastActivity) })),
      el('div', { class: 'act', text: act }),
      m ? el('div', { class: 'last' }, el('i', { text: m.from === x.sessionId ? '↩' : '→' }), String(m.text).replace(/\s+/g, ' ')) : null),
    st === 'need' ? el('button', { class: 'sq-go need', text: '답하기', onclick: (e) => { e.stopPropagation(); go(); } })
      : st === 'done' ? el('button', { class: 'sq-go ok', text: '결과', onclick: (e) => { e.stopPropagation(); go(); } }) : null);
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
  const key = JSON.stringify([p.name, rows.map(([x, st]) => [x.sessionId, x.name, st, sqAct(x, st)])]);
  if (key === M.key) return;
  M.key = key;
  const n = kids.length, W = 880, H = Math.max(360, n * 66 + 80), px = 118, py = H / 2;
  const at = kids.map((_, i) => { const y = n === 1 ? py : 48 + (i * (H - 96)) / (n - 1), t = (y - py) / (H / 2); return [px + 160 + 160 * Math.sqrt(Math.max(0, 1 - t * t)), y]; }); // an arc round the maker
  M.at = at; M.ids = kids.map((x) => x.sessionId);
  const edge = ([x, y]) => `M${px + 30},${py} C${px + 130},${py} ${x - 110},${y} ${x - 25},${y}`;
  const glyph = (st, cli) => (st === 'need' ? '<text class="q" y="5.5" text-anchor="middle">?</text>' : st === 'done' || st === 'idle' ? '<path class="g" d="M-6.5,0.5l4.3,4.3l9,-9.3"/>'
    : cli === 'Claude' ? '<path class="g" d="M0,-7v14M-7,0h14M-5,-5l10,10M5,-5l-10,10"/>' : `<text class="l" y="4.5" text-anchor="middle">${cli[0].toUpperCase()}</text>`);
  const node = ([x, st], [cx, cy]) => { const cli = sqCli(x); return `<g class="nd ${st}" data-id="${sqEsc(x.sessionId)}" transform="translate(${cx} ${cy})">${st === 'need' ? '<circle class="halo" r="18"/>' : ''}
    <circle class="core" r="17"/>${st === 'work' ? '<circle class="spin" r="21.5"/>' : st === 'done' || st === 'idle' ? '<circle class="ring" r="21.5"/>' : ''}${glyph(st, cli)}
    <text class="nm" x="33" y="-3">${sqEsc(clip(x.name, 34))}</text><text class="sub" x="33" y="14">${sqEsc(clip(`${cli} · ${sqAct(x, st)}`, 52))}</text></g>`; };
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
