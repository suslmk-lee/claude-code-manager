'use strict';
// The GitHub Release body (the app's update dialog shows it as 바뀐 점), written from commit subjects: a "## vX.Y.Z · 날짜"
// section for each of the last `count` versions, so someone who skipped versions sees all of it (update.js notesSince keeps the
// ones newer than theirs). feat → 새 기능, fix → 고친 점, the rest → 그 밖의 변경; version bumps ("Version: …") and merges are left out.
//   node scripts/release-notes.js [version]   (release.js calls releaseNotes with the commit it tags)
const { execFileSync } = require('child_process');
const { newer } = require('../src/update');
const MAX = 12; // lines per group, the rest as "외 N건"
const GROUPS = [['새 기능', /^feat\b/], ['고친 점', /^fix\b/], ['그 밖의 변경', /./]];

function releaseNotes({ version, ref = 'HEAD', count = 5, cwd = process.cwd(), date = new Date().toISOString().slice(0, 10) }) {
  const git = (...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const tag = `v${version}`;
  const older = git('tag', '--list', 'v*.*.*', '--sort=-v:refname').split('\n').filter((t) => t && newer(t, version));
  const heads = [{ name: tag, ref, date }, ...older.slice(0, count).map((t) => ({ name: t, ref: t, date: git('log', '-1', '--format=%cs', t) }))];
  const out = [];
  for (let i = 0; i < Math.min(count, heads.length); i++) {
    const h = heads[i], prev = heads[i + 1];
    const subjects = git('log', '--no-merges', '--format=%s', prev ? `${prev.ref}..${h.ref}` : h.ref).split('\n').filter((s) => s && !/^Version: /.test(s));
    out.push(`## ${h.name} · ${h.date}`);
    for (const [title, re] of GROUPS) {
      const lines = [...new Set(subjects)].filter((s) => GROUPS.find(([, r]) => r.test(s))[1] === re).map((s) => s.replace(/^[a-zA-Z]+(\([^)]*\))?!?:\s*/, ''));
      if (lines.length) out.push('', `### ${title}`, ...lines.slice(0, MAX).map((s) => `- ${s}`), ...(lines.length > MAX ? [`- 외 ${lines.length - MAX}건`] : []));
    }
    if (!subjects.length) out.push('', '- 내부 정리');
    out.push('');
  }
  return out.join('\n').trim() + '\n';
}
module.exports = { releaseNotes };
if (require.main === module) process.stdout.write(releaseNotes({ version: process.argv[2] || require('../package.json').version }));
