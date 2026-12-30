import { isRecord } from '../../utils/data/typedObject.ts';

export type CardHintKey = (typeof CARD_HINT_KEYS)[keyof typeof CARD_HINT_KEYS];

/**
 * Canonical registry for the one-time "tap hint" footers on tappable cards.
 *
 * Each card owns one key. A key is absent/false until the user first activates
 * that card, after which its footer hint collapses away and its chevron lives
 * inline beside the card's headline or title. State is persisted in
 * `userData.cardHintsSeen` (profile scope) and can be reset from Settings.
 */
export const CARD_HINT_KEYS = Object.freeze({
  ACTIVITY_STEPS: 'activitySteps',
  ACTIVITY_WORKOUT: 'activityWorkout',
  ACTIVITY_CARDIO: 'activityCardio',
  ACTIVITY_CALENDAR: 'activityCalendar',
  HOME_GOAL: 'homeGoal',
  INSIGHTS_WEIGHT: 'insightsWeight',
  INSIGHTS_BODY_FAT: 'insightsBodyFat',
  INSIGHTS_RESTING_HR: 'insightsRestingHr',
  INSIGHTS_ADAPTIVE_THERMOGENESIS: 'insightsAdaptiveThermogenesis',
  INSIGHTS_ROLLING_BALANCE: 'insightsRollingBalance',
  LOGBOOK_PHASE: 'logbookPhase',
  LOGBOOK_DAILY_LEDGER: 'logbookDailyLedger',
});

/** Ordered metadata for the registry (Settings summaries, tests). */
export const CARD_HINT_DEFINITIONS = Object.freeze([
  {
    key: CARD_HINT_KEYS.ACTIVITY_STEPS,
    surface: 'Activity',
    label: "Today's Steps",
  },
  {
    key: CARD_HINT_KEYS.ACTIVITY_WORKOUT,
    surface: 'Activity',
    label: 'Workouts',
  },
  {
    key: CARD_HINT_KEYS.ACTIVITY_CARDIO,
    surface: 'Activity',
    label: 'Cardio',
  },
  {
    key: CARD_HINT_KEYS.ACTIVITY_CALENDAR,
    surface: 'Activity',
    label: 'Activity Calendar',
  },
  {
    key: CARD_HINT_KEYS.HOME_GOAL,
    surface: 'Home',
    label: 'Your Goal',
  },
  {
    key: CARD_HINT_KEYS.INSIGHTS_WEIGHT,
    surface: 'Insights',
    label: 'Weight',
  },
  {
    key: CARD_HINT_KEYS.INSIGHTS_BODY_FAT,
    surface: 'Insights',
    label: 'Body Fat',
  },
  {
    key: CARD_HINT_KEYS.INSIGHTS_RESTING_HR,
    surface: 'Insights',
    label: 'Resting Heart Rate',
  },
  {
    key: CARD_HINT_KEYS.INSIGHTS_ADAPTIVE_THERMOGENESIS,
    surface: 'Insights',
    label: 'Adaptive Thermogenesis',
  },
  {
    key: CARD_HINT_KEYS.INSIGHTS_ROLLING_BALANCE,
    surface: 'Insights',
    label: 'Rolling Energy Balance',
  },
  {
    key: CARD_HINT_KEYS.LOGBOOK_PHASE,
    surface: 'Logbook',
    label: 'Current phase',
  },
  {
    key: CARD_HINT_KEYS.LOGBOOK_DAILY_LEDGER,
    surface: 'Logbook',
    label: 'Daily Balance',
  },
]);

export const CARD_HINT_KEY_LIST = Object.freeze(
  CARD_HINT_DEFINITIONS.map((definition) => definition.key)
);

const CARD_HINT_KEY_SET: Set<string> = new Set(CARD_HINT_KEY_LIST);

export const isCardHintKey = (value: unknown): value is CardHintKey =>
  typeof value === 'string' && CARD_HINT_KEY_SET.has(value);

/**
 * Coerce any stored/imported value into the canonical seen-map: only known
 * keys explicitly set to `true` survive. Missing, corrupt or array values
 * normalize to an empty map (all hints pending).
 */
export const normalizeCardHintsSeen = (
  raw: unknown
): Record<string, boolean> => {
  if (!isRecord(raw)) {
    return {};
  }
  const normalized: Record<string, boolean> = {};
  for (const key of CARD_HINT_KEY_LIST) {
    if (raw[key] === true) {
      normalized[key] = true;
    }
  }
  return normalized;
};

export const getSeenCardHintCount = (raw: unknown): number =>
  Object.keys(normalizeCardHintsSeen(raw)).length;

export const areCardHintsSeenEqual = (
  left: unknown,
  right: unknown
): boolean => {
  const normalizedLeft = normalizeCardHintsSeen(left);
  const normalizedRight = normalizeCardHintsSeen(right);
  const leftKeys = Object.keys(normalizedLeft);
  if (leftKeys.length !== Object.keys(normalizedRight).length) {
    return false;
  }
  return leftKeys.every((key) => normalizedRight[key] === true);
};
