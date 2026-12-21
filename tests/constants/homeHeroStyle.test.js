import assert from 'node:assert/strict';
import test from 'node:test';

import { Preferences } from '@capacitor/preferences';
import {
  DEFAULT_HOME_HERO_STYLE_KEY,
  HOME_HERO_STYLE_OPTIONS,
  isSurfaceNativeHomeHeroStyle,
  normalizeHomeHeroStyleKey,
  resolveGoalCapTokenVars,
} from '../../src/constants/appearance/homeHeroStyle.js';
import {
  getDefaultEnergyMapData,
  loadEnergyMapData,
} from '../../src/utils/data/storage.js';
import {
  deleteHistoryDocumentsFromDexie,
  loadAllHistoryDocuments,
} from '../../src/utils/data/historyDatabase.js';
import { withWindowStorage } from '../helpers/capacitorShims.js';

const PROFILE_KEY = 'energyMapData_profile';

test('homeHeroStyle option set has unique keys, labels, and defaults to dissolve', () => {
  const keys = HOME_HERO_STYLE_OPTIONS.map((option) => option.key);
  assert.deepEqual(keys, ['dissolve', 'arch', 'wash']);
  assert.equal(new Set(keys).size, keys.length);
  for (const option of HOME_HERO_STYLE_OPTIONS) {
    assert.ok(option.label.length > 0, `${option.key} has a label`);
  }
  assert.ok(keys.includes(DEFAULT_HOME_HERO_STYLE_KEY));
  assert.equal(DEFAULT_HOME_HERO_STYLE_KEY, 'dissolve');
});

test('normalizeHomeHeroStyleKey trims/lowercases valid keys and defaults invalid inputs', () => {
  assert.equal(normalizeHomeHeroStyleKey('dissolve'), 'dissolve');
  assert.equal(normalizeHomeHeroStyleKey(' ARCH '), 'arch');
  assert.equal(normalizeHomeHeroStyleKey('Wash'), 'wash');

  for (const bad of [undefined, null, '', 'fade', 'hard', 42, {}, []]) {
    assert.equal(normalizeHomeHeroStyleKey(bad), DEFAULT_HOME_HERO_STYLE_KEY);
  }
});

test('isSurfaceNativeHomeHeroStyle identifies wash only', () => {
  assert.equal(isSurfaceNativeHomeHeroStyle('wash'), true);
  assert.equal(isSurfaceNativeHomeHeroStyle(' WASH '), true);
  assert.equal(isSurfaceNativeHomeHeroStyle('dissolve'), false);
  assert.equal(isSurfaceNativeHomeHeroStyle('arch'), false);
  assert.equal(isSurfaceNativeHomeHeroStyle(undefined), false);
});

test('resolveGoalCapTokenVars maps known goal colors and falls back safely', () => {
  assert.deepEqual(resolveGoalCapTokenVars('bg-accent-yellow'), {
    colorVar: '--accent-yellow',
    inkVar: '--on-goal-yellow',
  });
  assert.deepEqual(resolveGoalCapTokenVars('bg-accent-purple'), {
    colorVar: '--accent-purple',
    inkVar: '--on-goal-purple',
  });
  assert.deepEqual(resolveGoalCapTokenVars('unknown'), {
    colorVar: '--accent-blue',
    inkVar: '--on-accent',
  });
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

test('storage defaults include homeHeroStyle at dissolve', () => {
  const defaults = getDefaultEnergyMapData();
  assert.equal(defaults.homeHeroStyle, DEFAULT_HOME_HERO_STYLE_KEY);
});

test('loadEnergyMapData preserves saved homeHeroStyle values, sanitizes corrupt ones, and upgrades legacy profiles', async () => {
  await withWindowStorage(async () => {
    await clearDexieHistory();

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ homeHeroStyle: 'arch' }),
    });
    assert.equal((await loadEnergyMapData()).homeHeroStyle, 'arch');

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ homeHeroStyle: 'wash' }),
    });
    assert.equal((await loadEnergyMapData()).homeHeroStyle, 'wash');

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ homeHeroStyle: 'zigzag' }),
    });
    assert.equal(
      (await loadEnergyMapData()).homeHeroStyle,
      DEFAULT_HOME_HERO_STYLE_KEY
    );

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ age: 30 }),
    });
    assert.equal(
      (await loadEnergyMapData()).homeHeroStyle,
      DEFAULT_HOME_HERO_STYLE_KEY
    );
  });
});
