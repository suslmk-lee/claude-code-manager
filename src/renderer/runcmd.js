'use strict';
/* global S, api, el, svgIcon, ICON, newXterm, resyncViewport, pickMenu, shortPath, sessionDir, isAway, projName, baseName, isWinOS */
// 터미널에서 실행 :: a shell command in an answer (CCMy 모드's session chat, CCMy) can be run by the user: 「실행」 → a card with the whole
// command, folder and PC → its own terminal in the answer. Nothing starts without both presses, every run asks again, and what
// it printed goes to the AI only through 「결과 전달」. The AI has no way to start one.

// what a code block would run: only blocks marked as a shell's. '' = no button
function runText(lang, code) {
  if (!/^(bash|sh|zsh|shell|console|terminal|shellscript)$/i.test(lang || '')) return '';
  const lines = String(code || '').replace(/\r\n/g, '\n').trimEnd().split('\n'), full = lines.filter((l) => l.trim()), asked = full.filter((l) => /^\s*[$%] /.test(l));
  if (asked.length && asked.length < full.length) return ''; // a transcript: commands mixed with their output
  if (!asked.length && /^(console|terminal)$/i.test(lang)) return '';
  const text = (asked.length ? lines.map((l) => l.replace(/^\s*[$%] /, '')) : lines).join('\n').trim();
  if (/[\x00-\x08\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/.test(text)) return ''; // characters that do not show: what is read would not be what runs
  return text.split('\n').every((l) => !l.trim() || /^\s*#/.test(l)) ? '' : text;
}
// what to say in red before it runs. shortcut: known words only, so no warning does not mean safe (the card never says so)
const RUN_WARN = [
  [/(^|[\s;&|(`])(rm|rmdir|unlink|shred|srm)\s|\s-delete\b|\bgit\s+clean\b/, '파일을 지우는 명령이 들어 있습니다. 지운 파일은 휴지통에 남지 않습니다.'],
  [/\bgit\b[^\n;&|]*\spush\b[^\n;&|]*(\s--force|\s-\w*f\b|\s\+\S|\s--delete|\s--mirror)|\bgit\b[^\n;&|]*\s(reset\s[^\n;&|]*--hard|checkout\s+(--\s+)?\.|restore\s|branch\s[^\n;&|]*-D\b|stash\s+(drop|clear))/, '저장소의 기록이나 저장하지 않은 변경을 없앨 수 있는 명령입니다.'],
  [/(^|[\s;&|(`])(sudo|doas|su)\s/, '관리자 권한으로 실행합니다. 이 PC 전체에 영향을 줄 수 있습니다.'],
  [/\b(curl|wget)\b[^\n]*(\|\s*(sudo\s+)?\S*\b(sh|bash|zsh|python3?|node|ruby|perl)\b)|\b(sh|bash|zsh|eval|source)\b[^\n]*(\$\(|<\(|`)\s*(curl|wget)\b/, '인터넷에서 받은 스크립트를 바로 실행합니다. 믿을 수 있는 주소인지 확인해 주세요.'],
  [/(^|[\s;&|(`])(dd|mkfs\S*|shutdown|reboot|killall|pkill)\s|\bdiskutil\s+\w*(erase|partition)|\bdrop\s+(table|database)\b|\btruncate\s+table\b|\b(kubectl|helm)\s[^\n]*\b(delete|uninstall)\b|\bterraform\s[^\n]*\bdestroy\b|\bdocker\s[^\n]*\b(prune|rm|rmi)\b/i, '데이터를 지우거나 프로그램 · PC를 멈출 수 있는 명령입니다.'],
  [/<(?![\s(])[^<>\n&|]*[A-Za-z가-힣](?<!\s)[^<>\n&|\s]*>/, '바꿔 적어야 할 자리(<…>)가 남아 있는 것 같습니다. 그대로 실행하면 실패할 수 있습니다.'],
];
const runWarn = (cmd) => RUN_WARN.filter(([re]) => re.test(cmd)).map(([, t]) => t);
const RUN_HEAD = '[터미널 결과] ';
// the message 「결과 전달」 sends, and how it shows in the chat
const runResult = (cmd, how, dir, out) => `${RUN_HEAD}${cmd.split('\n')[0]}${cmd.includes('\n') ? ' …' : ''} · ${how}\n사용자가 CCM 의 터미널 칸에서 실행했습니다. 폴더: ${dir}\n\n실행한 명령:\n${cmd}\n\n출력 (마지막 부분, 사용자가 고쳤을 수 있음):\n${out || '(없음)'}`;
const runShown = (text) => (String(text).startsWith(RUN_HEAD) ? `터미널 결과 전달\n${text.slice(RUN_HEAD.length).split('\n')[0]}` : text);

const RUNS = new Map(); // key → the run of one block; its element is put back at every redraw of the chat
// body: an answer's .md-body. key: that answer. s: its session (none: a CCMy answer, the folder is picked on the card). tell: hands the result on
function runBlocks(body, key, s, tell) {
  if (isWinOS) return body; // not tried there yet
  [...body.querySelectorAll('pre > code')].forEach((code, i) => {
    const cmd = runText(/language-([\w-]+)/.exec(code.className)?.[1], code.textContent); if (!cmd) return;
    const k = `${key}\n${i}\n${cmd}`, pre = code.parentNode, h = RUNS.get(k);
    if (h) { h.home = pre; h.tell = tell; pre.replaceWith(h.box); if (h.x) requestAnimationFrame(() => h.box.isConnected && resyncViewport(h.x.term)); return; }
    const at = el('i'); pre.replaceWith(at); at.replaceWith(runPlain(k, cmd, s, tell, pre));
  });
  return body;
}
// the block as it is before 「실행」
function runPlain(k, cmd, s, tell, pre) {
  const card = () => el('div', { class: 'run-card', role: 'group', 'aria-label': '터미널 명령' }), box = card();
  const copy = runBtn('복사', () => navigator.clipboard.writeText(cmd).then(() => { copy.textContent = '복사함'; setTimeout(() => { copy.textContent = '복사'; }, 1500); }, () => { copy.textContent = '복사하지 못함'; }));
  box.append(el('div', { class: 'run-head' }, el('span', { text: '터미널 명령' }), copy, el('button', { type: 'button', class: 'p', onclick: () => { const h = { k, cmd, s, tell, home: pre, box: card() }; RUNS.set(k, h); box.replaceWith(h.box); runAsk(h); } }, svgIcon(ICON.play), '실행')), pre);
  return box;
}
const runBtn = (text, onclick, cls = '') => el('button', { type: 'button', class: cls, text, onclick });
const runDir = (h) => h.dir || (h.s && (sessionDir(h.s) || h.s.cwd)) || '';
function runDrop(h) { RUNS.delete(h.k); if (h.pty) api.ptyKill(h.pty); h.x?.term.dispose(); }
function runClose(h) { runDrop(h); h.box.replaceWith(runPlain(h.k, h.cmd, h.s, h.tell, h.home)); }
function runAsk(h, error) {
  const warn = runWarn(h.cmd), go = runBtn(warn.length ? '알고 실행' : '실행', () => { go.disabled = true; runStart(h); }, warn.length ? 'r' : 'p'), no = runBtn('취소', () => (h.x ? runDone(h) : runClose(h)));
  go.disabled = !runDir(h);
  const seen = new Set(), dirs = h.s ? [] : S.sessions.filter((x) => { const d = !isAway(x) && (sessionDir(x) || x.cwd); return d && !seen.has(d) && seen.add(d); }).slice(0, 12);
  h.box.className = 'run-card ask' + (warn.length ? ' bad' : '');
  h.box.replaceChildren(el('div', { class: 'run-head' }, el('b', { text: '이 명령을 실행할까요?' })), el('pre', { tabindex: '0', text: h.cmd }), ...warn.map((t) => el('div', { class: 'run-warn', text: t })),
    el('dl', {}, el('dt', { text: '폴더' }), el('dd', {}, h.s ? shortPath(runDir(h)) || '알 수 없음' : el('button', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => pickMenu(e.currentTarget, dirs.length ? dirs.map((x) => { const d = sessionDir(x) || x.cwd; return { icon: svgIcon(ICON.folder), text: projName(x) || baseName(d), note: shortPath(d), on: d === h.dir, fn: () => { h.dir = d; runAsk(h); } }; }) : [{ title: '최근에 쓴 폴더가 없습니다' }]) }, h.dir ? shortPath(h.dir) : '폴더 고르기')),
      el('dt', { text: 'PC' }), el('dd', { text: h.s && isAway(h.s) ? `${h.s.machine || h.s.profile.slice(1).split('/')[0]} (원격)` : '이 PC' })),
    error ? el('div', { class: 'run-warn', role: 'alert', text: error }) : '',
    el('div', { class: 'run-foot' }, el('span', { text: '이번 한 번만 실행합니다' }), no, go));
  no.focus({ preventScroll: true }); // not 실행: Enter pressed twice must not run it
  h.box.scrollIntoView({ block: 'nearest' });
}
async function runStart(h) {
  h.x?.term.dispose(); h.stopped = false; h.end = null; h.out = null;
  const x = h.x = newXterm(), dir = runDir(h), big = runBtn('크게', () => { big.textContent = h.box.classList.toggle('big') ? '작게' : '크게'; big.setAttribute('aria-pressed', String(h.box.classList.contains('big'))); });
  x.box.addEventListener('keydown', (e) => e.stopPropagation()); // Esc and the like belong to the program, not to the panel around it
  h.head = el('div', { class: 'run-head', role: 'status' }); h.foot = el('div', { class: 'run-foot' }); h.big = big;
  x.term.onData((d) => h.pty && api.ptyWrite(h.pty, d)); x.term.onResize(({ cols, rows }) => h.pty && api.ptyResize(h.pty, cols, rows));
  h.box.className = 'run-card run'; h.box.replaceChildren(h.head, el('pre', { tabindex: '0', text: h.cmd }), x.box, h.foot); x.fit.fit();
  h.t0 = Date.now();
  try { h.pty = await api.ptyOpen({ run: h.cmd, cwd: dir, cols: x.term.cols, rows: x.term.rows, profile: h.s?.profile || 'default' }); } catch (e) { x.term.dispose(); h.x = null; return runAsk(h, `실행하지 못했습니다: ${String(e.message).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')}`); }
  if (!RUNS.has(h.k)) return api.ptyKill(h.pty);
  const sec = el('span'), tick = () => { sec.textContent = `실행 중 · ${runTime(Date.now() - h.t0)}`; };
  tick(); clearInterval(h.tick); h.tick = setInterval(tick, 1000);
  h.head.replaceChildren(el('i', { class: 'run-dot' }), sec, big);
  h.foot.replaceChildren(el('span', { text: '여기를 누르고 바로 입력할 수 있습니다' }), runBtn('■ 중지', () => { h.stopped = true; api.ptyKill(h.pty); }));
  x.term.focus();
  for (const old of [...RUNS.values()].filter((r) => r.end && !r.box.isConnected).slice(0, -20)) runDrop(old); // terminals nobody looks at any more
}
const runTime = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`; };
function runDone(h) {
  const e = h.end; h.box.className = h.box.classList.contains('big') ? 'run-card run big' : 'run-card run';
  h.head.replaceChildren(el('span', { class: e.ok ? 'ok' : 'no', text: `${e.ok ? '✓ ' : e.how === '중지함' ? '■ ' : '✕ '}${e.how} · ${e.time}` }), h.big, runBtn('닫기', () => runClose(h)));
  h.foot.replaceChildren(el('span', { text: h.sent ? '결과를 전달했습니다' : 'AI는 아직 이 결과를 모릅니다' }), runBtn('다시 실행', () => runAsk(h)), runBtn('결과 전달', () => runTell(h), 'p'));
  h.box.replaceChildren(h.head, el('pre', { tabindex: '0', text: h.cmd }), runOut(h.x.term) ? h.x.box : el('div', { class: 'run-say', text: '출력 없이 끝났습니다' }), h.foot); h.x.fit.fit();
}
const runOut = (term) => { const b = term.buffer.active, out = []; for (let i = 0; i < b.length; i++) { const l = b.getLine(i), t = l.translateToString(true); if (l.isWrapped && out.length) out[out.length - 1] += t; else out.push(t); } return out.join('\n').trimEnd().split('\n').slice(-50).join('\n'); };
function runTell(h) {
  const ta = el('textarea', { 'aria-label': '전달할 출력', spellcheck: 'false', rows: '8' }), note = el('span', { role: 'status' }); ta.value = h.out ?? runOut(h.x.term); ta.oninput = () => { h.out = ta.value; };
  const go = runBtn('보내기', async () => {
    go.disabled = true; note.textContent = '보내는 중…';
    let ok = false; try { ok = await h.tell(runResult(h.cmd, h.end.how, runDir(h), ta.value.trim())); } catch (e) { note.textContent = e.message; }
    if (ok === false) { go.disabled = false; if (note.textContent === '보내는 중…') note.textContent = '보내지 못했습니다'; return; }
    h.sent = true; runDone(h);
  }, 'p');
  h.box.className = 'run-card ask';
  h.box.replaceChildren(el('div', { class: 'run-head' }, el('b', { text: '이 내용을 AI에게 전달할까요?' })), el('div', { class: 'run-say', text: '마지막 50줄입니다. 비밀번호나 토큰이 보이면 지워 주세요.' }), ta, el('div', { class: 'run-foot' }, note, runBtn('취소', () => runDone(h)), go));
  ta.focus({ preventScroll: true }); h.box.scrollIntoView({ block: 'nearest' });
}

if (typeof module !== 'undefined') module.exports = { runText, runWarn, runResult, runShown };
else {
  api.onPtyData(({ id, data }) => { for (const h of RUNS.values()) if (h.pty === id) h.x.term.write(data); });
  api.onPtyExit(({ id, code, signal }) => {
    for (const h of RUNS.values()) if (h.pty === id) {
      h.pty = null; h.sent = false; clearInterval(h.tick);
      h.end = { ok: !h.stopped && !signal && code === 0, how: h.stopped ? '중지함' : signal ? `강제로 끝남 (신호 ${signal})` : code === 0 ? '성공' : `실패 (코드 ${code})`, time: runTime(Date.now() - h.t0) };
      h.x.term.write('', () => runDone(h)); // after what it printed last
    }
  });
}
