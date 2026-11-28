import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion, useSpring } from 'framer-motion';
import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  Footprints,
  Info,
  Layers,
  Minus,
  Plus,
} from 'lucide-react';
import { goals as baseGoals } from '../../../constants/goals/goals';
import {
  GOAL_KEYS,
  kcalPerDayToKgPerWeek,
} from '../../../constants/goals/goalDefinitions';
import { useUnits } from '../../../hooks/useUnits';
import { useAnimatedModal } from '../../../hooks/useAnimatedModal';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode';
import { NumericValuePickerModal } from '../modals/pickers/NumericValuePickerModal';
import { KM_PER_MILE } from '../../../utils/units/unitFormatter';
import {
  STEP_RANGE_MAX_STEPS,
  STEP_RANGE_MIN_STEPS,
  STEP_RANGE_NUDGE_INCREMENT,
  STEP_RANGE_WHEEL_INCREMENT,
  buildStepRangeLabel,
  findMatchingStepRange,
} from '../../../utils/calculations/steps';

const ESTIMATOR_MIN_STEPS = 0;
const ESTIMATOR_MAX_STEPS = STEP_RANGE_MAX_STEPS;

const INSTRUMENT_EASE = [0.32, 0.72, 0, 1];
const NUMBER_SPRING = { stiffness: 340, damping: 32, mass: 0.55 };
const PILL_SPRING = { type: 'spring', stiffness: 440, damping: 36 };

const clampEstimatorSteps = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return 10000;
  }
  const snapped =
    Math.round(numeric / STEP_RANGE_WHEEL_INCREMENT) *
    STEP_RANGE_WHEEL_INCREMENT;
  return Math.min(Math.max(snapped, ESTIMATOR_MIN_STEPS), ESTIMATOR_MAX_STEPS);
};

const formatWheelSteps = (value) => Math.round(Number(value)).toLocaleString();

const formatStepsBadge = (reference) => {
  if (!reference) return '10,000 steps';
  if (typeof reference.value === 'number') {
    return `${Math.round(reference.value).toLocaleString()} ${reference.suffix ?? 'steps'}`;
  }
  return `${reference.value} steps`;
};

const formatWeeklyRate = (kcalDelta, bodyWeight) => {
  const kgPerWeek = kcalPerDayToKgPerWeek(kcalDelta);
  if (!Number.isFinite(kgPerWeek) || Math.abs(kgPerWeek) < 0.01) {
    return 'Hold steady';
  }
  const converted = bodyWeight.toNumber(kgPerWeek);
  if (converted == null) {
    return 'Hold steady';
  }
  const sign = converted > 0 ? '+' : '−';
  return `~${sign}${Math.abs(converted).toFixed(2)} ${bodyWeight.linearUnit}/wk`;
};

/**
 * Spring-interpolated numeric readout that updates its DOM textContent
 * directly on spring frames (zero per-frame React re-renders, interruptible
 * mid-flight, instant under reduced motion).
 */
const AnimatedNumber = ({ value, format, className = '' }) => {
  const reduceMotion = useReducedMotionPreference();
  const numeric = Number.isFinite(Number(value)) ? Number(value) : 0;
  const spring = useSpring(numeric, NUMBER_SPRING);
  const spanRef = useRef(null);
  const formatRef = useRef(format);
  const [initialText] = useState(() => format(numeric));

  useEffect(() => {
    formatRef.current = format;
    if (spanRef.current) {
      spanRef.current.textContent = format(spring.get());
    }
  }, [format, spring]);

  useEffect(() => {
    const unsubscribe = spring.on('change', (latest) => {
      if (spanRef.current) {
        spanRef.current.textContent = formatRef.current(latest);
      }
    });
    return unsubscribe;
  }, [spring]);

  useEffect(() => {
    if (reduceMotion) {
      spring.jump(numeric);
      if (spanRef.current) {
        spanRef.current.textContent = formatRef.current(numeric);
      }
    } else {
      spring.set(numeric);
    }
  }, [numeric, reduceMotion, spring]);

  return (
    <span ref={spanRef} className={className}>
      {initialText}
    </span>
  );
};

/**
 * Option A — Swipe-Safe Interactive Step Estimator.
 * Uses tap-only ±1k steppers, a vertical wheel picker (NumericValuePickerModal),
 * and quick preset chips so it never fights horizontal screen swipes.
 *
 * `variant="hero"` renders inside the top Calorie Map card when there is no
 * live step card; `variant="card"` renders as a standalone companion card.
 */
export const StepEstimatorCard = memo(function StepEstimatorCard({
  variant = 'card',
  selectedGoal,
  selectedDay,
  stepGoal = 10000,
  stepRanges = [],
  tefContext,
  adaptiveThermogenesisMode = 'off',
  calculateTargetForGoal,
  calcDeps,
  onOpenBreakdown,
  onAddStepRange,
}) {
  const units = useUnits();
  const reduceMotion = useReducedMotionPreference();
  const wheelModal = useAnimatedModal(false, 220);
  const [estimatedSteps, setEstimatedSteps] = useState(() =>
    clampEstimatorSteps(stepGoal || 10000)
  );
  const isHero = variant === 'hero';
  const isTrainingDay = selectedDay === 'training';

  const details = useMemo(() => {
    if (typeof calculateTargetForGoal !== 'function') {
      return null;
    }
    return calculateTargetForGoal(estimatedSteps, isTrainingDay, selectedGoal, {
      tefContext,
      adaptiveThermogenesisContext: { mode: adaptiveThermogenesisMode },
    });
    // calcDeps carries the reactive store state read inside calculateTargetForGoal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    adaptiveThermogenesisMode,
    calcDeps,
    calculateTargetForGoal,
    estimatedSteps,
    isTrainingDay,
    selectedGoal,
    tefContext,
  ]);

  const breakdown = details?.breakdown ?? { total: 0, stepCalories: 0 };
  const targetCalories = details?.targetCalories ?? 0;
  const difference = details?.difference ?? 0;
  const stepCalories = Math.round(Number(breakdown.stepCalories) || 0);
  const deductedSteps = Math.round(Number(breakdown.deductedSteps) || 0);
  const stepDetails = breakdown.stepDetails ?? {};
  const milesToUnit = KM_PER_MILE / units.distance.kmPerUnit;
  const distanceValue = (Number(stepDetails.distanceMiles) || 0) * milesToUnit;

  const candidateLabel = useMemo(() => {
    if (estimatedSteps < STEP_RANGE_MIN_STEPS) {
      return null;
    }
    return buildStepRangeLabel({
      mode: 'exact',
      primarySteps: estimatedSteps,
    });
  }, [estimatedSteps]);

  const existingMatch = useMemo(
    () =>
      candidateLabel ? findMatchingStepRange(stepRanges, candidateLabel) : null,
    [candidateLabel, stepRanges]
  );

  const handleNudge = (delta) => {
    setEstimatedSteps((prev) => {
      const next =
        delta > 0
          ? Math.floor(prev / STEP_RANGE_NUDGE_INCREMENT) *
              STEP_RANGE_NUDGE_INCREMENT +
            STEP_RANGE_NUDGE_INCREMENT
          : Math.ceil(prev / STEP_RANGE_NUDGE_INCREMENT) *
              STEP_RANGE_NUDGE_INCREMENT -
            STEP_RANGE_NUDGE_INCREMENT;
      return clampEstimatorSteps(next);
    });
  };

  const handleWheelSave = (pickedValue) => {
    setEstimatedSteps(clampEstimatorSteps(pickedValue));
    wheelModal.requestClose();
  };

  const formatSteps = useCallback((v) => Math.round(v).toLocaleString(), []);
  const formatDistance = useCallback(
    (v) => `${Math.max(0, v).toFixed(1)} ${units.distance.unit}`,
    [units.distance.unit]
  );
  const formatEnergyValue = useCallback(
    (v) => units.energy.value(Math.round(v)),
    [units.energy]
  );
  const formatSignedEnergyValue = useCallback(
    (v) => units.energy.value(Math.round(v), { signed: true }),
    [units.energy]
  );

  const actionState = !candidateLabel
    ? 'min'
    : existingMatch
      ? 'saved'
      : 'save';

  const actionSwapMotion = reduceMotion
    ? {
        initial: false,
        animate: { opacity: 1, scale: 1 },
        exit: undefined,
        transition: { duration: 0 },
      }
    : {
        initial: { opacity: 0, scale: 0.92 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 0.92 },
        transition: { duration: 0.16, ease: INSTRUMENT_EASE },
      };

  const containerClass = isHero
    ? 'w-full bg-surface-highlight/60 rounded-2xl p-4 border border-border/50 mb-4'
    : 'bg-surface rounded-2xl p-5 border border-border shadow-lg';

  const controlSurfaceClass = isHero
    ? 'bg-surface/80 border-border/60'
    : 'bg-surface-highlight border-border';

  const tileSurfaceClass = isHero
    ? 'bg-surface/80 border-border/40'
    : 'bg-surface-highlight/50 border-border/50';

  return (
    <section aria-label="Step Estimator" className={containerClass}>
      {/* Row 1: Title + distance + morphing Save action */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Footprints
            className="text-accent-blue shrink-0"
            size={20}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-foreground leading-tight truncate">
              Step Estimator
            </h2>
            <p className="text-muted text-sm tabular-nums leading-snug truncate">
              <AnimatedNumber value={distanceValue} format={formatDistance} />
              {deductedSteps > 0 &&
                ` · −${deductedSteps.toLocaleString()} overlap`}
            </p>
          </div>
        </div>

        <div className="shrink-0">
          <AnimatePresence mode="wait" initial={false}>
            {actionState === 'save' && typeof onAddStepRange === 'function' ? (
              <motion.button
                key={`save-${candidateLabel}`}
                type="button"
                initial={actionSwapMotion.initial}
                animate={actionSwapMotion.animate}
                exit={actionSwapMotion.exit}
                transition={actionSwapMotion.transition}
                whileTap={reduceMotion ? undefined : { scale: 0.94 }}
                onClick={() => onAddStepRange(candidateLabel)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-accent-blue/35 bg-accent-blue/15 px-3 py-1.5 text-sm font-semibold text-accent-blue transition-colors focus-ring md:hover:bg-accent-blue/25"
              >
                <Plus size={15} aria-hidden="true" />
                <span className="tabular-nums">Save {candidateLabel}</span>
              </motion.button>
            ) : actionState === 'saved' ? (
              <motion.span
                key={`saved-${existingMatch}`}
                initial={actionSwapMotion.initial}
                animate={actionSwapMotion.animate}
                exit={actionSwapMotion.exit}
                transition={actionSwapMotion.transition}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium text-muted ${tileSurfaceClass}`}
              >
                <Check
                  size={15}
                  className="text-accent-green"
                  aria-hidden="true"
                />
                <span className="tabular-nums">Saved {existingMatch}</span>
              </motion.span>
            ) : (
              <motion.span
                key="min-steps"
                initial={actionSwapMotion.initial}
                animate={actionSwapMotion.animate}
                exit={actionSwapMotion.exit}
                transition={actionSwapMotion.transition}
                className="inline-flex items-center rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted"
              >
                Min 1k to save
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Row 2: Swipe-safe ±1k stepper + vertical wheel picker button */}
      <div className="flex items-center gap-2 mb-3">
        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.92 }}
          onClick={() => handleNudge(-STEP_RANGE_NUDGE_INCREMENT)}
          disabled={estimatedSteps <= ESTIMATOR_MIN_STEPS}
          aria-label="Decrease estimated steps"
          className={`h-11 w-11 shrink-0 rounded-xl border text-foreground flex items-center justify-center transition-colors focus-ring md:hover:border-muted/50 disabled:opacity-40 disabled:cursor-not-allowed ${controlSurfaceClass}`}
        >
          <Minus size={18} aria-hidden="true" />
        </motion.button>

        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.985 }}
          onClick={wheelModal.open}
          aria-label={`Choose estimated steps, currently ${estimatedSteps.toLocaleString()}`}
          className={`flex-1 min-w-0 h-11 rounded-xl border px-3.5 flex items-center justify-between gap-2 text-left transition-colors focus-ring md:hover:border-muted/50 ${controlSurfaceClass}`}
        >
          <span className="flex items-baseline gap-1.5 min-w-0 truncate">
            <AnimatedNumber
              value={estimatedSteps}
              format={formatSteps}
              className="text-foreground font-bold text-xl tabular-nums leading-none"
            />
            <span className="text-muted text-sm">steps</span>
          </span>
          <ChevronsUpDown
            size={16}
            className="text-muted shrink-0"
            aria-hidden="true"
          />
        </motion.button>

        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.92 }}
          onClick={() => handleNudge(STEP_RANGE_NUDGE_INCREMENT)}
          disabled={estimatedSteps >= ESTIMATOR_MAX_STEPS}
          aria-label="Increase estimated steps"
          className={`h-11 w-11 shrink-0 rounded-xl border text-foreground flex items-center justify-center transition-colors focus-ring md:hover:border-muted/50 disabled:opacity-40 disabled:cursor-not-allowed ${controlSurfaceClass}`}
        >
          <Plus size={18} aria-hidden="true" />
        </motion.button>
      </div>

      {/* Row 3: Two-tile readout matching LiveStepsCard grammar */}
      <div className="grid grid-cols-2 gap-3">
        <div className={`rounded-xl border px-3.5 py-3 ${tileSurfaceClass}`}>
          <p className="text-xs font-medium text-muted">Step Burn</p>
          <p className="text-accent-green font-bold text-2xl tabular-nums leading-tight mt-0.5">
            <AnimatedNumber
              value={stepCalories}
              format={formatSignedEnergyValue}
            />
            <span className="text-sm font-medium text-accent-green/90 ml-1">
              {units.energy.unit}
            </span>
          </p>
          <p className="text-muted text-xs tabular-nums leading-tight mt-0.5 truncate">
            TDEE{' '}
            <AnimatedNumber
              value={breakdown.total}
              format={formatEnergyValue}
            />{' '}
            {units.energy.unit}
          </p>
        </div>

        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.985 }}
          onClick={() =>
            onOpenBreakdown?.({
              steps: estimatedSteps,
              tefContext,
              adaptiveThermogenesisContext: {
                mode: adaptiveThermogenesisMode,
              },
            })
          }
          aria-label={`View calorie breakdown for ${estimatedSteps.toLocaleString()} estimated steps`}
          className="bg-primary rounded-xl px-3.5 py-3 text-left relative focus-ring md:hover:brightness-110 transition-all"
        >
          <Info
            size={14}
            className="absolute top-3 right-3 text-primary-foreground/75"
            aria-hidden="true"
          />
          <p className="text-xs font-semibold text-primary-foreground/85">
            Target
          </p>
          <p className="text-primary-foreground font-bold text-2xl tabular-nums leading-tight mt-0.5">
            <AnimatedNumber value={targetCalories} format={formatEnergyValue} />
            <span className="text-sm font-medium text-primary-foreground/90 ml-1">
              {units.energy.unit}
            </span>
          </p>
          <p className="text-primary-foreground/85 text-xs tabular-nums leading-tight mt-0.5 truncate">
            {difference === 0
              ? 'At TDEE'
              : `${units.energy.value(difference, { signed: true })} ${units.energy.unit}`}
          </p>
        </motion.button>
      </div>

      <NumericValuePickerModal
        isOpen={wheelModal.isOpen}
        isClosing={wheelModal.isClosing}
        title="Estimated Steps"
        value={estimatedSteps}
        min={ESTIMATOR_MIN_STEPS}
        max={ESTIMATOR_MAX_STEPS}
        step={STEP_RANGE_WHEEL_INCREMENT}
        unitLabel="Steps"
        formatOption={formatWheelSteps}
        onCancel={wheelModal.requestClose}
        onSave={handleWheelSave}
      />
    </section>
  );
});

/**
 * Option C — Compact Across-Goals Target Comparison.
 * Holds one reference step count steady and compares all five Goals for
 * today's day type. Tapping any goal glides the shared selection highlight
 * onto it and unfolds its weekly rate & delta vs current target.
 */
export const GoalComparisonCard = memo(function GoalComparisonCard({
  selectedGoal,
  selectedDay,
  goals,
  referenceStepTarget,
  tefContext,
  adaptiveThermogenesisMode = 'off',
  calculateTargetForGoal,
  calcDeps,
  onOpenBreakdown,
}) {
  const units = useUnits();
  const reduceMotion = useReducedMotionPreference();
  const resolvedGoals = goals ?? baseGoals;

  // Expanded goal row for inline weekly-rate inspection.
  const [expandedGoalKey, setExpandedGoalKey] = useState(null);

  const refSteps = referenceStepTarget?.value ?? 10000;
  const refBadgeLabel = formatStepsBadge(referenceStepTarget);
  const isTrainingDay = selectedDay === 'training';
  const dayLabel = isTrainingDay ? 'Training Day' : 'Rest Day';

  const goalRows = useMemo(() => {
    if (typeof calculateTargetForGoal !== 'function') {
      return [];
    }
    const options = {
      tefContext,
      adaptiveThermogenesisContext: { mode: adaptiveThermogenesisMode },
    };
    return GOAL_KEYS.map((goalKey) => {
      const result = calculateTargetForGoal(
        refSteps,
        isTrainingDay,
        goalKey,
        options
      );
      const goalMeta = resolvedGoals?.[goalKey] ?? baseGoals[goalKey];
      return {
        goalKey,
        label: goalMeta?.label ?? goalKey,
        dotClass: goalMeta?.color ?? 'bg-accent-blue',
        targetCalories: result?.targetCalories ?? 0,
        difference: result?.difference ?? 0,
        isCurrent: goalKey === selectedGoal,
      };
    });
    // calcDeps carries the reactive store state read inside calculateTargetForGoal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    adaptiveThermogenesisMode,
    calcDeps,
    calculateTargetForGoal,
    isTrainingDay,
    refSteps,
    resolvedGoals,
    selectedGoal,
    tefContext,
  ]);

  const currentTargetCalories =
    goalRows.find((row) => row.isCurrent)?.targetCalories ?? 0;

  const formatEnergyValue = useCallback(
    (v) => units.energy.value(Math.round(v)),
    [units.energy]
  );

  const activeHighlightKey = expandedGoalKey ?? selectedGoal;

  const drawerMotion = reduceMotion
    ? {
        initial: false,
        animate: { height: 'auto', opacity: 1 },
        exit: undefined,
        transition: { duration: 0 },
      }
    : {
        initial: { height: 0, opacity: 0 },
        animate: { height: 'auto', opacity: 1 },
        exit: { height: 0, opacity: 0 },
        transition: {
          height: { duration: 0.22, ease: INSTRUMENT_EASE },
          opacity: { duration: 0.16, ease: 'easeOut' },
        },
      };

  return (
    <section
      aria-label="Target Comparison"
      className="bg-surface rounded-2xl p-4 md:p-5 border border-border shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Layers
            className="text-accent-blue shrink-0"
            size={20}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-foreground leading-tight truncate">
              Target Comparison
            </h2>
            <p className="text-muted text-sm leading-snug">
              Across goals · {dayLabel}
            </p>
          </div>
        </div>

        <motion.button
          type="button"
          whileTap={reduceMotion ? undefined : { scale: 0.96 }}
          onClick={() =>
            onOpenBreakdown?.({
              steps: refSteps,
              tefContext,
              adaptiveThermogenesisContext: {
                mode: adaptiveThermogenesisMode,
              },
            })
          }
          className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 px-3 py-1 text-xs font-semibold text-accent-blue tabular-nums transition-colors focus-ring md:hover:bg-accent-blue/20"
          aria-label={`View breakdown at ${refBadgeLabel}`}
        >
          <span>At {refBadgeLabel}</span>
          <Info size={13} aria-hidden="true" />
        </motion.button>
      </div>

      <ul className="space-y-1.5" aria-label="Calorie targets across goals">
        {goalRows.map((row) => {
          const isExpanded = expandedGoalKey === row.goalKey;
          const isHighlighted = activeHighlightKey === row.goalKey;
          const deltaVsCurrent = Math.round(
            row.targetCalories - currentTargetCalories
          );
          const weeklyRate = formatWeeklyRate(row.difference, units.bodyWeight);

          return (
            <li key={row.goalKey} className="relative">
              {isHighlighted && (
                <motion.div
                  layoutId="calorie-map-goal-highlight"
                  transition={reduceMotion ? { duration: 0 } : PILL_SPRING}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-xl border border-accent-blue/40 bg-surface-highlight/70"
                />
              )}

              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() =>
                  setExpandedGoalKey((prev) =>
                    prev === row.goalKey ? null : row.goalKey
                  )
                }
                className={`relative z-10 w-full text-left rounded-xl px-3 py-2 border transition-colors focus-ring ${
                  isHighlighted
                    ? 'border-transparent'
                    : 'border-border/35 bg-surface-highlight/25 md:hover:bg-surface-highlight/45'
                }`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-2.5 w-2.5 rounded-full shrink-0 ${row.dotClass}`}
                      aria-hidden="true"
                    />
                    <span className="text-base font-semibold text-foreground truncate">
                      {row.label}
                    </span>
                    {row.isCurrent && (
                      <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue leading-none">
                        Current
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 tabular-nums whitespace-nowrap">
                    <span className="text-sm text-muted">
                      {row.difference === 0
                        ? 'TDEE'
                        : units.energy.value(row.difference, { signed: true })}
                    </span>
                    <span className="text-base font-bold text-foreground text-right">
                      <AnimatedNumber
                        value={row.targetCalories}
                        format={formatEnergyValue}
                      />{' '}
                      <span className="text-xs font-medium text-muted">
                        {units.energy.unit}
                      </span>
                    </span>
                    <motion.span
                      animate={{ rotate: isExpanded ? 180 : 0 }}
                      transition={
                        reduceMotion
                          ? { duration: 0 }
                          : { duration: 0.2, ease: INSTRUMENT_EASE }
                      }
                      className="text-muted/70 flex items-center"
                      aria-hidden="true"
                    >
                      <ChevronDown size={15} />
                    </motion.span>
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      key="goal-row-detail"
                      initial={drawerMotion.initial}
                      animate={drawerMotion.animate}
                      exit={drawerMotion.exit}
                      transition={drawerMotion.transition}
                      style={{ overflow: 'hidden' }}
                    >
                      <div className="mt-2 pt-2 border-t border-border/40 flex flex-wrap items-center justify-between gap-2 text-sm text-muted tabular-nums">
                        <span>{weeklyRate}</span>
                        <span>
                          {row.isCurrent
                            ? 'Active goal'
                            : deltaVsCurrent === 0
                              ? 'Same as current'
                              : `${units.energy.format(deltaVsCurrent, { signed: true })}/day vs current`}
                        </span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
});
