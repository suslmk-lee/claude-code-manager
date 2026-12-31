// 새 세션 › 원격 PC 의 작업 폴더 :: the folder field belongs to one PC at a time, and 「선택…」 opens that PC's folders (host.js dirs)
/* global $, el, S, api, svgIcon, ICON, dlg, whoOf, isAbs, baseName */
const pcOf = (profile) => /^@[^/]+/.exec(profile || '')?.[0] || ''; // '@pc/x' → '@pc' ('' = this PC)
// the folders that PC's sessions worked in, latest first
function pcRecent(pc) {
  const l = [...S.sessions].sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0)).filter((s) => pcOf(s.profile) === pc && isAbs(s.cwd) && !/[\\/]\.claude[\\/]worktrees[\\/]/.test(s.cwd));
  return [...new Set(l.map((s) => s.cwd))];
}
// another PC chosen: what the field held there before, else the project of the same name among its recent folders, else empty
function newPcDir() {
  const inp = $('#new-cwd'), pc = whoOf($('#new-mode').value) === 'claude' ? pcOf($('#new-profile').value) : '', was = dlg.__pc || '';
  if (pc !== was) {
    const from = inp.value; dlg.__dirs[was] = from; dlg.__base = from ? baseName(from) : dlg.__base;
    inp.value = dlg.__dirs[pc] ?? (pcRecent(pc).find((d) => baseName(d) === dlg.__base) || ''); dlg.__pc = pc;
  }
  inp.readOnly = !pc; inp.placeholder = pc ? `${pc.slice(1)} 의 폴더를 고르거나 경로를 적으세요` : '폴더를 선택하세요';
}
// → the chosen folder, or null. The recent ones first; a click on a folder goes into it
function pickPcDir(pc, start) {
  const d = $('#dlg-pcdir'), list = $('#pcd-list'), ok = $('#pcd-ok'), up = $('#pcd-up'), path = $('#pcd-path'); let at = null, seq = 0;
  const short = (p) => (at && (p === at.home || p.startsWith(at.home + '/') || p.startsWith(at.home + '\\')) ? '~' + p.slice(at.home.length) : p);
  const row = (name, note, fn) => el('button', { type: 'button', class: 'pcd-row', onclick: fn }, svgIcon(ICON.folder), el('b', { text: name }), note ? el('small', { text: note }) : null);
  $('#pcd-title').textContent = `${pc.slice(1)} 의 폴더`;
  return new Promise((res) => {
    const done = (v) => { d.onclose = null; seq++; if (d.open) d.close(); res(v); };
    const go = async (dir, first) => {
      const n = ++seq; ok.disabled = up.disabled = true; if (first) { path.textContent = ''; list.replaceChildren(el('p', { class: 'hint', text: '불러오는 중…' })); }
      const r = await api.pcDirs(pc, dir).catch((e) => ({ error: String(e.message).replace(/^.*?Error: /, '') }));
      if (n !== seq) return;
      if (r.missing && dir) return go('', first); // the field held a folder that PC does not have: from its home
      if (r.error) { up.disabled = !at?.up; ok.disabled = !at; return list.replaceChildren(el('p', { class: 'hint', text: r.error })); }
      at = r; path.textContent = short(r.dir); up.disabled = !r.up; ok.disabled = false;
      const recent = first ? pcRecent(pc).slice(0, 6) : [];
      list.replaceChildren(...(recent.length ? [el('h6', { text: '최근에 쓴 폴더' }), ...recent.map((p) => row(baseName(p), short(p), () => done(p))), el('h6', { text: `${short(r.dir)} 안의 폴더` })] : []),
        ...(r.list.length ? r.list.map((x) => row(x.name, '', () => go(x.dir))) : [el('p', { class: 'hint', text: r.denied ? '그 PC 가 이 폴더를 보여 주지 않습니다 (권한).' : '안에 폴더가 없습니다.' })]));
      list.scrollTop = 0;
    };
    up.onclick = () => go(at.up); ok.onclick = () => done(at.dir); $('#pcd-no').onclick = () => done(null); d.onclose = () => done(null);
    d.showModal(); go(start, true);
  });
}
