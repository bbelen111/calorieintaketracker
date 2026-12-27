import React from 'react';
import { AlertCircle, Edit3, Globe, Search } from 'lucide-react';
import { FoodTagBadges } from '../../../common/FoodTagBadges';
import { formatOne } from '../../../../../utils/formatting/format';
import { useUnits } from '../../../../../hooks/useUnits';
import { formatFoodDisplayName } from '../../../../../utils/food/foodPresentation';
import { rememberPortionOrigin } from '../../../../../utils/visuals/portionTransition';
import type { CSSProperties, MouseEvent, PointerEvent } from 'react';
import type { FoodItem, OnlineFood } from '../../../../../types/food.ts';

interface SkeletonResultRowsProps {
  count?: number;
  searchMode?: string;
  keyPrefix?: string;
  startIndex?: number;
  className?: string;
}

interface FoodSearchResultsPanelProps {
  searchMode: string;
  activeSearchSource: string;
  fallbackUsed: boolean;
  searchError: string | null;
  localSearchError: string | null;
  isLocalSearching: boolean;
  isSearching: boolean;
  isRefreshing?: boolean;
  displayResults: OnlineFood[];
  searchQuery: string;
  loadingFoodId: string | null;
  handleOnlineFoodSelect: (food: OnlineFood) => void;
  resolvedPinnedFoods: string[];
  longPressingId: string | null;
  handleFoodClick: (food: FoodItem) => void;
  handlePressStart: (foodId: string, event: PointerEvent<HTMLElement>) => void;
  handlePressEnd: (shouldResetSkip?: boolean) => void;
  performOnlineSearch: (query: string) => void;
  prefersReducedMotion: boolean;
  onEditRecipe?: (food: FoodItem) => void;
  /** Passed by both callers, not read. */
  animatedFoodIds?: unknown;
}

const SKELETON_ROW_COUNT = 8;
const SKELETON_STAGGER_MS = 45;
// Above-the-fold cards skip `content-visibility: auto` so switching tabs never
// paints unmeasured blank boxes mid-slide; off-screen cards keep it for perf.
const CONTENT_VISIBILITY_START_INDEX = 12;
// Skeleton rows mirror a real result card's layout (title + tag row on the left,
// basis label + 4 macro columns on the right) using the same padding and text-
// sized bars, so height tracks every Text size and Density while varied widths
// avoid a mechanical grid of identical blocks.
const SKELETON_ROW_VARIANTS = [
  { titleWidth: '64%', tagCount: 2, primaryTagWidth: 'w-14' },
  { titleWidth: '48%', tagCount: 1, primaryTagWidth: 'w-16' },
  { titleWidth: '76%', tagCount: 2, primaryTagWidth: 'w-12' },
  { titleWidth: '58%', tagCount: 2, primaryTagWidth: 'w-16' },
  { titleWidth: '70%', tagCount: 1, primaryTagWidth: 'w-14' },
  { titleWidth: '52%', tagCount: 2, primaryTagWidth: 'w-14' },
  { titleWidth: '78%', tagCount: 1, primaryTagWidth: 'w-12' },
  { titleWidth: '60%', tagCount: 2, primaryTagWidth: 'w-16' },
];
const SKELETON_MACRO_COLUMNS = [0, 1, 2, 3];

const SkeletonResultRow = ({
  index = 0,
  isOnline = false,
}: {
  index?: number;
  isOnline?: boolean;
}) => {
  const variant = SKELETON_ROW_VARIANTS[index % SKELETON_ROW_VARIANTS.length];
  const shimmerStyle = {
    '--skeleton-delay': `${(index % SKELETON_ROW_VARIANTS.length) * SKELETON_STAGGER_MS}ms`,
  } as CSSProperties;

  return (
    <div
      aria-hidden="true"
      className="rounded-xl border border-border bg-surface-highlight p-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div
            className="skeleton-shimmer h-[1.05em] rounded-md"
            style={{ width: variant.titleWidth, ...shimmerStyle }}
          />
          <div className="mt-1.5 flex items-center gap-1.5">
            <div
              className={`skeleton-shimmer h-[1.15em] ${variant.primaryTagWidth} rounded-sm`}
              style={shimmerStyle}
            />
            {variant.tagCount > 1 && (
              <div
                className="skeleton-shimmer h-[1.15em] w-11 rounded-sm"
                style={shimmerStyle}
              />
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <div
            className="skeleton-shimmer h-[0.75em] w-10 rounded-sm"
            style={shimmerStyle}
          />
          <div
            className={`flex items-center ${isOnline ? 'gap-2' : 'gap-3'} pt-0.5`}
          >
            {SKELETON_MACRO_COLUMNS.map((col) => (
              <div key={col} className="flex flex-col items-center gap-0.5">
                <div
                  className="skeleton-shimmer h-[0.9em] w-6 rounded-sm"
                  style={shimmerStyle}
                />
                <div
                  className="skeleton-shimmer h-[0.7em] w-5 rounded-sm"
                  style={shimmerStyle}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const SkeletonResultRows = ({
  count = SKELETON_ROW_COUNT,
  searchMode = 'local',
  keyPrefix = 'skeleton',
  startIndex = 0,
  className = 'space-y-2',
}: SkeletonResultRowsProps) => {
  const isOnline = searchMode === 'online';
  return (
    <div className={className} aria-hidden="true">
      {Array.from({ length: count }).map((_, offset) => (
        <SkeletonResultRow
          key={`${keyPrefix}-${offset}`}
          index={startIndex + offset}
          isOnline={isOnline}
        />
      ))}
    </div>
  );
};
// Result cards skip layout/paint while off-screen: a first page is ~120 cards and
// only ~8 are ever visible. `auto` in the intrinsic size remembers each card's
// real height once rendered.
const RESULT_CARD_STYLE: CSSProperties = {
  contentVisibility: 'auto',
  containIntrinsicSize: 'auto 68px',
};

const resolveOnlineSourceBadge = (source: unknown) => {
  const normalizedSource = String(source || '')
    .toLowerCase()
    .trim();

  if (normalizedSource === 'cloud') {
    return {
      label: 'Online database',
      className: 'bg-accent-blue/20 text-accent-blue',
    };
  }

  if (normalizedSource === 'openfoodfacts') {
    return {
      label: 'OpenFoodFacts',
      className: 'bg-accent-indigo/20 text-accent-indigo',
    };
  }

  if (normalizedSource === 'ai_web_search') {
    return {
      label: 'Web',
      className: 'bg-accent-purple/20 text-accent-purple',
    };
  }

  if (!normalizedSource) {
    return null;
  }

  return {
    label: 'Online',
    className: 'bg-surface-highlight/60 text-muted',
  };
};

const resolveOnlineTypeBadge = (type: unknown) => {
  const normalizedType = String(type || '')
    .toLowerCase()
    .trim();

  if (normalizedType === 'brand') {
    return {
      label: 'Branded',
      className: 'bg-accent-emerald/20 text-accent-emerald',
    };
  }

  if (normalizedType === 'generic') {
    return {
      label: 'Generic',
      className: 'bg-accent-slate/20 text-accent-slate',
    };
  }

  return null;
};

// The inside of a local result card (shared by the plain card and the recipe
// row, so the two can never drift apart).
const ResultCardContent = ({
  food,
  isPinned,
}: {
  food: FoodItem;
  isPinned: boolean;
}) => {
  const { food: foodUnit, energy } = useUnits();
  // Stored per 100 g; shown per 100 g or per ounce.
  const basis = (value: number) => formatOne(foodUnit.perBasis(value));

  return (
    <>
      {isPinned && (
        <div className="absolute top-2 right-2 w-1.5 h-1.5 bg-accent-blue rounded-full"></div>
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h4 className="text-foreground font-semibold text-sm truncate">
              {formatFoodDisplayName({
                name: food.name,
                brand: food.brand,
              })}
            </h4>
          </div>
          <FoodTagBadges food={food} className="mt-1" />
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="text-muted text-[10px] font-medium">
            {foodUnit.basisLabel}
          </span>
          <div className="flex items-center gap-3 text-xs">
            <div className="text-center">
              <p className="text-accent-emerald font-bold">
                {energy.compact(foodUnit.perBasis(food.per100g.calories))}
              </p>
              <p className="text-muted">{energy.shortUnit}</p>
            </div>
            <div className="text-center">
              <p className="text-accent-red font-bold">
                {basis(food.per100g.protein)}g
              </p>
              <p className="text-muted">prot</p>
            </div>
            <div className="text-center">
              <p className="text-accent-teal font-bold">
                {basis(food.per100g.carbs)}g
              </p>
              <p className="text-muted">carb</p>
            </div>
            <div className="text-center">
              <p className="text-accent-yellow font-bold">
                {basis(food.per100g.fats)}g
              </p>
              <p className="text-muted">fat</p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export const FoodSearchResultsPanel = ({
  searchMode,
  activeSearchSource,
  fallbackUsed,
  searchError,
  localSearchError,
  isLocalSearching,
  isSearching,
  isRefreshing = false,
  displayResults,
  searchQuery,
  loadingFoodId,
  handleOnlineFoodSelect,
  resolvedPinnedFoods,
  longPressingId,
  handleFoodClick,
  handlePressStart,
  handlePressEnd,
  performOnlineSearch,
  prefersReducedMotion,
  onEditRecipe,
}: FoodSearchResultsPanelProps) => {
  const { food: foodUnit, energy } = useUnits();
  const isInitialLoading =
    (searchMode === 'local' && isLocalSearching) ||
    (searchMode === 'online' && isSearching);
  const hasBlockingError = Boolean(
    searchError || (searchMode === 'local' && localSearchError)
  );
  const contentState = isInitialLoading
    ? 'loading'
    : displayResults.length === 0
      ? hasBlockingError
        ? 'none'
        : 'empty'
      : 'results';
  const progressBarTone =
    searchMode === 'online' ? 'text-accent-emerald' : 'text-accent-blue';
  const stateFadeClass = prefersReducedMotion ? '' : 'food-state-fade';

  return (
    <>
      {searchMode === 'online' && fallbackUsed && (
        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-3">
          <p className="text-accent-blue text-xs font-medium">
            Showing{' '}
            {activeSearchSource === 'cloud'
              ? 'Online database'
              : activeSearchSource === 'openfoodfacts'
                ? 'OpenFoodFacts'
                : 'online'}{' '}
            fallback results.
          </p>
        </div>
      )}

      {searchError && (
        <div className="bg-accent-red/10 border border-accent-red/30 rounded-lg p-4 flex items-start gap-3">
          <AlertCircle size={20} className="text-accent-red shrink-0 mt-0.5" />
          <div>
            <p className="text-accent-red font-medium text-sm">{searchError}</p>
            <button
              onClick={() => performOnlineSearch(searchQuery)}
              className="mt-2 text-xs text-accent-red md:hover:text-accent-red/80 underline"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {searchMode === 'local' && localSearchError && (
        <div className="bg-accent-red/10 border border-accent-red/30 rounded-lg p-4 flex items-start gap-3">
          <AlertCircle size={20} className="text-accent-red shrink-0 mt-0.5" />
          <p className="text-accent-red font-medium text-sm">
            {localSearchError}
          </p>
        </div>
      )}

      {contentState === 'loading' ? (
        <div
          key={`${searchMode}-skeleton`}
          role="status"
          aria-busy="true"
          className={`${stateFadeClass} py-1`}
        >
          <span className="sr-only">
            {searchMode === 'online'
              ? 'Searching online foods'
              : 'Searching local foods'}
          </span>
          <SkeletonResultRows
            count={SKELETON_ROW_COUNT}
            searchMode={searchMode}
            keyPrefix={`${searchMode}-skeleton`}
          />
        </div>
      ) : contentState === 'empty' ? (
        <div
          key={`${searchMode}-empty`}
          className={`${stateFadeClass} p-20 text-center`}
        >
          {searchMode === 'online' ? (
            <>
              <Globe className="mx-auto text-muted mb-3" size={32} />
              <p className="text-muted text-sm">
                {searchQuery.length < 2
                  ? 'Enter a search term to find foods online'
                  : 'No online matches found. Try a different search term.'}
              </p>
              {searchQuery.length > 0 && searchQuery.length < 2 && (
                <p className="mt-1 text-muted text-xs">
                  Type at least 2 characters to search
                </p>
              )}
            </>
          ) : (
            <>
              <Search className="mx-auto text-muted mb-3" size={32} />
              <p className="text-muted text-sm">No foods found</p>
            </>
          )}
        </div>
      ) : contentState === 'results' ? (
        <div
          key={`${searchMode}-results`}
          aria-busy={isRefreshing ? 'true' : undefined}
          className={`relative space-y-2 transition-opacity duration-150 ${
            isRefreshing ? 'opacity-65' : 'opacity-100'
          } ${stateFadeClass}`}
        >
          <div
            aria-hidden="true"
            className={`search-progress-bar ${progressBarTone} pointer-events-none absolute inset-x-0 -top-2 z-10 transition-opacity duration-150 ${
              isRefreshing ? 'opacity-100' : 'opacity-0'
            }`}
          />
          {searchMode === 'online'
            ? displayResults.map((food, index) => {
                const isLoading = loadingFoodId === food.id;
                const onlineSourceBadge = resolveOnlineSourceBadge(
                  food.source || activeSearchSource
                );
                const onlineTypeBadge = resolveOnlineTypeBadge(food.type);
                const hasPreviewMacros = Boolean(food.previewMacros);
                const macroSource = hasPreviewMacros
                  ? food.previewMacros
                  : food.per100g;
                const servingLabel = hasPreviewMacros
                  ? food.previewMacros?.servingInfo || 'per serving'
                  : foodUnit.basisLabel;
                // A serving preview is shown as it is; per-100g data follows the unit.
                const shown = (value: number) =>
                  hasPreviewMacros ? value : foodUnit.perBasis(value);
                return (
                  <button
                    key={food.id}
                    type="button"
                    style={
                      index >= CONTENT_VISIBILITY_START_INDEX
                        ? RESULT_CARD_STYLE
                        : undefined
                    }
                    onClick={(event) => {
                      if (isLoading) return;
                      rememberPortionOrigin(event.currentTarget);
                      handleOnlineFoodSelect(food);
                    }}
                    disabled={isLoading}
                    className={`relative w-full bg-surface-highlight border border-border rounded-xl p-3 text-left transition-colors ${
                      isLoading
                        ? 'opacity-70 cursor-wait'
                        : 'active:scale-[0.99] md:hover:border-accent-emerald/50'
                    }`}
                  >
                    {isLoading && (
                      <div className="absolute inset-0 bg-surface-highlight rounded-lg flex items-center justify-center z-10">
                        <div className="relative w-6 h-6">
                          <div className="absolute inset-0 border-3 border-border rounded-full" />
                          <div className="absolute inset-0 border-3 border-transparent border-t-accent-blue rounded-full animate-spin-fast" />
                        </div>
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="text-foreground font-semibold text-sm truncate">
                            {formatFoodDisplayName({
                              name: food.name,
                              brand: food.brand,
                            })}
                          </h4>
                        </div>
                        {(onlineSourceBadge || onlineTypeBadge) && (
                          <div className="mt-1 flex items-center gap-2 flex-wrap">
                            {onlineSourceBadge && (
                              <span
                                className={`text-xs px-2 py-0.5 rounded-sm ${onlineSourceBadge.className}`}
                              >
                                {onlineSourceBadge.label}
                              </span>
                            )}
                            {onlineTypeBadge && (
                              <span
                                className={`text-xs px-2 py-0.5 rounded-sm ${onlineTypeBadge.className}`}
                              >
                                {onlineTypeBadge.label}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      {macroSource && (
                        <div className="flex flex-col items-end gap-1">
                          <span className="text-muted text-[10px] font-medium">
                            {servingLabel}
                          </span>
                          <div className="flex items-center gap-2 text-xs">
                            <div className="text-center">
                              <p className="text-accent-emerald font-bold">
                                {energy.value(
                                  shown(macroSource.calories) || 0,
                                  {
                                    grouping: false,
                                  }
                                )}
                              </p>
                              <p className="text-muted">{energy.shortUnit}</p>
                            </div>
                            <div className="text-center">
                              <p className="text-accent-red font-bold">
                                {formatOne(shown(macroSource.protein))}g
                              </p>
                              <p className="text-muted">prot</p>
                            </div>
                            <div className="text-center">
                              <p className="text-accent-teal font-bold">
                                {formatOne(shown(macroSource.carbs))}g
                              </p>
                              <p className="text-muted">carb</p>
                            </div>
                            <div className="text-center">
                              <p className="text-accent-yellow font-bold">
                                {formatOne(shown(macroSource.fats))}g
                              </p>
                              <p className="text-muted">fat</p>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            : displayResults.map((food, index) => {
                const isPinned = resolvedPinnedFoods.includes(food.id);
                const isLongPressing = longPressingId === food.id;
                const borderClass = isPinned
                  ? 'border-accent-blue'
                  : 'border-border';
                const rowStyle =
                  index >= CONTENT_VISIBILITY_START_INDEX
                    ? RESULT_CARD_STYLE
                    : undefined;
                const pressProps = {
                  onClick: (event: MouseEvent<HTMLElement>) => {
                    rememberPortionOrigin(event.currentTarget);
                    handleFoodClick(food);
                  },
                  onPointerDown: (event: PointerEvent<HTMLElement>) =>
                    handlePressStart(food.id, event),
                  onPointerUp: () => handlePressEnd(false),
                  onPointerLeave: () => handlePressEnd(true),
                  onPointerCancel: () => handlePressEnd(true),
                  onContextMenu: (event: MouseEvent<HTMLElement>) =>
                    event.preventDefault(),
                };
                const cardClassName = `relative bg-surface-highlight border rounded-xl p-3 text-left transition-colors ${
                  isLongPressing
                    ? 'border-accent-blue scale-[0.98]'
                    : `${borderClass} active:scale-[0.99]`
                }`;

                // A recipe row also carries an edit button. It sits beside the card
                // rather than inside it: the card is itself a button, and nesting
                // buttons is invalid (and would fire the card's tap + long-press).
                if (food.isRecipe && typeof onEditRecipe === 'function') {
                  return (
                    <div
                      key={food.id}
                      style={rowStyle}
                      className="flex items-stretch gap-2"
                    >
                      <button
                        type="button"
                        {...pressProps}
                        className={`${cardClassName} min-w-0 flex-1`}
                      >
                        <ResultCardContent food={food} isPinned={isPinned} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditRecipe(food)}
                        aria-label={`Edit recipe ${food.name}`}
                        className="flex w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-highlight text-muted transition-colors press-feedback focus-ring md:hover:text-foreground"
                      >
                        <Edit3 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  );
                }

                return (
                  <button
                    key={food.id}
                    type="button"
                    style={rowStyle}
                    {...pressProps}
                    className={`${cardClassName} w-full`}
                  >
                    <ResultCardContent food={food} isPinned={isPinned} />
                  </button>
                );
              })}
        </div>
      ) : null}
    </>
  );
};
