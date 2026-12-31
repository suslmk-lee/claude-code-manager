'use strict';
/* global pickFlow, cur, S, ONLY, $, el, api, LOOK, CCMY, isMac, needsInput, activity, foreign, freshDone, workingSince, renderSessBtn, shortPath, baseName, openSession, openNewSession, openLook, openPalette, loadSessions, mdBody, ccmyIcon, ccmyRoot, ccmyInput, ccmySvg, ccmyAsk, ccmyRender, ccmyThreadRender, ccmyPlace, ccmyChanged, ccmyNewOpts, ccmyTabVia, ccmyTabSend, ccmyWait, ccmyAgo, getUsage, attachImages, svgIcon, ICON, BR, brState, brOn, syncBrowserPane, go, pickedBlock, takePickedBlock */
// CCMy 모드: the same window with CCM's own screens covered (they stay alive underneath: terminals, polling and what CCMy asks of
// the page keep working). Left: the work list. Right: 새 일, the conversation with CCMy (its own panel, stretched by CSS), or one
// session's conversation, where what is typed goes to that session as it is. Permission and choice menus are answered from a card.
const ONLY_TURNS = 120;
const onlySess = () => S.sessions.find((s) => s.sessionId === ONLY.view) || null;
const onlyBtn = (text, onclick, cls = '') => el('button', { class: 'o-bt ' + cls, text, onclick });
const onlyList = el('div', { class: 'o-list' }), onlyUse = el('div', { class: 'o-use' }), onlyUpd = onlyBtn('업데이트', () => $('#btn-update').click(), 'p');
const onlyNewIt = el('button', { class: 'o-it', onclick: () => onlyGo('new') }, svgIcon(ICON.compose), el('span', { text: '새 일' }), el('kbd', { text: isMac ? '⌘N' : 'Ctrl N' })), onlyCcmyIt = el('button', { class: 'o-it', onclick: () => onlyGo('ccmy') }, ccmyIcon(), el('span', { text: 'CCMy와 대화' }), el('i'));
const onlyMain = el('main', { class: 'o-main' }), onlySide = el('aside', { class: 'o-res-pane', hidden: '', 'aria-label': '결과' }); // onlySide: 바뀐 코드 · 테스트; a preview is the browser pane itself, in the same place
const onlyRoot = el('div', { id: 'only', hidden: '' },
  el('aside', { class: 'o-side' }, el('div', { class: 'o-top' }), onlyNewIt, onlyCcmyIt, el('button', { class: 'o-it', onclick: () => openPalette() }, svgIcon(ICON.search), el('span', { text: '찾기' }), el('kbd', { text: isMac ? '⌘K' : 'Ctrl K' })),
    el('button', { class: 'o-it', onclick: () => schedOpen() }, $('#btn-sched svg').cloneNode(true), el('span', { text: '예약' })),
    onlyList, el('div', { class: 'o-foot' }, onlyUpd, onlyUse, el('div', { class: 'o-foot-row' }, el('button', { class: 'o-link', 'data-tip': '탭 · 터미널이 있는 원래 화면으로', onclick: () => onlyOff() }, svgIcon(ICON.tab), 'Command 모드'),
      el('span', { class: 'o-gap' }), el('button', { class: 'o-link', 'aria-label': '설정', 'data-tip': '설정', onclick: () => openLook() }, $('#btn-gear svg').cloneNode(true))))),
  onlyMain, onlySide);
document.body.append(onlyRoot);

function onlyOn() {
  ONLY.on = true; try { localStorage.setItem('ccmyOnly', '1'); } catch { /* not kept */ }
  document.documentElement.classList.add('only'); onlyRoot.hidden = false;
  onlyGo(CCMY.open ? 'ccmy' : 'new');
}
function onlyOff(openId) {
  ONLY.on = false; clearInterval(ONLY.timer); try { localStorage.removeItem('ccmyOnly'); } catch { /* not kept */ }
  CCMY.open = false; $('.ccmy-panel').hidden = true; ccmyRoot.classList.remove('open');
  document.documentElement.classList.remove('only', 'only-ccmy', 'only-br'); onlyRoot.hidden = true;
  ccmyRender(); syncBrowserPane(S.view === 'sessions' ? cur() : null);
  if (openId) { S.tab = 'terminal'; openSession(openId); }
}
// view: 'new' · 'ccmy' · a sessionId
function onlyGo(view) {
  const box = onlyMain.querySelector('textarea'); if (box) ONLY.drafts.set(ONLY.view, box.value);
  if (view !== ONLY.view) ONLY.pend = null;
  ONLY.view = view; ONLY.n = -1; ONLY.menu = null; ONLY.sig = ''; ONLY.res = null; clearInterval(ONLY.timer); onlySide.hidden = true;
  const ccmy = view === 'ccmy';
  if (CCMY.open && !ccmy) CCMY.lastSeen = CCMY.msgs[CCMY.msgs.length - 1] || null;
  CCMY.open = ccmy; $('.ccmy-panel').hidden = !ccmy; document.documentElement.classList.toggle('only-ccmy', ccmy);
  onlyMain.replaceChildren(); syncBrowserPane();
  if (ccmy) { CCMY.view = 'chat'; CCMY.stick = true; CCMY.newFrom = null; ccmyPlace(); ccmyRender(); ccmyThreadRender(); ccmyInput.focus(); }
  else if (String(view).startsWith('room')) roomGo(view); // 토론 (room.js)
  else if (view === 'new') onlyHome();
  else { onlyWork(); let n = 0; ONLY.timer = setInterval(() => { onlyTick(); if (++n % 2 === 0) onlyLoad(); }, 1000); }
  onlyRender();
}
function onlyOpen(id) { // what openSession does while this screen is on
  S.unseen.delete(id); if (freshDone.delete(id)) renderSessBtn();
  CCMY.done = CCMY.done.filter((d) => d.id !== id);
  onlyGo(id);
}
// the app's shortcuts here: true = dealt with (what drives CCM's own screens does nothing)
function onlyAction(action, arg) {
  if (['palette', 'settings', 'keys', 'zoom'].includes(action)) return false;
  const ids = onlyWorks().flat().map((s) => s.sessionId), at = ids.indexOf(ONLY.view);
  if (action === 'new' || action === 'close') onlyGo('new');
  else if (action === 'search') openPalette();
  else if (action === 'needs') { const s = onlyWorks()[0].find((x) => needsInput(x) && x.sessionId !== ONLY.view); if (s) onlyOpen(s.sessionId); }
  else if (action === 'tab' && ids[arg - 1]) onlyOpen(ids[arg - 1]);
  else if ((action === 'next' || action === 'prev') && ids.length) onlyOpen(ids[(at + (action === 'next' ? 1 : at < 0 ? 0 : -1) + ids.length) % ids.length]);
  return true;
}
// [진행 중, 지난 일]
function onlyWorks(all = false) { // all: whatever PC the list is showing
  const S_ = S.sessions.filter((s) => (s.sessionId === ONLY.view || !schedQuiet(s)) && (all || !ONLY.pc || (ONLY.pc === '-' ? !isAway(s) : s.machine === ONLY.pc)));
  const rank = (s) => (needsInput(s) ? 0 : activity(s) === 'working' ? 1 : 2), by = (a, b) => (b.lastActivity || 0) - (a.lastActivity || 0);
  return [S_.filter((s) => s.live).sort((a, b) => rank(a) - rank(b) || by(a, b)), S_.filter((s) => !s.live).sort(by).slice(0, 30)];
}
const onlyDot = (s) => (needsInput(s) ? 'w' : activity(s) === 'working' ? 'r' : freshDone.has(s.sessionId) ? 'd' : '');
const ONLY_DOT = { w: '답을 기다림', r: '작업 중', d: '방금 끝남' };
function onlyRender() { // on every refresh of the session list
  if (!ONLY.on) return;
  const [now, past] = onlyWorks(), unread = CCMY.msgs.length && CCMY.msgs[CCMY.msgs.length - 1] !== CCMY.lastSeen && ONLY.view !== 'ccmy';
  if (typeof roomSide === 'function') roomSide();
  onlyNewIt.classList.toggle('on', ONLY.view === 'new'); onlyCcmyIt.classList.toggle('on', ONLY.view === 'ccmy'); onlyCcmyIt.lastChild.className = unread ? 'o-d w' : '';
  onlyUpd.hidden = $('#btn-update').hidden;
  getUsage().then((u) => { const say = JSON.stringify([u?.fiveHour, u?.sevenDay]); if (onlyUse.dataset.say === say) return; onlyUse.dataset.say = say;
    onlyUse.replaceChildren(...[['5시간', u?.fiveHour], ['7일', u?.sevenDay]].filter(([, w]) => typeof w?.pct === 'number').map(([t, w]) => el('div', { 'data-tip': `Claude 사용량 ${t} 창${w.resetsAt ? ` · ${fmtUntil(w.resetsAt) || '곧'} 뒤 초기화` : ''}` }, el('span', { text: t }), el('i', { class: w.pct >= 90 ? 'bad' : w.pct >= 70 ? 'warn' : '' }, el('b', { style: `width:${Math.min(100, w.pct)}%` })), el('span', { text: `${Math.round(w.pct)}%` })))); });
  const pcs = [...new Set(S.sessions.filter(isAway).map((s) => s.machine).filter(Boolean))];
  if (ONLY.pc && ONLY.pc !== '-' && !pcs.includes(ONLY.pc)) { ONLY.pc = ''; return onlyRender(); }
  const sig = JSON.stringify([ONLY.view, ONLY.pc, pcs, ...[now, past].map((l) => l.map((s) => [s.sessionId, s.name, s.madeById, s.profile, s.cwd, onlyDot(s), s.live || fmtAgo(s.lastActivity)]))]);
  if (sig !== ONLY.sig) { // rebuilt only when it changes: the poll must not swallow a click
    ONLY.sig = sig;
    // a session another one made (ccm-send new · 포크) sits right under its maker, set in, when the maker is in the same group
    const nest = (l) => { const ids = new Set(l.map((s) => s.sessionId)), kid = (s) => s.madeById && s.madeById !== s.sessionId && ids.has(s.madeById), out = []; const put = (s, sub) => { if (out.includes(s)) return; s.__sub = sub; out.push(s); for (const c of l) if (c.madeById === s.sessionId && c !== s) put(c, true); }; for (const s of l) if (!kid(s)) put(s, false); for (const s of l) put(s, false); return out; };
    const row = (s) => { const d = onlyDot(s); return el('button', { class: 'o-it o-s' + (s.__sub ? ' sub' : '') + (s.live ? ' two' : '') + (s.sessionId === ONLY.view ? ' on' : ''), 'data-tip': [s.__sub ? (s.fork ? '포크' : `${s.madeBy || '다른 세션'} 의 하위 세션`) : '', pickWho(s).alt, isAway(s) ? `원격 PC ${s.machine}` : '이 PC', shortPath(s.cwd)].filter(Boolean).join(' · '), onclick: () => onlyOpen(s.sessionId), oncontextmenu: (e) => onlyCtx(e, s) },
      s.__sub ? el('i', { class: 'o-sub', 'aria-hidden': 'true' }) : null, pickWho(s), el('span', { class: 'o-n' }, el('span', { text: s.name }), s.live ? el('small', {}, pickPc(s), el('span', { text: baseName(s.cwd) })) : null), s.live ? null : pickPc(s),
      d ? el('i', { class: 'o-d ' + d, role: 'img', 'aria-label': ONLY_DOT[d] }) : s.live ? null : el('time', { text: fmtAgo(s.lastActivity).replace(' 전', '') })); };
    const top = onlyList.scrollTop, pick = (v, t) => el('button', { class: ONLY.pc === v ? 'on' : '', 'aria-pressed': String(ONLY.pc === v), text: t, onclick: () => { ONLY.pc = v; onlyRender(); } });
    onlyList.replaceChildren(...(pcs.length ? [el('div', { class: 'o-pcs', role: 'group', 'aria-label': 'PC' }, pick('', '전체'), pick('-', '이 PC'), ...pcs.map((p) => pick(p, p)))] : []),
      ...(now.length ? [el('h5', { text: '진행 중' }), ...nest(now).map(row)] : []), ...(past.length ? [el('h5', { text: '지난 일' }), ...nest(past).map(row)] : []));
    onlyList.scrollTop = top;
  }
  if (ONLY.view === 'new') onlyNow(); else if (ONLY.view !== 'ccmy') onlyState();
}
function onlyCtx(e, s) {
  e.preventDefault();
  showMenu(e, [ctxItem(ICON.eye, '열기', () => onlyOpen(s.sessionId)), foreign(s) || s.local ? null : ctxItem(ICON.pen, '이름 변경…', () => renameFlow(s)), forkItem(s),
    s.job && !foreign(s) ? ctxItem(ICON.pin, s.pinned ? '핀 해제' : '핀 고정', () => api.setPinned(s.short, !s.pinned, s.profile).then(loadSessions)) : null,
    s.live && s.kind === 'background' ? ctxItem(ICON.stop, '끄기', () => act('stop', s), '기록은 그대로') : null, ctxSep(), ctxItem(ICON.tab, 'CCM에서 열기', () => onlyOff(s.sessionId))]);
}
// the box to type in: Enter sends, Shift+Enter is a new line
function onlyBox(placeholder, send, { left = [], right = [], skills } = {}) {
  const ta = el('textarea', { rows: '1', placeholder, 'aria-label': placeholder, onkeydown: (e) => { if (slash(e)) return; if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } }, oninput: () => box.fit() }), slash = pickSlash(ta, () => skills?.());
  const pics = el('div', { class: 'o-pics' }), att = ONLY.att = attachImages(ta, pics), // ONLY.att: the box on screen takes a marked page (mark.js)
     file = el('input', { type: 'file', accept: 'image/*', multiple: '', hidden: '', onchange: () => { att.take([...file.files]); file.value = ''; ta.focus(); } });
  const submit = async () => { const text = ta.value.trim(); if (!(text || att.list.length) || ta.disabled) return; ta.disabled = true; const ok = await send(text, att.list).catch((e) => { onlyNote(e.message); return false; }); ta.disabled = false; if (ok && ta.isConnected) { ta.value = ''; att.clear(); box.fit(); } if (ok) ONLY.drafts.delete(ta.__view); if (ta.isConnected) ta.focus(); };
  ta.value = ONLY.drafts.get(ONLY.view) || ''; ta.__view = ONLY.view;
  setTimeout(() => { if (ta.isConnected) { box.fit(false); ta.focus(); } });
  const box = pickFlow(ta, { top: [pics], left: [el('button', { class: 'pick-add', 'aria-label': '더하기', 'data-tip': '사진 · 스킬 넣기', onclick: (e) => pickMenu(e.currentTarget, [{ icon: svgIcon(ICON.camera), text: '사진 넣기', note: '붙여넣기나 끌어다 놓기도 됩니다', fn: () => file.click() },
    skills?.() ? { icon: svgIcon(ICON.spark), text: '스킬 고르기', note: '맨 앞에 / 를 쳐도 나옵니다', fn: () => { if (!ta.value.startsWith('/')) ta.value = ''; ta.value ||= '/'; ta.focus(); ta.dispatchEvent(new Event('input')); } } : null]) }, svgIcon(ICON.plus)), file, ...left], right: [...right, el('button', { class: 'ccmy-go', 'aria-label': '보내기', onclick: submit })] });
  return box;
}
// pictures go as files the session reads by path (a 원격 PC's session: files on that PC)
async function onlyPics(list, profile) {
  const out = []; for (const im of list) out.push(await api.saveImage(im.dataUrl, 'only', profile));
  return out;
}
const onlyWith = (text, files) => [text, files.length ? `[사진]\n${files.join('\n')}` : ''].filter(Boolean).join('\n\n');
const ONLY_PIC = /\n*\[사진\]\n((?:\S.*\.(?:png|jpg|webp|gif)\n?)+)$/; // what onlyWith put there: shown as a count
const onlyNote = (text, ...btns) => { const n = onlyMain.querySelector('.o-note'); if (n) n.replaceChildren(...(text ? [el('span', { text: text.replace(/^Error invoking remote method '[^']*': (Error: )?/, '') }), ...btns] : [])); };

// ---------- 새 일 ----------
const onlyWhere = () => (ONLY.cwd ? { cwd: ONLY.cwd, profile: ONLY.at || 'default' } : null);
// 「도표 만들기」 :: a kind picked under the box goes with the request; how each is drawn is the ccm-show skill's diagram.md (src/ccmshow.js)
const MAKE = [['흐름도', '결재 · 업무 절차', '<rect x="44" y="3" width="32" height="12" rx="3"/><path d="M60 15v6M60 21l-17 10 17 10 17-10zM43 31H22v10M77 31h21v10"/><rect x="8" y="42" width="28" height="12" rx="3"/><rect x="84" y="42" width="28" height="12" rx="3"/>', '휴가 신청 절차를 그려 줘. 3일이 넘으면 본부장 승인도 받아야 해.'],
  ['부서별 흐름', '담당이 나뉜 일', '<path d="M6 4h108v50H6zM6 21h108M6 37h108"/><circle cx="26" cy="12.5" r="4"/><circle cx="56" cy="29" r="4"/><circle cx="90" cy="45.5" r="4"/><path d="M30 12.5h26V25M60 29h30v12"/>', '신규 입사자 온보딩을 인사팀 · 총무팀 · 소속 팀으로 나눠 그려 줘.'],
  ['시스템 구성도', '서버 · 데이터 흐름', '<rect x="44" y="3" width="32" height="12" rx="3"/><rect x="10" y="24" width="28" height="12" rx="3"/><rect x="46" y="24" width="28" height="12" rx="3"/><rect x="82" y="24" width="28" height="12" rx="3"/><ellipse cx="60" cy="46" rx="16" ry="4"/><path d="M44 46v6c0 5 32 5 32 0v-6"/>', '이 폴더의 코드를 보고 시스템 구성도를 그려 줘.'],
  ['조직도', '팀 · 보고 체계', '<rect x="46" y="3" width="28" height="12" rx="3"/><path d="M60 15v17M22 32v-9h76v9"/><rect x="8" y="32" width="28" height="12" rx="3"/><rect x="46" y="32" width="28" height="12" rx="3"/><rect x="84" y="32" width="28" height="12" rx="3"/>', '우리 회사 조직도를 그려 줘. 대표이사 아래에 '],
  ['일정표', '단계 · 기간', '<path d="M8 6v48M8 54h106"/><rect x="14" y="10" width="38" height="8" rx="3"/><rect x="38" y="23" width="44" height="8" rx="3"/><rect x="70" y="36" width="38" height="8" rx="3"/>', '1월부터 6월까지 프로젝트 일정표를 그려 줘. 1월은 ']];
function onlyMake(chip) {
  const set = (name) => { ONLY.make = name; chip.hidden = !name; chip.textContent = name ? `도표 · ${name} ×` : ''; chip.setAttribute('aria-label', `도표 · ${name} 빼기`); for (const b of box.querySelectorAll('.o-kind')) b.setAttribute('aria-pressed', String(b.dataset.k === name)); };
  chip.onclick = () => { set(''); onlyMain.querySelector('textarea').focus(); };
  const box = el('div', { class: 'o-make' }, el('h5', { text: '도표 만들기' }), el('div', { class: 'o-kinds' }, ...MAKE.map(([name, hint, art, eg]) => {
    const b = el('button', { class: 'o-kind', 'data-k': name, onclick: () => { const ta = onlyMain.querySelector('textarea'), on = ONLY.make !== name; set(on ? name : ''); if (!ta.value.trim() || MAKE.some((m) => m[3] === ta.value)) { ta.value = on ? eg : ''; ta.dispatchEvent(new Event('input')); ta.focus(); if (on) ta.setSelectionRange(/ $/.test(eg) ? eg.length : 0, eg.length); } else ta.focus(); } }, el('i', { 'aria-hidden': 'true' }), el('b', { text: name }), el('small', { text: hint }));
    b.firstChild.innerHTML = `<svg viewBox="0 0 120 58">${art}</svg>`; return b; })));
  set(''); return box;
}
function onlyHome() {
  const dir = pickBtn('p-dir', '어느 PC 의 어느 폴더에서 할지', (at) => {
    const seen = new Set(), by = new Map([['', []]]);
    for (const s of [...S.sessions].sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0))) {
      if (foreign(s) || !s.cwd || /[\\/]\.claude[\\/]worktrees[\\/]/.test(s.cwd) || !(s.profile === 'default' || /^@[^/]+$/.test(s.profile))) continue; // Claude's own profile, here or on a 원격 PC
      const p = isAway(s) ? s.profile : '', key = `${p}:${s.cwd}`; if (seen.has(key)) continue; seen.add(key);
      if (!by.has(p)) by.set(p, []); if (by.get(p).length < (p ? 6 : 8)) by.get(p).push(s.cwd);
    }
    if (ONLY.cwd && !seen.has(`${ONLY.at}:${ONLY.cwd}`)) (by.get(ONLY.at) || by.get('')).unshift(ONLY.cwd);
    const set = (cwd, p) => { ONLY.cwd = cwd; ONLY.at = p; face(); };
    pickMenu(at, [{ icon: ccmyIcon(), text: 'CCMy가 고르기', note: '일을 듣고 알맞은 폴더를 찾거나 만듭니다', on: !ONLY.cwd, fn: () => set('', '') },
      ...[...by].flatMap(([p, l]) => (l.length ? [{ title: p ? `원격 PC ${p.slice(1)}` : '이 PC' }, ...l.map((d) => ({ icon: svgIcon(p ? ICON.pc : ICON.folder), text: baseName(d), note: shortPath(d), on: ONLY.cwd === d && ONLY.at === p, fn: () => set(d, p) }))] : [])),
      { icon: svgIcon(ICON.plus), text: '다른 폴더…', fn: async () => { const d = await api.pickDir(); if (d) set(d, ''); } }]);
  });
  const face = () => pickFace(dir, ...(ONLY.cwd ? [svgIcon(ONLY.at ? ICON.pc : ICON.folder), el('span', { text: (ONLY.at ? `${ONLY.at.slice(1)} · ` : '') + baseName(ONLY.cwd) })] : [svgIcon(ICON.folder), el('span', { text: '폴더는 CCMy가 고르기' })]));
  face();
  const o = pickOpts(pickNew, pickNewSet, '다음에 새로 시작하는 일에도 이대로 씁니다');
  const chip = el('button', { class: 'o-chip', hidden: '' }), make = LAB_ON.has('browser') ? onlyMake(chip) : (ONLY.make = ''); // drawn and shown through ccm-show, which comes with 브라우저 조작
  onlyMain.replaceChildren(el('div', { class: 'o-top' }), el('div', { class: 'o-scroll' }, el('div', { class: 'o-col o-home' }, el('div', { class: 'o-hi' }, ccmyIcon(), el('span', { text: '무엇을 만들어 볼까요?' })),
    onlyBox('맡길 일을 적어 주세요', onlyStart, { left: [dir, chip], right: [o.model, o.perm], skills: onlyWhere }), el('div', { class: 'o-note', role: 'status' }), make || '', el('div', { class: 'o-now' }), el('div', { class: 'o-late' }))));
  onlyNow();
}
function onlyNow() {
  const box = onlyMain.querySelector('.o-now'); if (!box) return;
  onlyLate();
  const list = onlyWorks(true)[0].filter((s) => onlyDot(s)).slice(0, 6), sig = JSON.stringify(list.map((s) => [s.sessionId, s.name, onlyDot(s), s.job?.needs, s.job?.detail, ccmyWait(s)]));
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.replaceChildren(...(list.length ? [el('h5', { text: '지금 돌아가는 일' }), ...list.map((s) => { const d = onlyDot(s); return el('button', { class: 'o-li', onclick: () => onlyOpen(s.sessionId) }, pickWho(s), el('b', { text: s.name }), pickPc(s),
    el('span', { text: d === 'w' ? s.job?.needs || '답을 기다리고 있습니다' : d === 'r' ? s.job?.detail || '작업 중' : '끝났습니다' }), d === 'w' ? el('em', { class: 'o-bt p', text: '답하기' }) : el('em', { text: d === 'r' ? '작업 중' : ccmyAgo(s.lastActivity || Date.now()) }), el('i', { class: 'o-d ' + d })); })] : []));
}
function onlyLate() { // the last three that answered and are at rest: what each said
  const box = onlyMain.querySelector('.o-late'); if (!box) return;
  const list = S.sessions.filter((s) => s.lastReply && !onlyDot(s) && !s.madeBy && !s.sched).sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0)).slice(0, 3), sig = JSON.stringify(list.map((s) => [s.sessionId, s.name, s.lastReply, fmtAgo(s.lastActivity)]));
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.replaceChildren(...(list.length ? [el('h5', { text: '최근에 한 일' }), el('div', { class: 'o-cards' }, ...list.map((s) => el('button', { class: 'o-lc', onclick: () => onlyOpen(s.sessionId) },
    el('p', { text: ccmyPlain(s.lastReply).replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 220) }), el('span', {}, pickWho(s), el('b', { text: s.name }), pickPc(s), el('time', { text: fmtAgo(s.lastActivity) })))))] : []));
}
async function onlyStart(text, pics) {
  if (!(ONLY.cwd && ONLY.at) && await needClaude()) return false;
  if (ONLY.make) text += `\n\n(도표 · ${ONLY.make} :: ccm-show 스킬의 diagram.md 를 먼저 읽고 그대로 따라 SVG 로 그려, ccm-show 로 띄워 주세요)`;
  if (!ONLY.cwd) { ONLY.drafts.delete('new'); onlyMain.querySelector('textarea').value = ''; onlyGo('ccmy'); ccmyAsk(text, pics.slice()); return true; }
  onlyNote('시작하는 중…');
  const cwd = ONLY.cwd, at = ONLY.at, o = pickNew(), files = await onlyPics(pics, at || undefined), full = onlyWith(text, files);
  const r = await api.newSession({ ...o, name: text.split('\n')[0].replace(/^[-\s/]+/, '').slice(0, 40).trim(), ...(at ? { profile: at } : {}), cwd, prompt: full });
  if (!r.ok) { onlyNote(r.untrusted ? 'Claude Code가 아직 신뢰하지 않는 폴더입니다. CCM에서 이 폴더로 한 번 열어 확인해 주세요.' : r.output || '시작하지 못했습니다', r.untrusted ? onlyBtn('CCM에서 열기', () => { onlyOff(); openNewSession(cwd); }) : ''); return false; }
  let s = null;
  for (let i = 0; i < 10 && !s; i++) { await ccmyChanged(r.id); s = S.sessions.find((x) => x.short === r.id && (at ? x.profile === at : !isAway(x))); if (!s) await new Promise((ok) => setTimeout(ok, 500)); }
  if (!s) { onlyNote('시작했습니다. 잠시 뒤 왼쪽 목록에 나옵니다.'); return true; }
  ONLY.first = { id: s.sessionId, ...o };
  if (ONLY.on && ONLY.view === 'new') { onlyMain.querySelector('textarea').value = ''; onlyOpen(s.sessionId); ONLY.pend = { text: onlyShown(full), at: Date.now() }; }
  return true;
}

// ---------- one session's conversation ----------
// what another session or CCM itself put into this conversation (ccm-send: 「[보낸 세션 (id) → 이 세션] …」, CCM's 「(알림) [CCM → …] …」):
// the user did not type it, so it is no bubble of theirs → { from, kind: 알림 | 회신 | 메시지, text } (the how-to-reply line left out)
function onlyFrom(text) {
  const m = /^(\(알림\)\s*)?\[(.+?)(?: \([0-9a-f]{8}\))? → [^\]]+\]\s*([\s\S]*)$/.exec(text); if (!m) return null;
  const body = m[3].replace(/\n?\(결과를 돌려줄 때는 ccm-send 스킬로[^\n]*\)\s*$/, '').trim(), kind = m[1] || /^\(알림\)/.test(body) ? '알림' : /^\(회신\)/.test(body) ? '회신' : '메시지';
  return { from: m[2], kind, text: body.replace(/^\((알림|회신)\)\s*/, '') };
}
const ONLY_MAKE = /\n*\((도표 · [^:\n]+?) :: [^\n]*\)[ \t]*(?=\n|$)/; // what 「도표 만들기」 adds under the request (onlyStart)
const ONLY_SYS = /<(system-reminder|task-notification|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g;
const ONLY_TOOL = { Bash: '명령', Read: '파일 읽기', Edit: '파일 고치기', MultiEdit: '파일 고치기', Write: '파일 고치기', Grep: '찾기', Glob: '찾기', WebSearch: '웹 찾기', WebFetch: '웹 읽기', Agent: '도우미', Task: '도우미' };
const onlyShown = (text) => runShown(text).replace(ONLY_PIC, (_, l) => `\n(사진 ${l.trim().split('\n').length}장)`).replace(/\[Image #\d+\]\s*/g, '').replace(/\n*\[사진\]\s*$/, '').replace(ONLY_MAKE, '\n($1)').trim(); // a path pasted into the terminal becomes [Image #1]
// what the user said: its pictures small under the words (main.js shots:thumb — files of this PC's own shots folder; one on another PC
// or gone stays the count 「(사진 n장)」). A slot has its size before the picture comes, so nothing moves. Pressed: large, in the browser pane
const ONLY_TH = new Map(); // path → Promise<{ url, width, height } | null>
// a phrase picked in a document (mdview.js): shown as a quote with its place, the request under it
const ONLY_DOC = /^\[(?:문서|도표)에서 고른 부분\] (.+) · (\d+(?:~\d+)?번째 줄|도형 \S+|전체)\n((?:>.*\n?)+)\n([\s\S]*)$/;
function onlyMe(b) {
  const q = ONLY_DOC.exec(b.me || '');
  if (q) return el('div', { class: 'ccmy-msg me' }, el('div', { class: 'o-quote' }, el('small', { text: `${baseName(q[1])} · ${q[2]}`, 'data-tip': q[1] }), el('div', { text: q[3].replace(/^> ?/gm, '').trim() })), el('div', { text: q[4].replace(/\n\((?:이 파일에서 고른|이 도표 ::|질문입니다\.)[^\n]*\)\s*$/, '').trim() }));
  if (!b.pics?.length) return el('div', { class: 'ccmy-msg me', text: b.me });
  const say = b.me.replace(/\n?\(사진 \d+장\)$/, ''), box = el('div', { class: 'o-thumbs' }), no = el('div', { class: 'o-thumb-no' });
  let gone = 0;
  for (const f of b.pics) {
    const slot = el('button', { type: 'button', 'aria-label': '보낸 사진 · 크게 보기', 'data-tip': '누르면 브라우저 칸에 크게 엽니다', onclick: () => onlyBrowser('file://' + f.split('/').map(encodeURIComponent).join('/')) });
    box.append(slot);
    if (!ONLY_TH.has(f)) ONLY_TH.set(f, api.shotThumb(f).catch(() => null));
    ONLY_TH.get(f).then((t) => { if (t) slot.append(el('img', { src: t.url, alt: '' })); else { slot.remove(); no.textContent = `(사진 ${++gone}장)`; } });
  }
  return el('div', { class: 'ccmy-msg me' }, say ? el('div', { text: say }) : null, box, no);
}
// (<pasted_content>: the marks Claude Code puts round a long paste)
// turns → [{ me | say | note: text } | { acts: [turn…] }]: tool calls in a row become one folded line
function onlyBlocks(turns) {
  const out = [];
  for (const t of turns) {
    if (t.kind === 'compact') { out.push({ i: t.i, note: '대화가 길어져 여기서 앞부분을 요약하고 이어 갑니다' }); continue; }
    if (t.role === 'tool') { const last = out[out.length - 1]; if (last?.acts) last.acts.push(t); else out.push({ i: t.i, acts: [t] }); } else if (t.role === 'assistant') out.push({ i: t.i, say: t.text, uuid: t.uuid });
    else if (t.role === 'user') { const text = String(t.text || '').replace(ONLY_SYS, '').replace(/<\/?pasted_content id="[^"]*">\n?/g, '').trim(); if (/^\[Request interrupted/.test(text)) out.push({ i: t.i, note: '중지했습니다' }); else if (onlyFrom(text)) out.push({ i: t.i, from: onlyFrom(text) });
      else if (text || t.images) out.push({ i: t.i, ts: t.ts, pics: (ONLY_PIC.exec(text)?.[1] || '').trim().split('\n').filter(Boolean), me: [onlyShown(text), t.images ? `(사진 ${t.images}장)` : ''].filter(Boolean).join('\n') }); }
  }
  return out;
}
const onlyActs = (acts) => { const n = new Map(); for (const t of acts) { const k = ONLY_TOOL[t.name] || '도구'; n.set(k, (n.get(k) || 0) + 1); } return [...n].map(([k, v]) => `${k} ${v}번`).join(', '); };
function onlyWork() {
  const s = onlySess(), id = ONLY.view;
  onlyMain.replaceChildren(el('div', { class: 'o-top' }, s ? pickWho(s) : null, el('b', { text: s?.name || '세션' }), el('span', { class: 'o-gap' }), el('button', { class: 'o-link o-brb', 'data-tip': '이 세션의 브라우저 칸을 엽니다', onclick: () => (brOn(onlySess()) && !brOn(onlySess()).mini ? onlyBrowserOff() : onlyBrowser()) }, svgIcon(ICON.globe), '브라우저'), el('button', { class: 'o-link', 'data-tip': '원래 화면의 이 세션 탭으로 갑니다', onclick: () => onlyOff(id) }, svgIcon(ICON.tab), 'CCM에서 열기')),
    el('div', { class: 'o-scroll' }, el('div', { class: 'o-col o-thread' }, el('div', { class: 'o-dim', text: '대화 불러오는 중…' })), el('div', { class: 'o-col o-result' })),
    el('div', { class: 'o-dock' }, el('div', { class: 'o-col' }, el('div', { class: 'o-ask' }), el('div', { class: 'o-todo' }), el('div', { class: 'o-prog' }), el('div', { class: 'o-note', role: 'status' }), el('div', { class: 'o-reply', role: 'group', 'aria-label': '바로 답하기' }), onlyBox('이어서 할 말을 적어 주세요', (text, pics) => onlySend(id, text, pics), onlyTools(id)), s ? onlyAt(s) : null)));
  onlyLoad();
}
// under the box: where this session works — its folder (the project's name; a worktree's folder is in the tip), which PC, the branch
function onlyAt(s) {
  const dir = sessionDir(s) || s.cwd || '', here = !isAway(s);
  const folder = el('button', { class: 'o-link', 'data-tip': `${shortPath(dir)}\n누르면 경로 복사 · 폴더 열기`, onclick: (e) => pickMenu(e.currentTarget, [{ title: shortPath(dir) },
    { icon: svgIcon(ICON.copy), text: '경로 복사', fn: () => navigator.clipboard.writeText(dir).then(() => onlyNote('폴더 경로를 복사했습니다.')) },
    here ? { icon: svgIcon(ICON.folder), text: isMac ? 'Finder에서 열기' : '탐색기에서 열기', fn: () => api.treeReveal(dir) } : null,
    here ? { icon: svgIcon(ICON.tab), text: '워크스페이스에서 보기', note: 'Command 모드로 갑니다', fn: () => { onlyOff(); showProject(sessionHome(s)); } } : null]) }, svgIcon(ICON.folder), projName(s) || baseName(dir) || '폴더 없음');
  return el('div', { class: 'o-at' }, folder, el('span', { class: 'o-where', 'data-tip': here ? '이 PC 에서 도는 세션' : `원격 PC ${s.machine || s.profile.slice(1)} 에서 도는 세션` }, svgIcon(ICON.pc), here ? '로컬' : s.machine || s.profile.slice(1).split('/')[0]),
    brName(s) ? el('span', { class: 'o-branch', text: brName(s), 'data-tip': '이 세션이 일하는 git 브랜치' }) : null);
}
// model · 생각 깊이 · 권한 of a session: what is picked goes on with the next message (its respawn, so the user's own defaults stay as they are)
function onlyTools(id) {
  const s = onlySess(); if (!s) return {};
  const now = () => S.sessions.find((x) => x.sessionId === id) || s, ctx = el('span', { class: 'o-meter', role: 'meter', 'aria-label': '컨텍스트 사용량', 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: '' }, el('i')); // how full the conversation is: a small track, the numbers in its tip
  if (foreign(s) || (s.live && s.kind !== 'background') || !(s.profile === 'default' || /^@[^/]+$/.test(s.profile))) return { right: [el('span', { class: 'o-ctx', text: modelLabel(s.lastModel || '') }), ctx], skills: foreign(s) ? null : () => ({ cwd: s.cwd, profile: s.profile }) };
  const get = () => { const w = ONLY.opt.get(id) || {}; return { last: now().lastModel || (ONLY.first?.id === id && ONLY.first.model) || '', model: w.model || '', effort: w.effort || now().job?.effort || '', permissionMode: w.permissionMode || now().permissionMode || '' }; };
  const o = pickOpts(get, (part) => { ONLY.opt.set(id, { ...ONLY.opt.get(id), ...part }); onlyNote('다음 말을 보낼 때 이 세션을 다시 켜서 적용합니다.'); }, '이 세션에만, 다음 말부터 적용됩니다');
  ONLY.tools = { id, draw: () => { o.draw(); const x = now(), win = x.ctxWindow || (/haiku-4/.test(x.lastModel || '') ? 200000 : 1000000), pct = x.lastContext ? Math.round(x.lastContext / win * 100) : 0; const man = (n) => (n >= 10000 ? `${Math.round(n / 10000)}만` : `${Math.max(1, Math.round(n / 1000))}천`);
    ctx.hidden = !pct; ctx.classList.toggle('warn', pct >= 80); ctx.setAttribute('aria-valuenow', String(pct)); ctx.firstChild.style.width = `${Math.min(100, pct)}%`;
    ctx.dataset.tip = `컨텍스트 ${man(x.lastContext || 0)} / ${man(win)} (${pct}%)\n${pct >= 80 ? '곧 가득 찹니다. ' : ''}가득 차면 Claude 가 앞부분을 요약하고 이어 갑니다.`; } };
  ONLY.tools.draw();
  return { right: [o.model, ctx, o.perm], skills: () => ({ cwd: s.cwd, profile: s.profile }) };
}
async function onlyLoad() {
  const id = ONLY.view, s = onlySess(); if (!s || !ONLY.on || ONLY.loading === id) return;
  ONLY.loading = id;
  try {
    const wait = s.state === 'blocked' || s.job?.needs;
    const [r, menu] = await Promise.all([api.transcript(id, { limit: ONLY_TURNS }).catch(() => null), wait ? api.onlyMenu(id).catch(() => null) : null]);
    if (ONLY.view !== id || !ONLY.on) return; // moved on while reading
    const total = r?.total || 0, box = onlyMain.querySelector('.o-scroll'), th = onlyMain.querySelector('.o-thread');
    const stick = ONLY.n === -1 || box.scrollHeight - box.scrollTop - box.clientHeight < 80; // before the card below takes its room
    if (JSON.stringify(menu) !== JSON.stringify(ONLY.menu)) { ONLY.menu = menu; onlyMenu(s, menu); }
    if (ONLY.pend && r?.turns.some((t) => t.role === 'user' && Date.parse(t.ts) > ONLY.pend.at - 5000)) ONLY.pend = null;
    const blocks = onlyBlocks(r?.turns || []), end = blocks[blocks.length - 1], got = !!end?.me && !ONLY.pend && activity(s) === 'working'; // got: the session has it, nothing said or done yet
    ONLY.doing = onlyDoing(end); onlyState(); onlyReplies(s, end, menu); if (stick) box.scrollTop = box.scrollHeight;
    onlyResult(s, r?.turns || [], total, menu); onlyTodo(s, r?.todo || []);
    const key = `${total}:${ONLY.pend?.at || ''}:${!!ONLY.pend?.sending}:${got}`; if (key === ONLY.n) return; // nothing new: leave the scroll and any open line alone
    const open = new Set([...th.querySelectorAll('details[open]')].map((d) => d.dataset.i)), top = box.scrollTop;
    ONLY.n = key;
    const f = document.activeElement, keep = th.contains(f); // before the rows: making them already moves a running terminal
    const rows = blocks.map((b) => b.from ? el('div', { class: 'o-from' }, el('div', { class: 'o-from-head' }, svgIcon(b.from.kind === '알림' ? ICON.bell : ICON.tab), b.from.kind === '알림' ? `${b.from.from} 알림` : `${b.from.from} 세션이 보낸 ${b.from.kind}`), el('div', { class: 'o-from-body', tabindex: '0', text: b.from.text })) : b.me ? onlyMe(b) : b.note ? el('div', { class: 'o-dim', text: b.note }) : b.say ? el('div', { class: 'ccmy-msg' }, runBlocks(mdBody(b.say), `${id}:${b.i}`, s, (text) => onlySend(id, text, [])), forkBtn(s, b.uuid))
      : el('details', { class: 'o-acts', 'data-i': String(b.i), ...(open.has(String(b.i)) ? { open: '' } : {}) }, el('summary', { text: onlyActs(b.acts) }), ...b.acts.map((t) => el('div', { text: `${t.name} · ${t.text}` }))));
    if (ONLY.pend) rows.push(...onlyPend()); else if (got) rows.push(onlySent('세션이 받음'));
    th.replaceChildren(...(rows.length ? rows : [el('div', { class: 'o-dim', text: '아직 대화가 없습니다' })]));
    if (keep && f.isConnected) f.focus({ preventScroll: true }); // typing in a command's terminal (runcmd.js)
    box.scrollTop = stick ? box.scrollHeight : top;
  } finally { if (ONLY.loading === id) ONLY.loading = null; }
}
// ---------- what came of the last request: a card under the answer ----------
async function onlyResult(s, turns, total, menu) {
  const key = `${total}:${activity(s) === 'working' || !!ONLY.pend || !!menu}`, box = onlyMain.querySelector('.o-result');
  if (ONLY.res?.key === key || !turns.length) return;
  const mine = ONLY.res = { key };
  if (key.endsWith('true')) return box.replaceChildren(); // not done yet
  const blocks = onlyBlocks(turns), at = blocks.findLastIndex((b) => b.me), from = at < 0 ? turns[0].i : blocks[at].i, last = turns.filter((t) => t.i >= from);
  const since = Date.parse(last[0]?.ts), until = Date.parse(last.findLast((t) => t.ts)?.ts);
  if (at === blocks.length - 1) return box.replaceChildren(); // nothing answered yet
  mine.test = last.findLast((t) => t.test && t.role === 'result')?.test;
  mine.url = s.machine ? null : /https?:\/\/(?:localhost|127\.0\.0\.1):\d+[^\s)"'`<>\]*]*/.exec(last.findLast((t) => t.role === 'assistant')?.text || '')?.[0];
  mine.diff = await api.onlyDiff({ cwd: s.cwd, since, until, profile: s.profile }).catch(() => null);
  if (ONLY.res !== mine) return;
  const row = (icon, text, more, onclick, cls = '') => el('button', { class: 'o-rr ' + cls, onclick }, svgIcon(ICON[icon]), el('span', { text }), el('em', { text: more }));
  // the documents it wrote (its own Write · Edit, and what git saw): one row each, opened as a page (mdview.js)
  const docs = s.machine ? [] : [...new Set([...last.filter((x) => x.role === 'tool' && /^(Write|Edit|MultiEdit)$/.test(x.name)).map((x) => String(x.text)), ...(mine.diff?.files || []).filter((f) => !f.gone && mine.diff.top).map((f) => `${mine.diff.top}/${f.path}`)])].filter((f) => /^(\/|[A-Za-z]:)[^\n]*\.(md|markdown|mdx|svg)$/i.test(f)).slice(0, 4);
  const d = mine.diff, t = mine.test, unit = t?.unit || '개', page = BR.get(s.sessionId)?.tabs.length;
  const rows = [
    d?.count ? row('code', `바뀐 파일 ${d.count}개`, `${d.add}줄 추가, ${d.del}줄 삭제`, () => onlyPaneShow('diff')) : null,
    t ? row(t.fail ? 'x' : 'check', t.fail ? `테스트 ${t.fail}${unit} 실패, ${t.pass}${unit} 통과` : `테스트 ${t.pass}${unit} 통과`, '출력 보기', () => onlyPaneShow('test'), t.fail ? 'bad' : '') : null,
    ...docs.map((f) => row('doc', baseName(f), /\.svg$/i.test(f) ? '그림 보기' : '문서 보기', () => mdShow(s.sessionId, f))),
    mine.url || page ? row('eye', mine.url ? `${mine.url.replace(/^https?:\/\//, '').slice(0, 60)} 미리보기` : '브라우저 칸에 띄운 화면', '열기', () => onlyBrowser(mine.url)) : null].filter(Boolean);
  const sc = onlyMain.querySelector('.o-scroll'), stick = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
  box.replaceChildren(...(rows.length ? [el('div', { class: 'o-card' }, ...rows)] : []),
    ...(d?.open && onlyVia(s) ? [el('div', { class: 'o-bts' }, onlyBtn('커밋해 달라고 하기', (e) => { e.target.disabled = true; onlySend(s.sessionId, '지금까지 바뀐 것을 커밋해 주세요.', []).then((ok) => { e.target.disabled = !!ok; }, (err) => { e.target.disabled = false; onlyNote(err.message); }); }))] : []));
  if (stick) sc.scrollTop = sc.scrollHeight;
  if (!onlySide.hidden) onlyPaneShow(onlySide.dataset.what);
}
function onlyPaneShow(what) { // 'diff' · 'test'
  const { diff, test } = ONLY.res || {};
  if (!(what === 'diff' ? diff?.count : test)) { onlySide.hidden = true; return; }
  if (brOn(onlySess()) && !brOn(onlySess()).mini) onlyBrowserOff();
  const same = !onlySide.hidden && onlySide.dataset.what === what, old = onlySide.querySelector('.o-files'), top = same && old ? old.scrollTop : 0;
  const sc = onlyMain.querySelector('.o-scroll'), stick = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
  onlySide.dataset.what = what; onlySide.hidden = false; if (stick) sc.scrollTop = sc.scrollHeight; // narrower: the card stays in sight
  const kind = { '+': 'a', '-': 'm', '@': 'h' };
  const files = what === 'diff' ? diff.files.map((f, i) => el('details', i < 8 && f.text.length < 12000 ? { open: '' } : {}, el('summary', {}, el('b', { text: f.path }), f.fresh ? el('span', { text: '새 파일' }) : f.gone ? el('span', { text: '지움' }) : null, f.add ? el('ins', { text: `+${f.add}` }) : null, f.del ? el('del', { text: `−${f.del}` }) : null),
    f.text ? el('pre', {}, ...f.text.split('\n').map((l) => el('code', { class: kind[l[0]] || '', text: l || ' ' }))) : el('div', { class: 'o-dim', text: f.cut ? '바뀐 것이 많아 내용은 뺐습니다' : '보여 줄 글이 없습니다 (이름만 바뀜 · 그림 등)' }), f.cut && f.text ? el('div', { class: 'o-dim', text: '길어서 뒤를 잘랐습니다' }) : null))
    : [el('pre', { class: 'o-out', text: test.tail })];
  if (what === 'diff' && diff.count > diff.files.length) files.push(el('div', { class: 'o-dim', text: `나머지 ${diff.count - diff.files.length}개는 뺐습니다` }));
  onlySide.replaceChildren(el('div', { class: 'o-top' }, el('b', { text: what === 'diff' ? '바뀐 코드' : '테스트 출력' }), what === 'diff' ? el('span', { class: 'o-path', text: '마지막으로 말한 뒤 이 폴더에서 바뀐 것' }) : null, el('span', { class: 'o-gap' }), el('button', { class: 'o-link', text: '닫기', onclick: () => { onlySide.hidden = true; } })),
    el('div', { class: 'o-files' }, ...files));
  onlySide.querySelector('.o-files').scrollTop = top;
}
// the session's browser pane, beside the conversation (browser.js syncBrowserPane → onlyPane)
function onlyBrowser(url) { const s = onlySess(); if (!s) return; const b = brState(s); b.open = true; b.mini = null; syncBrowserPane(); if (url) go(b, url); }
function onlyBrowserOff() { const b = brOn(onlySess()); if (b) { b.open = false; b.mini = null; } syncBrowserPane(); }
function onlyPane(open) {
  const sc = onlyMain.querySelector('.o-scroll'), stick = sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
  document.documentElement.classList.toggle('only-br', open); if (open) onlySide.hidden = true; if (stick) sc.scrollTop = sc.scrollHeight;
  onlyMain.querySelector('.o-brb')?.classList.toggle('on', open); }
const onlySent = (text) => el('div', { class: 'o-sent', text });
const onlyPend = () => [((m) => { m.classList.add('o-pend'); return m; })(onlyMe({ me: ONLY.pend.text })), onlySent(ONLY.pend.sending ? '보내는 중…' : '전달함')];
// what the session is at, from the end of its conversation
// what the working line says, always in Korean: a tool call's own description is mostly English, so it is used only when it is Korean;
// a command is told by what it runs (first match, the weightier ones first)
const ONLY_CMD = [[/\b(npm|yarn|pnpm|bun) (run )?(release|deploy|publish)|gh release (create|upload)|vercel\b.*--prod/, '배포하는 중'], [/\bgit push/, '원격 저장소에 올리는 중'], [/\bgit commit/, '커밋하는 중'],
  [/(npm|yarn|pnpm|bun|uv|pip3?|brew|cargo) (install|add|sync|ci)\b/, '필요한 것을 설치하는 중'], [/\bbuild\b|\btsc\b|xcodebuild|electron-builder|\bmake\b/, '빌드하는 중'], [/ccm-show/, '화면에 띄우는 중'], [/ccm-send/, '다른 세션에 전하는 중'], [/ccm-browser/, '브라우저를 조작하는 중'],
  [/\bgh (pr|run|issue|api|release)/, 'GitHub 확인하는 중'], [/\bgit /, '변경 내용 확인하는 중'], [/\b(curl|wget)\b/, '웹에서 받아 오는 중'], [/^\s*(cd [^;&]+[;&]+\s*)?(grep|rg|find|ls|cat|head|tail|sed -n|wc)\b/, '파일을 살펴보는 중'], [/\b(python3?|node|npx|ruby|go run)\b/, '스크립트를 돌리는 중']];
function onlyDoing(b) {
  const t = b?.acts?.[b.acts.length - 1]; if (!t) return '생각하는 중';
  if (/[가-힣]/.test(t.desc || '')) return t.desc;
  const f = baseName(String(t.text || '').split('\n')[0]);
  if (t.name === 'Bash') return t.test ? '테스트를 돌리는 중' : ONLY_CMD.find(([re]) => re.test(t.text || ''))?.[1] || '명령을 실행하는 중';
  return { Read: `${f} 읽는 중`, Edit: `${f} 고치는 중`, MultiEdit: `${f} 고치는 중`, Write: `${f} 쓰는 중`, NotebookEdit: `${f} 고치는 중`, Grep: '코드에서 찾는 중', Glob: '파일 찾는 중', WebSearch: '웹에서 찾는 중', WebFetch: '웹 페이지 읽는 중', Agent: '도우미가 일하는 중', Task: '도우미가 일하는 중', Skill: '스킬을 불러오는 중', AskUserQuestion: '질문을 준비하는 중' }[t.name]
    || (/^(Task|Todo)/.test(t.name || '') ? '할 일을 정리하는 중' : '도구를 쓰는 중');
}
// answers to what it asked last, one click each (src/replies.js picks them); only where typed text could be sent now
async function onlyReplies(s, end, menu) {
  const box = onlyMain.querySelector('.o-reply'), id = s.sessionId, can = end?.say && !menu && !ONLY.pend && activity(s) !== 'working' && s.state !== 'blocked' && (onlyVia(s) || !(s.live || foreign(s)));
  const key = can ? end.say : ''; if (!box || box.__key === key) return;
  box.__key = key; box.replaceChildren(); if (!key) return;
  const list = await api.onlyReplies(key).catch(() => []);
  if (box.__key !== key || !box.isConnected) return; // moved on while a model was asked
  const sc = onlyMain.querySelector('.o-scroll'), stick = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
  box.replaceChildren(...list.map((text, i) => el('button', { class: i ? '' : 'p', text, onclick: () => onlySend(id, text, []).catch((e) => onlyNote(e.message)) })));
  if (stick) sc.scrollTop = sc.scrollHeight;
}
function onlyTick() { // the seconds on that line
  const e = onlyMain.querySelector('.o-prog time'), t = Number(e?.dataset.at); if (!t || document.documentElement.classList.contains('rest')) return;
  const n = Math.max(0, Math.round((Date.now() - t) / 1000)); e.textContent = n < 60 ? `${n}초` : n < 3600 ? `${Math.floor(n / 60)}분 ${n % 60}초` : `${Math.floor(n / 3600)}시간 ${Math.floor(n % 3600 / 60)}분`;
}
// ---------- 할 일 목록 카드 · 브라우저 썸네일 (진행 줄) ----------
// the session's own plan (data.js transcript → todo), over the progress line, while something of it is left. Folded: one line
function onlyTodo(s, list) {
  const box = onlyMain.querySelector('.o-todo'); if (!box) return;
  const done = list.filter((t) => t.status === 'completed').length, show = done < list.length; // only while something is left: a plan finished long ago is not news
  let fold = false; try { fold = localStorage.getItem('onlyTodoFold') === '1'; } catch { /* open */ }
  const key = JSON.stringify([show && list, fold]); if (box.dataset.key === key) return; box.dataset.key = key;
  if (!show) return box.replaceChildren();
  const now = list.find((t) => t.status === 'in_progress') || list.find((t) => t.status !== 'completed'), mark = (t) => el('i', { class: t.status === 'completed' ? 'ok' : t === now && activity(s) === 'working' ? 'ring' : 'wait' });
  const flip = () => { try { localStorage.setItem('onlyTodoFold', fold ? '0' : '1'); } catch { /* this time only */ } onlyTodo(s, list); onlyMain.querySelector('.o-todo button')?.focus(); };
  const n = el('small', { text: `${done} / ${list.length}` }), bar = el('div', { class: 'o-todo-bar' }, el('i', { style: `width:${Math.round(done / list.length * 100)}%` }));
  box.replaceChildren(fold
    ? el('button', { class: 'o-todo-fold', 'aria-expanded': 'false', 'aria-label': `할 일 ${done} / ${list.length} · 펼치기`, onclick: flip }, mark(now || list[list.length - 1]), el('span', { text: (now || list[list.length - 1]).text }), el('small', { text: `할 일 ${done} / ${list.length}` }), svgIcon(ICON.down))
    : el('div', { class: 'o-todo-card' }, el('button', { class: 'o-todo-head', 'aria-expanded': 'true', 'aria-label': '할 일 · 접기', onclick: flip }, el('b', { text: '할 일' }), n, svgIcon(ICON.down)),
      el('ul', {}, ...list.map((t) => el('li', { class: t.status === 'completed' ? 'done' : t === now ? 'now' : '' }, mark(t), el('span', { text: t.text })))), bar));
}
// the page the session's ccm-browser works on (browserctl.js thumb), small at the right of the progress line; over it (or focused) the
// page large, its address and the last things done. Pressed: the browser pane. Kept in memory, for sessions seen this run
const O_TH = new Map(); // session id → { img, url, did: [..3], at }
api.onBrowserThumb((t) => {
  const o = O_TH.get(t.sid) || { did: [] };
  O_TH.set(t.sid, { img: t.img || o.img, url: t.url || o.url, did: [t.did, ...o.did.filter((x) => x !== t.did)].filter(Boolean).slice(0, 3), at: t.at });
  if (ONLY.on && ONLY.view === t.sid) onlyThumb(onlySess());
});
function onlyThumb(s) {
  const box = onlyMain.querySelector('.o-thw'); if (!box || !s) return;
  const t = O_TH.get(s.sessionId), on = !!t?.img && t.at >= (workingSince.get(s.sessionId) || Date.now() - 60000) - 5000; // of this turn
  if (!on) { if (box.firstChild) box.replaceChildren(); return; }
  if (!box.firstChild) box.replaceChildren(el('button', { class: 'o-th', 'aria-label': '브라우저 화면 · 누르면 브라우저 칸 열기', onclick: () => onlyBrowser() }, el('img', { alt: '' })),
    el('div', { class: 'o-pv', role: 'tooltip' }, el('div', { class: 'o-pv-url' }, svgIcon(ICON.globe), el('span')), el('img', { alt: '지금 브라우저 화면' }), el('div', { class: 'o-pv-did' }, el('span'), el('button', { type: 'button', text: '크게 보기', onclick: () => onlyBrowser() }))));
  for (const i of box.querySelectorAll('img')) if (i.src !== t.img) i.src = t.img;
  box.querySelector('.o-pv-url span').textContent = (t.url || '').replace(/^https?:\/\//, '').slice(0, 80);
  const did = box.querySelector('.o-pv-did span'); did.replaceChildren(el('b', { text: t.did[0] || '' }), t.did.length > 1 ? ` · ${t.did.slice(1).join(' · ')}` : '');
}
function onlyState() { // the line above the box: sending · working (with 중지), stopped, or nothing
  const s = onlySess(), line = onlyMain.querySelector('.o-prog'); if (!s || !line) return;
  if (ONLY.tools?.id === s.sessionId) ONLY.tools.draw();
  const ttl = onlyMain.querySelector('.o-top b'); if (ttl.textContent !== s.name) ttl.textContent = s.name;
  const work = activity(s) === 'working', p = ONLY.pend, stop = work && !!onlyVia(s);
  if (work || p) {
    const say = p?.sending ? '보내는 중' : p && !work ? '답을 기다리는 중' : ONLY.doing || '생각하는 중', at = work && workingSince.get(s.sessionId) || p?.at || '';
    if (line.dataset.say !== `on${stop}`) { // built once: the words change inside it, so its motion never starts over
      line.dataset.say = `on${stop}`;
      line.replaceChildren(ccmyIcon('work'), el('span', { class: 'o-do' }), el('time'), el('div', { class: 'o-thw' }), stop ? onlyBtn('중지', () => { ONLY.stop = onlyKey(s, 'esc', null); }) : '');
    }
    const w = line.querySelector('span.o-do'); if (w.textContent !== say) w.textContent = say;
    line.querySelector('time').dataset.at = at; onlyTick(); onlyThumb(s); return;
  }
  const say = s.live ? '' : '꺼져 있습니다. 말을 보내면 다시 켜서 이어 갑니다.';
  if (line.dataset.say === say) return;
  line.dataset.say = say; line.replaceChildren(...(say ? [el('span', { text: say })] : []));
}
// how text and keys reach a session: its tab here, or the background attach client
const onlyVia = (s) => (ccmyTabVia(s) || (s.live && s.kind === 'background' ? 'bg' : null));
// shown at once, before the session has it; taken back when it could not be sent
async function onlySend(id, text, pics) {
  const mine = ONLY.pend = { text: [text, pics.length ? `(사진 ${pics.length}장)` : ''].filter(Boolean).join('\n'), at: Date.now(), sending: true }, th = onlyMain.querySelector('.o-thread'), box = onlyMain.querySelector('.o-scroll'), rep = onlyMain.querySelector('.o-reply');
  if (rep) { rep.__key = ''; rep.replaceChildren(); }
  if (th) { th.append(...onlyPend()); box.scrollTop = box.scrollHeight; } onlyState();
  let ok = false;
  try { return ok = await onlySendNow(id, text, pics, mine.at); } finally { if (!ok) { if (ONLY.pend === mine) ONLY.pend = null; if (ONLY.view === id) { for (const e of onlyMain.querySelectorAll('.o-pend, .o-pend + .o-sent')) e.remove(); ONLY.n = 0; onlyState(); onlyLoad(); } } }
}
async function onlySendNow(id, text, pics, at) {
  await ONLY.stop; // 중지 may still be clearing the text Claude Code put back (main.js only:key)
  const s = S.sessions.find((x) => x.sessionId === id); if (!s) throw new Error('세션을 찾지 못했습니다');
  const inCcm = onlyBtn('CCM에서 열기', () => onlyOff(id));
  // with a menu up, typed text + Enter would pick its first answer (allow)
  if (s.live && (s.state === 'blocked' || s.job?.needs)) {
    if (foreign(s)) { onlyNote('이 세션의 질문은 CCM에서 답해 주세요.', inCcm); return false; }
    if (await api.onlyMenu(id)) { onlyNote('위 질문에 먼저 답해 주세요.'); return false; }
  }
  const via = onlyVia(s);
  if (!via && (s.live || foreign(s))) { onlyNote(s.live ? '다른 터미널에서 실행 중인 세션이라 여기서 보낼 수 없습니다.' : '이 세션은 CCM에서 다시 켜 주세요.', inCcm); return false; }
  const want = ONLY.opt.get(id);
  if (want && s.live && activity(s) === 'working') { onlyNote('바꾼 모델 · 권한은 지금 하는 일이 끝나야 적용할 수 있습니다.', onlyBtn('바꾸지 않고 보내기', () => { ONLY.opt.delete(id); onlyState(); onlyNote('Enter 를 누르면 그대로 보냅니다.'); })); return false; }
  let to = s;
  if (!via || want) {
    onlyNote(want && via ? '바꾼 설정으로 다시 켜는 중…' : '다시 켜는 중…');
    if (want && s.kind === 'background') await api.sessionOpts({ ...want, name: s.name, sessionId: s.sessionId, profile: s.profile });
    const r = s.kind === 'background' ? await api.agentAction('respawn', s.short, s.profile) : await api.resumeBg({ ...want, sessionId: s.sessionId, cwd: s.cwd, name: s.name, profile: s.profile });
    if (!r.ok) { onlyNote(r.untrusted ? 'Claude Code가 아직 신뢰하지 않는 폴더입니다.' : r.output || '다시 켜지 못했습니다', inCcm); return false; }
    const short = r.id || s.short;
    to = null;
    for (let i = 0; i < 20 && !to; i++) { await loadSessions(); to = S.sessions.find((x) => x.short === short && x.profile === s.profile && x.live && x.kind === 'background'); if (!to) await new Promise((ok) => setTimeout(ok, 500)); }
    if (!to) { onlyNote('켰지만 아직 준비되지 않았습니다. 잠시 뒤 다시 보내 주세요.'); return false; }
  }
  const full = onlyWith([text, pickedBlock(id)].filter(Boolean).join('\n\n'), await onlyPics(pics, to.profile)); // + what was picked on the page
  ONLY.opt.delete(id);
  if (!want && (via === 'tab' || via === 'chat')) await ccmyTabSend(to.sessionId, full); else await api.ptySendToSession(to.short, to.cwd, full, to.profile);
  takePickedBlock(id);
  if (ONLY.on && ONLY.view === id) {
    if (to.sessionId !== id) { onlyMain.querySelector('textarea').value = ''; onlyOpen(to.sessionId); } // it went on as a copy
    onlyNote(''); ONLY.pend = { text: onlyShown(full), at }; onlyState(); onlyLoad();
  }
  return true;
}
function onlyMenu(s, m) { // the card for what the session is waiting on
  const box = onlyMain.querySelector('.o-ask'); if (!box) return;
  if (!m) return box.replaceChildren();
  const inCcm = onlyBtn('CCM에서 열기', () => onlyOff(s.sessionId)), can = onlyVia(s) && onlyVia(s) !== 'chat', key = (k) => () => onlyKey(s, k, m.id);
  const whole = !/… \(\d+자 생략\)$/.test(m.full || ''); // cut short: not to be allowed unseen
  if (m.kind === 'ask') return box.replaceChildren(el('div', { class: 'ccmy-msg confirm o-q' }, el('div', { class: 'ccmy-confirm-head', text: m.question || '질문이 있습니다' }),
    ...(can ? m.options.map((o, i) => el('button', { class: 'o-op', onclick: key(String(i + 1)) }, el('u', { text: String(i + 1) }), el('span', {}, el('b', { text: o }), m.desc[i] ? el('small', { text: m.desc[i] }) : null))) : []),
    el('div', { class: 'o-bts' }, can && m.options.length && m.options.length === m.desc.length ? null : inCcm, can ? onlyBtn('답하지 않기', key('esc'), 'g') : null)));
  const perm = m.kind === 'permission';
  box.replaceChildren(el('div', { class: 'ccmy-msg confirm' }, el('div', { class: 'ccmy-confirm-head', text: perm ? `${m.tool} 실행을 허용할까요?` : '계획을 확인해 달라고 합니다' }), perm ? el('pre', { text: m.full || m.summary }) : null,
    perm && !whole ? el('div', { class: 'o-dim', text: '내용이 길어 뒤가 잘렸습니다. 전체를 CCM에서 보고 답해 주세요.' }) : null,
    el('div', { class: 'o-bts' }, perm && can && whole ? onlyBtn('이번만 허용', key('1'), 'p') : inCcm, can ? onlyBtn('거절', key('esc'), 'g') : null)));
}
async function onlyKey(s, key, menuId) { // menuId: only while that very menu is still up (main.js); null = Esc to stop the work
  const via = onlyVia(s); onlyNote('');
  for (const b of onlyMain.querySelectorAll('.o-ask button')) b.disabled = true;
  try { await api.onlyKey({ sessionId: s.sessionId, short: s.short, cwd: s.cwd, profile: s.profile, tab: via === 'tab', key, menuId }); }
  catch (e) { onlyNote(e.message); }
  if (menuId) { ONLY.menu = null; await loadSessions(); }
  setTimeout(() => { if (ONLY.view === s.sessionId) { ONLY.menu = undefined; onlyLoad(); } }, menuId ? 900 : 300); // read again even if it is the same menu: its buttons come back
}
$('#btn-only').onclick = () => onlyOn(); // the toolbar's own way in (also the window icon in CCMy's head and the palette)
try { if (localStorage.getItem('ccmyOnly')) onlyOn(); } catch { /* starts on CCM */ }
