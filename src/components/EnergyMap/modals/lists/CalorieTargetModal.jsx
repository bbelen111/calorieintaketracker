import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, Flame, Footprints, Info, Pin, Save, X } from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { ModalShell } from '../../common/ModalShell';
import { goals as baseGoals } from '../../../../constants/goals/goals';
import { normalizeOnTargetTolerance } from '../../../../constants/goals/onTarget';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import { useUnits } from '../../../../hooks/useUnits';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode';
import {
  formatIntakeRange,
  judgeIntakeAgainstTarget,
} from '../../../../utils/calculations/dayLedgerPresentation';

const LONG_PRESS_DURATION = 650;

const isPrimaryStepOption = (option) => {
  const type = option?.type;
  if (
    type === 'live_steps' ||
    type === 'step_goal' ||
    type === 'average_steps'
  ) {
    return true;
  }
  const key = String(option?.key ?? option?.id ?? '').trim();
  return (
    key === 'live_steps' ||
    key === 'step_goal' ||
    key.startsWith('average_steps:')
  );
};

const isLiveStepOption = (option) =>
  option?.badgeTone === 'live' ||
  option?.type === 'live_steps' ||
  option?.key === 'live_steps';

const getOptionBadge = (option) => {
  if (option?.badge) {
    return String(option.badge);
  }
  if (option?.windowKey) {
    return String(option.windowKey);
  }
  if (isLiveStepOption(option)) {
    return 'Live';
  }
  return null;
};

const sortWithPinnedFirst = (items, pinnedIds) => {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }
  return [...items].sort((a, b) => {
    const aId = String(a?.id ?? a?.key ?? '').trim();
    const bId = String(b?.id ?? b?.key ?? '').trim();
    const aIsPinned = pinnedIds.includes(aId);
    const bIsPinned = pinnedIds.includes(bId);

    if (aIsPinned && !bIsPinned) return -1;
    if (!aIsPinned && bIsPinned) return 1;
    return 0;
  });
};

const formatStepsLabel = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return `${value.toLocaleString()} steps`;
  return `${value} steps`;
};

const formatTdeeLabel = (tdee, difference, energy) => {
  const total = energy.value(Number(tdee) || 0);

  if (Math.round(Number(difference) || 0) === 0) {
    return `TDEE: ${total}`;
  }

  const change = energy.value(difference, { signed: true });
  return `TDEE: ${total} (${change} ${energy.shortUnit})`;
};

export const CalorieTargetModal = ({
  isOpen,
  isClosing,
  onClose,
  onCancel,
  options = [],
  selectedKey,
  onSelect,
  selectedGoal,
  selectedDay,
  goals,
  pinnedCalorieTargets,
  onTogglePinnedCalorieTarget,
  onTargetToleranceKcal,
  onManageStepRanges,
  injectStepsToTdee,
  onInjectStepsToTdeeChange,
}) => {
  const units = useUnits();
  const reduceMotion = useReducedMotionPreference();
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const {
    storePinnedCalorieTargets,
    togglePinnedCalorieTarget,
    storeOnTargetToleranceKcal,
    storeInjectStepsToTdee,
    handleUserDataChange,
  } = useEnergyMapStore(
    (state) => ({
      storePinnedCalorieTargets: state.pinnedCalorieTargets,
      togglePinnedCalorieTarget: state.togglePinnedCalorieTarget,
      storeOnTargetToleranceKcal: state.userData?.onTargetToleranceKcal,
      storeInjectStepsToTdee: Boolean(
        state.userData?.injectCalorieTargetStepsToTdee
      ),
      handleUserDataChange: state.handleUserDataChange,
    }),
    shallow
  );
  const resolvedInjectStepsToTdee =
    typeof injectStepsToTdee === 'boolean'
      ? injectStepsToTdee
      : storeInjectStepsToTdee;
  const resolvedOnInjectStepsToTdeeChange =
    onInjectStepsToTdeeChange ??
    ((next) =>
      handleUserDataChange?.('injectCalorieTargetStepsToTdee', Boolean(next)));

  const [draftSelectedKey, setDraftSelectedKey] = useState(selectedKey ?? null);
  const [draftInjectStepsToTdee, setDraftInjectStepsToTdee] = useState(
    resolvedInjectStepsToTdee
  );
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [prevSelectedKey, setPrevSelectedKey] = useState(selectedKey ?? null);
  const [prevInjectStepsToTdee, setPrevInjectStepsToTdee] = useState(
    resolvedInjectStepsToTdee
  );

  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setDraftSelectedKey(selectedKey ?? null);
      setPrevSelectedKey(selectedKey ?? null);
      setDraftInjectStepsToTdee(resolvedInjectStepsToTdee);
      setPrevInjectStepsToTdee(resolvedInjectStepsToTdee);
    } else if (isInfoOpen) {
      setIsInfoOpen(false);
    }
  } else {
    if (prevSelectedKey !== (selectedKey ?? null)) {
      setPrevSelectedKey(selectedKey ?? null);
      setDraftSelectedKey(selectedKey ?? null);
    }
    if (prevInjectStepsToTdee !== resolvedInjectStepsToTdee) {
      setPrevInjectStepsToTdee(resolvedInjectStepsToTdee);
      setDraftInjectStepsToTdee(resolvedInjectStepsToTdee);
    }
  }

  const [longPressingId, setLongPressingId] = useState(null);
  const longPressTimerRef = useRef(null);
  const skipNextClickRef = useRef(false);

  const resolvedTolerance = normalizeOnTargetTolerance(
    onTargetToleranceKcal ?? storeOnTargetToleranceKcal
  );

  const resolvedGoals = goals ?? baseGoals;
  const goalTextClasses = {
    aggressive_bulk: 'text-accent-purple',
    bulking: 'text-accent-green',
    maintenance: 'text-accent-blue/80',
    cutting: 'text-accent-yellow',
    aggressive_cut: 'text-accent-orange',
  };
  const resolvedGoalKey = selectedGoal ?? 'maintenance';
  const goalTextClass =
    goalTextClasses[resolvedGoalKey] ?? 'text-accent-blue/80';
  const isTrainingDay = selectedDay === 'training';
  const dayLabel = isTrainingDay ? 'Training Day' : 'Rest Day';
  const dayTextClass = isTrainingDay
    ? 'text-accent-blue'
    : 'text-accent-indigo';
  const goalLabel =
    resolvedGoals?.[resolvedGoalKey]?.label ??
    resolvedGoals?.maintenance?.label ??
    'Maintenance';

  const resolvedPinnedCalorieTargets =
    pinnedCalorieTargets ?? storePinnedCalorieTargets;
  const resolvedTogglePinnedCalorieTarget =
    onTogglePinnedCalorieTarget ?? togglePinnedCalorieTarget;

  const { trackedOptions, quickEstimateOptions } = useMemo(() => {
    const pinned = Array.isArray(resolvedPinnedCalorieTargets)
      ? resolvedPinnedCalorieTargets
      : [];
    const tracked = [];
    const quick = [];

    options.forEach((option) => {
      if (isPrimaryStepOption(option)) {
        tracked.push(option);
      } else {
        quick.push(option);
      }
    });

    return {
      trackedOptions: sortWithPinnedFirst(tracked, pinned),
      quickEstimateOptions: sortWithPinnedFirst(quick, pinned),
    };
  }, [options, resolvedPinnedCalorieTargets]);

  const hasAnyOptions =
    trackedOptions.length > 0 || quickEstimateOptions.length > 0;
  const showQuickEstimatesDivider =
    trackedOptions.length > 0 && quickEstimateOptions.length > 0;

  const effectiveSelectedKey = useMemo(() => {
    if (options.some((option) => option.key === draftSelectedKey)) {
      return draftSelectedKey;
    }
    if (options.some((option) => option.key === selectedKey)) {
      return selectedKey;
    }
    return options[0]?.key ?? null;
  }, [draftSelectedKey, options, selectedKey]);

  const selectedOption = useMemo(
    () => options.find((option) => option.key === effectiveSelectedKey) ?? null,
    [effectiveSelectedKey, options]
  );

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const handlePressStart = (targetId, event) => {
    if (event?.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    setLongPressingId(targetId);
    skipNextClickRef.current = false;

    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
    }

    longPressTimerRef.current = setTimeout(() => {
      resolvedTogglePinnedCalorieTarget?.(targetId);
      skipNextClickRef.current = true;
      setLongPressingId(null);
    }, LONG_PRESS_DURATION);
  };

  const handlePressEnd = (shouldResetSkip = false) => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
    }
    setLongPressingId(null);

    if (shouldResetSkip) {
      skipNextClickRef.current = false;
    }
  };

  const handleStageOption = (option) => {
    if (skipNextClickRef.current) {
      skipNextClickRef.current = false;
      return;
    }

    setIsInfoOpen(false);
    setDraftSelectedKey(option?.key ?? null);
  };

  const handleCancel = () => {
    setIsInfoOpen(false);
    (onCancel ?? onClose)?.();
  };

  const handleSave = () => {
    setIsInfoOpen(false);
    if (selectedOption) {
      onSelect?.(selectedOption);
    }
    if (
      typeof resolvedOnInjectStepsToTdeeChange === 'function' &&
      draftInjectStepsToTdee !== resolvedInjectStepsToTdee
    ) {
      resolvedOnInjectStepsToTdeeChange(draftInjectStepsToTdee);
    }
    onClose?.();
  };

  const isStagedLiveSteps = isLiveStepOption(selectedOption);

  const popoverMotion = reduceMotion
    ? {
        initial: false,
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: undefined,
        transition: { duration: 0 },
      }
    : {
        initial: { opacity: 0, scale: 0.94, y: -6 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 0.95, y: -4 },
        transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
      };

  const backdropMotion = reduceMotion
    ? {
        initial: false,
        animate: { opacity: 1 },
        exit: undefined,
        transition: { duration: 0 },
      }
    : {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: 0.14 },
      };

  const renderOptionRow = (option) => {
    const isSelected = option.key === effectiveSelectedKey;
    const optionId = String(option.id ?? option.key ?? '').trim();
    const isPinned = resolvedPinnedCalorieTargets.includes(optionId);
    const isLongPressing = longPressingId === optionId;
    const badge = getOptionBadge(option);
    const isLiveBadge = isLiveStepOption(option);
    const baseSurfaceClass = isSelected
      ? 'border-primary bg-primary'
      : isPinned || isLongPressing
        ? 'border-accent-blue bg-surface-highlight/50 md:hover:bg-surface-highlight/80'
        : 'border-border/50 bg-surface-highlight/50 md:hover:bg-surface-highlight/80';
    const { range: targetRange } = judgeIntakeAgainstTarget({
      targetCalories: option.targetCalories,
      tolerance: resolvedTolerance,
    });
    const targetRangeText = targetRange
      ? formatIntakeRange(targetRange, units)
      : null;

    return (
      <button
        key={option.key}
        type="button"
        aria-pressed={isSelected}
        onClick={() => handleStageOption(option)}
        onPointerDown={(event) => handlePressStart(optionId, event)}
        onPointerUp={() => handlePressEnd(false)}
        onPointerLeave={() => handlePressEnd(true)}
        onPointerCancel={() => handlePressEnd(true)}
        className={`relative w-full rounded-xl border px-3 py-3 text-left transition-all focus-ring ${baseSurfaceClass} ${
          isLongPressing ? 'scale-[0.98]' : 'pressable-card'
        }`}
      >
        {isPinned && (
          <div
            className={`absolute top-2 right-2 w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-primary-foreground' : 'bg-accent-blue'}`}
          />
        )}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p
              className={`font-semibold text-sm flex items-center gap-1.5 ${
                isSelected ? 'text-primary-foreground' : 'text-foreground'
              }`}
            >
              <span>{option.label}</span>
              {badge && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums ${
                    isSelected
                      ? 'bg-primary-foreground/20 text-primary-foreground'
                      : isLiveBadge
                        ? 'border border-accent-green/30 bg-accent-green/12 text-accent-green'
                        : 'border border-accent-blue/25 bg-accent-blue/10 text-accent-blue'
                  }`}
                >
                  {isLiveBadge && (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${
                        isSelected ? 'bg-primary-foreground' : 'bg-accent-green'
                      } ${reduceMotion ? '' : 'animate-pulse'}`}
                    />
                  )}
                  {badge}
                </span>
              )}
            </p>
            <p
              className={`text-xs mt-0.5 tabular-nums ${isSelected ? 'text-primary-foreground/90' : 'text-muted'}`}
            >
              {formatStepsLabel(option.steps)}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="flex items-baseline justify-end gap-1.5 whitespace-nowrap">
              {targetRangeText && (
                <span
                  data-testid="calorie-target-range"
                  className={`text-xs font-normal tabular-nums ${
                    isSelected ? 'text-primary-foreground/85' : 'text-muted'
                  }`}
                >
                  ({targetRangeText})
                </span>
              )}
              <span
                className={`text-lg font-bold tabular-nums ${
                  isSelected ? 'text-primary-foreground' : 'text-foreground'
                }`}
              >
                {units.energy.value(option.targetCalories || 0)}
              </span>
            </p>
            <p
              className={`text-xs mt-0.5 tabular-nums ${isSelected ? 'text-primary-foreground/90' : 'text-muted'}`}
            >
              {formatTdeeLabel(option.tdee, option.difference, units.energy)}
            </p>
          </div>
        </div>
      </button>
    );
  };

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={handleCancel}
      contentClassName="w-full md:max-w-md p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 mb-4">
        <div className="flex items-center gap-2 min-w-0">
          <Flame className="text-accent-blue shrink-0" size={28} />
          <div>
            <h3 className="text-foreground font-bold text-xl">
              Calorie Target
            </h3>
            <div>
              <span
                className={`${goalTextClass} text-xs tracking-widest font-semibold uppercase`}
              >
                {goalLabel}
              </span>
              <span className="text-muted text-sm font-normal mx-2">•</span>
              <span className={`${dayTextClass} text-sm font-semibold`}>
                {dayLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          {typeof onManageStepRanges === 'function' && (
            <button
              type="button"
              onClick={() => {
                setIsInfoOpen(false);
                onManageStepRanges();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-foreground transition-colors press-feedback focus-ring md:hover:border-accent-blue"
            >
              <Footprints
                size={14}
                className="text-accent-blue"
                aria-hidden="true"
              />
              Ranges
            </button>
          )}

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsInfoOpen((prev) => !prev)}
              className={`relative z-20 h-8 w-8 rounded-full border transition-colors flex items-center justify-center focus-ring pressable-inline ${
                isInfoOpen
                  ? 'border-accent-blue bg-accent-blue/15 text-accent-blue'
                  : 'border-border bg-surface-highlight text-muted md:hover:text-foreground md:hover:border-muted/50'
              }`}
              aria-label="Show calorie target list info"
              aria-expanded={isInfoOpen}
            >
              <Info size={15} />
            </button>

            <AnimatePresence>
              {isInfoOpen && (
                <motion.div
                  key="calorie-target-info-backdrop"
                  data-testid="calorie-target-info-backdrop"
                  aria-hidden="true"
                  initial={backdropMotion.initial}
                  animate={backdropMotion.animate}
                  exit={backdropMotion.exit}
                  transition={backdropMotion.transition}
                  onClick={() => setIsInfoOpen(false)}
                  className="fixed inset-0 z-10"
                />
              )}
              {isInfoOpen && (
                <motion.div
                  key="calorie-target-info-card"
                  role="region"
                  aria-label="Calorie target list info"
                  initial={popoverMotion.initial}
                  animate={popoverMotion.animate}
                  exit={popoverMotion.exit}
                  transition={popoverMotion.transition}
                  className="absolute right-0 top-full mt-2 z-20 origin-top-right w-[min(20rem,calc(100vw-4.5rem))] rounded-2xl border border-border/80 bg-surface/95 supports-[backdrop-filter]:bg-surface/90 backdrop-blur-xl p-3.5 shadow-2xl shadow-background/40"
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <p className="text-foreground text-sm font-semibold leading-tight">
                      How these targets work
                    </p>
                    <button
                      type="button"
                      onClick={() => setIsInfoOpen(false)}
                      className="h-6 w-6 rounded-full text-muted md:hover:text-foreground md:hover:bg-surface-highlight transition-colors flex items-center justify-center focus-ring pressable-inline"
                      aria-label="Close calorie target info"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <ul className="space-y-2 text-xs leading-relaxed text-muted">
                    <li className="flex items-start gap-2">
                      <Flame
                        size={13}
                        className="text-accent-blue shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>
                        The bold figure is your goal-adjusted daily target; the{' '}
                        <span className="text-foreground font-medium">
                          ±{units.energy.format(resolvedTolerance)}
                        </span>{' '}
                        on-target range sits to its left.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Activity
                        size={13}
                        className="text-accent-indigo shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>
                        The{' '}
                        <span className="text-foreground font-medium">
                          TDEE
                        </span>{' '}
                        line shows today’s estimated burn for that step count
                        (including{' '}
                        <span className="text-foreground font-medium">
                          Today’s Steps
                        </span>
                        ,{' '}
                        <span className="text-foreground font-medium">
                          Daily Step Target
                        </span>
                        , and{' '}
                        <span className="text-foreground font-medium">
                          Average Steps
                        </span>{' '}
                        from your step history), plus your goal’s adjustment.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Pin
                        size={13}
                        className="text-accent-blue shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>
                        <span className="text-foreground font-medium">
                          Press and hold
                        </span>{' '}
                        any row to pin or unpin it at the top of its section.
                      </span>
                    </li>
                  </ul>

                  <div className="mt-3 rounded-xl bg-surface-highlight/70 border border-border/70 px-3 py-2 text-xs">
                    <p className="text-foreground font-medium">
                      Customize in Settings
                    </p>
                    <p className="text-muted mt-1 leading-relaxed">
                      Edit step ranges in{' '}
                      <span className="text-foreground font-medium">
                        Activity &amp; Steps
                      </span>
                      , or change the on-target range in{' '}
                      <span className="text-foreground font-medium">
                        Food &amp; Macros
                      </span>
                      .
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <div className="space-y-2 max-h-[60vh] overflow-y-auto">
        {!hasAnyOptions ? (
          <div className="rounded-xl border border-dashed border-border bg-surface-highlight/30 px-4 py-6 text-center">
            <Footprints
              size={20}
              className="mx-auto text-muted mb-2"
              aria-hidden="true"
            />
            <p className="text-foreground text-sm font-semibold">
              No calorie targets available
            </p>
            <p className="text-muted text-xs mt-1">
              Add step ranges to choose a daily calorie target.
            </p>
            {typeof onManageStepRanges === 'function' && (
              <button
                type="button"
                onClick={onManageStepRanges}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-accent-blue/15 px-3.5 py-2 text-xs font-semibold text-accent-blue md:hover:bg-accent-blue/25 focus-ring pressable-inline"
              >
                <Footprints size={14} aria-hidden="true" />
                Manage Step Ranges
              </button>
            )}
          </div>
        ) : (
          <>
            {trackedOptions.map(renderOptionRow)}

            {showQuickEstimatesDivider && (
              <div
                role="separator"
                aria-label="Quick Estimates"
                className="flex items-center gap-2 pt-2 pb-1"
              >
                <div className="h-px flex-1 bg-border/60" />
                <span className="text-muted text-[11px] font-semibold uppercase tracking-wider">
                  Quick Estimates
                </span>
                <div className="h-px flex-1 bg-border/60" />
              </div>
            )}

            {quickEstimateOptions.map(renderOptionRow)}
          </>
        )}
      </div>

      <div className="mt-3 rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p
              className={`text-sm font-medium leading-tight ${
                isStagedLiveSteps ? 'text-muted' : 'text-foreground'
              }`}
            >
              Use target steps for today&apos;s TDEE
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted">
              {isStagedLiveSteps
                ? "Unavailable with Today's Steps (Live)."
                : "Injects target steps into today's TDEE."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={draftInjectStepsToTdee && !isStagedLiveSteps}
            aria-label="Use target steps for today's TDEE"
            aria-disabled={isStagedLiveSteps}
            disabled={isStagedLiveSteps}
            onClick={() => setDraftInjectStepsToTdee((prev) => !prev)}
            className={`inline-flex shrink-0 items-center rounded-full ${
              isStagedLiveSteps
                ? 'cursor-not-allowed opacity-60'
                : 'focus-ring pressable-inline'
            }`}
          >
            <span
              className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-[background-color,border-color,box-shadow] duration-300 ${
                draftInjectStepsToTdee && !isStagedLiveSteps
                  ? 'bg-accent-emerald border-accent-emerald/70 shadow-[0_0_10px_rgb(var(--accent-emerald)/0.4)]'
                  : 'bg-surface-highlight border-border shadow-none'
              }`}
            >
              <span
                className={`h-4 w-4 rounded-full bg-primary-foreground shadow-xs transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                  draftInjectStepsToTdee && !isStagedLiveSteps
                    ? 'translate-x-6'
                    : 'translate-x-1'
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      <div className="flex gap-2 md:gap-3 mt-4">
        <button
          type="button"
          onClick={handleCancel}
          className="flex-1 px-4 py-3 rounded-lg bg-surface-highlight text-foreground font-medium transition-all active:scale-95 press-feedback focus-ring md:hover:bg-surface-highlight/80"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={!selectedOption}
          className="flex-1 px-4 py-3 rounded-lg bg-primary text-primary-foreground font-medium flex items-center justify-center gap-2 transition-all active:scale-95 press-feedback focus-ring md:hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Save size={18} aria-hidden="true" />
          Save
        </button>
      </div>
    </ModalShell>
  );
};
