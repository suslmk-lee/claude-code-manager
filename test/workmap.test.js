'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const wm = require('../src/workmap');

const mk = (root, rel, content) => { const p = path.join(root, ...rel.split('/')); fs.mkdirSync(content === undefined ? p : path.dirname(p), { recursive: true }); if (content !== undefined) fs.writeFileSync(p, content); };
const repo = (root, rel, url) => mk(root, `${rel}/.git/config`, url ? `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n` : '[core]\n');

test('normRemote: scheme, credentials, port, scp form and .git go; the token never survives', () => {
  for (const u of ['https://user:s3cret@git.x.io/kosmos/edge.git', 'ssh://git@git.x.io:2222/kosmos/edge.git', 'git@git.x.io:kosmos/edge.git', 'https://git.x.io/kosmos/edge/']) assert.equal(wm.normRemote(u), 'git.x.io/kosmos/edge', u);
  assert.ok(!wm.normRemote('https://oauth2:glpat-abc@git.x.io/a/b.git').includes('glpat'));
});

test('read: rows by section, the seven checks, repos joined to their rows', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wm-'));
  mk(root, 'WORKMAP.md', [
    '# 업무 건 :: 문서 · 소스 매핑', '',
    '## 고객 (customer)', '', '| 건 | 문서 | 소스 | 비고 |', '|---|---|---|---|',
    '| 오르비스 | `biz/customer/orbis` | `git.x.io/kosmos/edge` | SMART 밸브진단 AI RFQ |',
    '| 없는 폴더 | `biz/customer/gone` | `git.x.io/kosmos/not-here` | |', '',
    '## 제품 (product)', '', '| 건 | 문서 | 소스 | 비고 |', '|---|---|---|---|',
    '| AkashiQ | `biz/product/akashiq` | `git.x.io/akashiq/*` | 참조 :: `github.com/a/b` |', '',
    '## 소스만 있는 것 (문서 폴더 없음)', '', '| 건 | 문서 | 소스 | 비고 |', '|---|---|---|---|',
    '| CI | - | `git.x.io/moved/*` | |', '',
    '## 예외 (점검 제외)', '', '- `biz/partner/netlox/keep` :: 일부러 둠', '',
  ].join('\n'));
  mk(root, 'biz/customer/orbis'); mk(root, 'biz/product/akashiq'); mk(root, 'biz/customer/new-one'); // new-one: not in the table
  repo(root, 'biz/partner/netlox/inside', 'https://git.x.io/p/q.git'); repo(root, 'biz/partner/netlox/keep', 'https://git.x.io/p/k.git');
  mk(root, 'biz/partner/netlox/doc.md', 'x');
  repo(root, 'repos/git.x.io/kosmos/edge', 'https://user:tok@git.x.io/kosmos/edge.git');
  repo(root, 'repos/git.x.io/akashiq/api', 'git@git.x.io:akashiq/api.git');
  repo(root, 'repos/git.x.io/akashiq/api/node_modules/dep', 'https://x/y'); // nested clone: ignored
  repo(root, 'repos/git.x.io/old/x', 'https://git.x.io/moved/x.git'); // group moved: path ≠ remote, but mapped by moved/*
  repo(root, 'repos/git.x.io/stray/s', 'https://git.x.io/stray/s.git'); // in no row
  repo(root, 'repos/git.x.io/local/r', null); // no origin
  const r = await wm.read(root);
  assert.equal(r.exists, true);
  assert.deepEqual(r.items.map((x) => [x.cat, x.name]), [['customer', '오르비스'], ['customer', '없는 폴더'], ['product', 'AkashiQ'], ['source', 'CI']]);
  assert.deepEqual(r.items[2].sources, ['git.x.io/akashiq/*']); // a backtick in 비고 is not a source
  assert.equal(r.items[2].note, '참조 :: `github.com/a/b`');
  assert.deepEqual(r.items[3].docs, []);
  assert.deepEqual(r.exceptions, [{ path: 'biz/partner/netlox/keep', why: '일부러 둠' }]);
  const got = r.problems.map((p) => `${p.kind} ${p.path}`).sort();
  assert.deepEqual(got, [
    'missingDoc biz/customer/gone', 'noRemote repos/git.x.io/local/r', 'notCloned git.x.io/kosmos/not-here', 'pathMismatch repos/git.x.io/old/x',
    'repoInDocs biz/partner/netlox/inside', 'unmappedDoc biz/customer/new-one', 'unmappedDoc biz/partner/netlox', 'unmappedSource repos/git.x.io/stray/s',
  ].sort());
  assert.ok(!JSON.stringify(r).includes('tok@'), 'no credentials in the result');
  assert.deepEqual(r.items[0].repos.map((x) => x.rel), ['git.x.io/kosmos/edge']);
  assert.deepEqual(r.items[2].repos.map((x) => x.rel), ['git.x.io/akashiq/api']);
  assert.deepEqual(r.items[3].repos.map((x) => x.rel), ['git.x.io/old/x']); // joined by its remote, not its folder
  assert.equal(r.items[2].srcDirs[0], path.join(root, 'repos', 'git.x.io', 'akashiq'));
  assert.deepEqual(r.items[1].problems.map((p) => p.kind).sort(), ['missingDoc', 'notCloned']);
});

test('create: no WORKMAP.md → one in the same format, existing biz folders written in, never over an existing file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wm-'));
  assert.deepEqual(await wm.read(root), { root, file: path.join(root, 'WORKMAP.md'), exists: false, seed: 0 });
  mk(root, 'biz/customer/kitech'); mk(root, 'biz/lab/demo'); mk(root, 'proj-a/.git'); // a flat repo at the root: not a check target
  assert.equal((await wm.read(root)).seed, 2);
  const r = await wm.create(root);
  assert.equal(r.exists, true);
  assert.deepEqual(r.items.map((x) => [x.cat, x.name, x.docs[0]]), [['customer', 'kitech', 'biz/customer/kitech'], ['lab', 'demo', 'biz/lab/demo']]);
  assert.deepEqual(r.problems, []);
  const text = fs.readFileSync(r.file, 'utf8');
  for (const h of ['## 고객 (customer)', '## 협력사 (partner)', '## 제품 (product)', '## 사내 (internal)', '## lab (lab)', '## 소스만 있는 것 (문서 폴더 없음)', '## 예외 (점검 제외)']) assert.ok(text.includes(h), h);
  await assert.rejects(wm.create(root), /EEXIST/);
});
