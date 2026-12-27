/** The fields that say where a food came from; it may be any kind of food. */
export interface FoodOrigin {
  source?: string | null;
  category?: string | null;
  isRecipe?: boolean;
  isCustom?: boolean;
  isCached?: boolean;
  cachedAt?: number | string | null;
}

export type FoodSourceType =
  (typeof FOOD_SOURCE_TYPES)[keyof typeof FOOD_SOURCE_TYPES];

interface TagMeta {
  label: string;
  color: string;
}

export const FOOD_SOURCE_TYPES = {
  CACHED: 'cached',
  LOCAL: 'local',
  MANUAL: 'manual',
  CUSTOM: 'custom',
  RECIPE: 'recipe',
  AI: 'ai',
} as const;

const FOOD_CATEGORY_META: Record<string, TagMeta> = {
  protein: { label: 'Proteins', color: 'red' },
  carbs: { label: 'Carbs', color: 'teal' },
  vegetables: { label: 'Vegetables', color: 'green' },
  fats: { label: 'Fats', color: 'yellow' },
  supplements: { label: 'Supplements', color: 'purple' },
  custom: { label: 'Custom', color: 'blue' },
  manual: { label: 'Manual', color: 'indigo' },
};

const TAG_COLOR_CLASS_MAP: Record<string, string> = {
  red: 'bg-accent-red/20 text-accent-red',
  teal: 'bg-accent-teal/20 text-accent-teal',
  green: 'bg-accent-green/20 text-accent-green',
  yellow: 'bg-accent-yellow/20 text-accent-yellow',
  purple: 'bg-accent-purple/20 text-accent-purple',
  blue: 'bg-accent-blue/20 text-accent-blue',
  emerald: 'bg-accent-emerald/20 text-accent-emerald',
  slate: 'bg-surface-highlight/60 text-muted',
  indigo: 'bg-accent-indigo/20 text-accent-indigo',
  pink: 'bg-accent-pink/20 text-accent-pink',
};

const SOURCE_META: Record<FoodSourceType, TagMeta> = {
  [FOOD_SOURCE_TYPES.CACHED]: { label: 'Cached', color: 'purple' },
  [FOOD_SOURCE_TYPES.MANUAL]: { label: 'Manual', color: 'indigo' },
  [FOOD_SOURCE_TYPES.CUSTOM]: { label: 'Custom', color: 'blue' },
  [FOOD_SOURCE_TYPES.RECIPE]: { label: 'Recipe', color: 'pink' },
  [FOOD_SOURCE_TYPES.AI]: { label: 'AI', color: 'blue' },
  [FOOD_SOURCE_TYPES.LOCAL]: { label: 'Local', color: 'slate' },
};

export const getFoodTagClassByColor = (color: string): string => {
  return TAG_COLOR_CLASS_MAP[color] || TAG_COLOR_CLASS_MAP.slate;
};

export const resolveFoodSourceType = (
  food: FoodOrigin | null | undefined
): FoodSourceType => {
  const source = String(food?.source ?? '').toLowerCase();
  const category = String(food?.category ?? '').toLowerCase();

  // A recipe is also `isCustom` (user-owned data), so it must be recognised
  // before the custom branch below or it would read as a plain custom food.
  if (food?.isRecipe === true || source === 'recipe') {
    return FOOD_SOURCE_TYPES.RECIPE;
  }

  const isExplicitlyCached =
    food?.isCached === true ||
    Number.isFinite(Number(food?.cachedAt)) ||
    category === 'cached';

  if (isExplicitlyCached) {
    return FOOD_SOURCE_TYPES.CACHED;
  }

  if (source === 'manual' || category === 'manual') {
    return FOOD_SOURCE_TYPES.MANUAL;
  }

  if (source === 'user' || source === 'custom' || food?.isCustom) {
    return FOOD_SOURCE_TYPES.CUSTOM;
  }

  if (source === 'ai') {
    return FOOD_SOURCE_TYPES.AI;
  }

  return FOOD_SOURCE_TYPES.LOCAL;
};

export const getFoodSourceBadgeMeta = (
  food: FoodOrigin | null | undefined
): TagMeta & { sourceType: FoodSourceType } => {
  const sourceType = resolveFoodSourceType(food);
  return {
    sourceType,
    ...(SOURCE_META[sourceType] || SOURCE_META[FOOD_SOURCE_TYPES.LOCAL]),
  };
};

export const getFoodCategoryMeta = (
  category: unknown
): (TagMeta & { key: string }) | null => {
  const safeCategory = String(category ?? '').toLowerCase();
  const definition = FOOD_CATEGORY_META[safeCategory];

  if (!definition) {
    return null;
  }

  return {
    key: safeCategory,
    label: definition.label,
    color: definition.color,
  };
};
