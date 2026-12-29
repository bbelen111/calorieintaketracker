import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, Lock, X } from 'lucide-react';
import {
  GoalTargetIcon,
  StepsIcon,
} from '../../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { CalendarDateChip } from '../../common/CalendarDateChip.tsx';
import { ModalShell } from '../../common/ModalShell.tsx';
import { CollapsibleSection } from '../../common/CollapsibleSection.tsx';
import { SegmentedToggle } from '../../common/SegmentedToggle.tsx';
import {
  getGoalMeta,
  goals as baseGoals,
} from '../../../../constants/goals/goals.ts';
import {
  GOAL_KEYS,
  kcalPerDayToKgPerWeek,
} from '../../../../constants/goals/goalDefinitions.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { KM_PER_MILE } from '../../../../utils/units/unitFormatter.ts';
import { formatCustomTdeeModifierPercent } from '../../../../utils/calculations/customTdeeModifier.ts';
import {
  CardioBurnLine,
  TrainingBurnLine,
} from '../../common/SessionBurnLine.tsx';
import type { ReactNode } from 'react';
import type { GoalKey } from '../../../../types/phases.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type {
  BreakdownOverrides,
  EnergyMapActions,
} from '../../../../types/store.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type { CalorieBreakdown } from '../../../../utils/calculations/calculations.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type { SegmentedOption } from '../../common/SegmentedToggle.tsx';

type BreakdownView = 'breakdown' | 'compare';

interface CalorieBreakdownModalProps
  extends ModalBaseProps, BreakdownOverrides {
  stepRange: Parameters<EnergyMapActions['calculateTargetForGoal']>[0];
  selectedDay: string;
  selectedGoal: string;
  goals?: typeof baseGoals;
  breakdown: CalorieBreakdown | null;
  targetCalories: number | null;
  difference: number | null;
  dateKey?: DateKey | null;
  calculateTargetForGoal?: EnergyMapActions['calculateTargetForGoal'];
  stepSource?: string | null;
  stepSourceLabel?: string | null;
  isToday?: boolean;
  onOpenBmrInfo?: () => void;
  onOpenNeatInfo?: () => void;
  onOpenStepsInfo?: () => void;
  onOpenTrainingInfo?: () => void;
  onOpenCardioInfo?: () => void;
  onOpenTefInfo?: () => void;
  onOpenAdaptiveThermogenesisInfo?: () => void;
  onOpenCustomTdeeModifierInfo?: () => void;
  onOpenEpocInfo?: () => void;
  onOpenGoalModal?: (goalKey?: GoalKey) => void;
  onOpenCalorieMap?: () => void;
}

interface BreakdownItemProps {
  label: string;
  value: number;
  signed?: boolean;
  total: number;
  dotClass?: string;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}

const BREAKDOWN_VIEW_OPTIONS: SegmentedOption<BreakdownView>[] = [
  { id: 'breakdown', label: 'Breakdown' },
  { id: 'compare', label: 'Compare Goals' },
];

const formatWeeklyRate = (
  kcalDelta: number,
  bodyWeight: UnitFormatter['bodyWeight']
) => {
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

export const CalorieBreakdownModal = ({
  isOpen,
  isClosing,
  stepRange,
  selectedDay,
  selectedGoal,
  goals,
  breakdown,
  targetCalories,
  difference,
  dateKey,
  stepMetrics,
  tefContext,
  adaptiveThermogenesisContext,
  customTdeeModifierContext,
  calculateTargetForGoal: calculateTargetForGoalProp,
  stepSource = null,
  stepSourceLabel = null,
  isToday = false,
  onOpenBmrInfo,
  onOpenNeatInfo,
  onOpenStepsInfo,
  onOpenTrainingInfo,
  onOpenCardioInfo,
  onOpenTefInfo,
  onOpenAdaptiveThermogenesisInfo,
  onOpenCustomTdeeModifierInfo,
  onOpenEpocInfo,
  onOpenGoalModal,
  onOpenCalorieMap,
  onClose,
}: CalorieBreakdownModalProps) => {
  const [expandedItem, setExpandedItem] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BreakdownView>('breakdown');
  const [hasSwappedTab, setHasSwappedTab] = useState(false);
  const [expandedGoalKey, setExpandedGoalKey] = useState<GoalKey | null>(null);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const tabBodyRef = useRef<HTMLDivElement>(null);
  const breakdownFloorHeightRef = useRef<number | null>(null);

  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setActiveTab('breakdown');
      setHasSwappedTab(false);
      setExpandedItem(null);
      setExpandedGoalKey(null);
    }
  }

  const units = useUnits();
  const reduceMotion = useReducedMotionPreference();
  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      bmr: state.bmr,
      cardioTypes: state.cardioTypes,
      trainingTypes: state.trainingTypes,
      heartRateProfile: state.heartRateProfile,
      isGoalLockedByActivePhase: state.isGoalLockedByActivePhase,
      activePhaseId: state.activePhaseId,
      calculateTargetForGoal: state.calculateTargetForGoal,
    }),
    shallow
  );

  const resolvedGoals = goals ?? baseGoals;
  const todayKey = getTodayDateKey();
  const isHistoricalDay = Boolean(dateKey) && dateKey !== todayKey;
  const isTodayBreakdown =
    !isHistoricalDay &&
    (Boolean(isToday) || (Boolean(dateKey) && dateKey === todayKey));
  const showDateChip = isHistoricalDay || isTodayBreakdown;
  const canCompareGoals =
    !isHistoricalDay && stepRange !== null && stepRange !== undefined;
  const effectiveTab = canCompareGoals ? activeTab : 'breakdown';

  useLayoutEffect(() => {
    const node = tabBodyRef.current;
    if (!isOpen || !breakdown || !canCompareGoals || !node) {
      breakdownFloorHeightRef.current = null;
      if (node) {
        node.style.minHeight = '';
      }
      return;
    }

    if (effectiveTab === 'breakdown') {
      node.style.minHeight = '';
      if (breakdownFloorHeightRef.current === null && expandedItem === null) {
        const naturalHeight = node.offsetHeight;
        if (naturalHeight > 0) {
          breakdownFloorHeightRef.current = naturalHeight;
        }
      }
    } else if ((breakdownFloorHeightRef.current ?? 0) > 0) {
      node.style.minHeight = `${breakdownFloorHeightRef.current}px`;
    }
  }, [isOpen, breakdown, canCompareGoals, effectiveTab, expandedItem]);

  const hasActivePhaseDelta =
    Boolean(store.isGoalLockedByActivePhase) &&
    store.userData?.phaseGoalCalorieDeltaSourcePhaseId != null &&
    store.userData?.phaseGoalCalorieDeltaSourcePhaseId ===
      store.activePhaseId &&
    Number.isFinite(Number(store.userData?.phaseGoalCalorieDelta));

  const resolvedCalculateTargetForGoal =
    calculateTargetForGoalProp ?? store.calculateTargetForGoal;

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

  const goalComparisonRows = useMemo(() => {
    if (
      !isOpen ||
      !breakdown ||
      !canCompareGoals ||
      effectiveTab !== 'compare' ||
      typeof resolvedCalculateTargetForGoal !== 'function'
    ) {
      return [];
    }

    const options = {
      stepMetrics,
      tefContext,
      adaptiveThermogenesisContext,
      customTdeeModifierContext,
      ...(dateKey ? { dateKey } : {}),
    };

    return GOAL_KEYS.map((goalKey) => {
      const result = resolvedCalculateTargetForGoal(
        stepRange,
        selectedDay === 'training',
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
    // calcDeps carries reactive store state read inside store.calculateTargetForGoal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    adaptiveThermogenesisContext,
    breakdown,
    calcDeps,
    canCompareGoals,
    customTdeeModifierContext,
    dateKey,
    effectiveTab,
    isOpen,
    resolvedCalculateTargetForGoal,
    resolvedGoals,
    selectedDay,
    selectedGoal,
    stepMetrics,
    stepRange,
    tefContext,
  ]);

  const dateLabel = isHistoricalDay
    ? formatDateLabel(dateKey, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : isTodayBreakdown
      ? 'Today'
      : null;

  if (!isOpen || !breakdown) {
    return null;
  }

  const goal =
    getGoalMeta(selectedGoal, resolvedGoals) ??
    getGoalMeta(selectedGoal) ??
    baseGoals.maintenance;
  const formattedDifference =
    difference !== null && difference !== undefined ? difference : null;
  const bmrDetails = breakdown.bmrDetails ?? {};
  const usesBodyFat = bmrDetails.method === 'katch-mcardle';
  const formatNumber = (value: unknown, digits = 1) =>
    Number.isFinite(value) ? value.toFixed(digits) : '—';
  const formatWhole = (value: unknown) =>
    Number.isFinite(value) ? Math.round(value).toLocaleString() : '—';
  const formatPercent = (value: unknown) => {
    if (!Number.isFinite(value)) {
      return '—';
    }

    const percent = value * 100;
    return Number.isInteger(percent)
      ? `${percent.toFixed(0)}%`
      : `${percent.toFixed(1)}%`;
  };
  const stepDetails = breakdown.stepDetails ?? {};
  // Step math is linear, so it converts whole into the chosen distance unit.
  const { distance, bodyWeight, stepLength } = units;
  const milesToUnit = KM_PER_MILE / distance.kmPerUnit;
  const stepDistance = Number.isFinite(stepDetails.distanceKm)
    ? distance.toNumber(stepDetails.distanceKm)
    : stepDetails.distanceMiles * milesToUnit;
  const stepsPerUnit = Number.isFinite(stepDetails.stepsPerKm)
    ? stepDetails.stepsPerKm * distance.kmPerUnit
    : stepDetails.stepsPerMile / milesToUnit;
  const caloriesPerUnit = Number.isFinite(stepDetails.caloriesPerKm)
    ? stepDetails.caloriesPerKm * distance.kmPerUnit
    : stepDetails.caloriesPerMile / milesToUnit;
  const { energy } = units;
  const kcalText = (value: unknown) => `${energy.value(value)} ${energy.unit}`;
  const roundedText = (value: unknown) =>
    Number.isFinite(value) ? kcalText(value) : '—';
  const detailText = (value: unknown, digits = 1) =>
    Number.isFinite(value) ? energy.decimal(value, digits) : '—';
  // Equations defined in kcal print in kcal and append the converted result.
  const equationResult = (value: number) =>
    energy.isKj
      ? `${value.toLocaleString()} kcal (${energy.format(value)})`
      : `${value.toLocaleString()} kcal`;
  const stepLengthMeters =
    stepDetails.stepLengthMeters ?? stepDetails.strideLengthMeters;
  const stepLengthText = stepLength.formatMeters(stepLengthMeters);
  const stepLengthSourceLabel =
    stepDetails.stepLengthSource === 'synced'
      ? 'from distance'
      : stepDetails.stepLengthSource === 'custom'
        ? 'custom'
        : 'auto';
  const stepPaceLabel = stepDetails.stepPaceLabel ?? 'Normal';
  const stepFlightsClimbed = Number(stepDetails.flightsClimbed) || 0;
  const stepElevationCalories = Number(stepDetails.elevationCalories) || 0;
  const hasStepElevation = stepFlightsClimbed > 0 && stepElevationCalories > 0;
  const stepWalkingCalories = Number.isFinite(stepDetails.walkingCalories)
    ? stepDetails.walkingCalories
    : breakdown.stepCalories;
  // The BMR and MET equations are defined in kg and cm; say what those are in
  // the user's units when they differ.
  const convertedWeight = (kg: unknown) =>
    bodyWeight.unit === 'kg' ? null : bodyWeight.format(kg, { fixed: 1 });
  const convertedBmrInputs = [
    convertedWeight(bmrDetails.weight),
    !usesBodyFat && units.height.isFeet
      ? units.height.format(bmrDetails.height)
      : null,
  ].filter(Boolean);
  const originalEstimatedSteps =
    breakdown.originalEstimatedSteps ?? stepDetails.originalEstimatedSteps;
  const deductedSteps = breakdown.deductedSteps ?? stepDetails.deductedSteps;
  const remainingEstimatedSteps =
    breakdown.remainingEstimatedSteps ?? stepDetails.remainingEstimatedSteps;
  const hasStepOverlapDeduction =
    Number.isFinite(deductedSteps) && deductedSteps > 0;
  const isEstimatedSteps =
    stepSource === 'calorie_target' || stepSource === 'estimate';
  const stepEstimateSuffix = isEstimatedSteps ? ' · Est.' : '';
  const stepLabelDetail =
    hasStepOverlapDeduction && Number.isFinite(originalEstimatedSteps)
      ? breakdown.estimatedSteps === 0
        ? `0 net of ${formatWhole(originalEstimatedSteps)} steps`
        : `~${breakdown.estimatedSteps.toLocaleString()} net of ${formatWhole(originalEstimatedSteps)} steps`
      : `~${breakdown.estimatedSteps.toLocaleString()} steps`;
  const stepsRowLabel = `Steps (${stepLabelDetail}${stepEstimateSuffix})`;
  const rawActivityMultiplier =
    breakdown.rawActivityMultiplier ?? breakdown.activityMultiplier ?? 0;
  const effectiveActivityMultiplier =
    breakdown.effectiveActivityMultiplier ?? breakdown.activityMultiplier ?? 0;
  const tefOffsetApplied = breakdown.tefOffsetApplied ?? 0;
  const smartTefCalories = breakdown.smartTefCalories ?? 0;
  const smartTefDetails = breakdown.smartTefDetails ?? null;
  const smartTefMode = breakdown.tefMode ?? 'off';
  const epocEnabled = breakdown.epocEnabled ?? false;
  const epocCalories = breakdown.epocCalories ?? 0;
  const trainingEpoc = breakdown.trainingEpoc ?? 0;
  const cardioEpoc = breakdown.cardioEpoc ?? 0;
  const epocFromTodaySessions = breakdown.epocFromTodaySessions ?? 0;
  const epocCarryInCalories = breakdown.epocCarryInCalories ?? 0;
  const resolvedAdaptiveMode = breakdown.adaptiveThermogenesisMode ?? 'off';
  const adaptiveThermogenesisCorrection =
    breakdown.adaptiveThermogenesisCorrection ?? 0;
  const adaptiveThermogenesis = breakdown.adaptiveThermogenesis ?? null;
  const baselineTdee = breakdown.baselineTotal ?? breakdown.total;
  const customTdeeModifierEnabled = Boolean(
    breakdown.customTdeeModifierEnabled
  );
  const customTdeeModifierPercent =
    Number(breakdown.customTdeeModifierPercent) || 0;
  const customTdeeModifierCalories =
    Number(breakdown.customTdeeModifierCalories) || 0;
  const unmodifiedBaselineTdee =
    breakdown.unmodifiedBaselineTotal ??
    Math.round(baselineTdee - customTdeeModifierCalories);
  const showCustomTdeeModifierItem =
    (customTdeeModifierEnabled && customTdeeModifierPercent !== 0) ||
    Math.abs(customTdeeModifierCalories) > 0;
  const showAdaptiveThermogenesisItem =
    resolvedAdaptiveMode !== 'off' ||
    Math.abs(adaptiveThermogenesisCorrection) > 0;
  // Per-session pricing results, so the explanation always sums to the burn.
  const trainingDetails = Array.isArray(breakdown.trainingDetails)
    ? breakdown.trainingDetails
    : [];
  const cardioDetails = Array.isArray(breakdown.cardioDetails)
    ? breakdown.cardioDetails
    : [];
  const hasHeartRateSessions = [...trainingDetails, ...cardioDetails].some(
    (detail) => detail.effortType === 'heartRate'
  );
  const breakdownRows = [
    { key: 'bmr', value: breakdown.bmr, colorClass: 'bg-accent-slate' },
    {
      key: 'neat',
      value: breakdown.baseActivity,
      colorClass: 'bg-accent-purple',
    },
    {
      key: 'steps',
      value: breakdown.stepCalories,
      colorClass: 'bg-accent-green',
    },
    {
      key: 'training',
      value: breakdown.trainingBurn,
      colorClass: 'bg-accent-blue',
    },
    {
      key: 'cardio',
      value: breakdown.cardioBurn,
      colorClass: 'bg-accent-red',
    },
    ...(epocEnabled && epocCalories > 0
      ? [{ key: 'epoc', value: epocCalories, colorClass: 'bg-accent-teal' }]
      : []),
    ...(smartTefMode !== 'off'
      ? [
          {
            key: 'smart-tef',
            value: smartTefCalories,
            colorClass: 'bg-accent-pink',
          },
        ]
      : []),
    ...(showCustomTdeeModifierItem
      ? [
          {
            key: 'custom-tdee-modifier',
            value: customTdeeModifierCalories,
            colorClass: 'bg-accent-amber',
          },
        ]
      : []),
    ...(showAdaptiveThermogenesisItem
      ? [
          {
            key: 'adaptive-thermogenesis',
            value: adaptiveThermogenesisCorrection,
            colorClass: 'bg-accent-coral',
          },
        ]
      : []),
  ];
  const barTotal = Number(breakdown.total) || 0;

  const toggleExpanded = (itemKey: string) => {
    setExpandedItem(expandedItem === itemKey ? null : itemKey);
  };

  const handleTabChange = (nextTab: BreakdownView) => {
    if (nextTab === activeTab) {
      return;
    }
    setActiveTab(nextTab);
    setHasSwappedTab(true);
    setExpandedItem(null);
    setExpandedGoalKey(null);
  };

  const formattedStepsLabel = `${
    typeof stepRange === 'number' ? stepRange.toLocaleString() : stepRange
  } steps${isEstimatedSteps ? ' (est.)' : ''}`;
  const comparisonDayLabel =
    selectedDay === 'training' ? 'Training day' : 'Rest day';
  const currentComparisonTarget =
    goalComparisonRows.find((row) => row.isCurrent)?.targetCalories ??
    targetCalories ??
    0;
  const activeComparisonHighlightKey = expandedGoalKey ?? selectedGoal;
  const expandedOtherGoalKey =
    expandedGoalKey && expandedGoalKey !== selectedGoal
      ? expandedGoalKey
      : null;
  const expandedOtherGoalLabel = expandedOtherGoalKey
    ? (resolvedGoals?.[expandedOtherGoalKey]?.label ??
      baseGoals[expandedOtherGoalKey]?.label ??
      null)
    : null;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      contentClassName="p-5 md:p-6 w-full md:max-w-2xl"
    >
      <div>
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-foreground font-bold text-xl">
                Calorie Breakdown
              </h3>
              {showDateChip && dateLabel && (
                <CalendarDateChip label={dateLabel} />
              )}
            </div>
            <p className="text-muted text-sm mt-1">
              {formattedStepsLabel} •{' '}
              {selectedDay === 'training' ? 'Training' : 'Rest'} day •{' '}
              {goal.label}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-muted md:hover:text-foreground transition-colors focus-ring"
          >
            <X size={20} />
          </button>
        </div>

        <div className="bg-primary rounded-2xl p-4 text-center mb-4">
          <p className="text-primary-foreground text-sm uppercase tracking-wide">
            Goal Target
          </p>
          <p className="text-primary-foreground text-3xl font-extrabold mt-1">
            {targetCalories != null ? energy.value(targetCalories) : '—'}
          </p>
          {selectedGoal === 'maintenance' && !formattedDifference ? (
            <p className="text-sm mt-2 font-semibold uppercase tracking-wide text-primary-foreground/80">
              Maintenance
            </p>
          ) : (
            formattedDifference !== null &&
            formattedDifference !== 0 && (
              <p className="text-sm font-semibold mt-2 text-primary-foreground/80">
                {energy.value(formattedDifference, { signed: true })}{' '}
                {energy.unit} from TDEE
              </p>
            )
          )}
        </div>

        {canCompareGoals && (
          <SegmentedToggle
            options={BREAKDOWN_VIEW_OPTIONS}
            value={effectiveTab}
            onChange={handleTabChange}
            ariaLabel="Calorie breakdown view"
            className="mb-4"
          />
        )}

        <div ref={tabBodyRef} data-testid="breakdown-tab-body">
          <div
            key={effectiveTab}
            className={hasSwappedTab ? 'header-stat-in' : undefined}
          >
            {effectiveTab === 'compare' ? (
              <section aria-label="Target Comparison">
                <p className="text-muted text-xs mb-3">
                  Targets at {formattedStepsLabel} · {comparisonDayLabel}. Tap a
                  goal for weekly rate.
                </p>
                <ul
                  className="space-y-3 text-sm"
                  style={{ overflowAnchor: 'none' }}
                  aria-label="Calorie targets across goals"
                >
                  {goalComparisonRows.map((row) => {
                    const isExpanded = expandedGoalKey === row.goalKey;
                    const isHighlighted =
                      activeComparisonHighlightKey === row.goalKey;
                    const deltaVsCurrent = Math.round(
                      row.targetCalories - currentComparisonTarget
                    );
                    const weeklyRate = formatWeeklyRate(
                      row.difference,
                      bodyWeight
                    );

                    return (
                      <li
                        key={row.goalKey}
                        className={`rounded-xl overflow-hidden transition-colors ${
                          isHighlighted
                            ? 'bg-surface-highlight/60 ring-1 ring-inset ring-accent-blue/40'
                            : 'bg-surface-highlight/40'
                        }`}
                      >
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedGoalKey((prev) =>
                              prev === row.goalKey ? null : row.goalKey
                            )
                          }
                          className="w-full flex items-center justify-between gap-2 px-4 py-3 md:hover:bg-surface-highlight/60 active:bg-surface-highlight/70 active:scale-100! transition-colors text-left focus-ring"
                        >
                          <span className="text-muted flex items-center gap-2 min-w-0">
                            <span
                              className={`inline-block w-2 h-2 rounded-full shrink-0 ${row.dotClass}`}
                              aria-hidden="true"
                            />
                            <span className="truncate">{row.label}</span>
                            {row.isCurrent && (
                              <span className="shrink-0 text-[11px] font-semibold px-1.5 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue leading-none">
                                {hasActivePhaseDelta ? 'Phase' : 'Current'}
                              </span>
                            )}
                            <span
                              className={`text-foreground shrink-0 ${
                                reduceMotion
                                  ? ''
                                  : 'transition-transform duration-200 ease-out'
                              } ${isExpanded ? 'rotate-180' : 'rotate-0'}`}
                              aria-hidden="true"
                            >
                              <ChevronDown size={16} />
                            </span>
                          </span>

                          <span className="text-foreground font-semibold flex items-center gap-3 shrink-0 tabular-nums whitespace-nowrap">
                            <span className="text-muted text-xs font-normal">
                              {row.difference === 0
                                ? 'TDEE'
                                : energy.value(row.difference, {
                                    signed: true,
                                  })}
                            </span>
                            <span>
                              {energy.value(row.targetCalories)} {energy.unit}
                            </span>
                          </span>
                        </button>

                        <CollapsibleSection expanded={isExpanded}>
                          <div className="px-4 pb-3 pt-2 border-t border-border/50 flex flex-wrap items-center justify-between gap-2 text-xs text-muted tabular-nums">
                            <span>{weeklyRate}</span>
                            <span>
                              {row.isCurrent
                                ? hasActivePhaseDelta
                                  ? 'Active phase goal'
                                  : 'Active goal'
                                : deltaVsCurrent === 0
                                  ? 'Same as current'
                                  : `${energy.format(deltaVsCurrent, { signed: true })}/day vs current`}
                            </span>
                          </div>
                        </CollapsibleSection>
                      </li>
                    );
                  })}
                </ul>

                {store.isGoalLockedByActivePhase ? (
                  <p className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-border/60 bg-surface-highlight/40 px-3.5 py-2.5 text-xs text-muted">
                    <Lock size={13} className="shrink-0" aria-hidden="true" />
                    <span>Goal is managed by your active phase</span>
                  </p>
                ) : typeof onOpenGoalModal === 'function' ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenGoalModal(expandedOtherGoalKey ?? undefined)
                    }
                    className={`mt-3 w-full flex items-center justify-center gap-2 rounded-xl bg-primary/15 border border-primary/30 px-4 py-2.5 text-sm font-semibold text-primary focus-ring press-feedback ${
                      reduceMotion
                        ? ''
                        : 'transition-[background-color,border-color,transform] duration-150 md:hover:bg-primary/20 active:scale-[0.98]'
                    }`}
                  >
                    <GoalTargetIcon
                      size={16}
                      className="shrink-0"
                      aria-hidden="true"
                    />
                    <span
                      key={expandedOtherGoalKey ?? 'default'}
                      className={reduceMotion ? undefined : 'header-stat-in'}
                    >
                      {expandedOtherGoalLabel
                        ? `Switch to ${expandedOtherGoalLabel}`
                        : 'Change Goal'}
                    </span>
                    <ArrowRight
                      size={15}
                      className="shrink-0 opacity-80"
                      aria-hidden="true"
                    />
                  </button>
                ) : null}
              </section>
            ) : (
              <>
                <div className="mb-4 flex h-2 w-full gap-[2px] rounded-full overflow-hidden">
                  {breakdownRows
                    .filter((row) => (Number(row.value) || 0) > 0)
                    .map((row) => {
                      const width =
                        barTotal > 0 ? (Number(row.value) / barTotal) * 100 : 0;
                      return (
                        <div
                          key={row.key}
                          className={`${row.colorClass} h-full`}
                          style={{ width: `${width}%` }}
                        />
                      );
                    })}
                </div>

                <div
                  className="space-y-3 text-sm"
                  style={{ overflowAnchor: 'none' }}
                >
                  <BreakdownItem
                    label="BMR"
                    value={breakdown.bmr}
                    total={breakdown.total}
                    expanded={expandedItem === 'bmr'}
                    dotClass="bg-accent-slate"
                    onToggle={() => toggleExpanded('bmr')}
                  >
                    <p className="text-muted text-xs">
                      Calories burned at complete rest for vital functions.
                    </p>
                    {usesBodyFat ? (
                      <p className="text-muted text-xs mt-2">
                        <strong>Formula:</strong>
                        <br />
                        Lean mass = {formatNumber(bmrDetails.weight, 1)} × (1 −{' '}
                        {formatNumber(bmrDetails.bodyFat, 1)}%) ={' '}
                        {formatNumber(bmrDetails.leanMass, 1)} kg
                        {convertedWeight(bmrDetails.leanMass) &&
                          ` (${convertedWeight(bmrDetails.leanMass)})`}
                        <br />
                        BMR = 370 + 21.6 ×{' '}
                        {formatNumber(bmrDetails.leanMass, 1)} ={' '}
                        {equationResult(breakdown.bmr)}
                      </p>
                    ) : (
                      <p className="text-muted text-xs mt-2">
                        <strong>Formula:</strong> Mifflin-St Jeor equation
                        <br />
                        (10 × {formatWhole(bmrDetails.weight)}) + (6.25 ×{' '}
                        {formatWhole(bmrDetails.height)}) - (5 ×{' '}
                        {formatWhole(bmrDetails.age)}){' '}
                        {bmrDetails.gender === 'male' ? '+ 5' : '- 161'} ={' '}
                        {equationResult(breakdown.bmr)}
                      </p>
                    )}
                    {convertedBmrInputs.length > 0 && (
                      <p className="text-muted text-xs mt-2">
                        The formula uses metric inputs. Yours:{' '}
                        {convertedBmrInputs.join(', ')}.
                      </p>
                    )}
                    {typeof onOpenBmrInfo === 'function' && (
                      <LearnMoreButton onClick={onOpenBmrInfo} />
                    )}
                  </BreakdownItem>

                  <BreakdownItem
                    label={`NEAT (excl. steps, ~${Math.round(effectiveActivityMultiplier * 100)}%)`}
                    value={breakdown.baseActivity}
                    total={breakdown.total}
                    expanded={expandedItem === 'neat'}
                    dotClass="bg-accent-purple"
                    onToggle={() => toggleExpanded('neat')}
                  >
                    <p className="text-muted text-xs">
                      Non-exercise daily movement excluding steps (standing,
                      posture, fidgeting, chores). Walking and steps are counted
                      separately below.
                    </p>
                    <p className="text-muted text-xs mt-2">
                      <strong>Calculation:</strong>
                      <br />
                      {energy.value(breakdown.bmr)} (BMR) ×{' '}
                      {effectiveActivityMultiplier.toFixed(2)} ={' '}
                      {kcalText(breakdown.baseActivity)}
                    </p>
                    {tefOffsetApplied > 0 && (
                      <p className="text-muted text-xs mt-2">
                        Selected NEAT: {formatPercent(rawActivityMultiplier)} •
                        TEF offset: -{formatPercent(tefOffsetApplied)} •
                        Effective: {formatPercent(effectiveActivityMultiplier)}
                      </p>
                    )}
                    {typeof onOpenNeatInfo === 'function' && (
                      <LearnMoreButton onClick={onOpenNeatInfo} />
                    )}
                  </BreakdownItem>

                  <BreakdownItem
                    label={stepsRowLabel}
                    value={breakdown.stepCalories}
                    total={breakdown.total}
                    expanded={expandedItem === 'steps'}
                    dotClass="bg-accent-green"
                    onToggle={() => toggleExpanded('steps')}
                  >
                    <p className="text-muted text-xs">
                      Net calories burned above resting metabolism (BMR) from
                      daily steps.
                    </p>
                    {isEstimatedSteps && (
                      <p className="text-accent-blue text-xs font-medium mt-1.5">
                        {stepSource === 'calorie_target'
                          ? `Estimated from active Calorie Target${stepSourceLabel ? ` (${stepSourceLabel})` : ''}.`
                          : `Estimated steps${stepSourceLabel ? ` (${stepSourceLabel})` : ''} — not tracked steps.`}
                      </p>
                    )}
                    <p className="text-muted text-xs mt-2">
                      <strong>Calculation:</strong>
                      <br />
                      {stepDetails.distanceSource === 'synced' ? (
                        <>
                          Synced distance: {formatNumber(stepDistance, 2)}{' '}
                          {distance.unit} (from{' '}
                          {breakdown.estimatedSteps.toLocaleString()} steps)
                        </>
                      ) : (
                        <>
                          {breakdown.estimatedSteps.toLocaleString()} steps ÷{' '}
                          {formatWhole(stepsPerUnit)} steps/{distance.unit} ={' '}
                          {formatNumber(stepDistance, 2)} {distance.unit}
                        </>
                      )}
                      <br />
                      {formatNumber(stepDistance, 2)} {distance.unit} ×{' '}
                      {detailText(caloriesPerUnit)} {energy.unit}/
                      {distance.unit} ({stepPaceLabel} net) ={' '}
                      {hasStepElevation
                        ? roundedText(stepWalkingCalories)
                        : kcalText(breakdown.stepCalories)}
                      {hasStepElevation && (
                        <>
                          <br />
                          Floors: {formatWhole(stepFlightsClimbed)}{' '}
                          {stepFlightsClimbed === 1 ? 'floor' : 'floors'} = +
                          {roundedText(stepElevationCalories)} →{' '}
                          {kcalText(breakdown.stepCalories)}
                        </>
                      )}
                    </p>
                    <p className="text-muted text-xs mt-2">
                      Step length: {stepLengthText} ({stepLengthSourceLabel}) •
                      Pace: {stepPaceLabel} • Weight used:{' '}
                      {bodyWeight.format(stepDetails.weightKg, { fixed: 1 })}
                    </p>
                    {hasStepOverlapDeduction && (
                      <p className="text-muted text-xs mt-2">
                        Overlap adjustment:{' '}
                        {formatWhole(originalEstimatedSteps)} original steps −{' '}
                        {formatWhole(deductedSteps)} deducted from cardio ={' '}
                        {formatWhole(remainingEstimatedSteps)} remaining steps.
                      </p>
                    )}
                    {typeof onOpenStepsInfo === 'function' && (
                      <LearnMoreButton onClick={onOpenStepsInfo} />
                    )}
                  </BreakdownItem>

                  <BreakdownItem
                    label="Training"
                    value={breakdown.trainingBurn}
                    total={breakdown.total}
                    expanded={expandedItem === 'training'}
                    dotClass="bg-accent-blue"
                    onToggle={() => toggleExpanded('training')}
                  >
                    <p className="text-muted text-xs">
                      Structured training session (resistance, weights, etc.).
                    </p>
                    {trainingDetails.length ? (
                      <div className="text-muted text-xs mt-2 space-y-2">
                        <p className="font-semibold text-muted">Calculation:</p>
                        {trainingDetails.map((detail, index) => (
                          <TrainingBurnLine
                            key={`${detail.typeKey}-${index}`}
                            detail={detail}
                            units={units}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="text-muted text-xs mt-2">
                        {selectedDay === 'training'
                          ? 'No training sessions logged.'
                          : 'Rest day — no training calories.'}
                      </p>
                    )}
                    {typeof onOpenTrainingInfo === 'function' && (
                      <LearnMoreButton onClick={onOpenTrainingInfo} />
                    )}
                  </BreakdownItem>

                  <BreakdownItem
                    label="Cardio"
                    value={breakdown.cardioBurn}
                    total={breakdown.total}
                    expanded={expandedItem === 'cardio'}
                    dotClass="bg-accent-red"
                    onToggle={() => toggleExpanded('cardio')}
                  >
                    <p className="text-muted text-xs">
                      Cardio sessions (running, cycling, swimming, etc.).
                    </p>
                    {cardioDetails.length ? (
                      <div className="text-muted text-xs mt-2 space-y-2">
                        <p className="font-semibold text-muted">Calculation:</p>
                        {cardioDetails.map((detail, index) => (
                          <CardioBurnLine
                            key={`${detail.typeKey}-${index}`}
                            detail={detail}
                            units={units}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="text-muted text-xs mt-2">
                        No cardio sessions logged.
                      </p>
                    )}
                    {typeof onOpenCardioInfo === 'function' && (
                      <LearnMoreButton onClick={onOpenCardioInfo} />
                    )}
                  </BreakdownItem>

                  {epocEnabled && epocCalories > 0 && (
                    <BreakdownItem
                      label="EPOC (Post-Exercise Burn)"
                      value={epocCalories}
                      total={breakdown.total}
                      expanded={expandedItem === 'epoc'}
                      dotClass="bg-accent-teal"
                      onToggle={() => toggleExpanded('epoc')}
                    >
                      <p className="text-muted text-xs">
                        Additional calories burned after sessions from elevated
                        oxygen demand and recovery processes.
                      </p>
                      <p className="text-muted text-xs mt-2">
                        Training contribution: {roundedText(trainingEpoc)}
                        <br />
                        Cardio contribution: {roundedText(cardioEpoc)}
                        <br />
                        From today&apos;s sessions:{' '}
                        {roundedText(epocFromTodaySessions)}
                        <br />
                        Carry-in from previous day:{' '}
                        {roundedText(epocCarryInCalories)}
                      </p>
                      {hasHeartRateSessions && (
                        <p className="text-muted text-xs mt-2">
                          Heart-rate sessions set their intensity from your
                          heart rate: as a share of heart-rate reserve once you
                          have resting readings (personal zones), otherwise of
                          age-predicted max.
                        </p>
                      )}
                      {typeof onOpenEpocInfo === 'function' && (
                        <LearnMoreButton onClick={onOpenEpocInfo} />
                      )}
                    </BreakdownItem>
                  )}

                  {smartTefMode !== 'off' && (
                    <BreakdownItem
                      label={
                        smartTefMode === 'dynamic'
                          ? 'Smart TEF (Dynamic)'
                          : smartTefMode === 'target'
                            ? 'Smart TEF (Target)'
                            : 'Smart TEF'
                      }
                      value={smartTefCalories}
                      total={breakdown.total}
                      expanded={expandedItem === 'smart-tef'}
                      dotClass="bg-accent-pink"
                      onToggle={() => toggleExpanded('smart-tef')}
                    >
                      <p className="text-muted text-xs">
                        Thermic effect of food estimated from your macro mix.
                      </p>
                      {smartTefDetails ? (
                        <div className="text-muted text-xs mt-2 space-y-2">
                          <p>
                            <strong>
                              {smartTefMode === 'dynamic'
                                ? 'Dynamic mode:'
                                : 'Target mode:'}
                            </strong>{' '}
                            {smartTefMode === 'dynamic'
                              ? 'Uses the macros you have logged so far.'
                              : 'Uses your saved split, then applies profile-based protein/fat bounds and lets carbs absorb the remainder.'}
                          </p>
                          <div className="space-y-1">
                            <p>
                              Protein:{' '}
                              {detailText(smartTefDetails.proteinCalories)}{' '}
                              {energy.unit} × 25% ={' '}
                              {detailText(smartTefDetails.proteinTefCalories)}{' '}
                              {energy.unit}
                            </p>
                            <p>
                              Carbs: {detailText(smartTefDetails.carbCalories)}{' '}
                              {energy.unit} × 8% ={' '}
                              {detailText(smartTefDetails.carbTefCalories)}{' '}
                              {energy.unit}
                            </p>
                            <p>
                              Fat: {detailText(smartTefDetails.fatCalories)}{' '}
                              {energy.unit} × 2% ={' '}
                              {detailText(smartTefDetails.fatTefCalories)}{' '}
                              {energy.unit}
                            </p>
                          </div>
                          {smartTefMode === 'target' && (
                            <>
                              <p>
                                Target intake used:{' '}
                                {roundedText(smartTefDetails.targetCalories)} •
                                P{' '}
                                {formatNumber(smartTefDetails.proteinGrams, 1)}g
                                • C{' '}
                                {formatNumber(smartTefDetails.carbsGrams, 1)}g •
                                F {formatNumber(smartTefDetails.fatsGrams, 1)}g
                              </p>
                              {smartTefDetails.bounds && (
                                <p>
                                  Bounds used: Protein{' '}
                                  {formatNumber(
                                    smartTefDetails.bounds.protein?.min,
                                    1
                                  )}
                                  -
                                  {formatNumber(
                                    smartTefDetails.bounds.protein?.max,
                                    1
                                  )}
                                  g • Fat{' '}
                                  {formatNumber(
                                    smartTefDetails.bounds.fats?.min,
                                    1
                                  )}
                                  -
                                  {formatNumber(
                                    smartTefDetails.bounds.fats?.max,
                                    1
                                  )}
                                  g
                                </p>
                              )}
                              {Array.isArray(smartTefDetails.warnings) &&
                                smartTefDetails.warnings.includes(
                                  'carb_soft_floor_relaxed'
                                ) && (
                                  <p>
                                    Carb soft floor was relaxed to stay within
                                    your calorie target.
                                  </p>
                                )}
                            </>
                          )}
                          {smartTefMode === 'dynamic' && (
                            <p>
                              Logged macros used: P{' '}
                              {formatNumber(smartTefDetails.proteinGrams, 1)}g •
                              C {formatNumber(smartTefDetails.carbsGrams, 1)}g •
                              F {formatNumber(smartTefDetails.fatsGrams, 1)}g
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-muted text-xs mt-2">
                          No macro context available for this Smart TEF view.
                        </p>
                      )}
                      {typeof onOpenTefInfo === 'function' && (
                        <LearnMoreButton onClick={onOpenTefInfo} />
                      )}
                    </BreakdownItem>
                  )}

                  {showCustomTdeeModifierItem && (
                    <BreakdownItem
                      label={`Custom TDEE Modifier (${formatCustomTdeeModifierPercent(customTdeeModifierPercent)})`}
                      value={customTdeeModifierCalories}
                      signed
                      total={breakdown.total}
                      expanded={expandedItem === 'custom-tdee-modifier'}
                      dotClass="bg-accent-amber"
                      onToggle={() => toggleExpanded('custom-tdee-modifier')}
                    >
                      <p className="text-muted text-xs">
                        Personal percentage adjustment applied to baseline TDEE
                        before Adaptive Thermogenesis.
                      </p>
                      <p className="text-muted text-xs mt-2">
                        Unmodified baseline: {kcalText(unmodifiedBaselineTdee)}
                        <br />
                        Modifier (
                        {formatCustomTdeeModifierPercent(
                          customTdeeModifierPercent
                        )}
                        ):{' '}
                        {energy.format(customTdeeModifierCalories, {
                          signed: true,
                        })}
                        <br />
                        Adjusted baseline: {kcalText(baselineTdee)}
                      </p>
                      {typeof onOpenCustomTdeeModifierInfo === 'function' && (
                        <LearnMoreButton
                          onClick={onOpenCustomTdeeModifierInfo}
                        />
                      )}
                    </BreakdownItem>
                  )}

                  {showAdaptiveThermogenesisItem && (
                    <BreakdownItem
                      label={`Adaptive Thermogenesis (${resolvedAdaptiveMode === 'smart' ? 'Smart' : resolvedAdaptiveMode === 'crude' ? 'Staged' : 'Off'})`}
                      value={adaptiveThermogenesisCorrection}
                      total={breakdown.total}
                      expanded={expandedItem === 'adaptive-thermogenesis'}
                      dotClass="bg-accent-coral"
                      onToggle={() => toggleExpanded('adaptive-thermogenesis')}
                    >
                      <p className="text-muted text-xs">
                        Post-formula correction applied to baseline TDEE to
                        account for metabolic adaptation.
                      </p>
                      <p className="text-muted text-xs mt-2">
                        Baseline TDEE: {kcalText(baselineTdee)}
                        <br />
                        Correction:{' '}
                        {energy.format(adaptiveThermogenesisCorrection, {
                          signed: true,
                        })}
                        <br />
                        Adjusted TDEE: {kcalText(breakdown.total)}
                      </p>
                      {adaptiveThermogenesis?.details && (
                        <p className="text-muted text-xs mt-2">
                          {adaptiveThermogenesis.mode === 'smart'
                            ? `Confidence: ${Math.round((adaptiveThermogenesis.confidence ?? 0) * 100)}%`
                            : `Goal history used: ${adaptiveThermogenesis.details.windowDays ?? 0} ${adaptiveThermogenesis.details.windowDays === 1 ? 'day' : 'days'}`}
                        </p>
                      )}
                      {adaptiveThermogenesis?.insufficientData && (
                        <p className="text-muted text-xs mt-2">
                          Smart mode needs more weight/intake history before
                          applying a correction.
                        </p>
                      )}
                      {typeof onOpenAdaptiveThermogenesisInfo ===
                        'function' && (
                        <LearnMoreButton
                          onClick={onOpenAdaptiveThermogenesisInfo}
                        />
                      )}
                    </BreakdownItem>
                  )}

                  <div className="bg-surface-highlight/60 rounded-xl px-4 py-3.5 flex items-center justify-between">
                    <span className="text-foreground font-semibold">
                      Total TDEE
                    </span>
                    <span className="text-foreground font-extrabold text-xl tabular-nums">
                      {kcalText(breakdown.total)}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {!dateKey && typeof onOpenCalorieMap === 'function' && (
          <button
            type="button"
            onClick={onOpenCalorieMap}
            className={`w-full mt-5 flex items-center justify-center gap-2 rounded-lg border border-border bg-surface-highlight/60 px-4 py-2.5 text-sm font-semibold text-foreground focus-ring press-feedback ${
              reduceMotion
                ? ''
                : 'transition-[background-color,border-color,transform] duration-150 md:hover:border-accent-blue/50 md:hover:bg-surface-highlight active:scale-[0.98]'
            }`}
          >
            <StepsIcon
              size={16}
              className="shrink-0 text-accent-blue"
              aria-hidden="true"
            />
            <span>Change Target</span>
            <ArrowRight
              size={15}
              className="shrink-0 text-muted"
              aria-hidden="true"
            />
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          className={`w-full ${
            !dateKey && typeof onOpenCalorieMap === 'function'
              ? 'mt-2.5'
              : 'mt-5'
          } bg-surface-highlight md:hover:bg-surface-highlight/80 text-foreground py-3 rounded-lg transition-all`}
        >
          Close
        </button>
      </div>
    </ModalShell>
  );
};

const LearnMoreButton = ({ onClick }: { onClick?: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    className="text-xs text-accent-blue md:hover:text-accent-blue/80 transition-colors focus-ring rounded-sm pressable-inline"
  >
    Learn more
  </button>
);

const BreakdownItem = ({
  label,
  value,
  signed = false,
  total,
  dotClass,
  expanded,
  onToggle,
  children,
}: BreakdownItemProps) => {
  const { energy } = useUnits();
  const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : '0.0';
  const displayValue = energy.value(
    value,
    signed ? { signed: true } : undefined
  );

  return (
    <div
      className={`rounded-xl overflow-hidden transition-colors ${
        expanded
          ? 'bg-surface-highlight/60 ring-1 ring-inset ring-accent-blue/40'
          : 'bg-surface-highlight/40'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between px-4 py-3 md:hover:bg-surface-highlight/60 active:bg-surface-highlight/70 active:scale-100! transition-colors text-left focus-ring"
      >
        <span className="text-muted flex items-center gap-2">
          {dotClass && (
            <span
              className={`inline-block w-2 h-2 rounded-full shrink-0 ${dotClass}`}
            />
          )}
          {label}
          <span
            className={`text-foreground transition-transform duration-200 ease-out ${
              expanded ? 'rotate-180' : 'rotate-0'
            }`}
          >
            <ChevronDown size={16} />
          </span>
        </span>
        <span className="text-foreground font-semibold flex items-center gap-3 tabular-nums">
          <span className="text-muted text-xs">{percentage}%</span>
          {displayValue} {energy.unit}
        </span>
      </button>
      <CollapsibleSection expanded={expanded}>
        <div className="px-4 pb-3 pt-1 border-t border-border/50 space-y-2">
          {children}
        </div>
      </CollapsibleSection>
    </div>
  );
};
