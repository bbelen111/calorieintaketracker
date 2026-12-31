import { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Settings } from 'lucide-react';
import { CaloriesIcon } from '../../../../constants/appearance/appIcons.ts';
import { motion, AnimatePresence } from 'framer-motion';
import { shallow } from 'zustand/shallow';
import { CalendarDateChip } from '../../common/CalendarDateChip.tsx';
import { ModalShell } from '../../common/ModalShell.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import {
  MEAL_TYPE_ORDER,
  getMealTypeById,
} from '../../../../constants/meal/mealTypes.ts';
import { isEventInside } from '../../../../utils/visuals/domEvents.ts';
import {
  getTodayDateKey,
  normalizeDateKey,
} from '../../../../utils/data/dateKeys.ts';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';

interface MealTypePickerModalProps extends ModalBaseProps {
  onSelect?: (mealTypeId: string) => void;
  mealTypeItemCounts?: Record<string, number>;
  dateKey?: DateKey | null;
}

// Also consumed by Settings -> Food & Macros so the two surfaces share one list.
export const FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS = [
  {
    id: 'search_local',
    label: 'Search · Local',
    shortLabel: 'Local',
    description: 'Open Food Search in Local mode',
  },
  {
    id: 'search_online',
    label: 'Search · Online',
    shortLabel: 'Online',
    description: 'Open Food Search in Online mode',
  },
  {
    id: 'recents',
    label: 'Recents',
    shortLabel: 'Recents',
    description: 'Open your recently logged foods',
  },
  {
    id: 'favourites',
    label: 'Favorites',
    shortLabel: 'Favorites',
    description: 'Open your saved favorites',
  },
  {
    id: 'chat',
    label: 'AI Chat',
    shortLabel: 'AI Chat',
    description: 'Open AI chat mode first',
  },
  {
    id: 'manual_entry',
    label: 'Manual Entry',
    shortLabel: 'Manual',
    description: 'Open Manual Entry right away',
  },
  {
    id: 'barcode',
    label: 'Barcode Scan',
    shortLabel: 'Barcode',
    description: 'Start barcode flow right away',
  },
];

const FOOD_SEARCH_DEFAULT_ENTRY_SET = new Set(
  FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS.map((option) => option.id)
);

export const normalizeFoodSearchDefaultEntry = (value: unknown) => {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();

  return FOOD_SEARCH_DEFAULT_ENTRY_SET.has(normalized)
    ? normalized
    : 'search_local';
};

export const MealTypePickerModal = ({
  isOpen,
  isClosing,
  onClose,
  onSelect,
  mealTypeItemCounts = {}, // { [mealTypeId]: number }
  dateKey = null,
}: MealTypePickerModalProps) => {
  const reduceMotion = useReducedMotionPreference();
  const resolvedDateKey = normalizeDateKey(dateKey);
  const isPastDate =
    resolvedDateKey !== null && resolvedDateKey !== getTodayDateKey();
  const formattedDate = isPastDate
    ? formatDateLabel(resolvedDateKey, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';
  const { foodSearchDefaultEntry, setFoodSearchDefaultEntry } =
    useEnergyMapStore(
      (state) => ({
        foodSearchDefaultEntry: state.userData?.foodSearchDefaultEntry,
        setFoodSearchDefaultEntry: state.setFoodSearchDefaultEntry,
      }),
      shallow
    );

  const [isDefaultEntryMenuOpen, setIsDefaultEntryMenuOpen] = useState(false);
  const defaultEntryMenuRef = useRef<HTMLDivElement>(null);
  const defaultEntryCloseTimerRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const resolvedFoodSearchDefaultEntry = normalizeFoodSearchDefaultEntry(
    foodSearchDefaultEntry
  );
  const activeDefaultEntryOption =
    FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS.find(
      (option) => option.id === resolvedFoodSearchDefaultEntry
    ) ?? FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS[0];

  const handleClose = () => {
    if (defaultEntryCloseTimerRef.current) {
      clearTimeout(defaultEntryCloseTimerRef.current);
      defaultEntryCloseTimerRef.current = null;
    }
    setIsDefaultEntryMenuOpen(false);
    onClose?.();
  };

  const handleSelect = (mealTypeId: string) => {
    onSelect?.(mealTypeId);
    handleClose();
  };

  const handleDefaultEntrySelect = (entryId: string) => {
    const normalizedEntry = normalizeFoodSearchDefaultEntry(entryId);
    setFoodSearchDefaultEntry?.(normalizedEntry);

    if (defaultEntryCloseTimerRef.current) {
      clearTimeout(defaultEntryCloseTimerRef.current);
    }

    defaultEntryCloseTimerRef.current = setTimeout(() => {
      setIsDefaultEntryMenuOpen(false);
      defaultEntryCloseTimerRef.current = null;
    }, 180);
  };

  useEffect(() => {
    if (!isDefaultEntryMenuOpen) {
      return;
    }

    const handleClickOutside = (event: MouseEvent) => {
      if (
        defaultEntryMenuRef.current &&
        !isEventInside(event, defaultEntryMenuRef.current)
      ) {
        setIsDefaultEntryMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isDefaultEntryMenuOpen]);

  useEffect(() => {
    return () => {
      if (defaultEntryCloseTimerRef.current) {
        clearTimeout(defaultEntryCloseTimerRef.current);
        defaultEntryCloseTimerRef.current = null;
      }
    };
  }, []);

  const popoverMotion = reduceMotion
    ? {
        initial: false as const,
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: undefined,
        transition: { duration: 0 },
      }
    : {
        initial: { opacity: 0, y: -6, scale: 0.96 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, y: -4, scale: 0.97 },
        transition: { duration: 0.16, ease: [0.22, 1, 0.36, 1] as const },
      };

  if (!isOpen) return null;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={handleClose}
      contentClassName="w-full md:max-w-md p-6"
    >
      <div className="flex items-start justify-between gap-2.5 mb-5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span className="flex h-[1.25em] shrink-0 items-center text-2xl leading-tight">
            <CaloriesIcon
              className="text-accent-blue"
              size={22}
              aria-hidden="true"
            />
          </span>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-foreground font-bold text-2xl leading-tight">
              Select Meal
            </h3>
            {formattedDate && <CalendarDateChip label={formattedDate} />}
          </div>
        </div>

        <span className="flex h-[1.25em] shrink-0 items-center text-2xl leading-tight">
          <div className="relative" ref={defaultEntryMenuRef}>
            <button
              type="button"
              onClick={() => setIsDefaultEntryMenuOpen((previous) => !previous)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors pressable-inline focus-ring ${
                isDefaultEntryMenuOpen
                  ? 'border-accent-blue/60 bg-accent-blue/15 text-accent-blue'
                  : 'border-border/70 bg-surface-highlight/55 text-muted md:hover:border-muted/50 md:hover:text-foreground'
              }`}
              aria-label={`Food search default settings: ${activeDefaultEntryOption.label}`}
              aria-expanded={isDefaultEntryMenuOpen}
              aria-haspopup="menu"
            >
              <Settings size={14} aria-hidden="true" />
              <span>{activeDefaultEntryOption.shortLabel}</span>
            </button>

            <AnimatePresence>
              {isDefaultEntryMenuOpen ? (
                <motion.div
                  role="menu"
                  aria-label="Default Food Search start"
                  initial={popoverMotion.initial}
                  animate={popoverMotion.animate}
                  exit={popoverMotion.exit}
                  transition={popoverMotion.transition}
                  className="absolute right-0 top-full mt-2 z-1250 origin-top-right w-[min(17.5rem,calc(100vw-4rem))] rounded-xl border border-border/80 bg-surface shadow-xl p-2"
                >
                  <p className="px-2 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Default Food Search start
                  </p>

                  <div className="space-y-1">
                    {FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS.map((option) => {
                      const isSelected =
                        resolvedFoodSearchDefaultEntry === option.id;

                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isSelected}
                          onClick={() => handleDefaultEntrySelect(option.id)}
                          className={`w-full rounded-lg border px-2.5 py-2 text-left transition-colors pressable-card focus-ring ${
                            isSelected
                              ? 'border-accent-blue/50 bg-accent-blue/12'
                              : 'border-transparent bg-transparent md:hover:bg-surface-highlight/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-foreground leading-tight">
                                {option.label}
                              </p>
                              <p className="text-xs text-muted mt-0.5 leading-tight">
                                {option.description}
                              </p>
                            </div>
                            {isSelected ? (
                              <Check
                                size={15}
                                className="text-accent-blue shrink-0"
                                aria-hidden="true"
                              />
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </span>
      </div>

      <div className="space-y-2.5">
        {MEAL_TYPE_ORDER.map((mealTypeId) => {
          const mealType = getMealTypeById(mealTypeId);
          const Icon = mealType.icon;
          const itemCount = mealTypeItemCounts[mealTypeId] || 0;
          const hasItems = itemCount > 0;

          return (
            <button
              key={`meal-${mealTypeId}`}
              type="button"
              onClick={() => handleSelect(mealTypeId)}
              className={`w-full px-4 py-3.5 rounded-xl border transition-colors flex items-center gap-3.5 text-left focus-ring pressable-card ${
                hasItems
                  ? 'bg-surface-highlight/55 border-border/75 md:hover:border-accent-blue/50 md:hover:bg-surface-highlight/70'
                  : 'bg-surface-highlight/40 border-border/50 md:hover:border-accent-blue/45 md:hover:bg-surface-highlight/55'
              }`}
            >
              <Icon
                className={`shrink-0 ${
                  hasItems ? 'text-accent-blue' : 'text-foreground/85'
                }`}
                size={21}
                aria-hidden="true"
              />
              <span className="flex-1 min-w-0 truncate text-foreground font-semibold text-lg">
                {mealType.label}
              </span>
              {hasItems && (
                <span className="shrink-0 rounded-full border border-accent-blue/25 bg-accent-blue/12 px-2.5 py-1 text-xs font-semibold leading-none text-accent-blue tabular-nums">
                  {itemCount} {itemCount === 1 ? 'item' : 'items'}
                </span>
              )}
              <ChevronRight
                size={18}
                className="shrink-0 text-muted/55"
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>

      <div className="mt-5">
        <button
          type="button"
          onClick={handleClose}
          className="w-full px-4 py-3 rounded-xl border border-border/50 bg-surface-highlight/35 text-muted font-semibold text-base transition-colors press-feedback focus-ring md:hover:bg-surface-highlight/60 md:hover:text-foreground"
        >
          Cancel
        </button>
      </div>
    </ModalShell>
  );
};
