'use strict';
/* global cur, S, ONLY, $, el, api, LOOK, CCMY, isMac, needsInput, activity, foreign, freshDone, workingSince, renderSessBtn, shortPath, baseName, openSession, openNewSession, openLook, openPalette, loadSessions, mdBody, ccmyIcon, ccmyRoot, ccmyInput, ccmySvg, ccmyAsk, ccmyRender, ccmyThreadRender, ccmyPlace, ccmyChanged, ccmyNewOpts, ccmyTabVia, ccmyTabSend, ccmyWait, ccmyAgo, getUsage, attachImages, svgIcon, ICON, BR, brState, brOn, syncBrowserPane, go, pickedBlock, takePickedBlock */
// CCMy만 보기: the same window with CCM's own screens covered (they stay alive underneath: terminals, polling and what CCMy asks of
// the page keep working). Left: the work list. Right: 새 일, the conversation with CCMy (its own panel, stretched by CSS), or one
// session's conversation, where what is typed goes to that session as it is. Permission and choice menus are answered from a card.
const ONLY_TURNS = 120;
const onlySess = () => S.sessions.find((s) => s.sessionId === ONLY.view) || null;
const onlyBtn = (text, onclick, cls = '') => el('button', { class: 'o-bt ' + cls, text, onclick });
const onlyList = el('div', { class: 'o-list' }), onlyUse = el('span'), onlyUpd = onlyBtn('업데이트', () => $('#btn-update').click(), 'p');
const onlyNewIt = el('button', { class: 'o-it', onclick: () => onlyGo('new') }, el('span', { text: '새 일' })), onlyCcmyIt = el('button', { class: 'o-it', onclick: () => onlyGo('ccmy') }, el('span', { text: 'CCMy와 대화' }), el('i'));
const onlyMain = el('main', { class: 'o-main' }), onlySide = el('aside', { class: 'o-res-pane', hidden: '', 'aria-label': '결과' }); // onlySide: 바뀐 코드 · 테스트; a preview is the browser pane itself, in the same place
const onlyRoot = el('div', { id: 'only', hidden: '' },
  el('aside', { class: 'o-side' }, el('div', { class: 'o-top' }), onlyNewIt, onlyCcmyIt, el('button', { class: 'o-it', onclick: () => openPalette() }, el('span', { text: '찾기' }), el('kbd', { text: isMac ? '⌘K' : 'Ctrl K' })),
    onlyList, el('div', { class: 'o-foot' }, onlyUpd, onlyUse, el('button', { class: 'o-link', text: 'CCM 열기', 'data-tip': '원래 화면으로 돌아갑니다', onclick: () => onlyOff() }))),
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
  else if (view === 'new') onlyHome();
  else { onlyWork(); ONLY.timer = setInterval(onlyLoad, 2000); }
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
function onlyWorks() {
  const rank = (s) => (needsInput(s) ? 0 : activity(s) === 'working' ? 1 : 2), by = (a, b) => (b.lastActivity || 0) - (a.lastActivity || 0);
  return [S.sessions.filter((s) => s.live).sort((a, b) => rank(a) - rank(b) || by(a, b)), S.sessions.filter((s) => !s.live).sort(by).slice(0, 30)];
}
const onlyDot = (s) => (needsInput(s) ? 'w' : activity(s) === 'working' ? 'r' : freshDone.has(s.sessionId) ? 'd' : '');
const ONLY_DOT = { w: '답을 기다림', r: '작업 중', d: '방금 끝남' };
function onlyRender() { // on every refresh of the session list
  if (!ONLY.on) return;
  const [now, past] = onlyWorks(), unread = CCMY.msgs.length && CCMY.msgs[CCMY.msgs.length - 1] !== CCMY.lastSeen && ONLY.view !== 'ccmy';
  onlyNewIt.classList.toggle('on', ONLY.view === 'new'); onlyCcmyIt.classList.toggle('on', ONLY.view === 'ccmy'); onlyCcmyIt.lastChild.className = unread ? 'o-d w' : '';
  onlyUpd.hidden = $('#btn-update').hidden;
  getUsage().then((u) => { onlyUse.textContent = u?.fiveHour?.pct != null ? `5시간 ${Math.round(u.fiveHour.pct)}%` : ''; });
  const sig = JSON.stringify([ONLY.view, ...[now, past].map((l) => l.map((s) => [s.sessionId, s.name, onlyDot(s)]))]);
  if (sig !== ONLY.sig) { // rebuilt only when it changes: the poll must not swallow a click
    ONLY.sig = sig;
    const row = (s) => { const d = onlyDot(s); return el('button', { class: 'o-it' + (s.sessionId === ONLY.view ? ' on' : ''), 'data-tip': shortPath(s.cwd), onclick: () => onlyOpen(s.sessionId) }, el('span', { text: s.name }), d ? el('i', { class: 'o-d ' + d, role: 'img', 'aria-label': ONLY_DOT[d] }) : null); };
    const top = onlyList.scrollTop;
    onlyList.replaceChildren(...(now.length ? [el('h5', { text: '진행 중' }), ...now.map(row)] : []), ...(past.length ? [el('h5', { text: '지난 일' }), ...past.map(row)] : []));
    onlyList.scrollTop = top;
  }
  if (ONLY.view === 'new') onlyNow(); else if (ONLY.view !== 'ccmy') onlyState();
}
// the box to type in: Enter sends, Shift+Enter is a new line
function onlyBox(placeholder, send, ...extra) {
  const ta = el('textarea', { rows: '1', placeholder, 'aria-label': placeholder, onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } }, oninput: () => fit() });
  const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 220) + 'px'; };
  const pics = el('div', { class: 'o-pics' }), att = attachImages(ta, pics), file = el('input', { type: 'file', accept: 'image/*', multiple: '', hidden: '', onchange: () => { att.take([...file.files]); file.value = ''; ta.focus(); } });
  const submit = async () => { const text = ta.value.trim(); if (!(text || att.list.length) || ta.disabled) return; ta.disabled = true; const ok = await send(text, att.list).catch((e) => { onlyNote(e.message); return false; }); ta.disabled = false; if (ok && ta.isConnected) { ta.value = ''; att.clear(); fit(); } if (ok) ONLY.drafts.delete(ta.__view); if (ta.isConnected) ta.focus(); };
  ta.value = ONLY.drafts.get(ONLY.view) || ''; ta.__view = ONLY.view;
  setTimeout(() => { if (ta.isConnected) { fit(); ta.focus(); } });
  return el('div', { class: 'ccmy-ask', onclick: (e) => { if (!e.target.closest('button, select, .att')) ta.focus(); } }, pics, ta, el('div', { class: 'ccmy-ask-row' }, el('button', { class: 'o-link', 'data-tip': '붙여넣기나 끌어다 놓기로도 넣을 수 있습니다', onclick: () => file.click() }, '사진'), file, ...extra, el('span', { class: 'o-gap' }), el('button', { class: 'ccmy-go', 'aria-label': '보내기', onclick: submit })));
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
function onlyHome() {
  const dirs = [...new Set(S.sessions.filter((s) => !foreign(s) && !s.machine && s.cwd).sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0)).map((s) => s.cwd))].slice(0, 12);
  if (ONLY.cwd && !dirs.includes(ONLY.cwd)) dirs.unshift(ONLY.cwd);
  const dir = el('select', { 'aria-label': '폴더' }, el('option', { value: '', text: '폴더는 CCMy가 고르기' }), ...dirs.map((d) => el('option', { value: d, text: shortPath(d) })), el('option', { value: '+', text: '다른 폴더 고르기…' }));
  const model = el('select', { 'aria-label': '모델' }, ...[['', '기본 모델'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['fable', 'Fable']].map(([v, t]) => el('option', { value: v, text: t })));
  dir.value = ONLY.cwd; model.value = ONLY.model; model.hidden = !ONLY.cwd; // CCMy starts it with the usual options
  dir.onchange = async () => {
    if (dir.value === '+') { const d = await api.pickDir(); if (d) ONLY.cwd = d; return onlyGo('new'); }
    ONLY.cwd = dir.value; model.hidden = !ONLY.cwd;
  };
  model.onchange = () => { ONLY.model = model.value; };
  onlyMain.replaceChildren(el('div', { class: 'o-top' }), el('div', { class: 'o-scroll' }, el('div', { class: 'o-col o-home' }, el('div', { class: 'o-hi' }, ccmyIcon(), el('span', { text: '무엇을 만들어 볼까요?' })),
    onlyBox('맡길 일을 적어 주세요', onlyStart, dir, model), el('div', { class: 'o-note', role: 'status' }), el('div', { class: 'o-now' }))));
  onlyNow();
}
function onlyNow() {
  const box = onlyMain.querySelector('.o-now'); if (!box) return;
  const list = onlyWorks()[0].filter((s) => onlyDot(s)).slice(0, 6), sig = JSON.stringify(list.map((s) => [s.sessionId, s.name, onlyDot(s), s.job?.needs, s.job?.detail, ccmyWait(s)]));
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.replaceChildren(...(list.length ? [el('h5', { text: '지금 돌아가는 일' }), ...list.map((s) => { const d = onlyDot(s); return el('button', { class: 'o-li', onclick: () => onlyOpen(s.sessionId) }, el('i', { class: 'o-d ' + d }), el('b', { text: s.name }),
    el('span', { text: d === 'w' ? s.job?.needs || '답을 기다리고 있습니다' : d === 'r' ? s.job?.detail || '작업 중' : '끝났습니다' }), d === 'w' ? el('em', { class: 'o-bt p', text: '답하기' }) : el('em', { text: d === 'r' ? '작업 중' : ccmyAgo(s.lastActivity || Date.now()) })); })] : []));
}
async function onlyStart(text, pics) {
  if (!ONLY.cwd && pics.length) { onlyNote('사진을 함께 보내려면 폴더를 골라 주세요. CCMy는 아직 사진을 받지 못합니다.'); return false; }
  if (!ONLY.cwd) { ONLY.drafts.delete('new'); onlyMain.querySelector('textarea').value = ''; onlyGo('ccmy'); ccmyAsk(text); return true; }
  onlyNote('시작하는 중…');
  const cwd = ONLY.cwd, o = ccmyNewOpts(); if (!S.profiles.some((p) => p.id === o.profile) || /^@|^(codex|agy|samanda)$/.test(o.profile)) delete o.profile; // this PC's Claude
  const files = await onlyPics(pics), full = onlyWith(text, files);
  const r = await api.newSession({ ...o, ...(ONLY.model ? { model: ONLY.model } : {}), cwd, prompt: full });
  if (!r.ok) { onlyNote(r.untrusted ? 'Claude Code가 아직 신뢰하지 않는 폴더입니다. CCM에서 이 폴더로 한 번 열어 확인해 주세요.' : r.output || '시작하지 못했습니다', r.untrusted ? onlyBtn('CCM에서 열기', () => { onlyOff(); openNewSession(cwd); }) : ''); return false; }
  let s = null;
  for (let i = 0; i < 10 && !s; i++) { await ccmyChanged(r.id); s = S.sessions.find((x) => x.short === r.id); if (!s) await new Promise((ok) => setTimeout(ok, 500)); }
  if (!s) { onlyNote('시작했습니다. 잠시 뒤 왼쪽 목록에 나옵니다.'); return true; }
  if (ONLY.on && ONLY.view === 'new') { onlyMain.querySelector('textarea').value = ''; onlyOpen(s.sessionId); ONLY.pend = { text: onlyShown(full), at: Date.now() }; }
  return true;
}

// ---------- one session's conversation ----------
const ONLY_SYS = /<(system-reminder|task-notification|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g;
const ONLY_TOOL = { Bash: '명령', Read: '파일 읽기', Edit: '파일 고치기', MultiEdit: '파일 고치기', Write: '파일 고치기', Grep: '찾기', Glob: '찾기', WebSearch: '웹 찾기', WebFetch: '웹 읽기', Agent: '도우미', Task: '도우미' };
const onlyShown = (text) => text.replace(ONLY_PIC, (_, l) => `\n(사진 ${l.trim().split('\n').length}장)`).replace(/\[Image #\d+\]\s*/g, '').replace(/\n*\[사진\]\s*$/, '').trim(); // a path pasted into the terminal becomes [Image #1]
// turns → [{ me | say | note: text } | { acts: [turn…] }]: tool calls in a row become one folded line
function onlyBlocks(turns) {
  const out = [];
  for (const t of turns) {
    if (t.role === 'tool') { const last = out[out.length - 1]; if (last?.acts) last.acts.push(t); else out.push({ i: t.i, acts: [t] }); } else if (t.role === 'assistant') out.push({ i: t.i, say: t.text });
    else if (t.role === 'user') { const text = String(t.text || '').replace(ONLY_SYS, '').trim(); if (/^\[Request interrupted/.test(text)) out.push({ i: t.i, note: '중지했습니다' }); else if (text || t.images) out.push({ i: t.i, ts: t.ts, me: [onlyShown(text), t.images ? `(사진 ${t.images}장)` : ''].filter(Boolean).join('\n') }); }
  }
  return out;
}
const onlyActs = (acts) => { const n = new Map(); for (const t of acts) { const k = ONLY_TOOL[t.name] || '도구'; n.set(k, (n.get(k) || 0) + 1); } return [...n].map(([k, v]) => `${k} ${v}번`).join(', '); };
function onlyWork() {
  const s = onlySess(), id = ONLY.view;
  onlyMain.replaceChildren(el('div', { class: 'o-top' }, el('b', { text: s?.name || '세션' }), el('span', { class: 'o-path', text: s ? shortPath(s.cwd) : '' }), el('span', { class: 'o-gap' }), el('button', { class: 'o-link o-brb', text: '브라우저', 'data-tip': '이 세션의 브라우저 칸을 엽니다', onclick: () => (brOn(onlySess()) ? onlyBrowserOff() : onlyBrowser()) }), el('button', { class: 'o-link', text: 'CCM에서 열기', 'data-tip': '원래 화면의 이 세션 탭으로 갑니다', onclick: () => onlyOff(id) })),
    el('div', { class: 'o-scroll' }, el('div', { class: 'o-col o-thread' }, el('div', { class: 'o-dim', text: '대화 불러오는 중…' })), el('div', { class: 'o-col o-result' })),
    el('div', { class: 'o-dock' }, el('div', { class: 'o-col' }, el('div', { class: 'o-ask' }), el('div', { class: 'o-prog' }), el('div', { class: 'o-note', role: 'status' }), onlyBox('이어서 할 말을 적어 주세요', (text, pics) => onlySend(id, text, pics)))));
  onlyLoad();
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
    onlyState(); if (stick) box.scrollTop = box.scrollHeight;
    if (ONLY.pend && r?.turns.some((t) => t.role === 'user' && Date.parse(t.ts) > ONLY.pend.at - 5000)) ONLY.pend = null;
    onlyResult(s, r?.turns || [], total, menu);
    const key = `${total}:${ONLY.pend?.at || ''}`; if (key === ONLY.n) return; // nothing new: leave the scroll and any open line alone
    const open = new Set([...th.querySelectorAll('details[open]')].map((d) => d.dataset.i)), top = box.scrollTop;
    ONLY.n = key;
    const rows = onlyBlocks(r?.turns || []).map((b) => b.me ? el('div', { class: 'ccmy-msg me', text: b.me }) : b.note ? el('div', { class: 'o-dim', text: b.note }) : b.say ? el('div', { class: 'ccmy-msg' }, mdBody(b.say))
      : el('details', { class: 'o-acts', 'data-i': String(b.i), ...(open.has(String(b.i)) ? { open: '' } : {}) }, el('summary', { text: onlyActs(b.acts) }), ...b.acts.map((t) => el('div', { text: `${t.name} · ${t.text}` }))));
    if (ONLY.pend) rows.push(el('div', { class: 'ccmy-msg me o-pend', text: ONLY.pend.text }));
    th.replaceChildren(...(rows.length ? rows : [el('div', { class: 'o-dim', text: '아직 대화가 없습니다' })]));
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
  const d = mine.diff, t = mine.test, unit = t?.unit || '개', page = BR.get(s.sessionId)?.tabs.length;
  const rows = [
    d?.count ? row('code', `바뀐 파일 ${d.count}개`, `${d.add}줄 추가, ${d.del}줄 삭제`, () => onlyPaneShow('diff')) : null,
    t ? row(t.fail ? 'x' : 'check', t.fail ? `테스트 ${t.fail}${unit} 실패, ${t.pass}${unit} 통과` : `테스트 ${t.pass}${unit} 통과`, '출력 보기', () => onlyPaneShow('test'), t.fail ? 'bad' : '') : null,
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
  if (brOn(onlySess())) onlyBrowserOff();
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
function onlyBrowser(url) { const s = onlySess(); if (!s) return; const b = brState(s); b.open = true; syncBrowserPane(); if (url) go(b, url); }
function onlyBrowserOff() { const b = brOn(onlySess()); if (b) b.open = false; syncBrowserPane(); }
function onlyPane(open) {
  const sc = onlyMain.querySelector('.o-scroll'), stick = sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
  document.documentElement.classList.toggle('only-br', open); if (open) onlySide.hidden = true; if (stick) sc.scrollTop = sc.scrollHeight;
  onlyMain.querySelector('.o-brb')?.classList.toggle('on', open); }
function onlyState() { // the line above the box: working (with 중지), stopped, or nothing
  const s = onlySess(), line = onlyMain.querySelector('.o-prog'); if (!s || !line) return;
  const ttl = onlyMain.querySelector('.o-top b'); if (ttl.textContent !== s.name) ttl.textContent = s.name;
  const work = activity(s) === 'working', since = workingSince.get(s.sessionId), say = work ? `작업 중${since ? ` · ${Math.max(1, Math.round((Date.now() - since) / 60000))}분` : ''}` : s.live ? '' : '꺼져 있습니다. 말을 보내면 다시 켜서 이어 갑니다.';
  if (line.dataset.say === say) return;
  line.dataset.say = say;
  line.replaceChildren(...(say ? [work ? el('i', { class: 'o-spin' }) : '', el('span', { text: say }), work && onlyVia(s) ? onlyBtn('중지', () => { ONLY.stop = onlyKey(s, 'esc', null); }) : ''] : []));
}
// how text and keys reach a session: its tab here, or the background attach client
const onlyVia = (s) => (ccmyTabVia(s) || (s.live && s.kind === 'background' ? 'bg' : null));
async function onlySend(id, text, pics) {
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
  let to = s;
  if (!via) {
    onlyNote('다시 켜는 중…');
    const r = s.kind === 'background' ? await api.agentAction('respawn', s.short, s.profile) : await api.resumeBg({ sessionId: s.sessionId, cwd: s.cwd, name: s.name, profile: s.profile });
    if (!r.ok) { onlyNote(r.untrusted ? 'Claude Code가 아직 신뢰하지 않는 폴더입니다.' : r.output || '다시 켜지 못했습니다', inCcm); return false; }
    const short = r.id || s.short;
    to = null;
    for (let i = 0; i < 20 && !to; i++) { await loadSessions(); to = S.sessions.find((x) => x.short === short && x.live && x.kind === 'background'); if (!to) await new Promise((ok) => setTimeout(ok, 500)); }
    if (!to) { onlyNote('켰지만 아직 준비되지 않았습니다. 잠시 뒤 다시 보내 주세요.'); return false; }
  }
  const full = onlyWith([text, pickedBlock(id)].filter(Boolean).join('\n\n'), await onlyPics(pics, to.profile)); // + what was picked on the page
  if (via === 'tab' || via === 'chat') await ccmyTabSend(to.sessionId, full); else await api.ptySendToSession(to.short, to.cwd, full, to.profile);
  takePickedBlock(id);
  if (ONLY.on && ONLY.view === id) {
    if (to.sessionId !== id) { onlyMain.querySelector('textarea').value = ''; onlyOpen(to.sessionId); } // it went on as a copy
    onlyNote(''); ONLY.pend = { text: onlyShown(full), at: Date.now() }; onlyLoad();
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
try { if (localStorage.getItem('ccmyOnly')) onlyOn(); } catch { /* starts on CCM */ }
