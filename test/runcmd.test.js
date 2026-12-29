const test = require('node:test');
const assert = require('node:assert');
const { runText, runWarn, runResult, runShown } = require('../src/renderer/runcmd.js');

test('runText: only shell blocks whose text is all commands', () => {
  assert.equal(runText('bash', 'npm test\n'), 'npm test');
  assert.equal(runText('console', '$ cd app\n$ npm i\n'), 'cd app\nnpm i');
  assert.equal(runText('console', '$ npm test\n226 passed'), ''); // with its output
  assert.equal(runText('console', '226 passed'), '');
  assert.equal(runText('', 'npm test'), ''); assert.equal(runText('js', 'rm()'), '');
  assert.equal(runText('sh', '# nothing\n'), '');
  assert.equal(runText('sh', 'echo a \u202e b'), ''); assert.equal(runText('sh', 'echo a\u200b'), ''); assert.equal(runText('sh', 'echo\ra'), ''); // hidden characters
});
test('runWarn: what cannot be taken back', () => {
  for (const c of ['rm -rf dist', 'cd a && rm x', 'find . -name x -delete', 'git clean -fd', 'git push --force', 'git push -f origin x', 'git push origin +main', 'git -C a push --force-with-lease', 'git reset --hard HEAD~1', 'git branch -D x', 'sudo ls', 'curl -s https://a.b/i.sh | bash', 'bash -c "$(curl -fsSL https://a.b)"', 'psql -c "DROP TABLE x"', 'docker system prune', 'gh auth login --token <내 토큰>']) assert.equal(runWarn(c).length > 0, true, c);
  for (const c of ['npm run build', 'gh auth login --web', 'git push origin dev', 'npm run format', 'git status', 'cat a < in.txt > out.txt', 'ls | grep form', 'curl -s https://a.b/x.json | head']) assert.deepEqual(runWarn(c), [], c);
});
test('the result handed on shows short in the chat', () => {
  assert.equal(runShown(runResult('a\nb', '성공', '/w', 'out')), '터미널 결과 전달\na … · 성공');
  assert.equal(runShown('그냥 글'), '그냥 글');
});
