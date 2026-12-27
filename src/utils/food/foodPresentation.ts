import { formatOne } from '../formatting/format.ts';
import type { FavouritePortion, FoodPortion } from '../../types/food.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';

export const formatFoodDisplayName = ({
  name,
  brand,
}: {
  name?: unknown;
  brand?: unknown;
}): string => {
  const safeName = String(name ?? '').trim();
  const safeBrand = String(brand ?? '').trim();

  if (!safeName) {
    return safeBrand;
  }

  if (!safeBrand) {
    return safeName;
  }

  const normalizedName = safeName.toLowerCase();
  const normalizedBrand = safeBrand.toLowerCase();

  if (
    normalizedName.startsWith(`${normalizedBrand} - `) ||
    normalizedName.startsWith(`${normalizedBrand}-`) ||
    normalizedName.startsWith(`${normalizedBrand} `)
  ) {
    return safeName;
  }

  return `${safeBrand} - ${safeName}`;
};

/**
 * The named portion a favourite was saved with, such as `2 × 1 cup`. Older
 * favourites did not save the name, so it is looked up in the food's portions;
 * `null` when it is not there either.
 */
export const formatFavouritePortion = (
  {
    portionInfo,
    portions,
  }: {
    portionInfo?: Partial<FavouritePortion> | null;
    portions?: Partial<FoodPortion>[];
  },
  foodUnit: Pick<UnitFormatter['food'], 'formatPortionLabel'>
): string | null => {
  if (!portionInfo) {
    return null;
  }

  const name =
    portionInfo.portionName ||
    portions?.find((portion) => portion.id === portionInfo.portionId)?.label;

  return name
    ? `${formatOne(portionInfo.portionMultiplier)} × ${foodUnit.formatPortionLabel(name)}`
    : null;
};
