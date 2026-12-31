'use strict';
/* global el, $, S, UPD, renderCheckResult, checkUpdateInline, keysPage, refreshAll, LOOK, applyLook, APP_THEMES, TERM_THEMES, SURFACES, FONT_CANDIDATES, hasFont, termBase, swatch, uiSwatch, isMac, accountsPage, pluginsPage, machinesPage, CCMY, CCMY_CHARS, ccmyChar, ccmyCharSvg, ccmyModel, ccmyAutoModel, ccmyApplyLook, ccmyRing, ccmyLinkOff, ccmyReset, openOnboard */
// 설정: a large centred modal. Seven pages down the left (화면 · 알림 · CCMy · 세션 · 연결 · 플러그인 · 앱), a page's tabs as pills at its
// top, one setting a row: name and one line on the left, the control on the right, the long story behind 「?」. 「설정 찾기」 finds a
// row by its words. openLook(<tab id>) opens one directly ('keys', 'plugins', …).
let lookPage = 'app'; // the tab last viewed; reopening lands there
let LAB_ON = new Set(); // 켜 둔 실험 기능 (src/lab.js): 원격 PC 쪽 화면은 켜져 있을 때만
api.labList().then((l) => { LAB_ON = new Set(l.map((x) => x.id)); }).catch(() => {});

// ---------- parts ----------
let setIds = 0;
function setMore(text) { // 「?」 and the text it opens
  const p = el('p', { class: 'st-more', id: `st-more-${++setIds}`, hidden: '', text });
  return [el('button', { type: 'button', class: 'st-q', text: '?', 'aria-label': '자세히', 'aria-expanded': 'false', 'aria-controls': p.id, onclick: (e) => { p.hidden = !p.hidden; e.currentTarget.setAttribute('aria-expanded', String(!p.hidden)); } }), p];
}
function setHead(text, more) { const [q, p] = more ? setMore(more) : []; return el('div', { class: 'st-h' }, el('h3', {}, text, q), p); }
function setRow(name, desc, ctl, more) {
  const kids = [ctl].flat().filter(Boolean), [q, p] = more ? setMore(more) : [];
  const main = kids.find((k) => k.matches?.('input, select')); // the name is this control's label
  if (main) main.id ||= `st-${++setIds}`;
  for (const k of kids) if (k !== main && k.matches?.('input, select, [role=group]') && !k.getAttribute('aria-label')) k.setAttribute('aria-label', name);
  return el('div', { class: 'st-row' }, el('div', { class: 'st-t' }, el('div', { class: 'st-n' }, el('label', { for: main?.id, text: name }), q), desc ? el('small', { text: desc }) : null, p), el('div', { class: 'st-c' }, ...kids));
}
const setSwitch = (on, fn) => el('input', { type: 'checkbox', role: 'switch', class: 'st-sw', checked: on ? '' : null, onchange: (e) => fn(e.target.checked) });
const lookSwitch = (key, def, after) => setSwitch(def ? LOOK[key] !== 'off' : LOOK[key] === 'on', (on) => { LOOK[key] = on ? 'on' : 'off'; applyLook(); after?.(on); });
function setPick(opts, value, fn) { // a few choices as one pill: [[value, text]]
  const box = el('div', { class: 'st-seg', role: 'group' }, ...opts.map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(v === value), text: t, onclick: (e) => { for (const b of box.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); fn(v); } })));
  return box;
}
const modelPick = (now, fn) => setPick([...new Set(['haiku', 'sonnet', 'opus', 'fable', now])].map((m) => [m, m]), now, fn);
const unit = (text) => el('span', { class: 'st-u', text });
// a number field bound to LOOK[key], clamped to lo…hi
const lookNum = (key, def, lo, hi, step) => el('input', { type: 'number', min: String(lo), max: String(hi), step: String(step), value: String(LOOK[key] || def), onchange: (e) => { const n = Number(e.target.value); LOOK[key] = Number.isFinite(n) && n >= lo ? Math.min(n, hi) : def; e.target.value = String(LOOK[key]); applyLook(); } });
const setErr = (e) => String(e?.message || e).replace(/^.*?Error: /, '');

// ---------- the tabs ----------
// a gallery: cards of one LOOK key (applyLook marks the chosen one), dark ones first
function cards(key, items, art, light) {
  const card = (x) => el('button', { type: 'button', class: 'st-card', 'data-look': key, 'data-id': x.id, 'aria-pressed': String(x.id === (LOOK[key] || 'glass')), onclick: () => { LOOK[key] = x.id; applyLook(); } }, art(x), el('span', { class: 'theme-name', text: x.name }), x.hint ? el('small', { text: x.hint }) : null);
  const grid = (xs) => el('div', { class: 'st-cards' }, ...xs.map(card));
  return el('div', {}, ...(light ? [setHead('어두운 테마'), grid(items.filter((x) => !light(x))), setHead('밝은 테마'), grid(items.filter(light))] : [grid(items)]));
}
function termTab() {
  const fonts = FONT_CANDIDATES.filter(hasFont), known = !LOOK.font || LOOK.font === 'ui-monospace' || fonts.includes(LOOK.font);
  const custom = el('input', { 'aria-label': '글꼴 이름', placeholder: '글꼴 이름 (설치된 것)', value: known ? '' : LOOK.font, hidden: known ? '' : null, onchange: () => { LOOK.font = custom.value.trim(); applyLook(); } });
  const sel = el('select', { onchange: () => { if (sel.value === '__custom') { custom.hidden = false; custom.focus(); return; } custom.hidden = true; LOOK.font = sel.value; applyLook(); } },
    el('option', { value: '', text: '기본 (D2Coding → Menlo)' }), el('option', { value: 'ui-monospace', text: '시스템 고정폭 (macOS: SF Mono)', style: 'font-family:ui-monospace' }),
    ...fonts.map((f) => el('option', { value: f, text: f, style: `font-family:"${f}"` })), el('option', { value: '__custom', text: '직접 입력…' }));
  sel.value = known ? LOOK.font : '__custom';
  const size = el('input', { type: 'number', min: '9', max: '24', step: '1', value: String(LOOK.size), oninput: () => { const n = Number(size.value); if (n >= 9 && n <= 24) { LOOK.size = n; applyLook(); } } });
  const pct = unit(`${Math.round(LOOK.alpha * 100)}%`);
  const alpha = el('input', { type: 'range', min: '30', max: '100', step: '5', value: String(Math.round(LOOK.alpha * 100)), oninput: () => { LOOK.alpha = Number(alpha.value) / 100; pct.textContent = `${alpha.value}%`; applyLook(); } });
  return el('div', {}, setHead('글자와 배경'),
    setRow('글꼴', '모든 터미널(Claude · 셸)에 바로 적용됩니다.', [custom, sel].reverse()),
    setRow('글자 크기', '9 ~ 24', [size, unit('px')]),
    isMac ? setRow('배경 투명도', '글자는 그대로이고 배경만 비쳐 보입니다.', [alpha, pct]) : null,
    setRow('GPU로 그리기', 'CPU를 덜 씁니다. 글자가 깨지거나 이상하게 보이면 끄세요.', lookSwitch('gpu', true)),
    setHead('입력과 클릭'),
    setRow('빈 입력창에서 ← 막기', '실수로 세션이 백그라운드로 넘어가지 않게 합니다.', lookSwitch('leftGuard', true),
      'Claude Code는 입력창이 비어 있을 때 ← 를 누르면 세션을 백그라운드로 넘기고 agents 화면을 엽니다. 켜 두면(기본) 아무것도 치지 않은 상태의 ← 를 보내지 않습니다. 글자를 친 뒤, ↑ 로 이전 입력을 불러온 뒤, / 명령 뒤의 ← 는 그대로 갑니다. agents 화면이 필요하면 /background 를 쓰세요.'),
    setRow('마우스 클릭을 Claude 터미널에 전달', '켜면 클릭으로 Claude 화면의 메뉴가 열립니다.', lookSwitch('termClicks', false),
      '꺼 두면(기본) 클릭이 Claude 화면의 메뉴를 열지 않습니다. 예전엔 상태줄을 클릭하면 백그라운드 에이전트 목록이 열려 거기서 입력한 프롬프트가 새 세션 "(2)"로 가곤 했습니다. 휠 스크롤은 그대로 전달됩니다.'));
}
function notifyTab() {
  const msg = el('p', { class: 'hint', role: 'status' });
  const url = el('input', { type: 'password', class: 'wide', placeholder: 'https:' + '/' + '/hooks.slack.com/services/…', value: LOOK.ccmyHook || '', autocomplete: 'off', onchange: (e) => { LOOK.ccmyHook = e.target.value.trim(); applyLook(); } });
  const test = async () => { msg.textContent = '보내는 중…'; try { const r = await api.ccmyAway({ url: url.value.trim(), text: 'CCMy :: 시험 알림입니다', force: true }); msg.textContent = r.sent ? '보냈습니다' : `실패 (응답 ${r.status})`; } catch (e) { msg.textContent = '실패: ' + setErr(e); } };
  return el('div', {}, setHead('언제 알릴까요'),
    setRow('작업이 끝나면', '10초 넘게 일한 세션이 멈췄을 때. 입력 대기는 항상 알립니다.', lookSwitch('doneNotify', true), '소리와 함께 알립니다. 지금 보고 있는 세션은 알리지 않습니다.'),
    setRow('막힌 세션 · 사용량 감시', '아래 두 기준을 넘으면 알립니다.', lookSwitch('ccmyWatch', true)),
    setRow('진전 없음 기준', '일하는 세션이 이 시간 동안 아무것도 쓰지 않을 때.', [lookNum('ccmyStall', 15, 3, 120, 1), unit('분')], '멈춘 명령이나 끝나지 않는 반복을 찾습니다.'),
    setRow('사용량 기준', '5시간 · 7일 사용량이 이 비율을 넘을 때 한 번씩.', [lookNum('ccmyUsagePct', 90, 50, 99, 1), unit('%')], '5시간 사용량이 95%를 넘으면 이어서 진행은 스스로 답하지 않습니다.'),
    setHead('어떻게 알릴까요'),
    setRow('CCMy 알림 소리', '켜면 시스템 알림 소리 대신 이 소리만 냅니다.', lookSwitch('ccmySound', true, (on) => on && ccmyRing()), '입력 대기 · 작업 완료 알림이 오면 버블이 커졌다 돌아오면서 소리를 냅니다. 끄면 버블만 움직입니다.'),
    setRow('자리를 비웠을 때 웹훅으로 보내기', 'Slack 수신 웹훅 주소. 비워 두면 보내지 않습니다.', [url, el('button', { text: '시험 전송', onclick: test })],
      '웹훅 주소(Slack 수신 웹훅 형식, { "text": … })를 넣으면 CCMy 알림을 그 주소로도 보냅니다. 주소는 이 PC에만 저장됩니다.'), msg,
    setRow('자리 비움 기준', '키보드와 마우스를 이만큼 건드리지 않았을 때만 보냅니다.', [lookNum('ccmyHookIdle', 3, 1, 120, 1), unit('분')]),
    setRow('질문과 작업 내용도 함께 보내기', '끄면 "입력 대기 :: 세션 이름" 한 줄만 나갑니다.', lookSwitch('ccmyHookBody', false), '켜면 세션의 질문이나 작업 내용이 300자까지 웹훅으로 함께 나갑니다.'));
}
function ccmyTab() {
  return el('div', {},
    setRow('화면에 CCMy 표시', '구석에 떠서 세션을 확인하고 지시를 전달합니다.', lookSwitch('ccmy', true, () => ccmyApplyLook()), '세션 상태를 묻거나 세션에 시킬 일을 말하면 대신 확인하고 전달합니다. 끌어서 옮길 수 있습니다.'),
    setRow('알림이 오면 세션을 읽고 요약', '알림마다 토큰을 조금 씁니다.', lookSwitch('ccmyBrief', true), '입력 대기 · 작업 완료가 생기면 CCMy가 그 세션의 최근 대화를 읽고 무슨 일인지 알려 줍니다. 꺼도 대화는 할 수 있습니다.'),
    setRow('대화 모델', '바꾸면 CCMy와의 대화가 새로 시작됩니다.', modelPick(ccmyModel(), (m) => { LOOK.ccmyModel = m; applyLook(); ccmyApplyLook(true); }), '기본은 haiku 입니다. sonnet · opus · fable 은 판단이 낫지만 알림 요약마다 드는 토큰이 늘어납니다.'),
    setHead('캐릭터'),
    ccmyCharPick());
}
// CCMy's character, picked at once (설정 › CCMy and 처음 설정)
function ccmyCharPick() {
  return el('div', { class: 'ccmy-pick' }, ...Object.entries(CCMY_CHARS).map(([id, name]) => { const b = el('button', { type: 'button', class: id === ccmyChar() ? 'sel' : '', 'aria-pressed': String(id === ccmyChar()), 'data-id': id, onclick: () => { LOOK.ccmyChar = id; applyLook(); ccmyApplyLook(); for (const x of b.parentNode.children) { x.classList.toggle('sel', x === b); x.setAttribute('aria-pressed', String(x === b)); } } }, el('span', { text: name })); b.insertAdjacentHTML('afterbegin', ccmyCharSvg(id)); return b; }));
}
function autoTab() {
  return el('div', {},
    el('p', { class: 'st-p', text: '세션 탭을 우클릭해 「CCMy 이어서 진행…」을 켜면, 세션이 멈출 때마다 CCMy가 목표 안에서 답을 보내 작업을 이어 갑니다. 여기서는 그 기본값을 정합니다.' }),
    setRow('결정 모델', '보낼지, 사용자에게 넘길지를 판단합니다. sonnet 이상을 권합니다.', modelPick(ccmyAutoModel(), (m) => { LOOK.ccmyAutoModel = m; applyLook(); api.ccmyClose('auto'); }), '기본은 sonnet 이고, 대화 모델과 따로 둡니다. 판단이 틀리면 세션이 엉뚱한 방향으로 갑니다.'),
    setRow('자동 전송 횟수', '다 쓰면 꺼지고 알림으로 돌아갑니다.', [lookNum('ccmyAutoMax', 5, 1, 30, 1), unit('회')], '한 세션에 CCMy가 스스로 보낼 수 있는 답의 수입니다 (1 ~ 30). 켤 때마다 세션별로 바꿀 수 있습니다.'),
    setRow('시간', '켠 뒤 이 시간이 지나면 꺼집니다.', [lookNum('ccmyAutoHours', 2, 0.25, 24, 0.25), unit('시간')], '0.25 ~ 24 시간. 켤 때마다 세션별로 바꿀 수 있고, 앱을 다시 켜도 남은 횟수 · 시간과 함께 이어집니다.'),
    setHead('바꿀 수 없는 것'),
    el('p', { class: 'st-p', text: '머지 · 푸시 · 배포 · 릴리스 · 삭제 · 결제 · 외부 전송에 관한 질문과 권한 승인 메뉴에는 답하지 않고 항상 알림으로 넘깁니다.' }));
}
function memTab() { // CCMy's memory folder (src/ccmymem.js): the notes it follows, and the work journal switch
  const list = el('div', { class: 'ccmy-notes' }), where = el('small', {});
  const scope = el('select', { 'aria-label': '지침을 따를 곳' }, el('option', { value: '', text: '전체' }), ...[...new Set(S.sessions.filter((x) => S.tabs.includes(x.sessionId) && x.cwd).map((x) => x.cwd))].map((c) => el('option', { value: c, text: c.split('/').pop() })));
  const fill = async () => { const r = await api.ccmyNotes(); where.textContent = r.home;
    list.replaceChildren(...(r.notes.length ? r.notes.map((n) => el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag', text: n.scope.split('/').pop(), 'data-tip': n.scope }), el('span', { text: n.text }), el('button', { class: 'x', text: '×', 'aria-label': '지우기', onclick: async () => { await api.ccmyNoteDel(n.text, n.scope); fill(); } })))
      : [el('p', { class: 'hint', text: '저장된 지침이 없습니다. CCMy에게 "앞으로 답은 세 줄 이내로 해, 기억해"처럼 말하거나 아래에 직접 적어 주세요.' })])); };
  const text = el('input', { placeholder: '지침을 쓰고 Enter', 'aria-label': '새 지침', maxlength: '300', onkeydown: async (e) => { if (e.key !== 'Enter' || e.isComposing || !text.value.trim()) return; try { await api.ccmyNoteAdd(text.value, scope.value); text.value = ''; } catch (err) { alert(setErr(err)); } fill(); } });
  fill();
  const folder = setRow('기억 폴더', '', el('button', { text: '폴더 열기', onclick: () => api.ccmyOpenHome() }), 'CCMy가 앱을 다시 켜도 기억하는 것들이 일반 글 파일로 들어 있어 직접 열어 고칠 수 있습니다.');
  folder.querySelector('.st-n').after(where);
  return el('div', {},
    setHead('지침', '「전체」 지침은 항상, 폴더 지침은 그 폴더의 세션을 다룰 때(이어서 진행 포함) 따릅니다. 대화에서 저장할 때는 저장 버튼을 눌러야 들어갑니다. 지침으로도 이어서 진행의 금지 항목은 풀리지 않습니다.'),
    list, el('div', { class: 'ccmy-note-add' }, scope, text),
    setHead('기록'),
    setRow('작업 일지 쓰기', '세션이 멈출 때마다 한 일을 한 줄로 적습니다. 한 줄마다 haiku 를 한 번 부릅니다.', lookSwitch('ccmyJournal', true), '10초 넘게 작업한 세션이 멈출 때마다 날짜별 파일(journal 폴더)에 적습니다. CCMy에게 "어제 뭐 했지", "이번 주 한 일 정리해줘"라고 물으면 이 일지로 답합니다.'),
    folder);
}
function sendTab() { // ccm-send new 로 만든 세션 (src/ccmsend.js)
  return el('div', {}, setHead('하위 세션', '세션이 ccm-send new 로 만들어 일을 맡긴 세션입니다.'),
    setRow('일에 맞는 모델 고르기', '일을 맡기는 세션이 모델을 고릅니다. 끄면 항상 기본 모델입니다.', lookSwitch('sendPickModels', true, (on) => api.ccmsendPickModels(on).catch(() => {})), '사용자가 말한 모델은 켜고 끄는 것과 상관없이 그대로 씁니다. Fable 은 편성표에서 추천만 합니다.'),
    setRow('다른 모델로 넘어가면 멈추기', '답이 안전장치에 막혀 모델이 바뀌면 멈추고 알립니다. 끄면 알림만 합니다.', lookSwitch('sendAutoStop', true, (on) => api.ccmsendAutoStop(on).catch(() => {})), 'Claude Code 가 막힌 답을 다른 모델로 바꿔 계속하면, CCM 이 그 자리에서 멈추고 만든 세션과 이 PC 에 알립니다. 이어 갈지는 만든 세션이나 사용자가 정합니다.'),
    setRow('끝난 세션 정리', '회신한 뒤 이 시간 동안 새 지시가 없으면 보관합니다. 회신 없이 쉬거나 꺼진 세션은 맡긴 세션에 한 번 물어보고, 맡긴 세션이 꺼져 있으면 보관합니다. 직접 대화한 세션이나 뒤에서 도는 일이 있는 세션은 적어도 24시간 둡니다. 보관해도 대화는 남고, 다시 보내면 이어집니다.', setPick([[0, '끔'], [1, '1시간'], [6, '6시간'], [12, '12시간'], [24, '24시간'], [72, '72시간']], LOOK.sendArchiveHours ?? 1, (h) => { LOOK.sendArchiveHours = h; applyLook(); api.ccmsendArchiveHours(h).catch(() => {}); }),
      '기본은 24시간입니다. 만든 세션에 (회신) 을 보낸 뒤 지시도 활동도 없으면 끝내고 보관합니다 (세션 목록 › 보관함). 일하는 중 · 답 기다림 · 지금 화면에 띄운 세션은 건너뜁니다. 대화 기록은 남고, 다시 보내면 꺼내서 켭니다.'));
}
const phoneNo = el('p', { class: 'st-p st-no', role: 'status', hidden: '' }); // why the server turned this PC away (it takes 폰 원격 from the main PC only): one node, so it changes under an open page
api.onRemoteRefused((text) => { phoneNo.textContent = text; phoneNo.hidden = !text; });
function phoneTab() {
  return el('div', {}, setHead('QuantumMate 모바일'), phoneNo,
    setRow('폰에서 세션 보기 · 지시 받기', '세션 목록과 알림을 QuantumMate 서버로 보냅니다. 팀앱에 로그인되어 있어야 합니다.', lookSwitch('remote', false, (on) => api.remoteSet(on).catch(() => {})),
      '켜 두면 15초마다 세션 목록(이름 · 폴더 이름 · 상태 · 질문)을 QuantumMate 서버에 올리고, 입력 대기 · 작업 완료를 QuantumMate 알림으로 보냅니다. 폰 앱에서 보낸 지시는 실행 중인 백그라운드 세션에만 입력되고, 입력될 때 이 PC 에 알림이 뜹니다. 10분 넘게 지난 지시는 버립니다.'));
}
// 사내 앱 사용 기록 (src/appusage.js) :: 설정 › 앱 › 버전 에 보인다 (켤 때 알리던 창은 사용자가 뺌, 12/26)
const USAGE_TEXT = 'QuantumMate 팀앱에 로그인한 PC 에서는 앱 이름, 버전, 켜 둔 시간(분)을 회사 QuantumMate 서버로 보냅니다. 대화, 파일, 폴더 이름은 이 기록에 넣지 않습니다.';
function infoTab() {
  const st = el('span', { class: 'hint' }), use = el('span', { class: 'hint' });
  api.usageOn().then((on) => { use.textContent = on ? '보내는 중' : '보내지 않음'; }).catch(() => {});
  if (UPD?.newer) renderCheckResult(st, UPD);
  return el('div', {},
    setRow(`Claude Code Manager v${api.appVersion}`, '새 버전이 있으면 창 위쪽에도 「업데이트」 버튼이 나타납니다.', [st, el('button', { text: '업데이트 확인', onclick: () => checkUpdateInline(st) })], 'macOS · Windows 는 누르면 내려받아 설치하고 다시 엽니다.'),
    setRow('처음 설정', '모드(Command · CCMy)와 테마를 다시 고릅니다.', el('button', { text: '다시 보기', onclick: () => { closeLook(); openOnboard(); } })),
    setRow('앱 사용 기록', USAGE_TEXT, use),
    setRow('세션 목록 새로고침', '보통은 저절로 바뀝니다. 목록이 어긋나 보일 때만 누르세요.', el('button', { text: '새로고침', onclick: refreshAll })),
    api.dev ? setRow('화면 다시 불러오기 (DEV)', '고친 화면 코드를 다시 읽습니다 (⌘R). 메인 쪽 수정은 npm start 를 다시.', el('button', { text: '다시 불러오기', onclick: () => location.reload() })) : null);
}
function labTab() { // 기능 :: 설정에서 켜고 끔 (lab.js OPEN) · 실험 기능 :: 코드를 넣어야 켜짐 (src/lab.js)
  const list = el('div', { class: 'ccmy-notes' }), msg = el('p', { class: 'hint', role: 'status' });
  const fill = (items) => { LAB_ON = new Set(items.map((x) => x.id)); $('#term-look')?.dispatchEvent(new Event('labs')); // the menu gains or loses 세션 · 원격 PC
    items = items.filter((x) => !x.open);
    list.replaceChildren(...(items.length ? items.map((x) => el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag', text: '켜짐' }), el('span', { text: x.name }), el('button', { text: '끄기', onclick: async () => { fill(await api.labLock(x.id)); if (x.id === 'lead') for (const [id, l] of [...CCMY.links]) if (l.lead) ccmyLinkOff(id, '실험 기능을 껐습니다'); ccmyReset(); } }))) : [el('p', { class: 'hint', text: '켠 실험 기능이 없습니다.' })])); };
  const code = el('input', { class: 'wide', placeholder: '코드를 넣고 Enter', autocomplete: 'off', onkeydown: async (e) => { if (e.key !== 'Enter' || e.isComposing || !code.value.trim()) return; const r = await api.labUnlock(code.value); msg.textContent = r.ok ? '켰습니다. CCMy와의 대화가 새로 시작됩니다.' : '맞는 코드가 아닙니다.'; if (r.ok) { code.value = ''; ccmyReset(); } fill(r.list); } });
  const opts = el('div');
  api.labOptions().then((os) => opts.replaceChildren(...os.map((o) => { const [title, desc] = o.name.split(' :: ');
    return setRow(title, desc, setSwitch(o.on, async (yes) => { // 켜고 끄면 CCMy 대화가 새로 시작됨 (도구 목록이 따라 바뀜)
      if (!yes && o.id === 'lead') for (const [id, l] of [...CCMY.links]) if (l.lead) ccmyLinkOff(id, '조율 협업을 껐습니다');
      fill(await api.labToggle(o.id, yes)); ccmyReset(); }));
  })));
  api.labList().then(fill);
  return el('div', {}, setHead('기능'), el('p', { class: 'hint', text: '켜거나 끄면 CCMy와의 대화가 새로 시작됩니다. 이 PC에만 적용됩니다.' }), opts, setHead('켠 실험 기능'), list, setHead('새로 켜기'), setRow('실험 기능 코드', '아직 검증 중인 기능은 코드를 넣어야 켜집니다. 이 PC에만 적용됩니다.', code, '켜지 않은 기능은 CCMy가 쓰지도, 언급하지도 않습니다.'), msg);
}

// AI 연결 :: 꾸러미 파일 (….ccm.json) 로 다른 AI 를 붙인다 (src/connections.js · docs/ai-connection-standard.md)
let connBox = null;
const connChanged = () => { if (connBox?.isConnected) connBox.replaceWith(connPage()); };
function connPage() {
  const msg = el('p', { class: 'hint', role: 'status' }), mine = Object.entries(AGENTS).filter(([, a]) => a.linked), rows = el('div', {});
  const add = async () => { msg.textContent = ''; const r = await api.connAdd().catch((e) => ({ error: setErr(e) })); if (r?.error) msg.textContent = r.error; };
  const draw = (st) => rows.replaceChildren(...mine.map(([k, a]) => {
    const found = st?.[k]?.found, row = setRow(a.name, !st ? '확인하는 중…' : found ? `${a.desc} · 새 세션에서 고를 수 있습니다` : `이 PC 에 ${a.kind === 'cli' ? `프로그램 (${a.bin})` : `프로필 (~/.claude-${k})`} 이 없습니다.${a.help?.install ? ` ${a.help.install}` : ''}`,
      el('button', { text: '연결 끊기', onclick: async () => { if (await askConfirm(`${a.name} 연결을 끊을까요?\n\n새 세션 카드${a.kind === 'cli' ? '와 이 AI 의 대화가 목록에서' : '가'} 사라집니다. 프로그램과 대화 기록은 그대로 있고, 꾸러미를 다시 연결하면 돌아옵니다.`, { title: 'AI 연결', ok: '끊기' })) api.connRemove(k); } }),
      a.help?.login ? `로그인: ${a.help.login}` : undefined);
    row.prepend(el('img', { class: `cn-ic${a.iconShape === 'circle' ? ' round' : ''}`, src: agentIcon(k), alt: '' })); return row;
  }));
  // CCM 에 든 AI :: Claude 는 늘 켜짐, 나머지는 이 PC 에 있을 때만 켤 수 있다
  const own = el('div', {}), logo = (k, row) => { row.prepend(el('img', { class: 'cn-ic', src: agentIcon(k), alt: '' })); return row; };
  const drawOwn = (st) => own.replaceChildren(logo('claude', setRow('Claude', !st ? '확인하는 중…' : st.claude.found ? `${st.claude.version ? `v${st.claude.version} ` : ''}설치됨 · 기본 AI 라 항상 켜져 있습니다` : '이 PC 에 Claude Code 가 설치되어 있지 않습니다. 설치해야 Claude 세션과 CCMy 를 쓸 수 있습니다.',
    st && !st.claude.found ? el('button', { class: 'primary', text: '설치하기', onclick: () => { closeLook(); openOnboard(3); } }) : null)), ...[['codex', 'Codex'], ['agy', 'Antigravity (agy)']].map(([k, name]) => {
    const x = st?.[k], sw = setSwitch(!!x?.on, async (yes) => { msg.textContent = ''; const r = await api.aiToggle(k, yes).catch((e) => ({ error: setErr(e) })); if (r.error) { msg.textContent = `${name}: ${r.error}`; sw.checked = !yes; } });
    sw.disabled = !x || (!x.found && !x.on);
    const again = x && !x.found && el('button', { text: '다시 확인', onclick: () => { again.disabled = true; again.textContent = '확인하는 중…'; api.aiState(true).then(drawOwn).catch((e) => { msg.textContent = setErr(e); }); } });
    return logo(k, setRow(name, !x ? '확인하는 중…' : !x.found ? '이 PC 에 설치되어 있지 않습니다. 설치한 뒤 켤 수 있습니다.' : `${x.version ? `v${x.version} ` : ''}설치됨 · ${x.on ? '새 세션과 세션 목록에 나옵니다' : '켜면 새 세션과 세션 목록에 나옵니다'}`, [again, sw]));
  }));
  drawOwn(null); api.aiState().then(drawOwn).catch((e) => { msg.textContent = setErr(e); });
  draw(null); api.connState().then(draw).catch((e) => { msg.textContent = setErr(e); });
  connBox = el('div', {}, setHead('사용할 AI', '끄면 새 세션 카드와 그 AI 의 대화가 목록에서 사라집니다. 프로그램과 대화 기록은 그대로 있고, 다시 켜면 돌아옵니다. 이 PC 에만 적용됩니다.'), own, msg, setHead('다른 AI'), setRow('꾸러미 파일로 연결', 'AI 를 만든 곳에서 받은 파일(….ccm.json)을 고르면 새 세션에 그 AI 가 나옵니다', el('button', { text: '파일 고르기…', onclick: add }),
    '꾸러미에는 이름 · 아이콘 · 실행 방법만 들어 있고, 프로그램은 따로 설치해야 합니다. 연결하기 전에 무엇을 실행하는지 보여 드립니다. 새 파일을 다시 고르면 바뀝니다.'),
    ...(mine.length ? [setHead('연결한 AI'), rows] : []));
  return connBox;
}

// ---------- pages ----------
// [page name, icon, tabs, summary]. A tab: [id, name, build, words]; words = what 「설정 찾기」 knows of a tab that is not read (it asks the PC things when built)
const nameOf = (xs, id) => (xs.find((x) => x.id === id) || xs[0]).name;
const onOff = (v) => el('b', { text: v ? '켜짐' : '꺼짐' });
function setPages() {
  const send = LAB_ON.has('team') || LAB_ON.has('browser');
  return [
    ['화면', 'look', [
      ['app', '앱 테마', () => cards('app', APP_THEMES, uiSwatch, (a) => !!a.light)],
      ['surface', '카드 스타일', () => cards('surface', SURFACES, (x) => el('span', { class: `surf-swatch ${x.id}` }, el('i'), el('i')))],
      ['termTheme', '터미널 테마', () => cards('theme', TERM_THEMES, swatch, (t) => isLight(termBase(t).bg))],
      ['term', '터미널 글꼴 · 동작', termTab]],
    () => [el('b', { text: nameOf(APP_THEMES, LOOK.app) }), ` · ${nameOf(SURFACES, LOOK.surface)} · 터미널은 ${nameOf(TERM_THEMES, LOOK.theme)}, ${LOOK.size}px`]],
    ['알림', 'notify', [['notify', '알림', notifyTab]],
      () => ['작업 완료 ', onOff(LOOK.doneNotify !== 'off'), ' · 소리 ', onOff(LOOK.ccmySound !== 'off'), ' · 자리 비움 전송 ', onOff(!!LOOK.ccmyHook)]],
    ['CCMy', 'ccmy', [['ccmy', '기본', ccmyTab], ['ccmyAuto', '이어서 진행', autoTab], ['ccmyMem', '기억', memTab]],
      () => [onOff(LOOK.ccmy !== 'off'), ` · 대화 ${ccmyModel()} · 이어서 진행 ${ccmyAutoModel()}, ${LOOK.ccmyAutoMax || 5}회 · ${LOOK.ccmyAutoHours || 2}시간`]],
    ...(send ? [['세션', 'send', [['send', '하위 세션', sendTab]], () => ['모델 고르기 ', onOff(LOOK.sendPickModels !== 'off'), ' · 정리 ', el('b', { text: (LOOK.sendArchiveHours ?? 1) ? `${LOOK.sendArchiveHours ?? 1}시간 뒤` : '꺼짐' })]]] : []),
    ['연결', 'link', [
      ...(LAB_ON.has('remote') ? [['machines', '원격 PC', machinesPage, '다른 PC 등록 원격 로그인 ssh 공개키 주소 tailscale']] : []),
      ['ai', 'AI 연결', connPage, 'codex 코덱스 agy antigravity 안티그래비티 켜기 끄기 꾸러미 다른 ai llm 사내 모델 게이트웨이 추가 ccm.json'],
      ['phone', '폰', phoneTab],
      ...(LAB_ON.has('browser') ? [['accounts', '브라우저 로그인', accountsPage, '계정 비밀번호 사이트 조작 항상 열기 sso']] : [])],
    async () => { const ms = LAB_ON.has('remote') ? await api.machines().catch(() => []) : null; return [...(ms ? ['원격 PC ', el('b', { text: ms.length ? `${ms.length}대 중 ${ms.filter((m) => m.status === 'online').length}대 연결됨` : '없음' }), ' · '] : []), '폰 ', LOOK.remote === 'on' && !phoneNo.hidden ? el('b', { text: '이 PC 는 메인 PC 아님' }) : onOff(LOOK.remote === 'on')]; }],
    ['플러그인', 'plugins', [['plugins', '플러그인', pluginsPage, '설치 업데이트 둘러보기 마켓플레이스 plugin']], () => ['프로필마다 따로 설치되고, 새로 시작하는 Claude Code 세션부터 적용됩니다']],
    ['앱', 'info', [['info', '버전', infoTab], ['keys', '단축키', keysPage], ['lab', '기능', labTab, '실험 기능 코드 협업 모드 브라우저 조작 원격 pc 업무 건 스킬 보관함 조율 협업 켜기 끄기']],
      () => [el('b', { text: `v${api.appVersion}` }), UPD?.newer ? ` · 새 버전 v${UPD.version} 있음` : '', ' · 바뀐 설정은 바로 적용되고 저장됩니다']],
  ];
}
const NAV_ICON = { // 24×24 stroke icons for the side menu
  look: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.7 1.8-1.5 0-.9-.8-1.3-.8-2.2 0-.9.8-1.6 1.8-1.6h1.6a4 4 0 0 0 4.1-4C20.5 7 16.7 3.5 12 3.5z"/><path d="M8 11h.01M11.5 7.5h.01M15.5 9h.01"/>',
  notify: '<path d="M6.5 16.5v-5a5.5 5.5 0 0 1 11 0v5l1.5 2h-14z"/><path d="M10 20.5h4"/>',
  ccmy: '<rect x="5" y="8" width="14" height="11" rx="4"/><path d="M12 8V4.500M9.5 13.500h.01M14.5 13.500h.01"/>',
  send: '<rect x="3.5" y="4.5" width="17" height="6" rx="1.8"/><path d="M7 10.500v6a1.500 1.500 0 0 0 1.500 1.500H11"/><rect x="11" y="14.5" width="9.5" height="5.5" rx="1.6"/>',
  link: '<rect x="3.5" y="4.5" width="11" height="8" rx="1.5"/><path d="M7 16h4M9 12.500V16"/><rect x="15" y="9.5" width="5.5" height="10" rx="1.5"/><path d="M17.5 17h.01"/>',
  plugins: '<path d="M9 4.5h6v3a1.5 1.5 0 0 0 3 0h1.5v5h-2a1.5 1.5 0 0 0 0 3h2v4h-14v-4h2a1.5 1.5 0 0 0 0-3h-2v-5H9z"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8h.01"/>',
};

// ---------- 설정 찾기 ----------
const FIND_ROWS = '.st-row, .st-card, .keys-grid > span';
function findIndex(pages) { // every row of every tab, read off the tabs themselves (built aside), so a new setting is found without a list to keep
  return pages.flatMap(([page, , tabs]) => tabs.flatMap(([id, tab, build, words]) => {
    const path = tab === page ? page : `${page} › ${tab}`, whole = { id, name: tab, path: page, text: `${path} ${words || ''}`, at: -1 };
    if (words) return [whole];
    return [whole, ...[...build().querySelectorAll(FIND_ROWS)].map((r, at) => ({ id, at, path, name: (r.querySelector('label, .theme-name') || r).textContent, desc: r.querySelector('small')?.textContent || '', text: `${path} ${r.textContent}` }))];
  }));
}
function findSettings(index, query) { // every word somewhere in the row; a hit in the name first
  const ws = query.toLowerCase().split(/\s+/).filter(Boolean), has = (s) => ws.every((w) => s.toLowerCase().includes(w));
  return index.filter((x) => has(x.text)).sort((a, b) => has(b.name) - has(a.name));
}

// ---------- the window ----------
function closeLook() { const d = $('#term-look'); if (d) { if (d.open) d.close(); d.remove(); } }
function openLook(page) {
  if ($('#term-look')) return closeLook();
  const main = el('div', { class: 'look-main' }), nav = el('nav', { 'aria-label': '설정' }), sub = el('p', { class: 'st-sub' });
  let pages, index = null;
  const tabOf = (id) => { for (const p of pages) { const t = p[2].find((x) => x[0] === id); if (t) return [p, t]; } return [pages[0], pages[0][2][0]]; };
  const paintSub = async () => { const [p] = tabOf(lookPage), t = await p[3](); if (p === tabOf(lookPage)[0]) sub.replaceChildren(...t.filter(Boolean)); };
  const mark = (on) => nav.querySelectorAll('.look-nav').forEach((b) => { b.classList.toggle('active', b.dataset.page === on); if (b.dataset.page === on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const show = (id) => {
    const [p, t] = tabOf(id); lookPage = t[0]; mark(p[1]); find.value = '';
    main.replaceChildren(...[el('h2', { text: p[0] }), sub, // replaceChildren would print a null as text
      p[2].length > 1 ? el('div', { class: 'st-seg st-tabs', role: 'tablist' }, ...p[2].map((x) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(x === t), text: x[1], onclick: () => { show(x[0]); main.querySelector('.st-tabs [aria-selected="true"]')?.focus(); } }))) : null,
      el('div', { class: 'st' }, t[2]())].filter(Boolean));
    main.scrollTop = 0; paintSub();
  };
  const menu = () => { // again when a 실험 기능 is switched: it brings its page or takes it away
    pages = setPages(); index = null;
    nav.replaceChildren(...pages.map(([name, icon, tabs]) => {
      const b = el('button', { type: 'button', class: 'look-nav', 'data-page': icon, onclick: () => show(tabs[0][0]) }, el('span', { text: name }), icon === 'info' && UPD?.newer ? el('span', { class: 'look-badge upd', text: '새 버전' }) : null);
      b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" aria-hidden="true">${NAV_ICON[icon]}</svg>`); return b; }));
  };
  const go = (hit) => { show(hit.id); const r = hit.at >= 0 && main.querySelector('.st').querySelectorAll(FIND_ROWS)[hit.at]; if (!r) return;
    r.scrollIntoView({ block: 'center' }); r.classList.add('st-hit'); setTimeout(() => r.classList.remove('st-hit'), 2000); (r.matches('button') ? r : r.querySelector('.st-c :is(input, select, button)'))?.focus({ preventScroll: true }); };
  const search = () => {
    if (!find.value.trim()) return show(lookPage);
    const hits = findSettings(index ||= findIndex(pages), find.value).slice(0, 40); mark(null);
    main.replaceChildren(el('h2', { text: '설정 찾기' }), el('p', { class: 'st-sub', role: 'status', text: hits.length ? `「${find.value.trim()}」 ${hits.length}개` : `「${find.value.trim()}」에 맞는 설정이 없습니다` }),
      el('div', { class: 'st-found' }, ...hits.map((h) => el('button', { type: 'button', onclick: () => go(h) }, el('b', { text: h.name }), el('span', { text: h.path }), h.desc ? el('small', { text: h.desc }) : null))));
    main.scrollTop = 0;
  };
  const find = el('input', { type: 'search', class: 'st-find', placeholder: '설정 찾기', 'aria-label': '설정 찾기', autocomplete: 'off', spellcheck: 'false', oninput: search,
    onkeydown: (e) => { if (e.isComposing) return; if (e.key === 'Enter' || e.key === 'ArrowDown') { const b = main.querySelector('.st-found button'); if (b) { e.preventDefault(); if (e.key === 'Enter') b.click(); else b.focus(); } }
      else if (e.key === 'Escape' && find.value) { e.preventDefault(); show(lookPage); } } });
  const dlg = el('dialog', { id: 'term-look', class: 'look-dlg glass', 'aria-label': '설정', onclose: () => dlg.remove(), onlabs: () => { const had = pages.map((p) => p[2].length).join(); menu(); mark(tabOf(lookPage)[0][1]); if (had !== pages.map((p) => p[2].length).join()) paintSub(); },
    onclick: (e) => { if (e.target === dlg) dlg.close(); } }, // a click on the backdrop closes
    el('div', { class: 'look-side' }, el('h1', { text: '설정' }), find, nav, el('button', { type: 'button', class: 'st-ver', text: `v${api.appVersion}${UPD?.newer ? ' · 새 버전 있음' : ''}`, onclick: () => show('info') })),
    main, el('button', { type: 'button', class: 'x st-x', text: '×', 'aria-label': '닫기', onclick: () => dlg.close() }));
  for (const ev of ['change', 'click']) main.addEventListener(ev, () => { if (!find.value) paintSub(); }); // the line under the title says what was just set
  menu();
  document.body.append(dlg);
  dlg.showModal();
  show(page || lookPage);
}
$('#btn-gear').onclick = () => openLook(); // also ⌘, (main.js SHORTCUTS 'settings') and the palette
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !$('#term-look') || $('#dlg-confirm').open || e.target.closest?.('[data-own-esc]') || (e.target.matches?.('.st-find') && e.target.value)) return; closeLook(); }, true); // a field marked data-own-esc cancels itself instead; the find field empties first
