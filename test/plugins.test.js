const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs'), os = require('os'), path = require('path')
const { newer, catalog, merge, change, checkId, checkSource } = require('../src/plugins')

test('plugins: version compare', () => {
  assert.ok(newer('0.4.2', '0.4.1')); assert.ok(newer('0.10.0', '0.9.9')); assert.ok(newer('1.0', '0.9.9'))
  assert.ok(!newer('0.4.1', '0.4.1')); assert.ok(!newer('0.4.0', '0.4.1'))
})

test('plugins: catalog reads versions from marketplace.json or each plugin.json, never outside the marketplace', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-'))
  const w = (f, o) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), JSON.stringify(o)) }
  w('.claude-plugin/marketplace.json', { plugins: [{ name: 'a', source: './plugins/a', version: '1.2.0' }, { name: 'b', source: './plugins/b' }, { name: 'c', source: '../x' }, { name: 'Bad Name', source: './' }] })
  w('plugins/b/.claude-plugin/plugin.json', { version: '0.3.0' })
  assert.deepStrictEqual(catalog(dir).map((p) => [p.name, p.version]), [['a', '1.2.0'], ['b', '0.3.0'], ['c', null]])
  assert.deepStrictEqual(catalog(path.join(dir, 'none')), [])
})

test('plugins: ids and marketplace sources are checked before they reach claude plugin', () => {
  assert.deepStrictEqual(checkId('ui-style@market'), ['ui-style', 'market'])
  for (const bad of ['ui-style', '-x@m', 'a@b@c', 'a;rm@m', '']) assert.throws(() => checkId(bad))
  for (const ok of ['https://example.com/org/repo.git', 'git@example.com:org/repo.git', 'owner/repo']) assert.strictEqual(checkSource(ok), ok)
  for (const bad of ['--help', '-x/y', 'http://example.com/r', 'a b', 'file:///etc', '$(id)/x']) assert.throws(() => checkSource(bad))
})

test('plugins: installed ones joined to the marketplaces, also those a marketplace no longer lists', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-'))
  fs.mkdirSync(path.join(dir, '.claude-plugin'))
  fs.writeFileSync(path.join(dir, '.claude-plugin/marketplace.json'), JSON.stringify({ plugins: [{ name: 'a', version: '1.1.0', category: 'Design', homepage: 'javascript:x' }, { name: 'b', homepage: 'https://b.example' }] }))
  const r = merge([{ name: 'm', installLocation: dir }], [{ id: 'a@m', version: '1.0.0', scope: 'user' }, { id: 'a@m', version: '0.9.0', scope: 'project' },
    { id: 'old@m', version: '2.0.0', scope: 'user', enabled: false }, { id: 'x@away', version: '1.0.0', scope: 'local' }, { id: 'z@builtin', version: 'unknown' }])
  assert.deepStrictEqual(r.map((m) => [m.name, m.plugins.map((p) => [p.name, p.installed, p.scope, p.enabled, p.update])]), [
    ['m', [['a', '1.0.0', 'user', true, true], ['b', null, null, null, false], ['old', '2.0.0', 'user', false, false]]], ['away', [['x', '1.0.0', 'local', true, false]]]])
  assert.deepStrictEqual(r[0].plugins.slice(0, 2).map((p) => [p.category, p.homepage]), [['design', ''], ['', 'https://b.example']])
})

test('plugins: only enable, disable and uninstall can be asked for', async () => {
  await assert.rejects(change({ id: 'a@m', action: 'prune' }), /모르는 동작/); await assert.rejects(change({ id: '--all', action: 'disable' }))
})
