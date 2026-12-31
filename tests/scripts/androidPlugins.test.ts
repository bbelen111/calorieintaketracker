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

test('AndroidManifest disables cloud backup for local health data', () => {
  const manifest = readFileSync(
    new URL('../../android/app/src/main/AndroidManifest.xml', import.meta.url),
    'utf8'
  );
  assert.match(manifest, /<application\b[^>]*\bandroid:allowBackup="false"/);
});
