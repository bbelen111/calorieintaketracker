// Logged nutrition entries are denormalised snapshots: what the user saw when
// logging must be what gets stored, and what they see again when editing.

import {
  NUTRIENT_KEYS,
  normalizeNutrientValue,
} from '../../constants/nutrients/nutrients.ts';
import { buildRecipeFood, favouriteToIngredientFood } from './recipe.ts';
import type {
  FoodEntry,
  FoodFavourite,
  FoodItem,
  MacroValues,
  MicroValues,
  NutrientKey,
  Recipe,
} from '../../types/food.ts';
import type { Untrusted } from '../../types/primitives.ts';

type EntryInput = Untrusted<FoodEntry>;

/** A food to log again, with the entry details the picker can't rebuild. */
export type RelogFood = FoodItem & { entryMetadata?: Partial<FoodEntry> };

interface RelogSources {
  recipes?: Recipe[] | null;
  favourites?: FoodFavourite[] | null;
  cachedFoods?: FoodItem[] | null;
  getCatalogFoodById?: (
    id: string
  ) => Promise<FoodItem | null | undefined> | FoodItem | null | undefined;
}

const DEFAULT_PORTION_GRAMS = 100;
// Fine enough that scaling back to the logged grams reproduces the entry.
const PER_100G_PRECISION = 1000;
// What an entry records about itself that the portion picker can't rebuild.
const ENTRY_METADATA_KEYS: (keyof FoodEntry)[] = [
  'source',
  'subcategory',
  'aiLookupUsed',
  'aiLookupSource',
];
// What carries over when a weightless entry is logged again by hand.
const MANUAL_RELOG_KEYS: (keyof FoodEntry)[] = [
  'foodId',
  'brand',
  'category',
  'source',
];

const pickDefined = (
  value: EntryInput,
  keys: (keyof FoodEntry)[]
): Partial<FoodEntry> =>
  Object.fromEntries(
    keys.filter((key) => value?.[key] != null).map((key) => [key, value![key]])
  );

const toNonNegativeNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

const roundTenth = (value: number): number => Math.round(value * 10) / 10;

/**
 * Nutrition an AI chat entry is logged (or favourited) with: exactly what its
 * card shows. Any database substitution already happened in
 * `resolveAiFoodEntry`, so it must not happen a second time here. Untracked
 * micro nutrients are left out, never turned into 0.
 */
export const buildAiEntryNutrition = (entry: EntryInput) => {
  const grams = Number(entry?.grams);
  const nutrition: MacroValues &
    Partial<MicroValues> & { grams: number | null } = {
    grams: Number.isFinite(grams) && grams > 0 ? Math.round(grams) : null,
    calories: Math.round(toNonNegativeNumber(entry?.calories)),
    protein: roundTenth(toNonNegativeNumber(entry?.protein)),
    carbs: roundTenth(toNonNegativeNumber(entry?.carbs)),
    fats: roundTenth(toNonNegativeNumber(entry?.fats)),
  };

  (NUTRIENT_KEYS as NutrientKey[]).forEach((key) => {
    const value = normalizeNutrientValue(entry?.[key], key);
    if (value != null) {
      nutrition[key] = value;
    }
  });

  return nutrition;
};

/**
 * Rebuilds an editable food from a logged entry whose source food can't be
 * looked up (AI, online, barcode, custom, deleted recipe). Identity and
 * category come from the entry itself; an unknown category stays unknown.
 */
export const buildFallbackFoodFromEntry = (entry: EntryInput): FoodItem => {
  const grams =
    Number.isFinite(entry?.grams) && (entry!.grams as number) > 0
      ? (entry!.grams as number)
      : DEFAULT_PORTION_GRAMS;
  const toPer100g = (value: unknown): number =>
    Math.round(
      ((toNonNegativeNumber(value) * 100) / grams) * PER_100G_PRECISION
    ) / PER_100G_PRECISION;

  const per100g: MacroValues & Partial<MicroValues> = {
    calories: toPer100g(entry?.calories),
    protein: toPer100g(entry?.protein),
    carbs: toPer100g(entry?.carbs),
    fats: toPer100g(entry?.fats),
  };
  (NUTRIENT_KEYS as NutrientKey[]).forEach((key) => {
    const value = entry?.[key];
    per100g[key] = value == null || value === '' ? null : toPer100g(value);
  });

  return {
    id: (entry?.foodId || `manual_${entry?.id ?? Date.now()}`) as string,
    name: String(entry?.name ?? '').trim() || 'Custom food',
    brand: (entry?.brand || null) as string | null,
    category: (entry?.category || null) as string | null,
    subcategory: (entry?.subcategory || null) as string | null,
    per100g,
    portions: [],
  };
};

const isSavedCustomFood = (favourite: FoodFavourite): boolean =>
  (favourite?.source === 'user' || favourite?.isCustom === true) &&
  favourite.source !== 'manual' &&
  favourite.category !== 'manual';

/**
 * The food to open the portion picker on when logging an entry again. A food
 * that can still be looked up is used as it is now (so its portions are offered);
 * otherwise it is rebuilt from the entry, carrying `entryMetadata` for the new log.
 */
export const resolveFoodForRelog = async (
  entry: Partial<FoodEntry> | null | undefined,
  { recipes, favourites, cachedFoods, getCatalogFoodById }: RelogSources = {}
): Promise<RelogFood> => {
  const foodId = entry?.foodId;

  if (foodId) {
    const recipeFood = buildRecipeFood(
      (recipes ?? []).find((recipe) => recipe?.id === foodId)
    );
    if (recipeFood) {
      return recipeFood;
    }

    const customFood = favouriteToIngredientFood(
      (favourites ?? []).find(
        (favourite) =>
          favourite?.foodId === foodId && isSavedCustomFood(favourite)
      )
    );
    if (customFood) {
      return customFood;
    }

    try {
      const catalogFood = await getCatalogFoodById?.(foodId);
      if (catalogFood) {
        return catalogFood;
      }
    } catch (error) {
      console.warn('Food catalog lookup failed for a recent food', error);
    }

    const cachedFood = (cachedFoods ?? []).find(
      (food) => food?.id === foodId && food.per100g
    );
    if (cachedFood) {
      return cachedFood;
    }
  }

  return {
    ...buildFallbackFoodFromEntry(entry),
    entryMetadata: pickDefined(entry, ENTRY_METADATA_KEYS),
  };
};

/**
 * Identity a hand-logged repeat of `entry` keeps. A renamed food is a different
 * food, so it keeps nothing.
 */
export const pickManualRelogIdentity = (
  entry: Partial<FoodEntry> | null | undefined,
  name: unknown
): Partial<FoodEntry> =>
  entry && String(entry.name ?? '').trim() === String(name ?? '').trim()
    ? pickDefined(entry, MANUAL_RELOG_KEYS)
    : {};
