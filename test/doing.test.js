'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/only.js'), 'utf8'), a = src.indexOf('const ONLY_CMD = '), b = src.indexOf('\n}\n', src.indexOf('function onlyDoing(b)')) + 3;
const doing = new Function('baseName', `${src.slice(a, b)}; return onlyDoing;`)((p) => p.split('/').pop());
const say = (t) => doing({ acts: [t] });

test('CCMy 모드의 진행 줄: always Korean — an English description is not shown, the command tells what it does', () => {
  const bash = (text, o = {}) => say({ name: 'Bash', text, desc: 'Do something long in English', ...o });
  assert.equal(doing(null), '생각하는 중');
  assert.equal(bash('node --test', { test: true }), '테스트를 돌리는 중');
  assert.equal(bash('cd /x; git add a && git commit -qm "x" && git push -q origin y'), '원격 저장소에 올리는 중');
  assert.equal(bash('caffeinate -i npm run release > x.log'), '배포하는 중');
  assert.equal(bash('gh release view v1 --json body'), 'GitHub 확인하는 중', 'looking is not releasing');
  assert.equal(bash('npm install -g x'), '필요한 것을 설치하는 중');
  assert.equal(bash('cd /repo; grep -n foo src/a.js'), '파일을 살펴보는 중');
  assert.equal(bash('git diff --stat'), '변경 내용 확인하는 중');
  assert.equal(bash('sleep 5'), '명령을 실행하는 중');
  assert.equal(bash('sleep 5', { desc: '서버가 뜨기를 기다리는 중' }), '서버가 뜨기를 기다리는 중', 'a Korean description stays');
  assert.equal(say({ name: 'Read', text: '/a/b/only.js' }), 'only.js 읽는 중');
  assert.equal(say({ name: 'TaskUpdate', text: '{}' }), '할 일을 정리하는 중');
  assert.equal(say({ name: 'mcp__slack__send', text: '{}' }), '도구를 쓰는 중');
});
