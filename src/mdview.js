'use strict';
// 문서 보기 (12/28) :: a .md as a page of the browser pane — headings, tables, check lists, a 목차, 문서 / 원문. Every block carries the
// line it starts on (data-l), so a phrase picked in it (webview-preload.js → renderer/mdview.js) is sent to the session as file · line.
// The page is <userData>/shown/md-*/<name>.html, made again whenever the file changes (watched here). It runs no script at all (CSP).
const fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const { Marked, Renderer } = require('marked');
const MD = /\.(md|markdown|mdx)$/i;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const okUrl = (u) => !/^\s*[a-z][a-z0-9+.-]*:/i.test(u) || /^\s*(https?|mailto|file):/i.test(u);
const TAGS = /^(a|b|i|u|s|em|strong|br|hr|p|div|span|sub|sup|kbd|img|details|summary|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|blockquote|code|pre|picture)$/i;
// raw HTML in the file: plain formatting tags with harmless attributes stay, anything else is shown as text
function safeHtml(text) {
  let out = '', at = 0; const t = String(text).replace(/<!--[\s\S]*?(-->|$)/g, '');
  for (const m of t.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*(\/?)>/gi)) {
    out += esc(t.slice(at, m.index)); at = m.index + m[0].length;
    if (!TAGS.test(m[2])) { out += esc(m[0]); continue; }
    const attrs = [...m[3].matchAll(/([a-z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/gi)].map(([, k, a, b, c]) => [k.toLowerCase(), a ?? b ?? c ?? '']).filter(([k, v]) => /^(src|href|alt|title|width|height|align|open|colspan|rowspan)$/.test(k) && okUrl(v));
    out += `<${m[1]}${m[2]}${m[1] ? '' : attrs.map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}>`;
  }
  return out + esc(t.slice(at));
}
class R extends Renderer {
  html({ text }) { return safeHtml(text); }
  link(t) { return okUrl(t.href) ? super.link(t).replace(/^<a /, /^#/.test(t.href) ? '<a ' : '<a target="_blank" ') : this.parser.parseInline(t.tokens); }
  image(t) { return okUrl(t.href) ? super.image(t) : esc(t.text); }
  listitem(t) { return super.listitem(t).replace(/^<li/, `<li data-l="${t._l || 1}"`); }
}
const md = new Marked({ gfm: true }); md.defaults.renderer = new R(); // as an option only its own (enumerable) functions would be taken, not a class's
const count = (s) => (String(s).match(/\n/g) || []).length;
// the first line of each list item, at any depth: looked up in its parent's text, since nested text loses its indent
function number(t, from) {
  if (t.type === 'list') { let n = from; for (const it of t.items) { it._l = n; within(it, n); n += count(it.raw); } } else if (t.type === 'blockquote') within(t, from);
}
function within(parent, from) {
  const L = parent.raw.split('\n'); let k = 0;
  for (const c of parent.tokens || []) { const head = String(c.raw).split('\n').find((x) => x.trim())?.trim(); if (!head) continue; const i = L.findIndex((x, n) => n >= k && x.includes(head)); if (i >= 0) { k = i; number(c, from + i); } }
}
// → { body, toc: [{ level, text, id }], lines }
function render(text) {
  text = String(text).replace(/\r\n?/g, '\n');
  let n = 1, front = ''; const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (fm) { front = `<pre class="front" data-l="1">${esc(fm[1])}</pre>`; n = 1 + count(fm[0]); }
  const tokens = md.lexer(fm ? text.slice(fm[0].length) : text), toc = [], ids = new Map(); let body = front;
  for (const t of tokens) {
    const lead = count(/^\n*/.exec(t.raw)[0]), l = n + (t.type === 'space' ? 0 : lead), end = Math.max(l, n + count(t.raw.replace(/\n+$/, '')));
    n += count(t.raw);
    if (t.type === 'space' || t.type === 'def') continue;
    number(t, l);
    const one = [t]; one.links = tokens.links;
    let id = '';
    if (t.type === 'heading') { const slug = t.text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-') || 'h', k = ids.get(slug) || 0; ids.set(slug, k + 1); id = k ? `${slug}-${k}` : slug; if (t.depth <= 3) toc.push({ level: t.depth, text: md.parseInline(t.text).replace(/<[^>]+>/g, ''), id }); }
    const html = md.parser(one);
    body += /^<[a-z]/i.test(html) && t.type !== 'html' ? html.replace(/^<([a-z0-9]+)/i, `<$1 data-l="${l}" data-e="${end}"${t.type === 'code' ? ` data-code="${/^ {0,3}(`{3,}|~{3,})/.test(t.raw) ? 1 : 0}"` : ''}${id ? ` id="${esc(id)}"` : ''}`) : `<div data-l="${l}" data-e="${end}">${html}</div>`;
  }
  return { body, toc, lines: count(text.replace(/\n$/, '')) + 1 };
}
const CSS = `:root{color-scheme:light dark;--bg:#fff;--fg:#1f2328;--dim:#667;--line:#d8dce2;--soft:#f2f4f7;--acc:#3b78d8;--link:#3b78d8}@media(prefers-color-scheme:dark){:root{--bg:#14161b;--fg:#e4e7ec;--dim:#8f97a5;--line:#2c313b;--soft:#22262e;--acc:#7ba2ec;--link:#8fb3f0}}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.75 "Pretendard",-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:anywhere;display:grid;grid-template-columns:190px minmax(0,1fr)}
nav{position:sticky;top:0;height:100vh;overflow:auto;padding:16px 8px 20px 12px;border-right:1px solid var(--line);font-size:12.5px;line-height:1.45;color:var(--dim)}nav b{display:block;margin:0 8px 8px;font-weight:500}button{all:unset;box-sizing:border-box;cursor:pointer}button:focus-visible{outline:2px solid var(--acc);outline-offset:1px}nav button{display:block;width:100%;padding:4px 8px;border-radius:7px}nav button:hover{background:var(--soft);color:var(--fg)}nav button.on{background:var(--soft);color:var(--fg);font-weight:500}nav .l2{padding-left:18px}nav .l3{padding-left:30px}
@media(max-width:640px){body{display:block}nav{display:none}}main{min-width:0;max-width:900px;padding:14px 34px 40vh}header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:10px;margin:-14px -34px 10px;padding:10px 34px;background:var(--bg);color:var(--dim);font-size:12.5px}header span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.seg{display:flex;padding:2px;border-radius:9px;background:var(--soft)}.seg button{padding:1px 11px;border-radius:7px}.seg button[aria-pressed=true]{background:var(--fg);color:var(--bg);font-weight:600}
h1,h2,h3,h4{line-height:1.35;letter-spacing:-.3px;scroll-margin-top:54px}h1{font-size:26px;margin:6px 0 14px}h2{font-size:19px;margin:30px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line)}h3{font-size:16px;margin:22px 0 8px}p,ul,ol,blockquote,table,pre{margin:0 0 13px}ul,ol{padding-left:24px}li{margin:3px 0}li>p{margin:0 0 6px}li:has(>input[type=checkbox]),li:has(>p>input[type=checkbox]){list-style:none;margin-left:-20px}input[type=checkbox]{margin:0 7px 0 0;vertical-align:-1px}a{color:var(--link)}img{max-width:100%}hr{border:0;border-top:1px solid var(--line);margin:22px 0}
table{border-collapse:collapse;display:block;max-width:100%;overflow:auto;font-size:14px}th,td{border:1px solid var(--line);padding:6px 12px;text-align:left}th{background:var(--soft)}blockquote{padding:2px 16px;border-left:3px solid var(--line);color:var(--dim)}code{padding:1px 5px;border-radius:5px;background:var(--soft);font:13px/1.55 ui-monospace,Menlo,Consolas,monospace}pre{padding:13px 16px;border-radius:11px;background:var(--soft);overflow:auto}pre code{padding:0;background:none}pre.front{font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;color:var(--dim)}#raw{background:none;padding:0;white-space:pre-wrap;font:13px/1.65 ui-monospace,Menlo,Consolas,monospace}[hidden]{display:none!important}
::selection{background:color-mix(in srgb,var(--acc) 34%,transparent)}.new{animation:new 5s ease-out both;border-radius:4px}@keyframes new{0%,55%{background:color-mix(in srgb,#4caf7d 26%,transparent);box-shadow:0 0 0 5px color-mix(in srgb,#4caf7d 26%,transparent)}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;
const nav = (toc) => (toc.length ? `<b>목차</b>${toc.map((h) => `<button class="l${h.level}" data-to="${esc(h.id)}">${h.text}</button>`).join('')}` : '');
function page(text, { name, dir }) {
  const r = render(text);
  return { ...r, html: `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src file: data: https:; base-uri file:; form-action 'none'"><base href="${esc(pathToFileURL(dir + path.sep).href)}"><title>${esc(name)}</title><style>${CSS}</style></head>
<body class="ccm-md"><nav id="toc">${nav(r.toc)}</nav><main><header><span id="info">${esc(name)} · ${r.lines}줄</span><div class="seg" role="group" aria-label="보기"><button data-view="doc" aria-pressed="true">문서</button><button data-view="raw" aria-pressed="false">원문</button></div></header><article id="doc">${r.body}</article><pre id="raw" data-l="1" hidden>${esc(text)}</pre></main></body></html>` };
}

// ---------- open files: page url → { file, html }; the last ten are watched ----------
const OPEN = new Map(); let deps = { dir: null, send: () => {} };
function write(o) { const text = fs.readFileSync(o.file, 'utf8'), p = page(text, { name: path.basename(o.file), dir: path.dirname(o.file) }); fs.writeFileSync(o.html, p.html); return { ...p, raw: text }; }
function open(file) { // → the page's path
  if (fs.statSync(file).size > 5e6) throw new Error('문서가 너무 큽니다 (5MB 넘음)');
  let o = [...OPEN.values()].find((x) => x.file === file);
  if (!o) {
    fs.mkdirSync(deps.dir, { recursive: true });
    o = { file, html: path.join(fs.mkdtempSync(path.join(deps.dir, 'md-')), path.basename(file) + '.html') };
    o.seen = () => { try { const p = write(o); deps.send('md:changed', { url: pathToFileURL(o.html).href, body: p.body, toc: nav(p.toc), raw: p.raw, info: `${path.basename(file)} · ${p.lines}줄` }); } catch { /* removed, or being replaced: the page stays as it was */ } };
    fs.watchFile(file, { interval: 700, persistent: false }, (a, b) => { if (a.mtimeMs && a.mtimeMs !== b.mtimeMs) o.seen(); }); // by time: an editor that replaces the file is seen too
    OPEN.set(pathToFileURL(o.html).href, o);
    if (OPEN.size > 10) { const [k, x] = OPEN.entries().next().value; fs.unwatchFile(x.file, undefined); OPEN.delete(k); }
  }
  write(o);
  return o.html;
}
// what a page of the pane shows: only one made here (a web page cannot pass itself off as a document). copied: came from another PC
const info = (url) => { const o = OPEN.get(String(url || '').split('#')[0]); return o ? { file: o.file, name: path.basename(o.file), copied: o.file.startsWith(deps.dir + path.sep) } : null; };
const init = (d) => { deps = d; };
const close = () => { for (const o of OPEN.values()) fs.unwatchFile(o.file); OPEN.clear(); };
module.exports = { MD, render, page, open, info, init, close, safeHtml };
