#!/usr/bin/env node
/**
 * Bumps the app version across all canonical version locations in one step:
 *   - package.json
 *   - package-lock.json (when present)
 *   - android/app/build.gradle (versionCode + versionName)
 *   - ios/App/App.xcodeproj/project.pbxproj (CURRENT_PROJECT_VERSION + MARKETING_VERSION)
 *   - src/services/pushRegistration.ts (APP_VERSION_LABEL)
 *
 * Usage:
 *   npm run version:bump -- <version | patch | minor | major> [--dry-run] [--code <int>]
 *
 * Examples:
 *   npm run version:bump -- patch
 *   npm run version:bump -- minor --dry-run
 *   npm run version:bump -- 0.2.0
 *   npm run version:bump -- v1.2.3 --code 10203
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAX_VERSION_CODE = 2_100_000_000;

export function parseSemver(input: unknown) {
  if (typeof input !== 'string') {
    throw new Error(
      `Invalid version "${input}": expected a string like "0.2.0"`
    );
  }

  const normalized = input.trim().replace(/^v/, '');
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(normalized);
  if (!match) {
    throw new Error(
      `Invalid version "${input}": expected strict X.Y.Z (or vX.Y.Z) semver`
    );
  }

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);

  if (major === 0 && minor === 0 && patch === 0) {
    throw new Error(
      'Invalid version "0.0.0": version must be greater than 0.0.0'
    );
  }
  if (minor >= 100 || patch >= 100) {
    throw new Error(
      `Invalid version "${normalized}": minor and patch must each be < 100 to keep versionCode strictly monotonic`
    );
  }

  return { major, minor, patch, version: `${major}.${minor}.${patch}` };
}

export function computeVersionCode(version: string) {
  const { major, minor, patch } = parseSemver(version);
  return major * 10000 + minor * 100 + patch;
}

export function computeNextVersion(currentVersion: string, spec: unknown) {
  const current = parseSemver(currentVersion);
  const trimmed = typeof spec === 'string' ? spec.trim() : '';

  if (trimmed === 'patch') {
    if (current.patch + 1 >= 100) {
      throw new Error(
        `Cannot bump patch from ${current.version}: patch would reach 100 (bump minor instead)`
      );
    }
    return `${current.major}.${current.minor}.${current.patch + 1}`;
  }

  if (trimmed === 'minor') {
    if (current.minor + 1 >= 100) {
      throw new Error(
        `Cannot bump minor from ${current.version}: minor would reach 100 (bump major instead)`
      );
    }
    return `${current.major}.${current.minor + 1}.0`;
  }

  if (trimmed === 'major') {
    return `${current.major + 1}.0.0`;
  }

  return parseSemver(trimmed).version;
}

function validateVersionCode(versionCode: number) {
  if (
    !Number.isInteger(versionCode) ||
    versionCode < 1 ||
    versionCode > MAX_VERSION_CODE
  ) {
    throw new Error(
      `Invalid versionCode "${versionCode}": expected an integer between 1 and ${MAX_VERSION_CODE}`
    );
  }
}

/** The fields read back from package.json and package-lock.json. */
interface PackageVersions {
  version?: string;
  packages?: Record<string, { version?: string }>;
}

const parseVersions = (text: string) => JSON.parse(text) as PackageVersions;

export function applyVersionToPackageJson(text: string, version: string) {
  const pattern = /^ {2}"version": "[^"]+"/m;
  if (!pattern.test(text)) {
    throw new Error(
      'Could not locate top-level "version" field in package.json'
    );
  }

  const next = text.replace(pattern, `  "version": "${version}"`);
  const parsed = parseVersions(next);
  if (parsed.version !== version) {
    throw new Error(
      `Failed to verify updated version in package.json (got "${parsed.version}")`
    );
  }
  return next;
}

export function applyVersionToPackageLock(text: string, version: string) {
  const rootPattern = /^ {2}"version": "[^"]+"/m;
  if (!rootPattern.test(text)) {
    throw new Error(
      'Could not locate top-level "version" field in package-lock.json'
    );
  }

  let next = text.replace(rootPattern, `  "version": "${version}"`);

  const rootPkgPattern =
    /("packages"\s*:\s*\{\s*""\s*:\s*\{[^{}]*?"version"\s*:\s*")[^"]+(")/s;
  if (!rootPkgPattern.test(next)) {
    throw new Error(
      'Could not locate packages[""].version field in package-lock.json'
    );
  }

  next = next.replace(rootPkgPattern, `$1${version}$2`);

  const parsed = parseVersions(next);
  if (
    parsed.version !== version ||
    parsed.packages?.['']?.version !== version
  ) {
    throw new Error(
      'Failed to verify updated root and packages[""] versions in package-lock.json'
    );
  }
  return next;
}

export function applyVersionToAndroidGradle(
  text: string,
  version: string,
  versionCode: number
) {
  validateVersionCode(versionCode);

  const codePattern = /\bversionCode\s+\d+/;
  if (!codePattern.test(text)) {
    throw new Error('Could not locate versionCode in android/app/build.gradle');
  }

  const namePattern = /\bversionName\s+"[^"]+"/;
  if (!namePattern.test(text)) {
    throw new Error('Could not locate versionName in android/app/build.gradle');
  }

  return text
    .replace(codePattern, `versionCode ${versionCode}`)
    .replace(namePattern, `versionName "${version}"`);
}

export function applyVersionToIosPbxproj(
  text: string,
  version: string,
  versionCode: number
) {
  validateVersionCode(versionCode);

  const codePattern = /\bCURRENT_PROJECT_VERSION\s*=\s*\d+;/g;
  const codeMatches = text.match(codePattern) ?? [];
  if (codeMatches.length < 2) {
    throw new Error(
      `Expected at least 2 CURRENT_PROJECT_VERSION entries in project.pbxproj, found ${codeMatches.length}`
    );
  }

  const marketingPattern = /\bMARKETING_VERSION\s*=\s*[^;\r\n]+;/g;
  const marketingMatches = text.match(marketingPattern) ?? [];
  if (marketingMatches.length < 2) {
    throw new Error(
      `Expected at least 2 MARKETING_VERSION entries in project.pbxproj, found ${marketingMatches.length}`
    );
  }

  return text
    .replace(codePattern, `CURRENT_PROJECT_VERSION = ${versionCode};`)
    .replace(marketingPattern, `MARKETING_VERSION = ${version};`);
}

export function applyVersionToPushRegistration(text: string, version: string) {
  const pattern = /export const APP_VERSION_LABEL = '[^']+';/;
  if (!pattern.test(text)) {
    throw new Error(
      'Could not locate APP_VERSION_LABEL constant in src/services/pushRegistration.ts'
    );
  }

  return text.replace(
    pattern,
    `export const APP_VERSION_LABEL = '${version}';`
  );
}

export function bumpVersionInDirectory(
  rootDir: string,
  spec: string,
  {
    dryRun = false,
    codeOverride = null,
  }: { dryRun?: boolean; codeOverride?: number | null } = {}
) {
  const pkgPath = join(rootDir, 'package.json');
  const pkgText = readFileSync(pkgPath, 'utf8');
  const previousVersion = parseVersions(pkgText).version ?? '';

  const version = computeNextVersion(previousVersion, spec);
  const versionCode = codeOverride ?? computeVersionCode(version);
  validateVersionCode(versionCode);

  const targets = [
    {
      relPath: 'package.json',
      required: true,
      transform: (text: string) => applyVersionToPackageJson(text, version),
    },
    {
      relPath: 'package-lock.json',
      required: false,
      transform: (text: string) => applyVersionToPackageLock(text, version),
    },
    {
      relPath: 'android/app/build.gradle',
      required: true,
      transform: (text: string) =>
        applyVersionToAndroidGradle(text, version, versionCode),
    },
    {
      relPath: 'ios/App/App.xcodeproj/project.pbxproj',
      required: true,
      transform: (text: string) =>
        applyVersionToIosPbxproj(text, version, versionCode),
    },
    {
      relPath: 'src/services/pushRegistration.ts',
      required: true,
      transform: (text: string) =>
        applyVersionToPushRegistration(text, version),
    },
  ];

  // Transform every file in memory first so a failure never leaves partial writes.
  const updates: { relPath: string; absPath: string; content: string }[] = [];
  for (const target of targets) {
    const absPath = join(rootDir, target.relPath);
    if (!existsSync(absPath)) {
      if (target.required) {
        throw new Error(`Required version file not found: ${target.relPath}`);
      }
      continue;
    }

    const currentText = readFileSync(absPath, 'utf8');
    const nextText = target.transform(currentText);
    updates.push({ relPath: target.relPath, absPath, content: nextText });
  }

  if (!dryRun) {
    for (const update of updates) {
      writeFileSync(update.absPath, update.content, 'utf8');
    }
  }

  return {
    previousVersion,
    version,
    versionCode,
    dryRun,
    files: updates.map((update) => update.relPath),
  };
}

function parseCliArgs(argv: string[]) {
  let spec: string | null = null;
  let dryRun = false;
  let codeOverride: number | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--code') {
      const value = argv[i + 1];
      if (!value || !/^\d+$/.test(value)) {
        throw new Error('Option --code requires a positive integer value');
      }
      codeOverride = Number(value);
      i += 1;
    } else if (arg.startsWith('--code=')) {
      const value = arg.slice('--code='.length);
      if (!/^\d+$/.test(value)) {
        throw new Error('Option --code requires a positive integer value');
      }
      codeOverride = Number(value);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (spec === null) {
      spec = arg;
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
  }

  if (!spec) {
    throw new Error(
      'Missing required <version | patch | minor | major> argument'
    );
  }

  return { spec, dryRun, codeOverride };
}

function printUsage() {
  console.error(
    'Usage: npm run version:bump -- <version | patch | minor | major> [--dry-run] [--code <int>]'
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
    const result = bumpVersionInDirectory(ROOT, args.spec, {
      dryRun: args.dryRun,
      codeOverride: args.codeOverride,
    });

    const verb = result.dryRun ? 'Would update' : 'Updated';
    console.log(
      `${result.previousVersion} -> ${result.version} (build ${result.versionCode})${result.dryRun ? ' [dry-run]' : ''}`
    );
    console.log(`${verb} ${result.files.length} file(s):`);
    for (const file of result.files) {
      console.log(`  - ${file}`);
    }

    if (!result.dryRun) {
      console.log('\nNext steps:');
      console.log(`  git add ${result.files.join(' ')}`);
      console.log(
        `  git commit -m "chore(release): bump version to v${result.version}"`
      );
      console.log(`  git tag v${result.version}`);
      console.log(`  git push origin main v${result.version}`);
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
