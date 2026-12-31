import { memo, useCallback, useMemo } from 'react';
import { ChevronRight, Map as MapIcon, Plus } from 'lucide-react';
import {
  CardioIcon,
  TrainingIcon,
} from '../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import {
  goals as baseGoals,
  getGoalMeta,
} from '../../../constants/goals/goals.ts';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { useTodayEnergy } from '../../../hooks/useTodayEnergy.ts';
import { findCurrentPhase } from '../../../utils/phases/phaseProgress.ts';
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
import { normalizeDismissedGoalNudge } from '../../../utils/calculations/goalPlanCard.ts';
import type { BodyFatEntry, WeightEntry } from '../../../types/measurements.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  TrainingSession,
  TrainingTypeCatalog,
} from '../../../types/sessions.ts';
import type { HomeSectionKey, UserData } from '../../../types/userData.ts';
import type { ActiveTargetCue } from '../../../utils/calculations/calorieTargetPresentation.ts';

type GoalCardProps = GoalPlanCardProps;

interface HomeScreenProps extends Pick<
  GoalCardProps,
  | 'selectedGoal'
  | 'onGoalClick'
  | 'onOpenGoalInfo'
  | 'onOpenActivePhase'
  | 'onStartPhase'
  | 'onDismissPhasePrompt'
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
  totalCardioBurn?: number;
  weightEntries?: WeightEntry[];
  bodyFatEntries?: BodyFatEntry[];
  onOpenTodayBreakdown?: () => void;
  onOpenGoalBreakdown?: () => void;
  onOpenCalorieMap?: () => void;
  calorieTarget?: GoalCardProps['calorieTarget'];
  calorieTargetCalories?: number | null;
  healthSyncConnected?: boolean | null;
  activeTargetCue?: ActiveTargetCue | null;
  /** What tapping each hero metric opens, by metric key. */
  heroActionOpeners?: Record<string, () => void>;
}

// Pure date-key validator (module scope — the component body used to rebuild
// this closure on every render).
// Memoized: the orchestrator's local state churn (modal opens, drafts,
// pickers) re-renders its whole tree; the carousel screens receive stable
// props, so React.memo keeps unrelated screens from reconciling each time.
export const HomeScreen = memo(function HomeScreen({
  userData,
  goals,
  selectedGoal,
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
  totalCardioBurn,
  weightEntries,
  bodyFatEntries,
  onOpenTodayBreakdown,
  onOpenGoalBreakdown,
  onOpenCalorieMap,
  calorieTarget,
  calorieTargetCalories,
  healthSyncConnected = null,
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
      heartRateProfile: state.heartRateProfile,
      phasePlans: state.phasePlans,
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
  // The same phase the card's tap target (`openActivePhaseFromHome`) opens.
  const phase = findCurrentPhase(store.phasePlans, todayDateKey);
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
  const resolvedTodayTrainingSessions = useMemo(
    () =>
      resolvedTrainingSessions.filter(
        (session) => normalizeDateKey(session?.date) === todayDateKey
      ),
    [resolvedTrainingSessions, todayDateKey]
  );
  const todayTrainingCount = resolvedTodayTrainingSessions.length;
  const todayCardioCount = resolvedCardioSessions.length;

  const {
    stepInput: todayStepInput,
    nutritionTotals: todayNutritionTotals,
    tdee: todayTdee,
  } = useTodayEnergy({
    userData: resolvedUserData,
    todayDateKey,
    isTrainingDay: todayTrainingCount > 0,
    selectedGoal,
    healthSyncConnected,
    cardioTypes: resolvedCardioTypes,
    trainingTypes: resolvedTrainingTypes,
  });

  // Calories in: the hero pill reads this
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
      phase,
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
    phase,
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
    phase,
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
                    Choose & compare daily targets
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
      />

      {homeSectionOrder.map(renderHomeSection)}
    </div>
  );
});
