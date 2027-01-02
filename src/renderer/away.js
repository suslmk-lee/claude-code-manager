'use strict';
/* global LAB_ON, $, el, S, api, ICON, ctxItem, shortPath, askConfirm, openSession, isAway, foreign, cliKey, agentIcon, activity, termRun, termDraft, resumeHere, ccmyTabSend, planOpen, PL, CCMY, CCMY_AUTO_USAGE, ccmyThreadRender, ccmyRender, ccmyPeek, ccmyRing, ccmyAway, ccmyChainFire, ccmyUsageLive, renderTabs */
// 맡겨 두기 :: 시작 · 참고 고르기 · 진행 · 보고 (한 dialog 안에서 바뀐다). 되풀이는 본체가 한다 (src/away.js)
const AW = { list: [], view: 'start', id: null, ed: null, diff: null };
const AW_ST = { ok: ['ok', '통과'], back: ['skip', '되돌림'], fail: ['fail', '실패'], none: ['skip', '고칠 것 없음'], no: ['wait', '시험 기록 없음'] };
const AW_PERM = { test: '수정과 시험까지', commit: '커밋까지' };
const awayRuns = () => AW.list.filter((a) => a.phase !== 'done');
const awayOn = (id) => awayRuns().some((a) => a.id === id);
const awayClock = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const awaySpan = (ms) => { const m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60); return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`; };
const awayLeft = (a) => awaySpan(a.until - (a.wait?.at || Date.now())); // at rest the clock stands still
const awayNow = (a) => (a.wait ? (a.wait.login ? '로그인이 끊겨 멈춤' : `사용량이 차서 쉼, ${awayClock(a.wait.until)}쯤 이어서`) : `${awayLeft(a)} 남음`);
const awayLogo = (k = 'claude') => el('img', { src: agentIcon(k), alt: '' });
const awayDot = ([c, t]) => el('span', { class: `sc-s ${c}` }, el('i'), t);
const awayX = () => el('button', { class: 'pl-x', 'aria-label': '닫기', text: '×', onclick: () => $('#dlg-away').close() });
const awayTold = (r) => (r.seen?.pass != null ? `시험 ${r.seen.pass}개 통과${r.seen.fail ? `, ${r.seen.fail}개 실패` : ''}` : ''); // from the record, not the report
const awayKeep = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch { /* this run only */ } return null; };
const awayPill = (id) => { const a = awayRuns().find((x) => x.id === id); if (!a) return null; const m = Math.max(0, Math.round((a.until - Date.now()) / 60000)); // 탭의 남은 시간
  return el('span', { class: 'pill aw' + (a.stuck || a.wait || a.held ? ' stuck' : ''), text: a.stuck ? '허락 대기' : a.held ? '입력 칸 확인' : a.wait ? (a.wait.login ? '로그인 필요' : `쉬는 중 · ${awayClock(a.wait.until)}`) : a.phase === 'wrap' ? '정리 중' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} 남음`, 'data-tip': '맡겨 둔 세션 · 우클릭 › 맡긴 일 보기' }); };
const awayTab = (s) => { const t = S.terms.get(s.sessionId); return termRun(s) && !!(t?.ptyId && t.direct); }; // a Claude running in a tab of this app
const awayMoves = (s) => s.profile === 'default' && awayTab(s); // it would end with the app: handed over, it goes on in the background first. A linked account has no background: it stays in its tab
// main.js away :: a session that stays in its tab. Typed only into an empty input box, never into a menu or over the user's own words
const awayTabOf = (id) => { const s = S.sessions.find((x) => x.sessionId === id); return s && !isAway(s) && awayTab(s) ? S.terms.get(id) : null; };
const awayTabIn = (id) => !!awayTabOf(id);
const awayTabEsc = (id) => { const t = awayTabOf(id); if (t) api.ptyWrite(t.ptyId, '\x1b'); return !!t; };
async function awayTabSend(id, text) {
  const t = awayTabOf(id); if (!t) return { error: '세션의 탭이 닫혀 있습니다' };
  const d = termDraft(t.term); if (d !== '') return { draft: true, error: d ? '입력 칸에 쓰던 글이나 메뉴가 있습니다' : '입력 칸이 보이지 않습니다' };
  await ccmyTabSend(id, text); return { text: '' };
}
const awayItem = (s) => { const a = AW.list.find((x) => x.id === s.sessionId);
  if (a && a.phase !== 'done') return ctxItem(ICON.spark, '맡긴 일 보기', () => awayOpen(s.sessionId), awayNow(a));
  return LAB_ON.has('away') && ((s.kind === 'background' && s.live && !isAway(s)) || awayTab(s)) ? ctxItem(ICON.spark, '맡겨 두기…', () => awayStart(s.sessionId), '시간을 정해 반복') : null; };

function awayShow(view) { const d = $('#dlg-away'); AW.view = view; if (!d.open) d.showModal(); awayDraw(); d.querySelector('.sc-body').scrollTop = 0; }
function awayOpen(id) { const a = AW.list.find((x) => x.id === id); if (!a) return; AW.id = id; AW.diff = null; awayShow(a.phase === 'done' ? 'report' : 'run'); }
const AW_KIDS = ' 필요하면 서브세션을 활용해도 좋아.', AW_GOAL = `고칠 것들을 고치고, 검토하고, 개선해서, 직접 테스트해. 그리고 다시 검토하고, 개선하고, 직접 테스트하는 것을 계속 반복해.${AW_KIDS}`; // the goal to begin with: the user adds to it or writes another
// fill: what CCMy heard ({ goal, hours }). Returns why not, for CCMy
function awayStart(id, fill = {}) {
  const s = S.sessions.find((x) => x.sessionId === id), no = (t) => { askConfirm(t, { title: '맡겨 두기', notice: true }); return t; };
  if (!LAB_ON.has('away')) return no('맡겨 두기가 꺼져 있습니다. 설정 › 앱 › 기능에서 실험 기능 코드를 넣어 켜 주세요.'); // one already handed over goes on to its end
  if (!s || isAway(s) || !((s.kind === 'background' && s.live) || awayTab(s))) return no('이 PC 에서 실행 중인 Claude 세션에만 맡길 수 있습니다 (백그라운드 세션, 또는 CCM 탭에서 실행한 세션).');
  if (awayOn(id)) { awayOpen(id); return '이미 맡겨 둔 세션이라 진행 창을 열었습니다.'; }
  const last = AW.list.find((a) => a.id === id), refs = (awayKeep('awayRefs') || {})[s.cwd] || [];
  AW.id = id; AW.ed = { goal: fill.goal || last?.goal || AW_GOAL, hours: fill.hours || 3, kids: 3, perm: 'test', limit: 'wait', refs };
  awayShow('start'); const g = $('#aw-goal'); g?.focus(); g?.setSelectionRange(0, 0); return ''; // what it is about goes in front
}
const awayPick = (list, now, fn, cls) => { const box = el('div', { class: cls, role: 'group' }, ...list.map(([v, ...x]) => el('button', { type: 'button', 'aria-pressed': String(v === now), onclick: (ev) => { for (const b of box.children) b.setAttribute('aria-pressed', String(b === ev.currentTarget)); fn(v); } }, ...x))); return box; };
const awayRefName = (r) => (r.skill ? [r.skill, '스킬'] : [r.dir.split(/[\\/]/).filter(Boolean).pop() || r.dir, [shortPath(r.dir), r.what].filter(Boolean).join(' · ')]);

async function awayMove(id) { // a tab's Claude → the background, the same conversation. Returns why not
  const now = () => S.sessions.find((x) => x.sessionId === id), s = now(); if (!s || !awayMoves(s)) return ''; // already there: away.js checks the rest
  const r = await api.endSession(id, s.profile).catch((e) => ({ ok: false, output: e.message })); if (!r.ok) return r.output || '탭의 Claude 를 끝내지 못했습니다.';
  await resumeHere(s);
  const x = now(); return x?.live && x.kind === 'background' ? '' : '백그라운드로 옮기지 못했습니다. 대화는 그대로이니 세션을 열어 확인해 주세요.';
}
function awayStartView() {
  const e = AW.ed, s = S.sessions.find((x) => x.sessionId === AW.id) || {}, preset = [1, 2, 3, 6], err = el('div', { class: 'pl-err', role: 'alert', hidden: '' });
  const end = el('span', { class: 'sc-calc' }), kid = el('span', { class: 'sc-calc' }), lim = el('span', { class: 'sc-calc' });
  const own = el('input', { type: 'number', min: '0.25', max: '24', step: '0.25', 'aria-label': '시간', value: String(e.hours), hidden: preset.includes(e.hours) ? '' : undefined, oninput: (x) => { e.hours = Number(x.target.value); say(); } });
  const say = () => { const t = Date.now() + e.hours * 36e5, d = new Date(t).getDate() - new Date().getDate(); end.textContent = e.hours >= 0.25 && e.hours <= 24 ? `${d ? '내일' : '오늘'} ${awayClock(t)}에 끝남` : '15분에서 24시간까지'; kid.textContent = e.kids ? `동시에 ${e.kids}개까지 묻지 않고 시작` : '이 세션 혼자 합니다'; lim.textContent = e.limit === 'wait' ? '쉰 만큼 끝나는 시각이 늦춰집니다' : '그때까지 한 것을 보고합니다'; };
  const refs = el('div', { class: 'aw-refs' }, ...e.refs.map((r) => { const [n, sub] = awayRefName(r); return el('span', { class: 'aw-ref' }, el('b', { text: n }), el('small', { text: sub }), el('button', { type: 'button', text: '×', 'aria-label': `${n} 빼기`, onclick: () => { e.refs = e.refs.filter((x) => x !== r); awayDraw(); } })); }),
    el('button', { type: 'button', class: 'aw-add', text: '+ 추가', onclick: () => awayRefsOpen(s) }));
  const asks = !['auto', 'bypassPermissions', 'dontAsk'].includes(s.permissionMode);
  say();
  return [el('div', { class: 'sc-hd' }, awayLogo(), el('div', { class: 'g' }, el('h3', { text: `맡겨 두기 · ${s.name || ''}` }), el('small', { text: '자리를 비운 동안 검토 → 개선 → 시험을 반복합니다' })), awayX()),
    el('div', { class: 'sc-body form' }, el('label', { text: '무엇을 맡길까요', for: 'aw-goal' }), el('textarea', { id: 'aw-goal', rows: 3, text: e.goal, placeholder: '예: 주문 처리 코드를 검토하고, 느리거나 틀릴 수 있는 곳을 고치고, 직접 시험해 줘.', oninput: (x) => { e.goal = x.target.value; } }),
      el('label', {}, '참고할 것 ', el('small', { text: '없어도 됩니다' })), refs,
      el('label', { text: '얼마 동안' }), el('div', { class: 'sc-line' }, awayPick([...preset.map((h) => [h, `${h}시간`]), ['own', '직접']], preset.includes(e.hours) ? e.hours : 'own', (v) => { own.hidden = v !== 'own'; if (v === 'own') own.focus(); else e.hours = v; own.value = String(e.hours); say(); }, 'sc-chips'), own, el('span', { class: 'g' }), end),
      el('label', { text: '하위 세션' }), el('div', { class: 'sc-line' }, awayPick([[0, '안 씀'], [2, '2개'], [3, '3개'], [5, '5개']], e.kids, (v) => { e.kids = v; say(); }, 'sc-chips'), el('span', { class: 'g' }), kid),
      el('label', { text: '사용량이 차면' }), el('div', { class: 'sc-line' }, awayPick([['wait', '풀리면 이어서'], ['stop', '정리하고 끝내기']], e.limit, (v) => { e.limit = v; say(); }, 'sc-chips'), el('span', { class: 'g' }), lim),
      el('label', { text: '어디까지 허락할까요' }), awayPick([['test', el('b', { text: AW_PERM.test }), el('small', { text: '커밋하지 않고 바뀐 채로 둡니다' })], ['commit', el('b', { text: AW_PERM.commit }), el('small', { text: '회차마다 커밋 · 올리기(push)는 안 함' })]], e.perm, (v) => { e.perm = v; }, 'sc-opts two'),
      el('div', { class: 'aw-box' }, el('b', { text: '하지 않고 모아 두었다가 여쭙니다' }), el('small', { text: '머지 · 푸시 · 배포 · 삭제 · 결제 · 외부 전송 · 처음 여는 폴더 · Fable 모델' })),
      awayTab(s) && !awayMoves(s) ? el('div', { class: 'aw-box warn' }, el('b', { text: '이 계정은 백그라운드가 없어 탭에서 그대로 합니다' }), el('small', { text: '끝날 때까지 CCM 과 이 탭을 닫지 마세요. 명령마다 허락을 묻는 계정이면 거기서 멈추고 알려 드립니다.' })) : null,
      awayMoves(s) ? el('div', { class: 'aw-box' + (activity(s) === 'working' ? ' warn' : '') }, el('b', { text: '시작하면 이 세션을 백그라운드로 옮깁니다' }), el('small', { text: activity(s) === 'working' ? '지금 일하는 중이라, 이번에 하던 것의 진행분은 잃습니다. 끝난 뒤에 시작하는 것이 좋습니다.' : '대화는 그대로 이어지고, CCM 을 닫아도 계속 돕니다.' })) : null,
      asks ? el('div', { class: 'aw-box warn' }, el('b', { text: s.permissionMode === 'acceptEdits' ? '이 세션은 명령을 실행할 때 허락을 묻습니다' : '이 세션은 일하다가 허락을 물을 수 있습니다' }), el('small', { text: '자리를 비우면 거기서 멈춥니다. 세션에서 Shift+Tab 으로 권한 모드를 auto 로 바꾼 뒤 시작해 주세요.' }))
        : s.permissionMode === 'auto' && e.refs.some((r) => r.dir) ? el('div', { class: 'aw-box' }, el('small', { text: '참고 폴더가 이 세션의 폴더 밖이라 읽을 때 허락을 물을 수 있습니다. 걱정되면 시작 직후 한 번 지켜봐 주세요.' })) : null, err),
    el('div', { class: 'sc-ft' }, el('small', { text: '끝날 때까지 이 PC 가 저절로 잠들지 않게 합니다 (덮개를 닫으면 잠듭니다)' }), el('span', { class: 'g' }), el('button', { text: '취소', onclick: () => $('#dlg-away').close() }),
      el('button', { class: 'primary', text: '맡기고 시작', onclick: async (ev) => { const b = ev.currentTarget, id = AW.id; err.hidden = true; b.disabled = true; // the window may show another session by the time this one has moved
        const begin = (dry) => api.awayBegin({ id, ...e, goal: e.kids ? e.goal : e.goal.replace(AW_KIDS, ''), dry }).catch((x) => ({ error: x.message }));
        let r = await begin(true); if (!r.error) { const moved = await awayMove(id); r = moved ? { error: moved } : await begin(false); } b.disabled = false; // asked first: moving ends what the session is doing
        if (r.error) { err.hidden = false; err.textContent = r.error; err.scrollIntoView({ block: 'nearest' }); return; }
        const all = awayKeep('awayRefs') || {}; all[s.cwd] = e.refs; awayKeep('awayRefs', all);
        awayKeep('awayRecent', [...new Map([...e.refs.filter((x) => x.dir), ...(awayKeep('awayRecent') || [])].map((x) => [x.dir, x])).values()].slice(0, 5));
        await awayLoad(); if (AW.id === id && $('#dlg-away').open) awayOpen(id); } }))];
}

// 참고할 것 고르기 :: this PC's skills, and another source folder
async function awayRefsOpen(s) { AW.skills ||= await api.onlySkills({ profile: s.profile, cwd: s.cwd }).catch(() => []); AW.pick = { skills: new Set(AW.ed.refs.filter((r) => r.skill).map((r) => r.skill)), dirs: AW.ed.refs.filter((r) => r.dir), dir: '', what: '', q: '' }; awayShow('refs'); }
function awayRefsView() {
  const p = AW.pick, list = el('div', { class: 'aw-list' }), err = el('div', { class: 'pl-err', role: 'alert', hidden: '' });
  const row = (on, name, sub, fn) => el('label', { class: 'aw-pk' }, el('input', { type: 'checkbox', checked: on ? '' : undefined, onchange: (e) => fn(e.target.checked) }), el('span', { class: 'g' }, el('b', { text: name }), el('small', { text: sub })));
  const fill = () => { const q = p.q.toLowerCase(), hit = AW.skills.filter((k) => `${k.name} ${k.desc}`.toLowerCase().includes(q)).sort((a, b) => p.skills.has(b.name) - p.skills.has(a.name));
    list.replaceChildren(...(hit.length ? hit.map((k) => row(p.skills.has(k.name), k.name, k.desc || '', (on) => { if (on) p.skills.add(k.name); else p.skills.delete(k.name); })) : [el('p', { class: 'hint', text: AW.skills.length ? '맞는 스킬이 없습니다' : '이 PC 에 스킬이 없습니다' })])); };
  fill();
  const dir = el('input', { class: 'mono', 'aria-label': '폴더', placeholder: '~/workspace/…', spellcheck: false, value: p.dir, oninput: (e) => { p.dir = e.target.value; } });
  const old = [...new Map([...p.dirs, ...(awayKeep('awayRecent') || [])].map((r) => [r.dir, r])).values()];
  return [el('div', { class: 'sc-hd' }, el('button', { class: 'pl-x back', 'aria-label': '맡겨 두기로', text: '‹', onclick: () => awayShow('start') }), el('h3', { class: 'g', text: '참고할 것' }), awayX()),
    el('div', { class: 'sc-body form' }, el('label', { text: '이 PC 의 스킬' }), AW.skills.length > 6 ? el('input', { 'aria-label': '스킬 찾기', placeholder: '찾기', oninput: (e) => { p.q = e.target.value; fill(); } }) : null, list,
      el('label', { text: '다른 소스 폴더' }), ...old.map((r) => row(p.dirs.some((x) => x.dir === r.dir), ...awayRefName(r), (on) => { p.dirs = p.dirs.filter((x) => x.dir !== r.dir); if (on) p.dirs.push(r); })),
      el('div', { class: 'two' }, el('div', { class: 'sc-dir' }, dir, el('button', { type: 'button', text: '찾기', onclick: async () => { const d = await api.pickDir(); if (d) p.dir = dir.value = shortPath(d); } })), el('input', { 'aria-label': '무엇을 참고할까요', placeholder: '무엇을 참고할까요 (예: 오류 화면과 문구)', maxlength: 200, value: p.what, oninput: (e) => { p.what = e.target.value; } })),
      el('div', { class: 'sc-calc', text: '고치지 말고 읽기만 하도록 지시하고, 끝날 때 바뀐 것이 있는지 확인합니다' }), err),
    el('div', { class: 'sc-ft' }, el('span', { class: 'g' }), el('button', { text: '취소', onclick: () => awayShow('start') }), el('button', { class: 'primary', text: '넣기', onclick: () => {
      const refs = [...[...p.skills].map((skill) => ({ skill })), ...p.dirs.filter((r) => r.dir !== p.dir.trim()), ...(p.dir.trim() ? [{ dir: p.dir.trim(), what: p.what.trim() }] : [])];
      if (refs.length > 8) { err.hidden = false; err.textContent = '8개까지 고를 수 있습니다.'; return; }
      AW.ed.refs = refs; awayShow('start'); } }))];
}

const awayRound = (r) => { const told = awayTold(r), no = r.result !== 'none' && r.result !== 'back' && !r.seen; // a round whose record has no test command says so, whatever it reported
  return el('div', { class: 'aw-run' }, el('span', { class: 'at', text: `${r.n}회차` }), awayDot(no ? AW_ST.no : AW_ST[r.result] || ['', '결과 없음']), el('div', {}, r.did || (r.result === 'none' ? '고칠 것이 없었습니다' : '고친 것을 적지 않았습니다'), el('small', { text: [told, r.test, no && r.test ? '(시험 명령 기록은 없음)' : ''].filter(Boolean).join(' · ') })), el('small', { text: awaySpan(Math.max(60000, r.end - r.at - (r.rest || 0))) })); };
const awayRounds = (list) => el('div', {}, ...[...list].reverse().map(awayRound));
const awayPlans = (id) => PL.list.filter((p) => p.lead.sessionId === id);
const awayHead = (t) => el('div', { class: 'aw-sub', text: t });

function awayRunView(a) {
  const now = a.wait?.at || Date.now(), all = a.until - a.at, kids = S.sessions.filter((s) => s.madeById === a.id && !s.fork && (s.madeAt || 0) >= a.at), q = a.asks.length + awayPlans(a.id).length, u = S.sessions.find((s) => s.sessionId === a.id)?.profile === 'default' && CCMY.usage?.fiveHour, w = a.wait;
  const stop = async (soft) => { if (!await askConfirm(soft ? '새 일을 시작하지 않고, 하던 것을 마무리한 뒤 마지막 시험을 하고 보고합니다.' : '다음 회차를 보내지 않습니다. 지금 하던 일은 세션에서 계속되고, 바뀐 파일은 그대로 남습니다.', { title: soft ? '지금 정리하고 끝내기' : '멈추기', ok: soft ? '정리하기' : '멈추기', danger: !soft })) return; await api.awayEnd(a.id, soft); };
  const bar = el('i'), mark = el('em'); bar.style.width = `${Math.min(100, 100 * (now - a.at) / all)}%`; mark.style.left = `${100 * (a.wrapAt - a.at) / all}%`;
  return [el('div', { class: 'sc-hd' }, awayLogo(), el('div', { class: 'g' }, el('h3', { text: a.name }), el('small', { text: [`맡겨 둔 지 ${awaySpan(now - a.at)}`, AW_PERM[a.perm], a.refs.length ? `참고 ${a.refs.length}개` : ''].filter(Boolean).join(' · ') })),
    el('button', { text: a.phase === 'wrap' || a.ask ? '정리하는 중' : '지금 정리하고 끝내기', disabled: a.phase === 'wrap' || a.ask ? '' : undefined, onclick: () => stop(true) }), el('button', { text: '멈추기', onclick: () => stop(false) }), awayX()),
  el('div', { class: 'aw-prog' }, el('div', {}, el('b', { text: `${awayLeft(a)} 남음` }), el('small', { text: w ? '쉬는 동안은 시간이 가지 않습니다' : `${awayClock(a.wrapAt)}부터 정리 · ${awayClock(a.until)}에 끝` })), el('div', { class: 'aw-bar', 'aria-hidden': 'true' }, bar, mark)),
  el('div', { class: 'sc-body' }, w ? el('div', { class: 'aw-ask warn' }, el('div', { class: 'g' }, el('b', { text: w.login ? 'Claude 로그인이 끊겨 멈췄습니다' : `${w.full ? `${w.full} ` : ''}사용량이 차서 쉬고 있습니다` }), el('small', { text: w.login ? `세션에서 /login 으로 로그인해 주세요. ${awayClock(w.until)}에 다시 해 봅니다` : `${awayClock(w.until)}쯤 ${w.full ? '한도가 풀리면 이어서 합니다' : '풀렸는지 다시 해 봅니다'}` })), w.login ? el('button', { class: 'primary', text: '세션 열기', onclick: () => awayGo(a.id) }) : null) : null, a.held ? el('div', { class: 'aw-ask warn' }, el('div', { class: 'g' }, el('b', { text: '입력 칸에 쓰던 글이 있어 멈췄습니다' }), el('small', { text: '세션에서 그 글을 보내거나 지우면 이어서 합니다' })), el('button', { class: 'primary', text: '세션 열기', onclick: () => awayGo(a.id) })) : null, a.stuck ? el('div', { class: 'aw-ask warn' }, el('div', { class: 'g' }, el('b', { text: '허락이나 선택을 기다리며 멈췄습니다' }), el('small', { text: 'CCM 이 대신 답하지 않습니다. 세션에서 답하면 이어서 합니다' })), el('button', { class: 'primary', text: '세션 열기', onclick: () => awayGo(a.id) })) : null,
    awayHead(`${w ? '이어서 할 일' : '지금 하는 일'} · ${a.phase === 'wrap' ? '정리와 마지막 시험' : `${a.rounds.length + 1}회차`}`),
    ...(kids.length ? kids.map((s) => { const st = activity(s); return el('div', { class: 'aw-kid' }, awayLogo(cliKey(s)), el('b', { text: s.name }), el('small', { class: 'g', text: s.role || '' }), awayDot(st === 'working' ? ['run', '일하는 중'] : st === 'blocked' ? ['wait', '답 기다림'] : ['ok', '쉬는 중'])); }) : [el('p', { class: 'aw-say', text: w ? '지금은 아무 일도 하지 않습니다' : a.kids ? '일하는 하위 세션이 없습니다 · 이 세션이 직접 하고 있습니다' : '하위 세션 없이 이 세션이 합니다' })]),
    awayHead('지난 회차'), a.rounds.length ? awayRounds(a.rounds) : el('p', { class: 'aw-say', text: '아직 마친 회차가 없습니다' }), ...(a.asks.length ? [awayHead('모아 둔 결정할 것'), ...a.asks.map((t) => el('p', { class: 'aw-say', text: t }))] : [])),
  el('div', { class: 'sc-ft' }, el('small', { class: 'g', text: [q ? `결정할 것 ${q}개를 모아 두었습니다` : '결정할 것 없음', ccmyUsageLive(u) ? `5시간 사용량 ${Math.round(u.pct)}%` : ''].filter(Boolean).join(' · ') }), el('button', { text: '세션 열기', onclick: () => awayGo(a.id) }))];
}
function awayGo(id) { $('#dlg-away').close(); openSession(id); }
async function awaySay(a, text, btn) { // one more directive, asked for with a button of the report
  const s = S.sessions.find((x) => x.sessionId === a.id); btn.disabled = true;
  try { if (!s?.live) throw new Error('세션이 꺼져 있습니다. 세션을 열어 이어간 뒤 직접 말해 주세요.'); const r = s.kind === 'background' ? await api.ptySendToSession(s.short, s.cwd, text, s.profile) : await awayTabSend(a.id, text); if (r?.error) throw new Error(r.error); btn.textContent = '지시함'; } catch (e) { btn.disabled = false; askConfirm(String(e.message).replace(/^.*?Error: /, ''), { title: '보내지 못했습니다', notice: true }); }
}
function awayReportView(a, whole) {
  const o = a.out || { refs: [] }, f = a.final || {}, did = a.rounds.filter((r) => r.result === 'ok' || r.result === 'fail' || !r.result), fixed = a.rounds.filter((r) => r.result === 'ok' && r.did), plans = awayPlans(a.id), last = f.seen || a.rounds.findLast((r) => r.seen)?.seen;
  const cell = (k, v, c) => el('div', {}, el('small', { text: k }), el('b', { class: c || '', text: v }));
  const ask = (b, small, ...btn) => el('div', { class: 'aw-ask' }, el('div', { class: 'g' }, el('b', { text: b }), small ? el('small', { text: small }) : null), ...btn);
  const asks = [o.files ? ask(`바뀐 파일 ${o.files}개를 커밋할까요?`, [o.before ? `맡기기 전부터 바뀌어 있던 파일 ${o.before}개 포함` : '', last?.pass != null && !last.fail ? '마지막 시험 통과' : '시험 결과를 먼저 확인해 주세요'].filter(Boolean).join(' · '),
    el('button', { text: '바뀐 내용', onclick: () => awayDiffOpen(a) }), el('button', { class: 'primary', text: '커밋 지시', onclick: (e) => awaySay(a, '맡겨 둔 동안 바뀐 것을 커밋해 주세요. 내가 원래 고치던 것이 섞여 있으면 나눠서 커밋하고, 푸시는 하지 마세요.', e.currentTarget) })) : null,
  ...plans.map((p) => ask(`하위 세션 편성: ${p.sessions.map((x) => x.name).join(' · ')}`, '허락한 범위를 넘어 시작하지 않았습니다', el('button', { text: '확인하기', onclick: () => { $('#dlg-away').close(); planOpen(p); } }))), ...a.asks.map((t) => ask(t))].filter(Boolean);
  const warn = [o.pushed ? '맡긴 동안 이 저장소에 푸시가 있었습니다 (하지 말라고 지시한 일입니다. 다른 사람이나 세션이 했을 수도 있습니다)' : '', o.commits && a.perm !== 'commit' ? `맡긴 동안 이 저장소에 커밋 ${o.commits}개가 생겼습니다 (하지 말라고 지시한 일입니다. 다른 사람이나 세션이 했을 수도 있습니다)` : '', ...(o.refs || []).map((d) => `읽기만 하라고 한 참고 폴더가 맡긴 동안 바뀌었습니다: ${shortPath(d)} (다른 사람이나 세션이 고쳤을 수도 있습니다)`)].filter(Boolean);
  return [el('div', { class: 'sc-hd' }, whole ? el('button', { class: 'pl-x back', 'aria-label': '보고로', text: '‹', onclick: () => awayShow('report') }) : null, awayLogo(), el('div', { class: 'g' }, el('h3', { text: whole ? `회차 전체 · ${a.name}` : `맡긴 일이 끝났습니다 · ${a.name}` }), el('small', { text: `${awayClock(a.at)} ~ ${awayClock(a.end)} · ${a.rounds.length}회차${a.rest >= 60000 ? ` · ${awaySpan(a.rest)} 쉼` : ''}${a.made ? ` · 하위 세션 ${a.made}개 사용` : ''}` })), awayX()),
    ...(whole ? [el('div', { class: 'sc-body' }, awayRounds(a.rounds))] : [el('div', { class: 'sc-next sum' }, cell('고친 것', `${fixed.length}건`), cell('되돌린 것', `${a.rounds.filter((r) => r.result === 'back').length}건`), cell('마지막 시험', last?.pass != null ? (last.fail ? `${last.fail}개 실패` : `${last.pass}개 통과`) : last ? '실행함 (개수 모름)' : '기록 없음', last?.fail ? 'bad' : last?.pass ? 'okc' : ''), o.commits ? cell('커밋', `${o.commits}개`) : null, cell('끝낸 이유', a.why)),
      el('div', { class: 'sc-body' }, ...warn.map((t) => el('div', { class: 'aw-ask warn' }, el('b', { text: t }))), awayHead(asks.length ? `결정할 것 ${asks.length}개` : '결정할 것이 없습니다'), ...asks, ...(did.length ? [awayHead('고친 것'), awayRounds(did)] : []),
        ...(f.same?.length || f.differ?.length ? [awayHead('참고한 것과 비교'), ...f.same.map((t) => el('div', { class: 'aw-cmp' }, awayDot(['ok', '맞춤']), el('span', { text: t }))), ...f.differ.map((t) => el('div', { class: 'aw-cmp' }, awayDot(['wait', '다르게 함']), el('span', { text: t })))] : []),
        ...(f.unseen?.length ? [awayHead('확인하지 못한 것'), ...f.unseen.map((t) => el('p', { class: 'aw-say', text: t }))] : []), a.final ? null : el('p', { class: 'aw-say', text: '마지막 보고를 받지 못하고 끝났습니다. 위 내용은 그때까지의 회차 기록입니다.' }))]),
    el('div', { class: 'sc-ft' }, whole || !a.rounds.length ? null : el('button', { text: '회차 전체 보기', onclick: () => awayShow('rounds') }), el('span', { class: 'g' }), LAB_ON.has('away') ? el('button', { text: '더 맡기기…', onclick: () => awayStart(a.id) }) : null, el('button', { text: '세션 열기', onclick: () => awayGo(a.id) }))];
}
async function awayDiffOpen(a) { AW.diff = await api.onlyDiff({ cwd: a.cwd, since: a.at, until: a.end, profile: 'default' }).catch(() => null) || { files: [], count: 0 }; awayShow('diff'); }
function awayDiffView(a) {
  const d = AW.diff, kind = { '+': 'a', '-': 'm', '@': 'h' };
  return [el('div', { class: 'sc-hd' }, el('button', { class: 'pl-x back', 'aria-label': '보고로', text: '‹', onclick: () => awayShow('report') }), el('div', { class: 'g' }, el('h3', { text: '바뀐 내용' }), el('small', { text: `${shortPath(a.cwd)} · 파일 ${d.count}개` })), awayX()),
    el('div', { class: 'sc-body o-files' }, ...d.files.map((f) => el('details', {}, el('summary', {}, el('b', { text: f.path }), f.fresh ? el('span', { text: '새 파일' }) : f.gone ? el('span', { text: '지움' }) : null, f.add ? el('ins', { text: `+${f.add}` }) : null, f.del ? el('del', { text: `−${f.del}` }) : null),
      f.text ? el('pre', {}, ...f.text.split('\n').map((l) => el('code', { class: kind[l[0]] || '', text: l || ' ' }))) : el('p', { class: 'aw-say', text: '보여 줄 글이 없습니다' }))), d.files.length ? null : el('p', { class: 'aw-say', text: '보여 줄 변경이 없습니다' })), el('div', { class: 'sc-ft' }, el('span', { class: 'g' }), el('button', { text: '보고로', onclick: () => awayShow('report') }))];
}

function awayDraw() {
  const d = $('#dlg-away'); if (!d.open) return;
  const a = AW.list.find((x) => x.id === AW.id), v = AW.view, y = d.querySelector('.sc-body')?.scrollTop || 0;
  const kids = v === 'start' ? awayStartView() : v === 'refs' ? awayRefsView() : !a ? [] : v === 'run' ? awayRunView(a) : v === 'diff' ? awayDiffView(a) : awayReportView(a, v === 'rounds');
  d.replaceChildren(...kids.filter(Boolean)); const b = d.querySelector('.sc-body'); if (b) b.scrollTop = y;
}
async function awayLoad() {
  try { AW.list = await api.awayList(); } catch { return; }
  renderTabs(); ccmyRender();
  if (AW.view === 'run') { const a = AW.list.find((x) => x.id === AW.id); if (a?.phase === 'done') AW.view = 'report'; awayDraw(); } // a half-written start form stays
}
function awayInit() {
  api.onAwayChanged(awayLoad);
  api.onAwayAlert(async ({ id, name, kind, title, text }) => {
    await awayLoad();
    const head = title || (kind === 'wait' ? '사용량이 차서 쉽니다' : kind === 'done' ? '맡긴 일이 끝났습니다' : '맡긴 세션이 답을 기다립니다'), quiet = kind === 'kids' || kind === 'wait';
    CCMY.msgs.push({ who: 'bot', text: `${head}\n${text}`, sessionId: id, cap: `맡겨 두기 · ${name}`, kind: kind === 'done' || quiet ? 'done' : 'needs', at: Date.now(), away: id }); ccmyThreadRender(); ccmyPeek(`맡겨 두기 · ${name} :: ${head}`);
    if (quiet) return;
    ccmyRing(); ccmyAway(`${head} :: ${name}`, text);
    const s = S.sessions.find((x) => x.sessionId === id); if (kind === 'done' && s && !foreign(s)) ccmyChainFire(s); // 연결 waits for the whole of it, not a round
    if (kind !== 'plan') try { new Notification(`${head}: ${name}`, { body: text }).onclick = () => { api.focusWindow(); awayOpen(id); }; } catch { /* notifications unavailable */ }
  });
  setInterval(() => { if (awayRuns().length) { renderTabs(); if (AW.view === 'run') awayDraw(); } }, 30000); // the time left
  awayLoad();
}
document.addEventListener('DOMContentLoaded', awayInit); // after every script: the list redraws the tabs and CCMy
