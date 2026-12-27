// Pure listing logic shared by every surface that browses foods the way the
// Food Search modal does (search, category / subcategory filters, sort, pinned
// foods first): `FoodSearchModal` and the recipe ingredient picker.
//
// This is the filter / sort / merge half of the search modal, moved out of it
// verbatim so the two can never drift. The stateful half (querying the catalog,
// paging, debouncing) stays with each surface.

import {
  matchesFoodSearchQuery,
  normalizeSearchText,
  parseSearchQuery,
  scoreFoodSearchRelevance,
} from './foodSearchQuery.ts';
import type { FoodItem, MacroValues, OnlineFood } from '../../types/food.ts';
import type { SearchableFood, SearchQuery } from './foodSearchQuery.ts';

export type FoodSortKey = 'name' | keyof MacroValues;
export type FoodSortOrder = 'asc' | 'desc';

export interface FoodFilterOption {
  label: string;
  color: string;
}

export interface FoodListQuery<Food extends FoodItem> {
  foods: Food[] | null | undefined;
  query?: string;
  category?: string | null;
  subcategory?: string | null;
  sortBy?: FoodSortKey;
  sortOrder?: FoodSortOrder;
}

type FoodList<Food> = Food[] | null | undefined;

export { matchesFoodSearchQuery, normalizeSearchText };

export const SORT_LABELS: Readonly<Record<FoodSortKey, string>> = Object.freeze(
  {
    name: 'Name',
    calories: 'Calories',
    protein: 'Protein',
    carbs: 'Carbs',
    fats: 'Fats',
  }
);

// Online results are filtered by the catalog's `type` instead of a macro
// category.
export const ONLINE_FOOD_CATEGORIES: Readonly<
  Record<string, FoodFilterOption>
> = Object.freeze({
  Brand: { label: 'Branded', color: 'blue' },
  Generic: { label: 'Generic', color: 'slate' },
});

const FILTER_ACTIVE_CLASS_BY_COLOR: Record<string, string> = {
  red: 'bg-accent-red',
  teal: 'bg-accent-teal',
  green: 'bg-accent-green',
  yellow: 'bg-accent-yellow',
  purple: 'bg-accent-purple',
  blue: 'bg-accent-blue',
  emerald: 'bg-accent-emerald',
  slate: 'bg-accent-slate',
  indigo: 'bg-accent-indigo',
  pink: 'bg-accent-pink',
};

export const getFilterActiveClass = (color: string): string =>
  `${FILTER_ACTIVE_CLASS_BY_COLOR[color] || 'bg-accent-slate'} text-primary-foreground`;

/** `energyNoun` names the calories sort in the user's energy unit. */
export const getSortLabel = (
  sortBy: FoodSortKey,
  sortOrder: FoodSortOrder,
  energyNoun?: string
): string => {
  const label =
    sortBy === 'calories' && energyNoun ? energyNoun : SORT_LABELS[sortBy];
  return `${label} ${sortOrder === 'asc' ? '↑' : '↓'}`;
};

// Query-aware name relevance: exact / inverted USDA head / primary segment
// matches beat forward prefixes, whole-word matches beat substrings, and
// brand / category matches rank last.
export const scoreLocalNameRelevance = (
  query: SearchQuery,
  food: SearchableFood,
  options?: { preferBrandMatches?: boolean }
): number => scoreFoodSearchRelevance(query, food, options);

/**
 * Merge food lists by id; when an id repeats, the LATER list wins. Rows without
 * an id are dropped. Order the lists from least to most authoritative.
 */
export const mergeFoodsById = <Food extends { id?: string }>(
  ...lists: FoodList<Food>[]
): Food[] => {
  const merged = new Map<string, Food>();
  lists.forEach((list) => {
    (Array.isArray(list) ? list : []).forEach((food) => {
      if (!food?.id) return;
      merged.set(food.id, food);
    });
  });
  return Array.from(merged.values());
};

/**
 * Append a freshly fetched page to rows already on screen. Unlike
 * `mergeFoodsById`, the EXISTING row wins, so a row never changes under the
 * user's finger when a later page repeats it.
 */
export const appendUniqueFoodsById = <Food extends { id?: string }>(
  baseRows: FoodList<Food>,
  extraRows: FoodList<Food>
): Food[] => {
  const merged = new Map<string, Food>();

  (Array.isArray(baseRows) ? baseRows : []).forEach((food) => {
    if (!food?.id) return;
    merged.set(food.id, food);
  });

  (Array.isArray(extraRows) ? extraRows : []).forEach((food) => {
    if (!food?.id || merged.has(food.id)) return;
    merged.set(food.id, food);
  });

  return Array.from(merged.values());
};

// The category filter for local foods: the catalog categories, plus "Recipes"
// and "Cached" once there is at least one row of that kind to filter by.
export const buildLocalCategoryOptions = (
  baseCategories: Record<string, FoodFilterOption>,
  hasCachedFoods: boolean,
  hasRecipes = false
): Record<string, FoodFilterOption> => {
  const options = { ...baseCategories };
  if (hasRecipes) {
    options.recipe = { label: 'Recipes', color: 'pink' };
  }
  if (hasCachedFoods) {
    options.cached = { label: 'Cached', color: 'purple' };
  }
  return options;
};

// Subcategories offered for the selected local category: the catalog's own list
// plus any carried by the merged foods (cached / custom rows).
export const buildLocalSubcategories = ({
  category,
  foods,
  catalogSubcategories,
}: {
  category: string | null | undefined;
  foods: FoodList<FoodItem>;
  catalogSubcategories: string[] | null | undefined;
}): string[] => {
  if (!category) return [];

  const subcategories = new Set<string>();
  (Array.isArray(catalogSubcategories) ? catalogSubcategories : []).forEach(
    (subcategory) => subcategories.add(subcategory)
  );
  (Array.isArray(foods) ? foods : []).forEach((food) => {
    if (food?.category === category && food?.subcategory) {
      subcategories.add(food.subcategory);
    }
  });
  return Array.from(subcategories).sort();
};

// For online results the second filter is the serving the preview is quoted at.
export const buildOnlineServingOptions = ({
  category,
  foods,
}: {
  category: string | null | undefined;
  foods: FoodList<OnlineFood>;
}): string[] => {
  if (!category) return [];

  const servings = new Set<string>();
  (Array.isArray(foods) ? foods : []).forEach((food) => {
    if (food?.type === category) {
      const servingInfo = food.previewMacros?.servingInfo;
      if (servingInfo) {
        servings.add(servingInfo);
      }
    }
  });
  return Array.from(servings).sort();
};

/**
 * Filter, sort and pin-order merged local foods.
 *
 * - `category` / `subcategory` narrow by exact match.
 * - `query` keeps foods whose name, brand or category contains it.
 * - Sorting by name is relevance-aware while a query is typed (exact / prefix /
 *   whole-word beat substrings, then shorter names first); otherwise name order
 *   follows `sortOrder`. Macro sorts read `per100g`.
 * - Foods whose id is in `pinnedIds` always come first (stable within each
 *   group).
 */
export const buildLocalFoodList = <Food extends FoodItem>({
  foods,
  query = '',
  category = null,
  subcategory = null,
  sortBy = 'name',
  sortOrder = 'asc',
  pinnedIds = [],
}: FoodListQuery<Food> & { pinnedIds?: string[] | null }): Food[] => {
  let results = Array.isArray(foods) ? [...foods] : [];

  if (category) {
    results = results.filter((food) => {
      if (food.category === category) {
        return true;
      }
      if (Array.isArray(food.tags) && food.tags.includes(category)) {
        return true;
      }
      if (
        category === 'custom' &&
        (food.isCustom === true ||
          food.source === 'user' ||
          food.isRecipe === true ||
          food.source === 'recipe')
      ) {
        return true;
      }
      if (
        category === 'recipe' &&
        (food.isRecipe === true || food.source === 'recipe')
      ) {
        return true;
      }
      return false;
    });
  }

  if (subcategory) {
    results = results.filter((food) => food.subcategory === subcategory);
  }

  const parsedQuery = parseSearchQuery(query);

  if (parsedQuery) {
    results = results.filter((food) =>
      matchesFoodSearchQuery(parsedQuery, food)
    );
  }

  if (sortBy === 'name' && parsedQuery) {
    const scoreByFood = new Map<Food, number>();
    results.forEach((food) => {
      scoreByFood.set(food, scoreLocalNameRelevance(parsedQuery, food));
    });

    results.sort((a, b) => {
      const scoreA = scoreByFood.get(a) ?? 0;
      const scoreB = scoreByFood.get(b) ?? 0;

      if (scoreA !== scoreB) {
        return scoreB - scoreA;
      }

      const lengthA = String(a?.name ?? '').length;
      const lengthB = String(b?.name ?? '').length;
      if (lengthA !== lengthB) {
        return lengthA - lengthB;
      }

      return String(a.name ?? '').localeCompare(String(b.name ?? ''));
    });
  } else {
    results.sort((a, b) => {
      if (sortBy === 'name') {
        const compare = String(a.name ?? '').localeCompare(
          String(b.name ?? '')
        );
        return sortOrder === 'asc' ? compare : -compare;
      }

      const aValue = Number(a?.per100g?.[sortBy] ?? 0);
      const bValue = Number(b?.per100g?.[sortBy] ?? 0);
      return sortOrder === 'asc' ? aValue - bValue : bValue - aValue;
    });
  }

  const pinned = new Set(Array.isArray(pinnedIds) ? pinnedIds : []);
  if (pinned.size === 0) {
    return results;
  }

  // Array#sort is stable, so each group keeps the order established above.
  return [...results].sort((a, b) => {
    const aIsPinned = pinned.has(a.id);
    const bIsPinned = pinned.has(b.id);
    if (aIsPinned && !bIsPinned) return -1;
    if (!aIsPinned && bIsPinned) return 1;
    return 0;
  });
};

/**
 * Filter and sort online catalog results (type, serving, then relevance / macro
 * / name). When a query is active on the default sort (name ascending), the
 * cloud catalog's relevance order is preserved instead of being overwritten by
 * alphabetical sorting.
 */
export const buildOnlineFoodList = <Food extends OnlineFood>({
  foods,
  query = '',
  category = null,
  subcategory = null,
  sortBy = 'name',
  sortOrder = 'asc',
}: FoodListQuery<Food>): Food[] => {
  let results = Array.isArray(foods) ? [...foods] : [];

  if (category) {
    results = results.filter((food) => food.type === category);
  }

  if (subcategory) {
    results = results.filter(
      (food) => food.previewMacros?.servingInfo === subcategory
    );
  }

  if (sortBy === 'name' && sortOrder === 'asc' && normalizeSearchText(query)) {
    return results;
  }

  return [...results].sort((a, b) => {
    let compareValue = 0;

    if (sortBy === 'name') {
      compareValue = String(a?.name ?? '').localeCompare(String(b?.name ?? ''));
    } else {
      const aValue = Number(
        a?.previewMacros?.[sortBy] ?? a?.per100g?.[sortBy] ?? 0
      );
      const bValue = Number(
        b?.previewMacros?.[sortBy] ?? b?.per100g?.[sortBy] ?? 0
      );
      compareValue = aValue - bValue;
    }

    return sortOrder === 'asc' ? compareValue : -compareValue;
  });
};
