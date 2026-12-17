import assert from 'node:assert/strict';
import test from 'node:test';

import {
  setupEnergyMapStore,
  useEnergyMapStore,
} from '../../src/store/useEnergyMapStore.js';
import { CARD_HINT_KEYS } from '../../src/constants/onboarding/cardHints.js';
import { installWindowStorage } from '../helpers/capacitorShims.js';

const originalWindow = globalThis.window;
const originalConsoleWarn = console.warn;
installWindowStorage();
console.warn = () => {};

test.after(async () => {
  await new Promise((resolve) => setTimeout(resolve, 1100));
  console.warn = originalConsoleWarn;
  globalThis.window = originalWindow;
});

let setupCompleted = false;
const ensureStoreSetup = async () => {
  if (!setupCompleted) {
    setupEnergyMapStore();
    setupCompleted = true;
  }
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (useEnergyMapStore.getState().isLoaded) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('store did not finish hydrating');
};

const resetHints = () =>
  useEnergyMapStore.getState().handleUserDataChange('cardHintsSeen', {});

test('card hints start empty and marking one is isolated and idempotent', async () => {
  await ensureStoreSetup();
  resetHints();

  assert.deepEqual(useEnergyMapStore.getState().userData.cardHintsSeen, {});

  useEnergyMapStore.getState().markCardHintSeen(CARD_HINT_KEYS.INSIGHTS_WEIGHT);
  assert.deepEqual(useEnergyMapStore.getState().userData.cardHintsSeen, {
    [CARD_HINT_KEYS.INSIGHTS_WEIGHT]: true,
  });

  // Already seen: a second call must short-circuit without replacing userData.
  const afterFirst = useEnergyMapStore.getState().userData;
  useEnergyMapStore.getState().markCardHintSeen(CARD_HINT_KEYS.INSIGHTS_WEIGHT);
  assert.equal(useEnergyMapStore.getState().userData, afterFirst);

  // A second card adds its own key without clearing the first.
  useEnergyMapStore.getState().markCardHintSeen(CARD_HINT_KEYS.ACTIVITY_STEPS);
  assert.deepEqual(useEnergyMapStore.getState().userData.cardHintsSeen, {
    [CARD_HINT_KEYS.INSIGHTS_WEIGHT]: true,
    [CARD_HINT_KEYS.ACTIVITY_STEPS]: true,
  });

  // Unknown keys are ignored entirely.
  const beforeUnknown = useEnergyMapStore.getState().userData;
  useEnergyMapStore.getState().markCardHintSeen('not-a-card-hint');
  assert.equal(useEnergyMapStore.getState().userData, beforeUnknown);
});

test('cardHintsSeen field changes normalize and reset through handleUserDataChange', async () => {
  await ensureStoreSetup();
  resetHints();

  useEnergyMapStore.getState().handleUserDataChange('cardHintsSeen', {
    [CARD_HINT_KEYS.ACTIVITY_CALENDAR]: true,
    [CARD_HINT_KEYS.LOGBOOK_DAILY_LEDGER]: true,
    [CARD_HINT_KEYS.ACTIVITY_STEPS]: false,
    corruptKey: true,
  });
  assert.deepEqual(useEnergyMapStore.getState().userData.cardHintsSeen, {
    [CARD_HINT_KEYS.ACTIVITY_CALENDAR]: true,
    [CARD_HINT_KEYS.LOGBOOK_DAILY_LEDGER]: true,
  });

  resetHints();
  assert.deepEqual(useEnergyMapStore.getState().userData.cardHintsSeen, {});
});
