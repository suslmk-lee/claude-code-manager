// 엿보기: another session's latest conversation over the page, without leaving the tab on screen. Reads the transcript only —
// no terminal is attached, so the peeked session is not resized or redrawn. ⌥click a tab or a row in the 세션 list, or 엿보기 in CCMy.
/* global S, $, el, api, shortPath, activity, fresh, needsInput, freshDone, renderTabs, renderSessBtn, renderSessionList, openSession, turnEl, turnsClass */
const PEEK = { id: null, timer: 0, n: 0 };
const PEEK_TURNS = 80;
const peekHead = el('div', { class: 'peek-head' }), peekBody = el('div', { class: 'peek-body' }), peekFoot = el('div', { class: 'peek-foot' });
const peekDlg = el('dialog', { class: 'glass peek', 'aria-label': '세션 엿보기' }, peekHead, peekBody, peekFoot);
document.body.append(peekDlg);
const peekSess = () => S.sessions.find((s) => s.sessionId === PEEK.id) || S.local.find((s) => s.sessionId === PEEK.id);
async function peekLoad(first) {
  const s = peekSess(), id = PEEK.id;
  if (!s) return peekDlg.close();
  peekHead.replaceChildren(el('span', { class: `glyph ${activity(s)}${fresh(s)} ${s.live ? 'live' : 'off'}` }), el('b', { text: s.name }), el('span', { class: 'peek-path', text: shortPath(s.cwd) }),
    el('button', { text: '탭으로 열기', 'data-tip': '엿보기를 닫고 이 세션 탭으로 갑니다', onclick: () => { peekDlg.close(); openSession(id); } }), el('button', { class: 'x', text: '×', 'aria-label': '닫기', onclick: () => peekDlg.close() }));
  // a reply only where the session asked a question: a bare wait may be a permission menu, where typed text would pick an option
  const ask = s.live && needsInput(s) && s.job?.needs;
  if (!ask) peekFoot.replaceChildren();
  else if (!peekFoot.firstChild) {
    const input = el('input', { placeholder: '답장 (Enter로 보내기)', 'aria-label': '답장' }), note = el('span', { class: 'msg' });
    const send = async () => { const text = input.value.trim(); if (!text) return; input.disabled = true; note.textContent = '보내는 중…'; try { await api.ptySendToSession(s.short, s.cwd, text, s.profile); note.textContent = '보냈습니다'; input.value = ''; } catch (e) { note.textContent = '전송 실패: ' + e.message; } input.disabled = false; };
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); } };
    peekFoot.replaceChildren(el('span', { class: 'peek-q', text: String(s.job.needs).slice(0, 200) }), el('div', { class: 'peek-reply' }, input, el('button', { class: 'primary', text: '보내기', onclick: send }), note));
  }
  if (!s.file) return peekBody.replaceChildren(el('div', { class: 'empty', text: '아직 대화 기록이 없습니다' }));
  if (first) peekBody.replaceChildren(el('div', { class: 'empty', text: '대화 불러오는 중…' }));
  const r = await api.transcript(id, {}).catch(() => null);
  if (PEEK.id !== id || !peekDlg.open) return; // closed or moved on while reading
  if (!r) return peekBody.replaceChildren(el('div', { class: 'empty', text: '대화 기록을 읽을 수 없습니다' }));
  if (!first && r.total === PEEK.n) return; // nothing new: leave the scroll and any open result alone
  PEEK.n = r.total;
  const stick = first || peekBody.scrollHeight - peekBody.scrollTop - peekBody.clientHeight < 60; // reading further up: stay there
  const top = peekBody.scrollTop;
  peekBody.replaceChildren(el('div', { class: turnsClass() }, ...r.turns.slice(-PEEK_TURNS).map((t) => turnEl(t))));
  peekBody.scrollTop = stick ? peekBody.scrollHeight : top;
}
function peekSession(id) {
  if (!id) return;
  if (peekDlg.open) peekDlg.close();
  PEEK.id = id; PEEK.n = 0; peekFoot.replaceChildren();
  // looked at: the 입력 · 완료 pills go, like on opening the tab
  S.unseen.delete(id); freshDone.delete(id); renderTabs(); renderSessBtn(); renderSessionList();
  peekDlg.showModal(); peekLoad(true);
  clearInterval(PEEK.timer); PEEK.timer = setInterval(() => peekLoad(false), 4000);
}
peekDlg.addEventListener('close', () => { if (peekDlg.open) return; clearInterval(PEEK.timer); PEEK.id = null; }); // the event comes late: a peek opened right after a close must keep its timer
peekDlg.onclick = (e) => { if (e.target === peekDlg) peekDlg.close(); }; // the backdrop
