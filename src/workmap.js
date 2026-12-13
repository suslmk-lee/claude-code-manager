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

function parse(text) {
  const items = [], exceptions = [];
  let sec = null;
  for (const [i, raw] of String(text).split(/\r?\n/).entries()) {
    const line = raw.trim(), h = /^##\s+(.+)$/.exec(line);
    if (h) {
      const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(h[1].trim()), title = (m ? m[1] : h[1]).trim();
      sec = { title, key: m && /^[a-z]+$/i.test(m[2]) ? m[2].toLowerCase() : /소스만/.test(title) ? 'source' : title, except: /^예외/.test(title) };
      continue;
    }
    if (!sec) continue;
    if (sec.except) { const m = /^[-*]\s+`([^`]+)`\s*(?:::\s*(.*))?$/.exec(line); if (m) exceptions.push({ path: clean(m[1]), why: (m[2] || '').trim() }); continue; }
    if (!line.startsWith('|')) continue;
    const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (cells.length < 3 || cells[0] === '건' || cells.every((c) => /^:?-+:?$/.test(c))) continue; // 머리줄 · 구분줄
    const [name, doc, src, ...rest] = cells;
    items.push({ cat: sec.key, catTitle: sec.title, name: nfc(name), docs: ticks(doc), sources: ticks(src), note: rest.join(' | ').trim(), line: i + 1 });
  }
  return { items, exceptions };
}

const dirs = async (d) => (await fsp.readdir(d, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
async function findRepos(dir) { // .git (폴더든 파일이든) 이 있으면 그 아래로는 안 내려감 (중첩 clone 무시)
  const out = [];
  const walk = async (d) => {
    const ents = await fsp.readdir(d, { withFileTypes: true }).catch(() => []);
    if (ents.some((e) => e.name === '.git')) { out.push(d); return; }
    await Promise.all(ents.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)).map((e) => walk(path.join(d, e.name))));
  };
  await walk(dir);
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
    const p = `repos/${r.rel}`;
    if (exc.has(p)) continue;
    if (!r.remote) { out.push({ kind: 'noRemote', path: p }); continue; }
    if (low(r.remote) !== low(r.rel)) out.push({ kind: 'pathMismatch', path: p, remote: r.remote });
    if (!srcs.some((s) => (s.endsWith('/*') ? low(r.remote).startsWith(low(s.slice(0, -1))) : low(s) === low(r.remote)))) out.push({ kind: 'unmappedSource', path: p, remote: r.remote });
  }
  const have = new Set(repos.map((r) => low(r.rel)));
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
  const repos = await Promise.all((await findRepos(path.join(root, 'repos'))).map(async (p) => ({ path: p, rel: nfc(path.relative(path.join(root, 'repos'), p).split(path.sep).join('/')), remote: await origin(p) })));
  const problems = await check(root, parsed, repos);
  const low = (s) => s.toLowerCase();
  const items = parsed.items.map((x) => ({
    ...x,
    docDirs: x.docs.map((d) => path.join(root, ...d.split('/'))),
    srcDirs: x.sources.map((s) => path.join(root, 'repos', ...s.replace(/\/\*$/, '').split('/'))), // 그룹/* 은 그 그룹 폴더 (여러 저장소 = 상위 그룹 폴더에서 시작)
    repos: repos.filter((r) => x.sources.some((s) => { const k = low(r.remote || r.rel); return s.endsWith('/*') ? k.startsWith(low(s.slice(0, -1))) : k === low(s); })).map((r) => ({ path: r.path, rel: r.rel })),
    problems: problems.filter((p) => p.item === x.name),
  }));
  return { root, file, exists: true, items, exceptions: parsed.exceptions, problems, repoCount: repos.length };
}

async function create(root) {
  root = path.resolve(root);
  const file = path.join(root, FILE);
  await fsp.writeFile(file, template(root, await seedRows(root)), { flag: 'wx' }); // wx: 그 사이 누가 만들었으면 덮어쓰지 않고 실패
  return read(root);
}

module.exports = { read, create, parse, normRemote, template, FILE };
