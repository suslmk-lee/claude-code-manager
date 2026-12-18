'use strict';
// 스킬 보관함 (12/18, 실험 기능 'skills') :: 저장소가 없는 스킬의 원본을 사용자의 git 저장소 (비공개, 예: github.com/<나>/ccm-skills)
// 에 둔다. <userData>/skills 에 clone 해 두고 올릴 때마다 커밋 · 푸시 — 스킬마다 맨 위 폴더 하나, 지난 판은 git 기록에.
// 다른 PC 의 CCM 도 같은 저장소를 잇는다. 스킬 자리를 읽고 쓰는 것은 skills.js (원격 PC 는 그 PC 의 host.js 로) · CCMy 가 부른다
// pcs :: [{ name: '' (이 PC) | 원격 PC 이름, call(fn, ...args) }] · fn :: scan · read · write · remove (skills.js)
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const data = require('./data');
const skills = require('./skills');

let DIR = null, CFG = null, synced = 0;
function init(dir) { DIR = path.join(dir, 'skills'); CFG = path.join(dir, 'skills.json'); }
const repoUrl = () => { try { return JSON.parse(fs.readFileSync(CFG, 'utf8')).url || null; } catch { return null; } };
const save = (url) => { fs.mkdirSync(path.dirname(CFG), { recursive: true }); fs.writeFileSync(CFG, JSON.stringify({ url })); };
const URL_RE = /^(?:https:\/\/[\w.-]+(?::\d+)?\/[\w.~-]+\/[\w.~-]+|git@[\w.-]+:[\w.~-]+\/[\w.~-]+|file:\/\/\/\S+)$/;
const cleanUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
const shortRepo = (u) => String(u).replace(/^(?:https:\/\/|git@)[^/:]+[/:]/, ''); // github.com/<계정>/<이름> → <계정>/<이름> (.git 은 사용자가 쓴 그대로)
const KIND_SAY = { ccm: 'CCM 스킬', link: '링크', repo: '저장소 있음' };

const git = (args, cwd = DIR) => new Promise((resolve, reject) => execFile('git', args, { cwd, timeout: 90000, maxBuffer: 8 << 20, env: { ...data.env(), GIT_TERMINAL_PROMPT: '0' } },
  (e, so, se) => (e ? reject(new Error(String(se || e.message).trim().split('\n').filter(Boolean).slice(-2).join(' ') || 'git 실패')) : resolve(String(so).trim()))));

async function connect(url) {
  url = cleanUrl(url);
  if (!URL_RE.test(url)) throw new Error('git 저장소 주소가 아닙니다 (https://github.com/<계정>/<이름> 또는 git@github.com:<계정>/<이름>)');
  if (fs.existsSync(DIR)) {
    if ((await git(['remote', 'get-url', 'origin']).catch(() => '')) === url) { save(url); return sync(true); }
    fs.renameSync(DIR, `${DIR}-${Date.now()}`); // 앞의 보관함 :: 안 올린 커밋이 있을 수 있어 지우지 않고 옆으로
  }
  fs.mkdirSync(path.dirname(DIR), { recursive: true });
  await git(['clone', '-q', url, DIR], path.dirname(DIR));
  save(url); synced = Date.now();
  return true;
}
async function sync(force) { // 다른 PC 가 올린 것을 받는다 (30초에 한 번, force 면 바로)
  const url = repoUrl(); if (!url) return false;
  if (!fs.existsSync(path.join(DIR, '.git'))) return connect(url);
  if (!force && Date.now() - synced < 30000) return true;
  await git(['fetch', '-q', 'origin']);
  const refs = (await git(['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'])).split('\n').filter((r) => r.startsWith('origin/') && r !== 'origin/HEAD');
  if (!(await git(['rev-parse', '-q', '--verify', 'HEAD']).catch(() => ''))) { // 빈 저장소로 받았고 그 뒤 다른 PC 가 처음 올림
    const up = refs.find((r) => r === 'origin/main') || refs[0];
    if (up) await git(['checkout', '-q', '-B', up.slice(7), up]);
  } else {
    const up = `origin/${await git(['symbolic-ref', '--short', 'HEAD'])}`;
    if (refs.includes(up)) await git(['rebase', '-q', up]).catch(async (e) => { await git(['rebase', '--abort']).catch(() => {}); throw new Error(`보관함을 맞추지 못했습니다: ${e.message}`); });
  }
  synced = Date.now();
  return true;
}
function entries() { // 보관함의 스킬 [{ name, hash, desc }]
  let names = []; try { names = fs.readdirSync(DIR).filter((n) => skills.NAME.test(n) && fs.existsSync(path.join(DIR, n, 'SKILL.md'))); } catch { return []; }
  return names.map((n) => ({ name: n, hash: skills.hash(skills.files(path.join(DIR, n))), desc: skills.desc(path.join(DIR, n)) }));
}
const push = async () => { try { await git(['push', '-q', '-u', 'origin', 'HEAD']); } catch { await sync(true); await git(['push', '-q', '-u', 'origin', 'HEAD']); } }; // 다른 PC 가 먼저 올렸으면 맞추고 한 번 더
async function put(name, fl, msg) {
  await sync(true);
  skills.writeDir(path.join(DIR, name), fl);
  await git(['add', '-A', '--', name]);
  if (!(await git(['status', '--porcelain', '--', name]))) return false;
  await git(['commit', '-q', '-m', msg, '--', name]);
  await push();
  return true;
}

const where = (pc, id) => (pc ? `@${pc}:${id}` : id);
const parseWhere = (w) => { const m = /^(?:@([^:]+):)?([\w./-]+)$/.exec(String(w || '').trim()); return m ? { pc: m[1] || '', id: m[2] } : null; };

// list_skills :: 스킬마다 보관함에 있는지와 자리마다의 상태 (없는 자리는 at 에 빠짐 = 설치 안 됨)
async function overview(pcs) {
  const errors = [], url = repoUrl();
  if (url) try { await sync(); } catch (e) { errors.push(`보관함 :: ${e.message}`); }
  const kept = url ? entries() : [], at = [];
  for (const pc of pcs) try { for (const p of await pc.call('scan')) at.push({ ...p, pc: pc.name }); } catch (e) { errors.push(`${pc.name} :: ${e.message}`); }
  const state = (s, k) => (s.kind !== 'plain' ? KIND_SAY[s.kind] : s.error || (!k ? '원본 없음' : s.hash === k.hash ? '보관본과 같음' : '바뀜'));
  const names = [...new Set([...kept.map((s) => s.name), ...at.flatMap((p) => p.skills.map((s) => s.name))])].sort();
  return {
    store: url ? { repo: shortRepo(url), skills: kept.length } : null,
    places: at.map((p) => ({ where: where(p.pc, p.id), label: `${p.pc || '이 PC'} ${p.label}`, dir: p.dir })),
    skills: names.map((name) => {
      const k = kept.find((s) => s.name === name), here = at.map((p) => [p, p.skills.find((s) => s.name === name)]).filter(([, s]) => s);
      return { name, desc: k?.desc || here[0]?.[1].desc || '', kept: !!k, at: here.map(([p, s]) => ({ where: where(p.pc, p.id), state: state(s, k) })) };
    }),
    ...(errors.length ? { errors } : {}),
  };
}

// 확인 카드 전에 :: 할 수 없는 일은 { error } (카드 없이 CCMy 에게), 할 수 있으면 { name, text (카드), run (확인되면 그대로 실행) }
async function plan(act, inp, pcs) {
  if (act === 'store') {
    const url = cleanUrl(inp.url);
    if (!URL_RE.test(url)) return { error: 'git 저장소 주소가 아닙니다 (https://github.com/<계정>/<이름> 또는 git@github.com:<계정>/<이름>)' };
    const old = repoUrl();
    return { name: shortRepo(url), text: `${url}\n\n이 PC 의 CCM 이 받아 두고, 스킬을 올릴 때마다 커밋 · 푸시합니다. 비공개 저장소여야 합니다.${old && old !== url ? `\n지금 잇고 있는 ${shortRepo(old)} 대신입니다 (받아 둔 것은 옆으로 옮겨 둠).` : ''}`, run: { act, url } };
  }
  const url = repoUrl();
  if (!url) return { error: '스킬 보관함이 아직 없습니다. 사용자에게 비공개 git 저장소 주소를 받아 skill_store 를 먼저 부르세요.' };
  try { await sync(true); } catch (e) { return { error: e.message }; }
  const name = String(inp.name || '');
  if (!skills.NAME.test(name)) return { error: `스킬 이름이 아닙니다: ${name}` };
  const w = parseWhere(act === 'install' ? inp.to : inp.from);
  const pc = w && pcs.find((x) => x.name === w.pc);
  if (!pc) return { error: w ? `연결된 PC 가 아닙니다: ${w.pc}` : '자리는 list_skills 의 where 그대로 주세요' };
  let p; try { p = (await pc.call('scan')).find((x) => x.id === w.id); } catch (e) { return { error: `${w.pc} :: ${e.message}` }; }
  if (!p) return { error: `그 PC 에 그런 자리가 없습니다: ${w.id}` };
  const cur = p.skills.find((s) => s.name === name) || null, k = entries().find((s) => s.name === name) || null;
  const label = `${w.pc || '이 PC'} ${p.label}`, at = `${p.dir}/${name}`, run = { act, name, pc: w.pc, id: w.id, expect: cur?.hash || null };
  if (cur && cur.kind !== 'plain') return { error: `${label} 의 ${name} 은 ${KIND_SAY[cur.kind]} 이라 손대지 않습니다` };
  if (cur?.error) return { error: cur.error };
  if (act === 'keep') {
    if (!cur) return { error: `${label} 에 ${name} 이 없습니다` };
    if (k?.hash === cur.hash) return { error: `${label} 의 ${name} 은 이미 보관본과 같습니다` };
    return { name, text: `${label} 의 것 (${at}) 을 보관함 ${shortRepo(url)} 에 ${k ? '새 판으로 ' : ''}올립니다 — 커밋하고 푸시합니다.${k ? '\n지난 판은 git 기록에 남습니다.' : ''}`, run };
  }
  if (act === 'install') {
    if (!k) return { error: `보관함에 ${name} 이 없습니다. 먼저 keep_skill 로 올리세요` };
    if (cur?.hash === k.hash) return { error: `${label} 의 ${name} 은 이미 보관본과 같습니다` };
    if (cur && !inp.force) return { error: `${label} 의 ${name} 이 보관본과 다릅니다 (바뀜). 덮으면 그 내용이 사라집니다 — 살리려면 keep_skill 로 먼저 올리고, 사용자가 버리라고 했을 때만 force` };
    return { name, text: `보관함의 ${name} 을 ${label} (${at}) 에 ${cur ? '덮어 ' : ''}설치합니다.${cur ? '\n지금 그 자리의 것은 보관본과 달라 그 내용은 사라집니다.' : ''}`, run: { ...run, kept: k.hash } };
  }
  if (act === 'remove') {
    if (!cur) return { error: `${label} 에 ${name} 이 없습니다` };
    const safe = k?.hash === cur.hash;
    if (!safe && !inp.force) return { error: `${label} 의 ${name} 과 같은 내용이 보관함에 없어 빼면 사라집니다 — keep_skill 로 먼저 올리고, 사용자가 버리라고 했을 때만 force` };
    return { name, text: `${label} 에서 ${name} (${at}) 을 뺍니다.${safe ? '\n보관함에 같은 내용이 있어 언제든 다시 설치할 수 있습니다.' : '\n보관함에 이 내용이 없어 사라집니다.'}`, run };
  }
  return { error: `모르는 일: ${act}` };
}

async function run(r, pcs) { // 확인된 plan().run 을 그대로 · 그 사이 바뀌었으면 (expect · kept 가 다르면) 하지 않는다
  if (r.act === 'store') { await connect(r.url); return `스킬 보관함을 ${shortRepo(r.url)} 로 이었습니다 (보관된 스킬 ${entries().length}개).`; }
  const pc = pcs.find((x) => x.name === r.pc), at = `${r.pc || '이 PC'} ${r.id}`;
  if (!pc) throw new Error(`연결된 PC 가 아닙니다: ${r.pc}`);
  if (r.act === 'keep') {
    const fl = skills.unpack(await pc.call('read', r.id, r.name));
    if (skills.hash(fl) !== r.expect) throw new Error('확인한 뒤에 바뀌었습니다. 목록을 다시 읽으세요');
    await put(r.name, fl, `${r.name}: ${at} 에서 올림`);
    return `보관함에 올렸습니다 (${r.name} · 커밋 · 푸시).`;
  }
  if (r.act === 'install') {
    await sync(true);
    const fl = skills.files(path.join(DIR, r.name));
    if (skills.hash(fl) !== r.kept) throw new Error('보관함의 내용이 확인한 뒤에 바뀌었습니다 (다른 PC 가 올림). 목록을 다시 읽으세요');
    await pc.call('write', r.id, r.name, skills.pack(fl), r.expect);
    return `${at} 에 ${r.name} 을 설치했습니다. 이미 열린 세션은 새로 열어야 읽습니다.`;
  }
  if (r.act === 'remove') { await pc.call('remove', r.id, r.name, r.expect); return `${at} 에서 ${r.name} 을 뺐습니다.`; }
  throw new Error(`모르는 일: ${r.act}`);
}

module.exports = { init, repoUrl, connect, sync, entries, put, overview, plan, run };
