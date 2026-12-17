'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const ccmshow = require('../src/ccmshow');

test('ccm-show open guard: the hook in settings.json stops `open` of what ccm-show shows, only while a CCM listens', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-show-')), profile = path.join(home, '.claude'), dir = path.join(profile, 'skills', 'ccm-show');
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ model: 'x', hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'other' }] }] } }));
  ccmshow.install(dir, 'ccm-show', 'exec true');
  ccmshow.install(dir, 'ccm-show', 'exec true'); // again (every start): one entry
  const s = JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'));
  assert.equal(s.model, 'x');
  assert.equal(s.hooks.PreToolUse.length, 2);
  const mine = s.hooks.PreToolUse[1];
  assert.equal(mine.matcher, 'Bash');
  const run = (command) => spawnSync('/bin/sh', ['-c', mine.hooks[0].command], { env: { ...process.env, HOME: home }, input: JSON.stringify({ tool_name: 'Bash', tool_input: { command, description: 'x' } }), encoding: 'utf8' });
  assert.equal(run('open /tmp/a.png').status, 0, 'no CCM listening: open is the only way');
  fs.mkdirSync(path.join(home, '.ccm-host', 'show'), { recursive: true });
  fs.writeFileSync(path.join(home, '.ccm-host', 'show', 'app-x.sock'), '');
  for (const c of ['open /tmp/a.png', 'node r.js && open out/mock.HTML', 'open -a Preview "/tmp/x y.pdf"', 'cd d\nopen deck.pptx', 'ls; open a.svg']) {
    const r = run(c);
    assert.equal(r.status, 2, c);
    assert.match(r.stderr, /ccm-show' <파일>/);
  }
  for (const c of ['open https://example.com/a.png', 'open -R /tmp/a.png', 'open .', 'ccm-show /tmp/a.png', 'echo "open the file.pdf"', 'git log --format=open; echo x.png', 'xdg-open a.png'])
    assert.equal(run(c).status, 0, c);
  ccmshow.guard(dir, false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')).hooks.PreToolUse, [{ matcher: '*', hooks: [{ type: 'command', command: 'other' }] }]);
  fs.rmSync(dir, { recursive: true }); // skill gone, entry left behind by hand: the command does nothing
  assert.equal(run('open /tmp/a.png').status, 0);
  fs.rmSync(home, { recursive: true });
});
