'use strict';
// scripts/release-notes.js on a throwaway repo: a section per version, feat · fix · the rest grouped, bumps and repeats left out
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { releaseNotes } = require('../scripts/release-notes');

test('release notes: one section per version since the last tags, grouped by feat / fix / other', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ccm-notes-'));
  const git = (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  const commit = (m) => git('commit', '-q', '--allow-empty', '-m', m);
  try {
    git('init', '-q');
    commit('feat: 처음'); git('tag', 'v0.1.1');
    commit('fix(tab): 탭 고침'); commit('Version: dev at 0.1.2 (로컬 설치)'); git('tag', 'v0.1.2');
    commit('feat(group): 묶음 여러 개'); commit('fix(remote): 원격 탭'); commit('fix(remote): 원격 탭'); commit('docs: 설명');
    const notes = releaseNotes({ version: '0.1.3', cwd, date: '2026-12-09', count: 2 });
    const day = git('log', '-1', '--format=%cs', 'v0.1.2').trim();
    assert.equal(notes, [
      '## v0.1.3 · 2026-12-09', '', '### 새 기능', '- 묶음 여러 개', '', '### 고친 점', '- 원격 탭', '', '### 그 밖의 변경', '- 설명', '',
      `## v0.1.2 · ${day}`, '', '### 고친 점', '- 탭 고침', ''].join('\n'));
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
});
