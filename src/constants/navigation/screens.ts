// The five main screens and the user's arrangement of them
// (Settings -> Navigation). Screens can only be re-ordered, never added or
// removed, so a stored order is always settled back to a full permutation.

export type ScreenKey = (typeof SCREEN_KEYS)[keyof typeof SCREEN_KEYS];

export const SCREEN_KEYS = Object.freeze({
  LOGBOOK: 'logbook',
  TRACKER: 'tracker',
  HOME: 'home',
  ACTIVITY: 'activity',
  INSIGHTS: 'insights',
});

export const SCREEN_DEFINITIONS = Object.freeze({
  [SCREEN_KEYS.LOGBOOK]: {
    label: 'Logbook',
    description: 'Phases and daily ledger',
  },
  [SCREEN_KEYS.TRACKER]: {
    label: 'Tracker',
    description: 'Meals, calories and macros',
  },
  [SCREEN_KEYS.HOME]: {
    label: 'Home',
    description: 'Goal and today’s activity',
  },
  [SCREEN_KEYS.ACTIVITY]: {
    label: 'Activity',
    description: 'Steps, workouts and cardio',
  },
  [SCREEN_KEYS.INSIGHTS]: {
    label: 'Insights',
    description: 'Body metrics and trends',
  },
});

export const DEFAULT_SCREEN_ORDER: readonly ScreenKey[] = Object.freeze([
  SCREEN_KEYS.LOGBOOK,
  SCREEN_KEYS.TRACKER,
  SCREEN_KEYS.HOME,
  SCREEN_KEYS.ACTIVITY,
  SCREEN_KEYS.INSIGHTS,
]);

const LEGACY_SCREEN_KEY_MAP: Readonly<Record<string, ScreenKey>> =
  Object.freeze({
    'calorie-map': SCREEN_KEYS.ACTIVITY,
  });

/**
 * Settle any stored value into a full order: legacy keys are migrated in-place,
 * unknown keys and repeats are dropped, and screens the value lacks are
 * appended in their default order.
 */
export const normalizeScreenOrder = (value: unknown): ScreenKey[] => {
  const stored = Array.isArray(value)
    ? (value as ScreenKey[])
        .map((key) => LEGACY_SCREEN_KEY_MAP[key] ?? key)
        .filter((key) => DEFAULT_SCREEN_ORDER.includes(key))
    : [];

  return [...new Set([...stored, ...DEFAULT_SCREEN_ORDER])];
};

export const isSameScreenOrder = (first: unknown, second: unknown): boolean =>
  Array.isArray(first) &&
  Array.isArray(second) &&
  first.length === second.length &&
  first.every((key, index) => key === second[index]);

/** Exchange the slots of two screens. Unknown keys leave the order alone. */
export const swapScreens = (
  order: ScreenKey[],
  firstKey: ScreenKey,
  secondKey: ScreenKey
): ScreenKey[] => {
  const first = order.indexOf(firstKey);
  const second = order.indexOf(secondKey);
  if (first < 0 || second < 0 || first === second) {
    return order;
  }

  const next = [...order];
  next[first] = secondKey;
  next[second] = firstKey;
  return next;
};

/** Move one screen to another slot, shifting the ones in between. */
export const moveScreen = (
  order: ScreenKey[],
  key: ScreenKey,
  toIndex: number
): ScreenKey[] => {
  const from = order.indexOf(key);
  const to = Math.max(0, Math.min(Math.round(toIndex), order.length - 1));
  if (from < 0 || !Number.isFinite(to) || from === to) {
    return order;
  }

  const next = order.filter((item) => item !== key);
  next.splice(to, 0, key);
  return next;
};
