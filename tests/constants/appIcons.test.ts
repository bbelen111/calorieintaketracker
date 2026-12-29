import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as appIcons from '../../src/constants/appearance/appIcons.ts';

const SRC_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../src'
);

const renderedIcons = Object.entries(appIcons).map(([name, Icon]) => ({
  name,
  markup: renderToStaticMarkup(createElement(Icon, { size: 20 })),
}));

test('every app icon renders as a Lucide-compatible svg', () => {
  assert.equal(renderedIcons.length, 21);
  for (const { name, markup } of renderedIcons) {
    // The Density rule in src/index.css targets `svg.lucide`.
    assert.match(markup, /class="lucide lucide-em-[a-z-]+/, name);
    assert.match(markup, /width="20"/, name);
    assert.match(markup, /viewBox="0 0 24 24"/, name);
    assert.match(markup, /<path d="M/, name);
  }
});

test('app icons have unique class names and drawings', () => {
  const classNames = renderedIcons.map(
    ({ markup }) => /lucide-em-[a-z-]+/.exec(markup)?.[0]
  );
  const drawings = renderedIcons.map(({ markup }) =>
    [...markup.matchAll(/ d="([^"]+)"/g)].map((match) => match[1]).join('|')
  );
  assert.equal(new Set(classNames).size, renderedIcons.length);
  assert.equal(new Set(drawings).size, renderedIcons.length);
});

test('Lucide icons that an app icon fully replaced are not imported again', () => {
  const replaced = new Set([
    'Beef',
    'ClipboardList',
    'Droplet',
    'Dumbbell',
    'Footprints',
    'HeartPulse',
    'Home',
    'Percent',
    'Target',
    'Utensils',
  ]);
  const offenders: string[] = [];
  for (const entry of readdirSync(SRC_DIR, { recursive: true })) {
    const file = String(entry);
    if (!/\.tsx?$/.test(file) || /\.spec\.tsx?$/.test(file)) {
      continue;
    }
    const source = readFileSync(path.join(SRC_DIR, file), 'utf8');
    for (const match of source.matchAll(
      /import\s+\{([^}]*)\}\s+from\s+'lucide-react'/g
    )) {
      for (const specifier of (match[1] ?? '').split(',')) {
        const imported = specifier.trim().split(/\s+as\s+/)[0] ?? '';
        if (replaced.has(imported)) {
          offenders.push(`${file}: ${imported}`);
        }
      }
    }
  }
  assert.deepEqual(offenders, []);
});
