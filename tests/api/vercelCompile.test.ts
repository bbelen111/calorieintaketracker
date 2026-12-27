import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

// Vercel compiles each endpoint on its own with `api/tsconfig.json` and runs
// the result as `.js`. A `.ts` import left in the output fails to load there,
// while every local check still passes.
const API = fileURLToPath(new URL('../../api', import.meta.url));

test('endpoints compile to code without .ts imports', () => {
  const { config, error } = ts.readConfigFile(
    join(API, 'tsconfig.json'),
    ts.sys.readFile
  );
  assert.equal(error, undefined);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, API);

  const sources = readdirSync(API, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => join(API, name));
  assert.ok(sources.length > 0);

  for (const fileName of sources) {
    const { outputText } = ts.transpileModule(readFileSync(fileName, 'utf8'), {
      fileName,
      compilerOptions: { ...options, noEmit: false },
    });
    assert.doesNotMatch(outputText, /from\s+['"][^'"]+\.ts['"]/, fileName);
  }
});
