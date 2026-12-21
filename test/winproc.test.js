'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const { once } = require('events');

test('Windows: a lock file held open → its process and that process\'s parents; one left behind is not live', { skip: process.platform !== 'win32' }, async () => {
  const { lockWatch } = require('../src/codex'), { parents } = require('../src/winproc');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm 잠금 ')), A = '01a24f32-eaec-7c01-932d-6fce5be1af04', B = '019e161e-1d24-7200-8000-000000000000';
  fs.writeFileSync(path.join(dir, `${B}.lock`), '');
  const c = spawn(process.execPath, ['-e', 'require("fs").openSync(process.argv[1], "w"); console.log("up"); setInterval(() => {}, 1e3)', path.join(dir, `${A}.lock`)], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await once(c.stdout, 'data');
    assert.deepEqual([...await lockWatch(dir)()], [[A, c.pid]]);
    assert.equal((await parents()).get(c.pid), process.pid);
  } finally { c.kill(); }
  await once(c, 'exit');
  assert.equal((await lockWatch(dir)()).size, 0);
});
