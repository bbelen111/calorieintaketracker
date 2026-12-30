/**
 * Guarded access to the app's own `HealthNutrition` plugin
 * (HealthNutritionPlugin.java / .swift): food that other apps logged, with the
 * name, meal, macros and nutrients the health plugin does not expose. Used by
 * the import hub, which asks for the permission first. Read-only.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { getMealTypeById } from '../constants/meal/mealTypes.ts';
import { formatDateKeyLocal } from '../utils/data/dateKeys.ts';
import { isRecord } from '../utils/data/typedObject.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import { getTimeOfDayFromEpochMs } from '../utils/formatting/time.ts';
import { toMealType } from '../utils/imports/files/fileFood.ts';
import { isNative } from '../utils/platform.ts';
import type { FoodCandidate } from '../types/imports.ts';
import type { TimeWindow } from '../types/sessions.ts';

interface HealthNutritionPlugin {
  /** Every record is checked before use. */
  readNutrition: (options: TimeWindow) => Promise<{ records?: unknown }>;
}

const PLUGIN_NAME = 'HealthNutrition';

let plugin: HealthNutritionPlugin | null = null;
const getPlugin = (): HealthNutritionPlugin | null => {
  if (!isNative() || !Capacitor.isPluginAvailable(PLUGIN_NAME)) {
    return null;
  }
  plugin ??= registerPlugin<HealthNutritionPlugin>(PLUGIN_NAME);
  return plugin;
};

const toText = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

const toNumber = (value: unknown): number | null =>
  Number.isFinite(value) ? value : null;

const toCandidate = (record: unknown): FoodCandidate[] => {
  if (!isRecord(record)) {
    return [];
  }
  const calories = toNumber(record.calories);
  const protein = toNumber(record.protein);
  const carbs = toNumber(record.carbs);
  const fats = toNumber(record.fats);
  // Water, caffeine and vitamins are nutrition records too, but not food.
  if (![calories, protein, carbs, fats].some((value) => value)) {
    return [];
  }
  const startMs = toNumber(record.startMs);
  const app = toText(record.sourceName) || toText(record.source);
  const mealType = toMealType(toText(record.meal));
  const label =
    mealType === 'other'
      ? ['Food', getTimeOfDayFromEpochMs(startMs)].filter(Boolean).join(' ')
      : getMealTypeById(mealType).label;
  return [
    {
      date:
        startMs === null ? '' : (formatDateKeyLocal(new Date(startMs)) ?? ''),
      mealType,
      app,
      name: toText(record.name) || (app ? `${label} (${app})` : label),
      grams: null,
      // Missing calories are reported by the plan, not counted as 0.
      calories: calories ?? Number.NaN,
      protein: protein ?? 0,
      carbs: carbs ?? 0,
      fats: fats ?? 0,
      fiber: toNumber(record.fiber),
      sodium: toNumber(record.sodium),
      saturatedFats: toNumber(record.saturatedFats),
      sugars: toNumber(record.sugars),
    },
  ];
};

/** All food logged in the window, or `null` when it can't be read. */
export const readHealthFood = async (
  window: TimeWindow
): Promise<FoodCandidate[] | null> => {
  try {
    const records = (await getPlugin()?.readNutrition(window))?.records;
    return Array.isArray(records) ? records.flatMap(toCandidate) : null;
  } catch (error) {
    console.warn(
      '[Import] Food read failed:',
      getErrorMessage(error, String(error))
    );
    return null;
  }
};
