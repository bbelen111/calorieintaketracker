// The three hero cards on the Activity screen and the user's arrangement of
// them (Settings -> Activity & Steps). Heroes can only be re-ordered, never
// added or removed, so a stored order is always settled back to a full
// permutation.

import type { ActivityHeroKey } from '../../types/userData.ts';

export const ACTIVITY_HERO_KEYS: Readonly<{
  STEPS: 'steps';
  WORKOUT: 'workout';
  CARDIO: 'cardio';
}> = Object.freeze({
  STEPS: 'steps',
  WORKOUT: 'workout',
  CARDIO: 'cardio',
});

export const ACTIVITY_HERO_DEFINITIONS = Object.freeze({
  [ACTIVITY_HERO_KEYS.STEPS]: {
    label: 'Live Steps',
    description: 'Today’s steps, goal progress and targets',
  },
  [ACTIVITY_HERO_KEYS.WORKOUT]: {
    label: 'Workouts',
    description: 'Strength sessions and training history',
  },
  [ACTIVITY_HERO_KEYS.CARDIO]: {
    label: 'Cardio',
    description: 'Cardio sessions, pace and history',
  },
});

export const DEFAULT_ACTIVITY_HERO_ORDER: readonly ActivityHeroKey[] =
  Object.freeze([
    ACTIVITY_HERO_KEYS.STEPS,
    ACTIVITY_HERO_KEYS.WORKOUT,
    ACTIVITY_HERO_KEYS.CARDIO,
  ]);

/**
 * Settle any stored value into a full order: unknown keys and repeats are
 * dropped, and heroes the value lacks are appended in their default order.
 */
export const normalizeActivityHeroOrder = (
  value: unknown
): ActivityHeroKey[] => {
  const stored = Array.isArray(value)
    ? value.filter((key): key is ActivityHeroKey =>
        DEFAULT_ACTIVITY_HERO_ORDER.includes(key as ActivityHeroKey)
      )
    : [];

  return [...new Set([...stored, ...DEFAULT_ACTIVITY_HERO_ORDER])];
};

export const isSameActivityHeroOrder = (
  first: unknown,
  second: unknown
): boolean =>
  Array.isArray(first) &&
  Array.isArray(second) &&
  first.length === second.length &&
  first.every((key, index) => key === second[index]);

/** Move one hero card to another slot, shifting the ones in between. */
export const moveActivityHero = (
  order: ActivityHeroKey[],
  key: ActivityHeroKey,
  toIndex: number
): ActivityHeroKey[] => {
  const from = order.indexOf(key);
  const to = Math.max(0, Math.min(Math.round(toIndex), order.length - 1));
  if (from < 0 || !Number.isFinite(to) || from === to) {
    return order;
  }

  const next = order.filter((item) => item !== key);
  next.splice(to, 0, key);
  return next;
};
