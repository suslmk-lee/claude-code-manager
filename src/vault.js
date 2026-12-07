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
const view = (a) => ({ id: a.id, origin: a.origin, label: a.label, user: a.user, policy: a.policy, lastUsed: a.lastUsed || null });
const list = (origin) => load().filter((a) => !origin || a.origin === origin).map(view);

function save({ id, url, label, user, pw, policy }) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('이 PC 에서 암호화 저장소를 쓸 수 없어 저장하지 않습니다');
  const all = load(), old = id && all.find((a) => a.id === id);
  if (id && !old) throw new Error('없는 계정입니다');
  const origin = old ? old.origin : originOf(url);
  user = String(user ?? old?.user ?? '').trim();
  label = String(label ?? old?.label ?? '').trim().slice(0, 40) || user;
  if (!user) throw new Error('ID 가 필요합니다');
  if (!old && !pw) throw new Error('비밀번호가 필요합니다');
  if (all.some((a) => a !== old && a.origin === origin && a.label === label)) throw new Error(`이 사이트에 "${label}" 계정이 이미 있습니다. 라벨을 다르게 하세요`);
  const a = old || { id: crypto.randomUUID(), origin, created: Date.now() };
  Object.assign(a, { label, user, policy: policy === 'ask' || policy === 'auto' ? policy : old?.policy || (ADMIN.test(label) ? 'ask' : 'auto') });
  if (pw) a.pw = enc(pw);
  if (!old) all.push(a);
  store(all);
  return view(a);
}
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
// who used which account where: never the password
function log(e) { try { fs.appendFileSync(logFile, JSON.stringify({ t: new Date().toISOString(), ...e }) + '\n', { mode: 0o600 }); } catch { /* the login still happened */ } }
function readLog(n = 30) { try { return fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-n).reverse().map((l) => JSON.parse(l)); } catch { return []; } }

module.exports = { init, originOf, list, save, remove, secret, touch, check, log, readLog, ADMIN };
