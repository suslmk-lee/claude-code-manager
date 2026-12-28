'use strict';
/* global $, el, S, fmtN, shortPath, api, openSession, renderDetail, closeFlyout, renderSessionList, marked */
// Markdown for user / assistant text. Raw HTML in the source is shown escaped; links open externally (main.js).
const mdRenderer = new marked.Renderer();
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
mdRenderer.html = ({ text }) => escHtml(text);
mdRenderer.link = function ({ href, title, tokens }) {
  const inner = this.parser.parseInline(tokens);
  return /^(https?:|mailto:)/i.test(href) ? `<a href="${escHtml(href)}" target="_blank" rel="noopener"${title ? ` title="${escHtml(title)}"` : ''}>${inner}</a>` : inner;
};
mdRenderer.image = ({ text }) => escHtml(text ? `[이미지: ${text}]` : '[이미지]');
// CommonMark refuses `**굵게**이` (closing ** followed by a letter after punctuation); Korean particles make that common.
const strongLoose = {
  name: 'strongLoose', level: 'inline',
  start(src) { return src.indexOf('**'); },
  tokenizer(src) { const m = /^\*\*(?=\S)([^\n]*?\S)\*\*/.exec(src); return m ? { type: 'strongLoose', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) } : undefined; },
  renderer(token) { return `<strong>${this.parser.parseInline(token.tokens)}</strong>`; },
};
marked.use({ renderer: mdRenderer, gfm: true, breaks: true, extensions: [strongLoose], tokenizer: delDoubleOnly }); // delDoubleOnly: mdansi.js (shared) — only ~~double~~ tildes strike through
function mdBody(text) { const d = el('div', { class: 'md-body' }); d.innerHTML = marked.parse(text || ''); return d; }
// 대화 서브탭: read-only transcript (paged from the end) and the flyout's full-text search.

const TR = new Map(); // sessionId → { from, total, turns, filter }
// tool calls (⚙ Bash/Write …) and their result rows in the 대화 tab: hidden by default, toggle in the bar, remembered
const toolsShown = () => { try { return localStorage.getItem('showTools') === '1'; } catch { return false; } };
const turnsClass = () => 'turns' + (toolsShown() ? '' : ' no-tools');
const PAGE = 200;

const localTime = (ts) => ts ? new Date(ts).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) : '';
// 포크 :: 답변 아래의 「여기서 포크」 (대화 탭 · CCMy 모드) 와 세션 우클릭 › 포크. s 의 대화를 uuid 의 답변까지 (없으면 전부) 복사한 새 세션
const canFork = (s) => !!s?.file && !foreign(s) && s.profile === 'default';
let forking = false;
// a folder that is no git repository (one that holds several, a plain folder) has no worktree: the same folder is offered instead
async function forkFrom(s, uuid, worktree) {
  if (await forkOnce(s, uuid, worktree) === 'norepo' && await askConfirm(`이 세션의 폴더는 git 저장소가 아니라 코드 사본 (별도 작업 폴더) 을 만들 수 없습니다.\n${shortPath(s.cwd)}\n\n대신 원래 세션이 일하던 이 폴더에서 새 세션을 열까요?\n대화만 복사되고 파일은 두 세션이 함께 씁니다. 두 세션이 같은 파일을 동시에 고치면 서로 덮어쓸 수 있습니다.`, { title: '포크', ok: '이 폴더에서 열기', danger: false })) forkOnce(s, uuid, false);
}
// 포크의 탭은 원본 (과 그 뒤의 하위 세션 · 먼저 만든 포크) 바로 뒤에
function besideSource(id, from) {
  const near = (x) => x === from || S.sessions.find((y) => y.sessionId === x)?.madeById === from;
  let i = S.tabs.indexOf(from); if (i < 0 || S.tabs.includes(id)) return;
  while (i + 1 < S.tabs.length && near(S.tabs[i + 1])) i++;
  S.tabs.splice(i + 1, 0, id);
}
async function forkOnce(s, uuid, worktree) {
  if (forking) return;
  forking = true; document.body.classList.add('forking');
  try {
    const base = s.name.replace(/ \(fork(?: \d+)?\)$/, ''), used = new Set(S.sessions.map((x) => x.name));
    let name = `${base} (fork)`; for (let i = 2; used.has(name); i++) name = `${base} (fork ${i})`;
    const r = await api.forkSession({ sessionId: s.sessionId, uuid, cwd: s.cwd, name, model: s.lastModel, effort: s.job?.effort, permissionMode: s.permissionMode, worktree }).catch((e) => ({ ok: false, output: e.message }));
    if (!r.ok && r.notRepo) return 'norepo';
    if (!r.ok) return alert(r.untrusted ? `Claude Code 가 아직 신뢰하지 않는 폴더라 포크하지 못했습니다. 새 세션(+)으로 이 폴더를 한 번 열어 주세요.\n${s.cwd}` : `포크하지 못했습니다.\n${r.output || ''}`);
    for (let i = 0; i < 8; i++) { await loadSessions(); if (S.sessions.some((x) => x.sessionId === r.sessionId)) { besideSource(r.sessionId, s.sessionId); return openSession(r.sessionId); } await new Promise((ok) => setTimeout(ok, 700)); }
    alert(`포크는 만들었지만 목록에 아직 나오지 않습니다: ${name}`);
  } finally { forking = false; document.body.classList.remove('forking'); }
}
const FORK_WAYS = [[false, '같은 폴더에서', '원래 세션이 일하던 폴더 그대로 · 대화만 복사되고 파일은 두 세션이 함께 씁니다'], [true, '별도 작업 폴더에서', '코드 사본을 따로 만들어 서로 겹치지 않습니다 (git worktree · 마지막 커밋 기준, 커밋 안 한 변경은 빠짐) · git 저장소에서만']];
const forkBtn = (s, uuid) => (uuid && canFork(s) ? el('button', { class: 'fork-btn', 'aria-label': '여기서 포크', 'data-tip': '여기서 포크\n이 답변까지의 대화로 새 세션을 시작합니다. 지금 세션은 그대로입니다', onclick: (e) => pickMenu(e.currentTarget, [{ title: '여기서 포크' }, ...FORK_WAYS.map(([wt, text, note]) => ({ text, note, fn: () => forkFrom(s, uuid, wt) }))]) }, svgIcon(ICON.fork), '포크') : null);

function turnEl(t, s) { // s: the session, for 포크 under an answer
  const time = t.ts ? fmtLocalStamp(t.ts) : ''; // local time (the raw stamps are UTC)
  if (t.role === 'meta') {
    if (t.kind === 'compact') return el('div', { class: 'turn meta', id: 'turn-' + t.i }, el('span', { class: 'glyph-ok', text: '✱' }), ` 대화가 길어져 여기서 앞부분을 요약하고 이어 갑니다 · ${localTime(t.ts)}`);
    if (t.kind === 'duration') return el('div', { class: 'turn meta', id: 'turn-' + t.i }, el('span', { class: 'glyph-ok', text: '✱' }), ` 완료 · ${(t.ms / 1000).toFixed(1)}s · ${localTime(t.ts)}`);
    return el('div', { class: 'turn meta recap', id: 'turn-' + t.i }, el('span', { class: 'glyph-ok', text: '※' }), el('b', { text: ' recap: ' }), t.text);
  }
  if (t.role === 'tool') return el('div', { class: 'turn tool', id: 'turn-' + t.i }, el('span', { class: 'who', text: '⚙ ' + t.name }), el('span', { class: 'tsum', text: t.text }), el('span', { class: 'time', text: time }));
  if (t.role === 'result') return el('details', { class: 'turn result' + (t.isError ? ' err' : ''), id: 'turn-' + t.i }, el('summary', { text: `${t.isError ? '오류 결과' : '도구 결과'} · ${fmtN(t.text.length)}자` }), el('pre', { text: t.text }));
  return el('div', { class: 'turn ' + t.role, id: 'turn-' + t.i },
    el('div', { class: 'head' }, el('span', { class: 'who', text: t.role === 'user' ? '나' : t.who ? t.who : /^(gpt|o\d|codex)/.test(t.model || '') ? 'Codex' : /^gemini/.test(t.model || '') ? 'Antigravity' : 'Claude' }), t.model ? el('span', { class: 'model', text: t.model }) : null, t.images ? el('span', { class: 'img-badge', text: `🖼 이미지 ${t.images}장` }) : null, el('span', { class: 'time', text: time })),
    mdBody(t.text),
    t.thumbs?.length ? el('div', { class: 'thumbs' }, ...t.thumbs.map((u) => el('img', { src: u }))) : null,
    t.role === 'assistant' ? forkBtn(s, t.uuid) : null);
}

async function showTranscript(s, pane) {
  if (!s.file) {
    const list = el('div', { class: turnsClass() }, el('p', { class: 'msg', text: s.chatNew ? `새 챗 · ${shortPath(s.cwd)} · 첫 메시지를 보내면 이 폴더에서 세션이 만들어집니다` : '트랜스크립트 파일이 아직 없습니다' }));
    pane.replaceChildren(list);
    if (typeof renderChatUI === 'function') renderChatUI(s, pane, list);
    return;
  }
  const jump = S.pendingJump; S.pendingJump = null;
  let st = TR.get(s.sessionId);
  if (!st || jump != null) {
    pane.replaceChildren(el('div', { class: 'empty', text: '대화 불러오는 중…' }));
    const r = await api.transcript(s.sessionId, jump != null ? { from: Math.max(0, jump - 40), limit: PAGE } : {});
    if (!r) { pane.replaceChildren(el('div', { class: 'empty', text: '트랜스크립트를 읽을 수 없습니다' })); return; }
    st = { from: r.from, total: r.total, turns: r.turns, filter: st?.filter || '' };
    TR.set(s.sessionId, st);
  }
  const list = el('div', { class: turnsClass() });
  const more = el('button', { onclick: async () => {
    const from = Math.max(0, st.from - PAGE);
    const r = await api.transcript(s.sessionId, { from, limit: st.from - from });
    st.turns = [...r.turns, ...st.turns]; st.from = from;
    const before = pane.scrollHeight;
    list.prepend(...r.turns.map((t) => turnEl(t, s)).filter((e) => applyFilter(e, st.filter)));
    pane.scrollTop += pane.scrollHeight - before; // keep what you were reading in place
    more.textContent = moreLabel();
    more.disabled = st.from === 0;
  } });
  const moreLabel = () => st.from > 0 ? `이전 ${fmtN(Math.min(PAGE, st.from))}개 더 보기 (${fmtN(st.from)}개 남음)` : '처음부터 표시 중';
  more.textContent = moreLabel(); more.disabled = st.from === 0;
  const filter = el('input', { class: 'tr-filter', placeholder: '이 대화 안에서 찾기', value: st.filter, oninput: (e) => { st.filter = e.target.value; for (const c of list.children) applyFilter(c, st.filter); } });
  const toolsCb = el('input', { type: 'checkbox' }); toolsCb.checked = toolsShown();
  const setTools = (on, persist) => { toolsCb.checked = on; list.classList.toggle('no-tools', !on); if (persist) try { localStorage.setItem('showTools', on ? '1' : ''); } catch { /* fine */ } };
  toolsCb.onchange = () => setTools(toolsCb.checked, true);
  const bar = el('div', { class: 'tr-bar' }, filter, more,
    el('label', { class: 'tr-tools', 'data-tip': 'Bash·Write 등 도구 호출 줄과 도구 결과 줄 표시 (기본 숨김)' }, toolsCb, ' 도구 호출'),
    el('span', { class: 'msg', text: `${fmtN(st.total)} 턴 · 서브에이전트 제외` }),
    el('button', { text: '↻', 'data-tip': '다시 읽기', onclick: () => { TR.delete(s.sessionId); renderDetail(); } }),
    el('button', { text: '맨 아래', onclick: () => { pane.scrollTop = pane.scrollHeight; } }));
  list.append(...st.turns.map((t) => turnEl(t, s)));
  for (const c of list.children) applyFilter(c, st.filter);
  pane.replaceChildren(bar, list);
  api.watchTranscript(s.sessionId); // new turns written by the running session appear here as they land on disk
  if (typeof renderChatUI === 'function') renderChatUI(s, pane, list);
  requestAnimationFrame(() => {
    const target = jump != null && document.getElementById('turn-' + jump);
    if (target) { if (target.matches('.tool, .result')) setTools(true, false); target.classList.add('hl'); target.scrollIntoView({ block: 'center' }); } else pane.scrollTop = pane.scrollHeight; // a search hit inside a tool row reveals tool rows for this view
  });
}
api.onTranscriptAppend(({ sessionId, turns }) => {
  const lt = S.terms.get(sessionId);
  if (lt?.logMode) for (const t of turns) lt.term.write(turnToAnsi(t, lt.term.cols)); // terminal tab in live-log mode
  const st = TR.get(sessionId);
  if (!st || S.sel !== sessionId || S.tab !== 'transcript') return;
  if (typeof CH !== 'undefined' && CH.has(sessionId)) return; // app-owned chat renders its own turns live
  const list = $('#session-detail .turns'), pane = $('#session-detail .pane');
  if (!list) return;
  const stick = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 220; // sticky composer covers the bottom
  const act = list.querySelector('.activity');
  for (const t of turns) { t.i = st.total++; st.turns.push(t); const e = turnEl(t, cur()); applyFilter(e, st.filter); list.append(e); }
  if (act) list.append(act); // keep the activity row last
  $('#session-detail .tr-bar .msg')?.replaceChildren(`${fmtN(st.total)} 턴 · 서브에이전트 제외 · 실시간`);
  if (stick) pane.scrollTop = pane.scrollHeight;
});
function applyFilter(e, q) {
  const show = !q || e.textContent.toLowerCase().includes(q.toLowerCase());
  e.classList.toggle('hidden', !show);
  return show;
}
function openTranscriptAt(sessionId, i) {
  S.pendingJump = i; S.tab = 'transcript';
  openSession(sessionId);
}

// ---- flyout: filter rows as you type, Enter runs the full-text search ----
const sessSearch = $('#sess-search'), results = $('#search-results');
sessSearch.oninput = (e) => { S.sessFilter = e.target.value; renderSessionList(); };
sessSearch.onkeydown = async (e) => {
  if (e.key === 'Escape') { sessSearch.value = ''; S.sessFilter = ''; results.replaceChildren(); renderSessionList(); return; }
  if (e.key !== 'Enter') return;
  const q = sessSearch.value.trim();
  if (q.length < 2) return;
  results.replaceChildren(el('div', { class: 'group-title', text: `대화 검색 "${q}" … 검색 중` }));
  const hits = await api.searchTranscripts(q);
  results.replaceChildren(
    el('div', { class: 'group-title' }, `대화 검색 "${q}" · ${fmtN(hits.length)}건`, el('button', { class: 'mini', text: '닫기', onclick: () => results.replaceChildren() })),
    ...hits.map((h) => el('div', { class: 'sess hit', 'data-tip': `${shortPath(h.cwd)}\n${h.snippet}`, onclick: () => { closeFlyout(); openTranscriptAt(h.sessionId, h.i); } },
      el('span', { class: 'name', text: h.name }),
      el('span', { class: 'detail' }, el('span', { class: 'role ' + h.role, text: { user: '나', assistant: cliName(S.sessions.find((x) => x.sessionId === h.sessionId)), tool: '도구', result: '결과', meta: 'recap' }[h.role] || h.role }), ' ', h.snippet),
      el('span', { class: 'links' }),
      el('span', { class: 'age', text: h.ts ? h.ts.slice(5, 10) : '' }))));
};
