// 처음 설정: which mode CCM starts in, CCMy's character, the theme, and whether the CLIs are there. Shown once on a new install; again from 설정 › 앱 › 버전
/* global el, $, api, S, ONLY, FIRST_RUN, APP_THEMES, uiSwatch, cards, onlyOn, onlyOff, ccmyIcon, ccmyCharPick, renderProfile, loadSessions, askConfirm, isWinOS */
const OB_THEMES = ['default', 'smoked-dusk', 'smoked-aurora', 'smoked-quantum', 'tokyonight', 'mocha', 'light', 'latte']; // a few of each kind; all of them are in 설정 › 화면
const OB_MODES = [
  ['command', 'Command 모드', '탭, 터미널, 사용량을 한 화면에서 봅니다. 여러 세션을 직접 다룰 때 좋습니다.',
    '<rect class="p" width="200" height="16"/><rect class="a" x="8" y="5" width="34" height="11" rx="3"/><rect class="s" x="46" y="5" width="34" height="11" rx="3"/><rect class="s" x="84" y="5" width="34" height="11" rx="3"/><path class="l" d="M12 32h70M12 42h112M12 52h92M12 62h50M12 78h84M12 88h60"/><rect class="p" x="138" y="24" width="54" height="78" rx="5"/><path class="l" d="M146 36h36M146 46h28M146 56h34"/>'],
  ['ccmy', 'CCMy 모드', '터미널 없이 대화로만 일합니다. 할 일을 적으면 CCMy가 폴더를 고르고 세션을 시작합니다.',
    '<rect class="p" width="48" height="110"/><path class="l" d="M8 16h30M8 28h24M8 40h28M8 52h20"/><rect class="a" x="118" y="14" width="68" height="15" rx="7"/><path class="l" d="M64 44h92M64 54h108M64 64h70"/><rect class="p" x="60" y="82" width="128" height="20" rx="8"/><circle class="a" cx="177" cy="92" r="5"/>'],
];
let obLogin = null; // the sign-in on screen: its states come here (api.onClaudeLogin)
api.onClaudeLogin((s) => obLogin?.(s));
function openOnboard(at = 0) { // at: the step to open on (준비 확인 from the account button)
  let step = 0, mode = ONLY.on ? 'ccmy' : 'command';
  const body = el('div', { class: 'ob-body' }), dots = el('div', { class: 'ob-dots', role: 'status' }), back = el('button', { type: 'button', text: '이전', onclick: () => show(step - 1) }), next = el('button', { type: 'button', class: 'primary', onclick: () => (step < pages.length - 1 ? show(step + 1) : finish()) });
  const head = (t, d) => [el('h1', { tabindex: '-1', text: t }), el('p', { class: 'ob-sub', text: d })];
  const pages = [
    () => [el('div', { class: 'ob-face' }, ccmyIcon()), ...head('어떻게 쓰시겠어요?', '나중에 언제든 바꿀 수 있습니다.'),
      el('div', { class: 'ob-modes', role: 'group', 'aria-label': '모드' }, ...OB_MODES.map(([id, name, desc, art]) => {
        const b = el('button', { type: 'button', class: 'st-card', 'aria-pressed': String(id === mode), onclick: () => { mode = id; for (const x of b.parentNode.children) x.setAttribute('aria-pressed', String(x === b)); } }, el('b', { text: name }), el('small', { text: desc }));
        b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 200 110" aria-hidden="true">${art}</svg>`); return b;
      }))],
    () => [el('div', { class: 'ob-face' }, ccmyIcon()), ...head('함께 일할 캐릭터를 골라 주세요', 'CCMy의 얼굴입니다. 설정 › CCMy에서 언제든 바꿀 수 있습니다.'), ccmyCharPick()],
    () => [...head('테마를 골라 주세요', '누르면 바로 바뀝니다. 다른 테마와 글꼴은 설정 › 화면에 있습니다.'), cards('app', OB_THEMES.map((id) => APP_THEMES.find((t) => t.id === id)), uiSwatch)],
    () => { const list = el('div', { class: 'ob-list' }, el('p', { class: 'hint', text: '확인하는 중…' })); check(list); return [...head('준비를 확인합니다', 'Claude Code가 있어야 세션을 시작할 수 있습니다. Codex와 agy는 없어도 됩니다.'), list]; },
  ];
  async function check(list) {
    const [ver, acc, cli] = await Promise.all([api.cliVersion().catch(() => null), api.account().catch(() => null), api.aiState().catch(() => ({}))]);
    const row = (ok, name, text, ...more) => el('div', { class: 'ob-row' + (ok ? ' ok' : '') }, el('i', { 'aria-hidden': 'true', text: ok ? '✓' : '–' }), el('b', { text: name }), el('span', { text }), ...more);
    const here = !isWinOS, soon = acc?.loggedIn && acc.expires && Date.parse(acc.expires) - Date.now() < 7 * 864e5; // 설치 · 로그인 버튼: Windows 는 아직
    const inst = el('button', { type: 'button', class: 'primary', text: '설치', onclick: () => install(list, inst) }), sign = el('button', { type: 'button', class: soon ? '' : 'primary', text: soon ? '다시 로그인' : '로그인', onclick: () => login(list, sign) });
    const again = el('button', { type: 'button', text: '다시 확인', onclick: () => { again.disabled = true; again.textContent = '확인하는 중…'; check(list); } });
    list.replaceChildren(
      ver ? row(true, 'Claude Code', `v${ver}`) : row(false, 'Claude Code', '설치되어 있지 않습니다', here ? inst : null, el('a', { href: 'https://code.claude.com/docs/en/setup', target: '_blank', text: '설치 안내' })),
      acc?.loggedIn ? row(true, 'Claude 로그인', (acc.email || '로그인됨') + (soon ? ` · ${new Date(acc.expires).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}에 끝납니다` : ''), ...(soon && here ? [sign] : []))
        : row(false, 'Claude 로그인', !ver ? '설치한 뒤 로그인합니다' : here ? '브라우저에서 로그인합니다' : '터미널에서 claude 를 실행해 로그인해 주세요', ...(ver && here ? [sign] : [])),
      ...[['codex', 'Codex'], ['agy', 'agy']].map(([k, n]) => row(!!cli[k]?.on, n, !cli[k]?.found ? '없음 (선택)' : `${cli[k].version ? `v${cli[k].version}` : '설치됨'}${cli[k].on ? '' : ' · 설정 › 연결 › AI 연결 에서 켤 수 있습니다'}`)),
      ...(ver && acc?.loggedIn ? [] : [again]));
    renderProfile(); // the account button says the same
  }
  // Anthropic's own installer, after a yes; its last line is the progress
  async function install(list, btn) {
    if (!(await askConfirm('Anthropic 의 공식 설치 프로그램 (claude.ai/install.sh) 을 내려받아 실행합니다.\n이 사용자의 홈 폴더 (~/.local/bin) 에 설치되며 관리자 암호는 묻지 않습니다. 250MB 쯤 내려받아 1~3분 걸립니다.', { title: 'Claude Code 설치', ok: '설치', danger: false }))) return;
    btn.disabled = true; const t0 = Date.now(), tick = setInterval(() => { btn.textContent = `설치하는 중… ${Math.round((Date.now() - t0) / 1000)}초`; }, 1000);
    const r = await api.claudeInstall().catch((e) => ({ ok: false, output: e.message })); clearInterval(tick);
    if (!r.ok) await askConfirm(`설치하지 못했습니다.\n\n${r.output || ''}\n\n회사 네트워크나 보안 프로그램이 내려받기를 막았을 수 있습니다. 「설치 안내」 의 방법으로 직접 설치할 수도 있습니다.`, { title: 'Claude Code 설치', notice: true, danger: false });
    check(list);
  }
  // `claude auth login`: the browser opens; this waits, offers the address and takes the code when the browser shows one
  function login(list, btn) {
    btn.disabled = true;
    const msg = el('span', { role: 'status', text: '브라우저에서 로그인 화면을 여는 중…' }), copy = el('button', { type: 'button', text: '로그인 주소 복사', hidden: '' });
    const code = el('input', { placeholder: '브라우저에 코드가 나오면 붙여 넣고 Enter', 'aria-label': '로그인 코드', autocomplete: 'off', hidden: '', onkeydown: async (e) => { if (e.key !== 'Enter' || e.isComposing || !code.value.trim()) return; msg.textContent = (await api.claudeLoginCode(code.value)) ? '코드를 확인하는 중…' : '코드 모양이 아닙니다. 브라우저에 나온 코드를 그대로 붙여 넣어 주세요.'; } });
    const box = el('div', { class: 'ob-login' }, msg, copy, code, el('button', { type: 'button', text: '취소', onclick: () => api.claudeLoginCancel() }));
    list.append(box);
    obLogin = async (s) => {
      if (s.state === 'waiting') {
        if (s.url || s.asks) msg.textContent = '브라우저에서 로그인을 마치면 자동으로 넘어갑니다.';
        if (s.url) { copy.hidden = false; copy.onclick = async () => { await navigator.clipboard.writeText(s.url); copy.textContent = '복사했습니다 · 브라우저 주소 칸에 붙여 넣으세요'; }; }
        if (s.asks) code.hidden = false;
        return;
      }
      obLogin = null;
      if (s.state === 'failed') await askConfirm(`로그인하지 못했습니다.\n${s.note || ''}\n\n로그인은 됐는데 이 글이 나오면 그 계정에 Claude Code 를 쓸 권한이 없는 것입니다 (무료 요금제 · 팀에 초대되지 않음). 관리자에게 초대를 요청해 주세요.`, { title: 'Claude 로그인', notice: true, danger: false });
      if (!document.body.contains(list)) return; // the window was closed meanwhile
      check(list); renderProfile(); loadSessions();
    };
    api.claudeLogin().then((ok) => { if (!ok) { obLogin = null; box.remove(); btn.disabled = false; } });
  }
  function show(n) {
    step = n; body.replaceChildren(...pages[n]()); back.style.visibility = n ? '' : 'hidden'; next.textContent = n < pages.length - 1 ? '다음' : '시작하기';
    dots.replaceChildren(...pages.map((_, i) => el('i', { class: i === n ? 'on' : '' }))); dots.setAttribute('aria-label', `${pages.length}단계 중 ${n + 1}단계`);
    body.scrollTop = 0; body.querySelector('h1').focus();
  }
  function finish() {
    dlg.close();
    if (mode === 'ccmy' && !ONLY.on) onlyOn(); else if (mode === 'command' && ONLY.on) onlyOff();
    renderProfile(); loadSessions(); // Claude Code may have been installed or signed in meanwhile
  }
  const dlg = el('dialog', { id: 'dlg-onboard', 'aria-label': '처음 설정', onclose: () => { try { localStorage.removeItem('onboard'); } catch { /* not kept */ } if (obLogin) api.claudeLoginCancel(); dlg.remove(); } }, // Esc and 건너뛰기 close it: the mode stays as it was
    el('div', { class: 'ob-top' }), body, el('div', { class: 'ob-foot' }, el('button', { type: 'button', class: 'ob-skip', text: '건너뛰기', onclick: () => dlg.close() }), dots, back, next));
  document.body.append(dlg); dlg.showModal(); show(at);
}
try { if (FIRST_RUN) localStorage.setItem('onboard', '1'); if (localStorage.getItem('onboard')) openOnboard(); } catch { /* starts as before */ } // the mark stays until it is closed: quitting halfway shows it again
