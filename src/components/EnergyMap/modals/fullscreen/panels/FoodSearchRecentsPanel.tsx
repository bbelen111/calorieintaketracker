import { useMemo } from 'react';
import { History, Search, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { FoodTagBadges } from '../../../common/FoodTagBadges.tsx';
import { getMealTypeById } from '../../../../../constants/meal/mealTypes.ts';
import { useEnergyMapStore } from '../../../../../store/useEnergyMapStore.ts';
import { formatOne } from '../../../../../utils/formatting/format.ts';
import { useUnits } from '../../../../../hooks/useUnits.ts';
import { formatFoodDisplayName } from '../../../../../utils/food/foodPresentation.ts';
import {
  buildRecentFoods,
  formatRecentDayLabel,
  searchRecentFoods,
  toRecentDisplayFood,
} from '../../../../../utils/food/recentFoods.ts';
import type { Easing } from 'framer-motion';
import type { FoodEntry } from '../../../../../types/food.ts';
import type { RecentFood } from '../../../../../utils/food/recentFoods.ts';

interface FoodSearchRecentsPanelProps {
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  onSelectRecent?: (entry: FoodEntry) => void;
  prefersReducedMotion: boolean;
}

const STAGGER_EASE: Easing = [0.32, 0.72, 0, 1];
const getRowDelay = (index: number) => Math.min(index * 0.018, 0.12);

const describeLastLog = ({ mealType, dateKey }: RecentFood) =>
  [getMealTypeById(mealType).label, formatRecentDayLabel(dateKey)]
    .filter(Boolean)
    .join(' · ');

export const FoodSearchRecentsPanel = ({
  searchQuery,
  onSearchQueryChange,
  onSelectRecent,
  prefersReducedMotion,
}: FoodSearchRecentsPanelProps) => {
  const { food: foodUnit, energy } = useUnits();
  const nutritionData = useEnergyMapStore(
    (state) => state.userData?.nutritionData
  );
  // Walks the whole log, so it only runs while this view is mounted.
  const recentFoods = useMemo(
    () => buildRecentFoods(nutritionData),
    [nutritionData]
  );
  const matches = useMemo(
    () => searchRecentFoods(recentFoods, searchQuery),
    [recentFoods, searchQuery]
  );

  if (recentFoods.length === 0) {
    return (
      <div className="px-4 text-center text-muted text-sm py-10">
        <History className="mx-auto mb-3 text-muted" size={32} />
        <p>Foods you log show up here.</p>
        <p className="text-xs mt-1">
          Log something with Search, AI Chat, Manual Entry or a barcode.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="px-4 mt-2">
        <div className="relative flex items-center">
          <Search
            className="absolute left-3 text-muted shrink-0 pointer-events-none"
            size={20}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => onSearchQueryChange(event.target.value)}
            placeholder="Search recent foods..."
            className="w-full bg-surface-highlight border border-border rounded-lg pl-11 pr-10 py-3 text-foreground placeholder:text-muted focus:outline-hidden focus:ring-1 focus:ring-accent-blue"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchQueryChange('')}
              className="absolute right-3 text-muted md:hover:text-foreground pressable-inline focus-ring shrink-0"
              aria-label="Clear search"
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      <p className="px-4 mt-2 text-muted text-sm">
        {matches.length} recent {matches.length === 1 ? 'food' : 'foods'}
      </p>

      <div className="flex-1 min-h-0 px-4 pt-2 pb-4">
        <div className="h-full overflow-y-auto overflow-x-hidden touch-action-pan-y space-y-2">
          {matches.length === 0 && (
            <p className="text-center text-muted text-sm py-10">
              No recent foods match &quot;{searchQuery.trim()}&quot;.
            </p>
          )}

          {matches.map((recent, index) => {
            const { entry } = recent;

            return (
              <motion.div
                key={recent.key}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : {
                        duration: 0.2,
                        ease: STAGGER_EASE,
                        delay: getRowDelay(index),
                      }
                }
              >
                <button
                  type="button"
                  onClick={() => onSelectRecent?.(entry)}
                  className="w-full text-left p-3 rounded-xl border border-border bg-surface-highlight transition-colors active:scale-[0.99] md:hover:border-accent-blue/40 pressable-card focus-ring"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <h4 className="font-semibold text-sm text-foreground truncate">
                        {formatFoodDisplayName({
                          name: entry.name || 'Unnamed Food',
                          brand: entry.brand,
                        })}
                      </h4>
                      <FoodTagBadges
                        food={toRecentDisplayFood(entry)}
                        className="mt-1"
                        portionText={describeLastLog(recent)}
                      />
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="text-muted text-[10px] font-medium whitespace-nowrap">
                        {(entry.grams ?? 0) > 0
                          ? `${foodUnit.format(entry.grams, { space: false })} · logged`
                          : 'logged'}
                      </span>
                      <div className="flex items-center gap-3 text-xs">
                        <div className="text-center">
                          <p className="text-accent-emerald font-bold">
                            {energy.compact(entry.calories || 0)}
                          </p>
                          <p className="text-muted">{energy.unit}</p>
                        </div>
                        <div className="text-center">
                          <p className="text-accent-red font-bold">
                            {formatOne(entry.protein || 0)}g
                          </p>
                          <p className="text-muted">prot</p>
                        </div>
                        <div className="text-center">
                          <p className="text-accent-teal font-bold">
                            {formatOne(entry.carbs || 0)}g
                          </p>
                          <p className="text-muted">carb</p>
                        </div>
                        <div className="text-center">
                          <p className="text-accent-yellow font-bold">
                            {formatOne(entry.fats || 0)}g
                          </p>
                          <p className="text-muted">fat</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </button>
              </motion.div>
            );
          })}
        </div>
      </div>
    </>
  );
};
