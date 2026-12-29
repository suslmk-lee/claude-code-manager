'use strict';
// 편성 (ccm-send plan): the command's checks, what a planned session is told, and what the maker hears the user changed
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net');
const { spawn } = require('child_process');
const ccmsend = require('../src/ccmsend');

test('planCheck: names, CLI, model, task and an absolute folder per row; 1~8 rows', () => {
  const ok = ccmsend.planCheck({ why: ' 나눔 ', sessions: [{ name: ' 구현 ', task: '만들기', dir: '/w' }, { name: '검토', cli: 'Codex', model: 'gpt-5.5', role: '검토', task: '읽기', dir: 'C:\\w' }] });
  assert.deepEqual(ok.plan, { why: '나눔', sessions: [
    { name: '구현', cli: 'claude', model: '', role: '', task: '만들기', dir: '/w' },
    { name: '검토', cli: 'codex', model: 'gpt-5.5', role: '검토', task: '읽기', dir: 'C:\\w' }] });
  const err = (sessions) => ccmsend.planCheck({ sessions }, []).error; // [] :: in the app, no linked AI
  assert.equal(ccmsend.planCheck({ sessions: [{ name: 'a', task: 't', dir: '/w', cli: 'work' }] }, [{ id: 'work', name: 'Work AI' }]).plan.sessions[0].cli, 'work');
  assert.match(ccmsend.planCheck({ sessions: 'x' }).error, /JSON/);
  assert.match(err([]), /1~8/);
  assert.match(err(Array.from({ length: 9 }, (_, i) => ({ name: `s${i}`, task: 't', dir: '/w' }))), /1~8/);
  assert.match(err([{ task: 't', dir: '/w' }]), /1번째: name/);
  assert.match(err([{ name: 'a', task: 't', dir: '/w' }, { name: 'a', task: 't', dir: '/w' }]), /2번째: 이름 "a" 이 겹칩니다/);
  assert.match(err([{ name: 'a', cli: 'gemini', task: 't', dir: '/w' }]), /모르는 cli/);
  assert.match(err([{ name: 'a', model: '--yolo', task: 't', dir: '/w' }]), /모델 이름/); // a value, never an option of its own
  assert.match(err([{ name: 'a', task: ' ', dir: '/w' }]), /task/);
  assert.match(err([{ name: 'a', task: 't', dir: 'rel' }]), /절대 경로/);
});

test('planText puts the role rule and the own-folder rule around the task; planDiff lists the user\'s edits', () => {
  assert.equal(ccmsend.planText({ role: '', task: '만들기' }), '만들기');
  assert.match(ccmsend.planText({ role: '검토', task: '읽기', apart: true }), /^역할 · 검토 — [^\n]*파일은 고치지 않는다\.\n읽기\n작업 폴더 :: [^\n]*git worktree/);
  assert.equal(ccmsend.planText({ role: '디자인', task: 't' }), '역할 · 디자인\nt'); // a role CCM has no rule for: its name only
  const orig = [{ name: 'a', cli: 'claude', model: '', role: '구현', task: 't', dir: '/w' }, { name: 'b', cli: 'codex', model: 'gpt-5.5', role: '검토', task: 't', dir: '/w' }];
  assert.deepEqual(ccmsend.planDiff(orig, orig.map((o, i) => ({ ...o, from: i }))), []);
  assert.deepEqual(ccmsend.planDiff(orig, [{ ...orig[1], from: 1, model: '', task: 't2', apart: true }, { name: 'c', cli: 'agy', task: 'x', dir: '/w', from: -1 }]),
    ['① b: 모델 gpt-5.5 → 기본, 할 일 고침, 작업 폴더 따로', '② c 추가', '「a」 뺌']);
});

test('a model the asking session chose carries its reason: kept in the plan, checked by pickModel; one the user named is left alone', () => {
  const s = (o) => ccmsend.planCheck({ sessions: [{ name: 'a', task: 't', dir: '/w', ...o }] }).plan.sessions[0];
  assert.equal(s({ model: 'sonnet', modelWhy: ' 문서\n정리 ' }).modelWhy, '문서 정리');
  assert.ok(!('modelWhy' in s({ model: 'opus' })) && !('modelWhy' in s({ modelWhy: '모델 없음' })));
  assert.deepEqual(ccmsend.pickModel({ model: 'sonnet', why: '문서' }, true), { model: 'sonnet', note: '모델: sonnet — 문서' });
  assert.equal(ccmsend.pickModel({ model: 'sonnet', why: '문서' }, false).model, undefined); // 항상 기본 모델
  for (const m of ['fable', 'claude-fable-5-2']) assert.match(ccmsend.pickModel({ model: m, why: 'x' }, true).error, /편성안/);
});

test('ccm-send plan: stdin JSON, folders resolved on this PC, sent as one plan', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmplan-')), sock = path.join(dir, 's.sock'), got = [];
  fs.mkdirSync(path.join(dir, 'app'));
  const server = net.createServer((c) => { let b = ''; c.on('data', (d) => { b += d; const i = b.indexOf('\n'); if (i !== -1) { got.push(JSON.parse(b.slice(0, i))); c.end(JSON.stringify({ text: '편성표에 띄움' }) + '\n'); } }); });
  await new Promise((r) => server.listen(sock, r));
  const run = (input) => new Promise((r) => {
    const p = spawn(process.execPath, [path.join(__dirname, '../src/ccmsend.js'), sock, 'plan'], { cwd: dir, env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'sess-1' } });
    let out = '', err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => r({ code, out, err })); p.stdin.end(input);
  });
  try {
    let r = await run(JSON.stringify({ why: 'w', sessions: [{ name: 'a', task: 't', dir: '.' }, { name: 'b', cli: 'agy', role: '조사', task: 'u', dir: 'app' }] }));
    assert.equal(r.code, 0, r.err); assert.equal(r.out, '편성표에 띄움\n');
    const base = got[0].args.plan.sessions[0].dir; // '.': where the command ran (the tmp dir, maybe through /private)
    assert.equal(fs.realpathSync(base), fs.realpathSync(dir));
    assert.deepEqual(got[0], { me: 'sess-1', fn: 'msg', args: { plan: { why: 'w', sessions: [
      { name: 'a', cli: 'claude', model: '', role: '', task: 't', dir: base },
      { name: 'b', cli: 'agy', model: '', role: '조사', task: 'u', dir: path.join(base, 'app') }] } } });
    r = await run('{"sessions": [{"name": "a", "task": "t"}]}'); // no dir: refused, never the sender's own folder
    assert.equal(r.code, 1); assert.match(r.err, /dir .*없습니다: a/);
    r = await run('{"sessions": [{"name": "a", "task": "t", "dir": "nope"}]}');
    assert.equal(r.code, 1); assert.match(r.err, /폴더가 없습니다: .*nope/);
    r = await new Promise((ok) => { const p = spawn(process.execPath, [path.join(__dirname, '../src/ccmsend.js'), sock, 'new', '--model', 'haiku', '--why', '목록 정리', dir, 'n', '일'], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'sess-1' } }); p.on('close', (code) => ok({ code })); });
    assert.equal(r.code, 0); assert.deepEqual(got.pop().args, { to: 'n', text: '일', cwd: dir, model: 'haiku', why: '목록 정리' });
    r = await run('not json');
    assert.equal(r.code, 1); assert.match(r.err, /JSON/);
    assert.equal(got.length, 1); // refused ones never reach CCM
  } finally { server.close(); }
});

test('작업 무대 (squad.js) has a character for every 편성표 role', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'renderer', 'squad.js'), 'utf8');
  const guys = src.slice(src.indexOf('const GUYS = {'), src.indexOf('const WEAR = {'));
  for (const role of Object.keys(ccmsend.PLAN_ROLES)) assert.ok(guys.includes(`${role}: [`), role);
});

test('편성 부탁 창: 나누는 방법 is one line, swapped or taken out, and is not a goal by itself', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/renderer/squad.js'), 'utf8');
  const code = src.match(/^const (PA_HOW|planGoal|planHow) = .*$/gm).join('\n');
  const r = new Function(`${code}\nconst [a, b] = Object.values(PA_HOW), one = planHow('일\\n둘째 줄', a), two = planHow(one, b); return [one === '일\\n둘째 줄\\n' + a, two === '일\\n둘째 줄\\n' + b, planHow(two, b), planGoal(planHow('', a))];`)();
  require('node:assert').deepEqual(r, [true, true, '일\n둘째 줄', '']);
});
