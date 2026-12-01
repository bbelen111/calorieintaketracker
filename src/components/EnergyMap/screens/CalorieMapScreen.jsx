import React, { memo, useCallback, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ChevronRight,
  Flame,
  Footprints,
  Info,
  Link2,
  ListChecks,
  Loader2,
  Map,
  Plus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { goals as baseGoals } from '../../../constants/goals/goals';
import {
  HealthConnectStatus,
  getHealthSourceName,
} from '../../../constants/health/healthSources.js';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { useUnits } from '../../../hooks/useUnits';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode';
import {
  DEFAULT_STEP_RANGES,
  getStepDetails,
} from '../../../utils/calculations/steps';
import {
  GoalComparisonCard,
  StepEstimatorCard,
} from '../common/CalorieMapCompanionCards';

const RANGE_EASE = [0.32, 0.72, 0, 1];

// Module-scope static map (hoisted out of the component body so the screen's
// render does not rebuild the literal per render).
const GOAL_TEXT_CLASSES = {
  aggressive_bulk: 'text-accent-purple',
  bulking: 'text-accent-green',
  maintenance: 'text-accent-blue/80',
  cutting: 'text-accent-yellow',
  aggressive_cut: 'text-accent-orange',
};

const formatLastSynced = (date) => {
  if (!date) return '';
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);

  if (diffMins < 1) return 'Just now';
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return date.toLocaleDateString();
};

const isStepCardVisible = ({
  healthConnectStatus,
  liveStepData,
  healthConnectLoading,
}) => {
  if (
    healthConnectStatus === HealthConnectStatus.UNAVAILABLE ||
    healthConnectStatus === undefined
  ) {
    return false;
  }

  return Boolean(
    healthConnectStatus === HealthConnectStatus.NOT_INSTALLED ||
    healthConnectStatus === HealthConnectStatus.DISCONNECTED ||
    healthConnectStatus === HealthConnectStatus.ERROR ||
    healthConnectStatus === HealthConnectStatus.CONNECTING ||
    (healthConnectStatus === HealthConnectStatus.CONNECTED && liveStepData) ||
    healthConnectLoading
  );
};

/**
 * Live Steps Hero Card — shows current step data from Health Connect / Apple
 * Health, and returns null when no platform step tracker is available so
 * StepEstimatorCard can take the hero slot cleanly.
 */
const LiveStepsCard = ({
  liveStepData,
  healthConnectStatus,
  healthConnectLoading,
  healthConnectError,
  isTarget = false,
  onConnectHealth,
  onRefreshSteps,
  onOpenBreakdown,
  onOpenStepTracker,
  stepGoal = 10000,
}) => {
  const { energy } = useUnits();
  const isConnected = healthConnectStatus === HealthConnectStatus.CONNECTED;
  const isUnavailable =
    healthConnectStatus === HealthConnectStatus.UNAVAILABLE ||
    healthConnectStatus === undefined;
  const isNotInstalled =
    healthConnectStatus === HealthConnectStatus.NOT_INSTALLED;
  const isDisconnected =
    healthConnectStatus === HealthConnectStatus.DISCONNECTED;
  const isConnecting = healthConnectStatus === HealthConnectStatus.CONNECTING;
  const hasError = healthConnectStatus === HealthConnectStatus.ERROR;
  // "Health Connect" on Android, "Apple Health" on iOS. Single source of the
  // brand name (constants/health/healthSources.js), so the copy cannot drift.
  const healthSourceName = getHealthSourceName();

  // Hidden when no platform step tracker is available (StepEstimatorCard takes
  // the hero slot instead).
  if (isUnavailable) {
    return null;
  }

  if (isNotInstalled) {
    return (
      <div className="bg-linear-to-br from-surface-highlight/80 to-surface/80 rounded-2xl p-5 border border-border/50 mb-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="p-2 bg-accent-amber/20 rounded-xl">
            <AlertCircle className="text-accent-amber" size={24} />
          </div>
          <div>
            <h2 className="text-foreground font-semibold text-base">
              Health Connect Required
            </h2>
            <p className="text-muted text-sm">
              Install Health Connect to track your steps
            </p>
          </div>
        </div>
        <p className="text-muted text-sm mb-3">
          Health Connect syncs steps from your phone, smartwatch, and fitness
          apps like Garmin, Fitbit, Samsung Health, and more.
        </p>
        <a
          href="https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg font-medium text-sm transition-all press-feedback focus-ring md:hover:brightness-110"
        >
          <Link2 size={16} />
          Get Health Connect
        </a>
      </div>
    );
  }

  // Disconnected - prompt to connect
  if (isDisconnected || hasError) {
    return (
      <div className="bg-linear-to-br from-surface-highlight/80 to-surface/80 rounded-2xl p-5 border border-border/50 mb-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="p-2 bg-accent-blue/20 rounded-xl">
            <Footprints className="text-accent-blue" size={24} />
          </div>
          <div className="flex-1">
            <h2 className="text-foreground font-semibold text-base">
              Track Your Steps
            </h2>
            <p className="text-muted text-sm">
              Connect to see your real step count
            </p>
          </div>
        </div>
        {hasError && healthConnectError && (
          <p className="text-accent-red text-sm mb-3 flex items-center gap-1.5">
            <AlertCircle size={14} />
            {healthConnectError}
          </p>
        )}
        <p className="text-muted text-sm mb-3">
          {`Sync steps from your phone, wearables and fitness apps via ${healthSourceName}.`}
        </p>
        <button
          type="button"
          onClick={onConnectHealth}
          disabled={healthConnectLoading}
          className="inline-flex items-center gap-2 px-4 py-2 bg-primary disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground rounded-lg font-medium text-sm transition-all press-feedback focus-ring md:hover:brightness-110"
        >
          {healthConnectLoading ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Link2 size={16} />
          )}
          {healthConnectLoading ? 'Connecting...' : 'Connect Health Data'}
        </button>
      </div>
    );
  }

  // Connecting state
  if (isConnecting) {
    return (
      <div className="bg-linear-to-br from-accent-blue/15 to-surface/80 rounded-2xl p-5 border border-accent-blue/30 mb-4">
        <div className="flex items-center gap-3">
          <Loader2 className="text-accent-blue animate-spin" size={24} />
          <span className="text-foreground font-medium">
            {`Connecting to ${healthSourceName}...`}
          </span>
        </div>
      </div>
    );
  }

  // Connected with live data
  if (isConnected && liveStepData) {
    const {
      stepCount,
      flightsClimbed,
      targetCalories,
      breakdown,
      difference,
      lastSynced,
    } = liveStepData;
    const floorsClimbed =
      Number.isFinite(Number(flightsClimbed)) && Number(flightsClimbed) > 0
        ? Math.round(Number(flightsClimbed))
        : 0;

    const handleCardKeyDown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onOpenStepTracker?.();
      }
    };

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenStepTracker?.()}
        onKeyDown={handleCardKeyDown}
        className={`w-full bg-surface-highlight/60 rounded-2xl p-4 border mb-4 text-left md:hover:border-accent-blue/40 transition-all focus-ring cursor-pointer active:scale-[0.99] ${
          isTarget ? 'border-accent-blue/40' : 'border-border/50'
        }`}
      >
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-foreground font-bold text-lg">
                Today&apos;s Steps
              </h2>
              {isTarget && (
                <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue leading-none">
                  Active
                </span>
              )}
            </div>
            <p className="text-muted text-sm flex items-center gap-1.5 mt-0.5">
              <span className="w-1.5 h-1.5 bg-accent-blue rounded-full animate-pulse" />
              Synced {formatLastSynced(lastSynced)}
            </p>
          </div>
          <div onClick={(e) => e.stopPropagation()} className="contents">
            <button
              type="button"
              onClick={onRefreshSteps}
              disabled={healthConnectLoading}
              className="shrink-0 p-2 text-muted rounded-lg border border-border/60 bg-surface-highlight/40 transition-colors focus-ring md:hover:text-foreground md:hover:bg-border/60 disabled:opacity-50 disabled:cursor-not-allowed active:scale-100!"
              aria-label="Refresh steps"
            >
              <RefreshCw
                size={18}
                className={healthConnectLoading ? 'animate-spin' : ''}
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {/* Step Count (+ Floors when synced) */}
          <div className="bg-surface/80 rounded-xl px-3 py-4 text-center flex items-center justify-center">
            {floorsClimbed > 0 ? (
              <div className="flex items-center justify-center gap-2.5 min-w-0">
                <div className="min-w-0">
                  <p
                    className={`font-bold text-2xl tabular-nums leading-tight ${
                      stepCount >= stepGoal
                        ? 'text-accent-green'
                        : 'text-accent-blue'
                    }`}
                  >
                    {stepCount.toLocaleString()}
                  </p>
                  <p className="text-muted text-sm leading-tight mt-0.5">
                    Steps
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="text-muted/70 text-lg font-bold leading-none select-none shrink-0"
                >
                  ·
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-2xl tabular-nums leading-tight text-foreground">
                    {floorsClimbed.toLocaleString()}
                  </p>
                  <p className="text-muted text-sm leading-tight mt-0.5">
                    {floorsClimbed === 1 ? 'Floor' : 'Floors'}
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <p
                  className={`font-bold text-2xl tabular-nums leading-tight ${
                    stepCount >= stepGoal
                      ? 'text-accent-green'
                      : 'text-accent-blue'
                  }`}
                >
                  {stepCount.toLocaleString()}
                </p>
                <p className="text-muted text-sm leading-tight mt-0.5">Steps</p>
              </div>
            )}
          </div>

          {/* Target Calories */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenBreakdown?.({
                steps: stepCount,
                stepMetrics: {
                  distanceMeters: liveStepData.distanceMeters ?? null,
                  flightsClimbed: liveStepData.flightsClimbed ?? null,
                },
                tefContext: liveStepData.tefContext,
              });
            }}
            className="bg-primary rounded-xl px-3 py-4 text-center flex flex-col items-center justify-center relative pressable-card focus-ring md:hover:brightness-110 transition-all"
          >
            <Info
              size={14}
              className="absolute top-2.5 right-2.5 text-primary-foreground/75"
              aria-hidden="true"
            />
            <p className="text-primary-foreground text-2xl font-bold tabular-nums leading-tight">
              {energy.value(targetCalories)}
              <span className="text-sm font-medium text-primary-foreground/90 ml-1">
                {energy.unit}
              </span>
            </p>
            <p className="text-primary-foreground/90 text-xs font-medium mt-0.5">
              Target
            </p>
          </button>
        </div>

        {/* Step Goal Progress Bar */}
        {stepGoal > 0 && (
          <div className="mt-3">
            <div className="flex items-center justify-between mb-1">
              <p className="text-muted text-sm tabular-nums">
                Goal: {stepGoal.toLocaleString()} steps
              </p>
              <p
                className={`text-sm font-semibold tabular-nums ${
                  stepCount >= stepGoal
                    ? 'text-accent-green'
                    : 'text-accent-blue'
                }`}
              >
                {Math.round((stepCount / stepGoal) * 100)}%
              </p>
            </div>
            <div className="w-full bg-surface-highlight rounded-full h-2 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  stepCount >= stepGoal ? 'bg-accent-green' : 'bg-accent-blue'
                }`}
                style={{
                  width: `${Math.min(100, (stepCount / stepGoal) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between mt-2 pt-3 border-t border-border/50 gap-2">
          <p className="text-muted text-xs tabular-nums">
            TDEE: {energy.value(breakdown.total)} {energy.unit}
            {difference !== 0 && (
              <span className="ml-1 font-semibold text-muted">
                {energy.value(difference, { signed: true })} {energy.unit}
              </span>
            )}
          </p>
          <p className="inline-flex items-center gap-1 text-accent-blue/80 text-xs tracking-wide shrink-0">
            <span>Tap to open step tracker</span>
            <ChevronRight size={14} className="text-muted" aria-hidden="true" />
          </p>
        </div>
      </div>
    );
  }

  // Fallback - loading initial state
  if (healthConnectLoading) {
    return (
      <div className="bg-linear-to-br from-surface-highlight/80 to-surface/80 rounded-2xl p-5 border border-border/50 mb-4">
        <div className="flex items-center gap-3">
          <Loader2 className="text-accent-blue animate-spin" size={24} />
          <span className="text-foreground font-medium">
            Loading step data...
          </span>
        </div>
      </div>
    );
  }

  return null;
};

// Memoized: the orchestrator's local state churn (modal opens, drafts,
// pickers) re-renders its whole tree; the carousel screens receive stable
// props, so React.memo keeps unrelated screens from reconciling each time.
export const CalorieMapScreen = memo(function CalorieMapScreen({
  stepRanges,
  selectedGoal,
  selectedDay,
  goals,
  activeStepRange = null,
  isLiveStepsTarget = false,
  quickEstimateTefContext,
  adaptiveThermogenesisMode = 'off',
  onOpenCalorieTargetModal,
  onManageStepRanges,
  onOpenBreakdown,
  // Map<steps, details> — the orchestrator's memoized per-range goal-seeded
  // breakdown details (targetCalories/breakdown/difference). Reading from
  // this map replaces the old per-render `getRangeDetails(steps)` call per
  // card, which re-ran ~24 full TDEE breakdowns on every render.
  rangeDetailsBySteps,
  isSelectedRange,
  // Health Connect props
  liveStepData,
  healthConnectStatus,
  healthConnectLoading,
  healthConnectError,
  onConnectHealth,
  onRefreshSteps,
  onOpenStepTracker,
  stepGoal,
}) {
  const units = useUnits();
  const reduceMotion = useReducedMotionPreference();
  const store = useEnergyMapStore(
    (state) => ({
      stepRanges: state.userData.stepRanges ?? [],
      stepGoal: state.stepGoal ?? 10000,
      userData: state.userData,
      bmr: state.bmr,
      cardioTypes: state.cardioTypes,
      trainingTypes: state.trainingTypes,
      heartRateProfile: state.heartRateProfile,
      isGoalLockedByActivePhase: state.isGoalLockedByActivePhase,
      activePhaseId: state.activePhaseId,
      calculateTargetForGoal: state.calculateTargetForGoal,
      addStepRange: state.addStepRange,
      setStepRanges: state.setStepRanges,
    }),
    shallow
  );

  const resolvedStepRanges = useMemo(
    () => (Array.isArray(stepRanges) ? stepRanges : store.stepRanges),
    [stepRanges, store.stepRanges]
  );
  const resolvedStepGoal = stepGoal ?? store.stepGoal;
  const resolvedGoals = goals ?? baseGoals;
  const goalTextClass =
    GOAL_TEXT_CLASSES[selectedGoal] ?? 'text-accent-blue/80';
  const isTrainingDay = selectedDay === 'training';
  const dayLabel = isTrainingDay ? 'Training Day' : 'Rest Day';
  const dayTextClass = isTrainingDay
    ? 'text-accent-blue'
    : 'text-accent-indigo';

  const userProfile = useMemo(
    () => ({
      weight: store.userData?.weight,
      height: store.userData?.height,
      gender: store.userData?.gender,
      stepPace: store.userData?.stepPace,
      customStepLengthCm: store.userData?.customStepLengthCm,
    }),
    [
      store.userData?.weight,
      store.userData?.height,
      store.userData?.gender,
      store.userData?.stepPace,
      store.userData?.customStepLengthCm,
    ]
  );

  // Reactive dependency token for companion cards that call store's
  // calculateTargetForGoal (which reads store state via get()).
  const calcDeps = useMemo(
    () => ({
      userData: store.userData,
      bmr: store.bmr,
      cardioTypes: store.cardioTypes,
      trainingTypes: store.trainingTypes,
      heartRateProfile: store.heartRateProfile,
      isGoalLockedByActivePhase: store.isGoalLockedByActivePhase,
      activePhaseId: store.activePhaseId,
    }),
    [
      store.userData,
      store.bmr,
      store.cardioTypes,
      store.trainingTypes,
      store.heartRateProfile,
      store.isGoalLockedByActivePhase,
      store.activePhaseId,
    ]
  );

  const calculateTargetForGoal = store.calculateTargetForGoal;

  // Fallback range details only when a caller omits rangeDetailsBySteps
  // (in production EnergyMapCalculator always passes the memoized map).
  const resolvedRangeDetailsBySteps = useMemo(() => {
    if (rangeDetailsBySteps) {
      return rangeDetailsBySteps;
    }
    const map = {};
    resolvedStepRanges.forEach((range) => {
      map[range] = calculateTargetForGoal(range, isTrainingDay, selectedGoal, {
        stepMetrics: null,
        tefContext: quickEstimateTefContext,
        adaptiveThermogenesisContext: { mode: adaptiveThermogenesisMode },
      });
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    adaptiveThermogenesisMode,
    calcDeps,
    calculateTargetForGoal,
    isTrainingDay,
    quickEstimateTefContext,
    rangeDetailsBySteps,
    resolvedStepRanges,
    selectedGoal,
  ]);

  // Per-range step metadata (step burn) for 1-range and 2–3-range layouts.
  const stepMetaByRange = useMemo(() => {
    const map = {};
    resolvedStepRanges.forEach((range) => {
      map[range] = getStepDetails(range, userProfile);
    });
    return map;
  }, [resolvedStepRanges, userProfile]);

  const referenceStepTarget = useMemo(() => {
    if (liveStepData?.stepCount != null) {
      return { value: liveStepData.stepCount, suffix: 'live steps' };
    }
    if (activeStepRange && resolvedStepRanges.includes(activeStepRange)) {
      return { value: activeStepRange };
    }
    if (resolvedStepRanges.length > 0) {
      return { value: resolvedStepRanges[0] };
    }
    return { value: resolvedStepGoal || 10000, suffix: 'step goal' };
  }, [activeStepRange, liveStepData, resolvedStepGoal, resolvedStepRanges]);

  const setStepRanges = store.setStepRanges;
  const handleRestoreDefaults = useCallback(() => {
    setStepRanges(DEFAULT_STEP_RANGES);
  }, [setStepRanges]);

  const showLiveStepCard = isStepCardVisible({
    healthConnectStatus,
    liveStepData,
    healthConnectLoading,
  });

  const rangeCount = resolvedStepRanges.length;

  const rowItemMotion = reduceMotion
    ? {
        initial: false,
        animate: { opacity: 1, y: 0 },
        exit: undefined,
        transition: { duration: 0 },
      }
    : {
        initial: { opacity: 0, y: 6 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -4 },
        transition: { duration: 0.2, ease: RANGE_EASE },
      };

  return (
    <div className="space-y-6 pb-10">
      <div className="bg-surface rounded-2xl p-6 border border-border shadow-lg">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex min-w-0 items-center gap-3">
            <Map
              className="shrink-0 text-accent-blue"
              size={32}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h1 className="text-2xl md:text-3xl font-black text-foreground">
                Calorie Map
              </h1>
              <div>
                <span
                  className={`${goalTextClass} text-sm tracking-widest font-semibold uppercase`}
                >
                  {resolvedGoals[selectedGoal]?.label ?? 'Maintenance'}
                </span>
                <span className="text-muted text-base font-normal mx-2">•</span>
                <span className={`${dayTextClass} text-base font-semibold`}>
                  {dayLabel}
                </span>
              </div>
            </div>
          </div>
          <div
            role="group"
            aria-label="Calorie map actions"
            className="inline-flex shrink-0 items-center rounded-xl bg-primary text-primary-foreground"
          >
            <button
              type="button"
              onClick={() => onOpenCalorieTargetModal?.()}
              aria-label="Calorie Target"
              title="Calorie Target"
              className="group/btn flex items-center justify-center gap-2 rounded-l-xl px-3.5 py-2.5 font-semibold transition-colors active:bg-white/15 focus-ring md:hover:bg-white/10"
            >
              <Flame
                size={20}
                aria-hidden="true"
                className="transition-transform group-active/btn:scale-90"
              />
              <span className="hidden md:inline transition-transform group-active/btn:scale-95">
                Target
              </span>
            </button>
            <span
              aria-hidden="true"
              className="h-5 w-[1.5px] shrink-0 rounded-full bg-black/35"
            />
            <button
              type="button"
              onClick={() => onManageStepRanges?.()}
              aria-label="Manage Step Ranges"
              title="Manage Step Ranges"
              className="group/btn flex items-center justify-center gap-2 rounded-r-xl px-3.5 py-2.5 font-semibold transition-colors active:bg-white/15 focus-ring md:hover:bg-white/10"
            >
              <ListChecks
                size={20}
                aria-hidden="true"
                className="transition-transform group-active/btn:scale-90"
              />
              <span className="hidden md:inline transition-transform group-active/btn:scale-95">
                Ranges
              </span>
            </button>
          </div>
        </div>

        {/* Hero Slot: Live Steps Card when platform tracker exists, otherwise Step Estimator */}
        {showLiveStepCard ? (
          <LiveStepsCard
            liveStepData={liveStepData}
            healthConnectStatus={healthConnectStatus}
            healthConnectLoading={healthConnectLoading}
            healthConnectError={healthConnectError}
            isTarget={isLiveStepsTarget}
            onConnectHealth={onConnectHealth}
            onRefreshSteps={onRefreshSteps}
            onOpenBreakdown={onOpenBreakdown}
            onOpenStepTracker={onOpenStepTracker}
            stepGoal={resolvedStepGoal}
          />
        ) : (
          <StepEstimatorCard
            variant="hero"
            selectedGoal={selectedGoal}
            selectedDay={selectedDay}
            stepGoal={resolvedStepGoal}
            stepRanges={resolvedStepRanges}
            tefContext={quickEstimateTefContext}
            adaptiveThermogenesisMode={adaptiveThermogenesisMode}
            calculateTargetForGoal={calculateTargetForGoal}
            calcDeps={calcDeps}
            onOpenBreakdown={onOpenBreakdown}
            onAddStepRange={store.addStepRange}
          />
        )}

        {/* Step Range Section Header */}
        {rangeCount > 0 && (
          <div className="flex items-center gap-2 mb-3">
            <div className="h-px flex-1 bg-surface-highlight" />
            <span className="text-muted text-xs font-semibold uppercase tracking-wider">
              Quick Estimates
            </span>
            <div className="h-px flex-1 bg-surface-highlight" />
          </div>
        )}

        {/* Adaptive Step Ranges Layout: 0 empty / 1 featured / 2-3 rows / 4+ grid */}
        {rangeCount === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface-highlight/30 px-5 py-7 text-center">
            <Footprints
              size={26}
              className="text-muted mx-auto mb-2"
              aria-hidden="true"
            />
            <p className="text-foreground text-base font-semibold">
              No step ranges configured
            </p>
            <p className="text-muted text-sm mt-1 max-w-[34ch] mx-auto leading-relaxed">
              Add a step count or restore the default ladder to compare calorie
              targets at a glance.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleRestoreDefaults}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-all focus-ring press-feedback md:hover:brightness-110"
              >
                <RotateCcw size={15} aria-hidden="true" />
                Restore defaults
              </button>
              <button
                type="button"
                onClick={onManageStepRanges}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight px-4 py-2 text-sm font-semibold text-foreground transition-colors focus-ring press-feedback md:hover:bg-border/60"
              >
                <ListChecks size={15} aria-hidden="true" />
                Manage ranges
              </button>
            </div>
          </div>
        ) : rangeCount === 1 ? (
          (() => {
            const steps = resolvedStepRanges[0];
            const rangeDetails = resolvedRangeDetailsBySteps?.[steps];
            const breakdown = rangeDetails?.breakdown ?? { total: 0 };
            const targetCalories = rangeDetails?.targetCalories ?? 0;
            const difference = rangeDetails?.difference ?? 0;
            const isActive = isSelectedRange?.(steps);
            const isTarget = activeStepRange === steps;
            const meta = stepMetaByRange[steps];
            const stepBurn = Math.round(
              Number(breakdown.stepCalories ?? meta?.calories) || 0
            );

            return (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => onOpenBreakdown?.(steps)}
                  className={`group w-full text-left bg-surface-highlight/50 rounded-xl p-4 md:p-5 transition-all border pressable-card focus-ring ${
                    isActive
                      ? 'ring-2 ring-accent-blue border-accent-blue/50 bg-surface-highlight/90'
                      : isTarget
                        ? 'border-accent-blue/40 md:hover:bg-border/60'
                        : 'border-border/50 md:hover:bg-border/60'
                  }`}
                  aria-expanded={isActive}
                  aria-label={`View calorie breakdown for ${steps} steps`}
                >
                  <div className="flex items-stretch justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-foreground font-bold text-xl tabular-nums">
                          {steps}
                          <span className="text-muted text-sm font-normal ml-1.5">
                            steps
                          </span>
                        </p>
                        {isTarget && (
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue">
                            Active target
                          </span>
                        )}
                      </div>
                      <p className="text-muted text-sm tabular-nums mt-1">
                        Estimated step burn:{' '}
                        <span className="text-accent-green font-semibold">
                          {units.energy.format(stepBurn, { signed: true })}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-col items-end justify-between shrink-0 gap-1.5">
                      <div className="text-right">
                        <p className="text-foreground text-2xl font-bold tabular-nums leading-none whitespace-nowrap">
                          {units.energy.value(targetCalories)}
                          <span className="text-sm font-medium text-muted ml-1">
                            {units.energy.unit}
                          </span>
                        </p>
                        <p className="text-muted text-xs font-medium mt-1">
                          Target
                        </p>
                      </div>
                      <Info
                        size={16}
                        aria-hidden="true"
                        className={
                          isActive
                            ? 'text-accent-blue/80'
                            : 'text-muted md:group-hover:text-accent-blue/80'
                        }
                      />
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-border/50 flex items-center justify-between gap-2 text-sm">
                    <p className="text-muted tabular-nums">
                      TDEE: {units.energy.value(breakdown.total)}{' '}
                      {units.energy.unit}
                      {difference !== 0 && (
                        <span className="ml-1 font-semibold text-muted">
                          {units.energy.value(difference, { signed: true })}{' '}
                          {units.energy.unit}
                        </span>
                      )}
                    </p>
                    <span className="inline-flex items-center gap-0.5 text-accent-blue/80 font-medium shrink-0">
                      <span>Breakdown</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onManageStepRanges}
                  aria-label="Add step range or load a preset"
                  title="Add step range or load a preset"
                  className="w-full rounded-xl border border-dashed border-border bg-surface-highlight/25 px-4 py-2.5 text-muted flex items-center justify-center transition-colors focus-ring pressable-inline md:hover:text-foreground md:hover:border-accent-blue/40"
                >
                  <Plus size={18} aria-hidden="true" />
                </button>
              </div>
            );
          })()
        ) : rangeCount <= 3 ? (
          <div className="space-y-2.5">
            <AnimatePresence initial={false}>
              {resolvedStepRanges.map((steps) => {
                const rangeDetails = resolvedRangeDetailsBySteps?.[steps];
                const breakdown = rangeDetails?.breakdown ?? { total: 0 };
                const targetCalories = rangeDetails?.targetCalories ?? 0;
                const difference = rangeDetails?.difference ?? 0;
                const isActive = isSelectedRange?.(steps);
                const isTarget = activeStepRange === steps;
                const meta = stepMetaByRange[steps];
                const stepBurn = Math.round(
                  Number(breakdown.stepCalories ?? meta?.calories) || 0
                );

                return (
                  <motion.div
                    key={steps}
                    layout={reduceMotion ? false : 'position'}
                    initial={rowItemMotion.initial}
                    animate={rowItemMotion.animate}
                    exit={rowItemMotion.exit}
                    transition={rowItemMotion.transition}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenBreakdown?.(steps)}
                      className={`group w-full text-left bg-surface-highlight/50 rounded-xl p-3.5 md:p-4 transition-all border pressable-card focus-ring flex items-stretch justify-between gap-3 ${
                        isActive
                          ? 'ring-2 ring-accent-blue border-accent-blue/50 bg-surface-highlight/90'
                          : isTarget
                            ? 'border-accent-blue/40 md:hover:bg-border/60'
                            : 'border-border/50 md:hover:bg-border/60'
                      }`}
                      aria-expanded={isActive}
                      aria-label={`View calorie breakdown for ${steps} steps`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <p className="text-foreground font-bold text-xl tabular-nums truncate">
                            {steps}
                          </p>
                          {isTarget && (
                            <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue">
                              Active
                            </span>
                          )}
                        </div>
                        <p className="text-muted text-sm tabular-nums mt-0.5">
                          Estimated step burn:{' '}
                          <span className="text-accent-green font-semibold">
                            {units.energy.format(stepBurn, { signed: true })}
                          </span>
                        </p>
                        <p className="text-muted text-sm tabular-nums mt-0.5">
                          TDEE: {units.energy.value(breakdown.total)}{' '}
                          {units.energy.unit}
                          {difference !== 0 && (
                            <span className="ml-1 font-semibold text-muted">
                              {units.energy.value(difference, {
                                signed: true,
                              })}{' '}
                              {units.energy.unit}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-col items-end justify-between shrink-0 gap-2">
                        <div className="text-right">
                          <p className="text-foreground text-2xl font-bold tabular-nums leading-none whitespace-nowrap">
                            {units.energy.value(targetCalories)}
                            <span className="text-sm font-medium text-muted ml-1">
                              {units.energy.unit}
                            </span>
                          </p>
                          <p className="text-muted text-xs font-medium mt-1">
                            Target
                          </p>
                        </div>
                        <Info
                          size={16}
                          aria-hidden="true"
                          className={
                            isActive
                              ? 'text-accent-blue/80'
                              : 'text-muted md:group-hover:text-accent-blue/80'
                          }
                        />
                      </div>
                    </button>
                  </motion.div>
                );
              })}
            </AnimatePresence>

            <button
              type="button"
              onClick={onManageStepRanges}
              aria-label="Add step range or load a preset"
              title="Add step range or load a preset"
              className="w-full rounded-xl border border-dashed border-border bg-surface-highlight/25 px-4 py-2.5 text-muted flex items-center justify-center transition-colors focus-ring pressable-inline md:hover:text-foreground md:hover:border-accent-blue/40"
            >
              <Plus size={18} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {resolvedStepRanges.map((steps) => {
              const rangeDetails = resolvedRangeDetailsBySteps?.[steps];
              const breakdown = rangeDetails?.breakdown ?? { total: 0 };
              const targetCalories = rangeDetails?.targetCalories ?? 0;
              const difference = rangeDetails?.difference ?? 0;
              const isActive = isSelectedRange?.(steps);
              const isTarget = activeStepRange === steps;

              return (
                <button
                  key={steps}
                  type="button"
                  onClick={() => onOpenBreakdown?.(steps)}
                  className={`group relative w-full text-left bg-surface-highlight/50 rounded-xl p-4 transition-all border active:scale-[0.99] pressable-card focus-ring ${
                    isActive
                      ? 'ring-2 ring-accent-blue border-accent-blue/50 bg-surface-highlight/90'
                      : isTarget
                        ? 'border-accent-blue/40 md:hover:bg-border'
                        : 'border-border/50 md:hover:bg-border'
                  }`}
                  aria-expanded={isActive}
                  aria-label={`View calorie breakdown for ${steps} steps`}
                >
                  <div className="flex items-start justify-between gap-1.5 mb-2">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <p className="text-foreground font-bold text-lg tabular-nums leading-tight truncate">
                        {steps}
                        <span className="text-muted text-sm font-normal ml-1">
                          steps
                        </span>
                      </p>
                      {isTarget && (
                        <span className="text-xs font-semibold px-1.5 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue leading-none">
                          Active
                        </span>
                      )}
                    </div>
                    <Info
                      size={16}
                      aria-hidden="true"
                      className={`shrink-0 ${
                        isActive
                          ? 'text-accent-blue/80'
                          : 'text-muted md:group-hover:text-accent-blue/80'
                      }`}
                    />
                  </div>
                  <div className="bg-primary rounded-xl px-3 py-4 mb-2 text-center flex flex-col items-center justify-center">
                    <p className="text-primary-foreground text-2xl font-bold tabular-nums leading-tight">
                      {units.energy.value(targetCalories)}
                      <span className="text-sm font-medium text-primary-foreground/90 ml-1">
                        {units.energy.unit}
                      </span>
                    </p>
                    <p className="text-primary-foreground/90 text-xs font-medium mt-0.5">
                      Target
                    </p>
                  </div>
                  <p className="text-muted text-sm tabular-nums">
                    TDEE: {units.energy.value(breakdown.total)}
                    {difference !== 0 && (
                      <span className="ml-1 font-semibold text-muted">
                        {units.energy.value(difference, { signed: true })}{' '}
                        {units.energy.unit}
                      </span>
                    )}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* When LiveStepsCard occupies the hero slot, render StepEstimatorCard below */}
      {showLiveStepCard && (
        <StepEstimatorCard
          variant="card"
          selectedGoal={selectedGoal}
          selectedDay={selectedDay}
          stepGoal={resolvedStepGoal}
          stepRanges={resolvedStepRanges}
          tefContext={quickEstimateTefContext}
          adaptiveThermogenesisMode={adaptiveThermogenesisMode}
          calculateTargetForGoal={calculateTargetForGoal}
          calcDeps={calcDeps}
          onOpenBreakdown={onOpenBreakdown}
          onAddStepRange={store.addStepRange}
        />
      )}

      {/* Option C: Compact Across-Goals Target Comparison */}
      <GoalComparisonCard
        selectedGoal={selectedGoal}
        selectedDay={selectedDay}
        goals={resolvedGoals}
        referenceStepTarget={referenceStepTarget}
        tefContext={quickEstimateTefContext}
        adaptiveThermogenesisMode={adaptiveThermogenesisMode}
        calculateTargetForGoal={calculateTargetForGoal}
        calcDeps={calcDeps}
        onOpenBreakdown={onOpenBreakdown}
      />
    </div>
  );
});
