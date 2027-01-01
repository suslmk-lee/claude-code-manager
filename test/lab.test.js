'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const lab = require('../src/lab');
test('실험 기능: off until its code is entered, remembered in lab.json, can be switched off again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-'));
  try {
    lab.setCodes({ [lab.sha('test-code')]: 'lead' });
    lab.init(dir);
    assert.equal(lab.enabled('lead'), false);
    assert.equal(lab.unlock('wrong'), null); assert.equal(lab.enabled('lead'), false);
    assert.equal(lab.unlock('  Test-Code '), 'lead'); assert.equal(lab.enabled('lead'), true); // spaces and case do not matter
    assert.deepEqual(lab.list().map((x) => x.id), ['lead']);
    lab.init(dir); assert.equal(lab.enabled('lead'), true); // kept across a restart
    assert.equal(lab.lock('lead'), true); lab.init(dir); assert.equal(lab.enabled('lead'), false);
    fs.writeFileSync(path.join(dir, 'lab.json'), '["lead","nope"]'); lab.init(dir); assert.deepEqual(lab.list().map((x) => x.id), ['lead']); // unknown names are dropped
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('기능: 스킬 보관함 · 조율 협업 · 업무 건 are switched without a code, the rest are not', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-'));
  try {
    lab.init(dir);
    assert.deepEqual(lab.options().map((o) => [o.id, o.on]), [['skills', false], ['lead', false], ['workmap', false]]);
    assert.equal(lab.toggle('skills', true), true); assert.equal(lab.enabled('skills'), true);
    assert.equal(lab.toggle('away', true), false); assert.equal(lab.enabled('away'), false); // 맡겨 두기 needs its code
    assert.equal(lab.toggle('remote', true), false); assert.equal(lab.enabled('remote'), false); // a code feature stays locked
    lab.init(dir); assert.equal(lab.enabled('skills'), true); assert.equal(lab.list()[0].open, true);
    lab.toggle('skills', false); assert.equal(lab.enabled('skills'), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
