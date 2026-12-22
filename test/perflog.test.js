'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { row, append, KEEP } = require('../src/perflog');
test('perf log: the window apart from browser pages, and the file keeps its newest lines', () => {
  const p = (pid, type, mb, cpu) => ({ pid, type, memory: { workingSetSize: mb * 1024 }, cpu: { percentCPUUsage: cpu } });
  const r = row([p(1, 'Browser', 300, 2), p(2, 'GPU', 90, 1.26), p(3, 'Tab', 2100, 15), p(4, 'Tab', 80, 0), p(5, 'Tab', 20, 1), p(6, 'Utility', 40, 0)], 3, 1);
  assert.equal(row([p(3, 'Tab', 100, 10)], 3, 10).window.cpu, 100);
  assert.deepEqual(r, { window: { mb: 2100, cpu: 15 }, main: { mb: 300, cpu: 2 }, gpu: { mb: 90, cpu: 1.3 }, pages: { n: 2, mb: 100, cpu: 1 }, all: { mb: 2630, cpu: 19.3 } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-perf-')), f = path.join(dir, 'perf.jsonl');
  try {
    append(f, { n: 0 }); assert.equal(fs.readFileSync(f, 'utf8'), '{"n":0}\n');
    fs.writeFileSync(f, Array.from({ length: 60000 }, (_, n) => JSON.stringify({ n })).join('\n') + '\n'); assert.ok(fs.statSync(f).size > KEEP);
    append(f, { n: 'new' });
    const lines = fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); // every line is whole
    assert.ok(fs.statSync(f).size < KEEP); assert.equal(lines.at(-1).n, 'new'); assert.equal(lines.at(-2).n, 59999);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
