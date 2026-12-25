'use strict';
/* global ccmyGo, $, el, S, api, fmtN, fmtAgo, shortPath, openSession, openNewSession, setView, sessionRow, svgIcon, gitMark, viewCloseBtn, LAB_ON, WS, wsRoots, under, sessionHome, stateOf, moveFlow, loadWorkspace, askConfirm */
// 워크스페이스 › 업무 건 (실험 기능 'workmap', src/workmap.js): <루트>/WORKMAP.md 의 표 한 줄 = 카드 하나 — 문서 폴더 · 소스 저장소 ·
// 비고, 그 폴더들에서 돈 세션. 카드를 누르면 오른쪽 상세 패널 (세션 · 소스 · 문서 · 점검, 세션 시작). WORKMAP.md 가 없으면 만들기부터.
// 원본은 그 파일: 여기서는 읽기만 하고 (만들기 빼고), 줄을 더하는 건 CCMy 업무 등록 (아래 카드 · src/ccmy.js register_work).

const WM = { data: null, q: '', cat: 'all', tab: 'items', sel: null };
const wmOn = () => typeof LAB_ON !== 'undefined' && LAB_ON.has('workmap');
const wmMode = () => (wmOn() ? localStorage.getItem('wsMode') || 'items' : 'folders');
const wmSetMode = (m) => { try { localStorage.setItem('wsMode', m); } catch { /* fine */ } loadWorkspace(); };
const WM_ICON = {
  customer: '<path d="M4 21V5.5L11 3v18M11 21V9l8 3v9M2.5 21h19M7.5 8v.01M7.5 12v.01M7.5 16v.01M15 14.5v.01M15 17.5v.01"/>',
  partner: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  product: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
  internal: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  dir: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  git: '<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="8" r="2.2"/><path d="M6 8.2v7.6M18 10.2c0 4-6 3-11 6"/>',
  doc: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M9 13h6M9 17h6"/>',
  play: '<path d="M7 5l12 7-12 7z"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>', ref: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>', srch: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
};
const wmIco = (k) => { const s = svgIcon(WM_ICON[k] || WM_ICON.dir); s.classList.add('wm-ico'); return s; };
const WM_PROB = { unmappedDoc: '문서 매핑 없음', missingDoc: '문서 폴더 없음', repoInDocs: '문서 폴더 안 저장소', noRemote: '원격 없음', pathMismatch: '경로 ≠ 원격', unmappedSource: '소스 매핑 없음', notCloned: 'clone 없음' };
const WM_PROB_TIP = {
  unmappedDoc: 'biz/<구분>/<건> 폴더가 있는데 WORKMAP 표의 문서 열에 없습니다', missingDoc: 'WORKMAP 에 적힌 문서 폴더가 디스크에 없습니다', repoInDocs: '문서 폴더 안에 git 저장소가 있습니다 (코드는 repos/ 로, 일부러 둔 것이면 예외 목록에)',
  noRemote: 'repos/ 아래 저장소에 origin 이 없습니다', pathMismatch: 'repos/<경로> 와 origin 주소의 경로가 다릅니다 (그룹 이전?)', unmappedSource: '이 저장소의 원격이 WORKMAP 의 어느 소스에도 없습니다', notCloned: 'WORKMAP 에 적힌 저장소가 이 PC 에 없습니다',
};
const wmKey = (x) => `${x.cat}:${x.line}`;
const wmRel = (p) => { const r = WM.data?.root; return r && p.startsWith(r + api.sep) ? p.slice(r.length + 1).split(api.sep).join('/') : shortPath(p); };

async function loadWorkmap() {
  const pane = $('#workspace-detail'), root = wsRoots()[0];
  if (!WM.data || WM.data.root !== root) pane.replaceChildren(el('div', { class: 'empty', text: 'WORKMAP.md 를 읽는 중…' }));
  WM.data = await api.workmapRead(root).catch((e) => ({ root, error: e.message }));
  if (WM.data && !WM.data.root) WM.data.root = root;
  renderWorkmap();
}

// a session belongs to the deepest 문서 · 소스 folder it started in (the same rule as the folder view's cards); another PC's are left out
function wmJoin(items) {
  const homes = items.flatMap((x) => [...x.docDirs, ...x.srcDirs, ...x.repos.map((r) => r.path)].map((d) => ({ d, x }))).sort((a, b) => b.d.length - a.d.length);
  const by = new Map(items.map((x) => [wmKey(x), []]));
  for (const s of S.sessions) { if (s.machine) continue; const h = sessionHome(s), m = h && homes.find((o) => under(h, o.d)); if (m) by.get(wmKey(m.x)).push(s); }
  for (const ss of by.values()) ss.sort((a, b) => (b.live - a.live) || (b.lastActivity || 0) - (a.lastActivity || 0));
  return by;
}
const wmHas = (x, d) => x.repos.some((r) => under(r.path, d)); // a source folder that is on this PC
// the source folders to start in: each source's folder, or for a group/* whose group folder is not under repos/, its clones elsewhere
const wmSrcs = (x) => x.srcDirs.flatMap((d, i) => (wmHas(x, d) ? [d] : x.repos.filter((r) => r.src === i).map((r) => r.path)));
// where a new session starts: where this item's sessions started before (한 건은 늘 같은 위치에서 — 기록 · 메모리가 나뉘지 않게),
// else its 문서 폴더 with the sources added, else its source folder
function wmDefault(x, ss) {
  const srcs = wmSrcs(x);
  if (ss[0]) { const h = sessionHome(ss[0]); return { cwd: h, addDirs: x.docDirs.some((d) => under(h, d)) ? srcs : [] }; }
  if (x.docDirs[0]) return { cwd: x.docDirs[0], addDirs: srcs };
  return srcs[0] ? { cwd: srcs[0], addDirs: srcs.slice(1) } : null;
}
const wmStart = (o) => { if (!o) return; setView('sessions'); openNewSession(o.cwd, { addDirs: (o.addDirs || []).filter((d) => d !== o.cwd) }); };
function wmState(x, ss) {
  const st = ss.map(stateOf);
  if (st.includes('blocked')) return ['ask', '입력 대기'];
  if (st.includes('working')) return ['live', '작업 중'];
  if (st.includes('idle')) return ['live', '실행 중'];
  if (x.problems?.length) return ['warn', WM_PROB[x.problems[0].kind]];
  return ss.length ? ['', '쉬는 중'] : ['', '세션 없음'];
}

function renderWorkmap() {
  const pane = $('#workspace-detail'), d = WM.data;
  pane.classList.remove('ws-still');
  if (!d || d.error) { pane.replaceChildren(wmHead(null), el('div', { class: 'empty', text: d?.error ? `WORKMAP.md 를 읽지 못했습니다: ${d.error}` : '업무 건이 꺼져 있습니다 (설정 › 앱 › 실험 기능)' })); return; }
  if (!d.exists) { pane.replaceChildren(wmHead(null), wmCreateCard(d)); return; }
  const by = wmJoin(d.items), live = [...by.values()].reduce((n, ss) => n + ss.filter((s) => stateOf(s) === 'working' || stateOf(s) === 'blocked').length, 0);
  const body = WM.tab === 'check' ? wmChecks(d) : wmGrid(d, by);
  pane.replaceChildren(wmHead(d, live), wmTabs(d), body);
  if (WM.sel) { const x = d.items.find((i) => wmKey(i) === WM.sel); if (x) pane.append(wmDrawer(x, by.get(wmKey(x)) || [])); else WM.sel = null; }
}
function wmHead(d, live = 0) {
  const sum = d ? el('p', {}, el('b', { text: `${fmtN(d.items.length)}건` }), ` · 작업 중 세션 ${fmtN(live)} · `, d.problems.length ? el('span', { class: 'w', text: `점검 ${fmtN(d.problems.length)}건` }) : '점검 이상 없음', ` · ${shortPath(d.file)}`)
    : el('p', { text: shortPath(`${wsRoots()[0]}${api.sep}WORKMAP.md`) });
  return el('div', { class: 'wm-head' }, el('div', {}, el('h1', { text: '업무 건' }), sum), el('span', { class: 'spacer' }),
    d ? el('button', { class: 'wm-pill', onclick: () => api.openSource(d.root, 'WORKMAP.md') }, wmIco('doc'), 'WORKMAP.md 열기') : null,
    el('button', { class: 'wm-pill', 'data-tip': '다시 읽고 점검', onclick: loadWorkmap }, wmIco('ref'), '다시 읽기'),
    d ? el('button', { class: 'wm-pill pri', 'data-tip': '폴더를 만들고 WORKMAP.md 에 한 줄을 더합니다 (새 세션까지)', onclick: () => wmNew() }, wmIco('plus'), '새 업무') : null, viewCloseBtn());
}
function wmTabs(d) {
  const tab = (id, label, n, cls = '') => el('button', { class: 'wm-tab' + (WM.tab === id ? ' on' : ''), onclick: () => { WM.tab = id; renderWorkmap(); } }, label, n != null ? el('span', { class: 'wm-cnt ' + cls, text: fmtN(n) }) : null);
  return el('div', { class: 'wm-tabs' }, tab('items', '업무 건', d.items.length), el('button', { class: 'wm-tab', onclick: () => wmSetMode('folders') }, '폴더'), tab('check', '점검', d.problems.length, d.problems.length ? 'warn' : ''));
}
function wmGrid(d, by) {
  const cats = []; for (const x of d.items) if (!cats.some((c) => c.key === x.cat)) cats.push({ key: x.cat, title: x.catTitle });
  const unmapped = d.problems.filter((p) => p.kind === 'unmappedDoc').map((p) => ({ path: p.path, cat: p.path.split('/')[1] }));
  for (const u of unmapped) if (!cats.some((c) => c.key === u.cat)) cats.push({ key: u.cat, title: u.cat });
  const q = WM.q.trim().toLowerCase(), hit = (x) => !q || [x.name, x.note, ...x.docs, ...x.sources].some((t) => t.toLowerCase().includes(q));
  const search = el('input', { class: 'wm-search', placeholder: '업무 · 폴더 · 저장소 · 비고 검색', value: WM.q, oninput: (e) => { WM.q = e.target.value; const f = document.activeElement === e.target; renderWorkmap(); if (f) { const n = $('.wm-search'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); } } });
  const chip = (key, label, n) => el('button', { class: 'wm-chip' + (WM.cat === key ? ' on' : ''), onclick: () => { WM.cat = key; renderWorkmap(); } }, label, el('span', { text: fmtN(n) }));
  const bar = el('div', { class: 'wm-bar' }, el('label', { class: 'wm-searchbox' }, wmIco('srch'), search),
    el('div', { class: 'wm-chips' }, chip('all', '전체', d.items.length), ...cats.map((c) => chip(c.key, c.title, d.items.filter((x) => x.cat === c.key).length))));
  if (!d.items.length && !unmapped.length) return el('div', {}, bar, el('div', { class: 'wm-none' },
    el('b', { text: '아직 업무 건이 없습니다' }), el('p', { text: 'WORKMAP.md 의 구분별 표에 「| 건 | `biz/<구분>/<건>` | `호스트/그룹/저장소` | 비고 |」 한 줄을 더하면 여기에 카드로 나타납니다. 「새 업무」로 만들거나 CCMy 에게 말해도 됩니다 (같은 파일을 고칩니다).' }),
    el('button', { class: 'wm-pill', onclick: () => api.openSource(d.root, 'WORKMAP.md') }, wmIco('doc'), 'WORKMAP.md 열기')));
  const secs = cats.filter((c) => WM.cat === 'all' || WM.cat === c.key).map((c) => {
    const items = d.items.filter((x) => x.cat === c.key && hit(x)), ghosts = unmapped.filter((u) => u.cat === c.key && (!q || u.path.toLowerCase().includes(q)));
    if (!items.length && !ghosts.length) return null;
    return el('div', { class: 'wm-sec' }, el('div', { class: 'wm-sec-t', text: `${c.title} · ${fmtN(items.length)}` }),
      el('div', { class: 'wm-grid' }, ...items.map((x) => wmCard(x, by.get(wmKey(x)) || [])), ...ghosts.map((u) => wmGhost(d, u))));
  }).filter(Boolean);
  return el('div', {}, bar, ...(secs.length ? secs : [el('div', { class: 'wm-none' }, el('b', { text: '맞는 업무 건이 없습니다' }))]));
}
function wmCard(x, ss) {
  const [cls, label] = wmState(x, ss), latest = ss[0];
  const need = x.sources.filter((s) => !s.endsWith('/*')).length, miss = x.problems.some((p) => p.kind === 'notCloned');
  const tags = [...x.docs.map((p) => el('span', { class: 'wm-tag doc', 'data-tip': p }, wmIco('dir'), p.split('/').pop())),
    ...x.sources.map((s) => el('span', { class: 'wm-tag' + (x.problems.some((p) => p.kind === 'notCloned' && p.path === s) ? ' miss' : ''), 'data-tip': s }, wmIco('git'), s.split('/').slice(1).join('/') || s))];
  if (!x.sources.length) tags.push(el('span', { class: 'wm-tag none', text: '소스 없음' }));
  if (!x.docs.length) tags.unshift(el('span', { class: 'wm-tag none', text: '문서 폴더 없음' }));
  const start = wmDefault(x, ss);
  const card = el('div', { class: 'wm-card' + (x.problems.length ? ' warn' : '') + (WM.sel === wmKey(x) ? ' sel' : ''), onclick: () => { WM.sel = wmKey(x); renderWorkmap(); } },
    el('div', { class: 'wm-top' }, el('span', { class: 'wm-av' + (x.problems.length ? ' warn' : ss.length ? '' : ' dim') }, wmIco(x.cat)),
      el('div', { class: 'wm-tt' }, el('b', { text: x.name }), el('small', { text: x.note.replace(/`/g, '') || x.docs[0] || x.sources[0] || '' })),
      el('span', { class: 'wm-st ' + cls }, cls === 'live' || cls === 'ask' ? el('i') : null, label)),
    el('div', { class: 'wm-tags' }, ...tags),
    el('div', { class: 'wm-stats' },
      el('div', {}, el('label', { text: '세션' }), el('b', { text: fmtN(ss.length) })),
      el('div', {}, el('label', { text: '저장소' }), el('b', { class: miss ? 'y' : '', text: fmtN(x.repos.length) }), need > x.repos.length ? el('small', { text: `/ ${need}` }) : null),
      el('div', {}, el('label', { text: '마지막' }), latest ? el('b', { text: fmtAgo(latest.lastActivity) }) : el('b', { class: 'faint', text: '–' }))),
    el('div', { class: 'wm-foot' },
      latest ? el('div', { class: 'wm-who', 'data-tip': '누르면 이 세션을 엽니다', onclick: (e) => { e.stopPropagation(); setView('sessions'); openSession(latest.sessionId); } },
        el('span', { class: `glyph ${stateOf(latest)} ${latest.live ? 'live' : 'off'}` }), el('span', {}, el('b', { text: latest.name }), el('small', { text: latest.job?.needs || latest.job?.detail || latest.lastPrompt || '' })))
        : el('div', { class: 'wm-who' }, el('span', {}, el('b', { class: 'faint', text: miss ? '이 PC 에 소스가 없습니다' : '아직 세션이 없습니다' }), el('small', { text: start ? `${wmRel(start.cwd)} 에서 시작` : '' }))),
      x.docs.length ? el('button', { class: 'wm-pill sm', 'aria-label': `${x.name} 에 하위 건 추가`, 'data-tip': '이 건 아래에 하위 건을 만듭니다', onclick: (e) => { e.stopPropagation(); wmNew(x.name); } }, wmIco('plus'), '하위 건') : null,
      start ? el('button', { class: 'wm-pill sm' + (latest ? '' : ' pri'), 'data-tip': `${start.cwd}${start.addDirs.length ? `\n+ ${start.addDirs.map(wmRel).join('\n+ ')}` : ''}`, onclick: (e) => { e.stopPropagation(); wmStart(start); } }, wmIco('play'), '새 세션') : null));
  return card;
}
function wmGhost(d, u) {
  const dir = `${d.root}${api.sep}${u.path.split('/').join(api.sep)}`;
  return el('div', { class: 'wm-card ghost' },
    el('div', { class: 'wm-top' }, el('span', { class: 'wm-av dim' }, wmIco('dir')), el('div', { class: 'wm-tt' }, el('b', { text: u.path.split('/').pop() }), el('small', { text: u.path })), el('span', { class: 'wm-st warn', text: 'WORKMAP 에 없음' })),
    el('p', { class: 'wm-ghost-p', text: '문서 폴더는 있는데 WORKMAP 표에 없습니다. 표에 한 줄을 더하거나, 일부러 둔 폴더면 예외 목록에 적습니다.' }),
    el('div', { class: 'wm-foot plain' }, el('button', { class: 'wm-pill sm', onclick: () => api.openSource(d.root, 'WORKMAP.md') }, 'WORKMAP.md 열기'), el('button', { class: 'wm-pill sm', onclick: () => api.treeReveal(dir) }, 'Finder 에서 보기')));
}
function wmChecks(d) {
  if (!d.problems.length) return el('div', { class: 'wm-none' }, el('b', { text: '점검 이상 없음' }), el('p', { text: '문서 매핑 · 문서 폴더 · 문서 폴더 안 저장소 · 원격 · 경로 · 소스 매핑 · clone 을 모두 확인했습니다.' }));
  const kinds = Object.keys(WM_PROB).filter((k) => d.problems.some((p) => p.kind === k));
  return el('div', { class: 'wm-checks' }, ...kinds.map((k) => el('div', { class: 'wm-ds' },
    el('h4', {}, WM_PROB[k], el('span', { class: 'wm-cnt warn', text: fmtN(d.problems.filter((p) => p.kind === k).length) }), el('small', { text: WM_PROB_TIP[k] })),
    ...d.problems.filter((p) => p.kind === k).map((p) => {
      const local = /^(biz|repos)\//.test(p.path) ? `${d.root}${api.sep}${p.path.split('/').join(api.sep)}` : null;
      return el('div', { class: 'wm-li' }, el('span', { class: 'wm-sq' }, wmIco(p.path.startsWith('biz/') ? 'dir' : 'git')),
        el('div', { class: 'm' }, el('b', { class: 'mono', text: p.path }), el('small', { text: [p.item && `업무 건 · ${p.item}`, p.remote && `원격 · ${p.remote}`].filter(Boolean).join(' · ') })),
        local ? el('button', { class: 'wm-pill xs', onclick: () => api.treeReveal(local) }, 'Finder') : null);
    }))));
}

function wmDrawer(x, ss) {
  const close = () => { WM.sel = null; renderWorkmap(); };
  const [cls, label] = wmState(x, ss), srcs = wmSrcs(x), live = ss.filter((s) => s.live).length;
  const need = x.sources.filter((s) => !s.endsWith('/*')).length;
  const sec = (title, right, ...rows) => el('div', { class: 'wm-ds' }, el('h4', {}, title, right ? el('small', { text: right }) : null), ...rows);
  const tile = (l, v, sub, c = '') => el('div', { class: 'wm-tile' }, el('label', { text: l }), el('b', { class: c, text: v }), sub ? el('small', { text: sub }) : null);
  const sessRows = ss.slice(0, 8).map((s) => sessionRow(s));
  const srcRows = x.sources.flatMap((s, i) => {
    const mine = x.repos.filter((r) => r.src === i);
    if (!mine.length) return [el('div', { class: 'wm-li' }, el('span', { class: 'wm-sq' }, wmIco('git')), el('div', { class: 'm' }, el('b', { text: s }), el('small', { text: s.endsWith('/*') ? '이 그룹의 저장소가 이 PC 에 없습니다' : `repos/${s} 로 받거나 워크스페이스 안에 그 저장소의 clone 이 있으면 이어집니다` })), el('span', { class: 'wm-st warn', text: 'clone 없음' }))];
    return mine.map((r) => el('div', { class: 'wm-li' }, el('span', { class: 'wm-sq' }, wmIco('git')),
      el('div', { class: 'm' }, el('b', { text: r.loose ? r.rel : r.rel.split('/').slice(1).join('/') }), gitMark(el('small', { text: '' }), r.path)),
      el('button', { class: 'wm-pill xs', 'data-tip': r.path, onclick: () => wmStart({ cwd: r.path }) }, '여기서')));
  });
  const docRows = x.docDirs.map((dir, i) => el('div', { class: 'wm-li' }, el('span', { class: 'wm-sq' }, wmIco('dir')), el('div', { class: 'm' }, el('b', { class: 'mono', text: x.docs[i] }), el('small', { text: shortPath(dir) })),
    el('button', { class: 'wm-pill xs', onclick: () => api.treeReveal(dir) }, 'Finder'), el('button', { class: 'wm-pill xs', 'data-tip': '폴더를 옮기고 Claude 기록 경로도 함께 (WORKMAP.md 의 경로는 직접 고칩니다)', onclick: () => moveFlow(dir) }, '이동…')));
  const drawer = el('div', { class: 'wm-drawer', onclick: (e) => e.stopPropagation() },
    el('div', { class: 'wm-dh' }, el('div', {}, el('h2', { text: x.name }), el('small', { text: `${x.catTitle} · WORKMAP.md ${x.line}번째 줄` })), el('span', { class: 'spacer' }), el('button', { class: 'wm-x', 'aria-label': '닫기', onclick: close }, wmIco('x'))),
    el('div', { class: 'wm-db' },
      el('div', { class: 'wm-top' }, el('span', { class: 'wm-av' + (x.problems.length ? ' warn' : '') }, wmIco(x.cat)), el('div', { class: 'wm-tt' }, el('b', { text: x.note.replace(/`/g, '') || x.name })), el('span', { class: 'wm-st ' + cls }, cls === 'live' || cls === 'ask' ? el('i') : null, label)),
      el('div', { class: 'wm-tiles' },
        tile('세션', fmtN(ss.length), live ? `실행 중 ${live}` : ''),
        tile('저장소', fmtN(x.repos.length), need > x.repos.length ? `/ ${need} · clone 없음 ${need - x.repos.length}` : '', need > x.repos.length ? 'y' : ''),
        tile('마지막 활동', ss[0] ? fmtAgo(ss[0].lastActivity) : '–'),
        tile('점검', x.problems.length ? `${x.problems.length}건` : '이상 없음', '', x.problems.length ? 'y' : 'ok')),
      x.problems.length ? sec('점검', null, ...x.problems.map((p) => el('div', { class: 'wm-li' }, el('span', { class: 'wm-st warn', text: WM_PROB[p.kind] }), el('div', { class: 'm' }, el('b', { class: 'mono', text: p.path }), el('small', { text: WM_PROB_TIP[p.kind] }))))) : null,
      sec('세션', ss.length > 8 ? `최근 8개 · 모두 ${ss.length}개` : null, ...(sessRows.length ? sessRows : [el('div', { class: 'wm-li faint', text: '이 업무 건의 폴더에서 돈 세션이 없습니다' })])),
      x.sources.length ? sec('소스', x.sources.join(', '), ...srcRows) : null,
      x.docs.length ? sec('문서', null, ...docRows) : null),
    el('div', { class: 'wm-df' },
      x.docDirs[0] && srcs.length ? el('button', { class: 'wm-pill sm pri', 'data-tip': `${x.docDirs[0]} 에서 열고 소스도 읽게 (--add-dir)\n+ ${srcs.join('\n+ ')}`, onclick: () => wmStart({ cwd: x.docDirs[0], addDirs: srcs }) }, wmIco('play'), '문서 + 소스') : null,
      x.docDirs[0] ? el('button', { class: 'wm-pill sm' + (srcs.length ? '' : ' pri'), 'data-tip': x.docDirs[0], onclick: () => wmStart({ cwd: x.docDirs[0] }) }, '문서에서') : null,
      srcs.length ? el('button', { class: 'wm-pill sm' + (x.docDirs[0] ? '' : ' pri'), 'data-tip': srcs.join('\n'), onclick: () => wmStart({ cwd: srcs[0], addDirs: srcs.slice(1) }) }, '소스에서') : null,
      el('span', { class: 'spacer' }),
      ss.length ? null : el('button', { class: 'wm-pill sm danger', 'data-tip': '아직 일을 시작하지 않은 건을 지웁니다: 빈 문서 · 코드 폴더와 WORKMAP.md 의 이 줄 (파일이 있으면 지우지 않음)', onclick: () => wmRemove(x) }, '삭제…'),
      el('button', { class: 'wm-pill sm', 'data-tip': 'WORKMAP.md 의 이 줄을 엽니다', onclick: () => api.openSource(WM.data.root, `WORKMAP.md:${x.line}`) }, '줄 열기')));
  return el('div', { class: 'wm-scrim', onclick: close }, drawer);
}

// 세션이 하나도 없는 건 :: 무엇을 지우는지 보여 주고 확인 뒤 (src/workmap.js unplan · unregister)
async function wmRemove(x) {
  const say = (t) => askConfirm(t, { title: '업무 건 삭제', notice: true, danger: false });
  const pl = await api.workmapUnplan(WM.data.root, x.name).catch((e) => ({ error: e.message }));
  if (pl?.error) return say(pl.error);
  if (!pl || !(await askConfirm(`「${x.name}」 건을 지울까요?\n\n${pl.lines.join('\n')}`, { title: '업무 건 삭제', ok: '삭제' }))) return;
  const r = await api.workmapRemove(WM.data.root, x.name).catch((e) => ({ error: e.message }));
  if (r?.error) say(r.error);
  WM.sel = null; loadWorkmap();
}

function wmCreateCard(d) {
  const go = async (b) => { b.disabled = true; b.textContent = '만드는 중…'; const r = await api.workmapCreate(d.root).catch((e) => ({ root: d.root, error: e.message.replace(/^.*?Error: /, '') })); WM.data = r?.error?.includes('EEXIST') ? await api.workmapRead(d.root) : r; renderWorkmap(); };
  return el('div', { class: 'wm-create' },
    el('span', { class: 'wm-av big' }, wmIco('doc')),
    el('h2', { text: 'WORKMAP.md 가 없습니다' }),
    el('p', { text: `업무 건은 ${shortPath(d.root)}/WORKMAP.md 의 표 한 줄입니다. 업무마다 문서 폴더 (biz/<구분>/<건>) 와 소스 저장소 (repos/<원격 경로>, 또는 워크스페이스 안에 이미 받아 둔 clone — origin 주소로 찾음) 를 잇고, 그 폴더들에서 돈 세션을 한 카드로 모아 봅니다. 이 파일 하나가 원본이라 Claude 세션 (workmap 스킬) 과 CCM 이 함께 씁니다.` }),
    el('div', { class: 'wm-steps' }, el('h5', { text: '만들기를 누르면' }),
      el('div', { class: 'wm-step' }, el('i', { text: '1' }), `${shortPath(d.root)}/WORKMAP.md 를 같은 형식으로 만듭니다 · 고객 · 협력사 · 제품 · 사내 · 소스만 있는 것 표와 예외 목록`),
      el('div', { class: 'wm-step' }, el('i', { text: '2' }), d.seed ? `이미 있는 biz/<구분>/<건> 폴더 ${fmtN(d.seed)}개를 문서 줄로 적습니다 (소스는 "-")` : 'biz/ 아래 업무 폴더가 아직 없어 표는 비어 있습니다'),
      el('div', { class: 'wm-step' }, el('i', { text: '3' }), '폴더와 저장소는 옮기지 않습니다. 이미 있는 파일이면 덮어쓰지 않습니다')),
    el('div', { class: 'wm-act' }, el('button', { class: 'wm-pill', onclick: () => wmSetMode('folders') }, '폴더 보기'), el('button', { class: 'wm-pill pri', onclick: (e) => go(e.currentTarget) }, 'WORKMAP.md 만들기')));
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && WM.sel && S.view === 'workspace' && !document.querySelector('dialog[open]')) { e.preventDefault(); WM.sel = null; renderWorkmap(); } }, true);

// ---- CCMy 업무 등록 (src/ccmy.js register_work): 계획 카드 — 흐름도 (건 → 만들 것들) · 고칠 칸 · 버튼. 고칠 때마다 src/workmap.js plan 으로
// 다시 계산하고, 누르면 고친 값이 그대로 도구 입력이 된다. 만든 뒤에는 결과 카드 (만든 폴더 · WORKMAP 줄 · 세션).
const WM_CATS = [['customer', '고객'], ['partner', '협력사'], ['product', '제품'], ['internal', '사내']];
const WM_CODE = [['none', '자료만'], ['clone', '원격 저장소'], ['local', '이 PC 만']];
const WM_LIVE = new WeakMap(); // 대기 중인 카드 → 그 DOM: 스레드가 다시 그려져도 입력 중인 칸을 잃지 않게
function wmFlow(pl, ed, drop) {
  const leaves = [
    { ico: 'dir', t: `${pl.folder}/`, s: '새 폴더', hi: true },
    ...pl.subs.map((s) => ({ ico: 'dir', t: `${s}/`, sub: s })),
    pl.code && { ico: 'git', t: pl.code.rel, s: pl.code.reuse ? '이미 있음' : pl.code.kind === 'clone' ? '받아 옴' : 'git init' },
    !pl.own && { ico: 'doc', t: 'WORKMAP.md', s: pl.create ? '새 파일' : '+1줄' },
    ed.session?.prompt.trim() && { ico: 'play', t: '세션', s: ed.session.name || pl.name },
  ].filter(Boolean);
  const H = leaves.length * 36 - 6, svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 28 ${H}`); svg.setAttribute('class', 'wmr-lines'); svg.style.height = H + 'px';
  svg.innerHTML = leaves.map((l, i) => `<path d="M0 ${H / 2} C 14 ${H / 2}, 14 ${i * 36 + 15}, 28 ${i * 36 + 15}"${l.hi ? ' class="hi"' : ''}/>`).join('');
  return [
    el('div', { class: 'wmr-node' }, el('b', { text: pl.name }), el('small', { text: pl.parent ? `${pl.catTitle} › ${pl.parent}` : pl.catTitle }), el('span', { class: 'k', text: pl.own ? '업무 아님' : pl.parent ? '새 하위 건' : '새 건' })),
    svg,
    el('div', { class: 'wmr-leaves' }, ...leaves.map((l) => el('div', { class: 'wmr-leaf' + (l.hi ? ' hi' : ''), 'data-tip': l.t === 'WORKMAP.md' ? pl.row : l.hi ? pl.doc : l.t },
      wmIco(l.ico), el('b', { text: l.t }), l.s ? el('small', { text: l.s }) : null,
      l.sub && drop ? el('button', { class: 'x', 'aria-label': `${l.sub} 빼기`, 'data-tip': '이 하위 폴더 빼기', onclick: () => drop(l.sub) }, wmIco('x')) : null))),
  ];
}
function wmWorkCard(m, answer) {
  const live = m.state === 'ask';
  if (live && WM_LIVE.has(m)) return WM_LIVE.get(m);
  const ed = m.edit || (m.edit = JSON.parse(JSON.stringify(m.inp))), flow = el('div', { class: 'wmr-flow' });
  const head = el('div', { class: 'wmr-head' }, el('span', { class: 'wmr-ic' }, wmIco('dir')), el('div', {}, el('b', { text: m.title || '업무 등록' }), el('small', { text: live ? '아직 아무것도 바뀌지 않았습니다' : m.plan.doc })),
    live && !m.title ? el('span', { class: 'wmr-need', text: '확인하면 실행' }) : null);
  const where = el('div', { class: 'wmr-root' }), whereSet = (p) => { where.classList.toggle('new', !!p.create); where.replaceChildren(wmIco('dir'), el('span', { text: `워크스페이스 ${shortPath(p.root)}${p.doc ? ` › ${p.doc}` : ''}` }),
    ...(p.create ? [el('b', { text: p.rootMissing ? ' · 폴더와 WORKMAP.md 를 새로 만듭니다' : ' · WORKMAP.md 를 새로 만듭니다' })] : [])); };
  whereSet(m.plan);
  if (!live) {
    flow.replaceChildren(...wmFlow(m.plan, ed));
    return el('div', { class: 'ccmy-msg confirm wmr' }, head, where, flow, el('div', { class: 'ccmy-sent', text: m.state === 'yes' ? '만듦' : '취소함' }));
  }
  let pl = m.plan, timer = 0, seq = 0, up = ed.parent || pl.parents?.[0]?.name; // up: 「기존 건 아래」로 돌아올 때 고를 상위 건
  const sesOn = () => !!ed.session?.prompt.trim();
  const err = el('div', { class: 'wmr-err', hidden: true }), top = el('div', { class: 'wmr-ctl' }), code = el('div', { class: 'wmr-ctl' });
  const seg = (label, opts, on, pick) => el('div', { class: 'wmr-row' }, el('label', { text: label }),
    el('span', { class: 'wmr-seg' }, ...opts.map(([k, t]) => el('button', { class: k === on ? 'on' : '', text: t, onclick: () => { pick(k); changed(); } }))));
  const field = (label, value, set, opt = {}) => el('div', { class: 'wmr-row' }, el('label', { text: label }),
    el(opt.area ? 'textarea' : 'input', { class: 'wmr-in' + (opt.mono ? ' mono' : ''), [opt.area ? 'text' : 'value']: value, placeholder: opt.ph || '', rows: opt.area ? 4 : undefined, spellcheck: false, oninput: (e) => { set(e.target.value); changed(); } }));
  const url = field('주소', ed.url || '', (v) => { ed.url = v.trim(); }, { mono: true, ph: 'https://git… 또는 git@…' });
  const more = el('div', { class: 'wmr-row' }, el('label', { text: '하위' }), el('input', { class: 'wmr-in', 'aria-label': '하위 폴더 추가', placeholder: '하위 폴더 이름 · Enter 로 추가 (예: 회의)', spellcheck: false,
    onchange: (e) => { const v = e.target.value.trim(); e.target.value = ''; if (v && !(ed.subfolders || []).includes(v)) { ed.subfolders = [...(ed.subfolders || []), v]; changed(); } } })); // change: Enter, or leaving the box for 만들기
  const draw = () => {
    flow.replaceChildren(...wmFlow(pl, ed, (s) => { ed.subfolders = (ed.subfolders || []).filter((x) => x.replace(/\/+$/, '').trim() !== s); changed(); }));
    top.replaceChildren(...[
      seg('어디에', [['new', '새 건'], up ? ['sub', '기존 건 아래'] : null, ['own', '개인 폴더']].filter(Boolean), ed.own ? 'own' : ed.parent ? 'sub' : 'new', (k) => {
        delete ed.own; delete ed.parent;
        if (k === 'own') ed.own = true; else if (k === 'sub') ed.parent = up; else if (!ed.category) ed.category = pl.cat || 'internal'; }),
      ed.own ? null : ed.parent ? el('div', { class: 'wmr-row' }, el('label', { text: '상위 건' }), el('select', { class: 'wmr-in', 'aria-label': '상위 건', onchange: (e) => { ed.parent = up = e.target.value; changed(); } },
        ...pl.parents.map((x) => el('option', { value: x.name, text: `${x.name} (${x.catTitle})`, selected: x.name === ed.parent ? '' : null }))))
        : seg('구분', WM_CATS, ed.category, (k) => { ed.category = k; })].filter(Boolean)); // replaceChildren would write null as text
    code.replaceChildren(...(ed.own ? [] : [seg('코드', WM_CODE, ed.code || 'none', (k) => { ed.code = k; })]));
    url.hidden = !!ed.own || ed.code !== 'clone';
    bare.hidden = !!m.title || !sesOn(); make.textContent = sesOn() ? '만들고 세션 시작' : '만들기';
  };
  const go = (session) => answer(m, true, Object.fromEntries(['name', 'folder', 'own', 'category', 'parent', 'subfolders', 'note', 'code', 'url', 'session'].map((k) => [k, k === 'session' ? (session && sesOn() ? { name: ed.session.name.trim() || ed.name, prompt: ed.session.prompt } : null) : ed[k] ?? null])));
  const bare = el('button', { text: '세션 없이 만들기', onclick: () => go(false) }), make = el('button', { class: 'p', onclick: () => go(true) });
  const acts = [el('button', { text: '취소', onclick: () => answer(m, false) }), bare, make];
  const changed = () => { draw(); clearTimeout(timer); timer = setTimeout(async () => { // 다시 계산이 막히면 (이미 있는 폴더 · 잘못된 이름) 사유를 보이고 누를 수 없게
    const n = ++seq, empty = !ed.name.trim() || !ed.folder, r = await api.workmapPlan(m.plan.root, ed).catch((e) => ({ error: e.message })); if (n !== seq) return;
    if (m.title && empty) { // 「새 업무」를 아직 채우는 중: 오류가 아니라 미리보기
      err.hidden = true; flow.classList.remove('stale'); make.disabled = true; pl = wmBlank(pl, ed); whereSet(pl); draw(); return;
    }
    err.hidden = !r?.error; err.textContent = r?.error || ''; flow.classList.toggle('stale', !!r?.error);
    for (const b of acts.slice(1)) b.disabled = !!r?.error;
    if (r && !r.error) { pl = m.plan = { ...r, root: m.plan.root }; whereSet(pl); draw(); }
  }, 250); };
  draw(); if (m.title) make.disabled = true;
  const card = el('div', { class: 'ccmy-msg confirm wmr' }, head, top, flow, where, err,
    el('div', { class: 'wmr-ctl' }, field('이름', ed.name || '', (v) => { ed.name = v; }, { ph: '사람이 읽는 이름' }), field('폴더', ed.folder || '', (v) => { ed.folder = v.trim(); }, { mono: true, ph: '영문 소문자 · 숫자 · 하이픈' }), more, code, url,
      ed.session && !m.title ? field('세션', ed.session.name, (v) => { ed.session.name = v; }) : null, ed.session ? field('첫 지시', ed.session.prompt, (v) => { ed.session.prompt = v; }, { area: true, ph: '비워 두면 세션 없이 만듭니다' }) : null),
    el('div', { class: 'wmr-lock' }, '이미 있는 폴더 · 줄은 덮어쓰지 않습니다 · 개인 폴더는 WORKMAP.md 에 넣지 않습니다'),
    el('div', { class: 'ccmy-acts' }, ...acts));
  WM_LIVE.set(m, card);
  return card;
}
// 업무 건 화면의 「새 업무」 · 「하위 건」: CCMy 와 같은 카드를 빈 채로 창에 띄우고, 누르면 모델 없이 바로 만든다. 끝나면 같은 결과 카드
const wmBlank = (pl, ed) => { const up = WM.data.items.find((x) => x.name === ed.parent), folder = ed.folder || '폴더-이름', cat = up?.cat || ed.category;
  return { ...pl, own: ed.own, name: ed.name.trim() || '이름 없음', folder, cat, catTitle: ed.own ? '개인 폴더' : up?.catTitle || WM_CATS.find(([k]) => k === cat)[1], parent: up?.name || null, subs: ed.subfolders || [], code: null, doc: ed.own ? folder : `${up ? up.docs[0] : `biz/${cat}`}/${folder}` }; };
function wmNew(parent) {
  const d = WM.data, dlg = $('#dlg-work'), inp = { name: '', folder: '', category: 'internal', ...(parent ? { parent } : {}), session: { name: '', prompt: '' } };
  const m = { state: 'ask', title: parent ? '하위 건 추가' : '새 업무', inp, plan: wmBlank({ root: d.root, create: !d.exists, parents: d.items.filter((x) => x.docs.length).map((x) => ({ name: x.name, catTitle: x.catTitle })) }, inp) };
  let busy = false;
  const card = wmWorkCard(m, async (_m, ok, p) => {
    if (busy) return; if (!ok) return dlg.close();
    busy = true; card.inert = true; card.classList.add('busy');
    const r = await api.workmapRegister(d.root, Object.fromEntries(Object.entries(p).filter(([, v]) => v !== null))).catch((e) => ({ error: e.message }));
    busy = false; card.inert = false; card.classList.remove('busy');
    if (r.error) { const e = $('.wmr-err', card); e.hidden = false; e.textContent = r.error; return; }
    loadWorkmap();
    const done = wmWorkDone(r), acts = $('.ccmy-acts', done); acts.append(el('button', { text: '닫기' })); acts.addEventListener('click', (e) => { if (e.target.closest('button')) dlg.close(); }, true);
    if (dlg.open) dlg.replaceChildren(done); // Esc 로 닫았어도 만들기는 끝까지 간다
  });
  dlg.replaceChildren(card); dlg.showModal(); $('.wmr-in[placeholder="사람이 읽는 이름"]', card).focus();
}
function wmWorkDone(m) {
  const tile = (cls, ico, label, big, small) => el('div', { class: 'wmr-tile ' + cls }, el('span', { class: 'wmr-corner' }, wmIco(ico)), el('label', { text: label }), el('b', { text: big }), el('small', { text: small, 'data-tip': small }));
  const s = m.session, ses = s?.id && S.sessions.find((x) => x.short === s.id);
  const show = () => { try { localStorage.setItem('wsMode', 'items'); } catch { /* fine */ } WM.tab = 'items'; WM.sel = `${m.cat}:${m.line}`; setView('workspace'); };
  return el('div', { class: 'ccmy-msg wmr-done' },
    el('div', { class: 'wmr-trio' },
      tile('inv', 'dir', '만든 폴더', String(1 + m.subs.length), [`${m.folder}/`, ...m.subs].join(' · ') + (m.code ? ` · 코드 ${m.code.rel}` : '')),
      m.own ? null : tile('neu', 'doc', 'WORKMAP.md', m.created ? '새 파일' : '+1', `${m.created ? `${shortPath(m.root)} 에 · ` : ''}${m.line}번째 줄 · 점검 ${m.problems.length ? `${m.problems.length}건` : '이상 없음'}`),
      s ? (s.error ? tile('warn', 'play', '세션', '시작 못함', s.error) : tile('acc', 'play', '세션 시작', s.name, '탭을 열었습니다')) : null),
    el('div', { class: 'ccmy-acts' }, m.own ? null : el('button', { class: 'p', text: '업무 건에서 보기', onclick: show }), el('button', { text: 'Finder', onclick: () => api.treeReveal(m.docDir) }),
      ses ? el('button', { text: '세션 열기', onclick: () => ccmyGo(ses.sessionId) }) : null,
      s?.error ? el('button', { text: '새 세션 창에서', 'data-tip': '이 폴더에서 새 세션 창을 엽니다 (이름 · 첫 지시는 채워 둠). 처음 여는 폴더면 터미널에서 신뢰 확인을 거칩니다', onclick: () => {
        setView('sessions'); openNewSession(m.docDir, { addDirs: m.codeDir ? [m.codeDir] : [] }); $('#new-name').value = s.name || ''; $('#new-prompt').value = s.prompt || ''; } }) : null));
}
