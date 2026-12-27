'use strict';
const test = require('node:test'), assert = require('node:assert');
const setup = require('../src/setup');

test('setup: what the sign-in has printed → the address to open by hand and whether it takes a code', () => {
  assert.deepEqual(setup.loginSeen('\x1b[2mOpening browser to sign in…\x1b[0m\r\n'), { url: null, asks: false });
  const all = 'Opening browser to sign in…\r\nIf the browser didn\'t open, visit:\r\nhttps://claude.ai/oauth/authorize?abc-DEF_1\r\nPaste code here if prompted > ';
  assert.deepEqual(setup.loginSeen(all), { url: 'https://claude.ai/oauth/authorize?abc-DEF_1', asks: true });
  assert.equal(setup.loginSeen('see https://example.com first').url, null, 'only the address after "visit:"');
  assert.equal(setup.code('abc#def'), false, 'no sign-in is waiting');
});

test('setup: the installer\'s result is its exit code and last lines; the line it is at is reported', { skip: process.platform === 'win32' }, async () => {
  const lines = [], ok = await setup.install({ env: process.env, cmd: 'echo "Setting up…"; printf "\\033[32mdone\\033[0m\\n"', onLine: (l) => lines.push(l) });
  assert.deepEqual(ok, { ok: true, output: 'Setting up…\ndone' }); assert.equal(lines.at(-1), 'done');
  const no = await setup.install({ env: process.env, cmd: 'echo "curl: (6) Could not resolve host" >&2; exit 6' });
  assert.deepEqual(no, { ok: false, output: 'curl: (6) Could not resolve host' });
  assert.match((await setup.install({ env: process.env, cmd: 'sleep 5', timeout: 300 })).output, /끝나지 않아 멈췄습니다/);
});
