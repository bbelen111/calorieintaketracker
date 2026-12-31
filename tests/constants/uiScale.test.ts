import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Preferences } from '@capacitor/preferences';
import {
  DEFAULT_FONT_SCALE_KEY,
  DEFAULT_UI_DENSITY_KEY,
  DENSITY_OPTIONS,
  FONT_SCALE_CSS_VAR,
  FONT_SCALE_OPTIONS,
  UI_DENSITY_CSS_VAR,
  applyUiScale,
  normalizeFontScaleKey,
  normalizeUiDensityKey,
  resolveFontScale,
  resolveUiDensity,
} from '../../src/constants/appearance/uiScale.ts';
import {
  getDefaultEnergyMapData,
  loadEnergyMapData,
} from '../../src/utils/data/storage.ts';
import {
  deleteHistoryDocumentsFromDexie,
  loadAllHistoryDocuments,
} from '../../src/utils/data/historyDatabase.ts';
import { withWindowStorage } from '../helpers/capacitorShims.ts';
type ScaleOption =
  (typeof FONT_SCALE_OPTIONS)[number] | (typeof DENSITY_OPTIONS)[number];

const PROFILE_KEY = 'energyMapData_profile';

test('option sets are well-formed: unique keys, positive scales, a 1x default', () => {
  for (const [options, defaultKey] of [
    [FONT_SCALE_OPTIONS, DEFAULT_FONT_SCALE_KEY],
    [DENSITY_OPTIONS, DEFAULT_UI_DENSITY_KEY],
  ] as [ScaleOption[], string][]) {
    const keys = options.map((option) => option.key);
    assert.equal(new Set(keys).size, keys.length, 'keys are unique');
    for (const option of options) {
      assert.ok(option.scale > 0, `${option.key} scale is positive`);
      assert.ok(option.label.length > 0, `${option.key} has a label`);
    }
    assert.equal(options.find((option) => option.key === defaultKey)?.scale, 1);
  }
});

test('the scales are ordered, so the segmented rows read small -> large', () => {
  const ascending = (options: ScaleOption[]) =>
    options.every(
      (option, i) => i === 0 || option.scale > options[i - 1].scale
    );
  assert.ok(ascending(FONT_SCALE_OPTIONS));
  assert.ok(ascending(DENSITY_OPTIONS));
});

test('normalize accepts a valid key (case/whitespace tolerant) and defaults the rest', () => {
  assert.equal(normalizeFontScaleKey(' LARGE '), 'large');
  assert.equal(normalizeFontScaleKey('xlarge'), 'xlarge');
  assert.equal(normalizeUiDensityKey('Compact'), 'compact');

  for (const bad of [undefined, null, '', 'huge', 1.5, {}, []]) {
    assert.equal(normalizeFontScaleKey(bad), DEFAULT_FONT_SCALE_KEY);
    assert.equal(normalizeUiDensityKey(bad), DEFAULT_UI_DENSITY_KEY);
  }
});

test('resolve maps a key to its multiplier and never throws on garbage', () => {
  assert.equal(resolveFontScale('small'), 0.85);
  assert.equal(resolveFontScale('large'), 1.15);
  assert.equal(resolveFontScale('xlarge'), 1.25);
  assert.equal(resolveUiDensity('compact'), 0.85);
  assert.equal(resolveUiDensity('comfortable'), 1.25);

  assert.equal(resolveFontScale('nonsense'), 1);
  assert.equal(resolveUiDensity(undefined), 1);
});

test('applyUiScale publishes both multipliers on the root element', () => {
  const written: Record<string, string> = {};
  const root = {
    style: {
      setProperty: (name: string, value: string) => (written[name] = value),
    },
  };

  applyUiScale(
    { fontScale: 'large', uiDensity: 'compact' },
    root as unknown as HTMLElement
  );

  assert.equal(written[FONT_SCALE_CSS_VAR], '1.15');
  assert.equal(written[UI_DENSITY_CSS_VAR], '0.85');
});

test('applyUiScale falls back to 1x for bad values and tolerates a missing root', () => {
  const written: Record<string, string> = {};
  const root = {
    style: {
      setProperty: (name: string, value: string) => (written[name] = value),
    },
  };

  applyUiScale(
    { fontScale: 'bogus', uiDensity: null },
    root as unknown as HTMLElement
  );
  assert.equal(written[FONT_SCALE_CSS_VAR], '1');
  assert.equal(written[UI_DENSITY_CSS_VAR], '1');

  assert.doesNotThrow(() => applyUiScale({}, null));
  assert.doesNotThrow(() => applyUiScale({}, {} as HTMLElement));
});

const SRC_DIR = fileURLToPath(new URL('../../src/', import.meta.url));

const collectSourceFiles = (dir: string, out: string[] = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, out);
    } else if (
      /\.([jt]sx?|mjs)$/.test(entry.name) &&
      !/\.spec\./.test(entry.name)
    ) {
      out.push(full);
    }
  }
  return out;
};

test('every arbitrary text-size utility in src/ scales with --font-scale', () => {
  const css = readFileSync(path.join(SRC_DIR, 'index.css'), 'utf8');
  const sizePattern = /text-\[(\d+(?:\.\d+)?px|\d*\.?\d+rem)\]/g;
  const sizes = new Set<string>();

  for (const file of collectSourceFiles(SRC_DIR)) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(sizePattern)) {
      sizes.add(match[1]);
    }
  }

  assert.ok(sizes.size > 0, 'expected arbitrary text sizes in src/');
  for (const size of sizes) {
    const selector = `.text-\\[${size.replace('.', '\\.')}\\]`;
    const start = css.lastIndexOf(selector);
    assert.ok(
      start >= 0,
      `${selector} is missing its --font-scale override in index.css`
    );
    const block = css.slice(start, css.indexOf('}', start));
    assert.match(
      block,
      /font-size:\s*calc\([^)]*var\(--font-scale\)\)/,
      `${selector} must scale with --font-scale`
    );
  }
});

test('an attribute-sized lucide icon follows Density (utility-sized icons are excluded)', () => {
  const css = readFileSync(path.join(SRC_DIR, 'index.css'), 'utf8');
  const rule = /svg\.lucide[^{]*\{[^}]*zoom:\s*var\(--density\)/;
  assert.match(css, rule);
  assert.match(css, /svg\.lucide:not\(\[class\*='w-'\]\)/);
});

test('iOS 16px input-focus zoom guard sits at top-level CSS depth (outside @layer)', () => {
  const css = readFileSync(path.join(SRC_DIR, 'index.css'), 'utf8');
  const guardPattern =
    /@media\s*\(\s*max-width:\s*767px\s*\)\s*\{\s*input\s*,\s*textarea\s*,\s*select\s*\{\s*font-size:\s*16px\s*;?\s*\}\s*\}/;
  const match = guardPattern.exec(css);
  assert.ok(match, 'expected @media (max-width: 767px) input zoom guard rule');

  let depth = 0;
  let inComment = false;
  let quote: string | null = null;
  for (let i = 0; i < match.index; i++) {
    const ch = css[i];
    const next = css[i + 1];
    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      inComment = true;
      i++;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
    }
  }

  assert.ok(
    !inComment && !quote,
    'expected input zoom guard outside comments and strings'
  );
  assert.equal(
    depth,
    0,
    `expected input zoom guard at brace depth 0 (outside @layer), found depth ${depth}`
  );
});

const clearDexieHistory = async () => {
  const snapshot = await loadAllHistoryDocuments();
  if (!snapshot.available || snapshot.documents.length === 0) {
    return;
  }
  await deleteHistoryDocumentsFromDexie(
    snapshot.documents
      .map((document) => document?.id)
      .filter((id) => typeof id === 'string')
  );
};

test('storage defaults include the display-scale keys at their 1x defaults', () => {
  const defaults = getDefaultEnergyMapData();
  assert.equal(defaults.fontScale, DEFAULT_FONT_SCALE_KEY);
  assert.equal(defaults.uiDensity, DEFAULT_UI_DENSITY_KEY);
});

test('loadEnergyMapData keeps valid display-scale keys and sanitizes corrupt ones', async () => {
  await withWindowStorage(async () => {
    await clearDexieHistory();

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ fontScale: 'xlarge', uiDensity: 'comfortable' }),
    });
    const valid = await loadEnergyMapData();
    assert.equal(valid.fontScale, 'xlarge');
    assert.equal(valid.uiDensity, 'comfortable');

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ fontScale: 'galactic', uiDensity: 42 }),
    });
    const corrupt = await loadEnergyMapData();
    assert.equal(corrupt.fontScale, DEFAULT_FONT_SCALE_KEY);
    assert.equal(corrupt.uiDensity, DEFAULT_UI_DENSITY_KEY);

    // An older profile saved before these settings existed.
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ age: 30 }),
    });
    const legacy = await loadEnergyMapData();
    assert.equal(legacy.fontScale, DEFAULT_FONT_SCALE_KEY);
    assert.equal(legacy.uiDensity, DEFAULT_UI_DENSITY_KEY);
  });
});
