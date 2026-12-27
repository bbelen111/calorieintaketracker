import assert from 'node:assert/strict';
import test from 'node:test';

import {
  setupEnergyMapStore,
  useEnergyMapStore,
} from '../../src/store/useEnergyMapStore.ts';
import { getPreviousDateKey } from '../../src/utils/calculations/dailySnapshots.ts';
import {
  getTodayDateKey,
  installWindowStorage,
} from '../helpers/capacitorShims.ts';

const originalWindow = globalThis.window;
const originalConsoleWarn = console.warn;

installWindowStorage();
console.warn = () => {};

test.after(async () => {
  await new Promise((resolve) => setTimeout(resolve, 1100));
  console.warn = originalConsoleWarn;
  globalThis.window = originalWindow;
});

const waitForLoaded = async () => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (useEnergyMapStore.getState().isLoaded) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
};

test('handleUserDataChange updates custom TDEE modifier, refreshes today snapshot, and leaves yesterday frozen', async () => {
  await setupEnergyMapStore();
  assert.equal(await waitForLoaded(), true);

  const store = useEnergyMapStore.getState();
  const todayKey = getTodayDateKey();
  const yesterdayKey = getPreviousDateKey(todayKey);

  // Establish a known baseline snapshot for today and yesterday with modifier off.
  store.handleUserDataChange('customTdeeModifierEnabled', false);
  store.handleUserDataChange('customTdeeModifierPercent', 0);
  store.upsertDailySnapshot(yesterdayKey);
  store.upsertDailySnapshot(todayKey);

  const initialYesterday =
    useEnergyMapStore.getState().userData.dailySnapshots?.[yesterdayKey!];
  const initialToday =
    useEnergyMapStore.getState().userData.dailySnapshots?.[todayKey];

  assert.equal(initialYesterday?.customTdeeModifierPercent, 0);
  assert.equal(initialToday?.customTdeeModifierPercent, 0);

  // Enable modifier and set +10% (clamped if out of range).
  store.handleUserDataChange('customTdeeModifierEnabled', true);
  store.handleUserDataChange('customTdeeModifierPercent', 99);

  const afterEnable = useEnergyMapStore.getState();
  assert.equal(afterEnable.userData.customTdeeModifierEnabled, true);
  assert.equal(afterEnable.userData.customTdeeModifierPercent, 25);

  store.handleUserDataChange('customTdeeModifierPercent', 10);
  const afterTen = useEnergyMapStore.getState();
  const updatedToday = afterTen.userData.dailySnapshots?.[todayKey];
  const unchangedYesterday = afterTen.userData.dailySnapshots?.[yesterdayKey!];

  assert.equal(afterTen.userData.customTdeeModifierPercent, 10);
  assert.equal(updatedToday?.customTdeeModifierPercent, 10);
  assert.ok(updatedToday?.customTdeeModifierCalories > 0);
  assert.equal(
    updatedToday?.tdee,
    initialToday.tdee + updatedToday.customTdeeModifierCalories
  );
  assert.equal(unchangedYesterday?.tdee, initialYesterday.tdee);
  assert.equal(unchangedYesterday?.customTdeeModifierPercent, 0);
});
