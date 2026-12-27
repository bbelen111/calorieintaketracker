import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChefHat,
  CheckCircle2,
  CloudOff,
  Database,
  Globe,
  Search,
  WifiOff,
  X,
} from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { ModalShell } from '../../common/ModalShell.tsx';
import {
  FullscreenBackButton,
  FullscreenHeaderActionPill,
} from '../../common/FullscreenHeaderButtons.tsx';
import { SegmentedToggle } from '../../common/SegmentedToggle.tsx';
import { FoodPortionModal } from '../pickers/FoodPortionModal.tsx';
import { FoodSearchFilterControls } from './panels/FoodSearchFilterControls.tsx';
import { FoodSearchMealPreviewPanel } from './panels/FoodSearchMealPreviewPanel.tsx';
import { FoodSearchResultsPanel } from './panels/FoodSearchResultsPanel.tsx';
import { SettingsReveal } from './SettingsReveal.tsx';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { useFoodBrowser } from '../../../../hooks/useFoodBrowser.ts';
import { useNetworkStatus } from '../../../../hooks/useNetworkStatus.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  addToFoodCache,
  trimFoodCache,
} from '../../../../services/foodCache.ts';
import { getFilterActiveClass } from '../../../../utils/food/foodListing.ts';
import { formatFoodDisplayName } from '../../../../utils/food/foodPresentation.ts';
import { scaleMacrosFromPer100g } from '../../../../utils/food/portionNormalization.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import {
  favouriteToIngredientFood,
  isRecipeFood,
} from '../../../../utils/food/recipe.ts';
import { isEventInside } from '../../../../utils/visuals/domEvents.ts';
import type { Easing } from 'framer-motion';
import type { ComponentProps } from 'react';
import type {
  FoodItem,
  MacroValues,
  RecipeIngredient,
} from '../../../../types/food.ts';
import type { Untrusted } from '../../../../types/primitives.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type { RelogFood } from '../../../../utils/food/loggedEntry.ts';
import type { SegmentedOption } from '../../common/SegmentedToggle.tsx';

type SearchMode = ReturnType<typeof useFoodBrowser>['searchMode'];
type IngredientChoice = Parameters<
  NonNullable<ComponentProps<typeof FoodPortionModal>['onConfirmIngredient']>
>[0];

interface RecipeIngredientPickerModalProps extends ModalBaseProps {
  onPickIngredient?: (choice: {
    food: FoodItem | null;
    grams: number;
    portionLabel: string | null;
  }) => void;
  /** The recipe so far, shown in the preview panel. */
  ingredients?: RecipeIngredient[];
  ingredientCount?: number;
  onEditIngredient?: (
    id: string,
    amount: { grams: number; portionLabel: string | null }
  ) => void;
  onRemoveIngredient?: (id: string) => void;
  customFoods?: FoodItem[];
}

const MODAL_CLOSE_DELAY = 180;
const CACHE_LIMIT = 200; // same cap FoodSearchModal applies on cache-on-select
const ADDED_TOAST_MS = 2400;
const COUNT_FLASH_MS = 420;
const MAX_ANIMATED_ROWS = 16;
const PANEL_EASE: Easing = [0.32, 0.72, 0, 1];
const EMPTY: never[] = [];
const NOOP = () => {};

const isPickable = (food: Untrusted<FoodItem>) =>
  Boolean(food?.id) && Boolean(food?.per100g) && !isRecipeFood(food);

const ingredientToPortionFood = (ingredient: RecipeIngredient) => ({
  id: ingredient.foodId ?? ingredient.id,
  name: ingredient.name,
  brand: ingredient.brand ?? null,
  category: ingredient.category ?? 'custom',
  source: ingredient.source ?? null,
  per100g: ingredient.per100g,
  portions: [],
});

/**
 * The "Add ingredient" page of the recipe builder. It deliberately looks and
 * behaves like the Food Search modal's browse view - a Local | Online toggle,
 * a count + Filters row (category / subcategory / sort), pinned foods first,
 * progressive "Show more" - because it is the same job: find a food.
 *
 * Local lists, in one merged set: your pinned foods, favourites, cached foods
 * and the foods you added yourself, alongside the bundled catalog. It loads the
 * default catalog list on open, exactly like the search modal. Recipes are never
 * offered (no nesting).
 *
 * The filter / sort / merge logic is the search modal's own
 * (`utils/food/foodListing.ts`) and the stateful half is `useFoodBrowser`; the
 * rows are the search modal's `FoodSearchResultsPanel`. Picking a row opens the
 * Food Portion modal in ingredient mode; the page stays open after each add so
 * several ingredients can go in one visit.
 */
export const RecipeIngredientPickerModal = ({
  isOpen,
  isClosing,
  onClose,
  onPickIngredient,
  ingredients,
  ingredientCount,
  onEditIngredient,
  onRemoveIngredient,
  customFoods = EMPTY,
}: RecipeIngredientPickerModalProps) => {
  const prefersReducedMotion = useReducedMotionPreference();
  const units = useUnits();
  const resolvedIngredients = Array.isArray(ingredients) ? ingredients : EMPTY;
  const resolvedIngredientCount = ingredientCount ?? resolvedIngredients.length;
  const { foodFavourites, pinnedFoods, cachedFoods, updateCachedFoods } =
    useEnergyMapStore(
      (state) => ({
        foodFavourites: state.foodFavourites,
        pinnedFoods: state.pinnedFoods,
        cachedFoods: state.cachedFoods,
        updateCachedFoods: state.updateCachedFoods,
      }),
      shallow
    );
  const { isOnline } = useNetworkStatus();
  const portionModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);

  const favouriteFoods = useMemo(
    () => (foodFavourites ?? []).map(favouriteToIngredientFood).filter(Boolean),
    [foodFavourites]
  );
  const pickableCachedFoods = useMemo(
    () => (cachedFoods ?? []).filter(isPickable),
    [cachedFoods]
  );
  const pickableCustomFoods = useMemo(
    () => customFoods.filter(isPickable),
    [customFoods]
  );
  const pinnedFoodIds = pinnedFoods ?? EMPTY;

  const browser = useFoodBrowser({
    isOpen,
    isOnline,
    pinnedFoodIds,
    cachedFoods: pickableCachedFoods,
    favouriteFoods,
    customFoods: pickableCustomFoods,
  });

  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isRecipePreviewOpen, setIsRecipePreviewOpen] = useState(false);
  const [prevIngredientCount, setPrevIngredientCount] = useState(
    resolvedIngredientCount
  );
  const [flashTrigger, setFlashTrigger] = useState(0);
  const [isRecipeCountFlashing, setIsRecipeCountFlashing] = useState(false);
  const [selectedFood, setSelectedFood] = useState<RelogFood | null>(null);
  const [editingIngredient, setEditingIngredient] =
    useState<RecipeIngredient | null>(null);
  const [lastAdded, setLastAdded] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  if (prevIngredientCount !== resolvedIngredientCount) {
    setPrevIngredientCount(resolvedIngredientCount);
    if (isOpen && !isClosing) {
      setIsRecipeCountFlashing(true);
      setFlashTrigger((count) => count + 1);
    }
  }

  if (isClosing && isRecipePreviewOpen) {
    setIsRecipePreviewOpen(false);
  }

  useEffect(() => {
    if (flashTrigger === 0) return undefined;
    const timer = setTimeout(() => {
      setIsRecipeCountFlashing(false);
    }, COUNT_FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashTrigger]);

  useEffect(() => {
    if (!isFilterOpen) return undefined;

    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !isEventInside(event, dropdownRef.current)) {
        setIsFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isFilterOpen]);

  // Release the staged food only after the portion sheet has finished closing.
  useEffect(() => {
    if (!portionModal.isClosing) return undefined;
    const timer = setTimeout(() => {
      setSelectedFood(null);
      setEditingIngredient(null);
    }, MODAL_CLOSE_DELAY + 50);
    return () => clearTimeout(timer);
  }, [portionModal.isClosing]);

  useEffect(() => {
    if (!lastAdded) return undefined;
    const timer = setTimeout(() => setLastAdded(null), ADDED_TOAST_MS);
    return () => clearTimeout(timer);
  }, [lastAdded]);

  // Only the first screenful of rows plays the staggered rise-in; rows below
  // simply appear (they are off-screen and there is no delay worth staggering).
  const animatedFoodIds = useMemo(
    () =>
      Object.fromEntries(
        browser.visibleFoods
          .slice(0, MAX_ANIMATED_ROWS)
          .map((food) => [food.id, true])
      ),
    [browser.visibleFoods]
  );

  const previewEntries = useMemo(
    () =>
      resolvedIngredients.map((ingredient) => {
        const scaled = scaleMacrosFromPer100g(
          ingredient.per100g,
          ingredient.grams
        );
        return {
          ...ingredient,
          calories: scaled.calories,
          protein: scaled.protein,
          carbs: scaled.carbs,
          fats: scaled.fats,
        };
      }),
    [resolvedIngredients]
  );

  const handleSelectMode = (mode: SearchMode) => {
    setIsFilterOpen(false);
    browser.selectMode(mode);
  };

  const handleSelectFood = (food: FoodItem) => {
    if (browser.isOnlineMode) {
      // Same cache-on-select the main search does, so a picked online food is
      // available offline next time.
      updateCachedFoods(
        trimFoodCache(addToFoodCache(cachedFoods, food), CACHE_LIMIT)
      );
    }
    setEditingIngredient(null);
    setSelectedFood(food);
    portionModal.open();
  };

  const handleEditIngredient = async (
    entry: RecipeIngredient & Partial<MacroValues>
  ) => {
    if (!entry?.id) return;
    const ingredient =
      resolvedIngredients.find((item) => item.id === entry.id) ?? entry;
    let matchingFood =
      (ingredient.foodId &&
        (browser.displayFoods.find((item) => item.id === ingredient.foodId) ??
          pickableCustomFoods.find((item) => item.id === ingredient.foodId) ??
          pickableCachedFoods.find((item) => item.id === ingredient.foodId) ??
          favouriteFoods.find((item) => item.id === ingredient.foodId))) ||
      null;

    if (!matchingFood && ingredient.foodId) {
      try {
        const { getFoodById } =
          await import('../../../../services/foodCatalog.ts');
        matchingFood = await getFoodById(ingredient.foodId);
      } catch {
        matchingFood = null;
      }
    }

    setIsRecipePreviewOpen(false);
    setEditingIngredient(ingredient);
    setSelectedFood(
      matchingFood?.per100g ? matchingFood : ingredientToPortionFood(ingredient)
    );
    portionModal.open();
  };

  const handleDeleteIngredient = (entry: { id: string }) => {
    if (!entry?.id) return;
    onRemoveIngredient?.(entry.id);
  };

  const handleConfirmIngredient = ({
    food,
    grams,
    portionLabel,
  }: IngredientChoice) => {
    const label = `${formatFoodDisplayName({ name: food?.name, brand: food?.brand })} · ${units.food.format(grams)}`;
    if (editingIngredient) {
      onEditIngredient?.(editingIngredient.id, { grams, portionLabel });
      setLastAdded({
        id: Date.now(),
        text: `Updated ${label}`,
      });
    } else {
      onPickIngredient?.({ food, grams, portionLabel });
      setLastAdded({
        id: Date.now(),
        text: `Added ${label}`,
      });
    }
    portionModal.requestClose();
  };

  const handleModalClose = () => {
    if (isRecipePreviewOpen) {
      setIsRecipePreviewOpen(false);
      return;
    }
    onClose?.();
  };

  const handleClearFilters = () => {
    browser.clearFilters();
  };

  const showMore =
    browser.hasMore && !browser.isOnlineSearching && !browser.showLocalSkeleton;

  const toggleOptions: SegmentedOption<SearchMode>[] = [
    {
      id: 'local',
      label: 'Local',
      icon: Database,
      pillClassName: 'bg-accent-blue',
    },
    {
      id: 'online',
      label: 'Online',
      icon: isOnline ? Globe : WifiOff,
      pillClassName: 'bg-accent-emerald',
      disabled: !isOnline,
    },
  ];

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        onClose={handleModalClose}
        fullHeight
        overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch!"
        contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col overflow-x-hidden pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      >
        <div className="fullscreen-header flex shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <FullscreenBackButton onClick={() => onClose?.()} />
            <h3 className="truncate text-xl font-bold leading-tight text-foreground">
              Add ingredient
            </h3>
          </div>

          <FullscreenHeaderActionPill>
            <motion.button
              layout={prefersReducedMotion ? undefined : 'size'}
              type="button"
              onClick={() => setIsRecipePreviewOpen(true)}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              aria-label={`${resolvedIngredientCount} in recipe`}
              data-flashing={isRecipeCountFlashing ? 'true' : 'false'}
              className={`group/btn flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold text-primary-foreground transition-colors duration-300 active:bg-white/15 focus-ring md:hover:bg-white/10 ${
                isRecipeCountFlashing ? 'bg-white/25' : ''
              }`}
            >
              <span className="transition-transform group-active/btn:scale-95">
                In recipe
              </span>
              <span className="inline-flex min-w-5 items-center justify-center rounded-md bg-black/20 px-1.5 py-0.5 text-xs font-bold leading-none text-primary-foreground tabular-nums transition-transform group-active/btn:scale-95">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={`recipe-count-${resolvedIngredientCount}`}
                    initial={
                      prefersReducedMotion
                        ? false
                        : { opacity: 0, y: 6, scale: 0.9 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 1 }
                        : { opacity: 0, y: -6, scale: 0.9 }
                    }
                    transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
                  >
                    {resolvedIngredientCount}
                  </motion.span>
                </AnimatePresence>
              </span>
            </motion.button>
          </FullscreenHeaderActionPill>
        </div>

        <div className="fullscreen-body flex min-h-0 flex-1 flex-col border-t border-border bg-surface">
          <div className="mt-3 px-4">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 shrink-0 text-muted"
                size={20}
              />
              <input
                type="text"
                inputMode="search"
                value={browser.query}
                onChange={(event) => browser.setQuery(event.target.value)}
                placeholder={
                  browser.isOnlineMode
                    ? 'Search the online food database...'
                    : 'Search local foods...'
                }
                aria-label="Search ingredients"
                className="w-full rounded-lg border border-border bg-surface-highlight py-3 pl-11 pr-10 text-foreground placeholder:text-muted focus:outline-hidden focus:ring-1 focus:ring-accent-blue"
              />
              {browser.query ? (
                <button
                  type="button"
                  onClick={() => browser.setQuery('')}
                  className="absolute right-3 shrink-0 text-muted pressable-inline focus-ring md:hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X size={18} />
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-3 px-4">
            <SegmentedToggle
              ariaLabel="Ingredient source"
              options={toggleOptions}
              value={browser.searchMode}
              onChange={handleSelectMode}
            />
            <SettingsReveal open={!isOnline}>
              <div className="mt-2 flex items-center gap-2 rounded-lg border border-accent-amber/30 bg-accent-amber/10 px-3 py-2">
                <CloudOff size={16} className="shrink-0 text-accent-amber" />
                <p className="text-xs text-accent-amber">
                  You&apos;re offline. Online search requires an internet
                  connection.
                </p>
              </div>
            </SettingsReveal>
          </div>

          <FoodSearchFilterControls
            viewMode="search"
            searchMode={browser.searchMode}
            displayResults={browser.displayFoods}
            visibleResultsCount={browser.visibleFoods.length}
            isSearching={browser.isOnlineSearching}
            isLocalSearching={browser.showLocalSkeleton}
            resolvedCachedFoods={pickableCachedFoods}
            dropdownRef={dropdownRef}
            isFilterOpen={isFilterOpen}
            setIsFilterOpen={setIsFilterOpen}
            hasActiveFilters={browser.hasActiveFilters}
            clearFilters={handleClearFilters}
            selectedCategory={browser.selectedCategory}
            setSelectedCategory={browser.setSelectedCategory}
            selectedSubcategory={browser.selectedSubcategory}
            setSelectedSubcategory={browser.setSelectedSubcategory}
            categoryOptions={browser.categoryOptions}
            availableSubcategories={browser.availableSubcategories}
            sortBy={browser.sortBy}
            setSortBy={browser.setSortBy}
            sortOrder={browser.sortOrder}
            setSortOrder={browser.setSortOrder}
            getFilterActiveClass={getFilterActiveClass}
            getSortLabel={() => browser.sortLabel}
          />

          <div className="relative min-h-0 flex-1 px-4 pb-4">
            <div className="h-full touch-action-pan-y space-y-2 overflow-y-auto overflow-x-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`ingredient-results-${browser.searchMode}`}
                  initial={
                    prefersReducedMotion
                      ? false
                      : {
                          opacity: 0,
                          x: browser.isOnlineMode ? 12 : -12,
                        }
                  }
                  animate={{ opacity: 1, x: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : {
                          opacity: 0,
                          x: browser.isOnlineMode ? -12 : 12,
                        }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.18, ease: PANEL_EASE }
                  }
                  className="space-y-2"
                >
                  <FoodSearchResultsPanel
                    searchMode={browser.searchMode}
                    activeSearchSource={
                      browser.isOnlineMode ? 'cloud' : 'local'
                    }
                    fallbackUsed={false}
                    searchError={browser.onlineError}
                    localSearchError={browser.localError}
                    isLocalSearching={browser.showLocalSkeleton}
                    isSearching={browser.isOnlineSearching}
                    displayResults={browser.visibleFoods}
                    searchQuery={browser.query}
                    loadingFoodId={null}
                    handleOnlineFoodSelect={handleSelectFood}
                    resolvedPinnedFoods={pinnedFoodIds}
                    longPressingId={null}
                    handleFoodClick={handleSelectFood}
                    handlePressStart={NOOP}
                    handlePressEnd={NOOP}
                    performOnlineSearch={browser.retryOnline}
                    animatedFoodIds={animatedFoodIds}
                    prefersReducedMotion={prefersReducedMotion}
                  />
                </motion.div>
              </AnimatePresence>

              {showMore ? (
                <div className="flex justify-center pb-1 pt-2">
                  <motion.button
                    type="button"
                    onClick={browser.loadMore}
                    disabled={browser.isLoadingMore}
                    initial={
                      prefersReducedMotion ? false : { opacity: 0, y: 6 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.16, ease: PANEL_EASE }
                    }
                    whileTap={
                      prefersReducedMotion ? undefined : { scale: 0.98 }
                    }
                    className="rounded-lg border border-border bg-surface-highlight px-4 py-2 text-sm font-medium text-foreground pressable-card focus-ring md:hover:bg-surface"
                  >
                    {browser.isLoadingMore
                      ? 'Loading more...'
                      : `Show more (${browser.visibleFoods.length} loaded)`}
                  </motion.button>
                </div>
              ) : null}
            </div>
          </div>

          <div className="shrink-0 border-t border-border bg-surface px-4 pb-4 pt-3">
            <button
              type="button"
              onClick={() => onClose?.()}
              className="w-full rounded-xl bg-primary px-3 py-2.5 text-[13px] font-semibold text-primary-foreground shadow-xs transition-all press-feedback focus-ring md:hover:brightness-110"
            >
              Done
            </button>
          </div>
        </div>

        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 z-1300 flex justify-center px-4"
          style={{ bottom: 'calc(var(--sab) + var(--spacing) * 20)' }}
        >
          <AnimatePresence>
            {lastAdded ? (
              <motion.div
                key={lastAdded.id}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }
                }
                transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
                className="flex w-full max-w-sm items-center gap-2 rounded-xl border border-accent-green/35 bg-surface/95 px-3 py-2.5 text-sm leading-tight text-foreground shadow-xl backdrop-blur-xs"
              >
                <CheckCircle2
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 text-accent-green"
                />
                <span className="min-w-0 truncate">{lastAdded.text}</span>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {isRecipePreviewOpen ? (
            <FoodSearchMealPreviewPanel
              isOpen={isRecipePreviewOpen}
              onClose={() => setIsRecipePreviewOpen(false)}
              title="Current Recipe"
              emptyText="No ingredients in this recipe yet."
              itemSingular="ingredient"
              itemPlural="ingredients"
              closeAriaLabel="Close recipe preview"
              editAriaLabel="Edit ingredient"
              deleteAriaLabel="Remove ingredient"
              icon={ChefHat}
              mealEntries={previewEntries}
              onEditMealEntry={
                onEditIngredient ? handleEditIngredient : undefined
              }
              onDeleteMealEntry={
                onRemoveIngredient ? handleDeleteIngredient : undefined
              }
            />
          ) : null}
        </AnimatePresence>
      </ModalShell>

      <FoodPortionModal
        isOpen={portionModal.isOpen}
        isClosing={portionModal.isClosing}
        onClose={portionModal.requestClose}
        selectedFood={selectedFood}
        initialGrams={editingIngredient?.grams}
        isEditing={Boolean(editingIngredient)}
        ingredientMode
        confirmLabel={editingIngredient ? 'Save changes' : 'Add to recipe'}
        onConfirmIngredient={handleConfirmIngredient}
      />
    </>
  );
};
