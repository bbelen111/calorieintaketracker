import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

/**
 * Everything outside the ESLint and PostCSS configs is TypeScript. A `.spec.js`
 * file would not even run: Vitest only collects `.spec.ts` and `.spec.tsx`.
 */
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const listJavaScript = (folder: string): string[] =>
  readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return listJavaScript(path);
    return /\.[cm]?jsx?$/.test(entry.name) ? [path] : [];
  });

for (const folder of ['src', 'tests', 'api', 'scripts']) {
  test(`${folder} holds no JavaScript`, () => {
    assert.deepEqual(
      listJavaScript(folder),
      [],
      `write new files in ${folder} as .ts or .tsx`
    );
  });
}
