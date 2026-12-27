import { useEffect, useMemo, useState } from 'react';
import { ChevronsUpDown, Star } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import { DateInput } from '../../common/DateInput.tsx';
import { SegmentedToggle } from '../../common/SegmentedToggle.tsx';
import { SmoothHeight } from '../../common/SmoothHeight.tsx';
import { GoalModal } from './GoalModal.tsx';
import { WeightPickerModal } from './WeightEntryModal.tsx';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { describeGoal } from '../../../../utils/units/goalDescription.ts';
import { BodyFatPickerModal } from './BodyFatEntryModal.tsx';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { goals } from '../../../../constants/goals/goals.ts';
import { formatDateKeyLocal } from '../../../../utils/data/dateKeys.ts';
import {
  buildFeasibleDateBands,
  estimateGoalModeProjection,
  getAggressivenessBandDisplayLabel,
  estimateRequiredDailyEnergyDelta,
} from '../../../../utils/calculations/phaseTargetPlanning.ts';
import { resolveGoalCalorieDelta } from '../../../../utils/calculations/calculations.ts';
import type { SegmentedOption } from '../../common/SegmentedToggle.tsx';
import type { GoalKey } from '../../../../types/phases.ts';
import type { PickerModalBaseProps } from '../../../../types/ui.ts';
import type { PhaseDraft } from '../../../../utils/phases/phaseDraft.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';

interface PhaseCreationModalProps extends PickerModalBaseProps {
  phaseName: string;
  creationMode: PhaseDraft['creationMode'];
  startDate: PhaseDraft['startDate'];
  endDate: PhaseDraft['endDate'];
  goalType: PhaseDraft['goalType'];
  targetWeight: PhaseDraft['targetWeight'];
  targetBodyFat: PhaseDraft['targetBodyFat'];
  currentWeight?: number | null;
  currentBodyFat?: number | null;
  bodyFatTrackingEnabled?: boolean;
  onNameChange: (name: string) => void;
  onCreationModeChange: (mode: PhaseDraft['creationMode']) => void;
  onStartDateChange: (date: PhaseDraft['startDate']) => void;
  onEndDateChange: (date: PhaseDraft['endDate']) => void;
  onGoalTypeChange: (goalType: PhaseDraft['goalType']) => void;
  onTargetWeightChange: (weight: string) => void;
  onTargetBodyFatChange: (bodyFat: string) => void;
  onTemplatesClick: () => void;
  onSave: () => void;
  error?: string;
}

const addDaysLocal = (dateKey: string, days: number) => {
  if (!dateKey) return null;
  const parsed = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  parsed.setDate(parsed.getDate() + Math.trunc(days));
  return formatDateKeyLocal(parsed);
};

const getGoalClasses = (key: string, selected: boolean) => {
  const goal = goals[key as GoalKey];
  if (!goal)
    return 'border-border bg-surface-highlight text-muted md:hover:border-accent-blue/50';
  if (!selected)
    return 'border-border bg-surface-highlight text-muted md:hover:border-accent-blue/50';
  // Use color for bg, white border, and text
  return `${goal.color} text-primary-foreground`;
};

const PHASE_TYPE_OPTIONS: SegmentedOption<PhaseDraft['creationMode']>[] = [
  { id: 'goal', label: 'Goal' },
  { id: 'target', label: 'Target' },
];

const GOAL_PRESET_WINDOWS = [
  { weeks: 4, days: 28 },
  { weeks: 8, days: 56 },
  { weeks: 12, days: 84 },
];
const KCAL_PER_KG_WEIGHT = 7700;

const parseOptionalNumber = (value: unknown) => {
  if (value == null) return null;
  const normalized =
    typeof value === 'string' ? value.trim() : String(value).trim();
  if (!normalized) return null;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? numeric : null;
};

// Kg shows the projection's own one-decimal figure; other units convert the
// unrounded one.
const describePredictedChange = (
  projection: {
    predictedWeightDeltaKg: number;
    predictedWeightDeltaKgExact: number;
  },
  bodyWeight: UnitFormatter['bodyWeight']
) =>
  bodyWeight.formatDelta(
    bodyWeight.linearUnit === 'kg'
      ? projection.predictedWeightDeltaKg
      : projection.predictedWeightDeltaKgExact
  );

export const PhaseCreationModal = ({
  isOpen,
  isClosing,
  phaseName,
  creationMode,
  startDate,
  endDate,
  goalType,
  targetWeight,
  targetBodyFat,
  currentWeight,
  currentBodyFat,
  bodyFatTrackingEnabled,
  onNameChange,
  onCreationModeChange,
  onStartDateChange,
  onEndDateChange,
  onGoalTypeChange,
  onTargetWeightChange,
  onTargetBodyFatChange,
  onTemplatesClick,
  onCancel,
  onSave,
  error,
}: PhaseCreationModalProps) => {
  const units = useUnits();
  const { bodyWeight } = units;
  const goalPickerModal = useAnimatedModal(false);
  const targetWeightPickerModal = useAnimatedModal(false);
  const targetBodyFatPickerModal = useAnimatedModal(false);
  const [tempGoalSelection, setTempGoalSelection] = useState(
    goalType ?? 'maintenance'
  );

  const normalizedMode = creationMode === 'goal' ? 'goal' : 'target';
  const isBodyFatTrackingEnabled = bodyFatTrackingEnabled !== false;
  const selectedGoalConfig = goals?.[goalType] ?? goals.maintenance;
  const GoalIcon = selectedGoalConfig.icon;
  const parsedTargetWeight = parseOptionalNumber(targetWeight);
  const parsedTargetBodyFat = parseOptionalNumber(targetBodyFat);
  const parsedCurrentWeight = parseOptionalNumber(currentWeight);
  const parsedCurrentBodyFat = parseOptionalNumber(currentBodyFat);
  const hasTargetWeight = parsedTargetWeight != null;
  const hasTargetBodyFat =
    isBodyFatTrackingEnabled && parsedTargetBodyFat != null;
  const canEvaluateTarget =
    normalizedMode === 'target' &&
    startDate &&
    (hasTargetWeight || hasTargetBodyFat);

  const defaultDateWindow = useMemo(() => {
    if (!startDate) {
      return { minEndDate: '', maxEndDate: '' };
    }

    return {
      minEndDate: addDaysLocal(startDate, 1),
      maxEndDate: addDaysLocal(startDate, 360),
    };
  }, [startDate]);

  const feasibleBands = useMemo(() => {
    if (!canEvaluateTarget) {
      return {
        strictDateKeys: [],
        lenientDateKeys: [],
        blockedDateKeys: [],
        strictDaySpanRanges: [],
        lenientDaySpanRanges: [],
        blockedDaySpanRanges: [],
        strictCount: 0,
        lenientCount: 0,
        blockedCount: 0,
        feasibleMinDateKey: null,
        feasibleMaxDateKey: null,
        evaluations: [],
      };
    }

    return buildFeasibleDateBands({
      startDate,
      minEndDate: defaultDateWindow.minEndDate,
      maxEndDate: defaultDateWindow.maxEndDate,
      startWeightKg: currentWeight,
      targetWeightKg: parsedTargetWeight,
      startBodyFatPercent: isBodyFatTrackingEnabled ? currentBodyFat : null,
      targetBodyFatPercent: hasTargetBodyFat ? parsedTargetBodyFat : null,
    });
  }, [
    canEvaluateTarget,
    currentBodyFat,
    currentWeight,
    defaultDateWindow.maxEndDate,
    defaultDateWindow.minEndDate,
    isBodyFatTrackingEnabled,
    hasTargetBodyFat,
    parsedTargetBodyFat,
    parsedTargetWeight,
    startDate,
  ]);

  const constrainedDateBounds = useMemo(() => {
    if (
      !feasibleBands.feasibleMinDateKey ||
      !feasibleBands.feasibleMaxDateKey
    ) {
      return {
        min: defaultDateWindow.minEndDate,
        max: defaultDateWindow.maxEndDate,
      };
    }

    return {
      min: feasibleBands.feasibleMinDateKey,
      max: feasibleBands.feasibleMaxDateKey,
    };
  }, [
    defaultDateWindow.maxEndDate,
    defaultDateWindow.minEndDate,
    feasibleBands.feasibleMaxDateKey,
    feasibleBands.feasibleMinDateKey,
  ]);

  const targetPlan = useMemo(() => {
    if (!canEvaluateTarget || !endDate) {
      return null;
    }

    return estimateRequiredDailyEnergyDelta({
      startDate,
      endDate,
      startWeightKg: currentWeight,
      targetWeightKg: parsedTargetWeight,
      startBodyFatPercent: isBodyFatTrackingEnabled ? currentBodyFat : null,
      targetBodyFatPercent: hasTargetBodyFat ? parsedTargetBodyFat : null,
    });
  }, [
    canEvaluateTarget,
    currentBodyFat,
    currentWeight,
    endDate,
    isBodyFatTrackingEnabled,
    hasTargetBodyFat,
    parsedTargetBodyFat,
    parsedTargetWeight,
    startDate,
  ]);

  const isEndDateFeasible =
    !endDate || !targetPlan || targetPlan.aggressivenessBand !== 'blocked';
  const strictCount = feasibleBands.strictCount;
  const lenientCount = feasibleBands.lenientCount;

  const currentBandClass =
    targetPlan?.aggressivenessBand === 'strict'
      ? 'text-accent-green'
      : targetPlan?.aggressivenessBand === 'lenient'
        ? 'text-accent-amber'
        : 'text-accent-red';

  const goalPrediction = useMemo(() => {
    if (normalizedMode !== 'goal') {
      return null;
    }

    return estimateGoalModeProjection({
      startDate,
      endDate,
      goalType,
      currentWeightKg: currentWeight,
    });
  }, [currentWeight, endDate, goalType, normalizedMode, startDate]);

  const goalPresetProjections = useMemo(() => {
    if (normalizedMode !== 'goal') {
      return [];
    }

    const dailyDelta = resolveGoalCalorieDelta(goalType);
    const safeCurrentWeight = Number(currentWeight);

    return GOAL_PRESET_WINDOWS.map((window) => {
      const totalDeltaCalories = dailyDelta * window.days;
      const predictedWeightDeltaKgRaw = totalDeltaCalories / KCAL_PER_KG_WEIGHT;
      const predictedWeightDeltaKg =
        Math.round(predictedWeightDeltaKgRaw * 10) / 10;
      const predictedWeightDeltaPercent =
        Number.isFinite(safeCurrentWeight) && safeCurrentWeight > 0
          ? Math.round(
              (predictedWeightDeltaKgRaw / safeCurrentWeight) * 100 * 10
            ) / 10
          : null;

      return {
        ...window,
        predictedWeightDeltaKg,
        predictedWeightDeltaKgExact: predictedWeightDeltaKgRaw,
        predictedWeightDeltaPercent,
      };
    });
  }, [currentWeight, goalType, normalizedMode]);

  const resolvedWeightPickerValue = Number.isFinite(parsedTargetWeight)
    ? parsedTargetWeight
    : parsedCurrentWeight != null
      ? parsedCurrentWeight
      : 74;

  const resolvedBodyFatPickerValue = Number.isFinite(parsedTargetBodyFat)
    ? parsedTargetBodyFat
    : parsedCurrentBodyFat != null
      ? parsedCurrentBodyFat
      : 18;

  useEffect(() => {
    if (!isOpen) {
      goalPickerModal.forceClose();
      targetWeightPickerModal.forceClose();
      targetBodyFatPickerModal.forceClose();
    }
    if (!isBodyFatTrackingEnabled) {
      targetBodyFatPickerModal.forceClose();
    }
  }, [
    goalPickerModal,
    isBodyFatTrackingEnabled,
    isOpen,
    targetBodyFatPickerModal,
    targetWeightPickerModal,
  ]);

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      contentClassName="w-full md:max-w-2xl p-6 md:p-6 max-h-[90vh] overflow-y-auto"
    >
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-foreground font-bold text-xl">Create New Phase</h3>
        <button
          type="button"
          onClick={onTemplatesClick}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-foreground transition-colors md:hover:border-accent-amber focus-ring pressable"
        >
          <Star size={14} />
          Templates
        </button>
      </div>

      <div className="space-y-4">
        {/* Phase Name */}
        <div>
          <label className="block text-foreground text-sm font-semibold mb-2">
            Phase Name <span className="text-accent-red">*</span>
          </label>
          <input
            type="text"
            value={phaseName}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="e.g., Winter Bulk 2025, Summer Shred"
            className="w-full bg-surface-highlight border border-border rounded-lg px-4 py-3 text-foreground placeholder:text-muted focus:outline-hidden focus:border-accent-blue focus-ring"
            maxLength={50}
          />
        </div>

        {/* Start Date */}
        <div>
          <div>
            <label className="block text-foreground text-sm font-semibold mb-2">
              Start Date <span className="text-accent-red">*</span>
            </label>
            <DateInput
              value={startDate}
              onChange={(val) => onStartDateChange(val)}
              className="w-full bg-surface-highlight border border-border rounded-lg px-4 py-3 text-foreground focus:outline-hidden focus:border-accent-blue focus-ring"
            />
          </div>
        </div>

        <div>
          <label className="block text-foreground text-sm font-semibold mb-2">
            Phase Type
          </label>
          <SegmentedToggle
            ariaLabel="Phase type"
            options={PHASE_TYPE_OPTIONS}
            value={normalizedMode}
            onChange={onCreationModeChange}
          />
          <p className="text-muted text-xs mt-2">
            Goal mode keeps your selected direction. Target mode computes a
            smart daily surplus/deficit to hit a date-bound outcome.
          </p>
        </div>

        <SmoothHeight swapKey={normalizedMode}>
          {normalizedMode === 'goal' ? (
            <div>
              <label className="block text-foreground text-sm font-semibold mb-2">
                Goal <span className="text-accent-red">*</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setTempGoalSelection(goalType ?? 'maintenance');
                  goalPickerModal.open();
                }}
                className={`w-full px-4 py-3 rounded-lg transition-all press-feedback focus-ring flex items-start justify-between gap-3 ${getGoalClasses(goalType, true)}`}
              >
                <span className="flex min-w-0 flex-1 items-start gap-2.5 text-left">
                  <GoalIcon size={18} className="mt-0.5 shrink-0" />
                  <span className="min-w-0">
                    <span className="font-semibold text-sm md:text-base block truncate">
                      {selectedGoalConfig.label}
                    </span>
                    <span className="text-[11px] md:text-xs opacity-90 block truncate whitespace-nowrap leading-tight">
                      {describeGoal(goalType, selectedGoalConfig, units)}
                    </span>
                  </span>
                </span>
                <span className="text-[11px] opacity-75 whitespace-nowrap">
                  Tap to change
                </span>
              </button>
            </div>
          ) : null}

          {/* Target Mode Inputs */}
          {normalizedMode === 'target' ? (
            <div className="space-y-3">
              <div
                className={`grid grid-cols-1 gap-3 ${isBodyFatTrackingEnabled ? 'md:grid-cols-2' : ''}`}
              >
                <div>
                  <label className="block text-foreground text-sm font-semibold mb-2">
                    Target Weight ({bodyWeight.unit})
                  </label>
                  <button
                    type="button"
                    onClick={targetWeightPickerModal.open}
                    className="w-full bg-surface-highlight text-foreground px-4 py-3 rounded-lg border border-border transition-all text-left focus-ring md:hover:border-muted/50 flex items-center justify-between gap-3 pressable-inline"
                  >
                    <span className="font-medium text-base">
                      {hasTargetWeight
                        ? bodyWeight.format(parsedTargetWeight, { fixed: 1 })
                        : parsedCurrentWeight != null
                          ? `Current: ${bodyWeight.format(parsedCurrentWeight, { fixed: 1 })}`
                          : 'Tap to set target weight'}
                    </span>
                    <ChevronsUpDown size={16} className="text-muted shrink-0" />
                  </button>
                </div>
                {isBodyFatTrackingEnabled && (
                  <div>
                    <label className="block text-foreground text-sm font-semibold mb-2">
                      Target Body Fat (%)
                    </label>
                    <button
                      type="button"
                      onClick={targetBodyFatPickerModal.open}
                      className="w-full bg-surface-highlight text-foreground px-4 py-3 rounded-lg border border-border transition-all text-left focus-ring md:hover:border-muted/50 flex items-center justify-between gap-3 pressable-inline"
                    >
                      <span className="font-medium text-base">
                        {hasTargetBodyFat
                          ? `${parsedTargetBodyFat.toFixed(1)}%`
                          : parsedCurrentBodyFat != null
                            ? `Current: ${parsedCurrentBodyFat.toFixed(1)}%`
                            : 'Tap to set target body fat'}
                      </span>
                      <ChevronsUpDown
                        size={16}
                        className="text-muted shrink-0"
                      />
                    </button>
                  </div>
                )}
              </div>

              <p className="text-muted text-xs">
                {isBodyFatTrackingEnabled
                  ? 'At least one target metric is required (weight or body fat). End date must be feasible.'
                  : 'Target weight is required. End date must be feasible.'}
              </p>
            </div>
          ) : null}
        </SmoothHeight>

        {/* End Date (always last) */}
        <div>
          <label className="block text-foreground text-sm font-semibold mb-2">
            End Date{' '}
            {normalizedMode === 'goal' ? (
              <span className="text-muted text-xs font-normal">(optional)</span>
            ) : (
              <span className="text-accent-red text-xs font-semibold">
                (required)
              </span>
            )}
          </label>
          <DateInput
            value={endDate}
            onChange={(val) => onEndDateChange(val)}
            min={
              normalizedMode === 'target'
                ? constrainedDateBounds.min
                : startDate
            }
            max={normalizedMode === 'target' ? constrainedDateBounds.max : null}
            className="w-full bg-surface-highlight border border-border rounded-lg px-4 py-3 text-foreground focus:outline-hidden focus:border-accent-blue focus-ring"
          />
        </div>

        {/* Mode-specific summary cards (bottom section) */}
        <SmoothHeight swapKey={normalizedMode}>
          {normalizedMode === 'goal' && (
            <div className="rounded-lg border border-border bg-surface-highlight p-3">
              <p className="text-foreground text-sm font-semibold mb-1">
                {isBodyFatTrackingEnabled
                  ? 'Predicted weight change'
                  : 'Predicted weight change'}
              </p>
              {goalPrediction ? (
                <>
                  <p className="text-xs text-muted">
                    {goalPrediction.daySpan} days •{' '}
                    {units.energy.value(goalPrediction.dailyDelta, {
                      signed: true,
                      grouping: false,
                    })}{' '}
                    {units.energy.unit}/day
                  </p>
                  <p className="text-xs mt-2 font-semibold text-foreground">
                    Weight:{' '}
                    {describePredictedChange(goalPrediction, bodyWeight)}
                  </p>
                  {isBodyFatTrackingEnabled &&
                    Number.isFinite(
                      goalPrediction.predictedWeightDeltaPercent
                    ) && (
                      <p className="text-xs mt-1 font-semibold text-foreground">
                        Weight %:{' '}
                        {goalPrediction.predictedWeightDeltaPercent > 0
                          ? '+'
                          : ''}
                        {goalPrediction.predictedWeightDeltaPercent.toFixed(1)}%
                      </p>
                    )}
                </>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {goalPresetProjections.map((window) => (
                    <div
                      key={window.weeks}
                      className="rounded-md border border-border"
                    >
                      <p className="text-[11px] leading-tight text-muted">
                        {window.weeks}w ({window.days}d)
                      </p>
                      <p className="text-[11px] mt-2 font-semibold leading-tight text-foreground">
                        Wt: {describePredictedChange(window, bodyWeight)}
                      </p>
                      {isBodyFatTrackingEnabled &&
                        Number.isFinite(window.predictedWeightDeltaPercent) && (
                          <p className="text-[11px] mt-0.5 font-semibold leading-tight text-foreground">
                            Wt%:{' '}
                            {window.predictedWeightDeltaPercent > 0 ? '+' : ''}
                            {window.predictedWeightDeltaPercent.toFixed(1)}%
                          </p>
                        )}
                    </div>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-muted mt-2">
                {goalPrediction
                  ? 'Approximation based on goal calorie delta and selected date span.'
                  : 'Approximation based on goal calorie delta and preset time windows.'}
              </p>
            </div>
          )}

          {normalizedMode === 'target' && (
            <div className="rounded-lg border border-border bg-surface-highlight p-3">
              <p className="text-foreground text-sm font-semibold mb-1">
                Feasible pace windows
              </p>
              <p className="text-xs text-muted">
                Optimal:{' '}
                <span className="font-medium text-foreground">
                  {canEvaluateTarget ? `${strictCount} days` : '—'}
                </span>{' '}
                • Extended:{' '}
                <span className="font-medium text-foreground">
                  {canEvaluateTarget ? `${lenientCount} days` : '—'}
                </span>
              </p>

              {targetPlan && (
                <p className={`text-xs mt-2 font-semibold ${currentBandClass}`}>
                  Smart target:{' '}
                  {units.energy.value(targetPlan.requiredDailyDeltaCalories, {
                    signed: true,
                    grouping: false,
                  })}{' '}
                  {units.energy.unit}/day (
                  {getAggressivenessBandDisplayLabel({
                    aggressivenessBand: targetPlan.aggressivenessBand,
                    requiredDailyDeltaCalories:
                      targetPlan.requiredDailyDeltaCalories,
                  })}
                  )
                </p>
              )}

              {!canEvaluateTarget && (
                <p className="text-xs text-muted mt-2">
                  Set target metrics to evaluate feasible end dates.
                </p>
              )}

              {!isEndDateFeasible && endDate && (
                <p className="text-xs text-accent-red mt-2">
                  Selected end date is outside the feasible window for this
                  target.
                </p>
              )}
            </div>
          )}
        </SmoothHeight>

        {/* Error Message */}
        {error && (
          <div className="bg-accent-red/15 border border-accent-red/50 rounded-lg p-3">
            <p className="text-accent-red text-sm">{error}</p>
          </div>
        )}

        {/* Info */}
        {/* <div className="bg-accent-blue/15 border border-accent-blue/50 rounded-lg p-3">
          <p className="text-accent-blue text-xs">
            Phases help you organize your fitness journey into specific time periods with dedicated goals.
            You can track daily calories, weight, and view unified insights for each phase.
          </p>
        </div> */}
      </div>

      {/* Actions */}
      <div className="flex gap-3 mt-6">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-4 py-3 bg-surface-highlight md:hover:bg-surface text-foreground rounded-lg font-semibold transition-all focus-ring press-feedback"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onSave}
          className="flex-1 px-4 py-3 bg-primary md:hover:brightness-110 text-primary-foreground rounded-lg font-semibold transition-all focus-ring press-feedback"
        >
          Create Phase
        </button>
      </div>

      <GoalModal
        isOpen={goalPickerModal.isOpen}
        isClosing={goalPickerModal.isClosing}
        goals={goals}
        tempSelectedGoal={tempGoalSelection}
        onSelect={setTempGoalSelection}
        onCancel={goalPickerModal.requestClose}
        onSave={() => {
          onGoalTypeChange(tempGoalSelection);
          goalPickerModal.requestClose();
        }}
      />

      <WeightPickerModal
        isOpen={targetWeightPickerModal.isOpen}
        isClosing={targetWeightPickerModal.isClosing}
        value={resolvedWeightPickerValue}
        onCancel={targetWeightPickerModal.requestClose}
        onSave={(value) => {
          onTargetWeightChange(String(value));
          targetWeightPickerModal.requestClose();
        }}
      />

      {isBodyFatTrackingEnabled && (
        <BodyFatPickerModal
          isOpen={targetBodyFatPickerModal.isOpen}
          isClosing={targetBodyFatPickerModal.isClosing}
          value={resolvedBodyFatPickerValue}
          onCancel={targetBodyFatPickerModal.requestClose}
          onSave={(value) => {
            onTargetBodyFatChange(String(value));
            targetBodyFatPickerModal.requestClose();
          }}
        />
      )}
    </ModalShell>
  );
};
