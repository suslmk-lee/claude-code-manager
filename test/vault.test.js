'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
// a stand-in for Electron's safeStorage (the real one needs the app): reversible, and never the plain text
require.cache[require.resolve('electron')] = { exports: { safeStorage: {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`enc:${Buffer.from(s).toString('hex')}`),
  decryptString: (b) => Buffer.from(String(b).slice(4), 'hex').toString(),
}, webContents: { fromId: (id) => WCS[id] } } };
const WCS = {}; // pages for browserctl.run (accounts · login)
const vault = require('../src/vault');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-vault-'));
vault.init(dir);

test('vault: origin is scheme + host + port, https only (http for localhost)', () => {
  assert.equal(vault.originOf('https://a.example.com/login?x=1'), 'https://a.example.com');
  assert.equal(vault.originOf('http://localhost:3000/x'), 'http://localhost:3000');
  assert.throws(() => vault.originOf('http://a.example.com/'), /https/);
  assert.throws(() => vault.originOf('file:///etc/passwd'), /https/);
  assert.notEqual(vault.originOf('https://a.example.com.evil.io/'), 'https://a.example.com');
});

test('vault: several accounts per site, labels unique per site, admin labels ask by default, no password in list or file', () => {
  const admin = vault.save({ url: 'https://a.example.com/login', label: '관리자', user: 'root', pw: 's3cret!' });
  const user = vault.save({ url: 'https://a.example.com/', label: '일반', user: 'kim', pw: 'pw-kim' });
  vault.save({ url: 'https://b.example.com/', label: '관리자', user: 'root', pw: 'other' }); // same label, other site: fine
  assert.equal(admin.policy, 'ask'); assert.equal(user.policy, 'auto');
  assert.throws(() => vault.save({ url: 'https://a.example.com/', label: '일반', user: 'lee', pw: 'x' }), /이미/);
  assert.deepEqual(vault.list('https://a.example.com').map((a) => a.label).sort(), ['관리자', '일반']);
  assert.ok(vault.list().every((a) => !('pw' in a)));
  const raw = fs.readFileSync(path.join(dir, 'browser-accounts.json'), 'utf8');
  assert.ok(!raw.includes('s3cret!') && !raw.includes('pw-kim'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'browser-accounts.json')).mode & 0o777, 0o600);
  assert.deepEqual(vault.secret(admin.id), { user: 'root', pw: 's3cret!' });
  vault.save({ id: user.id, policy: 'ask' }); // change the policy only: the password stays
  assert.equal(vault.secret(user.id).pw, 'pw-kim'); assert.equal(vault.list().find((a) => a.id === user.id).policy, 'ask');
});

test('vault: check tells a saved login (also one typed by CCM) from a changed password and a new account', () => {
  assert.equal(vault.check({ url: 'https://a.example.com/x', user: 'kim', pw: 'pw-kim' }).state, 'same');
  assert.equal(vault.check({ url: 'https://a.example.com/x', user: '', pw: 'pw-kim' }).state, 'same'); // ID on the step before
  assert.equal(vault.check({ url: 'https://a.example.com/x', user: 'kim', pw: 'new' }).state, 'update');
  assert.equal(vault.check({ url: 'https://a.example.com/x', user: 'park', pw: 'p' }).state, 'new');
  assert.equal(vault.check({ url: 'http://a.example.com/x', user: 'kim', pw: 'p' }).state, 'skip');
});

test('vault: the log never holds a password', () => {
  vault.log({ session: 's1', origin: 'https://a.example.com', label: '일반', result: '입력' });
  assert.equal(vault.readLog()[0].label, '일반');
  assert.ok(!fs.readFileSync(path.join(dir, 'browser-accounts.log'), 'utf8').includes('pw-kim'));
});

test('vault: a label or role holding the password is refused; one already saved is flagged; no label is "계정 N", not the ID', () => {
  const u = 'https://kosmos.example.com/auth';
  assert.throws(() => vault.save({ url: u, label: 'Pa55word!', user: 'ed@x.io', pw: 'Pa55word!' }), /라벨에 비밀번호/);
  assert.throws(() => vault.save({ url: u, label: '편집자 Pa55word!', user: 'ed@x.io', pw: 'Pa55word!' }), /라벨에 비밀번호/);
  assert.throws(() => vault.save({ url: u, label: '편집자', role: 'Pa55word!', user: 'ed@x.io', pw: 'Pa55word!' }), /역할에 비밀번호/);
  const ed = vault.save({ url: u, user: 'ed@x.io', pw: 'Pa55word!', role: '프로젝트 편집자', sites: 'akashiq.example.com https://ikin.example.com/x' });
  assert.equal(ed.label, '계정 1'); assert.equal(ed.role, '프로젝트 편집자'); assert.equal(ed.suspect, false);
  assert.deepEqual(ed.sites, ['https://akashiq.example.com', 'https://ikin.example.com']);
  assert.throws(() => vault.save({ id: ed.id, pw: '계정 1' }), /라벨에 비밀번호/); // a new password that is the label
  // one saved before this check (written straight to the file): flagged, and sessions never see it
  const f = path.join(dir, 'browser-accounts.json'), all = JSON.parse(fs.readFileSync(f, 'utf8'));
  all.push({ id: 'old', origin: 'https://kosmos.example.com', label: 'Qwer1234', user: 'boss@x.io', policy: 'ask', pw: Buffer.from(`enc:${Buffer.from('Qwer1234').toString('hex')}`).toString('base64') });
  fs.writeFileSync(f, JSON.stringify(all));
  assert.equal(vault.list('https://kosmos.example.com').find((a) => a.id === 'old').suspect, true);
  assert.deepEqual(vault.list().find((a) => a.id === 'old').leak, ['label']); assert.deepEqual(vault.list().find((a) => a.id === ed.id).leak, []);
  vault.log({ id: 'old', session: 's1', origin: 'https://kosmos.example.com', label: 'Qwer1234', result: '입력' });
  vault.save({ id: 'old', label: '조직 관리자', role: '조직 관리자' }); // fixed in settings
  assert.equal(vault.list('https://kosmos.example.com').find((a) => a.id === 'old').suspect, false);
  assert.equal(vault.readLog()[0].label, '••••••'); // the name it had is still dots after the fix
  vault.result(ed.id, 'rejected');
  assert.equal(vault.list('https://kosmos.example.com').find((a) => a.id === ed.id).last.result, 'rejected');
  assert.deepEqual(vault.via('https://akashiq.example.com').map((a) => a.id), [ed.id]); // SSO: shown on the service, typed on the IdP
  assert.equal(vault.list().find((a) => a.id === ed.id).pw, undefined);
});

test('browserctl accounts · login: role and last outcome, ID only where allowed, SSO accounts, nothing of a flagged account', async () => {
  const browserctl = require('../src/browserctl');
  let url = 'https://kosmos.example.com/auth';
  WCS[1] = { id: 1, getURL: () => url, isDestroyed: () => false };
  browserctl.init({ enabled: () => true, win: async (fn) => (fn === 'ccmBrowserEnsure' ? { wcId: 1, tabs: 1 } : null), confirmLogin: async () => false });
  const run = async (cmd, ...argv) => { const r = await browserctl.run('s', { cmd, argv }); return r.text ?? r.error; };
  const sec = vault.save({ url, label: '보안', role: '조직 보안 관리자', user: 'sec@x.io', pw: 'S3c-pass', showId: true });
  vault.save({ url, label: '보안2', role: '조직 보안 관리자', user: 'sec2@x.io', pw: 'S3c-pass2' });
  const f = path.join(dir, 'browser-accounts.json'), all = JSON.parse(fs.readFileSync(f, 'utf8'));
  all.push({ id: 'leak', origin: 'https://kosmos.example.com', label: 'zxcv9876', user: 'leak@x.io', policy: 'auto', pw: Buffer.from(`enc:${Buffer.from('zxcv9876').toString('hex')}`).toString('base64') });
  fs.writeFileSync(f, JSON.stringify(all));
  const out = await run('accounts');
  assert.match(out, /- 보안 · 역할: 조직 보안 관리자 · ID: sec@x\.io/);
  assert.match(out, /계정 1 · 역할: 프로젝트 편집자 · 마지막 로그인: 거절된 듯/);
  assert.ok(!out.includes('ed@x.io') && !out.includes('zxcv9876') && !out.includes('leak@x.io'));
  assert.match(out, /감춘 계정 1개/);
  const j = JSON.parse(await run('accounts', '--json'));
  assert.equal(j.accounts.find((a) => a.label === '보안').id, 'sec@x.io');
  assert.equal(j.accounts.find((a) => a.label === '계정 1').id, undefined);
  assert.equal(j.hidden, 1);
  assert.match(await run('login', '조직 보안 관리자'), /역할이 "조직 보안 관리자" 인 계정이 여럿/);
  assert.match(await run('login', 'zxcv9876'), /계정이 없습니다/); // the flagged one cannot be picked either
  assert.match(await run('login', '조직 관리자'), /거절했습니다/); // by role (one account); it asks first, and the answer is kept on the account
  assert.equal(vault.list().find((a) => a.id === 'old').last.result, 'declined');
  url = 'https://akashiq.example.com/';
  const sso = await run('accounts');
  assert.match(sso, /다른 주소에서 로그인합니다 \(SSO\)/); assert.match(sso, /계정 1 · 역할: 프로젝트 편집자.* → https:\/\/kosmos\.example\.com/);
  vault.remove(sec.id);
});

test('열쇠 (userLogin): that exact site only, a login form must be there, 「매번 묻기」 asks the user first; the session hour is per session and account', async () => {
  const ctl = require('../src/browserctl');
  const a = vault.save({ url: 'https://key.example.com/', label: '데모', user: 'demo', pw: 'pw-demo-1' }), b = vault.save({ url: 'https://key.example.com/', label: '운영 관리자', user: 'ops', pw: 'pw-ops-1' });
  let url = 'https://key.example.com/login', form = true, typed = [], asked = [], dialogs = 0, answer = 'hour';
  const page = (id) => ({ id, isDestroyed: () => false, getType: () => 'webview', getURL: () => url, getTitle: () => 't', isLoading: () => false, debugger: { isAttached: () => true },
    executeJavaScript: async (js) => { if (js.includes('function LOGIN_FIELDS')) return form ? { user: true } : { error: 'nopw', userOnly: false };
      if (js.includes('function LOGIN_SET')) { typed.push(js.slice(js.lastIndexOf('}'))); return true; } if (js.includes('function LOGIN_SUBMIT')) { form = false; return true; } return ''; } });
  WCS[77] = page(77);
  ctl.init({ enabled: () => true, win: async () => ({ wcId: 77, console: [] }), confirmLogin: async () => { dialogs++; return answer; }, confirmUser: async (why) => { asked.push(why); if (asked.length > 1) throw new Error('취소했습니다'); } });
  assert.deepEqual(await ctl.userLogin(77, a.id), { refused: false });
  assert.match(typed.join(), /pw-demo-1/); assert.equal(asked.length, 0);
  assert.equal(vault.list().find((x) => x.id === a.id).last.result, 'ok');
  await assert.rejects(ctl.userLogin(77, a.id), /로그인 칸이 없습니다/); // signed in: no form, and the last outcome stays
  assert.equal(vault.list().find((x) => x.id === a.id).last.result, 'ok');
  form = true; await ctl.userLogin(77, b.id); assert.match(asked[0], /운영 관리자/);
  form = true; typed = []; await assert.rejects(ctl.userLogin(77, b.id), /취소/); assert.equal(typed.length, 0);
  url = 'https://key.example.com.evil.io/login'; await assert.rejects(ctl.userLogin(77, a.id), /에서만 넣습니다/); assert.equal(typed.length, 0);
  url = 'https://key.example.com/login';
  const login = async (me) => { form = true; const r = await ctl.run(me, { cmd: 'login', argv: ['운영 관리자'] }); return r.text || r.error; };
  assert.match(await login('s1'), /로그인 시도/); await login('s1'); assert.equal(dialogs, 1); // the hour holds
  answer = false; assert.match(await login('s2'), /거절했습니다/); assert.equal(dialogs, 2); // another session is asked
  ctl.forget(b.id); await login('s1'); assert.equal(dialogs, 3); // edited: asked again
  answer = true; await login('s3'); await login('s3'); assert.equal(dialogs, 5); // 넣기 is for once
  vault.remove(a.id); vault.remove(b.id);
});

test('가져오기: quoted cells, other managers\' headers, what is skipped; passwords stay in the main process and every account asks', () => {
  const f = path.join(dir, 'export.csv');
  vault.save({ url: 'https://have.example.com/', user: 'kim', label: '있음', pw: 'old-pass' });
  fs.writeFileSync(f, '\uFEFFname,url,username,password,note\r\n"Shop, ""main""",https://shop.example.com/login,lee,"p,w""1\r\nx",\r\nshop,https://shop.example.com/other,lee,dup-pass,\r\nplain,http://plain.example.com/,a,b,\r\napp,android://x,a,b,\r\nhave,https://have.example.com/,kim,new-pass,\r\nleaky p4ssw0rd,https://leak.example.com/,choi,p4ssw0rd,\r\n');
  const r = vault.openCsv(f);
  assert.equal(r.skipped, 3); assert.deepEqual(r.rows.map((x) => [x.origin, x.user, x.state]), [['https://shop.example.com', 'lee', 'new'], ['https://have.example.com', 'kim', 'update'], ['https://leak.example.com', 'choi', 'new']]);
  assert.ok(!/p,w|new-pass|p4ssw0rd/.test(JSON.stringify(r)));
  assert.deepEqual(vault.takeCsv([0, 1, 2, 99]), { done: 3, failed: [] });
  const [s] = vault.list('https://shop.example.com'), [h] = vault.list('https://have.example.com'), [l] = vault.list('https://leak.example.com');
  assert.deepEqual([s.policy, s.label, s.note, vault.secret(s.id).pw], ['ask', '계정 1', 'Shop, "main"', 'p,w"1\r\nx']);
  assert.deepEqual([h.label, h.policy, vault.secret(h.id).pw], ['있음', 'auto', 'new-pass']); assert.equal(l.note, '');
  assert.deepEqual(vault.takeCsv([0]), { done: 0, failed: [] }); // once
  vault.closeCsv(false); assert.ok(fs.existsSync(f)); assert.throws(() => vault.takeCsv([0]), /다시 골라/);
  fs.writeFileSync(f, 'Title,Url,Username,Password,OTPAuth\nA,https://one.example.com,kim,zz-1234,\n'); // 1Password
  assert.equal(vault.openCsv(f).rows.length, 1); vault.closeCsv(true); assert.ok(!fs.existsSync(f));
  assert.throws(() => vault.openCsv('x', 'a,b\n1,2'), /칸을 찾지 못했습니다/);
  for (const a of [s, h, l]) vault.remove(a.id);
});
