import assert from 'node:assert/strict';
import test from 'node:test';

import { Preferences } from '@capacitor/preferences';
import {
  BACKDROP_STYLE_ATTRIBUTE,
  BACKDROP_STYLE_OPTIONS,
  DEFAULT_BACKDROP_STYLE_KEY,
  applyBackdropStyle,
  normalizeBackdropStyleKey,
} from '../../src/constants/appearance/backdrop.ts';
import {
  getDefaultEnergyMapData,
  loadEnergyMapData,
} from '../../src/utils/data/storage.ts';
import {
  deleteHistoryDocumentsFromDexie,
  loadAllHistoryDocuments,
} from '../../src/utils/data/historyDatabase.ts';
import { withWindowStorage } from '../helpers/capacitorShims.ts';

const PROFILE_KEY = 'energyMapData_profile';

test('backdrop option set has unique keys, labels, and includes the default', () => {
  const keys = BACKDROP_STYLE_OPTIONS.map((option) => option.key);
  assert.deepEqual(keys, ['spotlight', 'gradient', 'plain']);
  assert.equal(new Set(keys).size, keys.length);
  for (const option of BACKDROP_STYLE_OPTIONS) {
    assert.ok(option.label.length > 0, `${option.key} has a label`);
  }
  assert.ok(keys.includes(DEFAULT_BACKDROP_STYLE_KEY));
  assert.equal(DEFAULT_BACKDROP_STYLE_KEY, 'spotlight');
});

test('normalizeBackdropStyleKey trims/lowercases valid keys and defaults the rest', () => {
  assert.equal(normalizeBackdropStyleKey('spotlight'), 'spotlight');
  assert.equal(normalizeBackdropStyleKey(' GRADIENT '), 'gradient');
  assert.equal(normalizeBackdropStyleKey('Plain'), 'plain');

  for (const bad of [undefined, null, '', 'dots', 42, {}, []]) {
    assert.equal(normalizeBackdropStyleKey(bad), DEFAULT_BACKDROP_STYLE_KEY);
  }
});

test('applyBackdropStyle sets data-backdrop on root, falls back cleanly, and tolerates missing root', () => {
  const attrs: Record<string, string> = {};
  const root = {
    setAttribute: (name: string, value: string) => {
      attrs[name] = value;
    },
  };

  applyBackdropStyle('gradient', root as Element);
  assert.equal(attrs[BACKDROP_STYLE_ATTRIBUTE], 'gradient');

  applyBackdropStyle('plain', root as Element);
  assert.equal(attrs[BACKDROP_STYLE_ATTRIBUTE], 'plain');

  applyBackdropStyle('bogus', root as Element);
  assert.equal(attrs[BACKDROP_STYLE_ATTRIBUTE], DEFAULT_BACKDROP_STYLE_KEY);

  assert.doesNotThrow(() => applyBackdropStyle('gradient', null));
  assert.doesNotThrow(() => applyBackdropStyle('gradient', {} as Element));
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

test('storage defaults include backdropStyle at spotlight', () => {
  const defaults = getDefaultEnergyMapData();
  assert.equal(defaults.backdropStyle, DEFAULT_BACKDROP_STYLE_KEY);
});

test('loadEnergyMapData preserves saved backdrop styles, sanitizes corrupt ones, and upgrades legacy profiles', async () => {
  await withWindowStorage(async () => {
    await clearDexieHistory();

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ backdropStyle: 'gradient' }),
    });
    assert.equal((await loadEnergyMapData()).backdropStyle, 'gradient');

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ backdropStyle: 'plain' }),
    });
    assert.equal((await loadEnergyMapData()).backdropStyle, 'plain');

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ backdropStyle: 'starfield' }),
    });
    assert.equal(
      (await loadEnergyMapData()).backdropStyle,
      DEFAULT_BACKDROP_STYLE_KEY
    );

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ age: 30 }),
    });
    assert.equal(
      (await loadEnergyMapData()).backdropStyle,
      DEFAULT_BACKDROP_STYLE_KEY
    );
  });
});
