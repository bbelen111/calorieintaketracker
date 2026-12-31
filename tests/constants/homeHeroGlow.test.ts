import assert from 'node:assert/strict';
import test from 'node:test';

import { Preferences } from '@capacitor/preferences';
import { resolveGoalColorVar } from '../../src/constants/appearance/goalColorVar.ts';
import { loadEnergyMapData } from '../../src/utils/data/storage.ts';
import {
  deleteHistoryDocumentsFromDexie,
  loadAllHistoryDocuments,
} from '../../src/utils/data/historyDatabase.ts';
import { withWindowStorage } from '../helpers/capacitorShims.ts';

const PROFILE_KEY = 'energyMapData_profile';

test('the glow takes the colour of the goal, or blue', () => {
  assert.equal(resolveGoalColorVar('bg-accent-yellow'), '--accent-yellow');
  assert.equal(resolveGoalColorVar('bg-accent-purple'), '--accent-purple');
  assert.equal(resolveGoalColorVar('unknown'), '--accent-blue');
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

test('a saved Home card style is dropped, and the rest of the profile kept', async () => {
  await withWindowStorage(async () => {
    await clearDexieHistory();
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ homeHeroStyle: 'arch', age: 30 }),
    });
    const loaded = await loadEnergyMapData();
    assert.equal('homeHeroStyle' in loaded, false);
    assert.equal(loaded.age, 30);
  });
});
