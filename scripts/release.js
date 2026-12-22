// npm run release [--no-dist] [--no-commit] — build this platform's installer (dist), commit the version bump, then publish a
// GitHub Release tagged v<version> with the installer attached. The app polls that feed and offers the update in its header.
// Needs `gh` logged in. If the tag's release already exists (the other platform published first) the file is just added.
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const argv = process.argv.slice(2)
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts })
// sync-sdk first: local installs don't commit its pin, so the release commit carries it
if (!argv.includes('--no-dist') && (run('node', ['scripts/sync-sdk.js']).status || run('node', ['scripts/dist.js']).status)) process.exit(1)
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
const tag = `v${version}`
const installers = fs.readdirSync(path.join(root, 'dist')).filter((f) => f.includes(version) && /\.(dmg|exe)$/i.test(f)).map((f) => path.join('dist', f))
if (!installers.length) { console.error(`release: no installer for ${version} in dist/`); process.exit(1) }
// each installer with its <name>.sha256 (shasum format): the app checks the download against it before installing (update.js)
const sum = (f) => require('crypto').createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex')
for (const f of installers) fs.writeFileSync(path.join(root, `${f}.sha256`), `${sum(f)}  ${path.basename(f)}\n`)
const files = installers.flatMap((f) => [f, `${f}.sha256`])
if (!argv.includes('--no-commit')) { // the tag should point at the commit that carries this version
  run('git', ['add', 'package.json', 'package-lock.json'])
  if (spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: root }).status) run('git', ['commit', '-q', '-m', `Version: repo at ${tag} (released)`])
  if (run('git', ['push', '-q', 'origin', 'HEAD']).status) process.exit(1)
}
const exists = spawnSync('gh', ['release', 'view', tag], { cwd: root, stdio: 'ignore' }).status === 0
const sha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim() // without --target a new tag lands on the default branch (main), not on what was built
// a new release's body: 바뀐 점 from the commit subjects (scripts/release-notes.js), the app's update dialog shows it
const notesFile = path.join(root, 'dist', 'release-notes.md')
if (!exists) { spawnSync('git', ['fetch', '-q', '--tags'], { cwd: root }); fs.writeFileSync(notesFile, require('./release-notes').releaseNotes({ version, ref: sha, cwd: root })) }
const r = exists ? run('gh', ['release', 'upload', tag, ...files, '--clobber'])
  : run('gh', ['release', 'create', tag, ...files, '--title', tag, '--notes-file', notesFile, '--target', sha])
if (!r.status) console.log(`${exists ? 'added to' : 'published'} release ${tag}: ${files.join(', ')}`)
if (!r.status) try { // only after the upload; a failure here does not fail the release
  const tags = spawnSync('git', ['tag', '-l', 'v*'], { cwd: root, encoding: 'utf8' }).stdout.split('\n')
  const gone = require('./prune-dist').pruneDist(path.join(root, 'dist'), tags)
  if (gone.length) console.log(`dist: removed old installers ${gone.join(', ')}`)
} catch (e) { console.error(`dist: old installers not removed: ${e.message}`) }
process.exit(r.status == null ? 1 : r.status)
