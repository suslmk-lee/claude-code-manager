'use strict';
/* global $, el, S, api, fmtN, fmtAgo, shortPath, openSession, openNewSession, setView, sessionRow, svgIcon, gitMark, viewCloseBtn, LAB_ON, WS, wsRoots, under, sessionHome, stateOf, moveFlow, loadWorkspace */
// 워크스페이스 › 업무 건 (실험 기능 'workmap', src/workmap.js): <루트>/WORKMAP.md 의 표 한 줄 = 카드 하나 — 문서 폴더 · 소스 저장소 ·
// 비고, 그 폴더들에서 돈 세션. 카드를 누르면 오른쪽 상세 패널 (세션 · 소스 · 문서 · 점검, 세션 시작). WORKMAP.md 가 없으면 만들기부터.
// 원본은 그 파일: 여기서는 읽기만 하고 (만들기 빼고), 줄을 더하는 건 다음 단계 (새 업무).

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
  play: '<path d="M7 5l12 7-12 7z"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', ref: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>', srch: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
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
  const homes = items.flatMap((x) => [...x.docDirs, ...x.srcDirs].map((d) => ({ d, x }))).sort((a, b) => b.d.length - a.d.length);
  const by = new Map(items.map((x) => [wmKey(x), []]));
  for (const s of S.sessions) { if (s.machine) continue; const h = sessionHome(s), m = h && homes.find((o) => under(h, o.d)); if (m) by.get(wmKey(m.x)).push(s); }
  for (const ss of by.values()) ss.sort((a, b) => (b.live - a.live) || (b.lastActivity || 0) - (a.lastActivity || 0));
  return by;
}
const wmHas = (x, d) => x.repos.some((r) => under(r.path, d)); // a source folder that is on this PC
// where a new session starts: where this item's sessions started before (한 건은 늘 같은 위치에서 — 기록 · 메모리가 나뉘지 않게),
// else its 문서 폴더 with the sources added, else its source folder
function wmDefault(x, ss) {
  const srcs = x.srcDirs.filter((d) => wmHas(x, d));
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
  if (!d || d.error) { pane.replaceChildren(wmHead(null), el('div', { class: 'empty', text: d?.error ? `WORKMAP.md 를 읽지 못했습니다: ${d.error}` : '업무 건이 꺼져 있습니다 (설정 › 실험 기능)' })); return; }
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
    el('button', { class: 'wm-pill', 'data-tip': '다시 읽고 점검', onclick: loadWorkmap }, wmIco('ref'), '다시 읽기'), viewCloseBtn());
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
    el('b', { text: '아직 업무 건이 없습니다' }), el('p', { text: 'WORKMAP.md 의 구분별 표에 「| 건 | `biz/<구분>/<건>` | `호스트/그룹/저장소` | 비고 |」 한 줄을 더하면 여기에 카드로 나타납니다. Claude 세션에 업무 등록을 맡겨도 됩니다 (같은 파일을 고칩니다).' }),
    el('button', { class: 'wm-pill pri', onclick: () => api.openSource(d.root, 'WORKMAP.md') }, wmIco('doc'), 'WORKMAP.md 열기')));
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
  const [cls, label] = wmState(x, ss), srcs = x.srcDirs.filter((d) => wmHas(x, d)), live = ss.filter((s) => s.live).length;
  const need = x.sources.filter((s) => !s.endsWith('/*')).length;
  const sec = (title, right, ...rows) => el('div', { class: 'wm-ds' }, el('h4', {}, title, right ? el('small', { text: right }) : null), ...rows);
  const tile = (l, v, sub, c = '') => el('div', { class: 'wm-tile' }, el('label', { text: l }), el('b', { class: c, text: v }), sub ? el('small', { text: sub }) : null);
  const sessRows = ss.slice(0, 8).map((s) => sessionRow(s));
  const srcRows = x.sources.flatMap((s, i) => {
    const mine = x.repos.filter((r) => under(r.path, x.srcDirs[i]));
    if (!mine.length) return [el('div', { class: 'wm-li' }, el('span', { class: 'wm-sq' }, wmIco('git')), el('div', { class: 'm' }, el('b', { text: s }), el('small', { text: s.endsWith('/*') ? '이 그룹의 저장소가 이 PC 에 없습니다' : `repos/${s} 로 받으면 이어집니다` })), el('span', { class: 'wm-st warn', text: 'clone 없음' }))];
    return mine.map((r) => el('div', { class: 'wm-li' }, el('span', { class: 'wm-sq' }, wmIco('git')),
      el('div', { class: 'm' }, el('b', { text: r.rel.split('/').slice(1).join('/') }), gitMark(el('small', { text: '' }), r.path)),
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
      el('button', { class: 'wm-pill sm', 'data-tip': 'WORKMAP.md 의 이 줄을 엽니다', onclick: () => api.openSource(WM.data.root, `WORKMAP.md:${x.line}`) }, '줄 열기')));
  return el('div', { class: 'wm-scrim', onclick: close }, drawer);
}

function wmCreateCard(d) {
  const go = async (b) => { b.disabled = true; b.textContent = '만드는 중…'; const r = await api.workmapCreate(d.root).catch((e) => ({ root: d.root, error: e.message.replace(/^.*?Error: /, '') })); WM.data = r?.error?.includes('EEXIST') ? await api.workmapRead(d.root) : r; renderWorkmap(); };
  return el('div', { class: 'wm-create' },
    el('span', { class: 'wm-av big' }, wmIco('doc')),
    el('h2', { text: 'WORKMAP.md 가 없습니다' }),
    el('p', { text: `업무 건은 ${shortPath(d.root)}/WORKMAP.md 의 표 한 줄입니다. 업무마다 문서 폴더 (biz/<구분>/<건>) 와 소스 저장소 (repos/<원격 경로>) 를 잇고, 그 폴더들에서 돈 세션을 한 카드로 모아 봅니다. 이 파일 하나가 원본이라 Claude 세션 (workmap 스킬) 과 CCM 이 함께 씁니다.` }),
    el('div', { class: 'wm-steps' }, el('h5', { text: '만들기를 누르면' }),
      el('div', { class: 'wm-step' }, el('i', { text: '1' }), `${shortPath(d.root)}/WORKMAP.md 를 같은 형식으로 만듭니다 · 고객 · 협력사 · 제품 · 사내 · 소스만 있는 것 표와 예외 목록`),
      el('div', { class: 'wm-step' }, el('i', { text: '2' }), d.seed ? `이미 있는 biz/<구분>/<건> 폴더 ${fmtN(d.seed)}개를 문서 줄로 적습니다 (소스는 "-")` : 'biz/ 아래 업무 폴더가 아직 없어 표는 비어 있습니다'),
      el('div', { class: 'wm-step' }, el('i', { text: '3' }), '폴더와 저장소는 옮기지 않습니다. 이미 있는 파일이면 덮어쓰지 않습니다')),
    el('div', { class: 'wm-act' }, el('button', { class: 'wm-pill', onclick: () => wmSetMode('folders') }, '폴더 보기'), el('button', { class: 'wm-pill pri', onclick: (e) => go(e.currentTarget) }, 'WORKMAP.md 만들기')));
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && WM.sel && S.view === 'workspace' && !document.querySelector('dialog[open]')) { e.preventDefault(); WM.sel = null; renderWorkmap(); } }, true);
