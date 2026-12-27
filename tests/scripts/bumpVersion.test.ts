import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  applyVersionToAndroidGradle,
  applyVersionToIosPbxproj,
  applyVersionToPackageJson,
  applyVersionToPackageLock,
  applyVersionToPushRegistration,
  bumpVersionInDirectory,
  computeNextVersion,
  computeVersionCode,
  parseSemver,
} from '../../scripts/release/bump-version.ts';
import { parseJson } from '../helpers/parseJson.ts';

const SAMPLE_PACKAGE_JSON = `{
  "name": "energy-map-calculator",
  "private": true,
  "version": "0.1.0",
  "scripts": {
    "build": "vite build"
  }
}
`;

const SAMPLE_PACKAGE_LOCK = `{
  "name": "energy-map-calculator",
  "version": "0.1.0",
  "lockfileVersion": 3,
  "requires": true,
  "packages": {
    "": {
      "name": "energy-map-calculator",
      "version": "0.1.0",
      "dependencies": {
        "react": "^18.3.1"
      }
    },
    "node_modules/react": {
      "version": "18.3.1"
    }
  }
}
`;

const SAMPLE_ANDROID_GRADLE = `android {
    defaultConfig {
        applicationId "com.energymap.tracker"
        versionCode 1
        versionName "0.1.0"
    }
}
`;

const SAMPLE_IOS_PBXPROJ = `/* Debug */
\t\t\tbuildSettings = {
\t\t\t\tCURRENT_PROJECT_VERSION = 1;
\t\t\t\tMARKETING_VERSION = 1.0;
\t\t\t};
/* Release */
\t\t\tbuildSettings = {
\t\t\t\tCURRENT_PROJECT_VERSION = 1;
\t\t\t\tMARKETING_VERSION = 1.0;
\t\t\t};
`;

const SAMPLE_PUSH_REGISTRATION = `export const PUSH_INSTALLATION_ID_KEY = 'energyMapPushInstallationId';
export const APP_VERSION_LABEL = '0.1.0';
`;

function createTempRepoFixture(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'energy-map-bump-'));
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = join(dir, relPath);
    mkdirSync(dirname(absPath), { recursive: true });
    writeFileSync(absPath, content, 'utf8');
  }
  return dir;
}

test('parseSemver accepts X.Y.Z and vX.Y.Z and rejects invalid inputs', () => {
  assert.deepEqual(parseSemver('0.2.0'), {
    major: 0,
    minor: 2,
    patch: 0,
    version: '0.2.0',
  });
  assert.deepEqual(parseSemver('  v1.2.3  '), {
    major: 1,
    minor: 2,
    patch: 3,
    version: '1.2.3',
  });

  assert.throws(() => parseSemver('0.0.0'), /greater than 0\.0\.0/);
  assert.throws(() => parseSemver('1.2'), /strict X\.Y\.Z/);
  assert.throws(() => parseSemver('1.2.3-beta.1'), /strict X\.Y\.Z/);
  assert.throws(() => parseSemver('01.2.3'), /strict X\.Y\.Z/);
  assert.throws(() => parseSemver('1.100.0'), /must each be < 100/);
  assert.throws(() => parseSemver('1.0.100'), /must each be < 100/);
  assert.throws(() => parseSemver(123), /expected a string/);
});

test('computeVersionCode matches the Android release formula', () => {
  assert.equal(computeVersionCode('0.1.0'), 100);
  assert.equal(computeVersionCode('0.2.0'), 200);
  assert.equal(computeVersionCode('1.2.3'), 10203);
  assert.equal(computeVersionCode('v2.15.9'), 21509);
});

type PackageFile = {
  version: string;
  packages: Record<string, { version: string }>;
};

test('computeNextVersion handles patch, minor, major, and explicit versions', () => {
  assert.equal(computeNextVersion('0.1.0', 'patch'), '0.1.1');
  assert.equal(computeNextVersion('0.1.5', 'minor'), '0.2.0');
  assert.equal(computeNextVersion('0.2.5', 'major'), '1.0.0');
  assert.equal(computeNextVersion('0.1.0', 'v0.3.0'), '0.3.0');
  assert.throws(() => computeNextVersion('0.1.99', 'patch'), /reach 100/);
  assert.throws(() => computeNextVersion('0.99.0', 'minor'), /reach 100/);
});

test('applyVersionTo* helpers update target fields and fail loudly when missing', () => {
  const pkgNext = applyVersionToPackageJson(SAMPLE_PACKAGE_JSON, '0.2.0');
  assert.equal(parseJson<PackageFile>(pkgNext).version, '0.2.0');
  assert.throws(() => applyVersionToPackageJson('{}', '0.2.0'), /top-level/);

  const lockNext = applyVersionToPackageLock(SAMPLE_PACKAGE_LOCK, '0.2.0');
  const lockParsed = parseJson<PackageFile>(lockNext);
  assert.equal(lockParsed.version, '0.2.0');
  assert.equal(lockParsed.packages[''].version, '0.2.0');
  assert.equal(lockParsed.packages['node_modules/react'].version, '18.3.1');
  assert.throws(() => applyVersionToPackageLock('{}', '0.2.0'), /top-level/);
  assert.throws(
    () => applyVersionToPackageLock('{\n  "version": "0.1.0"\n}\n', '0.2.0'),
    /packages\[""\]/
  );

  const gradleNext = applyVersionToAndroidGradle(
    SAMPLE_ANDROID_GRADLE,
    '0.2.0',
    200
  );
  assert.match(gradleNext, /versionCode 200/);
  assert.match(gradleNext, /versionName "0\.2\.0"/);
  assert.throws(
    () => applyVersionToAndroidGradle('android {}', '0.2.0', 200),
    /versionCode/
  );
  assert.throws(
    () => applyVersionToAndroidGradle('versionCode 1', '0.2.0', 200),
    /versionName/
  );

  const iosNext = applyVersionToIosPbxproj(SAMPLE_IOS_PBXPROJ, '0.2.0', 200);
  assert.equal(iosNext.match(/CURRENT_PROJECT_VERSION = 200;/g)?.length, 2);
  assert.equal(iosNext.match(/MARKETING_VERSION = 0\.2\.0;/g)?.length, 2);
  assert.throws(
    () =>
      applyVersionToIosPbxproj('CURRENT_PROJECT_VERSION = 1;', '0.2.0', 200),
    /at least 2 CURRENT_PROJECT_VERSION/
  );
  assert.throws(
    () =>
      applyVersionToIosPbxproj(
        'CURRENT_PROJECT_VERSION = 1;\nCURRENT_PROJECT_VERSION = 1;\nMARKETING_VERSION = 1.0;',
        '0.2.0',
        200
      ),
    /at least 2 MARKETING_VERSION/
  );

  const pushNext = applyVersionToPushRegistration(
    SAMPLE_PUSH_REGISTRATION,
    '0.2.0'
  );
  assert.match(pushNext, /export const APP_VERSION_LABEL = '0\.2\.0';/);
  assert.throws(
    () => applyVersionToPushRegistration('export const OTHER = 1;', '0.2.0'),
    /APP_VERSION_LABEL/
  );
});

test('bumpVersionInDirectory supports dryRun, full bump, and codeOverride', () => {
  const dir = createTempRepoFixture({
    'package.json': SAMPLE_PACKAGE_JSON,
    'package-lock.json': SAMPLE_PACKAGE_LOCK,
    'android/app/build.gradle': SAMPLE_ANDROID_GRADLE,
    'ios/App/App.xcodeproj/project.pbxproj': SAMPLE_IOS_PBXPROJ,
    'src/services/pushRegistration.ts': SAMPLE_PUSH_REGISTRATION,
  });

  try {
    const dry = bumpVersionInDirectory(dir, 'minor', { dryRun: true });
    assert.equal(dry.previousVersion, '0.1.0');
    assert.equal(dry.version, '0.2.0');
    assert.equal(dry.versionCode, 200);
    assert.equal(dry.dryRun, true);
    assert.equal(dry.files.length, 5);
    assert.equal(
      parseJson<PackageFile>(readFileSync(join(dir, 'package.json'), 'utf8'))
        .version,
      '0.1.0'
    );

    const applied = bumpVersionInDirectory(dir, 'minor');
    assert.equal(applied.version, '0.2.0');
    assert.equal(applied.versionCode, 200);
    assert.equal(
      parseJson<PackageFile>(readFileSync(join(dir, 'package.json'), 'utf8'))
        .version,
      '0.2.0'
    );
    const lock = parseJson<PackageFile>(
      readFileSync(join(dir, 'package-lock.json'), 'utf8')
    );
    assert.equal(lock.version, '0.2.0');
    assert.equal(lock.packages[''].version, '0.2.0');
    assert.equal(lock.packages['node_modules/react'].version, '18.3.1');
    assert.match(
      readFileSync(join(dir, 'android/app/build.gradle'), 'utf8'),
      /versionCode 200[\s\S]*versionName "0\.2\.0"/
    );
    const pbx = readFileSync(
      join(dir, 'ios/App/App.xcodeproj/project.pbxproj'),
      'utf8'
    );
    assert.equal(pbx.match(/CURRENT_PROJECT_VERSION = 200;/g)?.length, 2);
    assert.equal(pbx.match(/MARKETING_VERSION = 0\.2\.0;/g)?.length, 2);
    assert.match(
      readFileSync(join(dir, 'src/services/pushRegistration.ts'), 'utf8'),
      /export const APP_VERSION_LABEL = '0\.2\.0';/
    );

    const overridden = bumpVersionInDirectory(dir, '0.3.0', {
      codeOverride: 999,
    } as unknown as Parameters<typeof bumpVersionInDirectory>[2]);
    assert.equal(overridden.version, '0.3.0');
    assert.equal(overridden.versionCode, 999);
    assert.match(
      readFileSync(join(dir, 'android/app/build.gradle'), 'utf8'),
      /versionCode 999/
    );
    assert.equal(
      readFileSync(
        join(dir, 'ios/App/App.xcodeproj/project.pbxproj'),
        'utf8'
      ).match(/CURRENT_PROJECT_VERSION = 999;/g)?.length,
      2
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
