'use strict';
// 같은 세션의 agents 두 줄 (예전 백그라운드 done + 지금 실행 중 interactive) :: 순서와 상관없이 실행 중으로 (12/3)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-live-'));
const sid = '22222222-aaaa-bbbb-cccc-000000000000';
const rows = [
  { id: '22222222', sessionId: sid, kind: 'interactive', pid: process.pid, cwd: '/tmp/x', name: 'term' },
  { id: '22222222', sessionId: sid, kind: 'background', pid: null, state: 'done', cwd: '/tmp/x', name: 'term' }, // 예전 기록이 뒤에
];
let bin = path.join(tmp, 'fake-claude');
if (process.platform === 'win32') { // no #!/bin/sh there: a .cmd running a node script that prints the same JSON
  fs.writeFileSync(path.join(tmp, 'fake-claude.js'), `process.stdout.write(${JSON.stringify(JSON.stringify(rows))} + '\\n');\n`);
  bin += '.cmd'; fs.writeFileSync(bin, `@"${process.execPath}" "%~dp0fake-claude.js" %*\r\n`);
} else fs.writeFileSync(bin, `#!/bin/sh\ncat <<'J'\n${JSON.stringify(rows)}\nJ\n`, { mode: 0o755 });
process.env.CLAUDE_CONFIG_DIR = tmp; process.env.CODEX_HOME = path.join(tmp, "codex"); process.env.AGY_HOME = path.join(tmp, "agy"); process.env.SAMCODE_HOME = path.join(tmp, "samcode"); // never the real ~/.codex · ~/.gemini · ~/.samanda-code
process.env.CLAUDE_BIN = bin;
const data = require('../src/data');
data.setCacheDir(path.join(tmp, 'cache'));
data.setClaudeJson(path.join(tmp, 'dot-claude.json'));

test('live: 예전 백그라운드 기록이 뒤에 와도 실행 중인 터미널 세션은 실행 중', async () => {
  const s = (await data.listSessions()).find((x) => x.sessionId === sid);
  assert.equal(s.live, true);
  assert.equal(s.kind, 'interactive');
});

test('folder trust: Claude Code counts a folder or one above it (up); another profile keeps its own .claude.json', () => {
  const j = path.join(tmp, 'trust-claude.json');
  fs.writeFileSync(j, JSON.stringify({ projects: { '/w': { hasTrustDialogAccepted: true }, '/w/x/y': { hasTrustDialogAccepted: false }, '/v': {} } }));
  data.setClaudeJson(j);
  try {
    assert.equal(data.trusts('/w'), true);
    assert.equal(data.trusts('/w/x/y'), false); // that folder only
    assert.equal(data.trusts('/w/x/y', { up: true }), true); // /w above it
    assert.equal(data.trusts('/v/a', { up: true }), false);
    assert.equal(data.trusts('/w', { profile: 'default', up: true }), true);
  } finally { data.setClaudeJson(path.join(tmp, 'dot-claude.json')); }
});
