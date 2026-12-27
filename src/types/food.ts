import type { DateKey, EntityId } from './primitives.ts';

export type MacroKey = 'protein' | 'carbs' | 'fats';
export type NutrientKey = 'fiber' | 'sodium' | 'saturatedFats' | 'sugars';

/** One number per macro: grams, calories or a ratio, depending on the owner. */
export type MacroMap = Record<MacroKey, number>;
/** Grams each macro is pinned to; `null` = not pinned. */
export type MacroLocks = Record<MacroKey, number | null>;

export interface MacroValues extends MacroMap {
  calories: number;
}

/** `null` = untracked, `0` = measured zero. */
export type MicroValues = Record<NutrientKey, number | null>;

export type NutritionValues = MacroValues & MicroValues;

export interface FoodPortion {
  id: string;
  label: string;
  grams: number;
}

/** A food that can be picked: catalog row, cached food, custom food, recipe. */
export interface FoodItem {
  id: string;
  name: string;
  brand?: string | null;
  category?: string | null;
  subcategory?: string | null;
  tags?: string[];
  source?: string | null;
  isCustom?: boolean;
  isRecipe?: boolean;
  per100g: MacroValues & Partial<MicroValues>;
  portions: FoodPortion[];
  /** Recipes only. */
  servingGrams?: number;
}

/** A row of the online catalog. */
export interface OnlineFood extends FoodItem {
  type?: string | null;
  /** The values shown in the list, for one serving. */
  previewMacros?: (MacroValues & { servingInfo?: string }) | null;
}

/** A logged food: a snapshot of what the user saw when logging it. */
export interface FoodEntry extends MacroValues, Partial<MicroValues> {
  id: EntityId;
  name: string;
  /** `null` when it was logged without a weight. */
  grams: number | null;
  foodId?: string | null;
  brand?: string | null;
  category?: string | null;
  subcategory?: string | null;
  source?: string | null;
  timestamp?: string | number;
  aiLookupUsed?: boolean;
  aiLookupSource?: string | null;
}

/** One day's entries per meal type (`constants/meal/mealTypes.ts`). */
export type DayMeals = Record<string, FoodEntry[]>;
export type NutritionData = Record<DateKey, DayMeals>;

/** The named portion a favourite was saved with. */
export interface FavouritePortion {
  portionId: string;
  /** Missing on favourites saved before December 2026. */
  portionName?: string;
  portionMultiplier: number;
  portionGrams: number;
}

/** The food a favourite is made from; an AI estimate may have no per-100g. */
export type FavouriteSourceFood = Partial<Omit<FoodItem, 'id' | 'per100g'>> & {
  id?: string | null;
  per100g?: FoodItem['per100g'] | null;
};

/** Older favourites hold only the values of the grams they were saved at. */
export interface FoodFavourite extends Partial<Omit<FoodEntry, 'id'>> {
  id: EntityId;
  tags?: string[];
  isCustom?: boolean;
  isRecipe?: boolean;
  per100g?: FoodItem['per100g'] | null;
  portions?: FoodPortion[];
  portionInfo?: FavouritePortion | null;
}

export interface RecipeIngredient {
  id: string;
  foodId: string | null;
  name: string;
  brand: string | null;
  source: string | null;
  category: string | null;
  grams: number;
  per100g: NutritionValues;
  portionLabel: string | null;
}

/** The only persisted form of a recipe; see `buildRecipeFood`. */
export interface Recipe {
  id: string;
  name: string;
  category: string;
  tags: string[];
  servings: number;
  cookedWeightGrams: number | null;
  ingredients: RecipeIngredient[];
  portions: FoodPortion[];
  createdAt: number | string | null;
  updatedAt: number | string | null;
}
