import React, { memo, useCallback, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  Footprints,
  Info,
  ListChecks,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { goals as baseGoals } from '../../../../constants/goals/goals';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import { useUnits } from '../../../../hooks/useUnits';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode';
import {
  DEFAULT_STEP_RANGES,
  getStepDetails,
} from '../../../../utils/calculations/steps';
import { ModalShell } from '../../common/ModalShell';
import { LiveStepsCard, isStepCardVisible } from '../../common/LiveStepsCard';
import {
  GoalComparisonCard,
  StepEstimatorCard,
} from '../../common/CalorieMapCompanionCards';

const RANGE_EASE = [0.32, 0.72, 0, 1];

// Module-scope static map (hoisted out of the component body so render does not
// rebuild the literal per render).
const GOAL_TEXT_CLASSES = {
  aggressive_bulk: 'text-accent-purple',
  bulking: 'text-accent-green',
  maintenance: 'text-accent-blue/80',
  cutting: 'text-accent-yellow',
  aggressive_cut: 'text-accent-orange',
};

const GOAL_TILE_CLASSES = {
  aggressive_bulk: 'bg-accent-purple/15',
  bulking: 'bg-accent-green/15',
  maintenance: 'bg-accent-blue/15',
  cutting: 'bg-accent-yellow/15',
  aggressive_cut: 'bg-accent-orange/15',
};

// Memoized: the orchestrator's local state churn (modal opens, drafts,
// pickers) re-renders its whole tree; props stay stable when closed.
export const CalorieMapModal = memo(function CalorieMapModal({
  isOpen,
  isClosing,
  onClose,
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
  const resolvedGoalMeta =
    resolvedGoals[selectedGoal] ?? baseGoals[selectedGoal];
  const GoalIcon = resolvedGoalMeta?.icon ?? Flame;
  const goalTextClass =
    GOAL_TEXT_CLASSES[selectedGoal] ?? 'text-accent-blue/80';
  const goalTileClass = GOAL_TILE_CLASSES[selectedGoal] ?? 'bg-accent-blue/15';
  const isTrainingDay = selectedDay === 'training';
  const dayLabel = isTrainingDay ? 'Training Day' : 'Rest Day';
  const dayPillClass = isTrainingDay
    ? 'border-accent-blue/25 bg-accent-blue/10 text-accent-blue'
    : 'border-accent-indigo/25 bg-accent-indigo/10 text-accent-indigo';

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

  const referenceStepsLabel = useMemo(() => {
    if (typeof referenceStepTarget.value === 'number') {
      return `${Math.round(referenceStepTarget.value).toLocaleString()} ${
        referenceStepTarget.suffix ?? 'steps'
      }`;
    }
    return `${referenceStepTarget.value} steps`;
  }, [referenceStepTarget]);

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
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      fullHeight
      overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch!"
      contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] modal-content-fullscreen"
    >
      {/* Sticky fullscreen header bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onClose?.()}
            aria-label="Back"
            className="p-2 -ml-2 rounded-lg text-muted md:hover:text-foreground md:hover:bg-surface-highlight transition-colors pressable-inline focus-ring shrink-0"
          >
            <ChevronLeft size={24} />
          </button>
          <h1 className="text-xl font-bold text-foreground leading-tight truncate">
            Calorie Map
          </h1>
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
            className="group/btn flex items-center justify-center gap-2 rounded-l-xl px-3.5 py-2 font-semibold transition-colors active:bg-white/15 focus-ring md:hover:bg-white/10"
          >
            <Flame
              size={18}
              aria-hidden="true"
              className="transition-transform group-active/btn:scale-90"
            />
            <span className="hidden md:inline text-sm transition-transform group-active/btn:scale-95">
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
            className="group/btn flex items-center justify-center gap-2 rounded-r-xl px-3.5 py-2 font-semibold transition-colors active:bg-white/15 focus-ring md:hover:bg-white/10"
          >
            <ListChecks
              size={18}
              aria-hidden="true"
              className="transition-transform group-active/btn:scale-90"
            />
            <span className="hidden md:inline text-sm transition-transform group-active/btn:scale-95">
              Ranges
            </span>
          </button>
        </div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-4 py-5 pb-10 space-y-6">
        {/* Goal & day context — compact summary card */}
        <div className="bg-surface rounded-2xl px-4 py-3.5 border border-border shadow-lg flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${goalTileClass}`}
            >
              <GoalIcon
                size={18}
                className={goalTextClass}
                aria-hidden="true"
              />
            </div>
            <div className="min-w-0">
              <p className="text-foreground font-bold text-base leading-tight truncate">
                {resolvedGoalMeta?.label ?? 'Maintenance'}
              </p>
              <p className="text-muted text-xs leading-tight truncate mt-0.5">
                {resolvedGoalMeta?.desc ?? 'At TDEE'} · {referenceStepsLabel}
              </p>
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold leading-none ${dayPillClass}`}
          >
            {dayLabel}
          </span>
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
            showUnavailableFallback={false}
            className="shadow-lg"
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

        {/* Quick Estimates — each range card stands on its own (no enclosing card) */}
        <section aria-label="Quick Estimates" className="space-y-3">
          {/* Step Range Section Header */}
          {rangeCount > 0 && (
            <div className="flex items-center gap-2">
              <div className="h-px flex-1 bg-surface-highlight" />
              <span className="text-muted text-xs font-semibold uppercase tracking-wider">
                Quick Estimates
              </span>
              <div className="h-px flex-1 bg-surface-highlight" />
            </div>
          )}

          {/* Adaptive Step Ranges Layout: 0 empty / 1 featured / 2-3 rows / 4+ grid */}
          {rangeCount === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface px-5 py-7 text-center">
              <Footprints
                size={26}
                className="text-muted mx-auto mb-2"
                aria-hidden="true"
              />
              <p className="text-foreground text-base font-semibold">
                No step ranges configured
              </p>
              <p className="text-muted text-sm mt-1 max-w-[34ch] mx-auto leading-relaxed">
                Add a step count or restore the default ladder to compare
                calorie targets at a glance.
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
                    className={`group w-full text-left bg-surface rounded-2xl p-4 md:p-5 transition-all border shadow-lg pressable-card focus-ring ${
                      isActive
                        ? 'ring-2 ring-accent-blue border-accent-blue/50'
                        : isTarget
                          ? 'border-accent-blue/40 md:hover:border-accent-blue/60'
                          : 'border-border md:hover:border-accent-blue/40'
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
                    className="w-full rounded-2xl border border-dashed border-border bg-surface px-4 py-2.5 text-muted flex items-center justify-center transition-colors focus-ring pressable-inline md:hover:text-foreground md:hover:border-accent-blue/40"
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
                        className={`group w-full text-left bg-surface rounded-2xl p-3.5 md:p-4 transition-all border shadow-lg pressable-card focus-ring flex items-stretch justify-between gap-3 ${
                          isActive
                            ? 'ring-2 ring-accent-blue border-accent-blue/50'
                            : isTarget
                              ? 'border-accent-blue/40 md:hover:border-accent-blue/60'
                              : 'border-border md:hover:border-accent-blue/40'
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
                className="w-full rounded-2xl border border-dashed border-border bg-surface px-4 py-2.5 text-muted flex items-center justify-center transition-colors focus-ring pressable-inline md:hover:text-foreground md:hover:border-accent-blue/40"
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
                    className={`group relative w-full text-left bg-surface rounded-2xl p-4 transition-all border shadow-lg active:scale-[0.99] pressable-card focus-ring ${
                      isActive
                        ? 'ring-2 ring-accent-blue border-accent-blue/50'
                        : isTarget
                          ? 'border-accent-blue/40 md:hover:border-accent-blue/60'
                          : 'border-border md:hover:border-accent-blue/40'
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
                    <div className="bg-primary rounded-2xl px-3 py-4 mb-2 text-center flex flex-col items-center justify-center">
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
        </section>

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

        {/* Across-Goals Target Comparison */}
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
    </ModalShell>
  );
});
