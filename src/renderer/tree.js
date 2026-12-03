// Folder tree beside the session: the selected session's base folder (never its worktree), read one level at a time.
/* global S, $, el, cur, shellCwd, setView, api, ctx, hideCtx, hideTip, isAway */
const TREE_HIDE = new Set(['.git', 'node_modules', '.DS_Store']);
const TREE = { on: false, all: false, root: null, open: new Set(), cache: new Map(), draw: 0, shut: false };
const TREE_KINDS = [[/^\.git(ignore|attributes|modules|keep)$/, 'git'], [/\.(md|markdown|mdx)$/i, 'md'], [/\.jsonc?$/i, 'json'], [/\.py$/i, 'py'], [/\.(sh|bash|zsh|fish|command)$/i, 'sh'], [/\.(js|mjs|cjs|jsx)$/i, 'js'], [/\.tsx?$/i, 'ts'],
  [/\.(css|scss|less)$/i, 'css'], [/\.(html?|vue|svelte|xml)$/i, 'html'], [/\.(png|jpe?g|gif|svg|webp|ico|icns)$/i, 'img'], [/\.(ya?ml|toml|conf|ini|env|lock)$|^\.[^.]+$/i, 'gear']];
const TREE_KIND = (n) => (TREE_KINDS.find(([re]) => re.test(n)) || [0, 'file'])[1];
try { TREE.on = localStorage.getItem('treeOn') === '1'; TREE.all = localStorage.getItem('treeAll') === '1'; } catch { /* defaults */ }
const treePane = $('#tree-pane'), treeBody = el('div', { class: 'tree-body', role: 'tree' }), treeTitle = el('span', { class: 'tn' });
const treeBtn = (cls, tip, fn) => el('button', { class: 'ico ' + cls, 'aria-label': tip, 'data-tip': tip, onclick: (e) => { e.stopPropagation(); fn(); } });
const treeAllBtn = treeBtn('eye', '숨긴 항목 보기', () => { TREE.all = !TREE.all; try { localStorage.setItem('treeAll', TREE.all ? '1' : '0'); } catch { /* not kept */ } treeDraw(); });
// the root row folds the whole tree, like the workspace row of an editor's explorer
const treeRoot = el('div', { class: 'tree-root', role: 'button', tabindex: '0', onclick: () => { TREE.shut = !TREE.shut; treeDraw(); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); treeRoot.click(); } } },
  el('span', { class: 'tw' }), treeTitle, treeAllBtn, treeBtn('refresh', '새로고침', () => treeRefresh()), treeBtn('fold', '모두 접기', () => { TREE.open.clear(); treeDraw(); }));
treePane.append(
  el('div', { class: 'tree-head' }, el('span', { class: 'tree-cap', text: '탐색기' }), treeBtn('close', '닫기', () => treeToggle(false))),
  treeRoot, treeBody, el('div', { id: 'tree-divider' }));
try { const w = +localStorage.getItem('treeW'); if (w) treePane.style.width = w + 'px'; } catch { /* default width */ }

const treeJoin = (dir, name) => dir.replace(/[\\/]$/, '') + (dir.includes('\\') && !dir.includes('/') ? '\\' : '/') + name;
const treeBase = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
async function treeList(dir) {
  if (!TREE.cache.has(dir)) TREE.cache.set(dir, api.treeList(dir).then((list) => list.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, undefined, { numeric: true })), (e) => ({ error: e.message })));
  return TREE.cache.get(dir);
}
async function treeRows(dir, depth, out) {
  const list = await treeList(dir);
  if (list.error) { out.push(el('div', { class: 'tree-note', style: `padding-left:${30 + depth * 16}px`, text: '읽을 수 없습니다' })); return; }
  const shown = list.filter((f) => TREE.all || !TREE_HIDE.has(f.name));
  if (!shown.length && depth) out.push(el('div', { class: 'tree-note', style: `padding-left:${52 + depth * 16}px`, text: '비어 있음' }));
  for (const f of shown) {
    const p = treeJoin(dir, f.name), open = f.dir && TREE.open.has(p);
    out.push(el('button', { class: 'tree-row' + (f.dir ? ' dir' : '') + (f.name.startsWith('.') || TREE_HIDE.has(f.name) ? ' dot' : ''), role: 'treeitem', 'aria-expanded': f.dir ? String(open) : null, style: `padding-left:${26 + depth * 16}px;--d:${depth}`, title: p,
      onclick: () => { if (!f.dir) return; if (open) TREE.open.delete(p); else { TREE.open.add(p); TREE.cache.delete(p); } treeDraw(); },
      oncontextmenu: (e) => treeMenu(e, p) },
    el('span', { class: 'tw' + (open ? ' open' : '') }), el('span', { class: 'ti ' + (f.dir ? 'folder' : TREE_KIND(f.name)) }), el('span', { class: 'tn', text: f.name })));
    if (open) await treeRows(p, depth + 1, out);
  }
}
async function treeDraw() {
  const n = ++TREE.draw, root = TREE.root;
  treeAllBtn.classList.toggle('on', TREE.all); treeAllBtn.dataset.tip = TREE.all ? '숨긴 항목 감추기 (.git · node_modules)' : '숨긴 항목 보기 (.git · node_modules)';
  treeTitle.textContent = root ? treeBase(root) : '폴더'; treeRoot.title = root || ''; treeRoot.hidden = !root; treeRoot.firstChild.classList.toggle('open', !TREE.shut);
  if (root && TREE.shut) return treeBody.replaceChildren();
  if (!root) return treeBody.replaceChildren(el('div', { class: 'tree-note', text: '세션을 고르면 그 세션의 폴더가 보입니다' }));
  const out = []; await treeRows(root, 0, out);
  if (n !== TREE.draw) return; // a newer draw started meanwhile
  const top = treeBody.scrollTop; treeBody.replaceChildren(...out); treeBody.scrollTop = top;
}
function treeRefresh() { TREE.cache.clear(); treeDraw(); }
// called whenever the selected session may have changed
function treeSync() {
  if (!TREE.on) return;
  const s = cur(), away = isAway(s), root = s && !away ? shellCwd(s) || null : null;
  if (root === TREE.root && !away) return;
  TREE.root = root; treeBody.scrollTop = 0;
  if (away) { ++TREE.draw; treeRoot.hidden = true; return treeBody.replaceChildren(el('div', { class: 'tree-note', text: '원격 PC 세션의 폴더는 아직 볼 수 없습니다' })); } // 같은 경로가 이 PC 에도 있으면 엉뚱한 폴더가 보인다
  treeRefresh();
}
function treeToggle(on = !TREE.on) {
  TREE.on = on; try { localStorage.setItem('treeOn', on ? '1' : '0'); } catch { /* not kept */ }
  treePane.classList.toggle('hidden', !on); $('#btn-tree').classList.toggle('active', on);
  if (on) { TREE.root = undefined; treeSync(); }
}
function treeMenu(e, p) {
  e.preventDefault(); e.stopPropagation(); if (typeof hideTip === 'function') hideTip();
  const item = (text, fn) => el('div', { class: 'item', text, onclick: () => { hideCtx(); fn(); } });
  const rel = p.slice(TREE.root.length + 1), copy = (t) => navigator.clipboard.writeText(t).catch(() => {});
  ctx.replaceChildren(el('div', { class: 'head', text: rel }), item(/Mac/.test(navigator.platform) ? 'Finder에서 보기' : '탐색기에서 보기', () => api.treeReveal(p)), item('경로 복사', () => copy(p)), item('상대 경로 복사', () => copy(rel)));
  ctx.classList.remove('hidden');
  ctx.style.left = Math.min(e.clientX, innerWidth - ctx.offsetWidth - 8) + 'px'; ctx.style.top = Math.min(e.clientY, innerHeight - ctx.offsetHeight - 8) + 'px';
}
$('#btn-tree').onclick = () => { if (S.view !== 'sessions') { setView('sessions'); treeToggle(true); } else treeToggle(); };
window.addEventListener('focus', () => { if (TREE.on && TREE.root) treeRefresh(); }); // ponytail: re-read on focus instead of watching folders; add fs.watch on open folders if live updates matter
(() => { // drag the right edge to resize
  let drag = false;
  $('#tree-divider').onmousedown = (e) => { drag = true; e.preventDefault(); document.body.classList.add('dragging'); };
  window.addEventListener('mousemove', (e) => { if (drag) treePane.style.width = Math.min(Math.max(e.clientX, 160), innerWidth * 0.5) + 'px'; });
  window.addEventListener('mouseup', () => { if (!drag) return; drag = false; document.body.classList.remove('dragging'); try { localStorage.setItem('treeW', String(treePane.offsetWidth)); } catch { /* not kept */ } });
})();
treeToggle(TREE.on);
