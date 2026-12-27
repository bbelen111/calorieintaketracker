// Home hero readouts: three tile slots on the Home card, each showing one
// metric for today and opening the screen that owns it.
//
//   pill  - the top tile beside goal calories          (`heroActionMetric`)
//   left  - the first tile underneath, formerly Weight (`heroTileLeftMetric`)
//   right - the second tile underneath, formerly BF %  (`heroTileRightMetric`)
//
// All three tiles choose from all 12 options (`HERO_ACTION_OPTIONS`).
// Settings -> Home & Tips owns the choices.
//
// The stored value is the option KEY. Only the listed keys are accepted so a
// corrupt or future profile can never reach the UI. No metric can appear in two
// slots at once: Settings swaps a pick with the slot already showing it, the
// store enforces the same rule, and `resolveHeroSlots` is the last line of
// defence at load and render time. Body Fat is only available while body fat
// tracking is on, and Resting HR only while heart rate tracking is on.
//
// Icons are presentation and live with the components (`heroActionIcons.ts`,
// `HomeLayoutSettingsSection`); this module is plain data so storage and the
// store can import it without pulling React in.

import { isHeartRateTrackingEnabled } from '../health/heartRate.ts';
import { recordOf } from '../../utils/data/typedObject.ts';
import type { UserData, UserDataInput } from '../../types/userData.ts';

export type HeroMetric =
  (typeof HERO_ACTION_METRICS)[keyof typeof HERO_ACTION_METRICS];
export type HeroSlot = (typeof HERO_SLOTS)[keyof typeof HERO_SLOTS];
/** The metric each Home tile shows. */
export type HeroSlots = Record<HeroSlot, HeroMetric>;

export interface HeroAvailability {
  bodyFatTrackingEnabled?: boolean;
  heartRateTrackingEnabled?: boolean;
}

export interface HeroActionOption {
  key: HeroMetric;
  label: string;
  description: string;
}

export const HERO_ACTION_METRICS = {
  CALORIES: 'calories',
  CALORIES_LEFT: 'caloriesLeft',
  PROTEIN: 'protein',
  STEPS: 'steps',
  DEFICIT: 'deficit',
  BALANCE_7D: 'balance7d',
  PHASE: 'phase',
  STREAK: 'streak',
  RESTING_HR: 'restingHr',
  BURN: 'burn',
  WEIGHT: 'weight',
  BODY_FAT: 'bodyFat',
} as const;

export const HERO_SLOTS = {
  PILL: 'pill',
  LEFT: 'left',
  RIGHT: 'right',
} as const;

const SLOT_ORDER: HeroSlot[] = [
  HERO_SLOTS.PILL,
  HERO_SLOTS.LEFT,
  HERO_SLOTS.RIGHT,
];

/** The `userData` field that stores each slot's metric. */
export const HERO_SLOT_FIELDS = {
  [HERO_SLOTS.PILL]: 'heroActionMetric',
  [HERO_SLOTS.LEFT]: 'heroTileLeftMetric',
  [HERO_SLOTS.RIGHT]: 'heroTileRightMetric',
} as const;

/** Out of the box Home looks as it always did: calories, Weight, Body Fat. */
export const HERO_SLOT_DEFAULTS: Record<HeroSlot, HeroMetric> = {
  [HERO_SLOTS.PILL]: HERO_ACTION_METRICS.CALORIES,
  [HERO_SLOTS.LEFT]: HERO_ACTION_METRICS.WEIGHT,
  [HERO_SLOTS.RIGHT]: HERO_ACTION_METRICS.BODY_FAT,
};

export const DEFAULT_HERO_ACTION_METRIC = HERO_SLOT_DEFAULTS[HERO_SLOTS.PILL];
export const DEFAULT_HERO_TILE_LEFT_METRIC =
  HERO_SLOT_DEFAULTS[HERO_SLOTS.LEFT];
export const DEFAULT_HERO_TILE_RIGHT_METRIC =
  HERO_SLOT_DEFAULTS[HERO_SLOTS.RIGHT];

export const HERO_ACTION_OPTIONS: HeroActionOption[] = [
  {
    key: HERO_ACTION_METRICS.CALORIES,
    label: 'Calories',
    description: 'Calories eaten against today’s target. Tap to add a meal.',
  },
  {
    key: HERO_ACTION_METRICS.CALORIES_LEFT,
    label: 'Calories left',
    description: 'What is left of today’s target. Tap to add a meal.',
  },
  {
    key: HERO_ACTION_METRICS.PROTEIN,
    label: 'Protein',
    description: 'Protein eaten against your macro target. Tap to add a meal.',
  },
  {
    key: HERO_ACTION_METRICS.STEPS,
    label: 'Steps',
    description:
      'Today’s steps against your step goal. Opens the Step tracker.',
  },
  {
    key: HERO_ACTION_METRICS.DEFICIT,
    label: 'Today’s balance',
    description:
      'Deficit or surplus so far against your goal’s daily target. Opens today’s ledger.',
  },
  {
    key: HERO_ACTION_METRICS.BALANCE_7D,
    label: '7-day balance',
    description:
      'Total energy balance over the last 7 days. Opens Rolling Energy Balance.',
  },
  {
    key: HERO_ACTION_METRICS.PHASE,
    label: 'Phase',
    description:
      'How far through your active phase you are. Opens that phase in the Logbook.',
  },
  {
    key: HERO_ACTION_METRICS.STREAK,
    label: 'Streak',
    description:
      'Consecutive on-target days, ending yesterday. Opens the Daily Ledger.',
  },
  {
    key: HERO_ACTION_METRICS.RESTING_HR,
    label: 'Resting HR',
    description:
      'Your resting heart rate baseline. Opens the heart-rate tracker. Needs heart rate tracking on.',
  },
  {
    key: HERO_ACTION_METRICS.BURN,
    label: 'Exercise burn',
    description:
      'Calories burned by today’s training and cardio. Opens today’s breakdown.',
  },
  {
    key: HERO_ACTION_METRICS.WEIGHT,
    label: 'Weight',
    description: 'Your latest weigh-in. Opens the Weight tracker.',
  },
  {
    key: HERO_ACTION_METRICS.BODY_FAT,
    label: 'Body fat',
    description:
      'Your latest body fat reading. Opens the Body Fat tracker. Needs body fat tracking on.',
  },
];

export const HERO_ACTION_CATEGORIES: {
  id: string;
  label: string;
  metrics: HeroMetric[];
}[] = [
  {
    id: 'food',
    label: 'Food',
    metrics: [
      HERO_ACTION_METRICS.CALORIES,
      HERO_ACTION_METRICS.CALORIES_LEFT,
      HERO_ACTION_METRICS.PROTEIN,
    ],
  },
  {
    id: 'activity',
    label: 'Activity',
    metrics: [
      HERO_ACTION_METRICS.STEPS,
      HERO_ACTION_METRICS.BURN,
      HERO_ACTION_METRICS.STREAK,
    ],
  },
  {
    id: 'body',
    label: 'Body',
    metrics: [
      HERO_ACTION_METRICS.WEIGHT,
      HERO_ACTION_METRICS.BODY_FAT,
      HERO_ACTION_METRICS.RESTING_HR,
    ],
  },
  {
    id: 'trends',
    label: 'Trends',
    metrics: [
      HERO_ACTION_METRICS.DEFICIT,
      HERO_ACTION_METRICS.BALANCE_7D,
      HERO_ACTION_METRICS.PHASE,
    ],
  },
];

const OPTION_BY_KEY: Record<string, HeroActionOption> = Object.fromEntries(
  HERO_ACTION_OPTIONS.map((option) => [option.key, option])
);

const ALL_KEYS = HERO_ACTION_OPTIONS.map((option) => option.key);
const VALID_KEYS = new Set<unknown>(ALL_KEYS);

// When a slot has to move off a metric another slot already shows, take the
// first of these that is free: the most generally useful readouts first.
const FALLBACK_ORDER = [
  HERO_ACTION_METRICS.STEPS,
  HERO_ACTION_METRICS.PROTEIN,
  HERO_ACTION_METRICS.CALORIES,
  HERO_ACTION_METRICS.DEFICIT,
  HERO_ACTION_METRICS.STREAK,
  ...ALL_KEYS,
];

/** A valid metric key, or `fallback` for anything else. */
export const normalizeHeroMetric = (
  value: unknown,
  fallback: string = DEFAULT_HERO_ACTION_METRIC
): string =>
  typeof value === 'string' && VALID_KEYS.has(value) ? value : fallback;

/** A valid top-tile metric key, or the top-tile default. */
export const normalizeHeroActionMetric = (value: unknown): string =>
  normalizeHeroMetric(value, DEFAULT_HERO_ACTION_METRIC);

/**
 * The tracking switches that decide which metrics a user may pick. Every
 * function below takes this shape as its optional last argument; a switch left
 * out counts as on.
 */
export const getHeroAvailability = (
  userData: UserDataInput
): Required<HeroAvailability> => ({
  bodyFatTrackingEnabled: userData?.bodyFatTrackingEnabled !== false,
  heartRateTrackingEnabled: isHeartRateTrackingEnabled(userData),
});

/** The metric key is one the user may pick given their settings. */
export const isHeroMetricAvailable = (
  metric: unknown,
  {
    bodyFatTrackingEnabled = true,
    heartRateTrackingEnabled = true,
  }: HeroAvailability = {}
): metric is HeroMetric =>
  VALID_KEYS.has(metric) &&
  (bodyFatTrackingEnabled || metric !== HERO_ACTION_METRICS.BODY_FAT) &&
  (heartRateTrackingEnabled || metric !== HERO_ACTION_METRICS.RESTING_HR);

/** Whether `metric` is allowed in `slot` under the user's current settings. */
export const isHeroMetricAllowedInSlot = (
  slot: HeroSlot,
  metric: unknown,
  availability?: HeroAvailability
): metric is HeroMetric =>
  SLOT_ORDER.includes(slot) && isHeroMetricAvailable(metric, availability);

/** Options offered in Settings for one Home slot. */
export const getHeroOptionsForSlot: (
  slot?: HeroSlot
) => HeroActionOption[] = () => HERO_ACTION_OPTIONS;

/** Categorised options for the Settings metric picker, filtered for one slot. */
export const getHeroOptionGroupsForSlot = (slot: HeroSlot) => {
  const allowedKeys = new Set(
    getHeroOptionsForSlot(slot).map((option) => option.key)
  );
  return HERO_ACTION_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    options: category.metrics
      .filter((key) => allowedKeys.has(key))
      .map((key) => OPTION_BY_KEY[key])
      .filter(Boolean),
  })).filter((group) => group.options.length > 0);
};

/**
 * The three slots as they should actually render: every pick valid, available
 * for its slot and unique. Slots are settled in order (pill, left, right), so
 * an earlier slot keeps its pick and a later one that collides moves to its own
 * default if that is free, otherwise the first free fallback.
 *
 * Pass the user's availability (`getHeroAvailability`) at render time so a Body
 * Fat or Resting HR pick steps aside while its tracking is off; the *stored*
 * pick is left alone (load-time normalisation never passes it) so it comes back
 * when tracking does.
 */
export const resolveHeroSlots = (
  slots: Partial<Record<HeroSlot, unknown>> | null = {},
  availability?: HeroAvailability
): HeroSlots => {
  const used = new Set<unknown>();

  return recordOf(SLOT_ORDER, (slot) => {
    const isFree = (key: unknown): key is HeroMetric =>
      isHeroMetricAllowedInSlot(slot, key, availability) && !used.has(key);
    const picked = slots?.[slot];
    const metric = isFree(picked)
      ? picked
      : [HERO_SLOT_DEFAULTS[slot], ...FALLBACK_ORDER].find(isFree);
    used.add(metric);
    return metric ?? HERO_SLOT_DEFAULTS[slot];
  });
};

/**
 * The three slots stored on a `userData`-shaped object, resolved.
 */
export const readHeroSlots = (
  userData:
    | Partial<Pick<UserData, (typeof HERO_SLOT_FIELDS)[HeroSlot]>>
    | null
    | undefined,
  options?: HeroAvailability
): HeroSlots =>
  resolveHeroSlots(
    {
      [HERO_SLOTS.PILL]: userData?.[HERO_SLOT_FIELDS[HERO_SLOTS.PILL]],
      [HERO_SLOTS.LEFT]: userData?.[HERO_SLOT_FIELDS[HERO_SLOTS.LEFT]],
      [HERO_SLOTS.RIGHT]: userData?.[HERO_SLOT_FIELDS[HERO_SLOTS.RIGHT]],
    },
    options
  );

/**
 * Put `metric` in `slot`. If another slot already shows it, the two swap.
 * An unknown metric or a metric whose tracking is off changes nothing.
 */
export const assignHeroSlot = (
  slots: HeroSlots,
  slot: HeroSlot,
  metric: unknown,
  availability?: HeroAvailability
): HeroSlots => {
  if (!isHeroMetricAllowedInSlot(slot, metric, availability)) {
    return slots;
  }
  const current = slots[slot];
  if (current === metric) {
    return slots;
  }
  const holder = SLOT_ORDER.find((other) => slots[other] === metric);
  const next = { ...slots };
  next[slot] = metric;
  if (holder) {
    if (isHeroMetricAllowedInSlot(holder, current, availability)) {
      next[holder] = current;
    } else {
      const used = new Set(
        SLOT_ORDER.filter((other) => other !== holder).map(
          (other) => next[other]
        )
      );
      next[holder] =
        [HERO_SLOT_DEFAULTS[holder], ...FALLBACK_ORDER].find(
          (key) =>
            isHeroMetricAllowedInSlot(holder, key, availability) &&
            !used.has(key)
        ) ?? HERO_SLOT_DEFAULTS[holder];
    }
  }
  return next;
};
