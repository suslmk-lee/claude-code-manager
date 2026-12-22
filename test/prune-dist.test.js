'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { pruneDist } = require('../scripts/prune-dist');
test('dist after a release: the newest three versions stay, older released installers go, the rest is not touched', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-dist-')), dmg = (v) => `Claude Code Manager-${v}-arm64.dmg`;
  try {
    for (const v of ['0.1.9', '0.1.98', '0.1.99', '0.1.100', '0.1.101']) for (const x of ['', '.sha256']) fs.writeFileSync(path.join(dir, dmg(v) + x), '');
    for (const f of [dmg('0.1.97'), 'release-notes.md', 'notes-0.1.9.txt']) fs.writeFileSync(path.join(dir, f), ''); // 0.1.97: built, never released
    fs.mkdirSync(path.join(dir, 'mac-arm64'));
    assert.deepEqual(pruneDist(dir, ['v0.1.9', 'v0.1.98', 'v0.1.99', 'v0.1.100', 'v0.1.101']), ['0.1.98', '0.1.9']);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['0.1.100', '0.1.101', '0.1.99'].flatMap((v) => [dmg(v), dmg(v) + '.sha256']).concat(dmg('0.1.97'), 'mac-arm64', 'notes-0.1.9.txt', 'release-notes.md').sort());
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
