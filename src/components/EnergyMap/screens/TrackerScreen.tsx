import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  AlertTriangle,
  Trash2,
  Edit3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Calendar,
  CalendarDays,
  ChartColumnBig,
  PieChart,
  Lock,
} from 'lucide-react';
import {
  CaloriesIcon,
  CarbsIcon,
  FatIcon,
  ProteinIcon,
  TrackerIcon,
} from '../../../constants/appearance/appIcons.ts';
import {
  MEAL_TYPE_ORDER,
  getMealTypeById,
} from '../../../constants/meal/mealTypes.ts';
import { formatOne } from '../../../utils/formatting/format.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { ConfirmActionModal } from '../modals/common/ConfirmActionModal.tsx';
import { useAnimatedModal } from '../../../hooks/useAnimatedModal.ts';
import { useDaySwapAnimation } from '../../../hooks/useDaySwapAnimation.ts';
import { getTodayDateKey, toDateKeyUtc } from '../../../utils/data/dateKeys.ts';
import {
  calculateMacroRecommendations,
  normalizeMacroRecommendationSplit,
} from '../../../utils/calculations/macroRecommendations.ts';
import {
  accumulateNutrientTotals,
  computeNutrientCoverage,
} from '../../../constants/nutrients/nutrients.ts';
import { formatFoodDisplayName } from '../../../utils/food/foodPresentation.ts';
import { MicroStat } from '../common/MicroStat.tsx';
import { HeroProgressOutline } from '../common/HeroProgressOutline.tsx';
import { NotchedCardSurface } from '../common/NotchedCardSurface.tsx';
import {
  ScreenHeaderActionButton,
  ScreenHeaderActionDivider,
  ScreenHeaderActionGroup,
} from '../common/ScreenHeaderActions.tsx';
import { TrackerCalorieTargetDropdown } from '../common/TrackerCalorieTargetDropdown.tsx';
import { TrackerQuickDatePopover } from '../common/TrackerQuickDatePopover.tsx';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode.ts';
import { normalizeOnTargetTolerance } from '../../../constants/goals/onTarget.ts';
import {
  INTAKE_TARGET_STATUS,
  describeIntakeRemaining,
  formatIntakeRange,
  getDayIntakeProgress,
  judgeIntakeAgainstTarget,
  resolveDayCalorieTarget,
} from '../../../utils/calculations/dayLedgerPresentation.ts';
import { getNutritionTotalsForDate } from '../../../utils/phases/phases.ts';
import type { ComponentProps } from 'react';
import type {
  DayMeals,
  MacroLocks,
  MacroMap,
  MicroValues,
  NutritionData,
} from '../../../types/food.ts';
import type { DateKey, EntityId } from '../../../types/primitives.ts';
import type { UserData } from '../../../types/userData.ts';

type TargetDropdownProps = ComponentProps<typeof TrackerCalorieTargetDropdown>;
type IntakeStatus =
  (typeof INTAKE_TARGET_STATUS)[keyof typeof INTAKE_TARGET_STATUS];

interface CircularProgressProps {
  percent: number;
  color: string;
  size?: number;
  strokeWidth?: number;
}

interface TrackerStoreSlice {
  nutritionData: NutritionData;
  macroRecommendationSplit?: MacroMap;
  macroLocks?: MacroLocks;
  onTargetToleranceKcal: number;
  dailySnapshots: UserData['dailySnapshots'];
  /** Never selected: macro targets here ignore the user's body data. */
  userData?: UserData;
}

interface TrackerScreenProps {
  nutritionData?: NutritionData;
  /** An empty meal type lets the user pick one. */
  onAddMealEntry?: (mealType: string) => void;
  onAddFoodToMeal?: (mealType: string) => void;
  onEditFoodEntry?: (mealType: string, entryId: EntityId) => void;
  onDeleteFoodEntry?: (
    date: DateKey,
    mealType: string,
    entryId: EntityId
  ) => void;
  onDeleteMeal?: (date: DateKey, mealType: string) => void;
  macroRecommendationSplit?: MacroMap;
  macroLocks?: MacroLocks;
  calendarModal?: { open: () => void };
  onOpenCalorieStats?: () => void;
  selectedDate?: DateKey;
  onSelectedDateChange?: (date: DateKey) => void;
  calorieTargetLabel?: string;
  calorieTargetCalories?: number;
  calorieTargetKey?: TargetDropdownProps['selectedKey'];
  calorieTargetOptions?: TargetDropdownProps['options'];
  onSelectCalorieTarget?: TargetDropdownProps['onSelect'];
  onTargetToleranceKcal?: number;
  onOpenCalorieTargetModal?: () => void;
  onManageStepRanges?: () => void;
  onOpenMacroPicker?: () => void;
  isScreenActive?: boolean;
  macroHintSeen?: boolean;
  onMacroHintSeen?: () => void;
}

const getTodayDate = () => getTodayDateKey();

const MACRO_HINT_DURATION_MS = 5000;

const DATE_RIM_STROKE_PX = 2;
const DATE_RIM_RADIUS_PX = 8.125; // concentric inside `rounded-xl` (10.125px at 13.5px root) and its 1px border

// Colour of the calorie bar, % and amount by where intake sits against the
// target range. A day with nothing logged has no verdict and reads as "under".
const INTAKE_STATUS_TONE: Record<IntakeStatus, { bar: string; text: string }> =
  {
    [INTAKE_TARGET_STATUS.UNDER]: {
      bar: 'bg-accent-emerald',
      text: 'text-accent-emerald',
    },
    [INTAKE_TARGET_STATUS.ON_TARGET]: {
      bar: 'bg-accent-green',
      text: 'text-accent-green',
    },
    [INTAKE_TARGET_STATUS.OVER]: {
      bar: 'bg-accent-red',
      text: 'text-accent-red',
    },
  };

// Circular progress bar component
const CircularProgress = ({
  percent,
  color,
  size = 120,
  strokeWidth = 10,
}: CircularProgressProps) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percent / 100) * circumference;

  return (
    <svg width={size} height={size} className="transform -rotate-90">
      {/* Background circle */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        fill="none"
        className="text-border"
      />
      {/* Progress circle */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        fill="none"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        className={color}
        strokeLinecap="round"
        style={{
          transition: 'stroke-dashoffset 0.5s ease',
        }}
      />
    </svg>
  );
};

// One compact micronutrient item for the Tracker card, rendered inline as
// "Fiber: 12.3g". Untracked renders as — (no unit), tracked values show their
// unit (mg for sodium, g otherwise), and a leading "~" with tooltip marks a
// partial day sum (some logged foods lack the nutrient).
// Shorten a long name for UI while keeping full name available via title
const shortenName = (name: string, maxLength = 36) => {
  if (typeof name !== 'string') return name ?? '';
  if (name.length <= maxLength) return name;
  return name.slice(0, maxLength - 1) + '…';
};

const parseDateKey = (dateStr: string) => new Date(`${dateStr}T00:00:00Z`);

const getWeekStartDate = (dateStr: string) => {
  const date = parseDateKey(dateStr);
  const day = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() - day);
  return date;
};

// Memoized: the orchestrator's local state churn (modal opens, drafts,
// pickers) re-renders its whole tree; the carousel screens receive stable
// props, so React.memo keeps unrelated screens from reconciling each time.
// (TrackerScreen also receives the calendar modal hook object, whose
// identity is per-render — its memo compare will simply miss on that prop
// until the modal state is flattened; the other four screens benefit
// immediately.)
export const TrackerScreen = memo(function TrackerScreen({
  nutritionData,
  onAddMealEntry,
  onAddFoodToMeal,
  onEditFoodEntry,
  onDeleteFoodEntry,
  onDeleteMeal,
  macroRecommendationSplit,
  macroLocks,
  calendarModal,
  onOpenCalorieStats,
  selectedDate: selectedDateProp,
  onSelectedDateChange,
  calorieTargetLabel = '',
  calorieTargetCalories = 2500,
  calorieTargetKey = null,
  calorieTargetOptions,
  onSelectCalorieTarget,
  onTargetToleranceKcal,
  onOpenCalorieTargetModal,
  onManageStepRanges,
  onOpenMacroPicker,
  isScreenActive = false,
  macroHintSeen = true,
  onMacroHintSeen,
}: TrackerScreenProps) {
  const units = useUnits();
  const store = useEnergyMapStore(
    (state): TrackerStoreSlice => ({
      nutritionData: state.nutritionData ?? {},
      macroRecommendationSplit:
        state.userData.macroRecommendationSplit ?? undefined,
      macroLocks: state.userData.macroLocks ?? undefined,
      onTargetToleranceKcal: state.userData.onTargetToleranceKcal,
      dailySnapshots: state.userData.dailySnapshots,
    }),
    shallow
  );

  const resolvedNutritionData = nutritionData ?? store.nutritionData;
  const resolvedMacroRecommendationSplit = normalizeMacroRecommendationSplit(
    macroRecommendationSplit ?? store.macroRecommendationSplit
  );
  const resolvedMacroLocks = macroLocks ?? store.macroLocks;
  const resolvedTolerance = normalizeOnTargetTolerance(
    onTargetToleranceKcal ?? store.onTargetToleranceKcal
  );

  // One-time macro helper: appears the first time this screen is the visible
  // one, is recorded as seen immediately (so it never returns, even if the user
  // swipes away mid-hint), and fades out on its own timer or on the first tap.
  // Visibility is derived in render (no setState-in-effect); the effect only
  // writes the store flag and arms the timer callback.
  const [macroHintVisible, setMacroHintVisible] = useState(false);
  // Local "already shown" latch: the persisted flag lands a render later, and
  // must not be what stops the hint from re-triggering after it fades.
  const [macroHintShown, setMacroHintShown] = useState(false);
  if (isScreenActive && !macroHintSeen && !macroHintShown) {
    setMacroHintShown(true);
    setMacroHintVisible(true);
  }
  useEffect(() => {
    if (!macroHintVisible) return undefined;
    onMacroHintSeen?.();
    const timer = setTimeout(
      () => setMacroHintVisible(false),
      MACRO_HINT_DURATION_MS
    );
    return () => clearTimeout(timer);
  }, [macroHintVisible, onMacroHintSeen]);

  // Support controlled (selectedDateProp + onSelectedDateChange) or uncontrolled mode
  const [internalSelectedDate, setInternalSelectedDate] = useState(
    selectedDateProp || getTodayDate()
  );

  // Treat as controlled only if parent provided both a value and an updater.
  const isControlled = Boolean(
    selectedDateProp !== undefined && typeof onSelectedDateChange === 'function'
  );

  const selectedDate =
    (isControlled ? selectedDateProp : null) ?? internalSelectedDate;
  const reducedMotion = useReducedMotionPreference();
  const monthBarRef = useRef<HTMLDivElement>(null);
  const targetRowRef = useRef<HTMLDivElement & HTMLButtonElement>(null);
  const [isQuickDateOpen, setIsQuickDateOpen] = useState(false);
  const [isTargetDropdownOpen, setIsTargetDropdownOpen] = useState(false);
  const [wasScreenActive, setWasScreenActive] = useState(isScreenActive);
  if (wasScreenActive !== isScreenActive) {
    setWasScreenActive(isScreenActive);
    if (!isScreenActive) {
      if (isQuickDateOpen) {
        setIsQuickDateOpen(false);
      }
      if (isTargetDropdownOpen) {
        setIsTargetDropdownOpen(false);
      }
    }
  }
  const [prevSelectedDateForDropdown, setPrevSelectedDateForDropdown] =
    useState(selectedDate);
  if (prevSelectedDateForDropdown !== selectedDate) {
    setPrevSelectedDateForDropdown(selectedDate);
    if (isTargetDropdownOpen) {
      setIsTargetDropdownOpen(false);
    }
  }
  const [collapsedMeals, setCollapsedMeals] = useState<Record<string, boolean>>(
    {}
  );
  const [weekSlideDirection, setWeekSlideDirection] = useState(1);
  const closeQuickDate = useCallback(() => setIsQuickDateOpen(false), []);
  const closeTargetDropdown = useCallback(
    () => setIsTargetDropdownOpen(false),
    []
  );
  const handleOpenCalorieTargetModalFromDropdown = useCallback(() => {
    setIsTargetDropdownOpen(false);
    onOpenCalorieTargetModal?.();
  }, [onOpenCalorieTargetModal]);
  const handleManageStepRangesFromDropdown = useCallback(() => {
    setIsTargetDropdownOpen(false);
    onManageStepRanges?.();
  }, [onManageStepRanges]);
  const handleQuickDateSelect = useCallback(
    (dateKey: DateKey) => {
      if (!dateKey) return;
      setWeekSlideDirection(dateKey >= selectedDate ? 1 : -1);
      if (typeof onSelectedDateChange === 'function') {
        onSelectedDateChange(dateKey);
      } else {
        setInternalSelectedDate(dateKey);
      }
      setIsQuickDateOpen(false);
    },
    [onSelectedDateChange, selectedDate]
  );
  const handleOpenFullCalendar = useCallback(() => {
    setIsQuickDateOpen(false);
    calendarModal?.open();
  }, [calendarModal]);
  const handleOpenStatsFromPopover = useCallback(() => {
    setIsQuickDateOpen(false);
    onOpenCalorieStats?.();
  }, [onOpenCalorieStats]);
  // The date strip follows `selectedDate` at once. The calorie card and meals
  // show `shownDate`, which trails it until the old day has faded out.
  const { rootRef: daySwapRef, shownDate } = useDaySwapAnimation(selectedDate);

  // Meals start collapsed again on another day. Reset during render, so the new
  // day is never drawn with the old day's open meal.
  const [collapsedForDate, setCollapsedForDate] = useState(shownDate);
  // The meal list makes its entrance on every day but the one first shown.
  const [hasChangedDay, setHasChangedDay] = useState(false);
  if (collapsedForDate !== shownDate) {
    setCollapsedForDate(shownDate);
    setCollapsedMeals({});
    setHasChangedDay(true);
  }

  // Confirm modals for delete actions
  const deleteFoodConfirmModal = useAnimatedModal();
  const deleteMealConfirmModal = useAnimatedModal();
  const [pendingFoodDelete, setPendingFoodDelete] = useState<{
    mealType: string;
    entryId: EntityId;
  } | null>(null);
  const [pendingMealDelete, setPendingMealDelete] = useState<string | null>(
    null
  );
  const todayKey = getTodayDate();
  const handleJumpToToday = useCallback(() => {
    handleQuickDateSelect(todayKey);
  }, [handleQuickDateSelect, todayKey]);
  const todayWeekStartKey = toDateKeyUtc(getWeekStartDate(todayKey));
  const weekStartKey = useMemo(() => {
    const start = getWeekStartDate(selectedDate);
    return toDateKeyUtc(start);
  }, [selectedDate]);
  const canGoNextWeek = weekStartKey < todayWeekStartKey;
  const weekDates = useMemo(() => {
    const start = getWeekStartDate(selectedDate);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start);
      date.setUTCDate(start.getUTCDate() + index);
      return {
        key: toDateKeyUtc(date),
        day: date.getUTCDate(),
        weekday: date.toLocaleDateString('en-US', {
          weekday: 'short',
          timeZone: 'UTC',
        }),
      };
    });
  }, [selectedDate]);
  // Header subtitle for any day but today; the year only when it differs.
  const shownDayLabel = useMemo(
    () =>
      parseDateKey(shownDate).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year:
          shownDate.slice(0, 4) === todayKey.slice(0, 4)
            ? undefined
            : 'numeric',
        // Date keys parse as UTC midnight; local time would shift the day.
        timeZone: 'UTC',
      }),
    [shownDate, todayKey]
  );
  const selectedMonthLabel = useMemo(() => {
    const date = parseDateKey(selectedDate);
    return date.toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }, [selectedDate]);
  const selectedDayIndex = useMemo(() => {
    const index = weekDates.findIndex(
      (weekDate) => weekDate.key === selectedDate
    );
    return index >= 0 ? index : 0;
  }, [weekDates, selectedDate]);

  // Get data for the day on screen - nested by meal type
  const dayData = useMemo(() => {
    const data = resolvedNutritionData[shownDate] || {};
    // Organize meals by type with entries
    const meals: DayMeals = {};
    let hasEntries = false;

    MEAL_TYPE_ORDER.forEach((mealTypeId) => {
      const entries = Array.isArray(data[mealTypeId]) ? data[mealTypeId] : [];
      if (entries.length > 0) {
        meals[mealTypeId] = entries;
        hasEntries = true;
      }
    });

    return { meals, hasEntries };
  }, [resolvedNutritionData, shownDate]);

  const { meals, hasEntries: hasFoodEntries } = dayData;

  // Clean up pending deletion state when modals close
  useEffect(() => {
    if (deleteFoodConfirmModal.isClosing) {
      const timer = setTimeout(() => setPendingFoodDelete(null), 200);
      return () => clearTimeout(timer);
    }
  }, [deleteFoodConfirmModal.isClosing]);

  useEffect(() => {
    if (deleteMealConfirmModal.isClosing) {
      const timer = setTimeout(() => setPendingMealDelete(null), 200);
      return () => clearTimeout(timer);
    }
  }, [deleteMealConfirmModal.isClosing]);

  // Calculate totals across all meals
  const totals = useMemo(() => {
    const allEntries = Object.values(meals).flat();

    const macroTotals = allEntries.reduce(
      (acc, entry) => ({
        calories: acc.calories + (entry.calories || 0),
        protein: acc.protein + (entry.protein || 0),
        carbs: acc.carbs + (entry.carbs || 0),
        fats: acc.fats + (entry.fats || 0),
      }),
      { calories: 0, protein: 0, carbs: 0, fats: 0 }
    );

    // Micro totals: null while nothing is logged, numeric once any entry
    // carries the nutrient; coverage flags partial (some entries untracked).
    let microTotals: Partial<MicroValues> = {};
    allEntries.forEach((entry) => {
      microTotals = accumulateNutrientTotals(microTotals, entry);
    });

    return {
      ...macroTotals,
      ...microTotals,
      microCoverage: computeNutrientCoverage(allEntries),
    };
  }, [meals]);

  const liveTargetCalories = calorieTargetCalories || 2500;
  // A finished day is measured against the target saved with it, not today's.
  const { targetCalories, isSaved: isSavedTarget } = resolveDayCalorieTarget({
    dateKey: shownDate,
    todayKey,
    snapshot: store.dailySnapshots?.[shownDate],
    liveTargetCalories,
  });
  const targetLabel = isSavedTarget ? 'Saved that day' : calorieTargetLabel;
  const TargetRow = isSavedTarget ? 'div' : 'button';
  const canOpenTargetDropdown =
    !isSavedTarget &&
    (Array.isArray(calorieTargetOptions) ||
      typeof onSelectCalorieTarget === 'function');
  if (isSavedTarget && isTargetDropdownOpen) {
    setIsTargetDropdownOpen(false);
  }
  const weekProgress = useMemo(
    () =>
      Object.fromEntries(
        weekDates.map(({ key }) => [
          key,
          getDayIntakeProgress({
            dateKey: key,
            todayKey,
            intake: getNutritionTotalsForDate(resolvedNutritionData, key)
              .calories,
            snapshot: store.dailySnapshots?.[key],
            liveTargetCalories,
          }),
        ])
      ),
    [
      weekDates,
      todayKey,
      resolvedNutritionData,
      store.dailySnapshots,
      liveTargetCalories,
    ]
  );
  const caloriesPercent = Math.round(
    (totals.calories / (targetCalories ?? liveTargetCalories)) * 100
  );

  // The target is a band (the "On-target range" setting). One verdict colours
  // the bar, the % and the amount so they can never disagree.
  const intakeVerdict = useMemo(
    () =>
      judgeIntakeAgainstTarget({
        intake: totals.calories,
        targetCalories,
        tolerance: resolvedTolerance,
      }),
    [totals.calories, targetCalories, resolvedTolerance]
  );
  const intakeTone =
    INTAKE_STATUS_TONE[intakeVerdict.status ?? INTAKE_TARGET_STATUS.UNDER];
  const targetRangeText = intakeVerdict.range
    ? formatIntakeRange(intakeVerdict.range, units)
    : units.energy.value(targetCalories);
  const remaining = describeIntakeRemaining(
    { intake: totals.calories, range: intakeVerdict.range },
    units
  );
  const isViewingToday = shownDate === todayKey;

  const macroRecommendation = useMemo(
    () =>
      calculateMacroRecommendations({
        targetCalories,
        macroSplit: resolvedMacroRecommendationSplit,
        userData: store.userData,
        macroLocks: resolvedMacroLocks,
      }),
    [
      resolvedMacroRecommendationSplit,
      resolvedMacroLocks,
      store.userData,
      targetCalories,
    ]
  );

  const targetProtein = macroRecommendation.grams.protein;
  const targetFats = macroRecommendation.grams.fats;
  const targetCarbs = macroRecommendation.grams.carbs;

  const proteinPercent =
    targetProtein > 0
      ? Math.min(100, Math.round((totals.protein / targetProtein) * 100))
      : 0;
  const fatsPercent =
    targetFats > 0
      ? Math.min(100, Math.round((totals.fats / targetFats) * 100))
      : 0;
  const carbsPercent =
    targetCarbs > 0
      ? Math.min(100, Math.round((totals.carbs / targetCarbs) * 100))
      : 0;
  const proteinInRange =
    targetProtein > 0 && totals.protein >= targetProtein * 0.9;
  const fatsInRange = targetFats > 0 && totals.fats >= targetFats * 0.9;
  const proteinOver = targetProtein > 0 && totals.protein > targetProtein * 1.1;
  const fatsOver = targetFats > 0 && totals.fats > targetFats * 1.1;
  const carbsOver = targetCarbs > 0 && totals.carbs > targetCarbs;

  const handleEditFood = (mealType: string, entryId: EntityId) => {
    onEditFoodEntry?.(mealType, entryId);
  };

  const handleDeleteFood = (mealType: string, entryId: EntityId) => {
    setPendingFoodDelete({ mealType, entryId });
    deleteFoodConfirmModal.open();
  };

  const confirmDeleteFood = () => {
    if (pendingFoodDelete) {
      onDeleteFoodEntry?.(
        shownDate,
        pendingFoodDelete.mealType,
        pendingFoodDelete.entryId
      );
    }
    deleteFoodConfirmModal.requestClose();
  };

  const cancelDeleteFood = () => {
    deleteFoodConfirmModal.requestClose();
  };

  const handleDeleteMeal = (mealType: string) => {
    setPendingMealDelete(mealType);
    deleteMealConfirmModal.open();
  };

  const confirmDeleteMeal = () => {
    if (pendingMealDelete) {
      onDeleteMeal?.(shownDate, pendingMealDelete);
    }
    deleteMealConfirmModal.requestClose();
  };

  const cancelDeleteMeal = () => {
    deleteMealConfirmModal.requestClose();
  };

  const handleAddFoodToMealClick = (mealType: string) => {
    if (onAddFoodToMeal) {
      onAddFoodToMeal(mealType);
    } else {
      onAddMealEntry?.(mealType);
    }
  };

  const toggleMealCollapse = (mealType: string) => {
    setCollapsedMeals((prev) => {
      const current = prev[mealType] ?? true;
      // If opening this meal, close all others
      if (current) {
        const newState: Record<string, boolean> = {};
        MEAL_TYPE_ORDER.forEach((id) => {
          newState[id] = id === mealType ? false : true;
        });
        return newState;
      }
      // If closing, just close this one
      return {
        ...prev,
        [mealType]: true,
      };
    });
  };

  const changeDateBy = (offset: number) => {
    if (offset > 0 && !canGoNextWeek) return;
    const base = selectedDate || getTodayDate();
    const date = new Date(base + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() + offset);
    const rawIso = toDateKeyUtc(date);
    const iso = offset > 0 && rawIso > todayKey ? todayKey : rawIso;
    setWeekSlideDirection(offset >= 0 ? 1 : -1);
    if (typeof onSelectedDateChange === 'function') {
      onSelectedDateChange(iso);
    } else {
      setInternalSelectedDate(iso);
    }
  };

  const hasEntriesForDate = (dateKey: DateKey) => {
    const data = resolvedNutritionData[dateKey];
    if (!data) return false;
    return MEAL_TYPE_ORDER.some((mealTypeId) => {
      const entries = Array.isArray(data[mealTypeId]) ? data[mealTypeId] : [];
      return entries.length > 0;
    });
  };

  const mealsHeaderContent = (
    <>
      <div className="flex items-center gap-2">
        <CaloriesIcon className="text-accent-blue" size={24} />
        <h2 className="text-xl font-bold text-foreground">Meals</h2>
      </div>
      <button
        onClick={() => onAddMealEntry?.('')}
        type="button"
        className="shrink-0 px-3.5 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold transition-all inline-flex items-center justify-center gap-2 press-feedback focus-ring md:hover:brightness-110"
      >
        <Plus size={20} aria-hidden="true" />
        <span className="leading-none md:leading-normal">Log</span>
      </button>
    </>
  );

  const mealsListContent = MEAL_TYPE_ORDER.map((mealTypeId) => {
    const mealEntries = meals[mealTypeId];
    if (!mealEntries || mealEntries.length === 0) return null;

    const mealType = getMealTypeById(mealTypeId);
    const isCollapsed = collapsedMeals[mealTypeId] ?? true;

    const mealTotals = mealEntries.reduce(
      (acc, entry) => ({
        calories: acc.calories + (entry.calories || 0),
        protein: acc.protein + (entry.protein || 0),
        carbs: acc.carbs + (entry.carbs || 0),
        fats: acc.fats + (entry.fats || 0),
      }),
      { calories: 0, protein: 0, carbs: 0, fats: 0 }
    );

    const latestTimestamp = mealEntries.reduce((latest, entry) => {
      const entryTime = new Date(entry.timestamp ?? Number.NaN).getTime();
      return entryTime > latest ? entryTime : latest;
    }, 0);
    // Older entries were saved without a time.
    const mealTime =
      latestTimestamp > 0
        ? new Date(latestTimestamp).toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
          })
        : null;

    return (
      <div
        key={`meal-${mealTypeId}`}
        className="bg-surface-highlight/50 rounded-xl p-2 border border-border/50 shadow-xs"
      >
        <div
          role="button"
          tabIndex={0}
          onClick={() => toggleMealCollapse(mealTypeId)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleMealCollapse(mealTypeId);
            }
          }}
          className="w-full flex items-center justify-between p-2 rounded-lg transition-all pressable-card focus-ring"
        >
          <div className="flex items-center gap-3">
            {React.createElement(mealType.icon, {
              className: 'text-foreground/80',
              size: 20,
            })}
            <div className="text-left">
              <h3 className="text-foreground/80 font-bold text-base">
                {mealType.label}
              </h3>
              <p className="text-muted text-xs">
                <span>
                  {`${mealEntries.length} item${mealEntries.length !== 1 ? 's' : ''} - `}
                </span>
                <span className="text-accent-emerald">
                  {units.energy.compact(mealTotals.calories)}{' '}
                  {units.energy.unit}
                </span>
                {mealTime && <span>{` - ${mealTime}`}</span>}
              </p>
              <p className="text-muted text-xs mt-0.5">
                <span className="text-accent-red">
                  {formatOne(mealTotals.protein)}p
                </span>
                <span className="mx-1">•</span>
                <span className="text-accent-yellow">
                  {formatOne(mealTotals.fats)}f
                </span>
                <span className="mx-1">•</span>
                <span className="text-accent-teal">
                  {formatOne(mealTotals.carbs)}c
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleAddFoodToMealClick(mealTypeId);
              }}
              className="p-1.5 rounded-lg transition-all pressable-inline focus-ring md:hover:bg-accent-blue/20"
              title="Add food"
            >
              <Plus className="text-foreground/80" size={22} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleDeleteMeal(mealTypeId);
              }}
              className="p-1.5 rounded-lg transition-all pressable-inline focus-ring md:hover:bg-accent-red/20"
              title="Delete meal"
            >
              <Trash2 className="text-accent-red" size={22} />
            </button>
          </div>
        </div>
        <div className="flex justify-center">
          <span className="h-1 w-20 rounded-full bg-foreground/20" />
        </div>

        <AnimatePresence initial={false}>
          {!isCollapsed && (
            <motion.div
              key={`meal-${mealTypeId}`}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
              className="space-y-2 mt-2 overflow-hidden"
            >
              <div className="space-y-2">
                {mealEntries.map((entry, idx) => (
                  <div
                    key={`entry-${entry.id}-${idx}`}
                    className="bg-surface-highlight rounded-lg p-3 border border-border/50 flex justify-between items-start gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-foreground/80 font-semibold text-sm truncate">
                        <span
                          className="align-middle"
                          title={formatFoodDisplayName({
                            name: entry.name,
                            brand: entry.brand,
                          })}
                        >
                          {shortenName(
                            formatFoodDisplayName({
                              name: entry.name,
                              brand: entry.brand,
                            })
                          )}
                        </span>
                        {entry && entry.grams != null && (
                          <span className="ml-2 text-muted text-xs align-middle">
                            {units.food.format(entry.grams)}
                          </span>
                        )}
                      </p>
                      <p className="text-muted text-xs">
                        <span className="text-accent-emerald">
                          {units.energy.compact(entry.calories)}{' '}
                          {units.energy.unit}
                        </span>
                        {' - '}
                        <span className="text-accent-red">
                          {formatOne(entry.protein)} p
                        </span>
                        {' - '}
                        <span className="text-accent-yellow">
                          {formatOne(entry.fats)} f
                        </span>
                        {' - '}
                        <span className="text-accent-teal">
                          {formatOne(entry.carbs)} c
                        </span>
                      </p>
                    </div>
                    <div className="flex items-end gap-6">
                      <button
                        onClick={() => handleEditFood(mealTypeId, entry.id)}
                        type="button"
                        className="text-foreground/80 transition-all active:scale-95 pressable-inline focus-ring md:hover:text-foreground md:hover:scale-110"
                      >
                        <Edit3 size={22} />
                      </button>
                      <button
                        onClick={() => handleDeleteFood(mealTypeId, entry.id)}
                        type="button"
                        className="text-accent-red transition-all active:scale-95 pressable-inline focus-ring md:hover:text-accent-red md:hover:scale-110"
                      >
                        <Trash2 size={22} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  });

  const emptyMealsContent = (
    <button
      onClick={() => onAddMealEntry?.('')}
      type="button"
      className="w-full flex items-center justify-between p-4 rounded-xl transition-all group pressable-card focus-ring md:hover:bg-surface-highlight/50"
    >
      <div className="flex items-center gap-3">
        <CaloriesIcon className="text-accent-blue" size={24} />
        <div className="text-left">
          <h2 className="text-lg font-bold text-foreground">Add Food Entry</h2>
          <p className="text-muted text-sm">Track your meals and nutrition</p>
        </div>
      </div>
      <Plus
        className="text-muted md:group-hover:text-accent-blue transition-colors"
        size={24}
      />
    </button>
  );

  return (
    <div ref={daySwapRef} className="space-y-5 pb-10">
      {/* Header */}
      <div className="relative p-6">
        <NotchedCardSurface
          activeIndex={selectedDayIndex}
          weekKey={weekStartKey}
          count={weekDates.length}
          reducedMotion={reducedMotion}
        />
        <div className="relative z-10">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex min-w-0 items-center gap-3">
              <TrackerIcon className="shrink-0 text-accent-blue" size={32} />
              <h1 className="text-2xl md:text-3xl font-black text-foreground">
                Calorie Tracker
              </h1>
            </div>
            <ScreenHeaderActionGroup ariaLabel="Tracker actions">
              <ScreenHeaderActionButton
                icon={ChartColumnBig}
                label="Stats"
                position="first"
                onClick={() => onOpenCalorieStats?.()}
                ariaLabel="Stats"
                title="Stats"
              />
              <ScreenHeaderActionDivider />
              <ScreenHeaderActionButton
                icon={CalendarDays}
                label="Calendar"
                position="last"
                onClick={() => calendarModal?.open()}
                ariaLabel="Calendar"
                title="Calendar"
              />
            </ScreenHeaderActionGroup>
          </div>
          <div className="p-0">
            <div
              ref={monthBarRef}
              className={`flex items-center justify-between mt-5 mb-2 border rounded-xl px-1 py-1.5 bg-surface-highlight/50 shadow-xs transition-colors ${
                isQuickDateOpen ? 'border-accent-blue/55' : 'border-border/50'
              }`}
            >
              <button
                onClick={() => changeDateBy(-7)}
                type="button"
                className="h-6 rounded-sm transition-colors flex items-center"
                title="Previous week"
                aria-label="Previous week"
              >
                <div>
                  <ChevronLeft className="text-muted" size={20} />
                </div>
              </button>
              <button
                onClick={() => {
                  setIsTargetDropdownOpen(false);
                  setIsQuickDateOpen((prev) => !prev);
                }}
                type="button"
                aria-label={`${selectedMonthLabel}, quick date picker`}
                aria-expanded={isQuickDateOpen}
                aria-haspopup="dialog"
                className="flex h-6 items-center gap-1.5 rounded-sm px-4 pressable-inline focus-ring"
              >
                <Calendar size={16} className="text-accent-blue" />
                <span className="relative h-4 flex items-center">
                  <AnimatePresence mode="wait">
                    <motion.span
                      key={`month-${selectedMonthLabel}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.22 }}
                      className="text-foreground/80 text-[15px] font-semibold block leading-none whitespace-nowrap"
                    >
                      {selectedMonthLabel}
                    </motion.span>
                  </AnimatePresence>
                </span>
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  className={`text-muted transition-transform duration-150 ${
                    isQuickDateOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <button
                onClick={() => changeDateBy(7)}
                type="button"
                disabled={!canGoNextWeek}
                aria-disabled={!canGoNextWeek}
                aria-label="Next week"
                className={`h-6 rounded-sm transition-colors flex items-center ${
                  canGoNextWeek ? '' : 'opacity-40 cursor-default'
                }`}
                title="Next week"
              >
                <div>
                  <ChevronRight className="text-muted" size={20} />
                </div>
              </button>
            </div>
            <AnimatePresence mode="wait">
              <motion.div
                key={weekStartKey}
                initial={{ opacity: 0, x: 18 * weekSlideDirection }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 * weekSlideDirection }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="grid grid-cols-7 gap-1.5"
              >
                {weekDates.map((weekDate) => {
                  const isSelected = weekDate.key === selectedDate;
                  const isToday = weekDate.key === todayKey;
                  const isFuture = weekDate.key > todayKey;
                  const hasEntries = hasEntriesForDate(weekDate.key);
                  const isSunday = weekDate.weekday === 'Sun';
                  const progress = weekProgress[weekDate.key];
                  return (
                    <button
                      key={`week-${weekDate.key}`}
                      type="button"
                      disabled={isFuture}
                      aria-disabled={isFuture}
                      onClick={() => {
                        if (isFuture) return;
                        if (typeof onSelectedDateChange === 'function') {
                          onSelectedDateChange(weekDate.key);
                        } else {
                          setInternalSelectedDate(weekDate.key);
                        }
                      }}
                      className={`relative flex flex-col items-center justify-center rounded-xl border py-2 text-[15px] font-semibold transition-all focus-ring ${
                        isFuture
                          ? 'bg-surface-highlight/20 border-border/30 text-muted/70 cursor-default'
                          : isSelected
                            ? 'bg-primary border-accent-blue text-primary-foreground active:scale-95 shadow-xs'
                            : 'bg-surface-highlight/60 border-border/50 text-foreground/80 md:hover:bg-surface-highlight/70 active:scale-95 shadow-xs'
                      } ${isToday && !isSelected ? 'ring-1 ring-accent-blue/70' : ''}`}
                    >
                      {!isFuture && progress != null && (
                        <HeroProgressOutline
                          progress={progress}
                          radius={DATE_RIM_RADIUS_PX}
                          strokeWidth={DATE_RIM_STROKE_PX}
                          colorVar={
                            isSelected ? '--accent-blue-light' : '--accent-blue'
                          }
                        />
                      )}
                      {!isFuture && hasEntries && (
                        <span
                          aria-hidden="true"
                          data-testid="tracker-week-entry-dot"
                          className={`absolute top-1.5 right-1.5 h-1 w-1 rounded-full ${
                            isSelected
                              ? 'bg-primary-foreground'
                              : 'bg-accent-blue'
                          }`}
                        />
                      )}
                      <span
                        className={`text-[10px] ${isSunday && !isSelected && !isFuture ? 'text-accent-red' : ''}`}
                      >
                        {weekDate.weekday}
                      </span>
                      <span className="text-[13px] font-semibold">
                        {weekDate.day}
                      </span>
                    </button>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Total Calories. On a day change the blocks marked `data-day-swap` fade
          out and back in together; each figure's own fade is keyed on the day,
          so it only plays when the same day's numbers change. */}
      <div className="bg-surface rounded-2xl p-6 border border-border shadow-lg">
        {/* The intake block drops to its own line when it cannot sit beside
            the title (large text, narrow screens). */}
        <div
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-4"
          data-day-swap=""
        >
          <div className="flex items-center gap-2">
            <CaloriesIcon className="shrink-0 text-accent-blue" size={28} />
            <div className="flex flex-col items-start">
              <h2 className="text-foreground text-lg font-extrabold leading-tight">
                Total {units.energy.noun}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                    isViewingToday
                      ? 'border-accent-blue/20 bg-accent-blue/10 text-accent-blue'
                      : 'border-border/60 bg-surface-highlight/60 text-muted'
                  }`}
                  data-testid="tracker-intake-day"
                >
                  {isViewingToday && (
                    <span
                      aria-hidden="true"
                      data-testid="tracker-today-dot"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent-blue animate-pulse"
                    />
                  )}
                  {isViewingToday ? 'Today’s intake' : shownDayLabel}
                </span>
                {!isViewingToday && (
                  <button
                    type="button"
                    onClick={handleJumpToToday}
                    className="inline-flex items-center rounded-full border border-accent-blue/20 bg-accent-blue/10 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-accent-blue underline underline-offset-2 pressable-inline focus-ring"
                    data-testid="tracker-jump-to-today"
                  >
                    ↩ Today
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="ml-auto text-right">
            <AnimatePresence key={shownDate} mode="wait" initial={false}>
              <motion.div
                key={`totals-cal-${totals.calories}-${targetRangeText}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22 }}
              >
                <p
                  className="text-2xl font-extrabold leading-tight text-foreground whitespace-nowrap"
                  data-testid="tracker-calorie-total"
                >
                  {units.energy.value(totals.calories)}{' '}
                  {/* leading-none: the smaller unit must not grow the line */}
                  <span className="text-lg leading-none text-foreground/70">
                    {units.energy.unit}
                  </span>
                </p>
                <p
                  className="mt-0.5 text-sm text-muted whitespace-nowrap"
                  data-testid="tracker-calorie-range"
                >
                  of {targetRangeText}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Calorie Target Selector (read-only on a day with a saved target) */}
        <div className="relative" data-day-swap="">
          <TargetRow
            ref={targetRowRef}
            {...(isSavedTarget
              ? {}
              : {
                  type: 'button',
                  ...(canOpenTargetDropdown
                    ? {
                        'aria-expanded': isTargetDropdownOpen,
                        'aria-haspopup': 'dialog',
                      }
                    : {}),
                  onClick: () => {
                    if (canOpenTargetDropdown) {
                      setIsQuickDateOpen(false);
                      setIsTargetDropdownOpen((prev) => !prev);
                    } else {
                      onOpenCalorieTargetModal?.();
                    }
                  },
                })}
            data-testid="tracker-calorie-target"
            className={`w-full border rounded-xl px-3 py-2 text-left flex items-center justify-between gap-2 shadow-xs transition-all ${
              isSavedTarget
                ? 'bg-surface-highlight/50 border-border/50'
                : isTargetDropdownOpen
                  ? 'border-accent-blue/55 bg-surface-highlight/70 pressable-card focus-ring'
                  : 'bg-surface-highlight/50 border-border/50 md:hover:bg-surface-highlight pressable-card focus-ring'
            }`}
          >
            <div className="flex-1 min-w-0">
              <p className="text-muted text-xs mb-0.5">
                {isSavedTarget ? 'Target' : 'Active target'}
              </p>
              <div className="grid grid-cols-1">
                <AnimatePresence key={shownDate} mode="wait" initial={false}>
                  <motion.p
                    key={`target-${targetRangeText}-${targetLabel}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22 }}
                    className="col-start-1 row-start-1 min-w-0 text-foreground text-sm font-semibold truncate"
                  >
                    {targetRangeText} {units.energy.unit}
                    <span className="text-muted font-normal ml-2">
                      ({targetLabel})
                    </span>
                  </motion.p>
                </AnimatePresence>
              </div>
            </div>
            {isSavedTarget ? (
              <Lock size={18} className="text-muted" aria-hidden="true" />
            ) : (
              <ChevronDown
                size={18}
                aria-hidden="true"
                className={`shrink-0 transition-transform duration-200 ${
                  isTargetDropdownOpen
                    ? 'rotate-180 text-accent-blue'
                    : 'text-muted'
                }`}
              />
            )}
          </TargetRow>
        </div>

        {/* Progress Bar */}
        <div className="mt-4 mb-5" data-day-swap="">
          <div className="w-full bg-surface-highlight rounded-full h-4 overflow-hidden">
            <div
              data-testid="tracker-calorie-bar"
              className={`h-full ${intakeTone.bar}`}
              style={{
                width: `${Math.min(100, caloriesPercent)}%`,
                transition: 'width 220ms ease',
              }}
            />
          </div>
          <div className="flex items-center justify-between mt-1">
            <div className="text-muted text-xs">
              <AnimatePresence key={shownDate} mode="wait" initial={false}>
                <motion.span
                  key={`remaining-${remaining?.amount}-${remaining?.caption}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22 }}
                  className="inline-block"
                  data-testid="tracker-calorie-remaining"
                >
                  {remaining && (
                    <>
                      {remaining.prefix && `${remaining.prefix} `}
                      <span className={`${intakeTone.text} font-semibold`}>
                        {remaining.amount}
                      </span>{' '}
                      {remaining.caption}
                    </>
                  )}
                </motion.span>
              </AnimatePresence>
            </div>
            <p className={`text-xs font-semibold ${intakeTone.text}`}>
              {caloriesPercent}%
            </p>
          </div>
        </div>

        {/* The whole macro ring area opens the macro split picker */}
        <div
          role="button"
          tabIndex={0}
          aria-label="Edit macro split"
          onClick={() => {
            setMacroHintVisible(false);
            onOpenMacroPicker?.();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setMacroHintVisible(false);
              onOpenMacroPicker?.();
            }
          }}
          className="relative grid grid-cols-3 gap-6 rounded-xl transition-all pressable-card focus-ring"
          data-day-swap=""
        >
          {/* Anchored with flex centering (not translate) because Motion owns
              the inner element's transform. Pointer-transparent: a tap on the
              bubble is a tap on the rings. */}
          <div
            role="status"
            className="pointer-events-none absolute inset-x-0 bottom-full z-10 mb-1 flex justify-center"
          >
            <AnimatePresence>
              {macroHintVisible && (
                <motion.div
                  key="macro-hint"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{
                    opacity: 1,
                    y: 0,
                    transition: { duration: 0.22, delay: 0.35 },
                  }}
                  exit={{ opacity: 0, y: 6, transition: { duration: 0.22 } }}
                  className="flex flex-col items-center"
                >
                  <span className="flex items-center gap-1.5 rounded-full border border-border/40 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-lg">
                    <PieChart size={14} aria-hidden="true" />
                    Tap your macros to edit the split
                  </span>
                  <span
                    aria-hidden="true"
                    className="-mt-1 h-2 w-2 rotate-45 bg-primary"
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <PieChart
            className="absolute -top-1 right-0 text-muted/70"
            size={14}
            aria-hidden="true"
          />
          {/* Protein */}
          <div className="flex flex-col items-center">
            <div className="relative">
              <CircularProgress
                percent={proteinPercent}
                color={proteinOver ? 'text-accent-red' : 'text-accent-red'}
                size={104}
                strokeWidth={8}
              />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <ProteinIcon className="text-accent-red mb-1" size={20} />
                <AnimatePresence key={shownDate} mode="wait" initial={false}>
                  <motion.div
                    key={`protein-${totals.protein}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22 }}
                    className="flex flex-col items-center leading-none"
                  >
                    <span className="relative text-foreground/80 font-bold text-lg">
                      {formatOne(totals.protein)}
                      <span className="text-muted text-sm font-medium">g</span>
                      <span className="absolute left-full top-0 bottom-0 ml-0.5 flex items-center text-sm font-medium text-muted">
                        /
                      </span>
                    </span>
                    <span className="text-muted font-bold text-xs mt-0.5">
                      {formatOne(targetProtein)}
                      <span className="text-muted font-medium">g</span>
                    </span>
                  </motion.div>
                </AnimatePresence>
                {proteinOver ? (
                  <AlertTriangle className="mt-1 text-accent-red" size={12} />
                ) : proteinInRange ? (
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-accent-emerald" />
                ) : null}
              </div>
            </div>
            <p className="text-muted text-xs font-semibold mt-2">Protein</p>
          </div>

          {/* Fats */}
          <div className="flex flex-col items-center">
            <div className="relative">
              <CircularProgress
                percent={fatsPercent}
                color={fatsOver ? 'text-accent-red' : 'text-accent-yellow'}
                size={104}
                strokeWidth={8}
              />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <FatIcon className="text-accent-yellow mb-1" size={20} />
                <AnimatePresence key={shownDate} mode="wait" initial={false}>
                  <motion.div
                    key={`fats-${totals.fats}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22 }}
                    className="flex flex-col items-center leading-none"
                  >
                    <span className="relative text-foreground/80 font-bold text-lg">
                      {formatOne(totals.fats)}
                      <span className="text-muted text-sm font-medium">g</span>
                      <span className="absolute left-full top-0 bottom-0 ml-0.5 flex items-center text-sm font-medium text-muted">
                        /
                      </span>
                    </span>
                    <span className="text-muted font-bold text-xs mt-0.5">
                      {formatOne(targetFats)}
                      <span className="text-muted font-medium">g</span>
                    </span>
                  </motion.div>
                </AnimatePresence>
                {fatsOver ? (
                  <AlertTriangle className="mt-1 text-accent-red" size={12} />
                ) : fatsInRange ? (
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-accent-emerald" />
                ) : null}
              </div>
            </div>
            <p className="text-muted text-xs font-semibold mt-2">Fats</p>
          </div>

          {/* Carbs */}
          <div className="flex flex-col items-center">
            <div className="relative">
              <CircularProgress
                percent={carbsPercent}
                color={carbsOver ? 'text-accent-red' : 'text-accent-teal'}
                size={104}
                strokeWidth={8}
              />
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <CarbsIcon className="text-accent-teal mb-1" size={20} />
                <AnimatePresence key={shownDate} mode="wait" initial={false}>
                  <motion.div
                    key={`carbs-${totals.carbs}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22 }}
                    className="flex flex-col items-center leading-none"
                  >
                    <span className="relative text-foreground/80 font-bold text-lg">
                      {formatOne(totals.carbs)}
                      <span className="text-muted text-sm font-medium">g</span>
                      {targetCarbs > 0 && (
                        <span className="absolute left-full top-0 bottom-0 ml-0.5 flex items-center text-sm font-medium text-muted">
                          /
                        </span>
                      )}
                    </span>
                    {targetCarbs > 0 && (
                      <span className="text-muted font-bold text-xs mt-0.5">
                        {formatOne(targetCarbs)}
                        <span className="text-muted font-medium">g</span>
                      </span>
                    )}
                  </motion.div>
                </AnimatePresence>
                {carbsOver ? (
                  <AlertTriangle className="mt-1 text-accent-red" size={12} />
                ) : null}
              </div>
            </div>
            <p className="text-muted text-xs font-semibold mt-2">Carbs</p>
            {targetCarbs > 0 ? null : (
              <p className="text-muted text-xs">No room</p>
            )}
          </div>
        </div>

        {/* Compact micronutrient row (null = untracked; ~ = partial sum) */}
        <div
          className="mt-5 pt-4 border-t border-border/70 flex flex-wrap items-center justify-center gap-x-8 gap-y-1"
          data-day-swap=""
        >
          <MicroStat
            label="Fiber"
            value={totals.fiber}
            coverage={totals.microCoverage?.fiber}
            unit="g"
            colorClass="text-accent-green"
          />
          <MicroStat
            label="Sodium"
            value={totals.sodium}
            coverage={totals.microCoverage?.sodium}
            unit="mg"
            colorClass="text-accent-indigo"
          />
          <MicroStat
            label="Sat. Fat"
            value={totals.saturatedFats}
            coverage={totals.microCoverage?.saturatedFats}
            unit="g"
            colorClass="text-accent-yellow"
          />
          <MicroStat
            label="Sugars"
            value={totals.sugars}
            coverage={totals.microCoverage?.sugars}
            unit="g"
            colorClass="text-accent-pink"
          />
        </div>
      </div>

      {/* Food Entries Section - Grouped by Meal Type */}
      <div className="bg-surface rounded-2xl p-6 border border-border shadow-lg">
        <div data-day-swap="">
          {/* Header - stable key keeps it static across entries→entries date changes */}
          <AnimatePresence initial={false}>
            {hasFoodEntries && (
              <motion.div
                key="meals-header"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{
                  height: { type: 'spring', stiffness: 400, damping: 30 },
                  opacity: { duration: 0.15 },
                }}
                className="overflow-hidden"
              >
                <div className="flex items-center justify-between mb-4">
                  {mealsHeaderContent}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Meal list or empty state. Keyed on the day: the old day has already
              faded out, so only the new one's entrance plays. The wrapper eases
              between the two days' heights. */}
          <div data-day-swap-resize="">
            <AnimatePresence
              key={shownDate}
              mode="wait"
              initial={hasChangedDay}
            >
              {hasFoodEntries ? (
                <motion.div
                  key="food-list"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{
                    scale: { type: 'spring', stiffness: 400, damping: 28 },
                    opacity: { duration: 0.15 },
                  }}
                >
                  <div className="space-y-3">{mealsListContent}</div>
                </motion.div>
              ) : (
                <motion.div
                  key="food-empty"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{
                    scale: { type: 'spring', stiffness: 400, damping: 28 },
                    opacity: { duration: 0.15 },
                  }}
                >
                  {emptyMealsContent}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Quick Date Picker Popover */}
      <TrackerQuickDatePopover
        isOpen={isQuickDateOpen}
        onClose={closeQuickDate}
        anchorRef={monthBarRef}
        selectedDate={selectedDate}
        todayKey={todayKey}
        onSelectDate={handleQuickDateSelect}
        onOpenCalendar={calendarModal ? handleOpenFullCalendar : undefined}
        onOpenStats={
          onOpenCalorieStats ? handleOpenStatsFromPopover : undefined
        }
        nutritionData={resolvedNutritionData}
        dailySnapshots={store.dailySnapshots}
        liveTargetCalories={liveTargetCalories}
        onTargetTolerance={resolvedTolerance}
        reducedMotion={reducedMotion}
      />

      {/* Active Calorie Target Dropdown */}
      <TrackerCalorieTargetDropdown
        isOpen={isTargetDropdownOpen && !isSavedTarget}
        onClose={closeTargetDropdown}
        anchorRef={targetRowRef}
        options={calorieTargetOptions}
        selectedKey={calorieTargetKey}
        onSelect={onSelectCalorieTarget}
        onTargetToleranceKcal={resolvedTolerance}
        onOpenFullModal={
          onOpenCalorieTargetModal
            ? handleOpenCalorieTargetModalFromDropdown
            : undefined
        }
        onManageStepRanges={
          onManageStepRanges ? handleManageStepRangesFromDropdown : undefined
        }
        reducedMotion={reducedMotion}
      />

      {/* Confirm Delete Food Modal */}
      <ConfirmActionModal
        isOpen={deleteFoodConfirmModal.isOpen}
        isClosing={deleteFoodConfirmModal.isClosing}
        title="Delete Food Entry"
        description="Are you sure you want to delete this food entry? This action cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={confirmDeleteFood}
        onCancel={cancelDeleteFood}
      />

      {/* Confirm Delete Meal Modal */}
      <ConfirmActionModal
        isOpen={deleteMealConfirmModal.isOpen}
        isClosing={deleteMealConfirmModal.isClosing}
        title="Delete Entire Meal"
        description={
          pendingMealDelete
            ? `Are you sure you want to delete all ${getMealTypeById(pendingMealDelete).label} entries? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete All"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={confirmDeleteMeal}
        onCancel={cancelDeleteMeal}
      />
    </div>
  );
});
