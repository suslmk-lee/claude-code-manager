'use strict';
// 브라우저 계정 (12/7) :: 사이트(origin)별 · 권한별 ID/PW. 비밀번호는 safeStorage (macOS 키체인 · Windows DPAPI 의 키) 로 암호화해 이 PC 에만 둔다.
// Claude 에게는 라벨만 보이고 입력은 앱이 페이지에 직접 넣는다 (browserctl login). 비밀번호가 화면으로 나오는 길은 설정의 「보기」(Touch ID) 하나
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safeStorage } = require('electron');

let file = null, logFile = null;
const ADMIN = /관리자|어드민|admin|root|super|운영|master|owner/i; // 이런 라벨은 기본이 「매번 묻기」
function init(dir) { file = path.join(dir, 'browser-accounts.json'); logFile = path.join(dir, 'browser-accounts.log'); }
const load = () => { try { const a = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; } };
const store = (a) => { fs.writeFileSync(file, JSON.stringify(a, null, 1), { mode: 0o600 }); fs.chmodSync(file, 0o600); };
const enc = (s) => safeStorage.encryptString(String(s)).toString('base64');
const dec = (s) => safeStorage.decryptString(Buffer.from(s, 'base64'));

// the one key an account is bound to: scheme + host + port. https only (http for this machine), so a look-alike or plain-http page never matches
function originOf(u) {
  let x; try { x = new URL(String(u)); } catch { throw new Error('주소가 올바르지 않습니다'); }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname);
  if (x.protocol !== 'https:' && !(x.protocol === 'http:' && local)) throw new Error('https 사이트만 됩니다 (http 는 localhost 만)');
  return x.origin;
}
// the label and the role are what a session (Claude) sees: a password typed there (the save bar's empty box beside the ID read
// as the password box, 12/17) would land in its transcript. Refused on save; one already saved is flagged and kept from sessions
const leaks = (text, pw) => !!(pw && text && (pw.length >= 4 ? String(text).includes(pw) : String(text) === pw));
const pwOf = (a) => { try { return dec(a.pw); } catch { return ''; } };
const leakIn = (a) => { const pw = pwOf(a); return ['label', 'role'].filter((k) => leaks(a[k], pw)); }; // which of the two hold it: settings shows dots there
const suspect = (a) => leakIn(a).length > 0;
// what the settings page and the session commands get: never the password. sites :: other origins whose login goes through
// this one (SSO: the service sends you to this origin's form). last :: the last login's outcome (login records it)
const view = (a) => ({ id: a.id, origin: a.origin, label: a.label, role: a.role || '', note: a.note || '', user: a.user, policy: a.policy,
  sites: a.sites || [], showId: !!a.showId, last: a.last || null, lastUsed: a.lastUsed || null, suspect: suspect(a), leak: leakIn(a) });
const list = (origin) => load().filter((a) => !origin || a.origin === origin).map(view);
// accounts that sign in elsewhere for this origin (its login goes to their origin): shown, never typed here
const via = (origin) => load().filter((a) => a.origin !== origin && (a.sites || []).includes(origin)).map(view);
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function save({ id, url, label, user, pw, policy, role, note, sites, showId }) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('이 PC 에서 암호화 저장소를 쓸 수 없어 저장하지 않습니다');
  const all = load(), old = id && all.find((a) => a.id === id);
  if (id && !old) throw new Error('없는 계정입니다');
  const origin = old ? old.origin : originOf(url);
  user = String(user ?? old?.user ?? '').trim();
  role = role === undefined ? old?.role || '' : clip(role, 40);
  // no label: "계정 N" — before, the ID, which put it in front of every session
  label = clip(label ?? old?.label, 40) || (() => { for (let n = 1; ; n++) if (!all.some((a) => a !== old && a.origin === origin && a.label === `계정 ${n}`)) return `계정 ${n}`; })();
  if (!user) throw new Error('ID 가 필요합니다');
  if (!old && !pw) throw new Error('비밀번호가 필요합니다');
  const secret = pw || (old ? pwOf(old) : '');
  if (leaks(label, secret)) throw new Error('라벨에 비밀번호가 들어 있습니다. 라벨은 세션(AI)에게 보이는 이름이라 역할 · 이름만 적어 주세요');
  if (leaks(role, secret)) throw new Error('역할에 비밀번호가 들어 있습니다. 역할은 세션(AI)에게 보입니다');
  if (all.some((a) => a !== old && a.origin === origin && a.label === label)) throw new Error(`이 사이트에 "${label}" 계정이 이미 있습니다. 라벨을 다르게 하세요`);
  if (sites !== undefined) sites = [...new Set((Array.isArray(sites) ? sites : String(sites).split(/[\s,]+/)).filter(Boolean).map((u) => originOf(/^https?:\/\//i.test(u) ? u : `https://${u}`)))].filter((o) => o !== origin).slice(0, 10);
  const a = old || { id: crypto.randomUUID(), origin, created: Date.now() };
  Object.assign(a, { label, user, role, policy: policy === 'ask' || policy === 'auto' ? policy : old?.policy || (ADMIN.test(`${label} ${role}`) ? 'ask' : 'auto') });
  if (note !== undefined) a.note = clip(note, 200);
  if (sites !== undefined) a.sites = sites;
  if (showId !== undefined) a.showId = !!showId;
  if (pw) { a.pw = enc(pw); delete a.last; } // a new password: the last outcome no longer says anything
  if (!old) all.push(a);
  store(all);
  return view(a);
}
// the last login's outcome on the account (login): ok · rejected (its form still there) · failed (never submitted) · declined (the user said no)
function result(id, outcome) { const all = load(), a = all.find((x) => x.id === id); if (a) { a.last = { t: Date.now(), result: outcome }; store(all); } }
function remove(id) { store(load().filter((a) => a.id !== id)); }
function secret(id) { const a = load().find((x) => x.id === id); if (!a) throw new Error('없는 계정입니다'); return { user: a.user, pw: dec(a.pw) }; }
function touch(id) { const all = load(), a = all.find((x) => x.id === id); if (a) { a.lastUsed = Date.now(); store(all); } }
// a login the user just submitted in the pane: already saved (also what login itself typed) · a known ID with a new password · new
function check({ url, user, pw }) {
  let origin; try { origin = originOf(url); } catch { return { state: 'skip' }; }
  const mine = load().filter((a) => a.origin === origin), same = (a) => { try { return dec(a.pw) === pw; } catch { return false; } };
  if (mine.some((a) => (!user || a.user === user) && same(a))) return { state: 'same' };
  const known = user && mine.find((a) => a.user === user);
  return known ? { state: 'update', id: known.id, label: known.label, origin } : { state: 'new', origin };
}
// ---- 가져오기 :: a password manager's CSV export (Chrome · Edge · Firefox · 1Password · Bitwarden …). Read here in the main process: the window
// gets addresses and IDs to choose from, never a password. What it brings in always asks before a session may use it, is named
// 「계정 N」 (sessions see names), and keeps the export's own title in the note, which only the user sees
function csvRows(text) {
  const rows = [[]]; let cell = '', q = false; text = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
    else if (c === '"' && !cell) q = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.some(Boolean));
}
let picked = null; // { file, rows: [{ origin, user, pw, title, state, id }] } between choosing the file and 닫기
function openCsv(file, text = fs.readFileSync(file, 'utf8')) {
  picked = null;
  const [head = [], ...lines] = csvRows(text), col = (...names) => head.findIndex((h) => names.includes(h.trim().toLowerCase()));
  const at = { url: col('url', 'urls', 'website', 'login_uri', 'web site'), user: col('username', 'login_username', 'user name', 'user', 'email', 'login name'), pw: col('password', 'login_password'), title: col('name', 'title', 'account') };
  if (at.url < 0 || at.user < 0 || at.pw < 0) throw new Error('주소 · ID · 비밀번호 칸을 찾지 못했습니다. 브라우저나 비밀번호 앱에서 내보낸 CSV 파일인지 확인해 주세요');
  const rows = [], seen = new Set(), all = load(); let skipped = 0;
  for (const l of lines) {
    const user = (l[at.user] || '').trim(), pw = l[at.pw] || ''; let origin = null;
    try { origin = originOf((l[at.url] || '').trim().split(/[\s,]+/)[0]); } catch { /* app:// · http:// … */ }
    const key = `${origin}\n${user}`;
    if (!origin || !user || !pw || seen.has(key)) { skipped++; continue; }
    seen.add(key);
    const old = all.find((a) => a.origin === origin && a.user === user);
    rows.push({ origin, user, pw, title: clip(at.title < 0 ? '' : l[at.title], 200), id: old?.id, state: !old ? 'new' : pwOf(old) === pw ? 'same' : 'update' });
  }
  picked = { file, rows };
  return { name: path.basename(file), skipped, rows: rows.map(({ origin, user, title, state }, i) => ({ i, origin, user, title: leaks(title, rows[i].pw) ? '' : title, state })) };
}
function takeCsv(ids) {
  if (!picked) throw new Error('파일을 다시 골라 주세요');
  let done = 0; const failed = [];
  for (const r of ids.map((i) => picked.rows[i]).filter((x) => x && x.state !== 'same')) {
    try { const v = save(r.id ? { id: r.id, pw: r.pw } : { url: r.origin, user: r.user, pw: r.pw, policy: 'ask', note: leaks(r.title, r.pw) ? '' : r.title }); log({ session: '사용자', id: v.id, origin: v.origin, label: v.label, result: '가져오기' }); r.state = 'same'; done++; }
    catch (e) { failed.push(`${r.origin} ${r.user}: ${e.message}`); }
  }
  return { done, failed };
}
function closeCsv(del) { const f = picked?.file; picked = null; if (del && f) fs.rmSync(f); } // the export holds every password in the clear: deleted, not binned
// who used which account where: never the password
function log(e) { try { fs.appendFileSync(logFile, JSON.stringify({ t: new Date().toISOString(), ...e }) + '\n', { mode: 0o600 }); } catch { /* the login still happened */ } }
// a line keeps the name the account had then: one that held a password of that site (renamed since or not) reads as dots
function readLog(n = 30) {
  try {
    const pws = load().map((a) => [a.origin, pwOf(a)]);
    return fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-n).reverse().map((l) => JSON.parse(l)).map((l) => (pws.some(([o, pw]) => o === l.origin && leaks(l.label, pw)) ? { ...l, label: '••••••' } : l));
  } catch { return []; }
}

module.exports = { init, originOf, list, via, save, remove, secret, touch, result, check, openCsv, takeCsv, closeCsv, log, readLog, leaks, ADMIN };
