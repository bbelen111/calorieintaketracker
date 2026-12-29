import { memo, useCallback, useMemo } from 'react';
import { ChevronRight, Map as MapIcon, Plus } from 'lucide-react';
import {
  CardioIcon,
  NeatIcon,
  StepsIcon,
  TrainingIcon,
} from '../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import {
  goals as baseGoals,
  getGoalMeta,
} from '../../../constants/goals/goals.ts';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { useFirstFit } from '../../../hooks/useFirstFit.ts';
import {
  buildDisplayTefContext,
  calculateTrainingSessionCalories,
} from '../../../utils/calculations/calculations.ts';
import {
  STEP_SOURCES,
  resolveStepInputForDate,
} from '../../../utils/calculations/steps.ts';
import { getNutritionTotalsForDate } from '../../../utils/phases/phases.ts';
import {
  resolveCardioSessionEpoc,
  resolveTrainingSessionEpoc,
} from '../../../utils/calculations/epoc.ts';
import { sortWeightEntries } from '../../../utils/measurements/weight.ts';
import {
  getTodayDateKey,
  normalizeDateKey,
} from '../../../utils/data/dateKeys.ts';
import {
  sortBodyFatEntries,
  formatBodyFat,
} from '../../../utils/measurements/bodyFat.ts';
import {
  formatPanelDate,
  getOldDataWarning,
} from '../../../utils/visuals/trackerHelpers.tsx';
import {
  GoalPlanProgressSection,
  GoalTodayCard,
  useGoalPlanCardState,
} from '../common/GoalPlanCard.tsx';
import type { GoalPlanCardProps } from '../common/GoalPlanCard.tsx';
import {
  HOME_SECTION_KEYS,
  normalizeHomeSectionOrder,
} from '../../../constants/appearance/homeSections.ts';
import { normalizeOnTargetTolerance } from '../../../constants/goals/onTarget.ts';
import { HeroActionTile } from '../common/HeroActionTile.tsx';
import {
  getHeroAvailability,
  readHeroSlots,
} from '../../../constants/appearance/heroAction.ts';
import { buildHeroActionModel } from '../../../utils/calculations/heroActionMetrics.ts';
import {
  clampCustomTdeeModifierPercent,
  formatCustomTdeeModifierPercent,
} from '../../../utils/calculations/customTdeeModifier.ts';
import { normalizeDismissedGoalNudge } from '../../../utils/calculations/goalPlanCard.ts';
import type { MouseEvent, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { BodyFatEntry, WeightEntry } from '../../../types/measurements.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  TrainingSession,
  TrainingTypeCatalog,
} from '../../../types/sessions.ts';
import type { HomeSectionKey, UserData } from '../../../types/userData.ts';
import type { UnitFormatter } from '../../../utils/units/unitFormatter.ts';
import type { ActiveTargetCue } from '../../../utils/calculations/calorieTargetPresentation.ts';
import type { EatingTargetResolution } from '../../../utils/calculations/steps.ts';

type GoalCardProps = GoalPlanCardProps;
type ActivityHub = 'steps' | 'workout' | 'cardio';
type SegmentMode = 'full' | 'values' | 'icons';

interface ActivityBurnHeaderProps {
  /** `null` without a TDEE to compare with. */
  burnPercent: number | null;
  todayTdee: number;
  customTdeeModifierPercent: number;
  totalEpoc: number;
  activeBurnTotal: number;
  energyUnit: string;
  formatEnergyValue: UnitFormatter['energy']['value'];
  onOpenTodayBreakdown?: (event: MouseEvent<HTMLButtonElement>) => void;
}

interface BurnSegment {
  key: string;
  label: string;
  kcal: number;
  exact: number;
  colorClass: string;
  textClass: string;
  hoverBgClass: string | null;
  /** `null` for NEAT, which opens its own editor instead of a hub. */
  hub: ActivityHub | null;
  ariaLabel: string;
  icon: LucideIcon;
}

interface BurnSegmentItem extends BurnSegment {
  isNeat: boolean;
  isClickable: boolean;
  accentTextClass: string;
  valueText: ReactNode;
}

interface ActivityBurnSegmentsProps {
  segments: BurnSegmentItem[];
  onOpenDailyActivityOverride?: () => void;
  onOpenActivityHub?: (hub: ActivityHub) => void;
}

interface HomeScreenProps
  extends
    Pick<
      GoalCardProps,
      | 'selectedGoal'
      | 'isGoalLocked'
      | 'onGoalClick'
      | 'onOpenGoalInfo'
      | 'onOpenActivePhase'
      | 'onStartPhase'
      | 'onDismissPhasePrompt'
    >,
    Pick<
      ActivityBurnSegmentsProps,
      'onOpenDailyActivityOverride' | 'onOpenActivityHub'
    > {
  userData?: UserData;
  goals?: typeof baseGoals;
  bodyFatTrackingEnabled?: boolean;
  onTrainingDayClick?: () => void;
  trainingCalories?: number;
  trainingSessions?: TrainingSession[];
  trainingTypes?: TrainingTypeCatalog;
  cardioTypes?: CardioTypeCatalog;
  onAddCardioClick?: () => void;
  cardioSessions?: CardioSession[];
  calculateCardioCalories: (session: CardioSession) => number;
  totalCardioBurn?: number;
  weightEntries?: WeightEntry[];
  bodyFatEntries?: BodyFatEntry[];
  onOpenTodayBreakdown?: () => void;
  onOpenGoalBreakdown?: () => void;
  onOpenCalorieMap?: () => void;
  calorieTarget?: GoalCardProps['calorieTarget'];
  calorieTargetCalories?: number | null;
  healthSyncConnected?: boolean | null;
  activeTargetResolution?: EatingTargetResolution | null;
  activeTargetCue?: ActiveTargetCue | null;
  /** What tapping each hero metric opens, by metric key. */
  heroActionOpeners?: Record<string, () => void>;
}

const BURN_HEADER_MODES = ['full', 'short'];

/**
 * Compact single-line Activity Burn header. Merges any custom TDEE modifier
 * into the single breakdown pill and adapts the inline EPOC tag (`+83 EPOC`
 * -> `+83`) via `useFirstFit` so narrow phones and larger text sizes never
 * wrap or crowd the total.
 */
const ActivityBurnHeader = ({
  burnPercent,
  todayTdee,
  customTdeeModifierPercent,
  totalEpoc,
  activeBurnTotal,
  energyUnit,
  formatEnergyValue,
  onOpenTodayBreakdown,
}: ActivityBurnHeaderProps) => {
  const totalText = formatEnergyValue(activeBurnTotal);
  const tdeeText = formatEnergyValue(todayTdee);
  const epocText = totalEpoc > 0 ? formatEnergyValue(totalEpoc) : '';
  const modText =
    customTdeeModifierPercent !== 0
      ? formatCustomTdeeModifierPercent(customTdeeModifierPercent)
      : '';
  const pillMainText = burnPercent != null ? `~${burnPercent}% TDEE` : '—';
  const pillTitle =
    burnPercent != null
      ? `~${burnPercent}% of daily TDEE · ${tdeeText} ${energyUnit}`
      : undefined;
  const measureKey = `${pillMainText}|${modText}|${totalText}|${epocText}|${energyUnit}`;
  const { frameRef, probeRef, firstFit } = useFirstFit(measureKey);
  const epocMode =
    totalEpoc > 0 ? (BURN_HEADER_MODES[firstFit] ?? 'short') : 'off';

  const renderRow = (mode: string, interactive: boolean) => {
    const pillClass = `inline-flex shrink-0 items-center gap-0.5 rounded-full border border-accent-blue/20 bg-accent-blue/10 px-1.5 py-0.5 text-[10px] font-medium leading-tight text-accent-blue tabular-nums ${
      interactive
        ? 'transition-all pressable-inline focus-ring md:hover:bg-accent-blue/20'
        : ''
    }`;
    const pillInner = (
      <>
        <span>{pillMainText}</span>
        {modText && (
          <>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <span className="font-semibold text-accent-amber">{modText}</span>
          </>
        )}
        <ChevronRight size={10} className="shrink-0" aria-hidden="true" />
      </>
    );

    return (
      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
        <div className="flex min-w-0 items-center gap-1.5">
          {interactive ? (
            <h2 className="shrink-0 text-[14px] font-bold leading-none text-foreground">
              Activity Burn
            </h2>
          ) : (
            <span className="shrink-0 text-[14px] font-bold leading-none text-foreground">
              Activity Burn
            </span>
          )}
          {interactive ? (
            <button
              type="button"
              onClick={onOpenTodayBreakdown}
              className={pillClass}
              title={pillTitle}
              aria-label="Open today's calorie breakdown"
            >
              {pillInner}
            </button>
          ) : (
            <span className={pillClass}>{pillInner}</span>
          )}
        </div>
        <div className="flex shrink-0 items-baseline gap-1 tabular-nums">
          {totalEpoc > 0 && (
            <span
              data-testid={interactive ? 'activity-burn-epoc' : undefined}
              aria-label={
                interactive ? `+${epocText} ${energyUnit} EPOC` : undefined
              }
              className="whitespace-nowrap text-[10px] font-semibold text-accent-teal"
            >
              {mode === 'full' ? `+${epocText} EPOC` : `+${epocText}`}
            </span>
          )}
          <span
            data-testid={interactive ? 'activity-burn-total' : undefined}
            className="text-lg font-bold leading-none text-foreground tabular-nums md:text-xl"
          >
            {totalText}
            <span className="ml-0.5 text-[11px] font-medium text-muted">
              {energyUnit}
            </span>
          </span>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={frameRef}
      data-testid="activity-burn-header"
      data-epoc-layout={epocMode}
      className="relative"
    >
      {totalEpoc > 0 && (
        <div
          ref={probeRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden whitespace-nowrap"
        >
          <div className="w-max">{renderRow('full', false)}</div>
        </div>
      )}
      {renderRow(epocMode, true)}
    </div>
  );
};

const BURN_SEGMENT_MODES: SegmentMode[] = ['full', 'values', 'icons'];
const BURN_SEGMENT_CANDIDATES: SegmentMode[] = ['full', 'values'];

/**
 * Single-line activity burn legend that progressively sheds labels, then
 * calorie numbers, when the row would otherwise wrap or overflow. Wider
 * layouts use a coloured dot as the bar-segment key; the smallest layout
 * swaps the dot (and values) for the segment icon + chevron only.
 */
const ActivityBurnSegments = ({
  segments,
  onOpenDailyActivityOverride,
  onOpenActivityHub,
}: ActivityBurnSegmentsProps) => {
  const measureKey = segments
    .map(
      (segment) =>
        `${segment.key}:${segment.valueText}:${segment.isClickable ? 1 : 0}`
    )
    .join('|');
  const { frameRef, probeRef, firstFit } = useFirstFit(measureKey);

  if (segments.length === 0) {
    return null;
  }

  const activeMode = BURN_SEGMENT_MODES[firstFit] ?? 'icons';

  const renderItem = (
    segment: BurnSegmentItem,
    mode: SegmentMode,
    interactive: boolean
  ) => {
    const SegIcon = segment.icon;
    const showIcon = mode === 'icons';
    const showValue = mode !== 'icons';
    const showLabel = mode === 'full';
    const inner = (
      <>
        {showIcon ? (
          <SegIcon
            className={`${segment.accentTextClass} shrink-0`}
            size={13}
            aria-hidden="true"
          />
        ) : (
          <span
            data-testid="activity-burn-segment-dot"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${segment.colorClass}`}
            aria-hidden="true"
          />
        )}
        {showValue && (
          <span className="min-w-0">
            {showLabel && (
              <>
                <span className="text-muted">{segment.label}</span>{' '}
              </>
            )}
            <span
              className={`font-semibold tabular-nums ${segment.accentTextClass}`}
            >
              {segment.valueText}
            </span>
          </span>
        )}
        {segment.isClickable && (
          <ChevronRight
            size={11}
            className="shrink-0 -ml-1 text-muted/60"
            aria-hidden="true"
          />
        )}
      </>
    );

    const { hub } = segment;
    if (interactive && segment.isClickable) {
      return (
        <button
          key={segment.key}
          type="button"
          onClick={() =>
            hub ? onOpenActivityHub?.(hub) : onOpenDailyActivityOverride?.()
          }
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-0.5 py-0.5 pressable-inline focus-ring ${segment.accentTextClass} ${segment.hoverBgClass}`}
          aria-label={segment.ariaLabel}
        >
          {inner}
        </button>
      );
    }

    return (
      <div
        key={`${mode}-${segment.key}`}
        className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-0.5 py-0.5"
      >
        {inner}
      </div>
    );
  };

  return (
    <div
      ref={frameRef}
      data-testid="activity-burn-segments"
      data-layout={activeMode}
      className="relative mt-2 text-xs"
    >
      {/* Candidate layouts at natural width, measured against container width. */}
      <div
        ref={probeRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden whitespace-nowrap"
      >
        {BURN_SEGMENT_CANDIDATES.map((mode) => (
          <div
            key={mode}
            className="flex w-max flex-nowrap items-center gap-x-1.5"
          >
            {segments.map((segment) => renderItem(segment, mode, false))}
          </div>
        ))}
      </div>
      <div
        data-testid="activity-burn-segments-row"
        className="flex flex-nowrap items-center justify-between gap-x-1.5"
      >
        {segments.map((segment) => renderItem(segment, activeMode, true))}
      </div>
    </div>
  );
};

// Pure date-key validator (module scope — the component body used to rebuild
// this closure on every render).
// Memoized: the orchestrator's local state churn (modal opens, drafts,
// pickers) re-renders its whole tree; the carousel screens receive stable
// props, so React.memo keeps unrelated screens from reconciling each time.
export const HomeScreen = memo(function HomeScreen({
  userData,
  goals,
  selectedGoal,
  isGoalLocked,
  onGoalClick,
  onOpenGoalInfo,
  onOpenActivePhase,
  onStartPhase,
  onDismissPhasePrompt,
  bodyFatTrackingEnabled,
  onTrainingDayClick,
  trainingCalories,
  trainingSessions,
  trainingTypes,
  cardioTypes,
  onAddCardioClick,
  cardioSessions,
  calculateCardioCalories,
  totalCardioBurn,
  weightEntries,
  bodyFatEntries,
  onOpenDailyActivityOverride,
  onOpenTodayBreakdown,
  onOpenGoalBreakdown,
  onOpenCalorieMap,
  onOpenActivityHub,
  calorieTarget,
  calorieTargetCalories,
  healthSyncConnected = null,
  activeTargetResolution = null,
  activeTargetCue = null,
  heroActionOpeners,
}: HomeScreenProps) {
  const units = useUnits();
  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      trainingCalories: state.trainingCalories,
      trainingSessions: state.trainingSessions ?? [],
      trainingTypes: state.trainingTypes ?? {},
      cardioTypes: state.cardioTypes,
      totalCardioBurn: state.totalCardioBurn,
      cardioSessions: state.userData.cardioSessions ?? [],
      weightEntries: state.weightEntries ?? [],
      bodyFatEntries: state.bodyFatEntries ?? [],
      bmr: state.bmr,
      calculateTargetForGoal: state.calculateTargetForGoal,
      heartRateProfile: state.heartRateProfile,
      isGoalLockedByActivePhase: state.isGoalLockedByActivePhase,
      activePhaseId: state.activePhaseId,
      activePhase: state.activePhase,
      phases: state.phases,
      goalDurationDays: state.goalDurationDays,
      goalDailyBalanceTarget: state.goalDailyBalanceTarget,
      handleUserDataChange: state.handleUserDataChange,
      dismissGoalNudge: state.dismissGoalNudge,
      clearGoalNudgeDismissal: state.clearGoalNudgeDismissal,
    }),
    shallow
  );

  const resolvedUserData = userData ?? store.userData;
  const resolvedTrainingCalories = trainingCalories ?? store.trainingCalories;
  const resolvedTrainingSessions = trainingSessions ?? store.trainingSessions;
  const resolvedTrainingTypes = trainingTypes ?? store.trainingTypes;
  const resolvedCardioTypes = cardioTypes ?? store.cardioTypes;
  // Canonical local date key helper (midnight-turnover safe); see
  // utils/data/dateKeys.ts — no hand-rolled YYYY-MM-DD assembly here.
  const todayDateKey = getTodayDateKey();
  const resolvedCardioSessions = useMemo(
    () =>
      (cardioSessions ?? store.cardioSessions).filter(
        (session) => normalizeDateKey(session?.date) === todayDateKey
      ),
    [cardioSessions, store.cardioSessions, todayDateKey]
  );
  const resolvedTotalCardioBurn = totalCardioBurn ?? store.totalCardioBurn;
  const resolvedGoals = goals ?? baseGoals;
  const resolvedWeightEntries = weightEntries ?? store.weightEntries;
  const { handleUserDataChange, dismissGoalNudge, clearGoalNudgeDismissal } =
    store;
  const handleDismissPhasePrompt = useCallback(() => {
    if (typeof onDismissPhasePrompt === 'function') {
      onDismissPhasePrompt();
      return;
    }
    handleUserDataChange?.('homePhasePromptEnabled', false);
  }, [onDismissPhasePrompt, handleUserDataChange]);
  const handleDismissGoalNudge = useCallback<
    NonNullable<GoalCardProps['onDismissGoalNudge']>
  >(
    (kind) => {
      if (kind == null) {
        clearGoalNudgeDismissal?.();
        return;
      }
      dismissGoalNudge?.(kind);
    },
    [clearGoalNudgeDismissal, dismissGoalNudge]
  );
  // The goal card looks the active phase up the same way its tap target
  // (`openActivePhaseFromHome`) does, so the two always agree.
  const activePhaseView = useMemo(
    () =>
      (store.phases ?? []).find((phase) => phase?.status === 'active') ?? null,
    [store.phases]
  );
  const resolvedBodyFatEntries = bodyFatEntries ?? store.bodyFatEntries;
  const resolvedBodyFatTrackingEnabled =
    typeof bodyFatTrackingEnabled === 'boolean'
      ? bodyFatTrackingEnabled
      : resolvedUserData.bodyFatTrackingEnabled;

  const sortedWeightEntries = useMemo(
    () => sortWeightEntries(resolvedWeightEntries ?? []),
    [resolvedWeightEntries]
  );
  const weightLatest = useMemo(
    () =>
      sortedWeightEntries.length
        ? sortedWeightEntries[sortedWeightEntries.length - 1]
        : null,
    [sortedWeightEntries]
  );
  const currentWeight = units.bodyWeight.parts(
    weightLatest?.weight ?? resolvedUserData.weight
  )?.value;
  const weightDateLabel = weightLatest?.date
    ? formatPanelDate(weightLatest.date)
    : 'No entries yet';
  const weightOldDataWarning = weightLatest?.date
    ? getOldDataWarning(weightLatest.date)
    : null;

  const sortedBodyFatEntries = useMemo(
    () => sortBodyFatEntries(resolvedBodyFatEntries ?? []),
    [resolvedBodyFatEntries]
  );
  const bodyFatLatest = useMemo(
    () =>
      sortedBodyFatEntries.length
        ? sortedBodyFatEntries[sortedBodyFatEntries.length - 1]
        : null,
    [sortedBodyFatEntries]
  );
  const currentBodyFat = bodyFatLatest
    ? formatBodyFat(bodyFatLatest.bodyFat)
    : null;
  const bodyFatDateLabel = bodyFatLatest?.date
    ? formatPanelDate(bodyFatLatest.date)
    : 'No entries yet';
  const bodyFatOldDataWarning = bodyFatLatest?.date
    ? getOldDataWarning(bodyFatLatest.date)
    : null;
  // Today's training sessions and the per-session EPOC totals below are
  // memoized: they re-price every matching session's burn + EPOC estimate,
  // which used to run on every render (including orchestrator-driven
  // re-renders from unrelated modal/draft state).
  const resolvedTodayTrainingSessions = useMemo(
    () =>
      resolvedTrainingSessions.filter(
        (session) => normalizeDateKey(session?.date) === todayDateKey
      ),
    [resolvedTrainingSessions, todayDateKey]
  );
  const epocEnabled = resolvedUserData?.epocEnabled ?? true;
  const resolvedTrainingEpocTotal = useMemo(
    () =>
      epocEnabled
        ? resolvedTodayTrainingSessions.reduce((sum, session) => {
            const sessionCalories = calculateTrainingSessionCalories(
              session,
              resolvedUserData,
              resolvedTrainingTypes
            );
            const epoc = resolveTrainingSessionEpoc({
              session,
              exerciseCalories: sessionCalories,
              trainingType: resolvedTrainingTypes?.[session?.type],
              userData: resolvedUserData,
            });
            return sum + (Number(epoc?.totalCalories) || 0);
          }, 0)
        : 0,
    [
      epocEnabled,
      resolvedTodayTrainingSessions,
      resolvedTrainingTypes,
      resolvedUserData,
    ]
  );
  const resolvedCardioEpocTotal = useMemo(
    () =>
      epocEnabled
        ? resolvedCardioSessions.reduce((sum, session) => {
            const sessionCalories = calculateCardioCalories(session);
            const epoc = resolveCardioSessionEpoc({
              session,
              exerciseCalories: sessionCalories,
              cardioType: resolvedCardioTypes?.[session?.type],
              userData: resolvedUserData,
            });
            return sum + (Number(epoc?.totalCalories) || 0);
          }, 0)
        : 0,
    [
      calculateCardioCalories,
      epocEnabled,
      resolvedCardioSessions,
      resolvedCardioTypes,
      resolvedUserData,
    ]
  );
  const todayTrainingCount = resolvedTodayTrainingSessions.length;
  const todayCardioCount = resolvedCardioSessions.length;

  const todayStepInput = useMemo(
    () =>
      resolveStepInputForDate({
        dateKey: todayDateKey,
        todayKey: todayDateKey,
        userData: resolvedUserData,
        healthSyncConnected,
      }),
    [resolvedUserData, todayDateKey, healthSyncConnected]
  );
  const isInjectedSteps =
    todayStepInput.stepSource === STEP_SOURCES.CALORIE_TARGET;
  // Today's logged nutrition, computed once and shared by the TEF context below
  // and the hero's calorie pill, so the same day is never read twice.
  const todayNutritionTotals = useMemo(
    () =>
      getNutritionTotalsForDate(
        resolvedUserData?.nutritionData ?? {},
        todayDateKey
      ),
    [resolvedUserData, todayDateKey]
  );
  // Match the recorded daily snapshot / ledger: use this user's canonical TEF
  // mode (target for non-logging users) with the same goal-seeded refinement,
  // instead of passing no context (which silently drops TEF entirely and made
  // the hero disagree with the header, the snapshot and the ledger).
  const todayTefContext = useMemo(
    () =>
      buildDisplayTefContext(resolvedUserData, {
        nutritionTotals: todayNutritionTotals,
      }),
    [resolvedUserData, todayNutritionTotals]
  );
  // Memoized: this is the hero's goal-seeded TDEE (3 full breakdowns in
  // target-TEF mode plus AT/EPOC passes) — it used to run on every render,
  // including re-renders triggered by unrelated orchestrator state (modal
  // opens, drafts, pickers). Destructured store function so the memo can
  // depend on the stable callback itself instead of the whole store object
  // (whose identity changes whenever ANY selected field changes).
  const todayCustomTdeeModifierContext = useMemo(() => {
    const enabled = Boolean(resolvedUserData?.customTdeeModifierEnabled);
    const percent = enabled
      ? clampCustomTdeeModifierPercent(
          resolvedUserData?.customTdeeModifierPercent,
          0
        )
      : 0;
    return { enabled, percent };
  }, [
    resolvedUserData?.customTdeeModifierEnabled,
    resolvedUserData?.customTdeeModifierPercent,
  ]);
  const calculateTargetForGoal = store.calculateTargetForGoal;
  const calcDeps = useMemo(
    () => ({
      userData: resolvedUserData,
      bmr: store.bmr,
      cardioTypes: resolvedCardioTypes,
      trainingTypes: resolvedTrainingTypes,
      heartRateProfile: store.heartRateProfile,
      isGoalLockedByActivePhase: store.isGoalLockedByActivePhase,
      activePhaseId: store.activePhaseId,
    }),
    [
      resolvedUserData,
      store.bmr,
      resolvedCardioTypes,
      resolvedTrainingTypes,
      store.heartRateProfile,
      store.isGoalLockedByActivePhase,
      store.activePhaseId,
    ]
  );
  const todayBreakdown = useMemo(
    () =>
      calculateTargetForGoal(
        todayStepInput.steps,
        resolvedTodayTrainingSessions.length > 0,
        selectedGoal,
        {
          stepMetrics: todayStepInput.stepMetrics,
          tefContext: todayTefContext,
          customTdeeModifierContext: todayCustomTdeeModifierContext,
          dateKey: todayDateKey,
        }
      ).breakdown,
    // calcDeps carries reactive store state read inside calculateTargetForGoal via get().
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      calcDeps,
      calculateTargetForGoal,
      todayCustomTdeeModifierContext,
      todayStepInput,
      resolvedTodayTrainingSessions,
      selectedGoal,
      todayTefContext,
      todayDateKey,
      store.heartRateProfile,
    ]
  );
  const todayTdee = Math.round(Number(todayBreakdown?.total) || 0);
  const todayCustomTdeeModifierPercent =
    todayBreakdown?.customTdeeModifierEnabled
      ? Number(todayBreakdown?.customTdeeModifierPercent) || 0
      : 0;
  const todayStepCalories = Math.round(
    Number(todayBreakdown?.stepCalories) || 0
  );

  // Calories in, the mirror of the burn figure above: the hero pill reads this
  // against the goal and doubles as the add-meal action (a tap target, not a
  // read-only chip).
  const todayIntakeCalories = Math.round(
    Number(todayNutritionTotals?.calories) || 0
  );
  const resolvedCalorieTargetCalories =
    calorieTargetCalories ?? calorieTarget?.targetCalories;
  const todayCalorieTarget =
    resolvedCalorieTargetCalories != null &&
    Number.isFinite(Number(resolvedCalorieTargetCalories))
      ? Math.round(Number(resolvedCalorieTargetCalories))
      : null;

  // The hero's three configurable tile readouts (Settings -> Home & Tips):
  // the top tile beside goal calories and the two tiles underneath. They
  // default to calories, Weight and Body Fat; any tile can show any metric, and
  // no metric can sit in two slots (`readHeroSlots` settles every pick - Body
  // Fat and Resting HR step aside while their tracking is off). Models are pure
  // and memoized on today's inputs.
  const heroSlots = readHeroSlots(resolvedUserData, {
    ...getHeroAvailability(resolvedUserData),
    bodyFatTrackingEnabled: resolvedBodyFatTrackingEnabled !== false,
  });
  const heroExerciseBurn =
    (Number(resolvedTrainingCalories) || 0) +
    (Number(resolvedTotalCardioBurn) || 0);
  const heroRestingHr = store.heartRateProfile?.restingHr ?? null;
  const heroActivePhase = store.activePhase;
  const heroBalanceTarget = store.goalDailyBalanceTarget;
  const heroWeightReading = useMemo(
    () => ({
      display: currentWeight || null,
      dateLabel: weightDateLabel,
      warning: weightOldDataWarning?.text ?? null,
      warningSeverity: weightOldDataWarning?.severity ?? null,
    }),
    [currentWeight, weightDateLabel, weightOldDataWarning]
  );
  const heroBodyFatReading = useMemo(
    () => ({
      display: currentBodyFat || null,
      dateLabel: bodyFatDateLabel,
      warning: bodyFatOldDataWarning?.text ?? null,
      warningSeverity: bodyFatOldDataWarning?.severity ?? null,
    }),
    [currentBodyFat, bodyFatDateLabel, bodyFatOldDataWarning]
  );
  const heroModels = useMemo(() => {
    const inputs = {
      userData: resolvedUserData,
      todayKey: todayDateKey,
      calorieTarget: todayCalorieTarget,
      consumed: todayIntakeCalories,
      proteinGrams: todayNutritionTotals?.protein,
      steps: todayStepInput.trackedSteps,
      stepGoal: resolvedUserData?.stepGoal,
      tdee: todayTdee,
      goalDailyBalanceTarget: heroBalanceTarget,
      activePhase: heroActivePhase,
      restingHr: heroRestingHr,
      exerciseBurn: heroExerciseBurn,
      weight: heroWeightReading,
      bodyFat: heroBodyFatReading,
    };
    return {
      pill: buildHeroActionModel({ metric: heroSlots.pill, ...inputs }),
      left: buildHeroActionModel({ metric: heroSlots.left, ...inputs }),
      right: buildHeroActionModel({ metric: heroSlots.right, ...inputs }),
    };
  }, [
    heroActivePhase,
    heroBalanceTarget,
    heroBodyFatReading,
    heroExerciseBurn,
    heroRestingHr,
    heroSlots.left,
    heroSlots.pill,
    heroSlots.right,
    heroWeightReading,
    resolvedUserData,
    todayCalorieTarget,
    todayDateKey,
    todayIntakeCalories,
    todayNutritionTotals,
    todayStepInput.trackedSteps,
    todayTdee,
  ]);

  const todayNeatOverride =
    resolvedUserData?.dailyNeatOverrides?.[todayDateKey] ?? null;
  const hasTodayNeatOverride =
    todayNeatOverride != null &&
    Number.isFinite(Number(todayNeatOverride?.multiplier));
  const burnSegments: BurnSegment[] = [
    {
      key: 'steps',
      label: isInjectedSteps ? 'Steps (Est.)' : 'Steps',
      kcal: todayStepCalories,
      exact:
        Number(todayBreakdown?.stepDetails?.calories ?? todayStepCalories) || 0,
      colorClass: 'bg-accent-green',
      textClass: 'text-accent-green',
      hoverBgClass: 'md:hover:bg-accent-green/10',
      hub: 'steps',
      ariaLabel: 'Open Steps hub',
      icon: StepsIcon,
    },
    {
      key: 'training',
      label: 'Training',
      kcal: Math.round(Number(resolvedTrainingCalories) || 0),
      exact: Number(resolvedTrainingCalories) || 0,
      colorClass: 'bg-accent-blue',
      textClass: 'text-accent-blue',
      hoverBgClass: 'md:hover:bg-accent-blue/10',
      hub: 'workout',
      ariaLabel: 'Open Workout hub',
      icon: TrainingIcon,
    },
    {
      key: 'cardio',
      label: 'Cardio',
      kcal: Math.round(Number(resolvedTotalCardioBurn) || 0),
      exact: Number(resolvedTotalCardioBurn) || 0,
      colorClass: 'bg-accent-red',
      textClass: 'text-accent-red',
      hoverBgClass: 'md:hover:bg-accent-red/10',
      hub: 'cardio',
      ariaLabel: 'Open Cardio hub',
      icon: CardioIcon,
    },
    {
      key: 'neat',
      label: 'NEAT',
      kcal: Math.round(Number(todayBreakdown?.baseActivity) || 0),
      exact: Number(todayBreakdown?.baseActivity) || 0,
      colorClass: 'bg-accent-purple',
      textClass: 'text-accent-purple',
      hoverBgClass: null,
      hub: null,
      ariaLabel: "Adjust today's NEAT activity level",
      icon: NeatIcon,
    },
  ];
  const activeBurnTotal = burnSegments.reduce(
    (sum, segment) => sum + segment.kcal,
    0
  );
  const visibleBurnSegments = burnSegments.filter(
    (segment) => segment.kcal > 0
  );
  const visibleBurnSegmentItems = visibleBurnSegments.map((segment) => {
    const isNeat = segment.key === 'neat';
    const isClickable =
      isNeat ||
      (segment.hub != null && typeof onOpenActivityHub === 'function');
    const accentTextClass = isNeat
      ? hasTodayNeatOverride
        ? 'text-accent-green'
        : 'text-accent-purple'
      : segment.textClass;
    const hoverBgClass = isNeat
      ? hasTodayNeatOverride
        ? 'md:hover:bg-accent-green/10'
        : 'md:hover:bg-accent-purple/10'
      : (segment.hoverBgClass ?? '');
    return {
      ...segment,
      isNeat,
      isClickable,
      accentTextClass,
      hoverBgClass,
      valueText: units.energy.value(segment.exact),
    };
  });
  const totalEpoc =
    Math.round(Number(resolvedTrainingEpocTotal) || 0) +
    Math.round(Number(resolvedCardioEpocTotal) || 0);
  const burnPercent =
    todayTdee > 0 ? Math.round((activeBurnTotal / todayTdee) * 100) : null;

  const goalConfig = getGoalMeta(selectedGoal, resolvedGoals);
  const onTargetTolerance = normalizeOnTargetTolerance(
    resolvedUserData?.onTargetToleranceKcal
  );
  const dismissedGoalNudge = normalizeDismissedGoalNudge(
    resolvedUserData?.dismissedGoalNudge
  );
  const goalPlanState = useGoalPlanCardState({
    selectedGoal,
    goalConfig,
    goalDurationDays: store.goalDurationDays,
    activePhase: activePhaseView,
    balanceTarget: store.goalDailyBalanceTarget,
    calorieTarget,
    todayCalorieTarget,
    todayTdee,
    subtitleOverride: activeTargetCue?.homeSubtitle ?? null,
    weightEntries: resolvedWeightEntries,
    dailySnapshots: resolvedUserData?.dailySnapshots,
    onTargetTolerance,
    dismissedGoalNudge,
    onDismissGoalNudge: handleDismissGoalNudge,
  });
  const homeSectionOrder = useMemo(
    () => normalizeHomeSectionOrder(resolvedUserData?.homeSectionOrder),
    [resolvedUserData?.homeSectionOrder]
  );

  const renderHomeSection = (sectionKey: HomeSectionKey) => {
    switch (sectionKey) {
      case HOME_SECTION_KEYS.PROGRESS:
        return (
          <GoalPlanProgressSection
            key={sectionKey}
            selectedGoal={selectedGoal}
            goalConfig={goalConfig}
            activePhase={activePhaseView}
            model={goalPlanState.model}
            ledger={goalPlanState.ledger}
            units={goalPlanState.units}
            showPhasePrompt={resolvedUserData?.homePhasePromptEnabled !== false}
            onStartPhase={onStartPhase}
            onDismissPhasePrompt={handleDismissPhasePrompt}
            onOpenWeightTracker={heroActionOpeners?.weight}
            onOpenDayLedger={heroActionOpeners?.streak}
            onOpenActivePhase={onOpenActivePhase}
            dismissedGoalNudge={dismissedGoalNudge}
            onDismissGoalNudge={handleDismissGoalNudge}
            standalone
          />
        );

      case HOME_SECTION_KEYS.QUICK_START:
        return (
          <div
            key={sectionKey}
            data-testid="home-quick-start"
            className="grid grid-cols-2 gap-3"
          >
            <button
              type="button"
              onClick={onTrainingDayClick}
              className="group relative overflow-hidden flex flex-col justify-between gap-4 rounded-2xl border border-accent-blue/30 bg-surface bg-gradient-to-br from-accent-blue/12 via-surface to-surface p-5 text-left shadow-lg transition-all pressable-card focus-ring md:hover:border-accent-blue/55 md:hover:from-accent-blue/20 active:scale-[0.98]"
            >
              <div className="flex items-center justify-between gap-2">
                <TrainingIcon
                  size={24}
                  className="text-accent-blue shrink-0"
                  aria-hidden="true"
                />
                {todayTrainingCount > 0 ? (
                  <span className="rounded-full bg-accent-blue/15 border border-accent-blue/30 px-2 py-0.5 text-[11px] font-semibold text-accent-blue tabular-nums">
                    {todayTrainingCount} today
                  </span>
                ) : (
                  <Plus
                    size={16}
                    className="text-accent-blue/70 md:group-hover:text-accent-blue transition-colors shrink-0"
                    aria-hidden="true"
                  />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-base font-bold text-foreground leading-tight">
                  Start Workout
                </p>
                <p className="text-xs text-muted mt-1 truncate">
                  {todayTrainingCount > 0
                    ? resolvedTrainingCalories > 0
                      ? `${units.energy.value(Math.round(resolvedTrainingCalories))} ${units.energy.unit} burned`
                      : 'Log another session'
                    : 'Log strength session'}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onAddCardioClick}
              className="group relative overflow-hidden flex flex-col justify-between gap-4 rounded-2xl border border-accent-red/30 bg-surface bg-gradient-to-br from-accent-red/12 via-surface to-surface p-5 text-left shadow-lg transition-all pressable-card focus-ring md:hover:border-accent-red/55 md:hover:from-accent-red/20 active:scale-[0.98]"
            >
              <div className="flex items-center justify-between gap-2">
                <CardioIcon
                  size={24}
                  className="text-accent-red shrink-0"
                  aria-hidden="true"
                />
                {todayCardioCount > 0 ? (
                  <span className="rounded-full bg-accent-red/15 border border-accent-red/30 px-2 py-0.5 text-[11px] font-semibold text-accent-red tabular-nums">
                    {todayCardioCount} today
                  </span>
                ) : (
                  <Plus
                    size={16}
                    className="text-accent-red/70 md:group-hover:text-accent-red transition-colors shrink-0"
                    aria-hidden="true"
                  />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-base font-bold text-foreground leading-tight">
                  Start Cardio
                </p>
                <p className="text-xs text-muted mt-1 truncate">
                  {todayCardioCount > 0
                    ? resolvedTotalCardioBurn > 0
                      ? `${units.energy.value(Math.round(resolvedTotalCardioBurn))} ${units.energy.unit} burned`
                      : 'Log another session'
                    : 'Log cardio session'}
                </p>
              </div>
            </button>
          </div>
        );

      case HOME_SECTION_KEYS.CALORIE_MAP:
        return (
          <button
            key={sectionKey}
            type="button"
            data-testid="home-calorie-map"
            onClick={() => onOpenCalorieMap?.()}
            className="w-full bg-surface rounded-2xl p-7 border border-border shadow-lg text-left md:hover:border-accent-blue/40 transition-all pressable-card focus-ring"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <MapIcon
                  className="text-accent-blue shrink-0"
                  size={24}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-foreground leading-tight">
                    Calorie Map
                  </h2>
                  <p className="text-muted text-[0.8125rem] mt-0.5 truncate">
                    {activeTargetCue?.shortText
                      ? `${activeTargetCue.shortText} · Compare step ranges & targets`
                      : 'Compare step ranges & goal targets'}
                  </p>
                </div>
              </div>

              <ChevronRight
                size={18}
                className="text-muted shrink-0"
                aria-hidden="true"
              />
            </div>
          </button>
        );

      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col gap-5 pb-10">
      <GoalTodayCard
        goalConfig={goalConfig}
        model={goalPlanState.model}
        isGoalState={goalPlanState.isGoalState}
        description={goalPlanState.description}
        calorieSummary={goalPlanState.calorieSummary}
        isGoalLocked={isGoalLocked}
        onGoalClick={onGoalClick}
        onOpenBreakdown={onOpenGoalBreakdown ?? onOpenTodayBreakdown}
        onOpenGoalInfo={onOpenGoalInfo}
        onOpenActivePhase={onOpenActivePhase}
        heroStyle={resolvedUserData?.homeHeroStyle}
        heroActionPill={
          <HeroActionTile
            variant="straddle"
            model={heroModels.pill}
            onPress={heroActionOpeners?.[heroSlots.pill]}
          />
        }
        straddlingTiles={
          <div className="grid grid-cols-2 gap-3">
            <HeroActionTile
              variant="straddle"
              model={heroModels.left}
              onPress={heroActionOpeners?.[heroSlots.left]}
            />
            <HeroActionTile
              variant="straddle"
              model={heroModels.right}
              onPress={heroActionOpeners?.[heroSlots.right]}
            />
          </div>
        }
        activityBurnSection={
          <div>
            <ActivityBurnHeader
              burnPercent={burnPercent}
              todayTdee={todayTdee}
              customTdeeModifierPercent={todayCustomTdeeModifierPercent}
              totalEpoc={totalEpoc}
              activeBurnTotal={activeBurnTotal}
              energyUnit={units.energy.unit}
              formatEnergyValue={units.energy.value}
              onOpenTodayBreakdown={onOpenTodayBreakdown}
            />

            <div className="mt-2 flex h-2 w-full gap-[2px] rounded-full overflow-hidden">
              {activeBurnTotal > 0 ? (
                visibleBurnSegments.map((segment) => {
                  const width = (segment.kcal / activeBurnTotal) * 100;
                  return (
                    <div
                      key={segment.key}
                      className={`${segment.colorClass} h-full min-w-[2px] rounded-full`}
                      style={{ width: `${width}%` }}
                    />
                  );
                })
              ) : (
                <div className="h-full w-full rounded-full bg-surface-highlight" />
              )}
            </div>

            <ActivityBurnSegments
              segments={visibleBurnSegmentItems}
              onOpenDailyActivityOverride={onOpenDailyActivityOverride}
              onOpenActivityHub={onOpenActivityHub}
            />
            {activeTargetResolution?.mode === 'planned' &&
              !isInjectedSteps &&
              activeTargetResolution.steps !== todayStepInput.trackedSteps && (
                <p className="mt-2 text-xs text-muted">
                  Activity Burn tracks your real synced steps.
                </p>
              )}
          </div>
        }
      />

      {homeSectionOrder.map(renderHomeSection)}
    </div>
  );
});
