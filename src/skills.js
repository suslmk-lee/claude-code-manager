'use strict';
// 스킬 자리 (12/18) :: 이 PC 에서 스킬이 깔리는 곳 (Claude 프로필마다 · Codex · agy) 을 읽고 쓴다. 이 PC 의 CCM (skillstore.js) 과
// 원격 PC 의 host.js 가 같이 쓴다. 쓰고 지우는 것은 사용자의 스킬 (plain :: 링크 · git 저장소 안 · CCM 스킬이 아닌 폴더) 만,
// 그리고 expect (확인 카드를 띄울 때 본 내용의 hash) 가 지금과 같을 때만 — 카드와 실행 사이에 세션이 고친 것을 덮지 않는다
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const data = require('./data');
const ccmsend = require('./ccmsend');

const CCM = new Set(['ccm-send', 'ccm-show', 'ccm-browser', 'ccm-send-dev']); // CCM 이 깔고 지움
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX = 4 << 20; // 이보다 큰 폴더는 스킬로 보지 않는다
const KIND = { ccm: 'CCM 이 관리하는 스킬', link: '링크', repo: 'git 저장소 안의 스킬', plain: '' };

// [{ id, label, dir }] · id :: claude (기본 프로필) · claude/<프로필> · codex · agy (그 CLI 의 설정 폴더가 있을 때만)
function places() {
  const out = data.profiles().map((p) => ({ id: p.id === 'default' ? 'claude' : `claude/${p.id}`, label: p.id === 'default' ? 'Claude' : `Claude · ${p.name}`, dir: path.join(p.dir, 'skills') }));
  if (fs.existsSync(path.dirname(ccmsend.CODEX_SKILLS()))) out.push({ id: 'codex', label: 'Codex', dir: ccmsend.CODEX_SKILLS() });
  if (fs.existsSync(ccmsend.AGY_CONFIG())) out.push({ id: 'agy', label: 'agy', dir: path.join(ccmsend.AGY_CONFIG(), 'skills') });
  return out;
}
function placeOf(id, name, ps) {
  if (!NAME.test(String(name))) throw new Error(`스킬 이름이 아닙니다: ${name}`);
  const p = (ps || places()).find((x) => x.id === id);
  if (!p) throw new Error(`이 PC 에 그런 자리가 없습니다: ${id}`);
  return p;
}

// [{ rel, buf, x }] 이름순 · .git · .DS_Store · 안의 링크는 뺀다 · x :: 실행 비트 (git 이 지키는 것은 이것뿐)
function files(dir) {
  const out = []; let size = 0;
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name === '.git' || e.name === '.DS_Store' || e.isSymbolicLink()) continue;
      const f = path.join(d, e.name), r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(f, r);
      else if (e.isFile()) {
        const buf = fs.readFileSync(f); size += buf.length;
        if (size > MAX) throw new Error(`스킬 폴더가 ${MAX >> 20}MB 를 넘습니다`);
        out.push({ rel: r, buf, x: !!(fs.statSync(f).mode & 0o100) });
      }
    }
  };
  walk(dir, '');
  return out;
}
const hash = (fl) => { const h = crypto.createHash('sha1'); for (const f of fl) h.update(`${f.rel}\0${f.x ? 'x' : '-'}\0`).update(f.buf).update('\0'); return h.digest('hex').slice(0, 12); };
const pack = (fl) => fl.map((f) => ({ rel: f.rel, b64: f.buf.toString('base64'), x: f.x })); // 다른 PC 로 (JSON 한 줄)
const unpack = (fl) => (Array.isArray(fl) ? fl : []).map((f) => ({ rel: String(f?.rel ?? ''), buf: Buffer.from(String(f?.b64 ?? ''), 'base64'), x: !!f?.x }));

function desc(dir) { // SKILL.md 머리의 description (여러 줄 > | 도)
  let t; try { t = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'); } catch { return ''; }
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(t)?.[1] || '', m = /^description:[ \t]*(.*)$/m.exec(fm);
  if (!m) return '';
  let v = m[1].trim();
  if (/^[>|][-+]?$/.test(v)) { const more = []; for (const l of fm.slice(m.index + m[0].length).split(/\r?\n/).slice(1)) { if (!/^\s/.test(l)) break; more.push(l.trim()); } v = more.join(' '); }
  return v.replace(/^(["'])(.*)\1$/, '$2').slice(0, 200);
}
function inRepo(dir) { // 그 폴더나 위 (홈 폴더 아래까지) 에 .git
  const stop = os.homedir();
  for (let d = dir; d !== stop && d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, '.git'))) return true;
  return false;
}
function look(p, name) { // → null (스킬 아님) | { name, kind, desc, hash? }
  const full = path.join(p.dir, name);
  let st, real; try { st = fs.lstatSync(full); real = fs.realpathSync(full); } catch { return null; }
  if (!fs.existsSync(path.join(real, 'SKILL.md'))) return null;
  const kind = CCM.has(name) ? 'ccm' : st.isSymbolicLink() ? 'link' : inRepo(real) ? 'repo' : 'plain';
  const r = { name, kind, desc: desc(real) };
  if (kind === 'plain') try { r.hash = hash(files(real)); } catch (e) { r.error = e.message; }
  return r;
}
const tilde = (p) => (p.startsWith(os.homedir() + path.sep) ? '~' + p.slice(os.homedir().length) : p);
function scan(ps) {
  return (ps || places()).map((p) => {
    let names = []; try { names = fs.readdirSync(p.dir).filter((n) => NAME.test(n)); } catch { /* 아직 없음 */ }
    return { id: p.id, label: p.label, dir: tilde(p.dir), skills: names.map((n) => look(p, n)).filter(Boolean) };
  });
}

// target 폴더를 fl 로 통째로 바꾼다 (옆에 다 쓴 뒤 이름만 바꿈). 경로는 다른 PC 에서 온 것일 수 있어 폴더 밖으로 못 나가게
function writeDir(target, fl) {
  if (!fl.length || !fl.some((f) => f.rel === 'SKILL.md')) throw new Error('SKILL.md 가 없습니다');
  for (const f of fl) if (!f.rel || f.rel.length > 300 || path.isAbsolute(f.rel) || f.rel.split(/[\\/]/).some((s) => !s || s === '.' || s === '..' || s === '.git')) throw new Error(`받을 수 없는 경로: ${f.rel}`);
  const dir = path.dirname(target), base = path.basename(target), tmp = path.join(dir, `.${base}.ccm-new-${process.pid}`), old = path.join(dir, `.${base}.ccm-old-${process.pid}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    for (const f of fl) { const o = path.join(tmp, f.rel); fs.mkdirSync(path.dirname(o), { recursive: true }); fs.writeFileSync(o, f.buf, { mode: f.x ? 0o755 : 0o644 }); }
    const had = fs.existsSync(target);
    if (had) fs.renameSync(target, old);
    fs.renameSync(tmp, target);
    if (had) fs.rmSync(old, { recursive: true, force: true });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
function guard(p, name, expect) { // 지금 그 자리의 것이 카드에서 본 것과 같은지 · → 지금 것 (없으면 null)
  const cur = look(p, name);
  if (!cur && fs.existsSync(path.join(p.dir, name))) throw new Error(`${p.label} 에 ${name} 이라는 스킬 아닌 것이 있습니다`);
  if (cur && cur.kind !== 'plain') throw new Error(`${p.label} 의 ${name} 은 ${KIND[cur.kind]} 이라 손대지 않습니다`);
  if ((cur?.hash || null) !== (expect || null)) throw new Error(`${p.label} 의 ${name} 이 확인한 뒤에 바뀌었습니다. 목록을 다시 읽으세요`);
  return cur;
}
const read = (id, name, ps) => { const p = placeOf(id, name, ps), cur = look(p, name); if (cur?.kind !== 'plain') throw new Error(`${p.label} 에 올릴 수 있는 ${name} 이 없습니다`); return pack(files(path.join(p.dir, name))); };
const write = (id, name, fl, expect, ps) => { const p = placeOf(id, name, ps); guard(p, name, expect); writeDir(path.join(p.dir, name), unpack(fl)); return true; };
const remove = (id, name, expect, ps) => { const p = placeOf(id, name, ps); if (!guard(p, name, expect)) throw new Error(`${p.label} 에 ${name} 이 없습니다`); fs.rmSync(path.join(p.dir, name), { recursive: true, force: true }); return true; };

module.exports = { NAME, KIND, places, scan, look, files, hash, pack, unpack, desc, writeDir, read, write, remove };
