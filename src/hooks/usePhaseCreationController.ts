import { useCallback, useMemo, useState } from 'react';
import { goals } from '../constants/goals/goals.ts';
import { estimateRequiredDailyEnergyDelta } from '../utils/calculations/phaseTargetPlanning.ts';
import {
  formatDateKeyLocal,
  getTodayDateKey,
  normalizeDateKey,
} from '../utils/data/dateKeys.ts';
import { MAX_WEIGHT_KG, MIN_WEIGHT_KG } from '../utils/measurements/weight.ts';
import {
  createDefaultPhaseDraft,
  parseNullablePhaseNumber,
} from '../utils/phases/phaseDraft.ts';
import type { PhaseTemplate } from '../constants/phases/phaseTemplates.ts';
import type { EnergyMapActions } from '../types/store.ts';
import type { ModalControl } from '../types/ui.ts';
import type { PhaseDraft } from '../utils/phases/phaseDraft.ts';
import type { UnitFormatter } from '../utils/units/unitFormatter.ts';

interface PhaseCreationOptions {
  modal: ModalControl;
  units: UnitFormatter;
  bodyFatTrackingEnabled: boolean;
  userWeight: number;
  latestWeight?: number | null;
  latestBodyFat?: number | null;
  onCreatePhase: EnergyMapActions['createPhase'];
}

export const usePhaseCreationController = ({
  modal,
  units,
  bodyFatTrackingEnabled,
  userWeight,
  latestWeight,
  latestBodyFat,
  onCreatePhase,
}: PhaseCreationOptions) => {
  const { requestClose: hideModal } = modal;
  const idleDraft = useMemo(() => createDefaultPhaseDraft(), []);
  const [state, setState] = useState(() => ({ draft: idleDraft, error: '' }));

  const isModalActive = modal.isOpen || modal.isClosing;
  const draft = isModalActive ? state.draft : idleDraft;
  const error = isModalActive ? state.error : '';

  const openModal = modal.open;
  const open = useCallback(() => {
    setState({ draft: createDefaultPhaseDraft(), error: '' });
    openModal();
  }, [openModal]);

  const setField = useCallback(
    <Field extends keyof PhaseDraft>(
      field: Field,
      value: PhaseDraft[Field]
    ) => {
      setState((prev) => ({
        ...prev,
        draft: {
          ...prev.draft,
          [field]: value,
        },
      }));
    },
    []
  );

  const setCreationMode = useCallback((nextMode: string) => {
    const mode = nextMode === 'target' ? 'target' : 'goal';
    setState((prev) => ({
      ...prev,
      draft: {
        ...prev.draft,
        creationMode: mode,
        endDate: mode === 'goal' ? '' : prev.draft.endDate,
      },
    }));
  }, []);

  const handleSave = useCallback(() => {
    const phaseName = draft.name;
    const phaseStartDate = normalizeDateKey(draft.startDate);
    const phaseEndDate = normalizeDateKey(draft.endDate);
    const phaseGoalType = draft.goalType;
    const phaseCreationMode =
      draft.creationMode === 'target' ? 'target' : 'goal';

    if (!phaseName.trim()) {
      setState((prev) => ({ ...prev, error: 'Please enter a phase name' }));
      return;
    }

    if (!phaseStartDate) {
      setState((prev) => ({ ...prev, error: 'Please select a start date' }));
      return;
    }

    if (phaseEndDate && phaseEndDate < phaseStartDate) {
      setState((prev) => ({
        ...prev,
        error: 'End date must be after start date',
      }));
      return;
    }

    const targetWeight = parseNullablePhaseNumber(draft.targetWeight);
    if (
      targetWeight != null &&
      (targetWeight < MIN_WEIGHT_KG || targetWeight > MAX_WEIGHT_KG)
    ) {
      const { bodyWeight } = units;
      const lowest = bodyWeight.isStone
        ? bodyWeight.format(MIN_WEIGHT_KG)
        : bodyWeight.parts(MIN_WEIGHT_KG)?.value;
      setState((prev) => ({
        ...prev,
        error: `Target weight must be between ${lowest} and ${bodyWeight.format(MAX_WEIGHT_KG)}`,
      }));
      return;
    }

    const isBodyFatTrackingEnabled = Boolean(bodyFatTrackingEnabled);
    const targetBodyFat = isBodyFatTrackingEnabled
      ? parseNullablePhaseNumber(draft.targetBodyFat)
      : null;
    if (targetBodyFat != null && (targetBodyFat <= 0 || targetBodyFat >= 100)) {
      setState((prev) => ({
        ...prev,
        error: 'Target body fat must be between 1 and 99%',
      }));
      return;
    }

    let resolvedGoalType: string = phaseGoalType;

    if (phaseCreationMode === 'target') {
      if (!phaseEndDate) {
        setState((prev) => ({
          ...prev,
          error: 'Target mode requires an end date.',
        }));
        return;
      }

      if (targetWeight == null && targetBodyFat == null) {
        setState((prev) => ({
          ...prev,
          error: isBodyFatTrackingEnabled
            ? 'Set a target weight or target body fat for target mode.'
            : 'Set a target weight for target mode.',
        }));
        return;
      }

      const currentWeight = latestWeight ?? userWeight;
      const currentBodyFat = isBodyFatTrackingEnabled
        ? (latestBodyFat ?? null)
        : null;

      const targetPlan = estimateRequiredDailyEnergyDelta({
        startDate: phaseStartDate,
        endDate: phaseEndDate,
        startWeightKg: currentWeight,
        targetWeightKg: targetWeight,
        startBodyFatPercent: currentBodyFat,
        targetBodyFatPercent: targetBodyFat,
      });

      if (!targetPlan) {
        setState((prev) => ({
          ...prev,
          error:
            'Unable to evaluate this target plan. Check your target values and date range.',
        }));
        return;
      }

      if (targetPlan.aggressivenessBand === 'blocked') {
        setState((prev) => ({
          ...prev,
          error:
            'Selected target/date pair is too aggressive. Choose a less aggressive pace or a longer timeline.',
        }));
        return;
      }

      resolvedGoalType = targetPlan.recommendedGoalType;
    }

    if (
      phaseCreationMode === 'goal' &&
      !Object.prototype.hasOwnProperty.call(goals, phaseGoalType)
    ) {
      setState((prev) => ({ ...prev, error: 'Please select a valid goal.' }));
      return;
    }

    onCreatePhase({
      name: phaseName.trim(),
      startDate: phaseStartDate,
      endDate: phaseEndDate,
      goalType: resolvedGoalType,
      creationMode: phaseCreationMode,
      targetWeight,
      targetBodyFat,
    });

    setState((prev) => (prev.error ? { ...prev, error: '' } : prev));
    hideModal();
  }, [
    bodyFatTrackingEnabled,
    draft,
    latestBodyFat,
    latestWeight,
    hideModal,
    onCreatePhase,
    units,
    userWeight,
  ]);

  const handleTemplateSelect = useCallback(
    (template: PhaseTemplate | null | undefined) => {
      if (!template) return;

      const today = new Date();
      const startDate = getTodayDateKey();

      const endDate = new Date(today);
      endDate.setDate(endDate.getDate() + template.suggestedDuration);

      let targetWeight = '';
      const currentWeight = latestWeight ?? userWeight;
      if (currentWeight && template.targetWeightChange !== 0) {
        const calculated = currentWeight + template.targetWeightChange;
        targetWeight = String(Math.max(30, Math.min(210, calculated)));
      }

      setState((prev) => ({
        draft: {
          ...prev.draft,
          name: template.defaultName,
          creationMode: template.creationMode === 'goal' ? 'goal' : 'target',
          startDate,
          endDate: formatDateKeyLocal(endDate) ?? startDate,
          goalType: template.goalType,
          targetWeight,
          targetBodyFat: '',
        },
        error: '',
      }));
    },
    [latestWeight, userWeight]
  );

  return {
    draft,
    error,
    open,
    setField,
    setCreationMode,
    handleSave,
    handleTemplateSelect,
  };
};
