import { useCallback, useMemo, useState } from 'react';
import { goals } from '../constants/goals/goals.ts';
import { isGoalKey } from '../constants/goals/goalDefinitions.ts';
import { HealthConnectStatus } from '../constants/health/healthSources.ts';
import {
  AVERAGE_STEP_WINDOWS,
  STEP_SOURCES,
  calculateStepAverages,
  normalizeCalorieTargetSelection,
  resolveClosestStepRange,
  resolveEatingTargetSteps,
  resolveStepInputForDate,
} from '../utils/calculations/steps.ts';
import { describeActiveTargetCue } from '../utils/calculations/calorieTargetPresentation.ts';
import {
  DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT,
  clampCustomTdeeModifierPercent,
} from '../utils/calculations/customTdeeModifier.ts';
import { resolveSnapshotBreakdownContexts } from '../utils/calculations/dailySnapshots.ts';
import { resolveDayCalorieTarget } from '../utils/calculations/dayLedgerPresentation.ts';
import { getTodayDateKey, normalizeDateKey } from '../utils/data/dateKeys.ts';
import { getNutritionTotalsForDate } from '../utils/food/nutritionTotals.ts';
import type { DateKey, DayType } from '../types/primitives.ts';
import type {
  CardioTypeCatalog,
  TrainingSession,
  TrainingTypeCatalog,
} from '../types/sessions.ts';
import type { NutritionData } from '../types/food.ts';
import type { StepEntry } from '../types/measurements.ts';
import type { GoalKey } from '../types/phases.ts';
import type {
  AdaptiveThermogenesisMode,
  StepSource,
} from '../types/snapshots.ts';
import type { BreakdownOverrides, EnergyMapActions } from '../types/store.ts';
import type { ModalControl } from '../types/ui.ts';
import type {
  AverageStepWindow,
  CalorieTargetType,
  UserData,
} from '../types/userData.ts';
import type {
  BreakdownOptions,
  TefContext,
} from '../utils/calculations/calculations.ts';
import type { HeartRateProfile } from '../utils/calculations/heartRate.ts';
import type { useHealthConnect } from './useHealthConnect.ts';

/** What the calorie breakdown sheet was opened for. */
export interface BreakdownRequest extends BreakdownOverrides {
  steps: BreakdownOptions['steps'];
  stepSource?: StepSource | 'estimate';
  stepSourceLabel?: string | null;
  isToday?: boolean;
  /** Set for a past day from the Daily Ledger. */
  dateKey?: DateKey;
}

/** A calorie target the user can pick, priced for today. */
export interface CalorieTargetOption {
  id: string | null;
  key: string | null;
  type: CalorieTargetType;
  label: string;
  /** A count, or a step range such as `10k-12k`. */
  steps: string | number | null;
  targetCalories: number;
  tdee: number | null;
  difference?: number;
  windowKey?: AverageStepWindow;
  dayCount?: number;
  badge?: string;
  badgeTone?: string;
}

type TargetDetails = ReturnType<EnergyMapActions['calculateTargetForGoal']>;

interface CalorieTargetAndBreakdownOptions extends Pick<
  EnergyMapActions,
  'calculateTargetForGoal' | 'setCalorieTargetSelection'
> {
  userData: UserData;
  bmr: number;
  cardioTypes: CardioTypeCatalog;
  trainingTypes: TrainingTypeCatalog;
  trainingSessions: TrainingSession[];
  stepEntries: StepEntry[];
  stepGoal: number;
  nutritionData: NutritionData;
  heartRateProfile: HeartRateProfile | null;
  isGoalSetByPhase: boolean;
  todayDateKey: DateKey;
  trackerSelectedDate: DateKey;
  selectedDay: DayType;
  selectedGoal: GoalKey;
  healthConnect:
    | (Pick<
        ReturnType<typeof useHealthConnect>,
        'status' | 'steps' | 'distanceMeters' | 'flightsClimbed' | 'lastSynced'
      > &
        Partial<Pick<ReturnType<typeof useHealthConnect>, 'isChecking'>>)
    | null;
  calorieBreakdownModal: ModalControl;
  goalModal: Pick<ModalControl, 'isOpen' | 'isClosing' | 'requestClose'>;
  openGoalModal: (initialGoalKey?: unknown) => void;
  setTempSelectedGoal: (goalKey: GoalKey) => void;
}

export const useCalorieTargetAndBreakdown = ({
  userData,
  bmr,
  cardioTypes,
  trainingTypes,
  trainingSessions,
  stepEntries,
  stepGoal,
  nutritionData,
  heartRateProfile,
  isGoalSetByPhase,
  todayDateKey,
  trackerSelectedDate,
  selectedDay,
  selectedGoal,
  healthConnect,
  calculateTargetForGoal,
  setCalorieTargetSelection,
  calorieBreakdownModal,
  goalModal,
  openGoalModal,
  setTempSelectedGoal,
}: CalorieTargetAndBreakdownOptions) => {
  const healthStatus = healthConnect?.status;
  const isHealthChecking = healthConnect?.isChecking ?? false;
  const healthSyncConnected = useMemo((): boolean | null => {
    if (healthStatus === HealthConnectStatus.CONNECTED) {
      return true;
    }
    // Not answered yet is unknown, never "not synced".
    if (
      !healthStatus ||
      isHealthChecking ||
      healthStatus === HealthConnectStatus.CONNECTING
    ) {
      return null;
    }
    return false;
  }, [healthStatus, isHealthChecking]);
  const healthSteps = healthConnect?.steps;
  const healthDistanceMeters = healthConnect?.distanceMeters;
  const healthFlightsClimbed = healthConnect?.flightsClimbed;
  const healthLastSynced = healthConnect?.lastSynced ?? null;

  const {
    isOpen: isBreakdownOpen,
    isClosing: isBreakdownClosing,
    open: openBreakdownSheet,
    requestClose: closeBreakdownSheet,
  } = calorieBreakdownModal;

  const {
    isOpen: isGoalOpen,
    isClosing: isGoalClosing,
    requestClose: closeGoalSheet,
  } = goalModal;

  const [breakdownRequestState, setBreakdownRequestState] =
    useState<BreakdownRequest | null>(null);
  const isBreakdownActive = isBreakdownOpen || isBreakdownClosing;
  const selectedBreakdownRequest = isBreakdownActive
    ? breakdownRequestState
    : null;

  const todayNutritionTotals = useMemo(
    () => getNutritionTotalsForDate(nutritionData, todayDateKey),
    [nutritionData, todayDateKey]
  );

  const useTargetModeForQuickEstimates =
    userData.smartTefQuickEstimatesTargetMode ?? true;
  const useTargetModeForLiveCard =
    useTargetModeForQuickEstimates &&
    (userData.smartTefLiveCardTargetMode ?? false);

  const quickEstimateTefContext = useMemo(
    (): TefContext =>
      useTargetModeForQuickEstimates
        ? { mode: 'target' }
        : {
            mode: 'dynamic',
            totals: todayNutritionTotals,
          },
    [todayNutritionTotals, useTargetModeForQuickEstimates]
  );

  const liveCardTefContext = useMemo(
    (): TefContext =>
      useTargetModeForLiveCard
        ? { mode: 'target' }
        : {
            mode: 'dynamic',
            totals: todayNutritionTotals,
          },
    [todayNutritionTotals, useTargetModeForLiveCard]
  );

  const defaultAdaptiveThermogenesisMode =
    useMemo((): AdaptiveThermogenesisMode => {
      if (!userData.adaptiveThermogenesisEnabled) {
        return 'off';
      }

      return userData.adaptiveThermogenesisSmartMode ? 'smart' : 'crude';
    }, [
      userData.adaptiveThermogenesisEnabled,
      userData.adaptiveThermogenesisSmartMode,
    ]);

  const defaultCustomTdeeModifierContext = useMemo(() => {
    const enabled = Boolean(userData.customTdeeModifierEnabled);
    const percent = enabled
      ? clampCustomTdeeModifierPercent(
          userData.customTdeeModifierPercent,
          DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
        )
      : 0;
    return { enabled, percent };
  }, [userData.customTdeeModifierEnabled, userData.customTdeeModifierPercent]);

  const openCalorieBreakdown = useCallback(
    (requestOrSteps: BreakdownRequest | BreakdownOptions['steps']) => {
      const normalizedRequest: BreakdownRequest =
        requestOrSteps && typeof requestOrSteps === 'object'
          ? {
              ...requestOrSteps,
              tefContext: requestOrSteps.tefContext ?? quickEstimateTefContext,
              adaptiveThermogenesisContext:
                requestOrSteps.adaptiveThermogenesisContext ?? {
                  mode: defaultAdaptiveThermogenesisMode,
                },
            }
          : {
              steps: requestOrSteps,
              stepMetrics:
                typeof requestOrSteps === 'string' ? null : undefined,
              ...(typeof requestOrSteps === 'string'
                ? {
                    stepSource: 'estimate',
                    stepSourceLabel: `${requestOrSteps} steps`,
                  }
                : {}),
              tefContext: quickEstimateTefContext,
              adaptiveThermogenesisContext: {
                mode: defaultAdaptiveThermogenesisMode,
              },
            };

      setBreakdownRequestState(normalizedRequest);
      openBreakdownSheet();
    },
    [
      defaultAdaptiveThermogenesisMode,
      openBreakdownSheet,
      quickEstimateTefContext,
    ]
  );

  const openTodayCalorieBreakdown = useCallback(() => {
    const todayKey = getTodayDateKey();
    const stepInput = resolveStepInputForDate({
      dateKey: todayKey,
      todayKey,
      userData,
      healthSyncConnected,
    });
    openCalorieBreakdown({
      steps: stepInput.steps,
      stepMetrics:
        stepInput.stepSource === STEP_SOURCES.CALORIE_TARGET
          ? null
          : {
              distanceMeters:
                stepInput.stepMetrics?.distanceMeters ??
                healthDistanceMeters ??
                null,
              flightsClimbed:
                stepInput.stepMetrics?.flightsClimbed ??
                healthFlightsClimbed ??
                null,
            },
      stepSource: stepInput.stepSource,
      stepSourceLabel: stepInput.stepSourceLabel,
      isToday: true,
    });
  }, [
    healthDistanceMeters,
    healthFlightsClimbed,
    healthSyncConnected,
    openCalorieBreakdown,
    userData,
  ]);

  // Open the calorie breakdown recomputed for a historical ledger day:
  // that date's steps/sessions/nutrition totals with current formulas.
  // The store action applies date-scoped NEAT overrides via options.dateKey.
  const handleOpenDayLedgerBreakdown = useCallback(
    (dateKey: unknown) => {
      const normalized = normalizeDateKey(dateKey);
      const snapshot = normalized
        ? userData.dailySnapshots?.[normalized]
        : null;
      if (!normalized || !snapshot) {
        return;
      }
      const totals = getNutritionTotalsForDate(nutritionData, normalized);
      // Recompute with the modes the snapshot was RECORDED with (target TEF for
      // non-logging users), not today's settings — otherwise toggling Smart TEF
      // or Adaptive Thermogenesis silently rewrites a historical breakdown.
      const {
        tefContext,
        adaptiveThermogenesisContext,
        customTdeeModifierContext,
      } = resolveSnapshotBreakdownContexts(snapshot, {
        nutritionTotals: totals,
      });
      if (snapshot.stepSource === STEP_SOURCES.CALORIE_TARGET) {
        openCalorieBreakdown({
          steps: Math.max(0, Math.round(Number(snapshot.stepCount) || 0)),
          stepMetrics: null,
          stepSource: STEP_SOURCES.CALORIE_TARGET,
          stepSourceLabel: snapshot.stepSourceLabel ?? null,
          tefContext,
          adaptiveThermogenesisContext,
          customTdeeModifierContext,
          dateKey: normalized,
        });
        return;
      }
      const stepEntry = (userData.stepEntries ?? []).find(
        (entry) => entry?.date === normalized
      );
      openCalorieBreakdown({
        steps: Number(stepEntry?.steps) || 0,
        stepMetrics: {
          distanceMeters: stepEntry?.distanceMeters ?? null,
          flightsClimbed: stepEntry?.flightsClimbed ?? null,
        },
        stepSource: STEP_SOURCES.TRACKED,
        stepSourceLabel: null,
        tefContext,
        adaptiveThermogenesisContext,
        customTdeeModifierContext,
        dateKey: normalized,
      });
    },
    [nutritionData, openCalorieBreakdown, userData]
  );

  const closeCalorieBreakdown = useCallback(() => {
    closeBreakdownSheet();
  }, [closeBreakdownSheet]);

  // Historical-day breakdown support: when a ledger day requests the
  // breakdown, resolve that day's training flag and its recorded goal, and
  // pass the date through so date-scoped NEAT/TEF inputs apply to that day.
  const breakdownRequestDateKey = normalizeDateKey(
    selectedBreakdownRequest?.dateKey ?? null
  );
  const isHistoricalBreakdownRequest = Boolean(breakdownRequestDateKey);
  const historicalSnapshotGoalRaw = breakdownRequestDateKey
    ? userData.dailySnapshots?.[breakdownRequestDateKey]?.goalAtSnapshot
    : null;
  const historicalSnapshotGoal =
    historicalSnapshotGoalRaw && goals[historicalSnapshotGoalRaw]
      ? historicalSnapshotGoalRaw
      : 'maintenance';
  const historicalBreakdownIsTrainingDay = isHistoricalBreakdownRequest
    ? (trainingSessions ?? []).some(
        (session) => normalizeDateKey(session?.date) === breakdownRequestDateKey
      )
    : false;

  const targetCalcDeps = useMemo(
    () => ({
      userData,
      bmr,
      cardioTypes,
      trainingTypes,
      heartRateProfile,
      isGoalSetByPhase,
      todayDateKey,
    }),
    [
      userData,
      bmr,
      cardioTypes,
      trainingTypes,
      heartRateProfile,
      isGoalSetByPhase,
      todayDateKey,
    ]
  );

  const runCalculateTargetForGoal = useCallback(
    (
      steps: BreakdownOptions['steps'],
      isTrainingDay: boolean,
      goalKey: string,
      options?: BreakdownOverrides
    ) => calculateTargetForGoal(steps, isTrainingDay, goalKey, options),
    // targetCalcDeps carries reactive store state read inside calculateTargetForGoal via get().
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calculateTargetForGoal, targetCalcDeps]
  );

  const selectedRangeData = useMemo(() => {
    const selectedSteps = selectedBreakdownRequest?.steps;
    if (selectedSteps === null || selectedSteps === undefined) {
      return null;
    }

    return runCalculateTargetForGoal(
      selectedSteps,
      isHistoricalBreakdownRequest
        ? historicalBreakdownIsTrainingDay
        : selectedDay === 'training',
      isHistoricalBreakdownRequest ? historicalSnapshotGoal : selectedGoal,
      {
        stepMetrics: selectedBreakdownRequest?.stepMetrics,
        tefContext: selectedBreakdownRequest?.tefContext,
        adaptiveThermogenesisContext:
          selectedBreakdownRequest?.adaptiveThermogenesisContext,
        customTdeeModifierContext:
          selectedBreakdownRequest?.customTdeeModifierContext ??
          defaultCustomTdeeModifierContext,
        ...(isHistoricalBreakdownRequest
          ? { dateKey: breakdownRequestDateKey }
          : {}),
      }
    );
  }, [
    breakdownRequestDateKey,
    runCalculateTargetForGoal,
    defaultCustomTdeeModifierContext,
    historicalBreakdownIsTrainingDay,
    historicalSnapshotGoal,
    isHistoricalBreakdownRequest,
    selectedBreakdownRequest,
    selectedDay,
    selectedGoal,
  ]);

  const getRangeDetails = useCallback(
    (steps: BreakdownOptions['steps']): TargetDetails =>
      runCalculateTargetForGoal(
        steps,
        selectedDay === 'training',
        selectedGoal,
        {
          stepMetrics: null,
          tefContext: quickEstimateTefContext,
          adaptiveThermogenesisContext: {
            mode: defaultAdaptiveThermogenesisMode,
          },
          customTdeeModifierContext: defaultCustomTdeeModifierContext,
        }
      ),
    [
      runCalculateTargetForGoal,
      defaultAdaptiveThermogenesisMode,
      defaultCustomTdeeModifierContext,
      quickEstimateTefContext,
      selectedDay,
      selectedGoal,
    ]
  );

  const isSelectedRange = useCallback(
    (range: string) =>
      isBreakdownOpen &&
      selectedBreakdownRequest?.steps === range &&
      (selectedBreakdownRequest?.tefContext?.mode ??
        quickEstimateTefContext.mode) === quickEstimateTefContext.mode,
    [isBreakdownOpen, quickEstimateTefContext.mode, selectedBreakdownRequest]
  );

  // Live step data from Health Connect
  const liveStepData = useMemo(() => {
    if (
      healthStatus !== HealthConnectStatus.CONNECTED ||
      healthSteps === null ||
      healthSteps === undefined
    ) {
      return null;
    }

    const stepCount = healthSteps;
    const distanceMeters = healthDistanceMeters ?? null;
    const flightsClimbed = healthFlightsClimbed ?? null;
    const tefContext = liveCardTefContext;
    const details = runCalculateTargetForGoal(
      stepCount, // Pass raw step count instead of range string
      selectedDay === 'training',
      selectedGoal,
      {
        stepMetrics: { distanceMeters, flightsClimbed },
        tefContext,
        adaptiveThermogenesisContext: {
          mode: defaultAdaptiveThermogenesisMode,
        },
        customTdeeModifierContext: defaultCustomTdeeModifierContext,
      }
    );

    return {
      stepCount,
      distanceMeters,
      flightsClimbed,
      breakdown: details.breakdown,
      targetCalories: details.targetCalories,
      difference: details.difference,
      lastSynced: healthLastSynced,
      tefContext,
    };
  }, [
    healthStatus,
    healthSteps,
    healthDistanceMeters,
    healthFlightsClimbed,
    healthLastSynced,
    runCalculateTargetForGoal,
    defaultAdaptiveThermogenesisMode,
    defaultCustomTdeeModifierContext,
    liveCardTefContext,
    selectedDay,
    selectedGoal,
  ]);

  const normalizedStepRanges = useMemo(
    () => (Array.isArray(userData.stepRanges) ? userData.stepRanges : []),
    [userData.stepRanges]
  );

  const calorieTargetSelection = useMemo(
    () => normalizeCalorieTargetSelection(userData.calorieTargetSelection),
    [userData.calorieTargetSelection]
  );
  const selectedCalorieTargetType = calorieTargetSelection.type;
  const trackerStepRange = calorieTargetSelection.stepRange;
  const selectedAverageStepWindow = calorieTargetSelection.averageWindow;

  const effectiveTrackerStepRange = useMemo(
    () => resolveClosestStepRange(normalizedStepRanges, trackerStepRange),
    [normalizedStepRanges, trackerStepRange]
  );

  const averageStepTargets = useMemo((): CalorieTargetOption[] => {
    const averages = calculateStepAverages(stepEntries, todayDateKey);
    return averages.map((entry) => {
      const details = getRangeDetails(entry.averageSteps);
      return {
        id: `average_steps:${entry.windowKey}`,
        key: `average_steps:${entry.windowKey}`,
        type: 'average_steps',
        windowKey: entry.windowKey,
        badge: entry.windowKey,
        dayCount: entry.dayCount,
        label: 'Average Steps',
        steps: entry.averageSteps,
        targetCalories: details?.targetCalories ?? 0,
        tdee: details?.breakdown?.total ?? 0,
        difference: details?.difference ?? 0,
      };
    });
  }, [getRangeDetails, stepEntries, todayDateKey]);

  const dailyStepTarget = useMemo(() => {
    const numericGoal = Math.round(Number(stepGoal));
    if (!Number.isFinite(numericGoal) || numericGoal <= 0) {
      return null;
    }
    const details = getRangeDetails(numericGoal);
    return {
      id: 'step_goal',
      key: 'step_goal',
      type: 'step_goal' as const,
      label: 'Daily Step Target',
      steps: numericGoal,
      targetCalories: details?.targetCalories ?? 0,
      tdee: details?.breakdown?.total ?? 0,
      difference: details?.difference ?? 0,
    };
  }, [getRangeDetails, stepGoal]);

  const activeAverageStepTarget = useMemo(() => {
    if (selectedCalorieTargetType !== 'average_steps') {
      return null;
    }
    return (
      averageStepTargets.find(
        (item) => item.windowKey === selectedAverageStepWindow
      ) ??
      averageStepTargets[0] ??
      null
    );
  }, [
    averageStepTargets,
    selectedAverageStepWindow,
    selectedCalorieTargetType,
  ]);

  const activeTargetResolution = useMemo(
    () =>
      resolveEatingTargetSteps({
        userData: {
          ...userData,
          stepGoal,
          stepEntries,
        },
        referenceDateKey: todayDateKey,
        liveSteps: liveStepData?.stepCount ?? null,
        healthSyncConnected,
      }),
    [
      healthSyncConnected,
      liveStepData?.stepCount,
      stepEntries,
      stepGoal,
      todayDateKey,
      userData,
    ]
  );

  const activeTargetCue = useMemo(
    () =>
      describeActiveTargetCue({
        mode: activeTargetResolution.mode,
        steps: activeTargetResolution.steps,
        plannedSteps: activeTargetResolution.plannedSteps,
        shortLabel: activeTargetResolution.shortLabel,
        sourceLabel: activeTargetResolution.sourceLabel,
      }),
    [activeTargetResolution]
  );

  const isExplicitStepRangeSelected =
    selectedCalorieTargetType === 'step_range';

  const effectiveCalorieTargetType =
    activeTargetResolution.mode === 'live'
      ? 'live_steps'
      : activeTargetResolution.targetType;

  const trackerRangeData = useMemo(() => {
    if (!effectiveTrackerStepRange) {
      return null;
    }

    return getRangeDetails(effectiveTrackerStepRange);
  }, [getRangeDetails, effectiveTrackerStepRange]);

  const selectedCalorieTargetData = useMemo((): CalorieTargetOption => {
    if (activeTargetResolution.mode === 'live' && liveStepData) {
      return {
        type: 'live_steps',
        id: 'live_steps',
        key: 'live_steps',
        steps: liveStepData.stepCount,
        label: `${liveStepData.stepCount.toLocaleString()} live steps`,
        targetCalories: liveStepData.targetCalories,
        tdee: liveStepData.breakdown?.total ?? null,
      };
    }

    if (
      activeTargetResolution.mode === 'auto_bumped' &&
      liveStepData &&
      activeTargetResolution.steps != null
    ) {
      // Price with quickEstimateTefContext (target TEF, stepMetrics: null) so
      // crossing plannedSteps before food is logged can never drop the target,
      // while preserving the user's explicit selected planned basis identity so
      // CalorieMapModal highlights their chosen plan instead of Live Steps.
      const liveEstimate = getRangeDetails(activeTargetResolution.steps);
      const plannedEstimate =
        activeTargetResolution.plannedSteps != null
          ? getRangeDetails(activeTargetResolution.plannedSteps)
          : null;
      const targetCalories = Math.max(
        liveEstimate?.targetCalories ?? 0,
        plannedEstimate?.targetCalories ?? 0
      );
      const plannedIdentity =
        selectedCalorieTargetType === 'step_goal'
          ? {
              type: 'step_goal' as const,
              id: dailyStepTarget?.id ?? 'step_goal',
              key: dailyStepTarget?.key ?? 'step_goal',
            }
          : selectedCalorieTargetType === 'average_steps'
            ? {
                type: 'average_steps' as const,
                id: activeAverageStepTarget?.id ?? null,
                key: activeAverageStepTarget?.key ?? null,
                windowKey: activeAverageStepTarget?.windowKey,
              }
            : {
                type: 'step_range' as const,
                id: effectiveTrackerStepRange
                  ? `step_range:${effectiveTrackerStepRange}`
                  : null,
                key: effectiveTrackerStepRange
                  ? `step_range:${effectiveTrackerStepRange}`
                  : null,
              };
      return {
        ...plannedIdentity,
        steps: activeTargetResolution.steps,
        label: `${activeTargetResolution.steps.toLocaleString()} live steps`,
        targetCalories,
        tdee: liveEstimate?.breakdown?.total ?? null,
      };
    }

    if (activeTargetResolution.targetType === 'step_goal' && dailyStepTarget) {
      return {
        type: 'step_goal',
        id: dailyStepTarget.id,
        key: dailyStepTarget.key,
        steps: dailyStepTarget.steps,
        label: `${dailyStepTarget.steps.toLocaleString()} steps · daily target`,
        targetCalories: dailyStepTarget.targetCalories,
        tdee: dailyStepTarget.tdee ?? null,
      };
    }

    if (activeTargetResolution.targetType === 'average_steps') {
      const avgTarget =
        activeAverageStepTarget ??
        averageStepTargets.find(
          (item) =>
            activeTargetResolution.sourceLabel === `${item.windowKey} avg`
        ) ??
        averageStepTargets[0] ??
        null;
      if (avgTarget) {
        return {
          type: 'average_steps',
          id: avgTarget.id,
          key: avgTarget.key,
          windowKey: avgTarget.windowKey,
          steps: avgTarget.steps,
          label: `${(avgTarget.steps ?? 0).toLocaleString()} steps · ${avgTarget.windowKey} avg`,
          targetCalories: avgTarget.targetCalories,
          tdee: avgTarget.tdee ?? null,
        };
      }
    }

    if (!effectiveTrackerStepRange || !trackerRangeData) {
      return {
        type: 'step_range',
        id: effectiveTrackerStepRange
          ? `step_range:${effectiveTrackerStepRange}`
          : null,
        key: effectiveTrackerStepRange
          ? `step_range:${effectiveTrackerStepRange}`
          : null,
        steps: effectiveTrackerStepRange,
        label: effectiveTrackerStepRange
          ? `${effectiveTrackerStepRange} steps`
          : 'No target',
        targetCalories: 2500,
        tdee: null,
      };
    }

    return {
      type: 'step_range',
      id: `step_range:${effectiveTrackerStepRange}`,
      key: `step_range:${effectiveTrackerStepRange}`,
      steps: effectiveTrackerStepRange,
      label: `${effectiveTrackerStepRange} steps`,
      targetCalories: trackerRangeData.targetCalories ?? 2500,
      tdee: trackerRangeData.breakdown?.total ?? null,
    };
  }, [
    activeAverageStepTarget,
    activeTargetResolution,
    averageStepTargets,
    dailyStepTarget,
    effectiveTrackerStepRange,
    getRangeDetails,
    liveStepData,
    selectedCalorieTargetType,
    trackerRangeData,
  ]);

  // Opens the calorie breakdown for the exact target displayed on the Home
  // "Your Goal" tile (live steps with Health Connect metrics, or the chosen
  // step goal / average / step range).
  const openGoalCalorieBreakdown = useCallback(() => {
    if (activeTargetResolution.mode === 'live' && liveStepData) {
      openCalorieBreakdown({
        steps: liveStepData.stepCount,
        stepMetrics: {
          distanceMeters: liveStepData.distanceMeters,
          flightsClimbed: liveStepData.flightsClimbed,
        },
        stepSource: STEP_SOURCES.TRACKED,
        stepSourceLabel: null,
        tefContext: liveStepData.tefContext,
        isToday: true,
      });
      return;
    }

    if (
      selectedCalorieTargetData?.steps !== null &&
      selectedCalorieTargetData?.steps !== undefined
    ) {
      const targetType = selectedCalorieTargetData.type;
      const stepSourceLabel =
        activeTargetResolution.mode === 'auto_bumped'
          ? `Above ${activeTargetResolution.shortLabel} plan`
          : targetType === 'step_goal'
            ? 'Daily Step Target'
            : targetType === 'average_steps'
              ? selectedCalorieTargetData.windowKey
                ? `${selectedCalorieTargetData.windowKey} avg`
                : 'Avg steps'
              : `${selectedCalorieTargetData.steps} steps`;
      openCalorieBreakdown({
        steps: selectedCalorieTargetData.steps,
        stepMetrics: null,
        stepSource:
          activeTargetResolution.mode === 'auto_bumped'
            ? STEP_SOURCES.TRACKED
            : STEP_SOURCES.CALORIE_TARGET,
        stepSourceLabel,
        tefContext: quickEstimateTefContext,
        isToday: true,
      });
      return;
    }

    openTodayCalorieBreakdown();
  }, [
    activeTargetResolution,
    liveStepData,
    openCalorieBreakdown,
    openTodayCalorieBreakdown,
    quickEstimateTefContext,
    selectedCalorieTargetData,
  ]);

  const handleOpenBreakdownFromGoalModal = useCallback(() => {
    if (isBreakdownOpen && !isBreakdownClosing) {
      closeGoalSheet();
      return;
    }
    openGoalCalorieBreakdown();
  }, [
    closeGoalSheet,
    isBreakdownClosing,
    isBreakdownOpen,
    openGoalCalorieBreakdown,
  ]);

  const handleOpenGoalModalFromBreakdown = useCallback(
    (initialGoalKey?: unknown) => {
      if (isGoalOpen && !isGoalClosing) {
        if (typeof initialGoalKey === 'string' && isGoalKey(initialGoalKey)) {
          setTempSelectedGoal(initialGoalKey);
        }
        closeCalorieBreakdown();
        return;
      }
      openGoalModal(initialGoalKey);
    },
    [
      closeCalorieBreakdown,
      isGoalClosing,
      isGoalOpen,
      openGoalModal,
      setTempSelectedGoal,
    ]
  );

  // The header's Tracker chip follows the Tracker card: a finished day is
  // measured against the target saved with it.
  const trackerDayCalorieTarget = useMemo(
    () =>
      resolveDayCalorieTarget({
        dateKey: trackerSelectedDate,
        todayKey: todayDateKey,
        snapshot: userData.dailySnapshots?.[trackerSelectedDate],
        liveTargetCalories: selectedCalorieTargetData.targetCalories,
      }).targetCalories,
    [
      selectedCalorieTargetData.targetCalories,
      todayDateKey,
      trackerSelectedDate,
      userData.dailySnapshots,
    ]
  );

  const todayTrackedSteps = useMemo(
    () =>
      resolveStepInputForDate({
        dateKey: todayDateKey,
        todayKey: todayDateKey,
        userData,
      }).trackedSteps,
    [todayDateKey, userData]
  );

  // Per-step-range goal-seeded TDEE details, computed ONCE for every
  // consumer (Calorie Map cards + calorie target options). Consumers must read
  // from this map instead of re-running `getRangeDetails` per render.
  const stepRangeDetailsBySteps = useMemo(() => {
    const detailsBySteps: Record<string, TargetDetails> = {};
    normalizedStepRanges.forEach((range) => {
      detailsBySteps[range] = getRangeDetails(range);
    });
    return detailsBySteps;
  }, [getRangeDetails, normalizedStepRanges]);

  const calorieTargetOptions = useMemo((): CalorieTargetOption[] => {
    const stepRangeOptions: CalorieTargetOption[] = normalizedStepRanges.map(
      (range) => {
        const details = stepRangeDetailsBySteps[range];
        return {
          id: `step_range:${range}`,
          key: `step_range:${range}`,
          type: 'step_range',
          label: 'Step Range',
          steps: range,
          targetCalories: details?.targetCalories ?? 0,
          tdee: details?.breakdown?.total ?? 0,
          difference: details?.difference ?? 0,
        };
      }
    );

    const syncedStepOptions: CalorieTargetOption[] = [];
    if (liveStepData) {
      syncedStepOptions.push({
        id: 'live_steps',
        key: 'live_steps',
        type: 'live_steps',
        label: "Today's Steps",
        badge: 'Live',
        badgeTone: 'live',
        steps: liveStepData.stepCount,
        targetCalories: liveStepData.targetCalories ?? 0,
        tdee: liveStepData.breakdown?.total ?? 0,
        difference: liveStepData.difference ?? 0,
      });
    }

    if (dailyStepTarget) {
      syncedStepOptions.push(dailyStepTarget);
    }

    if (averageStepTargets.length > 0) {
      syncedStepOptions.push(...averageStepTargets);
    }

    return [...syncedStepOptions, ...stepRangeOptions];
  }, [
    averageStepTargets,
    dailyStepTarget,
    liveStepData,
    normalizedStepRanges,
    stepRangeDetailsBySteps,
  ]);

  const handleCalorieTargetSelect = useCallback(
    (option: CalorieTargetOption | null | undefined) => {
      if (!option) {
        return;
      }

      if (option.type === 'live_steps') {
        setCalorieTargetSelection({ type: 'live_steps' });
        return;
      }

      if (option.type === 'step_goal') {
        setCalorieTargetSelection({ type: 'step_goal' });
        return;
      }

      if (option.type === 'average_steps') {
        const optionWindow =
          option.windowKey ??
          String(option.key ?? option.id ?? '').replace(/^average_steps:/, '');
        const averageWindow = AVERAGE_STEP_WINDOWS.find(
          ({ key }) => key === optionWindow
        )?.key;
        setCalorieTargetSelection({
          type: 'average_steps',
          ...(averageWindow ? { averageWindow } : {}),
        });
        return;
      }

      const optionSteps = String(option.steps ?? '').trim();
      if (!optionSteps) {
        return;
      }
      setCalorieTargetSelection({
        type: 'step_range',
        stepRange: optionSteps,
      });
    },
    [setCalorieTargetSelection]
  );

  const handleSelectActiveStepRange = useCallback(
    (nextRange: unknown) => {
      const trimmed = String(nextRange ?? '').trim();
      if (!trimmed) {
        return;
      }
      setCalorieTargetSelection({
        type: 'step_range',
        stepRange: trimmed,
      });
    },
    [setCalorieTargetSelection]
  );

  return {
    selectedBreakdownRequest,
    breakdownRequestDateKey,
    isHistoricalBreakdownRequest,
    historicalSnapshotGoal,
    historicalBreakdownIsTrainingDay,
    quickEstimateTefContext,
    defaultAdaptiveThermogenesisMode,
    defaultCustomTdeeModifierContext,
    selectedRangeData,
    isSelectedRange,
    liveStepData,
    effectiveTrackerStepRange,
    effectiveCalorieTargetType,
    healthSyncConnected,
    activeTargetResolution,
    activeTargetCue,
    isExplicitStepRangeSelected,
    selectedCalorieTargetData,
    trackerDayCalorieTarget,
    todayTrackedSteps,
    stepRangeDetailsBySteps,
    calorieTargetOptions,
    openCalorieBreakdown,
    openTodayCalorieBreakdown,
    handleOpenDayLedgerBreakdown,
    closeCalorieBreakdown,
    openGoalCalorieBreakdown,
    handleOpenBreakdownFromGoalModal,
    handleOpenGoalModalFromBreakdown,
    handleCalorieTargetSelect,
    handleSelectActiveStepRange,
  };
};
