import { METRIC_UNITS } from '../units/unitFormatter.ts';
import { getTodayDateKey } from '../data/dateKeys.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';

export type FoodLogAction = 'logged' | 'updated' | 'removed' | 'removed_meal';

/** What happened to the food log, in stored units. */
export interface FoodLogEvent {
  action?: FoodLogAction;
  name?: string | null;
  mealType?: string | null;
  dateKey?: string | null;
  grams?: number | string | null;
  calories?: number | string | null;
  /** Foods in a removed meal, or logged together. */
  count?: number;
}

export interface FoodLogToast {
  id: string;
  action: FoodLogAction;
  tone: 'success' | 'removed';
  title: string;
  detail: string;
  count: number;
  totalCalories: number | null;
  mealType: string | null;
  dateKey: string | null;
  updatedAt: number;
}

interface ToastOptions {
  units?: UnitFormatter;
  todayKey?: string;
  now?: number;
  id?: string;
}

interface MergeToastOptions extends Omit<ToastOptions, 'id'> {
  durationMs?: number;
  nextId?: string;
}

export const FOOD_LOG_TOAST_DURATION_MS = 3200;

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const MEAL_LABELS: Readonly<Record<string, string>> = Object.freeze({
  breakfast: 'Breakfast',
  morning_snack: 'Morning Snack',
  lunch: 'Lunch',
  afternoon_snack: 'Afternoon Snack',
  dinner: 'Dinner',
  evening_snack: 'Evening Snack',
  other: 'Other',
});

const getMealLabel = (mealType: string | null) => {
  if (!mealType) {
    return null;
  }
  return MEAL_LABELS[mealType] ?? MEAL_LABELS.other;
};

const isCanonicalDateKey = (value: unknown) => {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!DATE_KEY_PATTERN.test(trimmed)) {
    return false;
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  return parsed.toISOString().slice(0, 10) === trimmed;
};

const formatToastDatePrefix = (dateKey: string | null, todayKey: string) => {
  if (
    !dateKey ||
    !todayKey ||
    dateKey === todayKey ||
    !isCanonicalDateKey(dateKey)
  ) {
    return null;
  }

  const parsed = new Date(`${dateKey}T00:00:00Z`);
  return parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: dateKey.slice(0, 4) === todayKey.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC',
  });
};

const toFiniteNumber = (value: unknown): number | null => {
  if (value === '' || value == null) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

const sanitizeFoodName = (name: unknown): string =>
  typeof name === 'string' && name.trim() ? name.trim() : 'Food';

/**
 * Builds presentation metadata and copy for a food-logging toast event.
 *
 * Canonical numbers (`calories`, `grams`) are formatted at build time using the
 * injected `units` formatter so coalesced sums stay exact before rounding.
 */
export const buildFoodLogToast = (
  event: FoodLogEvent | null | undefined,
  options: ToastOptions = {}
): FoodLogToast => {
  const {
    units = METRIC_UNITS,
    todayKey = getTodayDateKey(),
    now = Date.now(),
    id = `food-toast-${now}`,
  } = options;

  const action = event?.action || 'logged';
  const tone =
    action === 'removed' || action === 'removed_meal' ? 'removed' : 'success';
  const dateKey =
    typeof event?.dateKey === 'string' && event.dateKey.trim()
      ? event.dateKey.trim()
      : null;
  const datePrefix = formatToastDatePrefix(dateKey, todayKey);
  const mealType = event?.mealType || null;
  const mealLabel = getMealLabel(mealType);
  const grams = toFiniteNumber(event?.grams);
  const weightText =
    grams != null && grams > 0 ? units.food.format(grams) : null;
  const calories = toFiniteNumber(event?.calories);
  const energyText = calories != null ? units.energy.format(calories) : null;
  const count =
    action === 'removed_meal'
      ? Math.max(0, Math.floor(Number(event?.count) || 0))
      : Math.max(1, Math.floor(Number(event?.count) || 1));

  let title;
  let detail;

  if (action === 'removed_meal') {
    title = `Removed ${mealLabel || 'Meal'}`;
    detail = [
      datePrefix,
      count > 0 ? `${count} ${count === 1 ? 'food' : 'foods'}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  } else if (action === 'removed') {
    title = `Removed ${sanitizeFoodName(event?.name)}`;
    detail = [datePrefix, mealLabel].filter(Boolean).join(' · ');
  } else if (action === 'updated') {
    title = `Updated ${sanitizeFoodName(event?.name)}`;
    detail = [datePrefix, mealLabel, weightText, energyText]
      .filter(Boolean)
      .join(' · ');
  } else if (count > 1) {
    title = `Logged ${count} foods`;
    detail = [datePrefix, mealLabel, energyText].filter(Boolean).join(' · ');
  } else {
    title = `Logged ${sanitizeFoodName(event?.name)}`;
    detail = [datePrefix, mealLabel, weightText, energyText]
      .filter(Boolean)
      .join(' · ');
  }

  return {
    id,
    action,
    tone,
    title,
    detail,
    count,
    totalCalories: calories,
    mealType,
    dateKey,
    updatedAt: now,
  };
};

/**
 * Coalesces rapid consecutive `logged` events on the same date into a single
 * summary toast while keeping its `id` stable so the UI updates in place.
 * Edits, deletes, cross-date logs, and expired toasts replace instead.
 */
export const mergeFoodLogToast = (
  previous: FoodLogToast | null | undefined,
  event: FoodLogEvent | null | undefined,
  nowOrOptions: number | MergeToastOptions | null = {}
): FoodLogToast => {
  const options =
    typeof nowOrOptions === 'number' ? { now: nowOrOptions } : nowOrOptions;

  const {
    now = Date.now(),
    units = METRIC_UNITS,
    todayKey = getTodayDateKey(),
    durationMs = FOOD_LOG_TOAST_DURATION_MS,
    nextId = `food-toast-${now}`,
  } = options ?? {};

  const eventDateKey =
    typeof event?.dateKey === 'string' && event.dateKey.trim()
      ? event.dateKey.trim()
      : null;

  const canCoalesce =
    previous != null &&
    previous.action === 'logged' &&
    event?.action === 'logged' &&
    (previous.dateKey ?? null) === eventDateKey &&
    now - (previous.updatedAt ?? 0) <= durationMs;

  if (!canCoalesce) {
    return buildFoodLogToast(event, { units, todayKey, now, id: nextId });
  }

  const nextCount = (previous.count || 1) + 1;
  const nextMealType =
    previous.mealType && event?.mealType && previous.mealType === event.mealType
      ? previous.mealType
      : null;
  const eventCalories = toFiniteNumber(event?.calories);
  const hasPreviousCalories = toFiniteNumber(previous.totalCalories) != null;
  const nextTotalCalories =
    hasPreviousCalories || eventCalories != null
      ? (toFiniteNumber(previous.totalCalories) ?? 0) + (eventCalories ?? 0)
      : null;

  return buildFoodLogToast(
    {
      action: 'logged',
      mealType: nextMealType,
      calories: nextTotalCalories,
      dateKey: previous.dateKey,
      count: nextCount,
    },
    {
      units,
      todayKey,
      now,
      id: previous.id,
    }
  );
};
