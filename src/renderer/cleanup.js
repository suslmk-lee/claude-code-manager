'use strict';
// 세션 정리 (세션 목록 › 정리): 지워도 될 만한 세션을 이유별로 묶는다. 한 세션은 한 묶음에만 (앞 묶음이 먼저).
// 빼는 것: 실행 중 · 핀 · 열린 탭 · 원격 PC · 이 앱이 띄우는 중인 탭 자리. Codex · agy · samanda-code 도 지움 (app.js purgeSession → cli:delete).
// archived :: 보관함 (끝나서 보관한 서브세션, 목록에는 없음) → 맨 앞 묶음.
// on: 창을 열 때 미리 체크하는 묶음. 오래 안 쓴 세션과 (보관한 것 말고) 입력 대기 · Codex · agy · samanda-code 는 사용자가 직접 고른다 (app.js openCleanup).
(() => {
const DAY = 864e5;
const TEMP = /(^|[\\/])(tmp|temp|scratchpad)([\\/]|$)/i;
const TEMP_ENC = /^-(private-)?(tmp|var-folders)-/; // a folder known only by its encoded project dir (no reply yet, so no cwd from the transcript)
function cleanupGroups(sessions, { now = Date.now(), open = [], days = 30, archived = [] } = {}) {
  const keep = (s) => s.live || s.pinned || s.local || open.includes(s.sessionId) || s.machine || String(s.profile || '').startsWith('@');
  const idle = (s, d) => now - (s.lastActivity || 0) > d * DAY;
  const groups = [
    { key: 'archived', title: '보관한 서브세션', why: '맡긴 일이 끝나 보관함에 넣은 것', on: true, test: (s) => s.archived },
    { key: 'stopped', title: '멈추고 대화 기록도 없는 백그라운드', why: '실행이 끝난 뒤 남은 자리', on: true, test: (s) => s.kind === 'background' && !s.file },
    { key: 'temp', title: '임시 폴더에서 연 세션', why: '/tmp · 스크래치패드 · temp 폴더', on: true, test: (s) => { const d = s.workCwd || s.cwd || ''; return TEMP.test(d) || TEMP_ENC.test(d); } },
    { key: 'short', title: '한두 마디로 끝난 세션', why: '지시 2개 이하 · 하루 넘게 안 씀', on: true, test: (s) => s.prompts > 0 && s.prompts <= 2 && idle(s, 1) },
    { key: 'old', title: '오래 안 쓴 세션', why: `${days}일 넘게`, on: false, test: (s) => idle(s, days) },
  ].map((g) => ({ ...g, items: [] }));
  for (const s of [...archived, ...sessions]) {
    if (keep(s)) continue;
    const g = groups.find((x) => x.test(s));
    if (g) g.items.push(s);
  }
  return groups.filter((g) => g.items.length).map(({ test, ...g }) => g); // eslint-disable-line no-unused-vars
}
const api = { cleanupGroups };
if (typeof module !== 'undefined') module.exports = api; else Object.assign(globalThis, api);
})();
