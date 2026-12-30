import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildReleaseNotes,
  generateReleaseNotesFromGit,
  normalizeTag,
  parseCommitSubject,
} from '../../scripts/release/generate-release-notes.ts';

test('normalizeTag adds a leading v to bare versions and rejects bad input', () => {
  assert.equal(normalizeTag('0.3.0'), 'v0.3.0');
  assert.equal(normalizeTag('v1.2.3'), 'v1.2.3');
  assert.equal(normalizeTag('release-2026'), 'release-2026');
  assert.throws(() => normalizeTag('  '), /Invalid tag/);
  assert.throws(() => normalizeTag('v1 2'), /Invalid tag/);
});

test('parseCommitSubject reads conventional type, scope, breaking mark and PR suffix', () => {
  assert.deepEqual(parseCommitSubject('feat(sessions)!: add details (#54)'), {
    type: 'feat',
    scope: 'sessions',
    breaking: true,
    description: 'add details',
    prNumber: 54,
  });
  assert.deepEqual(parseCommitSubject('fix: leave the time off (#12)'), {
    type: 'fix',
    scope: null,
    breaking: false,
    description: 'leave the time off',
    prNumber: 12,
  });
  assert.deepEqual(parseCommitSubject('Make swipes smoother (#68)'), {
    type: 'other',
    scope: null,
    breaking: false,
    description: 'Make swipes smoother',
    prNumber: 68,
  });
});

test('buildReleaseNotes categorizes commits, links them and collapses internal work', () => {
  const notes = buildReleaseNotes({
    tag: '0.2.0',
    previousTag: 'v0.1.0',
    repoSlug: 'bbelen111/calorieintaketracker',
    commits: [
      { sha: 'aaaaaaa1', subject: 'feat(steps): color step progress' },
      { sha: 'bbbbbbb2', subject: 'fix(food): keep nutrients (#12)' },
      { sha: 'ccccccc3', subject: 'style(ui): tighten spacing' },
      { sha: 'ddddddd4', subject: 'perf(charts): draw fewer frames' },
      { sha: 'eeeeeee5', subject: 'feat!: drop legacy export' },
      { sha: 'fffffff6', subject: 'refactor: move things around' },
      { sha: '11111117', subject: 'Convert services to TypeScript (#58)' },
      { sha: '22222228', subject: 'chore(release): bump version to v0.2.0' },
    ],
  });

  assert.match(
    notes,
    /### Breaking Changes\n\n- Drop legacy export \(\[eeeeeee\]\(https:\/\/github\.com\/bbelen111\/calorieintaketracker\/commit\/eeeeeee5\)\)/
  );
  assert.match(
    notes,
    /### New Features\n\n- \*\*steps:\*\* Color step progress \(\[aaaaaaa\]\(https:\/\/github\.com\/bbelen111\/calorieintaketracker\/commit\/aaaaaaa1\)\)/
  );
  assert.doesNotMatch(notes, /New Features[\s\S]*Drop legacy export/);
  assert.match(
    notes,
    /### Fixes\n\n- \*\*food:\*\* Keep nutrients \(\[#12\]\(https:\/\/github\.com\/bbelen111\/calorieintaketracker\/pull\/12\)\)/
  );
  assert.match(
    notes,
    /### Improvements & Polish\n\n- \*\*ui:\*\* Tighten spacing/
  );
  assert.match(notes, /- \*\*charts:\*\* Draw fewer frames/);
  assert.match(
    notes,
    /### Other Changes\n\n- Convert services to TypeScript \(\[#58\]\(https:\/\/github\.com\/bbelen111\/calorieintaketracker\/pull\/58\)\)/
  );
  assert.match(
    notes,
    /### Under the Hood\n\n- 1 internal refactor, test, docs or maintenance change/
  );
  assert.doesNotMatch(notes, /bump version to v0\.2\.0/);
  assert.match(notes, /### Install\n\nDownload `energy-map-v0\.2\.0\.apk`/);
  assert.match(
    notes,
    /\*\*Full Changelog\*\*: \[v0\.1\.0\.\.\.v0\.2\.0\]\(https:\/\/github\.com\/bbelen111\/calorieintaketracker\/compare\/v0\.1\.0\.\.\.v0\.2\.0\)/
  );
});

test('buildReleaseNotes handles no previous tag and no user-facing changes', () => {
  const notes = buildReleaseNotes({
    tag: 'v0.1.0',
    previousTag: null,
    repoSlug: null,
    commits: [{ sha: 'abcdef1', subject: 'refactor: internal cleanup' }],
  });

  assert.match(notes, /### Under the Hood/);
  assert.doesNotMatch(notes, /Full Changelog/);
  assert.doesNotMatch(notes, /https:\/\/github\.com\//);
  assert.match(notes, /energy-map-v0\.1\.0\.apk/);
});

test('generateReleaseNotesFromGit uses the previous reachable tag by default', () => {
  const dir = mkdtempSync(join(tmpdir(), 'energy-map-notes-'));
  const git = (args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  const commit = (subject: string) => {
    git(['commit', '--allow-empty', '-m', subject]);
  };

  try {
    git(['init']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Test User']);
    commit('feat: initial release');
    git(['tag', 'v0.1.0']);
    commit('fix(tracker): bug');
    commit('refactor: cleanup');
    git(['tag', 'v0.2.0']);

    const notes = generateReleaseNotesFromGit(dir, {
      tag: '0.2.0',
      repoSlug: 'bbelen111/calorieintaketracker',
      to: 'v0.2.0',
    });

    assert.match(notes, /### Fixes\n\n- \*\*tracker:\*\* Bug/);
    assert.match(
      notes,
      /1 internal refactor, test, docs or maintenance change/
    );
    assert.doesNotMatch(notes, /Initial release/);
    assert.match(notes, /compare\/v0\.1\.0\.\.\.v0\.2\.0/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('generateReleaseNotesFromGit previews an untagged version from HEAD', () => {
  const dir = mkdtempSync(join(tmpdir(), 'energy-map-notes-'));
  const git = (args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  const commit = (subject: string) => {
    git(['commit', '--allow-empty', '-m', subject]);
  };

  try {
    git(['init']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Test User']);
    commit('feat: initial release');
    git(['tag', 'v0.2.0']);
    commit('feat(header): redesign app header');

    const notes = generateReleaseNotesFromGit(dir, {
      tag: 'v0.3.0',
      from: 'v0.2.0',
      repoSlug: 'bbelen111/calorieintaketracker',
    });

    assert.match(
      notes,
      /### New Features\n\n- \*\*header:\*\* Redesign app header/
    );
    assert.doesNotMatch(notes, /Initial release/);
    assert.match(notes, /energy-map-v0\.3\.0\.apk/);
    assert.match(notes, /compare\/v0\.2\.0\.\.\.v0\.3\.0/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
