import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const JAVA_DIR = new URL(
  '../../android/app/src/main/java/com/energymap/tracker/',
  import.meta.url
);
const read = (file: string) => readFileSync(new URL(file, JAVA_DIR), 'utf8');
const mainActivity = read('MainActivity.java');
const registrations = [
  ...mainActivity.matchAll(/^\s*registerPlugin\((\w+)\.class\);/gm),
];

// Capacitor builds the bridge inside super.onCreate(), from the plugins
// registered so far. A later registerPlugin() call is silently ignored.
test('MainActivity registers its plugins before super.onCreate()', () => {
  const bridgeCreated = mainActivity.indexOf(
    'super.onCreate(savedInstanceState);'
  );

  assert.ok(bridgeCreated > 0);
  assert.ok(registrations.length > 0);
  for (const { index, 1: name } of registrations) {
    assert.ok(index < bridgeCreated, `${name} is registered too late`);
  }
});

test('MainActivity registers every app plugin the JavaScript side asks for', () => {
  const registeredNames = registrations.map(
    ([, name]) =>
      read(`${name}.java`).match(/@CapacitorPlugin\(name = "(\w+)"/)![1]
  );
  const services = new URL('../../src/services/', import.meta.url);
  const source = readdirSync(services)
    .filter((file) => /\.[jt]s$/.test(file) && !file.includes('.spec.'))
    .map((file) => readFileSync(new URL(file, services), 'utf8'))
    .join('\n');

  assert.deepEqual(registeredNames.toSorted(), [
    'HealthNutrition',
    'NotificationReliability',
    'WorkoutDetails',
  ]);
  for (const name of registeredNames) {
    assert.ok(source.includes(`'${name}'`), `${name} is not used`);
  }
});

const stripXmlComments = (xml: string) => {
  let result = '';
  let cursor = 0;
  while (cursor < xml.length) {
    const start = xml.indexOf('<!--', cursor);
    if (start === -1) {
      result += xml.slice(cursor);
      break;
    }
    result += xml.slice(cursor, start);
    const end = xml.indexOf('-->', start + 4);
    if (end === -1) {
      break;
    }
    cursor = end + 3;
  }
  return result;
};

test('AndroidManifest disables cloud backup and API 31+ D2D transfer for local health data', () => {
  const manifest = stripXmlComments(
    readFileSync(
      new URL(
        '../../android/app/src/main/AndroidManifest.xml',
        import.meta.url
      ),
      'utf8'
    )
  );
  assert.match(manifest, /<application\b[^>]*\sandroid:allowBackup="false"/);
  assert.match(
    manifest,
    /<application\b[^>]*\sandroid:dataExtractionRules="@xml\/data_extraction_rules"/
  );
  assert.match(manifest, /<application\b[^>]*\stools:targetApi="31"/);
});

test('data_extraction_rules.xml excludes local data from both cloud backup and device transfer', () => {
  const rules = stripXmlComments(
    readFileSync(
      new URL(
        '../../android/app/src/main/res/xml/data_extraction_rules.xml',
        import.meta.url
      ),
      'utf8'
    )
  );
  for (const section of ['cloud-backup', 'device-transfer']) {
    const match = rules.match(
      new RegExp(`<${section}\\b[^>]*>([\\s\\S]*?)</${section}>`)
    );
    assert.ok(match, `missing <${section}> section`);
    for (const domain of [
      'root',
      'file',
      'database',
      'sharedpref',
      'external',
    ]) {
      assert.match(
        match[1],
        new RegExp(`<exclude\\s+domain="${domain}"\\s+path="\\."\\s*/>`),
        `missing exclude for ${domain} in <${section}>`
      );
    }
  }
});

test('proguard-rules.pro keeps app activity, plugins, and background workout worker', () => {
  const rules = readFileSync(
    new URL('../../android/app/proguard-rules.pro', import.meta.url),
    'utf8'
  );
  for (const className of [
    'com.energymap.tracker.MainActivity',
    'com.energymap.tracker.HealthNutritionPlugin',
    'com.energymap.tracker.NotificationReliabilityPlugin',
    'com.energymap.tracker.WorkoutDetailsPlugin',
    'com.energymap.tracker.UnimportedWorkoutWorker',
  ]) {
    assert.ok(
      rules.includes(`-keep class ${className}`) ||
        rules.includes(`-keep public class ${className}`),
      `missing ProGuard keep rule for ${className}`
    );
  }
  assert.match(rules, /^-keepattributes\s+SourceFile,LineNumberTable/m);
});
