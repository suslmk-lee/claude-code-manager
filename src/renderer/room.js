'use strict';
/* global el, api, S, ONLY, openLook, onlyNote, onlyMain, onlyGo, onlyBox, onlyBtn, onlyList, onlyCcmyIt, mdBody, svgIcon, ICON, pickBtn, pickFace, pickMenu, shortPath, baseName, fmtAgo, ccmyIcon, isAway, foreign, showMenu, ctxItem, askConfirm */
// 토론 (CCMy 모드, src/room.js) :: 왼쪽의 「토론」 과 방 목록, 팀 구성 화면 (역할마다 모델), 그리고 한 방의 대화 — 역할 표시가 붙은 말풍선,
// 지금 말하는 역할, 끼어들기 · 멈춤 · 한 바퀴 더. 토론은 모두 읽기만; 파일 수정을 맡은 한 역할은 「구현을 시작할까요?」 에 「시작」 을
// 누른 뒤에만 그 폴더를 고친다 (바뀐 내용이 그 답 아래 카드로). view: 'room' (새 토론) · 'room:<id>'
const ROOM = { list: [], cur: null, clis: { codex: null, agy: false }, cwd: '', team: null, sig: '' };
const ROOM_ROLE = { pm: ['PM', '#c9a45c'], plan: ['기획자', '#8fb3e8'], dev: ['개발자', '#6fb79a'], research: ['리서처', '#7fc4c9'], analyst: ['분석가', '#e0a37a'], writer: ['작성자', '#6fb79a'], qa: ['검토자', '#c79ad6'], free: ['참가자', '#a8a49c'] };
// 팀 구성의 본보기: 개발 팀 · 문서 팀 (작성자가 이 PC 의 문서 스킬 — 회사 서식 등 — 로 문서를 만든다: Claude 여야 스킬을 쓴다)
const roomPreset = (k) => { const cx = ROOM.clis.codex ? { cli: 'codex', model: '' } : { cli: 'claude', model: 'sonnet' };
  return k === 'doc' ? [{ role: 'pm', cli: 'claude', model: 'opus' }, { role: 'research', cli: 'claude', model: 'sonnet' }, { role: 'analyst', ...cx }, { role: 'writer', cli: 'claude', model: 'sonnet', write: true }, { role: 'qa', cli: 'claude', model: 'sonnet' }]
    : [{ role: 'pm', cli: 'claude', model: 'opus' }, { role: 'plan', cli: 'claude', model: 'sonnet' }, { role: 'dev', write: true, ...cx }, { role: 'qa', cli: 'claude', model: 'sonnet' }]; };
const ROOM_CLAUDE = [['fable', 'Fable', '가장 깊게 · 한도가 따로'], ['opus', 'Opus', '대부분의 판단'], ['sonnet', 'Sonnet', '빠르고 가벼움'], ['haiku', 'Haiku', '가장 빠름']];
const ROOM_ICON = '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h7A2.5 2.5 0 0 1 16 6.5v4A2.5 2.5 0 0 1 13.5 13H9l-3.5 3v-3.2A2.5 2.5 0 0 1 4 10.5z"/><path d="M18 9.5a2.2 2.2 0 0 1 2 2.2v3.6a2.2 2.2 0 0 1-1.6 2.1V20l-3-2.5h-3"/>';
const roomModel = (p) => (p.cli === 'claude' ? (ROOM_CLAUDE.find((m) => m[0] === p.model)?.[1] || p.model || 'Sonnet') : p.cli === 'codex' ? (ROOM.clis.codex?.find((m) => m.value === p.model)?.text || p.model || 'Codex 기본') : (p.model || 'Gemini 기본'));
const roomRole = (k) => el('span', { class: 'r-role', style: `background:${(ROOM_ROLE[k] || ROOM_ROLE.free)[1]}`, text: (ROOM_ROLE[k] || ROOM_ROLE.free)[0] });
const roomLogo = (cli) => el('img', { src: `who-icons/${cli}.png`, alt: { claude: 'Claude', codex: 'Codex', agy: 'Gemini' }[cli] || '' });
const roomIt = el('button', { class: 'o-it', onclick: () => onlyGo('room') }, svgIcon(ROOM_ICON), el('span', { text: '토론' })), roomList = el('div', { class: 'o-rooms' });
onlyCcmyIt.after(roomIt); onlyList.before(roomList);
const roomLoad = async () => { ROOM.list = await api.roomList().catch(() => []); roomSide(); };
function roomSide() { // only.js onlyRender calls this
  roomIt.classList.toggle('on', ONLY.view === 'room');
  const sig = JSON.stringify([ONLY.view, ROOM.list.map((r) => [r.id, r.title, r.state, fmtAgo(r.at)])]); if (sig === ROOM.sig) return; ROOM.sig = sig;
  roomList.replaceChildren(...(ROOM.list.length ? [el('h5', { text: '토론' }), ...ROOM.list.map((r) => el('button', { class: 'o-it o-s' + (ONLY.view === `room:${r.id}` ? ' on' : ''), 'data-tip': `${r.title}\n오른쪽 클릭 › 지우기`, onclick: () => onlyGo(`room:${r.id}`),
    oncontextmenu: (e) => { e.preventDefault(); showMenu(e, [ctxItem(ICON.trash, '토론 지우기…', async () => { if (!(await askConfirm(`「${r.title}」 토론을 지울까요?\n주고받은 내용이 모두 지워집니다.`, { title: '토론 지우기', ok: '지우기' }))) return; await api.roomRemove(r.id); if (ONLY.view === `room:${r.id}`) onlyGo('room'); roomLoad(); }, null, 'danger')]); } },
    el('span', { text: r.title }), r.state === 'running' ? el('i', { class: 'o-d r' }) : el('time', { text: fmtAgo(r.at).replace(' 전', '') })))] : []));
}
function roomGo(view) { if (view === 'room') roomSetup(); else roomOpen(view.slice(5)); }
api.onRoomUpdate((r) => {
  const it = ROOM.list.find((x) => x.id === r.id); if (it) Object.assign(it, { state: r.state, at: r.msgs.at(-1)?.at || it.at }); else roomLoad();
  if (ONLY.on && ONLY.view === `room:${r.id}`) { ROOM.cur = r; roomDraw(); }
  roomSide();
});

// ---------- 새 토론: 주제 · 폴더 · 팀 (역할마다 모델) ----------
const roomSave = () => { try { localStorage.setItem('roomTeam', JSON.stringify(ROOM.team)); } catch { /* this run only */ } };
function roomTeam() {
  if (ROOM.team) return ROOM.team;
  try { const t = JSON.parse(localStorage.getItem('roomTeam')); if (Array.isArray(t) && t.length > 1) return (ROOM.team = t); } catch { /* the default */ }
  return (ROOM.team = roomPreset('dev'));
}
async function roomSetup() {
  ROOM.clis = await api.roomClis().catch(() => ROOM.clis);
  if (ONLY.view !== 'room') return;
  const team = roomTeam().filter((p) => p.cli === 'claude' || (p.cli === 'codex' ? ROOM.clis.codex : ROOM.clis.agy)), rows = el('div', { class: 'r-team', role: 'group', 'aria-label': '팀 구성' });
  if (team.length !== ROOM.team.length) ROOM.team = team.length > 1 ? team : null; // a CLI that is gone from this PC
  const draw = () => {
    const t = roomTeam();
    rows.replaceChildren(...t.map((p, i) => {
      const role = pickBtn('r-pick', '역할', (at) => pickMenu(at, [{ title: '역할' }, ...Object.entries(ROOM_ROLE).map(([k, [name]]) => ({ text: name, on: p.role === k, fn: () => { if (k === 'pm') for (const x of t) if (x.role === 'pm') x.role = 'free'; p.role = k; roomSave(); draw(); } }))])); // one PM
      pickFace(role, roomRole(p.role));
      const set = (cli, model) => () => { p.cli = cli; p.model = model; if (cli === 'agy') p.write = false; roomSave(); draw(); };
      const model = pickBtn('r-pick', '모델', (at) => pickMenu(at, [{ title: 'Claude' }, ...ROOM_CLAUDE.map(([v, text, note]) => ({ text, note, on: p.cli === 'claude' && p.model === v, fn: set('claude', v) })),
        ...(ROOM.clis.codex ? [{ title: 'Codex' }, { text: 'Codex 기본', on: p.cli === 'codex' && !p.model, fn: set('codex', '') }, ...ROOM.clis.codex.slice(0, 6).map((m) => ({ text: m.text, on: p.cli === 'codex' && p.model === m.value, fn: set('codex', m.value) }))] : []),
        ...(ROOM.clis.agy ? [{ title: 'Gemini (agy)' }, { text: 'Gemini 기본', note: '폴더는 읽지 않고 글로만 참여합니다', on: p.cli === 'agy', fn: set('agy', '') }] : [])]));
      pickFace(model, roomLogo(p.cli), el('span', { text: roomModel(p) }));
      // one role may edit the folder (after the user's 시작); agy never: it cannot be held to a folder
      const perm = el('button', { class: 'r-perm' + (p.write ? ' w' : ''), 'aria-pressed': String(!!p.write), ...(p.cli === 'agy' ? { disabled: '' } : {}), text: p.write ? '파일 수정' : '읽기만',
        'data-tip': p.cli === 'agy' ? 'Gemini (agy) 는 읽기만 합니다' : p.write ? '토론 뒤 「시작」 을 누르면 고른 폴더 안의 파일을 고칩니다\n누르면 읽기만' : '누르면 이 역할도 파일을 고칩니다 (여럿이면 위에서부터 차례로, 한 번에 한 명)', onclick: () => { p.write = !p.write; roomSave(); draw(); } });
      return el('div', { class: 'r-row' }, role, model, perm, t.length > 2 ? el('button', { class: 'r-x', 'aria-label': '이 역할 빼기', 'data-tip': '빼기', onclick: () => { t.splice(i, 1); roomSave(); draw(); } }, svgIcon(ICON.x)) : null);
    }), t.length < 6 ? el('button', { class: 'r-add', onclick: () => { t.push({ role: 'free', cli: 'claude', model: 'sonnet' }); roomSave(); draw(); } }, svgIcon(ICON.plus), '참가자 추가') : null);
  };
  const dir = pickBtn('p-dir', '참가자가 읽을 폴더', (at) => {
    const seen = new Set(), dirs = [];
    for (const s of [...S.sessions].sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0))) { if (isAway(s) || foreign(s) || !s.cwd || !s.cwd.startsWith('/') && !/^[A-Za-z]:/.test(s.cwd) || /[\\/]\.claude[\\/]worktrees[\\/]/.test(s.cwd) || seen.has(s.cwd)) continue; seen.add(s.cwd); if (dirs.push(s.cwd) >= 8) break; }
    const set = (d) => { ROOM.cwd = d; face(); };
    pickMenu(at, [{ text: '폴더 없이', note: '글로만 토론합니다', on: !ROOM.cwd, fn: () => set('') }, ...(dirs.length ? [{ title: '참가자가 읽을 폴더 (고치지는 않음)' }, ...dirs.map((d) => ({ icon: svgIcon(ICON.folder), text: baseName(d), note: shortPath(d), on: ROOM.cwd === d, fn: () => set(d) }))] : []),
      { icon: svgIcon(ICON.plus), text: '다른 폴더…', fn: async () => { const d = await api.pickDir(); if (d) set(d); } }]);
  });
  const face = () => pickFace(dir, svgIcon(ICON.folder), el('span', { text: ROOM.cwd ? baseName(ROOM.cwd) : '폴더 없이' }));
  face(); draw();
  // which document skills this PC has (설정 › 플러그인 installs them): a Claude 「파일 수정」 role writes documents with these
  const skills = el('p', { class: 'r-hint r-skills' }), sets = el('div', { class: 'st-seg r-sets', role: 'group', 'aria-label': '팀 본보기' }, ...[['dev', '개발 팀'], ['doc', '문서 팀']].map(([k, name]) => el('button', { type: 'button', text: name, 'data-tip': k === 'doc' ? '리서처 · 분석가 · 작성자 · 검토자: 작성자가 문서를 만듭니다' : '기획자 · 개발자 · 검토자: 개발자가 코드를 고칩니다', onclick: () => { ROOM.team = roomPreset(k); roomSave(); draw(); } })));
  api.roomSkills().then((l) => skills.replaceChildren(l.length ? `이 PC의 문서 스킬: ${l.map((s) => s.name).join(' · ')}. Claude가 맡은 「파일 수정」 역할이 문서를 만들 때 씁니다.` : '이 PC에는 문서 스킬이 없습니다. ', ...(l.length ? [] : [el('button', { class: 'o-link', text: '설정 › 플러그인에서 설치', onclick: () => openLook('plugins') })]))).catch(() => {});
  const start = async (text) => { const id = await api.roomStart({ topic: text, cwd: ROOM.cwd, team: roomTeam(), max: 3 }); await roomLoad(); onlyGo(`room:${id}`); return true; };
  onlyMain.replaceChildren(el('div', { class: 'o-top' }), el('div', { class: 'o-scroll' }, el('div', { class: 'o-col o-home' }, el('div', { class: 'o-hi' }, ccmyIcon(), el('span', { text: '무엇을 토론할까요?' })),
    onlyBox('토론할 주제를 적어 주세요', start, { left: [dir] }), el('div', { class: 'o-note', role: 'status' }), el('h5', {}, '팀 구성 · 역할마다 모델을 고릅니다', sets), rows, skills,
    el('p', { class: 'r-hint', text: '참가자들이 먼저 각자 의견을 내고, PM이 묶어 정합니다. 최대 3바퀴까지 스스로 이어 가고, 언제든 끼어들거나 멈출 수 있습니다. 토론하는 동안에는 아무도 파일을 고치지 않습니다. 「파일 수정」 역할은 폴더를 골랐을 때만, 토론 뒤 「시작」 을 누른 다음에 그 폴더 안에서 만들고 고칩니다.' }))));
}

// ---------- 한 방의 대화 ----------
function roomOpen(id) {
  ROOM.cur = null;
  onlyMain.replaceChildren(el('div', { class: 'o-top r-top' }), el('div', { class: 'o-scroll' }, el('div', { class: 'o-col o-thread r-thread' }, el('div', { class: 'o-dim', text: '토론 불러오는 중…' }))),
    el('div', { class: 'o-dock' }, el('div', { class: 'o-col' }, el('div', { class: 'r-gate' }), el('div', { class: 'o-prog r-prog' }), el('div', { class: 'o-note', role: 'status' }), onlyBox('끼어들어 말하기', async (text) => !!(await api.roomSay(id, text))))));
  api.roomGet(id).then((r) => { if (ONLY.view !== `room:${id}`) return; if (!r) return onlyGo('room'); ROOM.cur = r; roomDraw(); });
}
function roomDraw() {
  const r = ROOM.cur, top = onlyMain.querySelector('.r-top'), th = onlyMain.querySelector('.r-thread'), prog = onlyMain.querySelector('.r-prog'), box = onlyMain.querySelector('.o-scroll'); if (!r || !top) return;
  const who = (i) => r.team[i] || { role: 'free', cli: 'claude' }, name = (i) => (ROOM_ROLE[who(i).role] || ROOM_ROLE.free)[0], run = r.state === 'running';
  top.replaceChildren(el('b', { text: r.title, 'data-tip': r.topic }), ...(r.cwd ? [el('span', { class: 'o-path', text: shortPath(r.cwd), 'data-tip': '참가자가 읽을 수 있는 폴더 (고치지는 않습니다)' })] : []), el('span', { class: 'o-gap' }),
    el('div', { class: 'r-crew', role: 'list', 'aria-label': '참가자' }, ...r.team.map((p, i) => el('span', { class: 'r-pill' + (r.speaking.includes(i) ? ' now' : ''), role: 'listitem', 'data-tip': `${name(i)} · ${roomModel(p)}${r.speaking.includes(i) ? ' · 말하는 중' : ''}` }, roomLogo(p.cli), name(i), r.speaking.includes(i) ? el('i') : null))));
  const key = `${r.id}:${r.msgs.length}`;
  if (th.dataset.key !== key) { // the talk only grows: redrawn when something was said
    const stick = !th.dataset.key || box.scrollHeight - box.scrollTop - box.clientHeight < 80; th.dataset.key = key;
    th.replaceChildren(...r.msgs.map((m) => (m.who === 'user' ? el('div', { class: 'ccmy-msg me', text: m.text })
      : el('div', { class: 'r-msg' }, el('div', { class: 'r-av' }, roomLogo(who(m.who).cli)), el('div', { class: 'r-b' }, el('div', { class: 'r-head' }, roomRole(who(m.who).role), el('span', { text: roomModel(who(m.who)) }), m.ms ? el('time', { text: `${Math.round(m.ms / 1000)}초` }) : null),
        m.error ? el('div', { class: 'r-err', text: `답하지 못했습니다: ${m.error}` }) : el('div', { class: 'ccmy-msg' }, mdBody(m.text)),
        m.diff ? el('details', { class: 'r-diff' }, el('summary', {}, svgIcon(ICON.pen), el('span', { text: m.diff.files ? `파일 ${m.diff.files}개 바뀜` : '바뀐 파일 없음' }), m.diff.add || m.diff.del ? el('b', { text: `+${m.diff.add} −${m.diff.del}줄` }) : null, m.diff.files ? el('u', { text: '목록 보기' }) : null),
          m.diff.list?.length ? el('ul', {}, ...m.diff.list.map((f) => el('li', {}, el('span', { text: f }), onlyBtn('열기', async () => { if (!(await api.roomOpen(r.id, f))) onlyNote('파일을 열지 못했습니다.'); })))) : el('pre', { text: m.diff.stat })) : null)))));
    if (stick) box.scrollTop = box.scrollHeight;
  }
  const ws = r.team.map((_, i) => i).filter((i) => r.team[i].write), gate = onlyMain.querySelector('.r-gate'), gkey = `${r.id}:${r.state}`;
  if (gate.dataset.key !== gkey) { // after the talk: nothing is edited until 시작
    gate.dataset.key = gkey;
    gate.replaceChildren(...(r.state === 'gate' ? [el('div', { class: 'r-gate-card' }, el('h6', { text: '구현을 시작할까요?' }), el('p', { text: `${ws.map((i) => `${name(i)} (${roomModel(r.team[i])})`).join(' → ')} 가 ${shortPath(r.cwd)} 폴더 안에 파일을 만들고 고칩니다${ws.length > 1 ? ' (차례로)' : ''}. 지금까지는 아무 파일도 바뀌지 않았습니다.` }),
      el('div', {}, onlyBtn('시작', () => api.roomBuild(r.id), 'p'), onlyBtn('더 토론하기', () => api.roomMore(r.id))))] : []));
  }
  const say = run ? `${r.speaking.map(name).join(' · ') || '다음 참가자'} ${r.phase === 'build' && r.speaking.some((i) => ws.includes(i)) ? '만드는 중' : '말하는 중'}` : r.state === 'done' ? 'PM이 정리했습니다' : r.state === 'gate' ? '' : '';
  const pkey = `${run}:${say}:${r.state}`; if (prog.dataset.key === pkey) return; prog.dataset.key = pkey;
  prog.replaceChildren(...(run ? [ccmyIcon('work'), el('span', { class: 'o-do', text: say }), onlyBtn('멈춤', () => api.roomStop(r.id))] : r.state === 'gate' ? [] : [el('span', { text: say || (r.round ? `${r.round}바퀴 돌았습니다` : '') }), onlyBtn(r.phase === 'build' ? '한 번 더 고치기' : '한 바퀴 더', () => api.roomMore(r.id))]));
}
roomLoad();
