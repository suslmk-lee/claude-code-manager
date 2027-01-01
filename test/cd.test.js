'use strict';
// 작업 폴더 바꾸기 :: termDraft reads what is typed in Claude Code's input box, so /cd never lands behind a draft
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8').match(/^function termDraft[\s\S]*?^}/m)[0];
const termDraft = new Function(`${src}; return termDraft;`)();
const term = (...rows) => ({ rows: rows.length, buffer: { active: { baseY: 0, getLine: (i) => { const cells = [...rows[i]].map((c) => ({ c: c === '·' ? 'x' : c === '▮' ? 'S' : c, dim: c === '·', inv: c === '▮' })); return { length: cells.length, translateToString: () => cells.map((x) => x.c).join(''), getCell: (x) => cells[x] && ({ getChars: () => cells[x].c, isDim: () => cells[x].dim, isInverse: () => cells[x].inv, getWidth: () => 1 }) }; } } } });
test('termDraft: the last ❯ line, without the dim suggestion; null when no input box is on screen', () => {
  assert.equal(termDraft(term('❯ an earlier message', '● reply', '❯ ', '─ auto mode')), '');
  assert.equal(termDraft(term('❯ earlier', '❯ 쓰던 글', '─')), '쓰던 글');
  assert.equal(termDraft(term('❯ ····', '─')), '');
  assert.equal(termDraft(term('❯ ▮···', '─')), ''); // the cursor on the suggestion's first letter
  assert.equal(termDraft(term('❯ 쓰던 글▮', '─')), '쓰던 글S'); // on a typed letter it counts
  assert.equal(termDraft(term('● reply', '─')), null);
  assert.equal(termDraft(term('❯ ', '  둘째 줄에 쓴 글', '────', '  auto mode')), '둘째 줄에 쓴 글'); // Shift+Enter first
  assert.equal(termDraft(term('❯ ', '  auto mode')), ''); // no lower edge in sight: that line only
});
test('carryMemory: what the session wrote or opened and who the user is go along; the same name stays unless it is an older copy', async () => {
  const os = require('os'), { execFileSync } = require('child_process'), home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-cd-')));
  process.env.HOME = process.env.USERPROFILE = home; delete process.env.CLAUDE_CONFIG_DIR;
  try {
    const data = require('../src/data'), id = '11111111-2222-4333-8444-555555555555', a = path.join(home, 'a'), b = path.join(home, 'b'), sub = path.join(b, 'sub');
    const enc = (p) => p.replace(/[^A-Za-z0-9]/g, '-'), mem = (p, f = '') => path.join(home, '.claude', 'projects', enc(p), 'memory', f), at = (f, t) => fs.utimesSync(f, t, t);
    fs.mkdirSync(a); fs.mkdirSync(sub, { recursive: true }); execFileSync('git', ['init', '-q', b]); fs.mkdirSync(mem(a), { recursive: true }); fs.mkdirSync(mem(b), { recursive: true });
    const note = (p, name, type, text) => { fs.writeFileSync(mem(p, `${name}.md`), `---\nname: ${name}\ndescription: d\nmetadata:\n  type: ${type}\n---\n\n${text}\n`); at(mem(p, `${name}.md`), 1000); };
    note(a, 'mine', 'project', 'A1'); note(a, 'me', 'user', 'U'); note(a, 'others', 'feedback', 'X'); note(a, 'clash', 'project', 'A'); note(b, 'clash', 'project', 'B');
    const wrote = (n) => JSON.stringify({ type: 'assistant', cwd: a, message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: mem(a, `${n}.md`) } }] } });
    fs.writeFileSync(path.join(home, '.claude', 'projects', enc(b), `${id}.jsonl`), [wrote('mine'), wrote('clash'), JSON.stringify({ type: 'user', cwd: a, message: { content: mem(a, 'others.md') } })].join('\n'));
    const r = await data.carryMemory({ sessionId: id, from: a, to: sub });
    assert.deepEqual([r.dir, r.copied.sort(), r.kept], [mem(b).replace(/[\\/]$/, ''), ['me.md', 'mine.md'], ['clash.md']]);
    assert.match(fs.readFileSync(mem(b, 'clash.md'), 'utf8'), /\nB\n/); assert.match(fs.readFileSync(mem(b, 'MEMORY.md'), 'utf8'), /\(mine\.md\)/); assert.ok(fs.existsSync(mem(a, 'mine.md')));
    fs.writeFileSync(mem(b, 'mine.md'), fs.readFileSync(mem(b, 'mine.md'), 'utf8').replace('A1', 'A2')); // changed in the new folder, then back again
    await data.carryMemory({ sessionId: id, from: b, to: a }); assert.match(fs.readFileSync(mem(a, 'mine.md'), 'utf8'), /A1/); // not used from b in the record
    fs.appendFileSync(path.join(home, '.claude', 'projects', enc(b), `${id}.jsonl`), '\n' + JSON.stringify({ type: 'assistant', cwd: b, message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: mem(b, 'mine.md') } }] } }));
    await data.carryMemory({ sessionId: id, from: b, to: a }); assert.match(fs.readFileSync(mem(a, 'mine.md'), 'utf8'), /A2/);
    assert.equal(await data.carryMemory({ sessionId: id, from: b, to: sub }), null);
    const c = path.join(home, 'c'); fs.mkdirSync(c); const m = await data.carryMemory({ sessionId: id, from: b, to: c }); // both a and b hold these: one copy each, b's
    assert.deepEqual([m.copied.sort(), m.kept], [['clash.md', 'me.md', 'mine.md'], []]); assert.match(fs.readFileSync(mem(c, 'mine.md'), 'utf8'), /memory\/mine\.md[\s\S]*A2/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
