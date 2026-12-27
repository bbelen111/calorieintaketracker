import React from 'react';
import { useUnits } from '../../../hooks/useUnits';
import {
  FOOD_SOURCE_TYPES,
  getFoodCategoryMeta,
  getFoodSourceBadgeMeta,
  getFoodTagClassByColor,
} from '../../../utils/food/foodTags';
import { formatFavouritePortion } from '../../../utils/food/foodPresentation';
import type { FavouritePortion, FoodPortion } from '../../../types/food.ts';
import type { FoodOrigin } from '../../../utils/food/foodTags.ts';

/** The fields of a catalog food, recipe, favourite or logged entry it reads. */
interface TaggedFood extends FoodOrigin {
  category?: string | null;
  portionInfo?: Partial<FavouritePortion> | null;
  servings?: number;
  portions?: Partial<FoodPortion>[];
  grams?: number | null;
}

interface FoodTagBadgesProps {
  food: TaggedFood | null | undefined;
  showCategory?: boolean;
  showSource?: boolean;
  showPortion?: boolean;
  portionText?: string | null;
  className?: string;
}

const DEFAULT_CONTAINER_CLASS = 'flex items-center gap-2 flex-wrap';

export const FoodTagBadges = ({
  food,
  showCategory = true,
  showSource = true,
  showPortion = true,
  portionText = null,
  className = '',
}: FoodTagBadgesProps) => {
  const { food: foodUnit } = useUnits();

  if (!food) {
    return null;
  }

  const {
    sourceType,
    label: sourceLabel,
    color: sourceColor,
  } = getFoodSourceBadgeMeta(food);
  const categoryMeta = getFoodCategoryMeta(food.category);

  // A recipe the user never gave a macro category sits in the implicit
  // 'custom' one, which would only repeat what its Recipe badge already says.
  const isImplicitRecipeCategory =
    sourceType === FOOD_SOURCE_TYPES.RECIPE && categoryMeta?.key === 'custom';

  const shouldShowCategory =
    showCategory &&
    Boolean(categoryMeta) &&
    !isImplicitRecipeCategory &&
    sourceType !== FOOD_SOURCE_TYPES.CACHED &&
    sourceType !== FOOD_SOURCE_TYPES.MANUAL;

  const shouldShowSource = showSource && sourceType !== FOOD_SOURCE_TYPES.LOCAL;

  const resolvedPortionText =
    portionText ||
    formatFavouritePortion(food, foodUnit) ||
    (sourceType === FOOD_SOURCE_TYPES.RECIPE && food?.servings! > 0
      ? `${food.servings} ${food.servings === 1 ? 'serving' : 'servings'}`
      : food?.portions?.length! > 0
        ? `${food.portions!.length} ${food.portions!.length === 1 ? 'portion' : 'portions'}`
        : sourceType !== FOOD_SOURCE_TYPES.MANUAL && food?.grams
          ? foodUnit.format(food.grams, { space: false })
          : null);

  return (
    <div className={`${DEFAULT_CONTAINER_CLASS} ${className}`.trim()}>
      {shouldShowCategory ? (
        <span
          className={`text-xs px-2 py-0.5 rounded ${getFoodTagClassByColor(
            categoryMeta!.color
          )}`}
        >
          {categoryMeta!.label}
        </span>
      ) : null}

      {shouldShowSource ? (
        <span
          className={`text-xs px-2 py-0.5 rounded ${getFoodTagClassByColor(
            sourceColor
          )}`}
        >
          {sourceLabel}
        </span>
      ) : null}

      {showPortion && resolvedPortionText ? (
        <span className="text-xs text-muted">{resolvedPortionText}</span>
      ) : null}
    </div>
  );
};
