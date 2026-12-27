import {
  getFoodById as getFoodByIdFromCatalog,
  searchFoods as searchFoodsFromCatalog,
} from '../../services/foodCatalog.ts';
import type { FoodItem } from '../../types/food.ts';

// Compatibility export retained for legacy call sites.
// Foods are now loaded from SQLite via async helpers.
export const FOOD_DATABASE: FoodItem[] = [];

export const FOOD_CATEGORIES: Record<string, { label: string; color: string }> =
  {
    protein: { label: 'Proteins', color: 'red' },
    carbs: { label: 'Carbs', color: 'teal' },
    vegetables: { label: 'Vegetables', color: 'green' },
    fats: { label: 'Fats', color: 'yellow' },
    supplements: { label: 'Supplements', color: 'purple' },
    custom: { label: 'Custom', color: 'blue' },
    manual: { label: 'Manual', color: 'indigo' },
  };

// Helper to search foods
export const searchFoods = (query: string) => {
  return searchFoodsFromCatalog({ query });
};

// Helper to get food by ID
export const getFoodById = (id: string) => {
  return getFoodByIdFromCatalog(id);
};
