import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronRight,
  Info,
  Pin,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  WifiOff,
} from 'lucide-react';
import {
  GoalTargetIcon,
  StepsIcon,
} from '../../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import {
  getGoalMeta,
  goals as baseGoals,
} from '../../../../constants/goals/goals.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import { useOneTimeHint } from '../../../../hooks/useOneTimeHint.ts';
import {
  DEFAULT_STEP_RANGES,
  formatCompactStepCount,
  getStepDetails,
} from '../../../../utils/calculations/steps.ts';
import {
  describeTargetSwitchConfirmation,
  sortWithPinnedFirst,
} from '../../../../utils/calculations/calorieTargetPresentation.ts';
import { normalizeOnTargetTolerance } from '../../../../constants/goals/onTarget.ts';
import { formatIntakeRange } from '../../../../utils/calculations/dayLedgerPresentation.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import { PinHintToast } from '../../common/PinHintToast.tsx';
import { showToast } from '../../../../services/toast.ts';
import {
  FullscreenBackButton,
  FullscreenHeaderActionButton,
  FullscreenHeaderActionDivider,
  FullscreenHeaderActionPill,
} from '../../common/FullscreenHeaderButtons.tsx';
import { StepEstimatorCard } from '../../common/CalorieMapCompanionCards.tsx';
import { CalorieTargetConfirmModal } from '../common/CalorieTargetConfirmModal.tsx';
import { CalorieMapInfoModal } from '../info/CalorieMapInfoModal.tsx';
import {
  clampCustomTdeeModifierPercent,
  formatCustomTdeeModifierPercent,
} from '../../../../utils/calculations/customTdeeModifier.ts';
import type { PointerEvent } from 'react';
import type {
  BreakdownRequest,
  CalorieTargetOption,
} from '../../../../hooks/useCalorieTargetAndBreakdown.ts';
import type { DayType } from '../../../../types/primitives.ts';
import type { AdaptiveThermogenesisMode } from '../../../../types/snapshots.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type { EnergyMapActions } from '../../../../types/store.ts';
import type { EatingTargetResolution } from '../../../../utils/calculations/steps.ts';
import type {
  ActiveTargetCue,
  TargetSwitchConfirmationCopy,
} from '../../../../utils/calculations/calorieTargetPresentation.ts';
import type { CalorieBreakdown } from '../../../../utils/calculations/calculations.ts';

type RangeDetails = ReturnType<EnergyMapActions['calculateTargetForGoal']>;
type RangeBreakdown = Pick<CalorieBreakdown, 'total'> &
  Partial<CalorieBreakdown>;

interface CalorieMapModalProps extends ModalBaseProps {
  stepRanges?: string[];
  selectedGoal: string;
  selectedDay: DayType;
  goals?: typeof baseGoals;
  /** The range used as today's explicit calorie target, if one is. */
  activeStepRange?: string | null;
  liveStepData?: {
    stepCount: number;
    distanceMeters?: number | null;
    flightsClimbed?: number | null;
    tefContext?: BreakdownRequest['tefContext'];
  } | null;
  quickEstimateTefContext?: BreakdownRequest['tefContext'];
  adaptiveThermogenesisMode?: AdaptiveThermogenesisMode;
  onManageStepRanges?: () => void;
  onOpenBreakdown?: (
    requestOrSteps: BreakdownRequest | BreakdownRequest['steps']
  ) => void;
  rangeDetailsBySteps?: Record<string, RangeDetails>;
  isSelectedRange?: (range: string) => boolean;
  stepGoal?: number;
  calorieTargetOptions?: CalorieTargetOption[];
  selectedCalorieTargetKey?: string | null;
  currentTargetCalories?: number | null;
  activeTargetResolution?: EatingTargetResolution;
  activeTargetCue?: ActiveTargetCue;
  healthSyncConnected?: boolean | null;
  onSelectCalorieTarget?: (option: CalorieTargetOption) => void;
  pinnedCalorieTargets?: string[];
  onTogglePinnedCalorieTarget?: (targetId: string) => void;
  onTargetToleranceKcal?: number;
}

const GOAL_TEXT_CLASSES: Record<string, string> = {
  aggressive_bulk: 'text-accent-purple',
  bulking: 'text-accent-green',
  maintenance: 'text-accent-blue/80',
  cutting: 'text-accent-yellow',
  aggressive_cut: 'text-accent-orange',
};

const LONG_PRESS_DURATION = 650;
const MODAL_CLOSE_DELAY = 180;

interface PendingTargetSwitch {
  option: CalorieTargetOption;
  toastTitle: string;
  toastDetail: string;
  copy: TargetSwitchConfirmationCopy;
}

const GOAL_TILE_CLASSES: Record<string, string> = {
  aggressive_bulk: 'bg-accent-purple/15',
  bulking: 'bg-accent-green/15',
  maintenance: 'bg-accent-blue/15',
  cutting: 'bg-accent-yellow/15',
  aggressive_cut: 'bg-accent-orange/15',
};

/**
 * Fullscreen Unified Calorie Target Hub.
 *
 * Vertical order:
 *   1. Step-Based Targets (Live Steps, Daily Step Goal, grouped Average Steps)
 *   2. Step Ranges (adaptive layout, hold to pin to top)
 *   3. Step Estimator (swipe-safe companion card, intentionally no divider)
 */
export const CalorieMapModal = memo(function CalorieMapModal({
  isOpen,
  isClosing,
  onClose,
  stepRanges,
  selectedGoal,
  selectedDay,
  goals,
  activeStepRange = null,
  liveStepData,
  quickEstimateTefContext,
  adaptiveThermogenesisMode = 'off',
  onManageStepRanges,
  onOpenBreakdown,
  rangeDetailsBySteps,
  isSelectedRange,
  stepGoal,
  calorieTargetOptions = [],
  selectedCalorieTargetKey = null,
  currentTargetCalories = null,
  activeTargetResolution,
  activeTargetCue,
  healthSyncConnected = null,
  onSelectCalorieTarget,
  pinnedCalorieTargets,
  onTogglePinnedCalorieTarget,
  onTargetToleranceKcal,
}: CalorieMapModalProps) {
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
      pinnedCalorieTargets: state.pinnedCalorieTargets ?? [],
      hasSeenPinHint: state.userData?.hasSeenCalorieMapPinHint === true,
      confirmCalorieTargetSwitch:
        state.userData?.confirmCalorieTargetSwitch !== false,
      calculateTargetForGoal: state.calculateTargetForGoal,
      addStepRange: state.addStepRange,
      setStepRanges: state.setStepRanges,
      togglePinnedCalorieTarget: state.togglePinnedCalorieTarget,
      markCalorieMapPinHintSeen: state.markCalorieMapPinHintSeen,
      handleUserDataChange: state.handleUserDataChange,
    }),
    shallow
  );

  const resolvedStepRanges = useMemo(
    () => (Array.isArray(stepRanges) ? stepRanges : store.stepRanges),
    [stepRanges, store.stepRanges]
  );
  const resolvedStepGoal = stepGoal ?? store.stepGoal;
  const resolvedPinnedIds = useMemo(
    () =>
      Array.isArray(pinnedCalorieTargets)
        ? pinnedCalorieTargets
        : store.pinnedCalorieTargets,
    [pinnedCalorieTargets, store.pinnedCalorieTargets]
  );
  const handleTogglePin = useCallback(
    (targetId: string) => {
      if (onTogglePinnedCalorieTarget) {
        onTogglePinnedCalorieTarget(targetId);
      } else {
        store.togglePinnedCalorieTarget(targetId);
      }
    },
    [onTogglePinnedCalorieTarget, store]
  );

  const resolvedGoalMeta =
    getGoalMeta(selectedGoal, goals ?? baseGoals) ?? getGoalMeta(selectedGoal);
  const GoalIcon = resolvedGoalMeta?.icon ?? GoalTargetIcon;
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

  const calcDeps = useMemo(
    () => ({
      userData: store.userData,
      bmr: store.bmr,
      cardioTypes: store.cardioTypes,
      trainingTypes: store.trainingTypes,
      heartRateProfile: store.heartRateProfile,
      isGoalLockedByActivePhase: store.isGoalLockedByActivePhase,
      activePhaseId: store.activePhaseId,
      selectedDay,
      selectedGoal,
      quickEstimateTefContext,
      adaptiveThermogenesisMode,
    }),
    [
      store.userData,
      store.bmr,
      store.cardioTypes,
      store.trainingTypes,
      store.heartRateProfile,
      store.isGoalLockedByActivePhase,
      store.activePhaseId,
      selectedDay,
      selectedGoal,
      quickEstimateTefContext,
      adaptiveThermogenesisMode,
    ]
  );

  const calculateTargetForGoal = store.calculateTargetForGoal;
  const resolvedRangeDetailsBySteps = useMemo(() => {
    if (rangeDetailsBySteps) {
      return rangeDetailsBySteps;
    }
    const details: Record<string, RangeDetails> = {};
    resolvedStepRanges.forEach((steps) => {
      details[steps] = calculateTargetForGoal(
        steps,
        isTrainingDay,
        selectedGoal,
        {
          stepMetrics: null,
          tefContext: quickEstimateTefContext,
          adaptiveThermogenesisContext: { mode: adaptiveThermogenesisMode },
        }
      );
    });
    return details;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    rangeDetailsBySteps,
    resolvedStepRanges,
    calculateTargetForGoal,
    isTrainingDay,
    selectedGoal,
    quickEstimateTefContext,
    adaptiveThermogenesisMode,
    calcDeps,
  ]);

  const stepMetaByRange = useMemo(() => {
    const map: Record<string, ReturnType<typeof getStepDetails>> = {};
    resolvedStepRanges.forEach((steps) => {
      map[steps] = getStepDetails(steps, userProfile);
    });
    return map;
  }, [resolvedStepRanges, userProfile]);

  const liveOption = useMemo(
    () => calorieTargetOptions.find((opt) => opt.type === 'live_steps') ?? null,
    [calorieTargetOptions]
  );
  const stepGoalOption = useMemo(
    () => calorieTargetOptions.find((opt) => opt.type === 'step_goal') ?? null,
    [calorieTargetOptions]
  );
  const averageOptions = useMemo(
    () => calorieTargetOptions.filter((opt) => opt.type === 'average_steps'),
    [calorieTargetOptions]
  );
  const stepRangeOptionByRange = useMemo(() => {
    const map: Record<string, CalorieTargetOption> = {};
    calorieTargetOptions.forEach((opt) => {
      if (opt.type === 'step_range' && typeof opt.steps === 'string') {
        map[opt.steps] = opt;
      }
    });
    return map;
  }, [calorieTargetOptions]);

  const [previewAvgWindow, setPreviewAvgWindow] = useState<string | null>(null);
  const activeSelectedAvgWindow = useMemo(() => {
    if (selectedCalorieTargetKey?.startsWith('average_steps:')) {
      return selectedCalorieTargetKey.slice('average_steps:'.length);
    }
    return null;
  }, [selectedCalorieTargetKey]);

  const displayedAvgOption = useMemo(() => {
    if (averageOptions.length === 0) return null;
    if (activeSelectedAvgWindow) {
      const match = averageOptions.find(
        (opt) => opt.windowKey === activeSelectedAvgWindow
      );
      if (match) return match;
    }
    if (previewAvgWindow) {
      const match = averageOptions.find(
        (opt) => opt.windowKey === previewAvgWindow
      );
      if (match) return match;
    }
    return averageOptions[0];
  }, [activeSelectedAvgWindow, averageOptions, previewAvgWindow]);

  const sortedStepRanges = useMemo(() => {
    const fakeItems = resolvedStepRanges.map((steps) => ({
      id: `step_range:${steps}`,
      key: `step_range:${steps}`,
      steps,
    }));
    return sortWithPinnedFirst(fakeItems, resolvedPinnedIds).map(
      (item) => item.steps
    );
  }, [resolvedPinnedIds, resolvedStepRanges]);

  const setStepRanges = store.setStepRanges;
  const handleRestoreDefaults = useCallback(() => {
    setStepRanges(DEFAULT_STEP_RANGES);
  }, [setStepRanges]);

  const rangeCount = sortedStepRanges.length;
  const activeCustomTdeeModifierPercent = store.userData
    ?.customTdeeModifierEnabled
    ? clampCustomTdeeModifierPercent(
        store.userData?.customTdeeModifierPercent,
        0
      )
    : 0;

  const isHealthOffline = healthSyncConnected === false;
  const isHealthConnecting = healthSyncConnected === null;
  const resolvedTolerance = normalizeOnTargetTolerance(
    onTargetToleranceKcal ?? store.userData?.onTargetToleranceKcal
  );
  const formatTargetRange = (targetCalories: number) =>
    formatIntakeRange(
      {
        low: Math.max(0, Math.round(targetCalories) - resolvedTolerance),
        high: Math.round(targetCalories) + resolvedTolerance,
      },
      units
    );
  const isLiveSelected =
    !isHealthOffline && selectedCalorieTargetKey === 'live_steps';
  const isGoalSelected = selectedCalorieTargetKey === 'step_goal';
  const isAvgSelected = Boolean(
    displayedAvgOption && selectedCalorieTargetKey === displayedAvgOption.key
  );

  const showOfflineBanner = isHealthOffline;
  const showAutoBumpBanner =
    !showOfflineBanner &&
    !isHealthConnecting &&
    activeTargetResolution?.mode === 'auto_bumped';

  const openOptionBreakdown = (
    option: CalorieTargetOption,
    stepSource: BreakdownRequest['stepSource'],
    stepSourceLabel: string | null,
    liveOverride?: {
      stepMetrics: BreakdownRequest['stepMetrics'];
      tefContext: BreakdownRequest['tefContext'];
    }
  ) => {
    onOpenBreakdown?.({
      steps: option.steps ?? 0,
      stepMetrics: liveOverride ? liveOverride.stepMetrics : null,
      stepSource,
      stepSourceLabel,
      tefContext: liveOverride?.tefContext ?? quickEstimateTefContext,
      adaptiveThermogenesisContext: { mode: adaptiveThermogenesisMode },
      isToday: true,
    });
  };

  const formatRangeOption = (steps: string): CalorieTargetOption => {
    const existing = stepRangeOptionByRange[steps];
    if (existing) return existing;
    const details = resolvedRangeDetailsBySteps[steps];
    return {
      id: `step_range:${steps}`,
      key: `step_range:${steps}`,
      type: 'step_range',
      label: 'Step Range',
      steps,
      targetCalories: details?.targetCalories ?? 0,
      tdee: details?.breakdown?.total ?? 0,
      difference: details?.difference ?? 0,
    };
  };

  const [longPressingId, setLongPressingId] = useState<string | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextClickRef = useRef(false);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const pinHint = useOneTimeHint({
    canShow: isOpen && !isClosing && rangeCount > 1,
    hasSeen: store.hasSeenPinHint,
    onSeen: store.markCalorieMapPinHintSeen,
  });

  const handleRangePressStart = (pinId: string, event: PointerEvent) => {
    if (event?.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    setLongPressingId(pinId);
    skipNextClickRef.current = false;

    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
    }

    longPressTimerRef.current = setTimeout(() => {
      handleTogglePin(pinId);
      skipNextClickRef.current = true;
      pinHint.dismiss();
      setLongPressingId(null);
      longPressTimerRef.current = null;
    }, LONG_PRESS_DURATION);
  };

  const handleRangePressEnd = (shouldResetSkip = false) => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    setLongPressingId(null);

    if (shouldResetSkip) {
      skipNextClickRef.current = false;
    }
  };

  const infoModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const confirmSwitchModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const [pendingSwitch, setPendingSwitch] =
    useState<PendingTargetSwitch | null>(null);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    if (!confirmSwitchModal.isClosing) {
      return;
    }
    const timeout = setTimeout(() => {
      setPendingSwitch(null);
      setDontShowAgain(false);
    }, MODAL_CLOSE_DELAY);
    return () => clearTimeout(timeout);
  }, [confirmSwitchModal.isClosing]);

  const resolvedCurrentTargetCalories = useMemo(() => {
    if (
      currentTargetCalories != null &&
      Number.isFinite(Number(currentTargetCalories))
    ) {
      return Number(currentTargetCalories);
    }
    if (selectedCalorieTargetKey) {
      const match = calorieTargetOptions.find(
        (opt) => opt.key === selectedCalorieTargetKey
      );
      if (match && Number.isFinite(Number(match.targetCalories))) {
        return Number(match.targetCalories);
      }
    }
    if (activeStepRange) {
      const details = resolvedRangeDetailsBySteps[activeStepRange];
      if (details && Number.isFinite(Number(details.targetCalories))) {
        return Number(details.targetCalories);
      }
    }
    return null;
  }, [
    activeStepRange,
    calorieTargetOptions,
    currentTargetCalories,
    resolvedRangeDetailsBySteps,
    selectedCalorieTargetKey,
  ]);

  const notifyTargetChanged = (title: string, detail: string) => {
    showToast({ title, detail, tone: 'success' });
  };

  const commitTargetSwitch = (
    option: CalorieTargetOption,
    toastTitle: string,
    toastDetail: string
  ) => {
    onSelectCalorieTarget?.(option);
    notifyTargetChanged(toastTitle, toastDetail);
  };

  const requestTargetSwitch = (
    option: CalorieTargetOption,
    toastTitle: string,
    toastDetail: string
  ) => {
    if (!store.confirmCalorieTargetSwitch) {
      commitTargetSwitch(option, toastTitle, toastDetail);
      return;
    }
    const copy = describeTargetSwitchConfirmation({
      option,
      currentTargetCalories: resolvedCurrentTargetCalories,
      healthSyncConnected,
      energy: units.energy,
    });
    setPendingSwitch({ option, toastTitle, toastDetail, copy });
    setDontShowAgain(false);
    confirmSwitchModal.open();
  };

  const handleConfirmTargetSwitch = () => {
    if (!pendingSwitch) {
      confirmSwitchModal.requestClose();
      return;
    }
    if (dontShowAgain) {
      store.handleUserDataChange('confirmCalorieTargetSwitch', false);
    }
    commitTargetSwitch(
      pendingSwitch.option,
      pendingSwitch.toastTitle,
      pendingSwitch.toastDetail
    );
    confirmSwitchModal.requestClose();
  };

  const handleCancelTargetSwitch = () => {
    confirmSwitchModal.requestClose();
  };

  const handleSelectLiveSteps = (option: CalorieTargetOption) => {
    if (isLiveSelected) {
      return;
    }
    const steps = liveStepData?.stepCount ?? (Number(option.steps) || 0);
    requestTargetSwitch(
      option,
      'Target set to Live Steps',
      `${units.energy.format(option.targetCalories)} · ${steps.toLocaleString()} steps`
    );
  };

  const handleSelectStepGoal = (option: CalorieTargetOption) => {
    if (isGoalSelected) {
      if (activeTargetResolution?.mode === 'est_fallback') {
        onSelectCalorieTarget?.(option);
      }
      return;
    }
    requestTargetSwitch(
      option,
      'Target set to Daily Step Goal',
      `${units.energy.format(option.targetCalories)} · ${resolvedStepGoal.toLocaleString()} steps`
    );
  };

  const handleSelectAverageCard = (option: CalorieTargetOption) => {
    if (option.windowKey) setPreviewAvgWindow(option.windowKey);
    if (selectedCalorieTargetKey === option.key) {
      if (activeTargetResolution?.mode === 'est_fallback') {
        onSelectCalorieTarget?.(option);
      }
      return;
    }
    const label = option.windowKey
      ? `${option.windowKey} avg`
      : 'Average Steps';
    requestTargetSwitch(
      option,
      `Target set to ${label}`,
      `${units.energy.format(option.targetCalories)} · ${(Number(option.steps) || 0).toLocaleString()} steps`
    );
  };

  const handleSelectAverageChip = (option: CalorieTargetOption) => {
    if (option.windowKey) setPreviewAvgWindow(option.windowKey);
    if (!isAvgSelected || selectedCalorieTargetKey === option.key) {
      return;
    }
    const label = option.windowKey
      ? `${option.windowKey} avg`
      : 'Average Steps';
    requestTargetSwitch(
      option,
      `Target set to ${label}`,
      `${units.energy.format(option.targetCalories)} · ${(Number(option.steps) || 0).toLocaleString()} steps`
    );
  };

  const handleSelectRange = (
    option: CalorieTargetOption,
    targetCalories: number
  ) => {
    if (skipNextClickRef.current) {
      skipNextClickRef.current = false;
      return;
    }
    const alreadyActive =
      selectedCalorieTargetKey === option.key ||
      (!selectedCalorieTargetKey && activeStepRange === option.steps);
    if (alreadyActive) {
      if (activeTargetResolution?.mode === 'est_fallback') {
        onSelectCalorieTarget?.(option);
      }
      return;
    }
    requestTargetSwitch(
      { ...option, targetCalories },
      `Target set to ${option.steps} steps`,
      units.energy.format(targetCalories)
    );
  };

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        onClose={onClose}
        fullHeight
        overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch!"
        contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] modal-content-fullscreen"
      >
        {/* Sticky fullscreen header bar — Edit Ranges and Info actions */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <FullscreenBackButton onClick={() => onClose?.()} />
            <h1 className="text-xl font-bold text-foreground leading-tight truncate">
              Calorie Map
            </h1>
          </div>

          <FullscreenHeaderActionPill isGroup ariaLabel="Calorie map actions">
            <FullscreenHeaderActionButton
              icon={SlidersHorizontal}
              label="Edit Ranges"
              showLabelOnMobile
              position="first"
              onClick={() => onManageStepRanges?.()}
              ariaLabel="Edit Ranges"
              title="Edit Ranges"
            />
            <FullscreenHeaderActionDivider />
            <FullscreenHeaderActionButton
              icon={Info}
              label="Info"
              position="last"
              onClick={infoModal.open}
              ariaLabel="About Calorie Map"
              title="About Calorie Map"
            />
          </FullscreenHeaderActionPill>
        </div>

        <div className="relative flex-1 min-h-0 flex flex-col">
          <PinHintToast isVisible={pinHint.isVisible}>
            Hold a range to pin it to the top
          </PinHintToast>
          {/* Scrollable body — matches SettingsModal/StepTrackerModal bg-surface, cards lift with bg-surface-highlight */}
          <div className="flex-1 overflow-y-auto bg-surface border-t border-border px-4 py-5 pb-10 space-y-6">
            {/* Goal & day context strip */}
            <div className="bg-surface-highlight/50 rounded-2xl px-4 py-3 border border-border/80 shadow-sm flex items-center justify-between gap-3">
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
                    {resolvedGoalMeta?.desc ?? 'At TDEE'}
                    {activeTargetCue?.shortText
                      ? ` · ${activeTargetCue.shortText}`
                      : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {activeCustomTdeeModifierPercent !== 0 && (
                  <span className="shrink-0 rounded-full border border-accent-amber/25 bg-accent-amber/10 px-2.5 py-1 text-xs font-semibold leading-none text-accent-amber tabular-nums">
                    {formatCustomTdeeModifierPercent(
                      activeCustomTdeeModifierPercent
                    )}{' '}
                    TDEE
                  </span>
                )}
                <span
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold leading-none ${dayPillClass}`}
                >
                  {dayLabel}
                </span>
              </div>
            </div>

            {/* Conditional Status Banner (auto-bump or disconnected only) */}
            {showOfflineBanner && (
              <div
                role="status"
                className="rounded-2xl border border-accent-amber/35 bg-accent-amber/10 px-4 py-3 flex items-start gap-2.5 text-xs"
              >
                <WifiOff
                  size={15}
                  className="text-accent-amber shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-foreground">
                    Health sync is disconnected
                  </p>
                  <p className="text-muted leading-relaxed">
                    Using{' '}
                    {activeTargetResolution?.sourceLabel ??
                      'your planned target'}{' '}
                    for today&apos;s target and TDEE, marked Est.
                  </p>
                </div>
              </div>
            )}

            {showAutoBumpBanner && activeTargetResolution && (
              <div
                role="status"
                className="rounded-2xl border border-accent-green/35 bg-accent-green/10 px-4 py-3 flex items-start gap-2.5 text-xs"
              >
                <ArrowUp
                  size={15}
                  className="text-accent-green shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-foreground">
                    Above your {activeTargetResolution.shortLabel} plan
                  </p>
                  <p className="text-muted leading-relaxed">
                    Live steps (
                    {(activeTargetResolution.steps ?? 0).toLocaleString()})
                    passed{' '}
                    {(
                      activeTargetResolution.plannedSteps ?? 0
                    ).toLocaleString()}
                    , so today&apos;s target automatically stepped up to live.
                  </p>
                </div>
              </div>
            )}

            {/* SECTION 1: Step-Based Targets */}
            <section aria-label="Step-Based Targets" className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="h-px flex-1 bg-border/80" />
                <span className="text-muted text-xs font-semibold uppercase tracking-wider">
                  Step-Based Targets
                </span>
                <div className="h-px flex-1 bg-border/80" />
              </div>

              <div className="space-y-2.5">
                {/* Live Steps Card (Default) */}
                {isHealthOffline || isHealthConnecting || !liveOption ? (
                  <div className="rounded-2xl border border-dashed border-border bg-surface-highlight/25 px-4 py-3.5 flex items-center justify-between gap-3 opacity-85">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-foreground font-bold text-sm">
                          Live Steps
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-semibold leading-none ${
                            isHealthConnecting
                              ? 'border-border bg-surface-highlight/70 text-muted'
                              : 'border-accent-amber/30 bg-accent-amber/10 text-accent-amber'
                          }`}
                        >
                          {isHealthConnecting ? 'Syncing' : 'Offline'}
                        </span>
                      </div>
                      <p className="text-muted text-xs">
                        {isHealthConnecting
                          ? 'Checking health sync for today’s steps…'
                          : 'Connect your health app to track actual daily TDEE.'}
                      </p>
                    </div>
                    <WifiOff
                      size={16}
                      className="text-muted shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                ) : (
                  <div
                    className={`rounded-2xl border transition-all shadow-sm overflow-hidden ${
                      isLiveSelected
                        ? 'border-accent-blue/60 bg-surface-highlight/70'
                        : 'border-border/80 bg-surface-highlight/45 md:hover:border-accent-blue/45'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectLiveSteps(liveOption)}
                      aria-label="Select Live Steps"
                      aria-pressed={isLiveSelected}
                      className="w-full px-4 pt-3.5 pb-2.5 text-left flex items-start justify-between gap-3 pressable-card focus-ring"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-foreground font-bold text-sm">
                            Live Steps
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full border border-accent-green/30 bg-accent-green/12 px-2 py-0.5 text-xs font-semibold text-accent-green leading-none">
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full bg-accent-green ${
                                reduceMotion ? '' : 'animate-pulse'
                              }`}
                            />
                            Live
                          </span>
                          {isLiveSelected && (
                            <span className="shrink-0 rounded-full border border-accent-blue/25 bg-accent-blue/10 px-2 py-0.5 text-xs font-semibold leading-none text-accent-blue">
                              Active target
                            </span>
                          )}
                        </div>
                        <p className="text-muted text-xs tabular-nums">
                          {(
                            liveStepData?.stepCount ??
                            (Number(liveOption.steps) || 0)
                          ).toLocaleString()}{' '}
                          steps today · Default
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-foreground font-bold text-lg tabular-nums leading-tight">
                          {units.energy.value(liveOption.targetCalories)}{' '}
                          <span className="text-xs font-medium text-muted">
                            {units.energy.unit}
                          </span>
                        </p>
                        <p className="text-muted text-xs tabular-nums">
                          ({formatTargetRange(liveOption.targetCalories)})
                        </p>
                        <p className="text-muted text-xs tabular-nums">
                          TDEE {units.energy.value(liveOption.tdee ?? 0)}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openOptionBreakdown(
                          liveOption,
                          'tracked',
                          null,
                          liveStepData
                            ? {
                                stepMetrics:
                                  liveStepData.distanceMeters != null ||
                                  liveStepData.flightsClimbed != null
                                    ? {
                                        distanceMeters:
                                          liveStepData.distanceMeters ?? null,
                                        flightsClimbed:
                                          liveStepData.flightsClimbed ?? null,
                                      }
                                    : null,
                                tefContext:
                                  liveStepData.tefContext ??
                                  quickEstimateTefContext,
                              }
                            : undefined
                        )
                      }
                      aria-label="View calorie breakdown for Live Steps"
                      className="w-full min-h-10 px-4 py-2.5 border-t border-border/80 flex items-center justify-between gap-2 text-xs font-semibold text-muted transition-colors md:hover:text-foreground md:hover:bg-surface-highlight/70 pressable-inline focus-ring"
                    >
                      <span>Breakdown</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </div>
                )}

                {/* Daily Step Goal Card */}
                {stepGoalOption && (
                  <div
                    className={`rounded-2xl border transition-all shadow-sm overflow-hidden ${
                      isGoalSelected
                        ? 'border-accent-blue/60 bg-surface-highlight/70'
                        : 'border-border/80 bg-surface-highlight/45 md:hover:border-accent-blue/45'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectStepGoal(stepGoalOption)}
                      aria-label="Select Daily Step Goal"
                      aria-pressed={isGoalSelected}
                      className="w-full px-4 py-3.5 text-left flex items-start justify-between gap-3 pressable-card focus-ring"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-foreground font-bold text-sm">
                            Daily Step Goal
                          </span>
                          {isGoalSelected && (
                            <span className="shrink-0 rounded-full border border-accent-blue/25 bg-accent-blue/10 px-2 py-0.5 text-xs font-semibold leading-none text-accent-blue">
                              Active target
                            </span>
                          )}
                        </div>
                        <p className="text-muted text-xs tabular-nums">
                          {resolvedStepGoal.toLocaleString()} steps · Planned
                          basis
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-foreground font-bold text-lg tabular-nums leading-tight">
                          {units.energy.value(stepGoalOption.targetCalories)}{' '}
                          <span className="text-xs font-medium text-muted">
                            {units.energy.unit}
                          </span>
                        </p>
                        <p className="text-muted text-xs tabular-nums">
                          ({formatTargetRange(stepGoalOption.targetCalories)})
                        </p>
                        <p className="text-muted text-xs tabular-nums">
                          TDEE {units.energy.value(stepGoalOption.tdee ?? 0)}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openOptionBreakdown(
                          stepGoalOption,
                          'calorie_target',
                          'Daily Step Target'
                        )
                      }
                      aria-label="View calorie breakdown for Daily Step Goal"
                      className="w-full min-h-10 px-4 py-2.5 border-t border-border/80 flex items-center justify-between gap-2 text-xs font-semibold text-muted transition-colors md:hover:text-foreground md:hover:bg-surface-highlight/70 pressable-inline focus-ring"
                    >
                      <span>Breakdown</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </div>
                )}

                {/* Grouped Average Steps Card (single card with 7d | 30d | 12m chips) */}
                {displayedAvgOption && (
                  <div
                    className={`rounded-2xl border transition-all shadow-sm overflow-hidden ${
                      isAvgSelected
                        ? 'border-accent-blue/60 bg-surface-highlight/70'
                        : 'border-border/80 bg-surface-highlight/45 md:hover:border-accent-blue/45'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        handleSelectAverageCard(displayedAvgOption)
                      }
                      aria-label="Select Average Steps"
                      aria-pressed={isAvgSelected}
                      className="w-full px-4 py-3.5 text-left flex items-start justify-between gap-3 pressable-card focus-ring"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-foreground font-bold text-sm">
                            Average Steps
                          </span>
                          {isAvgSelected && (
                            <span className="shrink-0 rounded-full border border-accent-blue/25 bg-accent-blue/10 px-2 py-0.5 text-xs font-semibold leading-none text-accent-blue">
                              Active target
                            </span>
                          )}
                        </div>
                        <p className="text-muted text-xs tabular-nums">
                          {(
                            Number(displayedAvgOption.steps) || 0
                          ).toLocaleString()}{' '}
                          steps · {displayedAvgOption.windowKey} rolling avg
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-foreground font-bold text-lg tabular-nums leading-tight">
                          {units.energy.value(
                            displayedAvgOption.targetCalories
                          )}{' '}
                          <span className="text-xs font-medium text-muted">
                            {units.energy.unit}
                          </span>
                        </p>
                        <p className="text-muted text-xs tabular-nums">
                          (
                          {formatTargetRange(displayedAvgOption.targetCalories)}
                          )
                        </p>
                        <p className="text-muted text-xs tabular-nums">
                          TDEE{' '}
                          {units.energy.value(displayedAvgOption.tdee ?? 0)}
                        </p>
                      </div>
                    </button>

                    {/* Inline window selector chips */}
                    <div className="px-4 pb-3 flex items-center gap-2">
                      {averageOptions.map((opt) => {
                        const chipSelected = opt.key === displayedAvgOption.key;
                        const compact = formatCompactStepCount(opt.steps);
                        return (
                          <button
                            key={opt.key ?? opt.windowKey}
                            type="button"
                            onClick={() => handleSelectAverageChip(opt)}
                            aria-pressed={chipSelected}
                            className={`flex-1 min-h-10 rounded-lg border px-2.5 py-2 text-xs font-semibold tabular-nums transition-colors pressable-inline focus-ring ${
                              chipSelected
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-surface/70 text-muted border-border/80 md:hover:text-foreground'
                            }`}
                          >
                            {opt.windowKey}
                            {compact ? ` · ${compact}` : ''}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        openOptionBreakdown(
                          displayedAvgOption,
                          'calorie_target',
                          `${displayedAvgOption.windowKey ?? ''} avg`.trim()
                        )
                      }
                      aria-label="View calorie breakdown for Average Steps"
                      className="w-full min-h-10 px-4 py-2.5 border-t border-border/80 flex items-center justify-between gap-2 text-xs font-semibold text-muted transition-colors md:hover:text-foreground md:hover:bg-surface-highlight/70 pressable-inline focus-ring"
                    >
                      <span>Breakdown</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* SECTION 2: Step Ranges (adaptive 0 / 1 / many, pinned first) */}
            <section aria-label="Step Ranges" className="space-y-3">
              {rangeCount > 0 && (
                <div className="flex items-center gap-2">
                  <div className="h-px flex-1 bg-border/80" />
                  <span className="text-muted text-xs font-semibold uppercase tracking-wider">
                    Step Ranges
                  </span>
                  <div className="h-px flex-1 bg-border/80" />
                </div>
              )}

              {rangeCount === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-surface-highlight/25 px-5 py-7 text-center">
                  <StepsIcon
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
                      <SlidersHorizontal size={15} aria-hidden="true" />
                      Manage ranges
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    className={
                      rangeCount === 1
                        ? 'space-y-2.5'
                        : 'grid grid-cols-2 md:grid-cols-4 gap-3'
                    }
                  >
                    {sortedStepRanges.map((steps) => {
                      const option = formatRangeOption(steps);
                      const rangeDetails = resolvedRangeDetailsBySteps?.[steps];
                      const breakdown: RangeBreakdown =
                        rangeDetails?.breakdown ?? {
                          total: option.tdee ?? 0,
                        };
                      const targetCalories =
                        rangeDetails?.targetCalories ??
                        option.targetCalories ??
                        0;
                      const meta = stepMetaByRange[steps];
                      const stepBurn = Math.round(
                        Number(breakdown.stepCalories ?? meta?.calories) || 0
                      );
                      const pinId = `step_range:${steps}`;
                      const isPinned = resolvedPinnedIds.includes(pinId);
                      const isLongPressing = longPressingId === pinId;
                      const isTarget =
                        selectedCalorieTargetKey === pinId ||
                        (!selectedCalorieTargetKey &&
                          activeStepRange === steps);
                      const isBreakdownSelected =
                        isSelectedRange?.(steps) ?? false;

                      return (
                        <div
                          key={steps}
                          data-pinned={isPinned ? 'true' : undefined}
                          className={`rounded-2xl border transition-all shadow-sm overflow-hidden flex flex-col justify-between ${
                            isLongPressing ? 'scale-[0.98]' : ''
                          } ${
                            isTarget
                              ? 'border-accent-blue/60 bg-surface-highlight/70'
                              : isLongPressing || isPinned
                                ? 'border-accent-blue/50 bg-surface-highlight/55'
                                : isBreakdownSelected
                                  ? 'border-accent-blue/55 bg-surface-highlight/50'
                                  : 'border-border/80 bg-surface-highlight/45 md:hover:border-accent-blue/45'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectRange(option, targetCalories)
                            }
                            onPointerDown={(event) =>
                              handleRangePressStart(pinId, event)
                            }
                            onPointerUp={() => handleRangePressEnd(false)}
                            onPointerLeave={() => handleRangePressEnd(true)}
                            onPointerCancel={() => handleRangePressEnd(true)}
                            onContextMenu={(event) => event.preventDefault()}
                            aria-label={`Select ${steps} range`}
                            aria-pressed={isTarget}
                            className="w-full p-4 text-left flex-1 flex flex-col justify-between gap-2 select-none pressable-card focus-ring"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                  <p className="text-foreground font-bold text-base tabular-nums leading-tight truncate">
                                    {steps}
                                  </p>
                                  {isTarget && (
                                    <span className="shrink-0 rounded-full border border-accent-blue/25 bg-accent-blue/10 px-2 py-0.5 text-xs font-semibold leading-none text-accent-blue">
                                      Active target
                                    </span>
                                  )}
                                </div>
                                {isPinned && (
                                  <Pin
                                    size={13}
                                    className="text-accent-blue shrink-0"
                                    aria-label="Pinned"
                                  />
                                )}
                              </div>
                              {rangeCount === 1 && (
                                <p className="text-muted text-xs tabular-nums mt-0.5">
                                  Step burn:{' '}
                                  <span className="text-accent-green font-semibold">
                                    {units.energy.format(stepBurn, {
                                      signed: true,
                                    })}
                                  </span>
                                </p>
                              )}
                            </div>
                            <div>
                              <p className="text-foreground font-bold text-xl tabular-nums leading-tight">
                                {units.energy.value(targetCalories)}{' '}
                                <span className="text-xs font-medium text-muted">
                                  {units.energy.unit}
                                </span>
                              </p>
                              <p className="text-muted text-xs tabular-nums mt-0.5">
                                TDEE {units.energy.value(breakdown.total)}
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              openOptionBreakdown(
                                option,
                                'estimate',
                                `${steps} steps`
                              )
                            }
                            aria-label={`View calorie breakdown for ${steps} steps`}
                            className="w-full min-h-10 px-4 py-2.5 border-t border-border/80 flex items-center justify-between gap-2 text-xs font-semibold text-muted transition-colors md:hover:text-foreground md:hover:bg-surface-highlight/70 pressable-inline focus-ring"
                          >
                            <span>Breakdown</span>
                            <ChevronRight size={15} aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {rangeCount <= 3 && (
                    <button
                      type="button"
                      onClick={onManageStepRanges}
                      aria-label="Add step range or load a preset"
                      title="Add step range or load a preset"
                      className="w-full min-h-11 rounded-2xl border border-dashed border-border bg-surface-highlight/25 px-4 py-3 text-muted flex items-center justify-center transition-colors focus-ring pressable-inline md:hover:text-foreground md:hover:border-accent-blue/40"
                    >
                      <Plus size={18} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* SECTION 3: Step Estimator (swipe-safe, intentionally no divider) */}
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
          </div>
        </div>
      </ModalShell>

      <CalorieTargetConfirmModal
        isOpen={confirmSwitchModal.isOpen}
        isClosing={confirmSwitchModal.isClosing}
        copy={pendingSwitch?.copy ?? null}
        dontShowAgain={dontShowAgain}
        onDontShowAgainChange={setDontShowAgain}
        onConfirm={handleConfirmTargetSwitch}
        onCancel={handleCancelTargetSwitch}
      />

      <CalorieMapInfoModal
        isOpen={infoModal.isOpen}
        isClosing={infoModal.isClosing}
        onClose={infoModal.requestClose}
      />
    </>
  );
});
