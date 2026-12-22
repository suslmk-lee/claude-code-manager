'use strict';
const test = require('node:test'), assert = require('node:assert');
const { FORBID, journalParse } = require('../src/ccmy');
test('auto_continue forbidden list: hard-to-undo and outward-facing work is never answered automatically', () => {
  for (const t of ['MR 3건을 머지할까요?', 'git push origin main 할까요', '운영에 배포해도 될까요', 'v0.2 릴리스 진행할까요?', '이 폴더를 삭제할까요', 'rm -rf build', 'force 옵션으로 덮어쓸까요', '고객에게 메일 보낼까요', '결제 진행'])
    assert.ok(FORBID.test(t), t);
  for (const t of ['테스트부터 돌릴까요?', '다음 단계(설치 팩 재생성)를 진행할까요?', '네, 진행해 주세요', '함수 이름을 바꿀까요'])
    assert.ok(!FORBID.test(t), t);
});
test('a word under a "not" is a report or a caution, not a request: only that span is skipped (이어서 진행 stopped on every reply that ended 「푸시는 하지 않았습니다」)', () => {
  const { forbidden } = require('../src/ccmy');
  for (const t of ['푸시는 하지 않았습니다. 다음 단계를 진행할까요?', 'step2 를 하세요. 머지 · 푸시는 하지 마세요.', '푸시하지 않고 커밋만 했습니다', '머지, 푸시, 배포, 삭제는 하지 않았고, 회신도 하지 않았습니다.\n\n푸시는 하지 않았습니다. 다음 단계를 진행할까요?', 'merge, push or deploy: not done', 'Committed locally, not pushed. Continue?', "I haven't pushed anything yet."])
    assert.equal(forbidden(t), null, t);
  for (const t of ['푸시할까요? 머지는 안 했습니다', '배포는 아직 안 했습니다. 배포할까요?', '푸시는 하지 않고 배포까지 진행할까요?', 'MR 3건을 머지할까요?', 'Should I push now? Not merged yet.'])
    assert.ok(forbidden(t), t);
});
test('journal reply: three labelled lines → 한 일 / 남은 일 / 막힌 점, "없음" is empty, a bare line is 한 일', () => {
  assert.deepEqual(journalParse('한 일: 로그인 오류 수정\n남은 일: 배포 확인\n막힌 점: 없음'), { did: '로그인 오류 수정', left: '배포 확인', blocked: '' });
  assert.deepEqual(journalParse('README 정리'), { did: 'README 정리', left: '', blocked: '' });
});
test('agent options are not lost behind a mid-line comment (tools: [] / mcpServers / strictMcpConfig once were: CCMy ran with every user tool and none of its own)', () => {
  const fs = require('fs'), path = require('path');
  for (const f of ['ccmy.js', 'chat.js']) fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8').split('\n').forEach((l, i) => assert.ok(!/\/\/[^'"`]*\b(tools|mcpServers|strictMcpConfig|allowedTools|canUseTool)\s*:/.test(l), `${f}:${i + 1}`));
});
test('question buttons: the window reads [[선택: …]] the way the prompt writes it', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/renderer/ccmy.js'), 'utf8');
  const code = src.slice(src.indexOf('const CCMY_SUGGEST'), src.indexOf('const ccmyOpenQ'));
  const { choices, plain } = new Function(`${code}; return { choices: ccmyChoices, plain: ccmyPlain };`)();
  const q = '어느 세션에 보낼까요?\n[[선택: 백엔드 | 프론트 (추천) | 둘 다]]';
  assert.deepEqual(choices(q), [{ text: '백엔드', best: false }, { text: '프론트', best: true }, { text: '둘 다', best: false }]);
  assert.equal(plain(q).trim(), '어느 세션에 보낼까요?');
  assert.deepEqual(choices('질문 없음'), []);
  assert.deepEqual(choices('이름은요?\n[[선택: 직접 알려 주기 ]]'), []);
  assert.match(require('../src/ccmy').SYSTEM, /\[\[선택: /);
});
