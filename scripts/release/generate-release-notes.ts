#!/usr/bin/env node
/**
 * Builds categorized GitHub Release notes from Conventional Commit subjects
 * between the previous release tag and the current tag.
 *
 * Usage:
 *   npm run release:notes -- <tag> [--from <tag>] [--to <ref>] [--repo <owner/name>] [--output <file>]
 *
 * Examples:
 *   npm run release:notes -- v0.2.0 --from v0.1.0
 *   npm run release:notes -- v0.2.0 --output release-notes.md
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface ReleaseCommit {
  sha: string;
  subject: string;
}

export interface ParsedCommitSubject {
  type: string;
  scope: string | null;
  breaking: boolean;
  description: string;
  prNumber: number | null;
}

export interface ReleaseNotesOptions {
  tag: string;
  previousTag: string | null;
  repoSlug: string | null;
  commits: ReleaseCommit[];
}

export interface GenerateReleaseNotesOptions {
  tag: string;
  from?: string | null;
  to?: string | null;
  repoSlug?: string | null;
}

const CONVENTIONAL_SUBJECT = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s+(.+)$/;
const PR_SUFFIX = /\s+\(#(\d+)\)$/;
const INTERNAL_TYPES = new Set([
  'refactor',
  'docs',
  'test',
  'ci',
  'build',
  'chore',
]);

export function normalizeTag(input: string) {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    throw new Error(
      `Invalid tag "${input}": expected a single tag like v1.2.3`
    );
  }
  return /^\d/.test(trimmed) ? `v${trimmed}` : trimmed;
}

export function parseCommitSubject(subject: string): ParsedCommitSubject {
  const trimmed = subject.trim();
  const match = CONVENTIONAL_SUBJECT.exec(trimmed);
  const rawDescription = match ? match[4].trim() : trimmed;
  const prMatch = PR_SUFFIX.exec(rawDescription);
  const description = prMatch
    ? rawDescription.slice(0, prMatch.index).trim()
    : rawDescription;

  if (!match) {
    return {
      type: 'other',
      scope: null,
      breaking: false,
      description,
      prNumber: prMatch ? Number(prMatch[1]) : null,
    };
  }

  return {
    type: match[1].toLowerCase(),
    scope: match[2]?.trim() || null,
    breaking: match[3] === '!',
    description,
    prNumber: prMatch ? Number(prMatch[1]) : null,
  };
}

function isReleaseBumpCommit(parsed: ParsedCommitSubject) {
  return parsed.type === 'chore' && parsed.scope === 'release';
}

function capFirst(text: string) {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function repoBaseUrl(repoSlug: string | null) {
  if (!repoSlug) return null;
  const slug = repoSlug
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  if (!slug) return null;
  return `https://github.com/${slug}`;
}

function formatCommitBullet(
  commit: ReleaseCommit,
  parsed: ParsedCommitSubject,
  baseUrl: string | null
) {
  const description = capFirst(parsed.description);
  const scope = parsed.scope ? `**${parsed.scope}:** ` : '';
  let link = '';
  if (baseUrl) {
    if (parsed.prNumber !== null) {
      link = ` ([#${parsed.prNumber}](${baseUrl}/pull/${parsed.prNumber}))`;
    } else {
      link = ` ([${commit.sha.slice(0, 7)}](${baseUrl}/commit/${commit.sha}))`;
    }
  }
  return `- ${scope}${description}${link}`;
}

export function buildReleaseNotes({
  tag,
  previousTag,
  repoSlug,
  commits,
}: ReleaseNotesOptions) {
  const normalizedTag = normalizeTag(tag);
  const baseUrl = repoBaseUrl(repoSlug);
  const breaking: string[] = [];
  const features: string[] = [];
  const fixes: string[] = [];
  const improvements: string[] = [];
  const other: string[] = [];
  let internalCount = 0;

  for (const commit of commits) {
    const parsed = parseCommitSubject(commit.subject);
    if (isReleaseBumpCommit(parsed)) continue;

    if (parsed.breaking) {
      breaking.push(formatCommitBullet(commit, parsed, baseUrl));
    } else if (parsed.type === 'feat') {
      features.push(formatCommitBullet(commit, parsed, baseUrl));
    } else if (parsed.type === 'fix') {
      fixes.push(formatCommitBullet(commit, parsed, baseUrl));
    } else if (
      parsed.type === 'perf' ||
      parsed.type === 'style' ||
      parsed.type === 'revert'
    ) {
      improvements.push(formatCommitBullet(commit, parsed, baseUrl));
    } else if (INTERNAL_TYPES.has(parsed.type)) {
      internalCount += 1;
    } else {
      other.push(formatCommitBullet(commit, parsed, baseUrl));
    }
  }

  const sections: string[] = [];
  if (breaking.length > 0) {
    sections.push(['### Breaking Changes', '', ...breaking].join('\n'));
  }
  if (features.length > 0) {
    sections.push(['### New Features', '', ...features].join('\n'));
  }
  if (fixes.length > 0) {
    sections.push(['### Fixes', '', ...fixes].join('\n'));
  }
  if (improvements.length > 0) {
    sections.push(
      ['### Improvements & Polish', '', ...improvements].join('\n')
    );
  }
  if (other.length > 0) {
    sections.push(['### Other Changes', '', ...other].join('\n'));
  }
  if (internalCount > 0) {
    const noun =
      internalCount === 1
        ? 'internal refactor, test, docs or maintenance change'
        : 'internal refactors, tests, docs and maintenance changes';
    sections.push(
      [
        '### Under the Hood',
        '',
        `- ${internalCount} ${noun} (not listed individually).`,
      ].join('\n')
    );
  }
  if (sections.length === 0) {
    sections.push('No user-facing changes.');
  }

  sections.push(
    [
      '### Install',
      '',
      `Download \`energy-map-${normalizedTag}.apk\` from the Assets section below — a signed release build with developer tools stripped out.`,
    ].join('\n')
  );

  if (previousTag) {
    if (baseUrl) {
      sections.push(
        `**Full Changelog**: [${previousTag}...${normalizedTag}](${baseUrl}/compare/${previousTag}...${normalizedTag})`
      );
    } else {
      sections.push(`**Full Changelog**: ${previousTag}...${normalizedTag}`);
    }
  }

  return `${sections.join('\n\n')}\n`;
}

function runGit(rootDir: string, args: string[]) {
  return execFileSync('git', args, {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function readCommits(
  rootDir: string,
  previousTag: string | null,
  toRef: string
): ReleaseCommit[] {
  const range = previousTag ? `${previousTag}..${toRef}` : toRef;
  const output = runGit(rootDir, [
    'log',
    '--no-merges',
    '--pretty=format:%h%x09%s',
    range,
  ]);
  const commits: ReleaseCommit[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const tabIndex = line.indexOf('\t');
    if (tabIndex < 0) continue;
    commits.push({
      sha: line.slice(0, tabIndex).trim(),
      subject: line.slice(tabIndex + 1).trim(),
    });
  }
  return commits;
}

function refExists(rootDir: string, ref: string) {
  try {
    runGit(rootDir, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

export function detectPreviousTag(rootDir: string, toRef: string) {
  try {
    const tag = runGit(rootDir, [
      'describe',
      '--tags',
      '--abbrev=0',
      `${toRef}^`,
    ]).trim();
    return tag || null;
  } catch {
    return null;
  }
}

function detectRepoSlug(rootDir: string) {
  const fromEnv = process.env.GITHUB_REPOSITORY?.trim();
  if (fromEnv) return fromEnv;
  try {
    const remote = runGit(rootDir, ['remote', 'get-url', 'origin']).trim();
    const match = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i.exec(remote);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function generateReleaseNotesFromGit(
  rootDir: string,
  { tag, from = null, to = null, repoSlug = null }: GenerateReleaseNotesOptions
) {
  const normalizedTag = normalizeTag(tag);
  // Previewing before the tag exists: read up to HEAD, but keep the future tag
  // in the install line and compare link.
  const toRef =
    to ?? (refExists(rootDir, normalizedTag) ? normalizedTag : 'HEAD');
  const previousTag = from ?? detectPreviousTag(rootDir, toRef);
  const commits = readCommits(rootDir, previousTag, toRef);
  const slug = repoSlug ?? detectRepoSlug(rootDir);
  return buildReleaseNotes({
    tag: normalizedTag,
    previousTag,
    repoSlug: slug,
    commits,
  });
}

function optionValue(argv: string[], index: number, name: string) {
  const arg = argv[index];
  if (arg === name) {
    const value = argv[index + 1];
    if (!value || value.startsWith('-')) {
      throw new Error(`Option ${name} requires a value`);
    }
    return { value, consumed: 1 };
  }
  if (arg.startsWith(`${name}=`)) {
    const value = arg.slice(name.length + 1);
    if (!value) {
      throw new Error(`Option ${name} requires a value`);
    }
    return { value, consumed: 0 };
  }
  return null;
}

function parseCliArgs(argv: string[]) {
  let tag: string | null = null;
  let from: string | null = null;
  let to: string | null = null;
  let repoSlug: string | null = null;
  let output: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('-')) {
      let matched = false;
      const options: {
        name: string;
        assign: (value: string) => void;
      }[] = [
        {
          name: '--from',
          assign: (value) => {
            from = value;
          },
        },
        {
          name: '--to',
          assign: (value) => {
            to = value;
          },
        },
        {
          name: '--repo',
          assign: (value) => {
            repoSlug = value;
          },
        },
        {
          name: '--output',
          assign: (value) => {
            output = value;
          },
        },
      ];
      for (const option of options) {
        const read = optionValue(argv, i, option.name);
        if (!read) continue;
        option.assign(read.value);
        i += read.consumed;
        matched = true;
        break;
      }
      if (!matched) {
        throw new Error(`Unknown option: ${arg}`);
      }
    } else if (tag === null) {
      tag = arg;
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
  }

  if (!tag) {
    throw new Error('Missing required <tag> argument');
  }

  return { tag, from, to, repoSlug, output };
}

function printUsage() {
  console.error(
    'Usage: npm run release:notes -- <tag> [--from <tag>] [--to <ref>] [--repo <owner/name>] [--output <file>]'
  );
}

function main() {
  let args;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${(error as Error).message}`);
    printUsage();
    process.exit(1);
  }

  try {
    const notes = generateReleaseNotesFromGit(ROOT, {
      tag: args.tag,
      from: args.from,
      to: args.to,
      repoSlug: args.repoSlug,
    });
    if (args.output) {
      const outputPath = resolve(process.cwd(), args.output);
      writeFileSync(outputPath, notes, 'utf8');
      console.log(`Wrote release notes to ${outputPath}`);
    } else {
      process.stdout.write(notes);
    }
  } catch (error) {
    console.error(`Error: ${(error as Error).message}`);
    process.exit(1);
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
