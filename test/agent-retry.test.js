'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-rm-')), bin = path.join(tmp, 'claude');
process.env.CLAUDE_BIN = bin;
const data = require('../src/data');

test('agentAction: a daemon that is restarting is tried again; another failure is reported at once', { skip: process.platform === 'win32' }, async () => {
  // fails with the daemon's message on its first run, works on the second
  fs.writeFileSync(bin, `#!/bin/sh\nn=$(cat "${tmp}/n" 2>/dev/null || echo 0); echo $((n + 1)) > "${tmp}/n"\n[ "$n" = 0 ] && { echo "couldn't remove $2 — the background service may be restarting. Try again in a moment." >&2; exit 1; }\necho "removed $2"\n`, { mode: 0o755 });
  assert.deepEqual(await data.agentAction('rm', '7704113e'), { ok: true, output: 'removed 7704113e' });
  assert.equal(fs.readFileSync(path.join(tmp, 'n'), 'utf8').trim(), '2');
  fs.writeFileSync(bin, `#!/bin/sh\necho x >> "${tmp}/m"; echo "no such session" >&2; exit 1\n`, { mode: 0o755 });
  assert.deepEqual(await data.agentAction('rm', '7704113e'), { ok: false, output: 'no such session' });
  assert.equal(fs.readFileSync(path.join(tmp, 'm'), 'utf8'), 'x\n');
  fs.rmSync(tmp, { recursive: true, force: true });
});
