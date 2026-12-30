'use strict';
// 업무 건 (실험 기능 'workmap', 워크스페이스 › 업무 건): <root>/WORKMAP.md 의 표 한 줄 = 업무 건 하나 — 문서 폴더 (biz/<구분>/<건>) 와
// 소스 저장소 (원격 경로, 로컬은 규칙상 repos/<원격 경로>). 원본은 그 파일 하나 (workmap 스킬 · Claude 세션도 같은 파일을 고침):
// 여기서는 읽고, 점검하고, 없으면 같은 형식으로 만든다. 점검 규칙은 workmap 스킬의 check.py 와 같다 (읽기만).
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), os = require('os');

const FILE = 'WORKMAP.md';
const CATS = [['customer', '고객'], ['partner', '협력사'], ['product', '제품'], ['internal', '사내']];
const SKIP = new Set(['node_modules', 'venv', '.venv', 'dist', 'build']);
const nfc = (s) => String(s).normalize('NFC'); // macOS 에 NFD 한글 폴더 이름이 섞여 있었음
const clean = (p) => nfc(p.trim().replace(/\/+$/, ''));
const ticks = (cell) => [...String(cell).matchAll(/`([^`]+)`/g)].map((m) => clean(m[1])); // 문서 · 소스 열은 백틱 안만 읽는다

// 원격 주소 → 호스트/경로: 스킴 · user:token@ · 포트 · git@host: · .git 을 뗀다 (토큰이 박힌 주소도 값을 남기지 않음)
function normRemote(url) {
  return String(url || '').trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^[^@/]*@/, '')
    .replace(/^([^/:]+):\d+\//, '$1/').replace(/^([^/:]+):/, '$1/')
    .replace(/\.git$/i, '').replace(/\/+$/, '');
}

// "## 고객 (customer)" → 절: 괄호 안 영문이 키, 없으면 소스만 · 제목 그대로
function secOf(line) {
  const h = /^##\s+(.+)$/.exec(line); if (!h) return null;
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(h[1].trim()), title = (m ? m[1] : h[1]).trim();
  return { title, key: m && /^[a-z]+$/i.test(m[2]) ? m[2].toLowerCase() : /소스만/.test(title) ? 'source' : title, except: /^예외/.test(title) };
}
const cellsOf = (line) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

function parse(text) {
  const items = [], exceptions = [];
  let sec = null;
  for (const [i, raw] of String(text).split(/\r?\n/).entries()) {
    const line = raw.trim(), s = secOf(line);
    if (s) { sec = s; continue; }
    if (!sec) continue;
    if (sec.except) { const m = /^[-*]\s+`([^`]+)`\s*(?:::\s*(.*))?$/.exec(line); if (m) exceptions.push({ path: clean(m[1]), why: (m[2] || '').trim() }); continue; }
    if (!line.startsWith('|')) continue;
    const cells = cellsOf(line);
    if (cells.length < 3 || cells[0] === '건' || cells.every((c) => /^:?-+:?$/.test(c))) continue; // 머리줄 · 구분줄
    const [name, doc, src, ...rest] = cells;
    items.push({ cat: sec.key, catTitle: sec.title, name: nfc(name), docs: ticks(doc), sources: ticks(src), note: rest.join(' | ').trim(), line: i + 1 });
  }
  return { items, exceptions };
}

const dirs = async (d) => (await fsp.readdir(d, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
async function findRepos(dir, depth = Infinity) { // .git (폴더든 파일이든) 이 있으면 그 아래로는 안 내려감 (중첩 clone 무시)
  const out = [];
  const walk = async (d, n) => {
    const ents = await fsp.readdir(d, { withFileTypes: true }).catch(() => []);
    if (ents.some((e) => e.name === '.git')) { out.push(d); return; }
    if (n < depth) await Promise.all(ents.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)).map((e) => walk(path.join(d, e.name), n + 1)));
  };
  await walk(dir, 0);
  return out.sort();
}
async function origin(repo) { // .git/config 를 직접 읽음 (저장소 백여 개에 git 을 띄우지 않으려고). 정규화한 값만 돌려줌
  try {
    let git = path.join(repo, '.git');
    if ((await fsp.stat(git)).isFile()) { // 워크트리 · 서브모듈: gitdir 로, 워크트리면 commondir 까지
      const m = /gitdir:\s*(.+)/.exec(await fsp.readFile(git, 'utf8')); if (!m) return '';
      git = path.resolve(repo, m[1].trim());
      const common = await fsp.readFile(path.join(git, 'commondir'), 'utf8').catch(() => null);
      if (common) git = path.resolve(git, common.trim());
    }
    const m = /\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/.exec(await fsp.readFile(path.join(git, 'config'), 'utf8'));
    return m ? normRemote(m[1]) : '';
  } catch { return ''; }
}

// 소스 clone: 규칙 자리 repos/<원격 경로> 와, 규칙 전부터 워크스페이스에 있던 clone (repos · biz · 숨김 폴더 밖, 세 단계까지 —
// loose). loose 는 origin 주소로만 표의 소스와 잇고 repos/ 규칙 점검 (원격 없음 · 경로 ≠ 원격 · 소스 매핑 없음) 에서는 빠진다.
async function scan(root) {
  const base = path.join(root, 'repos'), rel = (from, p) => nfc(path.relative(from, p).split(path.sep).join('/'));
  const loose = (await Promise.all((await dirs(root)).filter((d) => d !== 'repos' && d !== 'biz').map((d) => findRepos(path.join(root, d), 2)))).flat();
  return Promise.all([...(await findRepos(base)).map((p) => [p, rel(base, p), false]), ...loose.map((p) => [p, rel(root, p), true])]
    .map(async ([p, r, l]) => ({ path: p, rel: r, remote: await origin(p), ...(l ? { loose: true } : {}) })));
}

// 점검 (check.py 와 같은 규칙): 문서 매핑 없음 · 문서 폴더 없음 · 문서 폴더 안 저장소 · 원격 없음 · 경로 ≠ 원격 · 소스 매핑 없음 · clone 없음
async function check(root, { items, exceptions }, repos) {
  const out = [], exc = new Set(exceptions.map((e) => e.path)), docs = new Set(items.flatMap((x) => x.docs));
  const rel = (p) => nfc(path.relative(root, p).split(path.sep).join('/')), low = (s) => s.toLowerCase();
  const biz = path.join(root, 'biz');
  for (const c of await dirs(biz)) for (const n of await dirs(path.join(biz, c))) { const p = nfc(`biz/${c}/${n}`); if (!docs.has(p) && !exc.has(p)) out.push({ kind: 'unmappedDoc', path: p }); }
  for (const x of items) for (const d of x.docs) if (!fs.existsSync(path.join(root, d))) out.push({ kind: 'missingDoc', path: d, item: x.name });
  for (const r of await findRepos(biz)) { const p = rel(r); if (!exc.has(p)) out.push({ kind: 'repoInDocs', path: p }); }
  const srcs = items.flatMap((x) => x.sources);
  for (const r of repos) {
    if (r.loose) continue;
    const p = `repos/${r.rel}`;
    if (exc.has(p)) continue;
    if (!r.remote) { out.push({ kind: 'noRemote', path: p }); continue; }
    if (low(r.remote) !== low(r.rel)) out.push({ kind: 'pathMismatch', path: p, remote: r.remote });
    if (!srcs.some((s) => (s.endsWith('/*') ? low(r.remote).startsWith(low(s.slice(0, -1))) : low(s) === low(r.remote)))) out.push({ kind: 'unmappedSource', path: p, remote: r.remote });
  }
  const have = new Set(repos.flatMap((r) => (r.loose ? [r.remote] : [r.rel, r.remote])).filter(Boolean).map(low));
  for (const x of items) for (const s of x.sources) if (!s.endsWith('/*') && !have.has(low(s))) out.push({ kind: 'notCloned', path: s, item: x.name });
  return out;
}

// biz/<구분>/<건> 폴더 → 문서만 적힌 줄 (WORKMAP.md 를 처음 만들 때: 이미 있는 폴더가 「문서 매핑 없음」으로 쏟아지지 않게)
async function seedRows(root) {
  const biz = path.join(root, 'biz'), rows = [];
  for (const c of (await dirs(biz)).sort()) for (const n of (await dirs(path.join(biz, c))).sort()) rows.push({ cat: nfc(c), name: nfc(n), doc: nfc(`biz/${c}/${n}`) });
  return rows;
}
const home = (p) => (p.startsWith(os.homedir() + path.sep) ? '~' + p.slice(os.homedir().length) : p);
function template(root, rows) {
  const table = (rs) => ['| 건 | 문서 | 소스 | 비고 |', '|---|---|---|---|', ...rs.map((r) => `| ${r.name} | \`${r.doc}\` | - | |`)].join('\n');
  const extra = [...new Set(rows.map((r) => r.cat))].filter((c) => !CATS.some(([k]) => k === c)); // 네 구분 밖의 폴더는 그 이름으로 절을 하나 더
  return [
    '# 업무 건 :: 문서 · 소스 매핑', '',
    `- 문서 = ${home(root)} 기준 경로`,
    `- 소스 = 원격 경로 (호스트/그룹/저장소), 로컬은 규칙상 ${home(root)}/repos/<원격 경로>`,
    '- `그룹/*` = 그 그룹 저장소 전부, 여러 개는 ", ", 없으면 "-"',
    '- 참조만 하는 외부 저장소 (clone 안 함) 는 비고에',
    '- 점검 :: CCM 워크스페이스 › 업무 건 (workmap 스킬이 있으면 python3 ~/.claude/skills/workmap/check.py)', '',
    ...[...CATS, ...extra.map((c) => [c, c])].flatMap(([k, t]) => [`## ${t} (${k})`, '', table(rows.filter((r) => r.cat === k)), '']),
    '## 소스만 있는 것 (문서 폴더 없음)', '', table([]), '',
    '## 예외 (점검 제외)', '',
  ].join('\n');
}

async function read(root) {
  root = path.resolve(root);
  const file = path.join(root, FILE);
  let text;
  try { text = await fsp.readFile(file, 'utf8'); } catch { return { root, file, exists: false, seed: (await seedRows(root)).length }; }
  const parsed = parse(text);
  const repos = await scan(root);
  const problems = await check(root, parsed, repos);
  const low = (s) => s.toLowerCase();
  const hit = (s, r) => { const k = low(r.loose ? r.remote : r.remote || r.rel); return !!k && (s.endsWith('/*') ? k.startsWith(low(s.slice(0, -1))) : k === low(s)); };
  const items = parsed.items.map((x) => {
    const found = x.sources.map((s) => repos.filter((r) => hit(s, r)));
    return {
      ...x,
      docDirs: x.docs.map((d) => path.join(root, ...d.split('/'))),
      // 그룹/* 은 그 그룹 폴더 (여러 저장소 = 상위 그룹 폴더에서 시작), 하나짜리는 받아 둔 곳 (repos/ 가 먼저, 없으면 loose), 없으면 규칙 자리
      srcDirs: x.sources.map((s, i) => (!s.endsWith('/*') && found[i][0] ? (found[i].find((r) => !r.loose) || found[i][0]).path : path.join(root, 'repos', ...s.replace(/\/\*$/, '').split('/')))),
      repos: found.flatMap((rs, i) => rs.map((r) => ({ path: r.path, rel: r.rel, src: i, ...(r.loose ? { loose: true } : {}) }))).filter((r, i, a) => a.findIndex((o) => o.path === r.path) === i),
      problems: problems.filter((p) => p.item === x.name),
    };
  });
  return { root, file, exists: true, items, exceptions: parsed.exceptions, problems, repoCount: repos.length };
}

async function create(root) {
  root = path.resolve(root);
  const file = path.join(root, FILE);
  await fsp.mkdir(root, { recursive: true }); // 빈 PC: 워크스페이스 폴더부터
  await fsp.writeFile(file, template(root, await seedRows(root)), { flag: 'wx' }); // wx: 그 사이 누가 만들었으면 덮어쓰지 않고 실패
  return read(root);
}
// 표의 줄들: WORKMAP.md 가 없으면 만들 때의 모습 (이미 있는 biz 폴더가 줄로) — CCMy 업무 등록이 없는 파일도 같이 만들 수 있게
async function source(root) {
  try { return { text: await fsp.readFile(path.join(root, FILE), 'utf8'), exists: true }; }
  catch { return { text: template(root, await seedRows(root)), exists: false }; }
}
const items = async (root) => { root = path.resolve(root); const s = await source(root); return { root, exists: s.exists, items: parse(s.text).items }; };

// ---- 업무 등록 (CCMy register_work): 문서 폴더 + 하위 폴더, 표에 한 줄, (코드 폴더). 이미 있는 폴더 · 줄은 건드리지 않는다 ----
const abs = (root, rel) => path.join(root, ...rel.split('/'));
const cell = (s) => String(s || '').replace(/[|`\r\n]+/g, ' ').replace(/\s+/g, ' ').trim(); // 표 칸을 깨는 글자는 뺀다
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const okSub = (s) => s.length <= 40 && !s.startsWith('.') && !/[\\/:*?"<>|\x00-\x1f]/.test(s);

// 새 줄의 자리: 하위 건이면 부모 줄 (과 그 아래 이미 있는 하위 건들) 바로 뒤, 아니면 그 구분 표의 끝.
// 그 구분의 표가 없으면 새 표 (절이 없으면 절째로, 소스만 · 예외 절 앞에). → { text, line (1부터) }
function addRow(text, { cat, catTitle, parentDoc, row }) {
  const lines = String(text).split('\n'), rowAt = (l) => l.trim().startsWith('|');
  const docsOf = (l) => ticks(cellsOf(l.trim())[1] || '');
  let sec = null, secAt = -1, end = -1, parentAt = -1;
  lines.forEach((raw, i) => {
    const s = secOf(raw.trim()); if (s) { sec = s; if (s.key === cat && secAt < 0) secAt = i; return; }
    if (sec?.key !== cat || !rowAt(raw)) return;
    end = i;
    if (parentDoc && parentAt < 0 && docsOf(raw).includes(parentDoc)) parentAt = i;
  });
  let at = parentAt >= 0 ? parentAt : end;
  if (parentAt >= 0) while (rowAt(lines[at + 1] || '') && docsOf(lines[at + 1]).some((d) => d.startsWith(parentDoc + '/'))) at++;
  if (at >= 0) { lines.splice(at + 1, 0, row); return { text: lines.join('\n'), line: at + 2 }; }
  const table = ['| 건 | 문서 | 소스 | 비고 |', '|---|---|---|---|', row];
  if (secAt >= 0) { lines.splice(secAt + 1, 0, '', ...table); return { text: lines.join('\n'), line: secAt + 5 }; }
  let i = lines.findIndex((l) => { const s = secOf(l.trim()); return s && (s.key === 'source' || s.except); });
  if (i < 0) { if (lines[lines.length - 1] !== '') lines.push(''); i = lines.length; }
  lines.splice(i, 0, `## ${catTitle} (${cat})`, '', ...table, '');
  return { text: lines.join('\n'), line: i + 5 };
}

// 계획만 (아무것도 바꾸지 않음): 확인 카드가 보여 주고, 카드에서 고칠 때마다 다시 부른다. 막히면 { error }
async function plan(root, p = {}) {
  root = path.resolve(root);
  const { text, exists } = await source(root), create = !exists; // 없으면 확인 카드에서 워크스페이스 폴더 · WORKMAP.md 를 같이 만든다
  if (fs.existsSync(root) && !fs.statSync(root).isDirectory()) return { error: `${home(root)} 는 폴더가 아닙니다.` };
  const { items } = parse(text), name = cell(p.name), folder = String(p.folder || '').trim(), fail = (error) => ({ error });
  const parent = p.parent ? items.find((x) => x.name === nfc(p.parent).trim()) : null;
  if (!name) return fail('이름이 비었습니다.');
  const parents = items.filter((x) => x.docs.length).map((x) => ({ name: x.name, catTitle: x.catTitle })); // 카드의 「상위 건」 목록
  if (p.own) { // 개인 폴더: 업무가 아닌 일 :: 워크스페이스 바로 아래 폴더만, WORKMAP.md 는 건드리지 않는다
    if (!SLUG.test(folder) || ['biz', 'repos', 'sandbox'].includes(folder)) return fail('폴더 이름은 영문 소문자 · 숫자 · 하이픈으로 씁니다 (40자까지, biz · repos · sandbox 제외).');
    if (fs.existsSync(abs(root, folder))) return fail(`${folder} 폴더가 이미 있습니다. 다른 폴더 이름으로 주세요.`);
    return { root, own: true, create: false, rootMissing: !fs.existsSync(root), name, catTitle: '개인 폴더', parent: null, parents, folder, doc: folder, subs: [], code: null, row: '', info: [['이름', name], ['작업 폴더', home(abs(root, folder))]] };
  }
  if (items.some((x) => x.name === nfc(name))) return fail(`「${name}」 건이 이미 있습니다. 다른 이름으로 주세요.`);
  if (p.parent && !parent) return fail(`「${p.parent}」 건이 WORKMAP.md 에 없습니다.`);
  if (parent && !parent.docs.length) return fail(`「${parent.name}」 건에는 문서 폴더가 없어 그 아래에 둘 수 없습니다.`);
  const cat = parent ? parent.cat : p.category, catTitle = parent ? parent.catTitle : (CATS.find(([k]) => k === cat) || [])[1];
  if (!catTitle) return fail('구분은 customer · partner · product · internal 중 하나입니다.');
  if (!SLUG.test(folder)) return fail('폴더 이름은 영문 소문자 · 숫자 · 하이픈으로 씁니다 (40자까지).');
  const parentDoc = parent?.docs[0] || null, doc = parentDoc ? `${parentDoc}/${folder}` : `biz/${cat}/${folder}`;
  if (fs.existsSync(abs(root, doc))) return fail(`${doc} 폴더가 이미 있습니다. 다른 폴더 이름으로 주세요.`);
  const subs = [...new Set((p.subfolders || []).map((s) => nfc(s).trim().replace(/\/+$/, '')).filter(Boolean))];
  const bad = subs.find((s) => !okSub(s)); if (bad) return fail(`하위 폴더 이름 「${bad}」 은 쓸 수 없습니다.`);
  let code = null;
  if (p.code === 'local') {
    code = { kind: 'local', rel: `sandbox/${folder}` };
    if (fs.existsSync(abs(root, code.rel))) return fail(`${code.rel} 가 이미 있습니다. 다른 폴더 이름으로 주세요.`);
  } else if (p.code === 'clone') {
    const url = String(p.url || '').trim(), remote = normRemote(url);
    if (!/^(https?:\/\/|ssh:\/\/|git@)\S+$/.test(url) || !/^[\w.-]+(\/[\w.-]+)+$/.test(remote)) return fail('원격 저장소 주소 (https://… 또는 git@…) 가 필요합니다.');
    code = { kind: 'clone', rel: `repos/${remote}`, remote };
    if (fs.existsSync(abs(root, code.rel))) { // 규칙대로 이미 받아 둔 저장소면 그대로 쓴다
      if ((await origin(abs(root, code.rel))).toLowerCase() !== remote.toLowerCase()) return fail(`${code.rel} 에 그 저장소가 아닌 것이 있습니다.`);
      code.reuse = true;
    } else { const had = (await scan(root)).find((r) => r.loose && r.remote.toLowerCase() === remote.toLowerCase()); if (had) Object.assign(code, { rel: had.rel, reuse: true }); } // 규칙 전부터 다른 자리에 받아 둔 clone 도 그대로
  }
  const note = [cell(p.note), code?.kind === 'local' ? `코드 \`${code.rel}\` (원격 없음)` : ''].filter(Boolean).join(' · ');
  const row = `| ${name} | \`${doc}\` | ${code?.remote ? `\`${code.remote}\`` : '-'} | ${note} |`;
  const info = [['업무', `${name} (${catTitle}${parent ? ` › ${parent.name}` : ''})`], ['작업 폴더', home(abs(root, doc))], ...(subs.length ? [['하위 폴더', subs.join(' · ')]] : []), ...(code ? [['코드', home(abs(root, code.rel))]] : [])]; // 새 세션의 첫 지시에 붙는 줄들 (ccmy.js withInfo), 카드에도 그대로
  return { root, create, rootMissing: !fs.existsSync(root), name, cat, catTitle, parent: parent?.name || null, parents, parentDoc, folder, doc, subs, code, row, info, line: addRow(text, { cat, catTitle, parentDoc, row }).line };
}

const git = (args) => new Promise((resolve, reject) => require('child_process').execFile('git', args, { timeout: 600000, maxBuffer: 1 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
  (e, _o, se) => (e ? reject(new Error(String(se || e.message).trim().split('\n').pop().replace(/\/\/[^@\s/]+@/g, '//'))) : resolve()))); // 주소에 박힌 토큰은 메시지에 남기지 않음
async function register(root, p) {
  const pl = await plan(root, p); if (pl.error) throw new Error(pl.error);
  if (pl.own) { const docDir = abs(pl.root, pl.doc); await fsp.mkdir(pl.root, { recursive: true }); await fsp.mkdir(docDir); return { ...pl, docDir, codeDir: null, problems: [] }; }
  if (pl.code && !pl.code.reuse) { // 코드부터: clone 이 실패하면 아무것도 남지 않는다
    const dir = abs(pl.root, pl.code.rel);
    await fsp.mkdir(path.dirname(dir), { recursive: true });
    if (pl.code.kind === 'clone') await git(['clone', '-q', '--', String(p.url).trim(), dir]).catch((e) => { throw new Error(`clone 실패 :: ${e.message}`); });
    else { await fsp.mkdir(dir); await git(['init', '-q', dir]); }
  }
  // 파일이 없었으면 지금 만든다 — 새 문서 폴더보다 먼저 (그 폴더가 「이미 있던 biz 폴더」로 한 번 더 들어가지 않게). 그 사이 생겼으면 그 파일에 더한다
  if (pl.create) { await fsp.mkdir(pl.root, { recursive: true }); await fsp.writeFile(path.join(pl.root, FILE), template(pl.root, await seedRows(pl.root)), { flag: 'wx' }).catch((e) => { if (e.code !== 'EEXIST') throw e; }); }
  const docDir = abs(pl.root, pl.doc);
  await fsp.mkdir(path.dirname(docDir), { recursive: true });
  await fsp.mkdir(docDir); // 그 사이 생겼으면 EEXIST 로 멈춤
  for (const s of pl.subs) await fsp.mkdir(path.join(docDir, s));
  const file = path.join(pl.root, FILE), r = addRow(await fsp.readFile(file, 'utf8'), pl); // 계획 뒤에 바뀐 파일이어도 지금 내용에 더한다
  await fsp.writeFile(file, r.text);
  const mine = (x) => x.item === pl.name || x.path === pl.doc || x.path.startsWith(pl.doc + '/') || x.path === pl.code?.rel;
  return { ...pl, line: r.line, docDir, codeDir: pl.code ? abs(pl.root, pl.code.rel) : null, problems: (await read(pl.root)).problems.filter(mine) };
}

// ---- 업무 건 지우기 (화면의 「삭제」 · CCMy discard_session): 아직 일을 시작하지 않은 건만 ----
// 시작 안 함 = 그 건의 문서 폴더 · sandbox 코드 폴더에 파일이 하나도 없음 (빈 하위 폴더 · 커밋 없는 git init 은 등록이 만든 것). → null | 처음 찾은 파일
function firstFile(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.name === '.DS_Store') continue;
    if (e.name === '.git' && e.isDirectory()) { let refs = 1; try { refs = fs.readdirSync(path.join(f, 'refs', 'heads')).length + (fs.existsSync(path.join(f, 'packed-refs')) ? 1 : 0); } catch { /* not a repo we know */ } if (refs) return f; continue; }
    if (!e.isDirectory()) return f;
    const r = firstFile(f); if (r) return r;
  }
  return null;
}
// 세션이 없는지는 부르는 쪽이 본다 (화면 :: 그 건의 세션 0 · CCMy :: 지울 그 세션 하나뿐). 받아 둔 clone 은 두고 줄만 뺀다
// → { error } | { root, name, dirs (지울 빈 폴더), lines (확인에 보일 것) }
async function unplan(root, name) {
  root = path.resolve(root);
  const all = (await items(root)).items, it = all.find((x) => x.name === nfc(String(name || '')).trim());
  if (!it) return { error: `「${name}」 건이 WORKMAP.md 에 없습니다.` };
  const kids = all.filter((x) => x !== it && x.docs.some((d) => it.docs.some((p) => d.startsWith(p + '/'))));
  if (kids.length) return { error: `「${it.name}」 아래에 하위 건이 있어 지우지 않습니다 (${kids.map((k) => k.name).join(', ')}). 하위 건부터 지웁니다.` };
  const dirs = [], lines = [];
  for (const [what, rel] of [...it.docs.map((r) => ['문서 폴더', r]), ...[...it.note.matchAll(/`(sandbox\/[^`]+)`/g)].map((m) => ['코드 폴더', m[1]])]) {
    const d = path.resolve(abs(root, rel));
    if (!d.startsWith(root + path.sep) || rel.split('/').includes('..')) return { error: `${rel} 는 워크스페이스 안의 폴더가 아니라 지우지 않습니다.` };
    if (!fs.existsSync(d)) continue;
    const f = firstFile(d);
    if (f) return { error: `이미 작업한 흔적이 있어 지우지 않습니다 (${path.relative(root, f).split(path.sep).join('/')}). 지우려면 폴더를 직접 지우고 WORKMAP.md 의 줄을 뺍니다.` };
    dirs.push(d); lines.push(`${what} :: ${rel} — 비어 있어 지웁니다`);
  }
  lines.push(`WORKMAP.md :: 「${it.name}」 줄을 뺍니다`);
  if (it.sources.length) lines.push(`저장소 :: ${it.sources.join(', ')} — 받아 둔 clone 은 그대로 둡니다`);
  return { root, name: it.name, dirs, lines };
}
// unplan 대로 지운다 — 그 사이 파일이 생긴 폴더는 두고, 그러면 줄도 둔다 (남은 폴더를 가리키게). → 한 일 (문장들)
async function unregister(pl) {
  const said = [];
  for (const d of pl.dirs) { if (fs.existsSync(d) && firstFile(d)) { said.push(`${home(d)} 는 그 사이 파일이 생겨 두었습니다`); continue; } await fsp.rm(d, { recursive: true, force: true }); said.push(`${home(d)} 지움`); }
  if (said.some((s) => s.endsWith('두었습니다'))) return [...said, 'WORKMAP.md 의 줄은 두었습니다'];
  const file = path.join(pl.root, FILE), text = await fsp.readFile(file, 'utf8'), it = parse(text).items.find((x) => x.name === pl.name); // 확인 뒤 바뀐 파일이어도 지금 내용에서
  if (it) { const lines = text.split('\n'); lines.splice(it.line - 1, 1); await fsp.writeFile(file, lines.join('\n')); said.push(`WORKMAP.md 의 「${pl.name}」 줄 뺌`); }
  return said;
}

module.exports = { read, create, items, parse, normRemote, template, plan, register, addRow, firstFile, unplan, unregister, FILE, SLUG };
