const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs'), os = require('os'), path = require('path')
const { newer, catalog, checkId, checkSource } = require('../src/plugins')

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
