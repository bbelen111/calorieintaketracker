import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CARD_HINT_DEFINITIONS,
  CARD_HINT_KEYS,
  CARD_HINT_KEY_LIST,
  areCardHintsSeenEqual,
  getSeenCardHintCount,
  isCardHintKey,
  normalizeCardHintsSeen,
} from '../../src/constants/onboarding/cardHints.js';

test('registry keys are unique and match the ordered definitions', () => {
  const keys = Object.values(CARD_HINT_KEYS);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, 11);
  assert.deepEqual(CARD_HINT_KEY_LIST, keys);
  assert.deepEqual(
    CARD_HINT_DEFINITIONS.map((definition) => definition.key),
    keys
  );
  assert.equal(isCardHintKey(CARD_HINT_KEYS.ACTIVITY_STEPS), true);
  assert.equal(isCardHintKey('not-a-card-hint'), false);
  assert.equal(isCardHintKey(null), false);
});

test('normalizeCardHintsSeen keeps only known true entries', () => {
  assert.deepEqual(normalizeCardHintsSeen(undefined), {});
  assert.deepEqual(normalizeCardHintsSeen(null), {});
  assert.deepEqual(normalizeCardHintsSeen([]), {});
  assert.deepEqual(normalizeCardHintsSeen('activitySteps'), {});
  assert.deepEqual(
    normalizeCardHintsSeen({
      [CARD_HINT_KEYS.ACTIVITY_STEPS]: true,
      [CARD_HINT_KEYS.INSIGHTS_WEIGHT]: true,
      [CARD_HINT_KEYS.INSIGHTS_BODY_FAT]: false,
      [CARD_HINT_KEYS.INSIGHTS_RESTING_HR]: 1,
      unknownKey: true,
    }),
    {
      [CARD_HINT_KEYS.ACTIVITY_STEPS]: true,
      [CARD_HINT_KEYS.INSIGHTS_WEIGHT]: true,
    }
  );
});

test('seen count and equality use the normalized map', () => {
  assert.equal(getSeenCardHintCount(undefined), 0);
  assert.equal(
    getSeenCardHintCount({
      [CARD_HINT_KEYS.ACTIVITY_CALENDAR]: true,
      [CARD_HINT_KEYS.LOGBOOK_DAILY_LEDGER]: true,
      unknownKey: true,
    }),
    2
  );

  assert.equal(areCardHintsSeenEqual(undefined, {}), true);
  assert.equal(
    areCardHintsSeenEqual(
      { [CARD_HINT_KEYS.ACTIVITY_STEPS]: true, unknownKey: true },
      { [CARD_HINT_KEYS.ACTIVITY_STEPS]: true }
    ),
    true
  );
  assert.equal(
    areCardHintsSeenEqual(
      { [CARD_HINT_KEYS.ACTIVITY_STEPS]: true },
      { [CARD_HINT_KEYS.ACTIVITY_WORKOUT]: true }
    ),
    false
  );
  assert.equal(
    areCardHintsSeenEqual(
      { [CARD_HINT_KEYS.ACTIVITY_STEPS]: true },
      { [CARD_HINT_KEYS.ACTIVITY_STEPS]: false }
    ),
    false
  );
});
