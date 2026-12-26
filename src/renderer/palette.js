// Command palette: every command, open session, theme and card style by name. Built from the same shortcut table as the menu.
/* global S, $, el, api, runAction, setView, openSession, openLook, refreshAll, accLabel, shortPath, activity, LOOK, APP_THEMES, SURFACES, saveLook, applyLook, ccmyToggle */
const PAL = { items: [], shown: [], at: 0 };
const palInput = el('input', { placeholder: '명령 · 세션 · 테마 이름…', autocomplete: 'off', spellcheck: 'false', 'aria-label': '명령 찾기' });
const palList = el('div', { class: 'pal-list', role: 'listbox' });
const palDlg = el('dialog', { class: 'glass palette', 'aria-label': '명령 팔레트' }, palInput, palList, el('div', { class: 'pal-foot', text: '↑↓ 고르기 · Enter 실행 · ⌥Enter 세션 엿보기 · Esc 닫기' }));
document.body.append(palDlg);
function palItems() {
  const look = (key, x) => () => { LOOK[key] = x.id; saveLook(); applyLook(); };
  return [
    ...api.shortcuts.filter((k) => k.action !== 'palette' && k.action !== 'tab').map((k) => ({ kind: k.group, label: k.label.replace(/ \(다른 앱에서는.*\)$/, ''), acc: k.acc, run: () => runAction(k.action, k.arg) })),
    ...[['통계', () => setView('stats')], ['메모리', () => setView('memory')], ['워크스페이스', () => setView('workspace')], ['세션 화면으로', () => setView('sessions')], [ONLY.on ? 'Command 모드' : 'CCMy 모드', () => (ONLY.on ? onlyOff() : onlyOn())],
      ['단축키 안내', () => openLook('keys')], ['세션 목록 새로고침', refreshAll], ['CCMy 열기', () => ccmyToggle(true)]].map(([label, run]) => ({ kind: '화면', label, run: () => { if (ONLY.on && ['통계', '메모리', '워크스페이스', '세션 화면으로'].includes(label)) onlyOff(); run(); } })),
    ...S.sessions.map((s) => ({ kind: '세션', label: s.name, hint: `${shortPath(s.cwd)} · ${s.live ? activity(s) : '꺼짐'}`, run: () => openSession(s.sessionId), alt: () => peekSession(s.sessionId) })),
    ...APP_THEMES.map((x) => ({ kind: '앱 테마', label: x.name, hint: x.id === LOOK.app ? '사용 중' : '', run: look('app', x) })),
    ...SURFACES.map((x) => ({ kind: '카드 스타일', label: x.name || x.id, hint: x.id === LOOK.surface ? '사용 중' : '', run: look('surface', x) })),
  ];
}
// every typed word must appear; names that start with it come first, then names that contain it, then the rest in the table's order
function palFilter(items, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (it) => `${it.kind} ${it.label} ${it.hint || ''}`.toLowerCase();
  const rank = (it) => { const l = it.label.toLowerCase(); return l.startsWith(words[0]) ? 0 : words.every((w) => l.includes(w)) ? 1 : 2; }; // 2: found only in the group name or the hint
  return items.filter((it) => words.every((w) => hay(it).includes(w))).sort((a, b) => (words.length ? rank(a) - rank(b) : 0));
}
function palDraw() {
  PAL.shown = palFilter(PAL.items, palInput.value).slice(0, 60); PAL.at = Math.min(PAL.at, Math.max(0, PAL.shown.length - 1));
  palList.replaceChildren(...(PAL.shown.length ? PAL.shown.map((it, i) => el('div', { class: 'pal-row' + (i === PAL.at ? ' on' : ''), role: 'option', 'aria-selected': String(i === PAL.at), onmousemove: () => { if (PAL.at !== i) { PAL.at = i; palDraw(); } }, onclick: (e) => palRun(it, e.altKey) },
    el('span', { class: 'pal-kind', text: it.kind }), el('span', { class: 'pal-label', text: it.label }), it.hint ? el('span', { class: 'pal-hint', text: it.hint }) : null, it.acc ? el('kbd', { text: accLabel(it.acc) }) : null))
    : [el('div', { class: 'pal-none', text: '맞는 명령이 없습니다' })]));
  palList.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
function palRun(it, alt) { palDlg.close(); if (it) (alt && it.alt ? it.alt : it.run)(); }
function openPalette() {
  if (palDlg.open) return palDlg.close();
  PAL.items = palItems(); PAL.at = 0; palInput.value = ''; palDraw(); palDlg.showModal(); palInput.focus();
}
palInput.oninput = () => { PAL.at = 0; palDraw(); };
palInput.onkeydown = (e) => {
  if (e.isComposing) return; // a Korean syllable still being composed: Enter belongs to the input method
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = PAL.shown.length; if (n) { PAL.at = (PAL.at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; palDraw(); } }
  else if (e.key === 'Enter') { e.preventDefault(); palRun(PAL.shown[PAL.at], e.altKey); }
};
palDlg.onclick = (e) => { if (e.target === palDlg) palDlg.close(); }; // the backdrop
