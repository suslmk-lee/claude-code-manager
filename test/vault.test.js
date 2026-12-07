'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
// a stand-in for Electron's safeStorage (the real one needs the app): reversible, and never the plain text
require.cache[require.resolve('electron')] = { exports: { safeStorage: {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from(`enc:${Buffer.from(s).toString('hex')}`),
  decryptString: (b) => Buffer.from(String(b).slice(4), 'hex').toString(),
} } };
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
