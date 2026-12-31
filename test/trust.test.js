'use strict';
// 폴더 신뢰 :: which folder Claude Code would ask about (data.untrusted), as `claude --bg` decides it
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-trust-')));
process.env.HOME = process.env.USERPROFILE = home; delete process.env.CLAUDE_CONFIG_DIR;
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
test('untrusted: a trusted folder above covers plain folders, not a repository in it; a worktree follows its repository', async () => {
  const data = require('../src/data'), ws = path.join(home, 'ws'), repo = path.join(ws, 'repo'), wt = path.join(ws, 'wt'), sub = path.join(repo, 'a', 'b');
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a]), say = (...dirs) => fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ projects: Object.fromEntries(dirs.map((d) => [d, { hasTrustDialogAccepted: true }])) }));
  fs.mkdirSync(sub, { recursive: true }); fs.mkdirSync(path.join(ws, 'plain')); execFileSync('git', ['init', '-q', repo]); git('commit', '-q', '--allow-empty', '-m', 'x'); git('worktree', 'add', '-q', '-b', 'w', wt);
  const ask = () => Promise.all([path.join(ws, 'plain'), repo, sub, wt].map((d) => data.untrusted(d)));
  say(); assert.deepEqual(await ask(), [path.join(ws, 'plain'), repo, repo, repo]);
  say(ws); assert.deepEqual(await ask(), [null, repo, repo, repo]);
  say(repo); assert.deepEqual(await ask(), [path.join(ws, 'plain'), null, null, null]);
  assert.equal(await data.untrusted(path.join(ws, 'none')), null);
});
