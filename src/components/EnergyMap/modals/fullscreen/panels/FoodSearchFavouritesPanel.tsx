import React from 'react';
import { Heart, Edit3, Trash2 } from 'lucide-react';
import { FoodTagBadges } from '../../../common/FoodTagBadges';
import { formatOne } from '../../../../../utils/formatting/format';
import { useUnits } from '../../../../../hooks/useUnits';
import {
  formatFavouritePortion,
  formatFoodDisplayName,
} from '../../../../../utils/food/foodPresentation';
import {
  FOOD_SOURCE_TYPES,
  resolveFoodSourceType,
} from '../../../../../utils/food/foodTags';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { FoodFavourite, MacroValues } from '../../../../../types/food.ts';
import type { EntityId } from '../../../../../types/primitives.ts';

type CardEvent = MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>;

interface FoodSearchFavouritesPanelProps {
  sortedFavourites: FoodFavourite[];
  hasFavourites: boolean;
  handleFavouriteCardClick: (
    favourite: FoodFavourite,
    isManual: boolean,
    event: CardEvent
  ) => void;
  handleFavouriteEdit: (favourite: FoodFavourite, event: CardEvent) => void;
  onEditCustomFood?: (favourite: FoodFavourite, event: CardEvent) => void;
  onEditRecipe?: (favourite: FoodFavourite, event: CardEvent) => void;
  onDeleteFavourite?: (id: EntityId) => void;
  onRequestDeleteFavourite?: (favourite: FoodFavourite) => void;
  setPendingDeleteId?: (id: EntityId) => void;
  openDeleteConfirm?: () => void;
}

export const FoodSearchFavouritesPanel = ({
  sortedFavourites,
  hasFavourites,
  handleFavouriteCardClick,
  handleFavouriteEdit,
  onEditCustomFood,
  onEditRecipe,
  onDeleteFavourite,
  onRequestDeleteFavourite,
  setPendingDeleteId,
  openDeleteConfirm,
}: FoodSearchFavouritesPanelProps) => {
  const { food: foodUnit, energy } = useUnits();

  if (!hasFavourites) {
    return (
      <div className="text-center text-muted text-sm py-10">
        <Heart className="mx-auto mb-3 text-muted" size={32} />
        <p>No favourite foods yet.</p>
        <p className="text-xs mt-1">
          Add foods to your favourites for quick access.
        </p>
      </div>
    );
  }

  return (
    <>
      {sortedFavourites.map((favourite) => {
        const key = favourite.id ?? `${favourite.name}-${favourite.grams}`;
        const sourceType = resolveFoodSourceType(favourite);
        const isManual = sourceType === FOOD_SOURCE_TYPES.MANUAL;
        const isCustom = sourceType === FOOD_SOURCE_TYPES.CUSTOM;
        const isRecipe = sourceType === FOOD_SOURCE_TYPES.RECIPE;
        const favouritePortionText = favourite.portionInfo
          ? (formatFavouritePortion(favourite, foodUnit) ??
            foodUnit.format(favourite.grams, { space: false }))
          : isRecipe
            ? 'per serving'
            : isCustom && favourite.per100g
              ? foodUnit.basisLabel
              : !isManual && favourite.grams
                ? foodUnit.format(favourite.grams, { space: false })
                : null;
        // A custom food's row is its per-amount nutrition, not a logged portion.
        const rowValue = (key: keyof MacroValues) =>
          isCustom && favourite.per100g
            ? foodUnit.perBasis(favourite.per100g[key])
            : favourite[key] || 0;
        const canEditInFavourites =
          isManual ||
          (isCustom && typeof onEditCustomFood === 'function') ||
          (isRecipe && typeof onEditRecipe === 'function');
        const editAriaLabel = isRecipe
          ? `Edit recipe ${favourite.name || ''}`.trim()
          : isCustom
            ? `Edit custom food ${favourite.name || ''}`.trim()
            : 'Edit manual entry';
        const canDeleteInFavourites =
          favourite.id != null &&
          (typeof onRequestDeleteFavourite === 'function' ||
            typeof onDeleteFavourite === 'function');

        return (
          <div
            key={key}
            className="w-full text-left p-4 rounded-xl border border-border bg-surface-highlight transition-colors md:hover:border-accent-emerald/40 cursor-pointer"
            role="button"
            tabIndex={0}
            onClick={(event) =>
              handleFavouriteCardClick(favourite, isManual, event)
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                handleFavouriteCardClick(favourite, isManual, event);
              }
            }}
          >
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm leading-tight text-foreground truncate">
                  {formatFoodDisplayName({
                    name: favourite.name || 'Unnamed Food',
                    brand: favourite.brand,
                  })}
                </p>
                <FoodTagBadges
                  food={favourite}
                  className="mt-1"
                  portionText={favouritePortionText}
                />

                <div className="flex items-center gap-3 mt-2 text-xs">
                  <span className="text-accent-green font-medium">
                    {energy.compact(rowValue('calories'))} {energy.unit}
                  </span>
                  <span className="text-accent-red font-medium">
                    {formatOne(rowValue('protein'))}g P
                  </span>
                  <span className="text-accent-teal font-medium">
                    {formatOne(rowValue('carbs'))}g C
                  </span>
                  <span className="text-accent-yellow font-medium">
                    {formatOne(rowValue('fats'))}g F
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {canEditInFavourites && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      if (isRecipe) {
                        onEditRecipe?.(favourite, event);
                      } else if (isCustom) {
                        onEditCustomFood?.(favourite, event);
                      } else {
                        handleFavouriteEdit(favourite, event);
                      }
                    }}
                    className="shrink-0 w-11 h-11 rounded-full bg-surface-highlight/20 md:hover:bg-accent-blue/20 transition-colors flex items-center justify-center"
                    aria-label={editAriaLabel}
                    title="Edit"
                  >
                    <Edit3 size={20} className="text-foreground" />
                  </button>
                )}

                {canDeleteInFavourites && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      if (typeof onRequestDeleteFavourite === 'function') {
                        onRequestDeleteFavourite(favourite);
                      } else {
                        setPendingDeleteId?.(favourite.id);
                        openDeleteConfirm?.();
                      }
                    }}
                    className="shrink-0 w-11 h-11 rounded-full bg-surface-highlight/20 md:hover:bg-accent-red/20 transition-colors flex items-center justify-center"
                    aria-label={
                      isRecipe
                        ? `Delete recipe ${favourite.name || ''}`.trim()
                        : 'Delete favourite food'
                    }
                    title={
                      isRecipe ? 'Delete recipe' : 'Remove from favourites'
                    }
                  >
                    <Trash2
                      size={20}
                      className="text-foreground md:hover:text-accent-red"
                    />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
};
