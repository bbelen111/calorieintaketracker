import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

/**
 * `src` is TypeScript. Specs and `src/tests` are still being converted, so
 * they are not covered yet.
 */
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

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

test('src holds no JavaScript outside the specs', () => {
  assert.deepEqual(
    listJavaScript('src'),
    [],
    'write new files in src as .ts or .tsx'
  );
});
