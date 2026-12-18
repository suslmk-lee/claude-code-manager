'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { repo } = require('../src/ccmy');
test('check_repo: reads branch, uncommitted files, change size, commits and one file diff; says so outside a repository', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmy-repo-'));
  try {
    assert.match(await repo(dir), /git 저장소가 아닙니다/);
    const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: dir });
    g('init', '-q', '-b', 'work'); fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n'); g('add', '.'); g('commit', '-q', '-m', 'first commit');
    assert.match(await repo(dir), /## work\n\n\[커밋되지 않은 변경량\]\n\(없음\)[\s\S]*first commit/);
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n'); fs.writeFileSync(path.join(dir, 'new.txt'), 'x');
    const r = await repo(dir);
    assert.match(r, / M a\.txt/); assert.match(r, /\?\? new\.txt/); assert.match(r, /1 file changed/);
    assert.match(await repo(dir, 'a.txt'), /-one\n\+two/);
    assert.match(await repo(dir, 'new.txt'), /달라진 내용이 없습니다/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('start_session folder: an existing one as is; a bare name is made under the workspace; a new one only inside home with its parent', async () => {
  const { folderFor } = require('../src/ccmy');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmy-home-')), ws = path.join(home, 'workspace');
  fs.mkdirSync(path.join(ws, 'old'), { recursive: true });
  const deps = { workRoot: async () => ws }, none = { workRoot: async () => undefined };
  try {
    assert.deepEqual(await folderFor('old', deps, home), { dir: path.join(ws, 'old'), fresh: false });
    assert.deepEqual(await folderFor('my-game', deps, home), { dir: path.join(ws, 'my-game'), fresh: true });
    assert.deepEqual(await folderFor(path.join(home, 'side'), deps, home), { dir: path.join(home, 'side'), fresh: true });
    assert.match((await folderFor(path.join(home, 'a', 'b'), deps, home)).error, /바로 위 폴더가 없습니다/);
    assert.match((await folderFor('/opt/x-ccm-test', deps, home)).error, /홈 폴더 안에만/);
    for (const bad of ['../up', 'a/b', '.hidden', 'x'.repeat(61)]) assert.match((await folderFor(bad, deps, home)).error, /쓸 수 없습니다/, bad);
    assert.match((await folderFor('new', none, home)).error, /워크스페이스 폴더를 찾지 못했습니다/);
    assert.match((await folderFor('', deps, home)).error, /폴더가 없습니다/);
    assert.ok(!fs.existsSync(path.join(ws, 'my-game')), 'nothing is made before the click');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('discard_session: only a session whose folder has no file yet; the empty folder, its 업무 건 row and empty sandbox go too', async () => {
  const { discardPlan, discardRun } = require('../src/ccmy'), { firstFile } = require('../src/workmap'), lab = require('../src/lab'), workmap = require('../src/workmap');
  const home = os.homedir(), ws = fs.mkdtempSync(path.join(home, '.ccm-discard-test-')); // inside home: the folder guard is about home
  lab.setCodes({ [lab.sha('T-WM')]: 'workmap' }); lab.init(ws); lab.unlock('T-WM');
  const doc = path.join(ws, 'biz', 'internal', 'side'), sand = path.join(ws, 'sandbox', 'side'), other = path.join(ws, 'biz', 'internal', 'kept');
  for (const d of [path.join(doc, '회의'), other]) fs.mkdirSync(d, { recursive: true });
  fs.mkdirSync(sand, { recursive: true }); execFileSync('git', ['init', '-q', sand]);
  fs.writeFileSync(path.join(ws, 'WORKMAP.md'), '# WORKMAP\n\n## 내부 (internal)\n\n| 건 | 문서 | 소스 | 비고 |\n|---|---|---|---|\n| 사이드 | `biz/internal/side` | - | 코드 `sandbox/side` (원격 없음) |\n| 남김 | `biz/internal/kept` | - | |\n');
  fs.writeFileSync(path.join(other, 'a.md'), 'x');
  const gone = [], sessions = [{ id: 's1', sessionId: 'S1', name: '사이드', cwd: doc, state: 'idle' }, { id: 's2', sessionId: 'S2', name: '남김', cwd: other, state: 'idle' }, { id: 's3', sessionId: 'S3', name: '일함', cwd: doc, state: 'working' }];
  const deps = { sessions: async () => sessions, workRoot: async () => ws, folderUsers: async (d, sid) => sessions.filter((s) => s.sessionId !== sid && s.sessionId !== 'S3' && (s.cwd === d || s.cwd.startsWith(d + '/'))).map((s) => s.name), discard: async (sid) => gone.push(sid) };
  try {
    assert.equal(firstFile(sand), null, 'git init with no commit counts as empty');
    assert.match((await discardPlan('s2', deps)).error, /이미 작업한 흔적/);
    assert.match((await discardPlan('s3', deps)).error, /작업 중/);
    assert.match((await discardPlan('nope', deps)).error, /그런 세션이 없습니다/);
    const p = await discardPlan('s1', deps);
    assert.deepEqual(p.dirs, []); assert.deepEqual(p.work.dirs, [doc, sand]); assert.match(p.text, /「사이드」 줄을 뺍니다/);
    fs.writeFileSync(path.join(sand, 'late.txt'), 'x'); // a file appears after the card: that folder stays, and so does the row pointing at it
    assert.match(await discardRun(p, deps), /그 사이 파일이 생겨 두었습니다 · WORKMAP.md 의 줄은 두었습니다/);
    assert.deepEqual(gone, ['S1']); assert.ok(!fs.existsSync(doc) && fs.existsSync(path.join(sand, 'late.txt')));
    assert.deepEqual((await workmap.items(ws)).items.map((i) => i.name), ['사이드', '남김']);
    // the 업무 건 view's 삭제 (no session): a file refuses it; once empty, the folder and the row go, the other row stays
    assert.match((await workmap.unplan(ws, '사이드')).error, /이미 작업한 흔적.*sandbox\/side\/late.txt/);
    fs.rmSync(path.join(sand, 'late.txt'));
    const u = await workmap.unplan(ws, '사이드'); assert.deepEqual(u.dirs, [sand]);
    assert.match((await workmap.unregister(u)).join(' · '), /지움 · WORKMAP.md 의 「사이드」 줄 뺌/);
    assert.ok(!fs.existsSync(sand)); assert.deepEqual((await workmap.items(ws)).items.map((i) => i.name), ['남김']);
    assert.match((await workmap.unplan(ws, '없는 건')).error, /WORKMAP.md 에 없습니다/);
  } finally { lab.lock('workmap'); fs.rmSync(ws, { recursive: true, force: true }); }
});
