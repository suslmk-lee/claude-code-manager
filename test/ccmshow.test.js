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

test('ccm-show · ccm-browser from Codex · agy: ccm-show installs under ~/.codex/skills without the hook, and both commands name the session by CODEX_THREAD_ID', async () => {
  const net = require('net'), { execFile } = require('child_process');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-cx-')), dir = path.join(home, '.codex', 'skills', 'ccm-show');
  ccmshow.install(dir, 'ccm-show', 'exec true', '\n## Codex 에서\n샌드박스 밖 실행 승인\n');
  assert.match(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), /## Codex 에서/);
  assert.ok(!fs.existsSync(path.join(dir, 'open-guard')) && !fs.existsSync(path.join(home, '.codex', 'settings.json')), 'Codex has no settings.json hook to put');
  const socks = path.join(home, '.ccm-host', 'show'), got = [];
  fs.mkdirSync(socks, { recursive: true });
  const srv = net.createServer((c) => { c.setEncoding('utf8'); c.on('data', (d) => { got.push(JSON.parse(d)); c.end(JSON.stringify({ text: 'ok' }) + '\n'); }); });
  await new Promise((r) => srv.listen(path.join(socks, 'app-t.sock'), r));
  const env = { ...process.env, HOME: home, CODEX_THREAD_ID: '019b0000-0000-7000-8000-000000000001' };
  delete env.CLAUDE_CODE_SESSION_ID;
  const run = (args) => new Promise((resolve) => execFile(process.execPath, args, { env }, (e, stdout, stderr) => resolve({ code: e ? e.code : 0, stdout, stderr })));
  fs.writeFileSync(path.join(home, 'a.png'), 'x');
  assert.deepEqual(await run([path.join(__dirname, '..', 'src', 'ccmshow.js'), path.join(home, 'a.png')]), { code: 0, stdout: 'ok\n', stderr: '' });
  assert.equal((await run([path.join(__dirname, '..', 'src', 'ccmbrowser.js'), path.join(socks, 'app-t.sock'), 'info'])).stdout, 'ok\n');
  assert.deepEqual(got.map((q) => [q.me, q.fn]), [[env.CODEX_THREAD_ID, 'show'], [env.CODEX_THREAD_ID, 'browser']]);
  const agy = { ...env, ANTIGRAVITY_CONVERSATION_ID: 'a9000000-0000-4000-8000-000000000002', ANTIGRAVITY_ROOT_CONVERSATION_ID: 'a9000000-0000-4000-8000-000000000001' }; // agy: the top conversation
  delete agy.CODEX_THREAD_ID;
  await new Promise((resolve) => execFile(process.execPath, [path.join(__dirname, '..', 'src', 'ccmshow.js'), path.join(home, 'a.png')], { env: agy }, resolve));
  assert.equal(got.at(-1).me, agy.ANTIGRAVITY_ROOT_CONVERSATION_ID);
  srv.close();
  delete env.CODEX_THREAD_ID;
  assert.match((await run([path.join(__dirname, '..', 'src', 'ccmshow.js'), path.join(home, 'a.png')])).stderr, /CODEX_THREAD_ID/);
  fs.rmSync(home, { recursive: true });
});
