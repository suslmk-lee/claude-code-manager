'use strict';
// 세션의 최근 PR (12/3) :: 대화 끝부분의 pr-link 에서, 서로 다른 PR 최근 3개 (같은 PR 이 다시 나오면 맨 뒤로) · 저장소 이름
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-prs-'));
process.env.CLAUDE_CONFIG_DIR = tmp; process.env.CODEX_HOME = path.join(tmp, "codex"); process.env.AGY_HOME = path.join(tmp, "agy"); process.env.SAMCODE_HOME = path.join(tmp, "samcode"); // never the real ~/.codex · ~/.gemini · ~/.samanda-code
process.env.CLAUDE_BIN = '/bin/false';
const data = require('../src/data');
data.setCacheDir(path.join(tmp, 'cache'));
data.setClaudeJson(path.join(tmp, 'dot-claude.json'));

const sid = '33333333-aaaa-bbbb-cccc-000000000000';
const pr = (n, repo) => JSON.stringify({ type: 'pr-link', sessionId: sid, prNumber: n, prUrl: `https://github.com/o/${repo}/pull/${n}`, prRepository: `o/${repo}` }) + '\n';
fs.mkdirSync(path.join(tmp, 'projects', '-tmp-p'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'projects', '-tmp-p', `${sid}.jsonl`),
  JSON.stringify({ type: 'user', timestamp: '2026-12-03T00:00:00.000Z', message: { role: 'user', content: 'hi' } }) + '\n' +
  pr(26, 'app') + pr(248, 'server') + pr(40, 'app') + pr(11, 'ccm') + pr(40, 'app') + pr(40, 'app'));

test('prs :: 최근 서로 다른 PR 3개, 다시 나온 PR 은 맨 뒤, 저장소 포함', async () => {
  const s = (await data.listSessions()).find((x) => x.sessionId === sid);
  assert.deepEqual(s.prs.map((p) => [p.id, p.repo]), [['248', 'o/server'], ['11', 'o/ccm'], ['40', 'o/app']]);
  assert.equal(s.pr.number, 40); // 맨 마지막 PR (기존 값) 은 그대로
});
