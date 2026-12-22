'use strict';
// after a release: dist/ keeps the installers of the newest `keep` versions. An older one goes (with its .sha256 · .blockmap) only
// when it was released (its tag exists: GitHub has the file); anything else in dist/ is left alone
const fs = require('fs'), path = require('path');
const NAME = /-(\d+)\.(\d+)\.(\d+)(?:-[\w-]+)?\.(?:dmg|exe)(?:\.sha256|\.blockmap)?$/i;
function pruneDist(dir, tags, keep = 3) {
  const files = fs.readdirSync(dir).map((f) => ({ f, v: NAME.exec(f)?.slice(1, 4).map(Number) })).filter((x) => x.v);
  const versions = [...new Map(files.map((x) => [x.v.join('.'), x.v])).values()].sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2]).map((v) => v.join('.'));
  const old = new Set(versions.slice(keep).filter((v) => tags.includes(`v${v}`)));
  for (const x of files) if (old.has(x.v.join('.'))) fs.rmSync(path.join(dir, x.f));
  return [...old];
}
module.exports = { pruneDist };
