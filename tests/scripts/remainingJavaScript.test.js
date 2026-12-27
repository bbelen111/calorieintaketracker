import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

/**
 * Guard for the move to TypeScript: `src` gains no new JavaScript, and a
 * converted file leaves the list for good. Specs and `src/tests` are not
 * covered yet.
 */
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const LIST = 'tests/fixtures/remainingJavaScript.json';

const listJavaScript = (folder) =>
  readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) {
      return path === 'src/tests' ? [] : listJavaScript(path);
    }
    return /\.jsx?$/.test(entry.name) && !/\.spec\./.test(entry.name)
      ? [path]
      : [];
  });

test('no JavaScript file is added to src', () => {
  const allowed = new Set(JSON.parse(readFileSync(join(ROOT, LIST), 'utf8')));
  const added = listJavaScript('src').filter((path) => !allowed.has(path));

  assert.deepEqual(added, [], 'write new files in src as .ts or .tsx');
});

test('the list of remaining JavaScript files only holds files that exist', () => {
  const present = new Set(listJavaScript('src'));
  const stale = JSON.parse(readFileSync(join(ROOT, LIST), 'utf8')).filter(
    (path) => !present.has(path)
  );

  assert.deepEqual(stale, [], `remove converted files from ${LIST}`);
});
