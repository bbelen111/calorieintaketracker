import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronsUpDown,
  Info,
  Layers,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  X,
  ArrowLeftRight,
} from 'lucide-react';
import {
  BurnIcon,
  GoalTargetIcon,
  StepsIcon,
} from '../../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { ModalShell } from '../../common/ModalShell.tsx';
import { SegmentedToggle } from '../../common/SegmentedToggle.tsx';
import { SmoothHeight } from '../../common/SmoothHeight.tsx';
import { ConfirmActionModal } from '../common/ConfirmActionModal.tsx';
import { NumericValuePickerModal } from '../pickers/NumericValuePickerModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import {
  DEFAULT_STEP_RANGES,
  STEP_RANGE_MAX_STEPS,
  STEP_RANGE_MIN_STEPS,
  STEP_RANGE_NUDGE_INCREMENT,
  STEP_RANGE_PRESETS,
  STEP_RANGE_WHEEL_INCREMENT,
  buildStepRangeLabel,
  findActiveStepRangePreset,
  findMatchingStepRange,
  formatStepRangeEstimate,
  getNextSuggestedStepCount,
  getStepDetails,
  resolveClosestStepRange,
} from '../../../../utils/calculations/steps.ts';
import type { Easing, Transition } from 'framer-motion';
import type { ModalBaseProps } from '../../../../types/ui.ts';

type BuilderMode = 'exact' | 'range' | 'under' | 'over';
type WheelTarget = 'single' | 'from' | 'to';
type View = 'ranges' | 'presets';
type Preset = (typeof STEP_RANGE_PRESETS)[number];

/** A preset waiting for confirmation, and what it does to the active range. */
interface PendingPreset {
  preset: Preset;
  previousActiveRange: string | null;
  nextActiveRange: string | null;
  activeGoalChanged: boolean;
}

interface StepRangesModalProps extends ModalBaseProps {
  stepRanges?: string[];
  activeStepRange?: string | null;
  onSelectActiveRange?: (range: string | null) => void;
  onOpenCalorieTargetModal?: () => void;
  onAddRange?: (range: string) => void;
  onRemoveRange?: (range: string) => void;
  onReplaceRanges?: (ranges: string[]) => void;
}

const ROW_EASE: Easing = [0.32, 0.72, 0, 1];
const POPOVER_TRANSITION: Transition = {
  duration: 0.18,
  ease: [0.22, 1, 0.36, 1],
};
const EMPTY_TRANSITION: Transition = { duration: 0.16, ease: 'easeOut' };
const ROW_ANIMATE = { height: 'auto', opacity: 1 };
const EMPTY_ANIMATE = { opacity: 1 };
const SECTION_LIST_HEIGHT_CLASS =
  'h-[clamp(16.5rem,42vh,26rem)] md:h-[clamp(19rem,46vh,26rem)] overflow-y-auto overflow-x-hidden pr-0.5 scrollbar-thin scrollbar-thumb-[rgb(var(--border)/0.7)] scrollbar-track-transparent';

const BUILDER_MODES: { id: BuilderMode; label: string }[] = [
  { id: 'exact', label: 'Exact' },
  { id: 'range', label: 'Range' },
  { id: 'under', label: 'Under' },
  { id: 'over', label: 'Over' },
];

const SINGLE_PREFIX_BY_MODE: Partial<Record<BuilderMode, string>> = {
  exact: '',
  under: '<',
  over: '>',
};

const clampStepCount = (
  value: unknown,
  min = STEP_RANGE_MIN_STEPS,
  max = STEP_RANGE_MAX_STEPS
) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return min;
  }
  const snapped =
    Math.round(numeric / STEP_RANGE_WHEEL_INCREMENT) *
    STEP_RANGE_WHEEL_INCREMENT;
  return Math.min(Math.max(snapped, min), max);
};

const formatWheelSteps = (value: unknown) =>
  Math.round(Number(value)).toLocaleString();

export const StepRangesModal = ({
  isOpen,
  isClosing,
  stepRanges,
  activeStepRange = null,
  onSelectActiveRange,
  onOpenCalorieTargetModal,
  onAddRange,
  onRemoveRange,
  onReplaceRanges,
  onClose,
}: StepRangesModalProps) => {
  const units = useUnits();
  const reduceMotion = useReducedMotionPreference();
  const stepWheelModal = useAnimatedModal(false, 220);
  const presetConfirmModal = useAnimatedModal(false);
  const { forceClose: forceCloseStepWheel } = stepWheelModal;
  const { forceClose: forceClosePresetConfirm } = presetConfirmModal;
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());

  const store = useEnergyMapStore(
    (state) => ({
      stepRanges: state.userData?.stepRanges ?? [],
      weight: state.userData?.weight,
      height: state.userData?.height,
      gender: state.userData?.gender,
      stepPace: state.userData?.stepPace,
      customStepLengthCm: state.userData?.customStepLengthCm,
      addStepRange: state.addStepRange,
      removeStepRange: state.removeStepRange,
      setStepRanges: state.setStepRanges,
    }),
    shallow
  );

  const resolvedStepRanges = useMemo(
    () =>
      Array.isArray(stepRanges)
        ? stepRanges
        : Array.isArray(store.stepRanges)
          ? store.stepRanges
          : [],
    [stepRanges, store.stepRanges]
  );

  const resolvedActiveStepRange =
    typeof activeStepRange === 'string' && activeStepRange.trim().length > 0
      ? activeStepRange.trim()
      : null;

  const resolvedAddRange = onAddRange ?? store.addStepRange;
  const resolvedRemoveRange = onRemoveRange ?? store.removeStepRange;
  const resolvedReplaceRanges = onReplaceRanges ?? store.setStepRanges;

  const userProfile = useMemo(
    () => ({
      weight: store.weight,
      height: store.height,
      gender: store.gender,
      stepPace: store.stepPace,
      customStepLengthCm: store.customStepLengthCm,
    }),
    [
      store.weight,
      store.height,
      store.gender,
      store.stepPace,
      store.customStepLengthCm,
    ]
  );

  const [activeView, setActiveView] = useState<View>('ranges');
  const [viewSwapDirection, setViewSwapDirection] = useState<
    'forward' | 'back' | null
  >(null);
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [builderMode, setBuilderMode] = useState<BuilderMode>('exact');
  const [singleSteps, setSingleSteps] = useState(() =>
    getNextSuggestedStepCount(resolvedStepRanges)
  );
  const [rangeFromSteps, setRangeFromSteps] = useState(10000);
  const [rangeToSteps, setRangeToSteps] = useState(12000);
  const [wheelTarget, setWheelTarget] = useState<WheelTarget>('single');
  const [highlightedRange, setHighlightedRange] = useState<string | null>(null);
  const [pendingPresetConfirm, setPendingPresetConfirm] =
    useState<PendingPreset | null>(null);

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setActiveView('ranges');
      setViewSwapDirection(null);
      setIsInfoOpen(false);
      setHighlightedRange(null);
      setPendingPresetConfirm(null);
      setBuilderMode('exact');
      setSingleSteps(getNextSuggestedStepCount(resolvedStepRanges));
    } else {
      if (viewSwapDirection) {
        setViewSwapDirection(null);
      }
      if (isInfoOpen) {
        setIsInfoOpen(false);
      }
      if (pendingPresetConfirm) {
        setPendingPresetConfirm(null);
      }
    }
  }

  useEffect(() => {
    if (!isOpen) {
      forceCloseStepWheel();
      forceClosePresetConfirm();
    }
  }, [forceClosePresetConfirm, forceCloseStepWheel, isOpen]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
      if (scrollFrameRef.current != null) {
        cancelAnimationFrame(scrollFrameRef.current);
        scrollFrameRef.current = null;
      }
    },
    []
  );

  const flashRangeRow = useCallback(
    (rangeLabel: string) => {
      setHighlightedRange(rangeLabel);
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedRange(null);
      }, 1600);

      if (scrollFrameRef.current != null) {
        cancelAnimationFrame(scrollFrameRef.current);
      }
      scrollFrameRef.current = requestAnimationFrame(() => {
        scrollFrameRef.current = null;
        const container = listScrollRef.current;
        const node = rowRefs.current.get(rangeLabel);
        if (!container || !node || typeof container.scrollTo !== 'function') {
          return;
        }
        // Scroll ONLY the inner list viewport (never `scrollIntoView`, which
        // can nudge the outer ModalShell or document behind the modal).
        const containerRect = container.getBoundingClientRect();
        const nodeRect = node.getBoundingClientRect();
        const relativeTop =
          nodeRect.top - containerRect.top + container.scrollTop;
        const relativeBottom = relativeTop + nodeRect.height;
        const viewTop = container.scrollTop;
        const viewBottom = viewTop + container.clientHeight;

        let targetTop = null;
        if (relativeTop < viewTop) {
          targetTop = relativeTop;
        } else if (relativeBottom > viewBottom) {
          targetTop = relativeBottom - container.clientHeight;
        }

        if (targetTop != null) {
          container.scrollTo({
            top: Math.max(0, targetTop),
            behavior: reduceMotion ? 'auto' : 'smooth',
          });
        }
      });
    },
    [reduceMotion]
  );

  const rangeRows = useMemo(
    () =>
      resolvedStepRanges.map((range) => {
        const details = getStepDetails(range, userProfile);
        return {
          range,
          details,
          estimateLabel: formatStepRangeEstimate(
            details.parsedRange,
            details.estimatedSteps
          ),
          isActiveGoal:
            resolvedActiveStepRange != null &&
            range === resolvedActiveStepRange,
        };
      }),
    [resolvedActiveStepRange, resolvedStepRanges, userProfile]
  );

  const activePresetId = useMemo(
    () => findActiveStepRangePreset(resolvedStepRanges),
    [resolvedStepRanges]
  );

  const candidateLabel = useMemo(
    () =>
      buildStepRangeLabel({
        mode: builderMode,
        primarySteps: builderMode === 'range' ? rangeFromSteps : singleSteps,
        secondarySteps: rangeToSteps,
      }),
    [builderMode, rangeFromSteps, rangeToSteps, singleSteps]
  );

  const candidateDetails = useMemo(
    () => (candidateLabel ? getStepDetails(candidateLabel, userProfile) : null),
    [candidateLabel, userProfile]
  );

  const candidateEstimate = useMemo(
    () =>
      candidateDetails
        ? formatStepRangeEstimate(
            candidateDetails.parsedRange,
            candidateDetails.estimatedSteps
          )
        : '—',
    [candidateDetails]
  );

  const duplicateMatch = useMemo(
    () =>
      candidateLabel
        ? findMatchingStepRange(resolvedStepRanges, candidateLabel)
        : null,
    [candidateLabel, resolvedStepRanges]
  );

  const canAdd = Boolean(candidateLabel) && !duplicateMatch;

  const handleModeChange = (nextMode: BuilderMode) => {
    setBuilderMode(nextMode);
    if (nextMode === 'under' && singleSteps === 15000) {
      setSingleSteps(8000);
    } else if (nextMode === 'over' && singleSteps <= 15000) {
      setSingleSteps(25000);
    }
  };

  const handleNudgeSingle = (delta: number) => {
    setSingleSteps((prev) => {
      const next =
        delta > 0
          ? Math.floor(prev / STEP_RANGE_NUDGE_INCREMENT) *
              STEP_RANGE_NUDGE_INCREMENT +
            STEP_RANGE_NUDGE_INCREMENT
          : Math.ceil(prev / STEP_RANGE_NUDGE_INCREMENT) *
              STEP_RANGE_NUDGE_INCREMENT -
            STEP_RANGE_NUDGE_INCREMENT;
      return clampStepCount(next);
    });
  };

  const openWheelFor = (target: WheelTarget) => {
    setWheelTarget(target);
    stepWheelModal.open();
  };

  const handleWheelSave = (pickedValue: number) => {
    if (wheelTarget === 'from') {
      const nextFrom = clampStepCount(
        pickedValue,
        STEP_RANGE_MIN_STEPS,
        STEP_RANGE_MAX_STEPS - STEP_RANGE_WHEEL_INCREMENT
      );
      setRangeFromSteps(nextFrom);
      setRangeToSteps((prevTo) =>
        prevTo <= nextFrom
          ? clampStepCount(
              nextFrom + 2000,
              nextFrom + STEP_RANGE_WHEEL_INCREMENT
            )
          : prevTo
      );
    } else if (wheelTarget === 'to') {
      const nextTo = clampStepCount(
        pickedValue,
        STEP_RANGE_MIN_STEPS + STEP_RANGE_WHEEL_INCREMENT,
        STEP_RANGE_MAX_STEPS
      );
      setRangeToSteps(nextTo);
      setRangeFromSteps((prevFrom) =>
        prevFrom >= nextTo
          ? clampStepCount(
              nextTo - 2000,
              STEP_RANGE_MIN_STEPS,
              nextTo - STEP_RANGE_WHEEL_INCREMENT
            )
          : prevFrom
      );
    } else {
      setSingleSteps(clampStepCount(pickedValue));
    }
    stepWheelModal.requestClose();
  };

  const transitionToView = (nextView: View) => {
    if (nextView === activeView) {
      return;
    }
    setViewSwapDirection(nextView === 'presets' ? 'forward' : 'back');
    setActiveView(nextView);
  };

  const handleAdd = () => {
    if (!canAdd || !candidateLabel) {
      return;
    }
    resolvedAddRange?.(candidateLabel);
    if (activeView !== 'ranges') {
      transitionToView('ranges');
    }
    flashRangeRow(candidateLabel);
  };

  const handleRemove = (range: string) => {
    if (resolvedActiveStepRange != null && range === resolvedActiveStepRange) {
      return;
    }
    resolvedRemoveRange?.(range);
  };

  const resolvePresetTransition = (preset: Preset) => {
    const previousActiveRange = resolvedActiveStepRange;
    const nextActiveRange = previousActiveRange
      ? resolveClosestStepRange(preset.ranges, previousActiveRange)
      : null;
    const activeGoalChanged = Boolean(
      previousActiveRange &&
      nextActiveRange &&
      nextActiveRange !== previousActiveRange
    );

    return {
      previousActiveRange,
      nextActiveRange,
      activeGoalChanged,
    };
  };

  const applyPreset = (preset: Preset) => {
    if (!preset) {
      return;
    }
    const { nextActiveRange, activeGoalChanged } =
      resolvePresetTransition(preset);

    resolvedReplaceRanges?.(preset.ranges);
    if (activeGoalChanged) {
      onSelectActiveRange?.(nextActiveRange);
    }
    transitionToView('ranges');

    if (activeGoalChanged && nextActiveRange) {
      flashRangeRow(nextActiveRange);
    }
  };

  const handleApplyPreset = (preset: Preset) => {
    if (!preset) {
      return;
    }
    if (activePresetId === preset.id) {
      transitionToView('ranges');
      return;
    }
    if (resolvedStepRanges.length === 0) {
      applyPreset(preset);
      return;
    }

    setIsInfoOpen(false);
    setPendingPresetConfirm({
      preset,
      ...resolvePresetTransition(preset),
    });
    presetConfirmModal.open();
  };

  const handleConfirmApplyPreset = () => {
    if (!pendingPresetConfirm || presetConfirmModal.isClosing) {
      return;
    }
    applyPreset(pendingPresetConfirm.preset);
    presetConfirmModal.requestClose();
  };

  const handleCancelApplyPreset = () => {
    presetConfirmModal.requestClose();
  };

  const presetConfirmDescription = useMemo(() => {
    if (!pendingPresetConfirm) {
      return '';
    }
    const { preset, previousActiveRange, nextActiveRange, activeGoalChanged } =
      pendingPresetConfirm;
    const baseMessage = `This will override your current step ranges with ${preset.label}. Any custom ranges will be replaced.`;
    if (activeGoalChanged && previousActiveRange && nextActiveRange) {
      return `${baseMessage} Your active goal (${previousActiveRange}) will switch to ${nextActiveRange}.`;
    }
    return baseMessage;
  }, [pendingPresetConfirm]);

  const handleRestoreDefaults = () => {
    const nextActiveRange = resolvedActiveStepRange
      ? resolveClosestStepRange(DEFAULT_STEP_RANGES, resolvedActiveStepRange)
      : null;
    resolvedReplaceRanges?.(DEFAULT_STEP_RANGES);
    if (
      resolvedActiveStepRange &&
      nextActiveRange &&
      nextActiveRange !== resolvedActiveStepRange
    ) {
      onSelectActiveRange?.(nextActiveRange);
    }
    transitionToView('ranges');
  };

  const wheelConfig = useMemo(() => {
    if (wheelTarget === 'from') {
      return {
        title: 'From Steps',
        value: rangeFromSteps,
        min: STEP_RANGE_MIN_STEPS,
        max: STEP_RANGE_MAX_STEPS - STEP_RANGE_WHEEL_INCREMENT,
      };
    }
    if (wheelTarget === 'to') {
      return {
        title: 'To Steps',
        value: rangeToSteps,
        min: STEP_RANGE_MIN_STEPS + STEP_RANGE_WHEEL_INCREMENT,
        max: STEP_RANGE_MAX_STEPS,
      };
    }
    return {
      title:
        builderMode === 'under'
          ? 'Under Step Limit'
          : builderMode === 'over'
            ? 'Over Step Floor'
            : 'Step Count',
      value: singleSteps,
      min: STEP_RANGE_MIN_STEPS,
      max: STEP_RANGE_MAX_STEPS,
    };
  }, [builderMode, rangeFromSteps, rangeToSteps, singleSteps, wheelTarget]);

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
        transition: POPOVER_TRANSITION,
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

  const rowMotion = reduceMotion
    ? {
        initial: false,
        exit: undefined,
        transition: { duration: 0 },
      }
    : {
        initial: { height: 0, opacity: 0 },
        exit: { height: 0, opacity: 0 },
        transition: {
          height: { duration: 0.22, ease: ROW_EASE },
          opacity: { duration: 0.16, ease: 'easeOut' },
        },
      };

  const emptyStateMotion = reduceMotion
    ? {
        initial: false,
        exit: undefined,
        transition: { duration: 0 },
      }
    : {
        initial: { opacity: 0 },
        exit: { opacity: 0 },
        transition: EMPTY_TRANSITION,
      };

  const singlePrefix = SINGLE_PREFIX_BY_MODE[builderMode] ?? '';
  const duplicateLabel =
    duplicateMatch && candidateLabel && duplicateMatch !== candidateLabel
      ? `Covered by ${duplicateMatch}`
      : 'Already added';
  const viewTransitionClass =
    !reduceMotion && viewSwapDirection === 'forward'
      ? 'step-ranges-view-forward'
      : !reduceMotion && viewSwapDirection === 'back'
        ? 'step-ranges-view-back'
        : '';

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      overlayClassName="z-60"
      contentClassName="w-full max-w-lg md:max-w-xl p-5 md:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <StepsIcon
            size={22}
            className="text-accent-blue shrink-0"
            aria-hidden="true"
          />
          <h3 className="text-foreground font-bold text-xl leading-tight truncate">
            Step Ranges
          </h3>
        </div>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          {typeof onOpenCalorieTargetModal === 'function' && (
            <button
              type="button"
              onClick={() => {
                setIsInfoOpen(false);
                onOpenCalorieTargetModal();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-foreground transition-colors press-feedback focus-ring md:hover:border-accent-blue"
            >
              <GoalTargetIcon
                size={14}
                className="text-accent-blue"
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Calorie </span>Target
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
              aria-label="How step ranges are estimated"
              aria-expanded={isInfoOpen}
            >
              <Info size={15} aria-hidden="true" />
            </button>

            <AnimatePresence>
              {isInfoOpen && (
                <motion.div
                  key="step-ranges-info-backdrop"
                  data-testid="step-ranges-info-backdrop"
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
                  key="step-ranges-info-card"
                  role="region"
                  aria-label="How step ranges are estimated"
                  initial={popoverMotion.initial}
                  animate={popoverMotion.animate}
                  exit={popoverMotion.exit}
                  transition={popoverMotion.transition}
                  className="absolute right-0 top-full mt-2 z-20 origin-top-right w-[min(20rem,calc(100vw-4.5rem))] rounded-2xl border border-border/80 bg-surface/95 supports-[backdrop-filter]:bg-surface/90 backdrop-blur-xl p-3.5 shadow-2xl shadow-background/40"
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <p className="text-foreground text-sm font-semibold leading-tight">
                      How ranges are estimated
                    </p>
                    <button
                      type="button"
                      onClick={() => setIsInfoOpen(false)}
                      className="h-6 w-6 rounded-full text-muted md:hover:text-foreground md:hover:bg-surface-highlight transition-colors flex items-center justify-center focus-ring pressable-inline"
                      aria-label="Close step range info"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>

                  <ul className="space-y-2 text-xs leading-relaxed text-muted">
                    <li className="flex items-start gap-2">
                      <StepsIcon
                        size={13}
                        className="text-accent-blue shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>
                        <span className="text-foreground font-medium tabular-nums">
                          Exact (10k)
                        </span>{' '}
                        uses that exact step count, while{' '}
                        <span className="text-foreground font-medium tabular-nums">
                          Range (10k-12k)
                        </span>{' '}
                        uses the midpoint between both bounds.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <ArrowLeftRight
                        size={13}
                        className="text-accent-indigo shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>
                        <span className="text-foreground font-medium tabular-nums">
                          Under (&lt;10k)
                        </span>{' '}
                        estimates at 75% of the limit, and{' '}
                        <span className="text-foreground font-medium tabular-nums">
                          Over (&gt;20k)
                        </span>{' '}
                        estimates at 115% of the floor.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <BurnIcon
                        size={13}
                        className="text-accent-blue shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>
                        Step burn (
                        <span className="text-foreground font-medium">
                          {units.energy.unit}
                        </span>
                        ) is calculated from your height, weight, and stride
                        length.
                      </span>
                    </li>
                  </ul>

                  <div className="mt-3 rounded-xl bg-surface-highlight/70 border border-border/70 px-3 py-2 text-xs">
                    <p className="text-foreground font-medium">
                      Active goal protection
                    </p>
                    <p className="text-muted mt-1 leading-relaxed">
                      Your active goal stays locked here — switch in{' '}
                      <span className="text-foreground font-medium">
                        Calorie Target
                      </span>{' '}
                      first if you want to remove it.
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Section 1: Active Ranges or Presets */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span
            key={activeView}
            className={`inline-block text-[11px] font-semibold uppercase tracking-wide text-muted tabular-nums ${viewTransitionClass}`}
          >
            {activeView === 'presets'
              ? 'Step Ladders'
              : `Active Ranges · ${resolvedStepRanges.length}`}
          </span>
          <button
            type="button"
            onClick={() =>
              transitionToView(activeView === 'presets' ? 'ranges' : 'presets')
            }
            aria-pressed={activeView === 'presets'}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors focus-ring pressable-inline ${
              activeView === 'presets'
                ? 'border-accent-blue/40 bg-accent-blue/15 text-accent-blue'
                : 'border-border/60 bg-surface-highlight/60 text-muted md:hover:text-foreground md:hover:border-muted/50'
            }`}
          >
            <Layers size={12} aria-hidden="true" />
            {activeView === 'presets' ? 'Back to list' : 'Presets'}
          </button>
        </div>

        {/* Fixed-height scroll viewport keeps the modal sheet stationary and
            avoids `SmoothHeight`'s `clip-path` + `opacity: 0` swap flash; the
            inner panel plays a single-layer directional CSS fade/nudge. */}
        {activeView === 'presets' ? (
          <div key="presets-scroll" className={SECTION_LIST_HEIGHT_CLASS}>
            <div
              data-testid="step-ranges-view-panel"
              className={`space-y-2.5 ${viewTransitionClass}`}
            >
              {STEP_RANGE_PRESETS.map((preset) => {
                const isActive = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    className={`w-full rounded-xl border p-3.5 text-left transition-colors focus-ring pressable-card ${
                      isActive
                        ? 'border-accent-blue/60 bg-accent-blue/10'
                        : 'border-border/50 bg-surface-highlight/50 md:hover:border-accent-blue/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-foreground font-semibold text-sm">
                        {preset.label}
                      </span>
                      {isActive ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-blue">
                          <Check size={13} aria-hidden="true" />
                          Active
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted tabular-nums">
                          {preset.ranges.length} ranges
                        </span>
                      )}
                    </div>
                    <p className="text-muted text-xs mt-0.5">
                      {preset.description}
                    </p>
                    <p className="text-foreground/75 text-[11px] tabular-nums mt-1.5 leading-relaxed">
                      {preset.ranges.join(' · ')}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div
            key="ranges-scroll"
            ref={listScrollRef}
            className={`${SECTION_LIST_HEIGHT_CLASS} flex flex-col`}
            style={{ overflowAnchor: 'none' }}
          >
            <div
              data-testid="step-ranges-view-panel"
              className={`min-h-full shrink-0 flex flex-col ${viewTransitionClass}`}
            >
              {/* Rows expand in / collapse out as ranges are added or removed;
                  each row carries its own bottom gap inside the collapsing
                  wrapper so the list glides cleanly without jumping. */}
              <ul aria-label="Configured step ranges">
                <AnimatePresence initial={false}>
                  {rangeRows.map(
                    ({ range, details, estimateLabel, isActiveGoal }) => {
                      const isHighlighted = highlightedRange === range;
                      return (
                        <motion.li
                          key={range}
                          initial={rowMotion.initial}
                          animate={ROW_ANIMATE}
                          exit={rowMotion.exit}
                          transition={rowMotion.transition}
                          style={{ overflow: 'hidden' }}
                          ref={(node) => {
                            if (node) {
                              rowRefs.current.set(range, node);
                            } else {
                              rowRefs.current.delete(range);
                            }
                          }}
                        >
                          <div className="pb-2">
                            <div
                              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors ${
                                isHighlighted
                                  ? 'border-accent-blue/60 bg-accent-blue/10'
                                  : isActiveGoal
                                    ? 'border-accent-blue/40 bg-surface-highlight/50'
                                    : 'border-border/50 bg-surface-highlight/50'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-foreground font-bold text-base tabular-nums truncate">
                                    {range}
                                  </span>
                                  {isActiveGoal && (
                                    <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue">
                                      Active goal
                                    </span>
                                  )}
                                </div>
                                <p className="text-muted text-xs tabular-nums mt-0.5">
                                  {estimateLabel}
                                </p>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <span className="text-accent-green font-semibold text-xs tabular-nums whitespace-nowrap">
                                  {units.energy.format(details.calories, {
                                    signed: true,
                                  })}
                                </span>
                                {isActiveGoal ? (
                                  <span
                                    title="Switch active target to remove"
                                    aria-label={`${range} is the active goal and cannot be removed`}
                                    className="h-9 w-9 rounded-lg text-accent-blue/75 bg-accent-blue/10 flex items-center justify-center"
                                  >
                                    <Lock size={14} aria-hidden="true" />
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleRemove(range)}
                                    aria-label={`Remove ${range} step range`}
                                    className="h-9 w-9 rounded-lg text-muted md:hover:text-accent-red md:hover:bg-accent-red/10 active:text-accent-red active:bg-accent-red/10 flex items-center justify-center transition-colors focus-ring pressable-inline"
                                  >
                                    <Trash2 size={15} aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </motion.li>
                      );
                    }
                  )}
                </AnimatePresence>
              </ul>

              <AnimatePresence initial={false}>
                {rangeRows.length === 0 && (
                  <motion.div
                    key="step-ranges-empty"
                    initial={emptyStateMotion.initial}
                    animate={EMPTY_ANIMATE}
                    exit={emptyStateMotion.exit}
                    transition={emptyStateMotion.transition}
                    className="flex-1 flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface-highlight/30 px-4 py-6 text-center"
                  >
                    <StepsIcon
                      size={22}
                      className="text-muted mb-2"
                      aria-hidden="true"
                    />
                    <p className="text-foreground text-sm font-semibold">
                      No step ranges yet
                    </p>
                    <p className="text-muted text-xs mt-1 max-w-[24ch]">
                      Build a custom range below, or restore the default ladder.
                    </p>
                    <button
                      type="button"
                      onClick={handleRestoreDefaults}
                      className="mt-3.5 inline-flex items-center gap-1.5 rounded-lg bg-accent-blue/15 px-3.5 py-2 text-xs font-semibold text-accent-blue md:hover:bg-accent-blue/25 focus-ring pressable-inline"
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      Restore defaults
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        )}
      </div>

      {/* Section 2: Structured Add Range Builder */}
      <div className="mt-4 pt-4 border-t border-border/50">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted mb-2">
          Add Range
        </p>

        <SegmentedToggle
          ariaLabel="Step range type"
          options={BUILDER_MODES}
          value={builderMode}
          onChange={handleModeChange}
        />

        <div className="mt-3">
          <SmoothHeight swapKey={builderMode === 'range' ? 'range' : 'single'}>
            {builderMode === 'range' ? (
              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  <span className="block text-xs text-muted mb-1">From</span>
                  <button
                    type="button"
                    onClick={() => openWheelFor('from')}
                    aria-label="Select minimum steps"
                    className="w-full h-11 rounded-lg border border-border bg-surface-highlight px-3 flex items-center justify-between gap-2 text-left focus-ring pressable-inline md:hover:border-muted/50"
                  >
                    <span className="text-foreground font-bold text-base tabular-nums truncate">
                      {rangeFromSteps.toLocaleString()}
                    </span>
                    <ChevronsUpDown
                      size={15}
                      className="text-muted shrink-0"
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <span
                  aria-hidden="true"
                  className="h-11 flex items-center text-muted font-semibold px-0.5 shrink-0"
                >
                  –
                </span>

                <div className="flex-1 min-w-0">
                  <span className="block text-xs text-muted mb-1">To</span>
                  <button
                    type="button"
                    onClick={() => openWheelFor('to')}
                    aria-label="Select maximum steps"
                    className="w-full h-11 rounded-lg border border-border bg-surface-highlight px-3 flex items-center justify-between gap-2 text-left focus-ring pressable-inline md:hover:border-muted/50"
                  >
                    <span className="text-foreground font-bold text-base tabular-nums truncate">
                      {rangeToSteps.toLocaleString()}
                    </span>
                    <ChevronsUpDown
                      size={15}
                      className="text-muted shrink-0"
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleNudgeSingle(-STEP_RANGE_NUDGE_INCREMENT)}
                  disabled={singleSteps <= STEP_RANGE_MIN_STEPS}
                  aria-label="Decrease step count"
                  className="h-11 w-11 shrink-0 rounded-lg border border-border bg-surface-highlight text-foreground flex items-center justify-center transition-colors focus-ring pressable-inline md:hover:border-muted/50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Minus size={16} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => openWheelFor('single')}
                  aria-label="Open step count wheel picker"
                  className="flex-1 min-w-0 h-11 rounded-lg border border-border bg-surface-highlight px-3.5 flex items-center justify-between gap-2 text-left transition-colors focus-ring pressable-inline md:hover:border-muted/50"
                >
                  <span className="flex items-baseline gap-1.5 min-w-0 truncate">
                    {singlePrefix && (
                      <span className="text-accent-blue font-bold text-base">
                        {singlePrefix}
                      </span>
                    )}
                    <span className="text-foreground font-bold text-base tabular-nums">
                      {singleSteps.toLocaleString()}
                    </span>
                    <span className="text-muted text-xs">steps</span>
                  </span>
                  <ChevronsUpDown
                    size={15}
                    className="text-muted shrink-0"
                    aria-hidden="true"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => handleNudgeSingle(STEP_RANGE_NUDGE_INCREMENT)}
                  disabled={singleSteps >= STEP_RANGE_MAX_STEPS}
                  aria-label="Increase step count"
                  className="h-11 w-11 shrink-0 rounded-lg border border-border bg-surface-highlight text-foreground flex items-center justify-center transition-colors focus-ring pressable-inline md:hover:border-muted/50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Plus size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </SmoothHeight>
        </div>

        {/* Live Auditable Preview + Add Action */}
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-surface-highlight/60 px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-foreground font-bold text-sm tabular-nums truncate">
                {candidateLabel ?? '—'}
              </span>
              {duplicateMatch && (
                <span className="text-[11px] font-medium text-accent-amber truncate">
                  · {duplicateLabel}
                </span>
              )}
            </div>
            <p className="text-muted text-xs tabular-nums mt-0.5 truncate">
              {candidateEstimate}
              {candidateDetails && (
                <>
                  {' · '}
                  <span className="text-accent-green font-semibold">
                    {units.energy.format(candidateDetails.calories, {
                      signed: true,
                    })}
                  </span>
                </>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            disabled={!canAdd}
            className="shrink-0 bg-primary text-primary-foreground px-4 py-2.5 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 transition-all focus-ring press-feedback md:hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus size={16} aria-hidden="true" />
            Add
          </button>
        </div>
      </div>

      {/* Footer */}
      <div className="mt-4">
        <button
          type="button"
          onClick={onClose}
          className="w-full bg-surface-highlight md:hover:bg-surface-highlight/80 text-foreground px-6 py-3 rounded-lg font-medium transition-all focus-ring press-feedback"
        >
          Done
        </button>
      </div>

      <NumericValuePickerModal
        isOpen={stepWheelModal.isOpen}
        isClosing={stepWheelModal.isClosing}
        title={wheelConfig.title}
        value={wheelConfig.value}
        min={wheelConfig.min}
        max={wheelConfig.max}
        step={STEP_RANGE_WHEEL_INCREMENT}
        unitLabel="Steps"
        formatOption={formatWheelSteps}
        onCancel={stepWheelModal.requestClose}
        onSave={handleWheelSave}
      />

      <ConfirmActionModal
        isOpen={presetConfirmModal.isOpen}
        isClosing={presetConfirmModal.isClosing}
        title={
          pendingPresetConfirm
            ? `Apply ${pendingPresetConfirm.preset.label} preset?`
            : 'Apply preset?'
        }
        description={presetConfirmDescription}
        confirmLabel="Apply"
        cancelLabel="Cancel"
        tone="default"
        onConfirm={handleConfirmApplyPreset}
        onCancel={handleCancelApplyPreset}
      />
    </ModalShell>
  );
};
