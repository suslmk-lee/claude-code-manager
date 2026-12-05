'use strict';
// 작업 완료 · 입력 대기 알림의 본문 (Mac 알림 · 폰 원격 알림 · CCMy, 12/5). job 기록(~/.claude/jobs/<id>/state.json)은 세션이
// 백그라운드로 돌 때만 갱신돼, 터미널에서 도는 세션의 기록은 예전 일에 멈춰 있다 :: 그 작업(since)보다 오래된 기록 글은 쓰지 않고
// 대화 기록 끝의 Claude 마지막 답 첫 줄(s.lastReply), 그것도 없으면 fallback
(() => {
  function noteBody(s, since, fallback = '세션이 작업을 마쳤습니다') {
    const fresh = s.kind === 'background' && !(since && (Date.parse(s.job?.updatedAt) || 0) < since);
    return (fresh && (s.job?.needs || s.job?.detail)) || s.lastReply || fallback;
  }
  if (typeof module !== 'undefined') module.exports = { noteBody }; else globalThis.noteBody = noteBody;
})();
