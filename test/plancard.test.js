'use strict';
// CCMy 의 새 세션 카드 두 장: 카드에서 고친 이름 · 폴더 · 모델이 첫 지시와 어긋나지 않는지, SDK 만 대역으로 두고 확인 → 실행까지
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plancard-'))), ws = path.join(home, 'workspace');
process.env.HOME = process.env.USERPROFILE = home; fs.mkdirSync(path.join(ws, 'old'), { recursive: true });
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
const tools = {}, sdk = require.resolve('@anthropic-ai/claude-agent-sdk'); let options;
require.cache[sdk] = { id: sdk, filename: sdk, loaded: true, exports: { tool: (name, _d, shape, run) => (tools[name] = { shape, run }), createSdkMcpServer: (x) => x,
  query: (q) => { options = q.options; return { async* [Symbol.asyncIterator]() { await new Promise(() => {}); }, interrupt() {}, close() {} }; } } };
const { z } = require('zod'), data = require('../src/data'), lab = require('../src/lab'), ccmy = require('../src/ccmy'), { pcSwap, pcSlug } = require('../src/renderer/plancard');

test('pcSwap: only the name standing alone, paths first; the new name (which may hold the old one) stays', () => {
  const was = [{ doc: 'biz/internal/manda', folder: 'manda' }], now = { doc: 'biz/customer/manda-backend', folder: 'manda-backend' };
  assert.equal(pcSwap('manda 폴더, samanda, biz/internal/manda/설계, sandbox/manda, manda-backend, mandate', was, now), 'manda-backend 폴더, samanda, biz/customer/manda-backend/설계, sandbox/manda-backend, manda-backend, mandate');
  const under = { doc: 'biz/internal/manda/api', folder: 'api' }, once = pcSwap('manda 에서', was, under);
  assert.equal(once, 'api 에서'); assert.equal(pcSwap(under.doc, was, under), under.doc);
  assert.equal(pcSwap('그대로 a.b', [{ doc: 'x/a.b', folder: 'a.b' }], { doc: 'x/a.b', folder: 'a.b' }), '그대로 a.b');
});

test('pcSlug', () => { assert.deepEqual(['등대', '한눈', 'Infra Hub', '맥박 2호', '!!'].map(pcSlug), ['deungdae', 'hannun', 'infra-hub', 'maekbak-2ho', '']); });

test('the cards: what is changed on them reaches the session, with the final folder attached to the first instruction', async () => {
  const made = [], events = [], real = data.newSession, on = lab.enabled;
  const deps = { workRoot: async () => ws, newOpts: async () => ({ profile: '', model: 'opus', permissionMode: 'plan' }), changed: async () => {},
    sessions: async () => [{ id: 'aaaa1111', name: '옛', cwd: path.join(ws, 'old'), profile: 'gw' }, { id: 'bbbb2222', name: '원격', cwd: '/srv/x', profile: '@pc' }] };
  data.newSession = async (o) => { made.push(o); return { ok: true, id: '12345678' }; }; lab.enabled = () => true;
  // CCMy calls a tool → the card → the user's answer → the tool runs with what came back, parsed as the SDK does
  const call = async (name, inp, ok, edit) => {
    const wait = options.canUseTool(`mcp__ccm__${name}`, inp, {}); let card;
    while (!(card = events.shift())) await new Promise((r) => setTimeout(r, 5));
    ccmy.confirm(card.id, ok, edit); const r = await wait;
    return { card, r, text: r.behavior === 'allow' ? (await tools[name].run(z.object(tools[name].shape).parse(r.updatedInput))).content[0].text : r.message };
  };
  try {
    ccmy.send('chat', '안녕', deps, (m) => { if (m.type === 'confirm') events.push(m); });
    let c = await call('start_session', { folder: 'notes', name: '메모', prompt: '메모 앱을 만든다' }, true, { name: '메모장', folder: '~/workspace/memo-app', model: 'sonnet', prompt: '메모 앱을 만든다' });
    assert.deepEqual([c.card.start.dir, c.card.start.fresh, c.card.opts.model, c.card.opts.permissionMode], [path.join(ws, 'notes'), true, 'opus', 'plan']);
    let o = made.pop();
    assert.deepEqual([o.cwd, o.name, o.model, fs.existsSync(path.join(ws, 'memo-app')), fs.existsSync(path.join(ws, 'notes'))], [path.join(ws, 'memo-app'), '메모장', 'sonnet', true, false]);
    assert.match(o.prompt, /^메모 앱을 만든다\n\n\[작업 정보[^\n]+\n이름 :: 메모장\n작업 폴더 :: .*memo-app$/); assert.match(c.text, /이름 메모 → 메모장 · 폴더 notes → .*memo-app · 모델 기본값 → sonnet/);
    // 이름을 정하지 않은 새 앱: 후보에서 못 쓰는 폴더 이름 · 이미 있는 폴더와 세션 이름 · 되풀이는 빠지고, 고른 뒤 도구에는 후보가 남지 않는다
    const names = [['등대', 'deungdae'], ['메모장', 'memo-app'], ['옛', 'yet'], ['파수', 'Pa su'], ['등대', 'light'], ['한눈', 'hannun']].map(([name, folder]) => ({ name, folder, why: '뜻' }));
    c = await call('start_session', { folder: 'infra-app', name: '인프라 앱', prompt: 'p', names }, true, { name: '한눈', folder: path.join(ws, 'hannun'), prompt: 'p' });
    assert.deepEqual([c.card.names.map((n) => n.folder), 'names' in c.r.updatedInput, made.pop().cwd], [['deungdae', 'hannun'], false, path.join(ws, 'hannun')]);
    c = await call('start_session', { from: 'aaaa1111', name: 'x', prompt: 'p', names }, false); assert.equal(c.card.names, null); // 있는 폴더: 이름 칸 없음
    // 다른 프로필의 세션에서: 기억한 모델은 그 프로필로 새지 않는다; 원격 PC 의 세션은 그 폴더 그대로
    c = await call('start_session', { from: 'aaaa1111', name: 'x', prompt: 'p' }, true, { name: 'x', prompt: 'p' }); o = made.pop();
    assert.deepEqual([o.cwd, o.profile, o.model, c.card.opts.model], [path.join(ws, 'old'), 'gw', undefined, undefined]);
    await call('start_session', { from: 'bbbb2222', folder: 'nope', name: 'x', prompt: 'p' }, true); assert.equal(made.pop().cwd, '/srv/x');
    // 업무 등록
    const inp = { name: '만다', folder: 'manda', category: 'internal', subfolders: ['설계'], code: 'local', session: { name: '만다', prompt: '백엔드를 만든다' } };
    c = await call('register_work', inp, false, { talk: true, now: { ...inp, folder: 'manda-api', session: { ...inp.session, model: 'haiku', prompt: '고친 글' } } });
    assert.match(c.text, /register_work 를 다시[\s\S]*폴더 manda → manda-api · 세션 모델 기본값 → haiku · 세션 할 일을 고침\n\[고친 할 일\]\n고친 글/); assert.equal(made.length, 0);
    c = await call('register_work', { ...inp, names }, false, { talk: true, now: { ...inp, name: '', folder: '', session: { ...inp.session, name: '' } } }); // 고르기 전에 말로
    assert.deepEqual(c.card.names.map((n) => n.folder), ['deungdae', 'memo-app', 'light', 'hannun'].filter((f) => f !== 'light')); assert.doesNotMatch(c.text, /이미 고친 값/);
    c = await call('register_work', inp, true, { ...inp, name: '만다백엔드', folder: 'manda-backend', session: { name: '만다백엔드', prompt: '백엔드를 만든다', model: '' } }); o = made.pop();
    assert.deepEqual([o.cwd, o.name, o.model, o.addDirs], [path.join(ws, 'biz/internal/manda-backend'), '만다백엔드', '', [path.join(ws, 'sandbox/manda-backend')]]);
    assert.match(o.prompt, /^백엔드를 만든다\n\n\[작업 정보[^\n]+\n업무 :: 만다백엔드 \(사내\)\n작업 폴더 :: .*manda-backend\n하위 폴더 :: 설계\n코드 :: .*manda-backend$/);
  } finally { data.newSession = real; lab.enabled = on; ccmy.close(); }
});
