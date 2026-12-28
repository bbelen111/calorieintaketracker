// The three cards below Today's Goal on the Home screen and the user's
// arrangement of them (Settings -> Home & Tips). Sections can only be
// re-ordered, never added or removed, so a stored order is always settled
// back to a full permutation.

import type { HomeSectionKey } from '../../types/userData.ts';

export const HOME_SECTION_KEYS: Readonly<{
  PROGRESS: 'progress';
  QUICK_START: 'quickStart';
  CALORIE_MAP: 'calorieMap';
}> = Object.freeze({
  PROGRESS: 'progress',
  QUICK_START: 'quickStart',
  CALORIE_MAP: 'calorieMap',
});

export const HOME_SECTION_DEFINITIONS = Object.freeze({
  [HOME_SECTION_KEYS.PROGRESS]: {
    label: 'Goal Progress',
    description: 'Active phase or goal progress & adherence',
  },
  [HOME_SECTION_KEYS.QUICK_START]: {
    label: 'Quick Start',
    description: 'Start Workout and Start Cardio shortcuts',
  },
  [HOME_SECTION_KEYS.CALORIE_MAP]: {
    label: 'Calorie Map',
    description: 'Compare step ranges & goal targets',
  },
});

export const DEFAULT_HOME_SECTION_ORDER: readonly HomeSectionKey[] =
  Object.freeze([
    HOME_SECTION_KEYS.PROGRESS,
    HOME_SECTION_KEYS.QUICK_START,
    HOME_SECTION_KEYS.CALORIE_MAP,
  ]);

/**
 * Settle any stored value into a full order: unknown keys and repeats are
 * dropped, and sections the value lacks are appended in their default order.
 */
export const normalizeHomeSectionOrder = (value: unknown): HomeSectionKey[] => {
  const stored = Array.isArray(value)
    ? value.filter((key): key is HomeSectionKey =>
        DEFAULT_HOME_SECTION_ORDER.includes(key as HomeSectionKey)
      )
    : [];

  return [...new Set([...stored, ...DEFAULT_HOME_SECTION_ORDER])];
};

export const isSameHomeSectionOrder = (
  first: unknown,
  second: unknown
): boolean =>
  Array.isArray(first) &&
  Array.isArray(second) &&
  first.length === second.length &&
  first.every((key, index) => key === second[index]);

/** Move one home card to another slot, shifting the ones in between. */
export const moveHomeSection = (
  order: HomeSectionKey[],
  key: HomeSectionKey,
  toIndex: number
): HomeSectionKey[] => {
  const from = order.indexOf(key);
  const to = Math.max(0, Math.min(Math.round(toIndex), order.length - 1));
  if (from < 0 || !Number.isFinite(to) || from === to) {
    return order;
  }

  const next = order.filter((item) => item !== key);
  next.splice(to, 0, key);
  return next;
};
