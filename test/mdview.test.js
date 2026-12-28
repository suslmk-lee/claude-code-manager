'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { pathToFileURL } = require('url');
const mv = require('../src/mdview');
const TEXT = `---
title: x
---
# 제목

첫 문단
둘째 줄

- 하나
- 둘
  - 안쪽

| 가 | 나 |
|---|---|
| 1 | 2 |

## 제목

\`\`\`js
const a = 1;
\`\`\`
1. [x](javascript:alert(1)) 끝
`;
const lineOf = (html, re) => Number(re.exec(html)?.[1]);

test('문서 보기: every block knows the line it starts on', () => {
  const { body, toc, lines } = mv.render(TEXT), L = TEXT.split('\n'), at = (s) => L.findIndex((x) => x.includes(s)) + 1;
  assert.equal(lineOf(body, /<h1 data-l="(\d+)"/), at('# 제목'));
  assert.equal(lineOf(body, /<p data-l="(\d+)" data-e="7">첫 문단/), at('첫 문단'));
  assert.equal(lineOf(body, /<li data-l="(\d+)">하나/), at('- 하나'));
  assert.equal(lineOf(body, /<li data-l="(\d+)">안쪽/), at('- 안쪽'));
  assert.equal(lineOf(body, /<table data-l="(\d+)"/), at('| 가'));
  assert.equal(lineOf(body, /<h2 data-l="(\d+)"/), at('## 제목'));
  assert.equal(lineOf(body, /<pre data-l="(\d+)"[^>]*data-code="1"/), at('```js'));
  assert.equal(lineOf(body, /<li data-l="(\d+)">x 끝/), at('1. [x]'), 'and a javascript: link is only its text');
  assert.deepEqual(toc.map((t) => [t.level, t.id]), [[1, '제목'], [2, '제목-1']]);
  assert.equal(lines, L.length - 1);
});
test('문서 보기: raw HTML keeps plain formatting only; the page allows no script', () => {
  assert.equal(mv.safeHtml('<b onclick="x()">굵게</b><script>x()</script><!-- c --><img src=a.png onerror=x()>'), '<b>굵게</b>&lt;script&gt;x()&lt;/script&gt;<img src="a.png">');
  assert.equal(mv.safeHtml('<a href="javascript:x()">k</a><img src=x onerror='), '<a>k</a>&lt;img src=x onerror=');
  const { html } = mv.page('# a', { name: '<n>.md', dir: '/tmp/x' });
  assert.match(html, /default-src 'none'/); assert.doesNotMatch(html, /<script|script-src/); assert.match(html, /<title>&lt;n&gt;\.md/);
});
test('문서 보기: the page follows its file, and only a page made here is a document', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-md-')), file = path.join(dir, '보고서.md'), got = [];
  fs.writeFileSync(file, '# 하나\n'); mv.init({ dir: path.join(dir, 'shown'), send: (ch, m) => got.push([ch, m]) });
  const page = mv.open(file), url = pathToFileURL(page).href;
  assert.equal(mv.open(file), page, 'the same page again');
  assert.deepEqual(mv.info(url + '#a'), { kind: 'md', file, name: '보고서.md', copied: false }); assert.equal(mv.info('https://example.com/a.md.html'), null);
  fs.writeFileSync(file, '# 둘\n\n새 줄\n'); fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  for (let i = 0; i < 40 && !got.length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(got[0][0], 'md:changed'); assert.equal(got[0][1].url, url); assert.match(got[0][1].body, /새 줄/); assert.match(fs.readFileSync(page, 'utf8'), /새 줄/);
  mv.close(); fs.rmSync(dir, { recursive: true, force: true });
});

const SVG = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><g data-id="a"><rect/><text>승인</text></g><g data-id="b"><text> 승인 </text><text>A &amp; B</text></g></svg>\n';
test('도표 보기: one text is changed where it was pressed, or nothing is', () => {
  assert.equal(mv.retext(SVG, { old: '승인', at: 1, of: 2, to: '확인 <$&>' }), SVG.replace('> 승인 <', () => '> 확인 &lt;$&amp;&gt; <'));
  assert.equal(mv.retext(SVG, { old: 'A & B', at: 0, of: 1, to: 'C' }), SVG.replace('A &amp; B', 'C'));
  assert.throws(() => mv.retext(SVG, { old: '승인', at: 0, of: 1, to: 'x' }), /바뀌었습니다/, 'the page counted another number of them');
});
test('도표 보기: a page for an svg with data-id only, with nothing in it that runs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-dg-')), file = path.join(dir, '결재.svg'), other = path.join(dir, 'logo.svg');
  fs.writeFileSync(file, SVG.replace('<rect/>', '<rect onclick="x()"/><script>x()</script><a href="javascript:x()"><meta http-equiv="refresh" content="0;url=https://e.com"></a>')); fs.writeFileSync(other, '<svg viewBox="0 0 1 1"/>');
  let sent = 0; mv.init({ dir: path.join(dir, 'shown'), send: () => { sent++; } });
  assert.equal(mv.can(file), true); assert.equal(mv.can(other), false);
  const page = mv.open(file), url = pathToFileURL(page).href, html = fs.readFileSync(page, 'utf8');
  assert.match(html, /class="ccm-dg"/); assert.match(html, /data-id="b"/); assert.doesNotMatch(html, /<script|onclick|javascript:|http-equiv="refresh"/);
  assert.equal(mv.info(url).kind, 'dg'); assert.match(mv.svg(url), /^<svg[\s\S]*<\/svg>$/); assert.equal(mv.svg('https://e.com'), null);
  mv.setText(url, { old: 'A & B', at: 0, of: 1, to: '끝' }); assert.match(fs.readFileSync(file, 'utf8'), /<text>끝<\/text>/);
  mv.setText(url, { old: '끝', at: 0, of: 1, to: '끝' }); assert.equal(sent, 1, 'told once: the same text again is no change');
  mv.close(); fs.rmSync(dir, { recursive: true, force: true });
});
