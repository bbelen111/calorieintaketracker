import { useMemo, useRef, useState } from 'react';
import { Reorder, useDragControls } from 'framer-motion';
import {
  ArrowLeftRight,
  ChevronRight,
  GripVertical,
  Lightbulb,
  Map as MapIcon,
  MousePointerClick,
  RotateCcw,
  Zap,
} from 'lucide-react';
import {
  BodyFatIcon,
  GoalTargetIcon,
  PhaseIcon,
} from '../../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { goals as GOAL_DEFINITIONS } from '../../../../constants/goals/goals.ts';
import { resolveGoalColorVar } from '../../../../constants/appearance/goalColorVar.ts';
import {
  HERO_ACTION_METRICS,
  HERO_ACTION_OPTIONS,
  HERO_SLOTS,
  HERO_SLOT_FIELDS,
  getHeroAvailability,
  getHeroOptionGroupsForSlot,
  isHeroMetricAvailable,
  readHeroSlots,
} from '../../../../constants/appearance/heroAction.ts';
import {
  DEFAULT_HOME_SECTION_ORDER,
  HOME_SECTION_DEFINITIONS,
  HOME_SECTION_KEYS,
  isSameHomeSectionOrder,
  moveHomeSection,
  normalizeHomeSectionOrder,
} from '../../../../constants/appearance/homeSections.ts';
import {
  HERO_ACTION_ICONS_BY_KEY,
  HERO_ACTION_ICON_KEY_BY_METRIC,
} from '../../common/heroActionIcons.ts';
import { HeroActionTile } from '../../common/HeroActionTile.tsx';
import { HeroGlow } from '../../common/GoalPlanCard.tsx';
import { buildHeroActionModel } from '../../../../utils/calculations/heroActionMetrics.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { buildDisplayTefContext } from '../../../../utils/calculations/calculations.ts';
import { getNutritionTotalsForDate } from '../../../../utils/food/nutritionTotals.ts';
import { findCurrentPhase } from '../../../../utils/phases/phaseProgress.ts';
import {
  getTodayDateKey,
  normalizeDateKey,
} from '../../../../utils/data/dateKeys.ts';
import { getSeenCardHintCount } from '../../../../constants/onboarding/cardHints.ts';
import { sortWeightEntries } from '../../../../utils/measurements/weight.ts';
import {
  formatBodyFat,
  sortBodyFatEntries,
} from '../../../../utils/measurements/bodyFat.ts';
import {
  formatPanelDate,
  getOldDataWarning,
} from '../../../../utils/visuals/trackerHelpers.tsx';
import { isGoalKey } from '../../../../constants/goals/goalDefinitions.ts';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type {
  HeroSlot,
  HeroSlots,
} from '../../../../constants/appearance/heroAction.ts';
import type {
  BodyFatEntry,
  WeightEntry,
} from '../../../../types/measurements.ts';
import type { HomeSectionKey, UserData } from '../../../../types/userData.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type {
  BinarySwitchComponent,
  SettingsFieldChange,
} from './settingsTypes.ts';

type HintField =
  | 'hasSeenSwipeHint'
  | 'hasSeenMacroHint'
  | 'hasSeenPinHint'
  | 'hasSeenTypePinHint'
  | 'hasSeenCalorieMapPinHint';

interface LiveHeroInput {
  userData?: UserData;
  weightEntries?: WeightEntry[];
  bodyFatEntries?: BodyFatEntry[];
  bodyFatTrackingEnabled?: boolean;
  calorieTargetCalories?: number | null;
  heroSlots: HeroSlots;
}

interface HomeLayoutSettingsSectionProps extends Omit<
  LiveHeroInput,
  'heroSlots'
> {
  onFieldChange?: SettingsFieldChange;
  onOpenSlotPicker?: (slot: HeroSlot) => void;
  BinarySwitch: BinarySwitchComponent;
}

interface MetricChoiceCardProps {
  icon?: LucideIcon;
  label: string;
  description: string;
  active: boolean;
  unavailable: boolean;
  unavailableReason?: string;
  statusBadge: string | null;
  showSwapIcon?: boolean;
  onClick: () => void;
}

interface HeroMetricPickerPageProps {
  activeSlot: HeroSlot;
  userData?: UserData;
  bodyFatTrackingEnabled?: boolean;
  onSelectSlot?: (slot: HeroSlot) => void;
  onFieldChange?: SettingsFieldChange;
}

const HERO_SLOT_META = [
  {
    slot: HERO_SLOTS.PILL,
    label: 'Top tile',
    hint: 'The tile beside your goal calories.',
  },
  {
    slot: HERO_SLOTS.LEFT,
    label: 'Left tile',
    hint: 'The first tile underneath.',
  },
  {
    slot: HERO_SLOTS.RIGHT,
    label: 'Right tile',
    hint: 'The second tile underneath.',
  },
];

const PREVIEW_SLOT_OUTLINE_CLASS =
  'outline-2 outline-dashed outline-offset-2 outline-accent-blue/75';

const HINT_FIELDS: HintField[] = [
  'hasSeenSwipeHint',
  'hasSeenMacroHint',
  'hasSeenPinHint',
  'hasSeenTypePinHint',
  'hasSeenCalorieMapPinHint',
];

const OPTION_BY_KEY = Object.fromEntries(
  HERO_ACTION_OPTIONS.map((option) => [option.key, option])
);

// Why a metric can't be picked right now (its tracking switch is off).
const UNAVAILABLE_REASON_BY_METRIC: Record<string, string> = {
  [HERO_ACTION_METRICS.BODY_FAT]: 'Body fat tracking is off',
  [HERO_ACTION_METRICS.RESTING_HR]: 'Heart rate tracking is off',
};

// Energy metrics are named for the unit: "Energy" in kJ mode.
const metricLabel = (label: string, energy: UnitFormatter['energy']) =>
  energy.isKj ? label?.replace(/^Calories/, energy.noun) : label;

const SettingLabel = ({ children }: { children: ReactNode }) => (
  <label className="text-foreground/80 text-sm block mb-2">{children}</label>
);

const HOME_SECTION_ICONS: Record<HomeSectionKey, LucideIcon> = {
  [HOME_SECTION_KEYS.PROGRESS]: GoalTargetIcon,
  [HOME_SECTION_KEYS.QUICK_START]: Zap,
  [HOME_SECTION_KEYS.CALORIE_MAP]: MapIcon,
};

const HOME_SECTION_KEY_STEPS: Record<string, number> = {
  ArrowUp: -1,
  ArrowDown: 1,
};

interface HomeSectionOrderRowProps {
  sectionKey: HomeSectionKey;
  index: number;
  count: number;
  onStep: (key: HomeSectionKey, toIndex: number) => void;
  onDragEnd: () => void;
}

const HomeSectionOrderRow = ({
  sectionKey,
  index,
  count,
  onStep,
  onDragEnd,
}: HomeSectionOrderRowProps) => {
  const dragControls = useDragControls();
  const [isDragging, setIsDragging] = useState(false);
  const { label, description } = HOME_SECTION_DEFINITIONS[sectionKey];
  const Icon = HOME_SECTION_ICONS[sectionKey] ?? GoalTargetIcon;

  return (
    <Reorder.Item
      value={sectionKey}
      dragListener={false}
      dragControls={dragControls}
      onDragStart={() => setIsDragging(true)}
      onDragEnd={() => {
        setIsDragging(false);
        onDragEnd();
      }}
      className={`relative flex min-h-14 items-center gap-3 rounded-xl border py-1.5 pl-3 pr-1 ${
        isDragging
          ? 'border-accent-blue/60 bg-surface-highlight shadow-xl'
          : 'border-border bg-surface-highlight/40 shadow-sm'
      }`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-blue/10 text-accent-blue ring-1 ring-accent-blue/20">
        <Icon size={18} aria-hidden="true" className="shrink-0" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium leading-tight text-foreground">
          {label}
        </span>
        <span className="mt-0.5 block text-xs text-muted">{description}</span>
      </span>
      <span className="shrink-0 text-xs font-semibold text-accent-blue">
        Slot {index + 1}
      </span>
      <button
        type="button"
        aria-label={`Move ${label}, slot ${index + 1} of ${count}. Drag, or use the up and down arrow keys.`}
        onPointerDown={(event) => dragControls.start(event)}
        onKeyDown={(event) => {
          const step = HOME_SECTION_KEY_STEPS[event.key];
          if (!step) return;
          event.preventDefault();
          onStep(sectionKey, index + step);
        }}
        className="flex h-11 w-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted focus-ring active:cursor-grabbing md:hover:text-foreground"
      >
        <GripVertical size={18} aria-hidden="true" className="shrink-0" />
      </button>
    </Reorder.Item>
  );
};

const HomeSectionOrderSection = ({
  homeSectionOrder,
  onFieldChange,
}: {
  homeSectionOrder?: HomeSectionKey[];
  onFieldChange?: SettingsFieldChange;
}) => {
  const storedOrder = normalizeHomeSectionOrder(homeSectionOrder);
  const [draftOrder, setDraftOrder] = useState<HomeSectionKey[] | null>(null);
  const draftOrderRef = useRef<HomeSectionKey[] | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const order = draftOrder ?? storedOrder;
  const isDefaultOrder = isSameHomeSectionOrder(
    order,
    DEFAULT_HOME_SECTION_ORDER
  );

  const saveOrder = (next: HomeSectionKey[]) => {
    if (!isSameHomeSectionOrder(next, storedOrder)) {
      onFieldChange?.('homeSectionOrder', next);
    }
  };

  const handleStep = (key: HomeSectionKey, toIndex: number) => {
    const next = moveHomeSection(order, key, toIndex);
    if (next === order) return;
    saveOrder(next);
    setAnnouncement(
      `${HOME_SECTION_DEFINITIONS[key].label} moved to slot ${next.indexOf(key) + 1} of ${next.length}.`
    );
  };

  const handleReorder = (next: HomeSectionKey[]) => {
    draftOrderRef.current = next;
    setDraftOrder(next);
  };

  const commitDraft = () => {
    const next = draftOrderRef.current;
    draftOrderRef.current = null;
    if (next) saveOrder(next);
    setDraftOrder(null);
  };

  return (
    <div className="space-y-3">
      <div>
        <SettingLabel>Home screen order</SettingLabel>
        <Reorder.Group
          as="ol"
          axis="y"
          values={order}
          onReorder={handleReorder}
          aria-label="Home screen order"
          className="space-y-2"
        >
          {order.map((sectionKey, index) => (
            <HomeSectionOrderRow
              key={sectionKey}
              sectionKey={sectionKey}
              index={index}
              count={order.length}
              onStep={handleStep}
              onDragEnd={commitDraft}
            />
          ))}
        </Reorder.Group>
        <p className="mt-2 text-xs text-muted">
          Drag a handle to reorder the cards below Today&apos;s Goal on Home.
        </p>
        <p className="sr-only" role="status">
          {announcement}
        </p>
      </div>

      <button
        type="button"
        disabled={isDefaultOrder}
        onClick={() => {
          saveOrder([...DEFAULT_HOME_SECTION_ORDER]);
          setAnnouncement('Default Home order restored.');
        }}
        aria-label="Reset home screen order"
        className={`flex min-h-12 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left shadow-sm transition-all focus-ring ${
          isDefaultOrder
            ? 'cursor-not-allowed border-border/60 bg-surface-highlight/25'
            : 'border-border bg-surface-highlight/40 pressable-card md:hover:border-muted/50 md:hover:bg-surface-highlight/70'
        }`}
      >
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${
            isDefaultOrder
              ? 'bg-surface-highlight/60 text-muted ring-border'
              : 'bg-accent-blue/10 text-accent-blue ring-accent-blue/20'
          }`}
        >
          <RotateCcw size={16} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-tight text-foreground">
            Default order
          </span>
          <span className="mt-0.5 block text-xs text-muted">
            {DEFAULT_HOME_SECTION_ORDER.map(
              (key) => HOME_SECTION_DEFINITIONS[key].label
            ).join(', ')}
          </span>
        </span>
      </button>
    </div>
  );
};

const useLiveHeroModels = ({
  userData,
  weightEntries,
  bodyFatEntries,
  bodyFatTrackingEnabled,
  calorieTargetCalories,
  heroSlots,
}: LiveHeroInput) => {
  const store = useEnergyMapStore(
    (state) => ({
      trainingCalories: state.trainingCalories,
      totalCardioBurn: state.totalCardioBurn,
      trainingSessions: state.trainingSessions ?? [],
      bmr: state.bmr,
      cardioTypes: state.cardioTypes,
      trainingTypes: state.trainingTypes,
      heartRateProfile: state.heartRateProfile,
      isGoalSetByPhase: state.isGoalSetByPhase,
      phasePlans: state.phasePlans,
      goalDailyBalanceTarget: state.goalDailyBalanceTarget,
      calculateTargetForGoal: state.calculateTargetForGoal,
      selectedGoal: state.userData?.selectedGoal,
    }),
    shallow
  );

  const todayDateKey = getTodayDateKey();
  const phase = findCurrentPhase(store.phasePlans, todayDateKey);
  const units = useUnits();

  const sortedWeightEntries = useMemo(
    () => sortWeightEntries(weightEntries ?? []),
    [weightEntries]
  );
  const weightLatest = sortedWeightEntries.length
    ? sortedWeightEntries[sortedWeightEntries.length - 1]
    : null;
  const weightReading = useMemo(() => {
    const oldWarning = weightLatest?.date
      ? getOldDataWarning(weightLatest.date)
      : null;
    return {
      display:
        units.bodyWeight.parts(weightLatest?.weight ?? userData?.weight)
          ?.value ?? null,
      dateLabel: weightLatest?.date
        ? formatPanelDate(weightLatest.date)
        : 'No entries yet',
      warning: oldWarning?.text ?? null,
      warningSeverity: oldWarning?.severity ?? null,
    };
  }, [units, userData?.weight, weightLatest]);

  const sortedBodyFatEntries = useMemo(
    () => sortBodyFatEntries(bodyFatEntries ?? []),
    [bodyFatEntries]
  );
  const bodyFatLatest = sortedBodyFatEntries.length
    ? sortedBodyFatEntries[sortedBodyFatEntries.length - 1]
    : null;
  const bodyFatReading = useMemo(() => {
    const oldWarning = bodyFatLatest?.date
      ? getOldDataWarning(bodyFatLatest.date)
      : null;
    return {
      display: bodyFatLatest ? formatBodyFat(bodyFatLatest.bodyFat) : null,
      dateLabel: bodyFatLatest?.date
        ? formatPanelDate(bodyFatLatest.date)
        : 'No entries yet',
      warning: oldWarning?.text ?? null,
      warningSeverity: oldWarning?.severity ?? null,
    };
  }, [bodyFatLatest]);

  const todayStepCount = useMemo(() => {
    if (!Array.isArray(userData?.stepEntries)) return 0;
    const entry = userData.stepEntries.find(
      (item) => normalizeDateKey(item?.date) === todayDateKey
    );
    return Number(entry?.steps) || 0;
  }, [todayDateKey, userData]);

  const todayNutritionTotals = useMemo(
    () =>
      getNutritionTotalsForDate(userData?.nutritionData ?? {}, todayDateKey),
    [todayDateKey, userData?.nutritionData]
  );

  const todayTefContext = useMemo(
    () =>
      buildDisplayTefContext(userData, {
        nutritionTotals: todayNutritionTotals,
      }),
    [todayNutritionTotals, userData]
  );

  const hasTodayTraining = useMemo(
    () =>
      store.trainingSessions.some(
        (session) => normalizeDateKey(session?.date) === todayDateKey
      ),
    [store.trainingSessions, todayDateKey]
  );

  const calculateTargetForGoal = store.calculateTargetForGoal;
  const resolvedGoal = userData?.selectedGoal ?? store.selectedGoal;
  const calcDeps = useMemo(
    () => ({
      userData,
      bmr: store.bmr,
      cardioTypes: store.cardioTypes,
      trainingTypes: store.trainingTypes,
      heartRateProfile: store.heartRateProfile,
      isGoalSetByPhase: store.isGoalSetByPhase,
    }),
    [
      userData,
      store.bmr,
      store.cardioTypes,
      store.trainingTypes,
      store.heartRateProfile,
      store.isGoalSetByPhase,
    ]
  );

  const todayTargetCalculation = useMemo(() => {
    if (typeof calculateTargetForGoal !== 'function') {
      return null;
    }
    try {
      return calculateTargetForGoal(
        todayStepCount,
        hasTodayTraining,
        resolvedGoal,
        { tefContext: todayTefContext, dateKey: todayDateKey }
      );
    } catch {
      return null;
    }
    // calcDeps carries reactive store state read inside calculateTargetForGoal via get().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    calcDeps,
    calculateTargetForGoal,
    hasTodayTraining,
    resolvedGoal,
    todayDateKey,
    todayStepCount,
    todayTefContext,
  ]);

  const todayTdee = Math.round(
    Number(todayTargetCalculation?.breakdown?.total) || 0
  );
  const calculatedTarget = Number(todayTargetCalculation?.targetCalories);
  const resolvedCalorieTarget = Number.isFinite(Number(calorieTargetCalories))
    ? Math.round(Number(calorieTargetCalories))
    : Number.isFinite(calculatedTarget)
      ? Math.round(calculatedTarget)
      : null;

  const todayIntakeCalories = Math.round(
    Number(todayNutritionTotals?.calories) || 0
  );
  const heroExerciseBurn =
    (Number(store.trainingCalories) || 0) +
    (Number(store.totalCardioBurn) || 0);

  return useMemo(() => {
    const inputs = {
      userData,
      todayKey: todayDateKey,
      calorieTarget: resolvedCalorieTarget,
      consumed: todayIntakeCalories,
      proteinGrams: todayNutritionTotals?.protein,
      steps: todayStepCount,
      stepGoal: userData?.stepGoal,
      tdee: todayTdee,
      goalDailyBalanceTarget: store.goalDailyBalanceTarget,
      phase,
      restingHr: store.heartRateProfile?.restingHr ?? null,
      exerciseBurn: heroExerciseBurn,
      weight: weightReading,
      bodyFat: bodyFatTrackingEnabled ? bodyFatReading : null,
    };
    return {
      pill: buildHeroActionModel({ metric: heroSlots.pill, ...inputs }),
      left: buildHeroActionModel({ metric: heroSlots.left, ...inputs }),
      right: buildHeroActionModel({ metric: heroSlots.right, ...inputs }),
    };
  }, [
    bodyFatReading,
    bodyFatTrackingEnabled,
    heroExerciseBurn,
    heroSlots.left,
    heroSlots.pill,
    heroSlots.right,
    resolvedCalorieTarget,
    phase,
    store.goalDailyBalanceTarget,
    store.heartRateProfile?.restingHr,
    todayDateKey,
    todayIntakeCalories,
    todayNutritionTotals?.protein,
    todayStepCount,
    todayTdee,
    userData,
    weightReading,
  ]);
};

export const HomeLayoutSettingsSection = ({
  userData,
  weightEntries,
  bodyFatEntries,
  bodyFatTrackingEnabled,
  calorieTargetCalories,
  onFieldChange,
  onOpenSlotPicker,
  BinarySwitch,
}: HomeLayoutSettingsSectionProps) => {
  const units = useUnits();
  const phasePromptEnabled = userData?.homePhasePromptEnabled !== false;
  const confirmTargetSwitch = userData?.confirmCalorieTargetSwitch !== false;
  const warnBodyFat = userData?.confirmBodyFatTracking !== false;
  const resolvedBodyFatEnabled = bodyFatTrackingEnabled !== false;
  const heroSlots = readHeroSlots(userData, {
    ...getHeroAvailability(userData),
    bodyFatTrackingEnabled: resolvedBodyFatEnabled,
  });

  const heroModels = useLiveHeroModels({
    userData,
    weightEntries,
    bodyFatEntries,
    bodyFatTrackingEnabled: resolvedBodyFatEnabled,
    calorieTargetCalories,
    heroSlots,
  });

  const seenHintFields = HINT_FIELDS.filter(
    (field) => userData?.[field] === true
  );
  const anyTipSeen = seenHintFields.length > 0;
  const liveCardHintsSeen = useEnergyMapStore((state) => state.cardHintsSeen);
  const anyCardHintSeen =
    getSeenCardHintCount(userData?.cardHintsSeen) > 0 ||
    getSeenCardHintCount(liveCardHintsSeen) > 0;
  const selectedGoal = userData?.selectedGoal;
  const previewGoal =
    GOAL_DEFINITIONS[isGoalKey(selectedGoal) ? selectedGoal : 'maintenance'];
  const previewGlowVars = {
    '--hero-goal-rgb': `var(${resolveGoalColorVar(previewGoal.color)})`,
  };
  const previewCalories =
    calorieTargetCalories != null &&
    Number.isFinite(Number(calorieTargetCalories))
      ? units.energy.value(Math.round(Number(calorieTargetCalories)))
      : '—';

  const handleResetAllTips = () => {
    seenHintFields.forEach((field) => {
      onFieldChange?.(field, false);
    });
  };

  const handleResetCardHints = () => {
    if (!anyCardHintSeen) {
      return;
    }
    onFieldChange?.('cardHintsSeen', {});
  };

  return (
    <div className="space-y-6">
      <div>
        <SettingLabel>Live preview</SettingLabel>
        <div
          className="relative overflow-hidden rounded-2xl border border-border bg-surface shadow-lg"
          style={previewGlowVars}
        >
          <HeroGlow />

          <div className="relative z-10 grid grid-cols-2 items-center gap-3 px-4 pt-4 pb-3 text-foreground">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                Today&apos;s goal
              </p>
              <p className="mt-0.5 flex items-baseline gap-1 tabular-nums">
                <span className="text-2xl font-black leading-none">
                  {previewCalories}
                </span>
                <span className="text-xs font-bold opacity-85">
                  {units.energy.unit}
                </span>
              </p>
            </div>
            <HeroActionTile
              variant="straddle"
              model={heroModels.pill}
              onPress={() => onOpenSlotPicker?.(HERO_SLOTS.PILL)}
              ariaLabel={`Edit top tile: ${metricLabel(OPTION_BY_KEY[heroSlots.pill]?.label, units.energy) ?? heroModels.pill.shortLabel}`}
              className={PREVIEW_SLOT_OUTLINE_CLASS}
            />
          </div>

          <div className="relative z-10 grid grid-cols-2 gap-3 px-4 pb-4">
            <HeroActionTile
              variant="straddle"
              model={heroModels.left}
              onPress={() => onOpenSlotPicker?.(HERO_SLOTS.LEFT)}
              ariaLabel={`Edit left tile: ${metricLabel(OPTION_BY_KEY[heroSlots.left]?.label, units.energy) ?? heroModels.left.shortLabel}`}
              className={PREVIEW_SLOT_OUTLINE_CLASS}
            />
            <HeroActionTile
              variant="straddle"
              model={heroModels.right}
              onPress={() => onOpenSlotPicker?.(HERO_SLOTS.RIGHT)}
              ariaLabel={`Edit right tile: ${metricLabel(OPTION_BY_KEY[heroSlots.right]?.label, units.energy) ?? heroModels.right.shortLabel}`}
              className={PREVIEW_SLOT_OUTLINE_CLASS}
            />
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">
          Tap anything with a dashed outline to change it.
        </p>
      </div>

      <div>
        <SettingLabel>Currently showing</SettingLabel>
        <div className="space-y-2">
          {HERO_SLOT_META.map(({ slot, label, hint }) => {
            const metricKey = heroSlots[slot];
            const option = OPTION_BY_KEY[metricKey] ?? HERO_ACTION_OPTIONS[0];
            const MetricIcon =
              HERO_ACTION_ICONS_BY_KEY[
                HERO_ACTION_ICON_KEY_BY_METRIC[metricKey]
              ];
            return (
              <button
                key={slot}
                type="button"
                onClick={() => onOpenSlotPicker?.(slot)}
                aria-label={`${label}: ${metricLabel(option.label, units.energy)}`}
                className="group flex min-h-14 w-full items-center gap-3 rounded-xl border border-border bg-surface-highlight/40 px-3 py-2.5 text-left shadow-sm transition-all pressable-card focus-ring md:hover:border-muted/50 md:hover:bg-surface-highlight/70"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-blue/10 ring-1 ring-accent-blue/20 transition-transform duration-200 group-active:scale-90 md:group-hover:scale-105">
                  {MetricIcon && (
                    <MetricIcon
                      size={19}
                      aria-hidden="true"
                      className="shrink-0 text-accent-blue"
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-tight text-foreground">
                    {label}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted">
                    {hint}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-sm font-medium text-accent-blue">
                  <span>{metricLabel(option.label, units.energy)}</span>
                  <ChevronRight
                    size={18}
                    aria-hidden="true"
                    className="shrink-0 text-muted transition-transform group-active:translate-x-0.5 md:group-hover:translate-x-0.5"
                  />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <SettingLabel>Goal card</SettingLabel>
        <div className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface-highlight/40 px-3 py-2.5 shadow-sm">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-blue/10 ring-1 ring-accent-blue/20">
            <PhaseIcon
              size={19}
              aria-hidden="true"
              className="text-accent-blue"
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium leading-tight text-foreground">
              Start a phase prompt
            </span>
            <span className="mt-0.5 block text-xs text-muted">
              Shown under your goal when no phase is active
            </span>
          </span>
          <BinarySwitch
            checked={phasePromptEnabled}
            onClick={() =>
              onFieldChange?.('homePhasePromptEnabled', !phasePromptEnabled)
            }
            ariaLabel="Start a phase prompt"
          />
        </div>
      </div>

      <HomeSectionOrderSection
        homeSectionOrder={userData?.homeSectionOrder}
        onFieldChange={onFieldChange}
      />

      <div>
        <SettingLabel>Confirmations</SettingLabel>
        <div className="space-y-2">
          <div className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface-highlight/40 px-3 py-2.5 shadow-sm">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-blue/10 ring-1 ring-accent-blue/20">
              <MapIcon
                size={19}
                aria-hidden="true"
                className="text-accent-blue"
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium leading-tight text-foreground">
                Confirm calorie target switch
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                Ask what changes before switching targets in Calorie Map
              </span>
            </span>
            <BinarySwitch
              checked={confirmTargetSwitch}
              onClick={() =>
                onFieldChange?.(
                  'confirmCalorieTargetSwitch',
                  !confirmTargetSwitch
                )
              }
              ariaLabel="Confirm calorie target switch"
            />
          </div>
          <div className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface-highlight/40 px-3 py-2.5 shadow-sm">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-purple/10 ring-1 ring-accent-purple/20">
              <BodyFatIcon
                size={19}
                aria-hidden="true"
                className="text-accent-purple"
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium leading-tight text-foreground">
                Body fat accuracy warning
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                Show how rough readings are before turning tracking on
              </span>
            </span>
            <BinarySwitch
              checked={warnBodyFat}
              onClick={() =>
                onFieldChange?.('confirmBodyFatTracking', !warnBodyFat)
              }
              ariaLabel="Body fat accuracy warning"
            />
          </div>
        </div>
      </div>

      <div>
        <SettingLabel>Tips</SettingLabel>
        <div className="space-y-2">
          <button
            type="button"
            disabled={!anyTipSeen}
            onClick={handleResetAllTips}
            aria-label="Show all tips again"
            className={`group flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left shadow-sm transition-all focus-ring ${
              anyTipSeen
                ? 'border-border bg-surface-highlight/40 text-foreground pressable-card md:hover:border-muted/50 md:hover:bg-surface-highlight/70'
                : 'cursor-not-allowed border-border/60 bg-surface-highlight/25 text-muted'
            }`}
          >
            <span className="flex min-w-0 items-center gap-3">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 transition-transform duration-200 ${
                  anyTipSeen
                    ? 'bg-accent-amber/10 ring-accent-amber/25 text-accent-amber group-active:scale-90 md:group-hover:scale-105'
                    : 'bg-surface-highlight/60 ring-border text-muted'
                }`}
              >
                <Lightbulb size={19} aria-hidden="true" className="shrink-0" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium leading-tight">
                  Tips
                </span>
                <span className="mt-0.5 block text-xs text-muted">
                  Swipe, macro and pin tips
                </span>
              </span>
            </span>
            <span
              className={`shrink-0 text-xs font-semibold ${
                anyTipSeen ? 'text-accent-blue' : 'text-muted'
              }`}
            >
              {anyTipSeen ? 'Show all again' : 'All pending'}
            </span>
          </button>

          <button
            type="button"
            disabled={!anyCardHintSeen}
            onClick={handleResetCardHints}
            aria-label="Show all card hints again"
            className={`group flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left shadow-sm transition-all focus-ring ${
              anyCardHintSeen
                ? 'border-border bg-surface-highlight/40 text-foreground pressable-card md:hover:border-muted/50 md:hover:bg-surface-highlight/70'
                : 'cursor-not-allowed border-border/60 bg-surface-highlight/25 text-muted'
            }`}
          >
            <span className="flex min-w-0 items-center gap-3">
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 transition-transform duration-200 ${
                  anyCardHintSeen
                    ? 'bg-accent-amber/10 ring-accent-amber/25 text-accent-amber group-active:scale-90 md:group-hover:scale-105'
                    : 'bg-surface-highlight/60 ring-border text-muted'
                }`}
              >
                <MousePointerClick
                  size={19}
                  aria-hidden="true"
                  className="shrink-0"
                />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium leading-tight">
                  Card hints
                </span>
                <span className="mt-0.5 block text-xs text-muted">
                  Home, Activity, Insights and Logbook cards
                </span>
              </span>
            </span>
            <span
              className={`shrink-0 text-xs font-semibold ${
                anyCardHintSeen ? 'text-accent-blue' : 'text-muted'
              }`}
            >
              {anyCardHintSeen ? 'Show all again' : 'All pending'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

const MetricChoiceCard = ({
  icon: Icon,
  label,
  description,
  active,
  unavailable,
  unavailableReason,
  statusBadge,
  showSwapIcon = false,
  onClick,
}: MetricChoiceCardProps) => (
  <button
    type="button"
    aria-pressed={active}
    disabled={unavailable}
    title={unavailable ? unavailableReason : undefined}
    onClick={onClick}
    className={`flex w-full items-center justify-between gap-3 rounded-xl border-2 px-3 py-2.5 text-left transition-colors focus-ring ${
      active
        ? 'bg-primary border-primary text-primary-foreground md:hover:brightness-110'
        : unavailable
          ? 'cursor-not-allowed border-border/60 bg-surface-highlight/30 text-muted opacity-55'
          : 'border-border bg-surface-highlight/60 text-foreground md:hover:border-muted/50 md:hover:bg-surface-highlight'
    }`}
  >
    <span className="flex min-w-0 items-center gap-3">
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ${
          active
            ? 'bg-primary-foreground/15 ring-primary-foreground/25 text-primary-foreground'
            : unavailable
              ? 'bg-surface-highlight/50 ring-border/60 text-muted'
              : 'bg-accent-blue/10 ring-accent-blue/20 text-accent-blue'
        }`}
      >
        {Icon && <Icon size={18} aria-hidden="true" className="shrink-0" />}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold leading-tight">
          {label}
        </span>
        <span
          className={`mt-0.5 block text-xs leading-snug ${
            active ? 'text-primary-foreground/85' : 'text-muted'
          }`}
        >
          {description}
        </span>
      </span>
    </span>

    {!active && statusBadge ? (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-muted">
        {showSwapIcon && (
          <ArrowLeftRight size={11} aria-hidden="true" className="shrink-0" />
        )}
        <span>{statusBadge}</span>
      </span>
    ) : null}
  </button>
);

export const HeroMetricPickerPage = ({
  activeSlot,
  userData,
  bodyFatTrackingEnabled,
  onSelectSlot,
  onFieldChange,
}: HeroMetricPickerPageProps) => {
  const availability = {
    ...getHeroAvailability(userData),
    bodyFatTrackingEnabled: bodyFatTrackingEnabled !== false,
  };
  const heroSlots = readHeroSlots(userData, availability);
  const activeSlotIndex = Math.max(
    0,
    HERO_SLOT_META.findIndex((item) => item.slot === activeSlot)
  );
  const activeSlotMeta = HERO_SLOT_META[activeSlotIndex] ?? HERO_SLOT_META[0];
  const groups = getHeroOptionGroupsForSlot(activeSlot);
  const { energy } = useUnits();

  return (
    <div className="space-y-6">
      <div>
        {/* Animated 3-way sliding pill toggle (same architecture as FoodSearchModal / WeightTrackerModal) */}
        <div
          role="group"
          aria-label="Home slot"
          className="relative flex items-center rounded-lg border border-border bg-surface-highlight p-1"
        >
          <div
            aria-hidden="true"
            className="absolute inset-y-1 left-1 rounded-md bg-accent-blue shadow-md"
            style={{
              width: 'calc((100% - var(--spacing) * 2) / 3)',
              transform: `translateX(${activeSlotIndex * 100}%)`,
              transition:
                'transform 0.28s cubic-bezier(0.32, 0.72, 0, 1), background-color 0.28s ease-out',
            }}
          />
          {HERO_SLOT_META.map(({ slot, label }) => {
            const isSelected = activeSlot === slot;
            return (
              <button
                key={slot}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectSlot?.(slot)}
                className={`relative z-10 flex flex-1 items-center justify-center rounded-md px-3 py-2 text-sm font-medium transition-colors focus-ring ${
                  isSelected
                    ? 'text-primary-foreground'
                    : 'text-muted md:hover:text-foreground'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <p className="mt-2 text-xs text-muted">
          {activeSlotMeta.hint} Picking a metric used elsewhere swaps the two.
        </p>
      </div>

      {groups.map((group) => (
        <div key={group.id}>
          <SettingLabel>{group.label}</SettingLabel>
          <div role="group" aria-label={group.label} className="space-y-2">
            {group.options.map(({ key, label, description }) => {
              const Icon =
                HERO_ACTION_ICONS_BY_KEY[HERO_ACTION_ICON_KEY_BY_METRIC[key]];
              const active = heroSlots[activeSlot] === key;
              const unavailable = !isHeroMetricAvailable(key, availability);
              const usedBy = active
                ? null
                : HERO_SLOT_META.find((other) => heroSlots[other.slot] === key);

              const statusBadge = unavailable
                ? 'Tracking off'
                : usedBy
                  ? `In ${usedBy.label.toLowerCase()}`
                  : null;

              return (
                <MetricChoiceCard
                  key={`${activeSlot}:${key}`}
                  icon={Icon}
                  label={metricLabel(label, energy)}
                  description={description}
                  active={active}
                  unavailable={unavailable}
                  unavailableReason={UNAVAILABLE_REASON_BY_METRIC[key]}
                  statusBadge={statusBadge}
                  showSwapIcon={Boolean(usedBy && !unavailable)}
                  onClick={() =>
                    onFieldChange?.(HERO_SLOT_FIELDS[activeSlot], key)
                  }
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};
