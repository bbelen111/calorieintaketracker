/**
 * Guard: keep root AGENTS.md compact (under Antigravity's 24 KB rule cap) and
 * ensure the docs/agents/ routing table and cross-links stay in sync with disk.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const AGENTS_MD_PATH = join(ROOT, 'AGENTS.md');
const DOCS_DIR = join(ROOT, 'docs', 'agents');
const MAX_ROOT_AGENTS_BYTES = 15360;

// Matches concrete filenames like `docs/agents/modals.md` (or Windows `docs\agents\modals.md`)
// while ignoring wildcard/placeholder examples like `docs/agents/*.md` or `docs/agents/<topic>.md`.
const DOC_REF_PATTERN = /docs[\\/]agents[\\/]([a-z0-9][a-z0-9-]*\.md)\b/gi;

const extractDocRefs = (content: string) => {
  const refs = new Set<string>();
  let match;
  DOC_REF_PATTERN.lastIndex = 0;
  while ((match = DOC_REF_PATTERN.exec(content)) !== null) {
    refs.add(match[1]);
  }
  return [...refs].sort();
};

const listDocsOnDisk = () =>
  readdirSync(DOCS_DIR)
    .filter((entry) => entry.endsWith('.md'))
    .sort();

test('root AGENTS.md exists and stays <= 15,360 UTF-8 bytes', () => {
  assert.ok(existsSync(AGENTS_MD_PATH), 'AGENTS.md is missing at repo root');
  const content = readFileSync(AGENTS_MD_PATH, 'utf8');
  const byteLength = Buffer.byteLength(content, 'utf8');
  assert.ok(
    byteLength <= MAX_ROOT_AGENTS_BYTES,
    `AGENTS.md is ${byteLength} bytes, exceeding the ${MAX_ROOT_AGENTS_BYTES}-byte limit. Move detailed docs into docs/agents/.`
  );
});

test('every concrete docs/agents/*.md referenced in AGENTS.md exists on disk', () => {
  const content = readFileSync(AGENTS_MD_PATH, 'utf8');
  const refs = extractDocRefs(content);
  assert.ok(
    refs.length > 0,
    'Expected AGENTS.md to reference docs/agents/ files'
  );

  const missing = refs.filter(
    (file) => !existsSync(join(DOCS_DIR, file as string))
  );
  assert.deepEqual(
    missing,
    [],
    `AGENTS.md references missing docs/agents/ files: ${missing.join(', ')}`
  );
});

test('every markdown file in docs/agents/ is linked from AGENTS.md', () => {
  const content = readFileSync(AGENTS_MD_PATH, 'utf8');
  const refs = new Set(extractDocRefs(content));
  const diskFiles = listDocsOnDisk();
  assert.ok(diskFiles.length > 0, 'Expected markdown files in docs/agents/');

  const orphaned = diskFiles.filter((file) => !refs.has(file));
  assert.deepEqual(
    orphaned,
    [],
    `Orphaned docs/agents/ files not linked in AGENTS.md: ${orphaned.join(', ')}`
  );
});

test('every concrete docs/agents/*.md cross-link inside docs/agents/ resolves', () => {
  const broken = [];
  for (const file of listDocsOnDisk()) {
    const content = readFileSync(join(DOCS_DIR, file), 'utf8');
    for (const ref of extractDocRefs(content)) {
      if (!existsSync(join(DOCS_DIR, ref as string))) {
        broken.push(`${file} -> docs/agents/${ref}`);
      }
    }
  }
  assert.deepEqual(
    broken,
    [],
    `Broken cross-links inside docs/agents/: ${broken.join(', ')}`
  );
});
