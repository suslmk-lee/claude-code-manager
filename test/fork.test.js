'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-fork-'))), conf = path.join(tmp, 'conf'), repo = path.join(tmp, 'repo'), bin = path.join(tmp, 'claude');
process.env.CLAUDE_CONFIG_DIR = conf; process.env.CLAUDE_BIN = bin; // before data.js reads them
const data = require('../src/data'); data.setCacheDir(path.join(tmp, 'cache'));
const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();
const fake = (code) => fs.writeFileSync(bin, `#!/bin/sh\npwd -P > "${tmp}/ran"; printf '%s\\n' "$@" >> "${tmp}/ran"\n${code ? `echo no >&2; exit ${code}` : 'echo "backgrounded · 0123abcd · x"'}\n`, { mode: 0o755 });
const SID = require('crypto').randomUUID(), u = (n) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const files = () => fs.readdirSync(path.join(conf, 'projects'), { recursive: true }).filter((f) => f.endsWith('.jsonl')).sort();

test('forkSession: up to the chosen answer, in the same folder or its own worktree; a failed start leaves nothing', { skip: process.platform === 'win32' }, async () => {
  fs.mkdirSync(path.join(repo, 'sub'), { recursive: true }); execFileSync('git', ['init', '-q', repo]);
  fs.writeFileSync(path.join(repo, 'sub', 'a.txt'), 'a'); git('add', '.'); git('commit', '-qm', 'a');
  const cwd = path.join(repo, 'sub'), dir = path.join(conf, 'projects', data.encodeProject(cwd)), src = path.join(dir, SID + '.jsonl');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(src, [['user', '하나'], ['assistant', '답 하나'], ['user', '둘'], ['assistant', '답 둘']].map(([type, text], i) => JSON.stringify({ type, uuid: u(i + 1), parentUuid: i ? u(i) : null, sessionId: SID, cwd, timestamp: new Date(1e12 + i).toISOString(), message: { role: type, content: [{ type: 'text', text }] } }) + '\n').join(''));
  const before = fs.readFileSync(src, 'utf8'), says = async (id) => (await data.transcript(id, {})).turns.filter((t) => t.text).map((t) => t.text);

  fake(0);
  const a = await data.forkSession({ sessionId: SID, uuid: u(2), cwd: data.encodeProject(cwd), name: '일 (fork)' });
  assert.ok(a.ok, a.output); assert.deepEqual(await says(a.sessionId), ['하나', '답 하나']);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'ran'), 'utf8').trim().split('\n'), [cwd, '--bg', '--name', '일 (fork)', '--resume', a.sessionId]);

  const b = await data.forkSession({ sessionId: SID, cwd, name: '일 (fork 2)', worktree: true });
  assert.ok(b.ok, b.output); assert.deepEqual(await says(b.sessionId), ['하나', '답 하나', '둘', '답 둘']);
  assert.equal(b.cwd, path.join(repo, '.claude', 'worktrees', b.branch, 'sub')); assert.ok(fs.existsSync(path.join(b.cwd, 'a.txt')));
  assert.equal(fs.readFileSync(path.join(tmp, 'ran'), 'utf8').split('\n')[0], b.cwd);
  assert.ok(files().includes(path.join(data.encodeProject(b.cwd), b.sessionId + '.jsonl')), 'where --resume looks');

  fake(1);
  const had = files(), trees = git('worktree', 'list'), branches = git('branch');
  assert.equal((await data.forkSession({ sessionId: SID, cwd, name: 'x', worktree: true })).ok, false);
  assert.deepEqual(files(), had); assert.equal(git('worktree', 'list'), trees); assert.equal(git('branch'), branches);
  const no = await data.forkSession({ sessionId: SID, cwd: tmp, name: 'x', worktree: true });
  assert.match(no.output, /git 저장소가 아니라/); assert.equal(no.notRepo, true); // the window then offers the same folder
  assert.deepEqual(files(), had); assert.equal(fs.readFileSync(src, 'utf8'), before, 'the source is only read');
  fs.rmSync(tmp, { recursive: true, force: true });
});
