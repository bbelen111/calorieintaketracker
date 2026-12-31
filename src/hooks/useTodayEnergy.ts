import { useMemo } from 'react';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { buildDisplayTefContext } from '../utils/calculations/calculations.ts';
import { clampCustomTdeeModifierPercent } from '../utils/calculations/customTdeeModifier.ts';
import {
  STEP_SOURCES,
  resolveStepInputForDate,
} from '../utils/calculations/steps.ts';
import { getNutritionTotalsForDate } from '../utils/food/nutritionTotals.ts';
import type { EnergyMapState } from '../store/useEnergyMapStore.ts';
import type { DateKey } from '../types/primitives.ts';
import type { UserData } from '../types/userData.ts';

type StoreInputs = Pick<
  EnergyMapState,
  | 'calculateTargetForGoal'
  | 'bmr'
  | 'heartRateProfile'
  | 'isGoalSetByPhase'
  | 'cardioTypes'
  | 'trainingTypes'
>;

interface TodayEnergyInputs extends StoreInputs {
  userData: UserData;
  todayDateKey: DateKey;
  isTrainingDay: boolean;
  selectedGoal: string;
  healthSyncConnected: boolean | null;
}

interface TodayEnergyOptions extends Pick<
  TodayEnergyInputs,
  | 'userData'
  | 'todayDateKey'
  | 'isTrainingDay'
  | 'selectedGoal'
  | 'healthSyncConnected'
> {
  cardioTypes?: EnergyMapState['cardioTypes'];
  trainingTypes?: EnergyMapState['trainingTypes'];
}

const computeTodayEnergy = ({
  userData,
  todayDateKey,
  isTrainingDay,
  selectedGoal,
  healthSyncConnected,
  calculateTargetForGoal,
}: TodayEnergyInputs) => {
  const stepInput = resolveStepInputForDate({
    dateKey: todayDateKey,
    todayKey: todayDateKey,
    userData,
    healthSyncConnected,
  });
  const nutritionTotals = getNutritionTotalsForDate(
    userData?.nutritionData ?? {},
    todayDateKey
  );
  const modifierEnabled = Boolean(userData?.customTdeeModifierEnabled);
  const { breakdown } = calculateTargetForGoal(
    stepInput.steps,
    isTrainingDay,
    selectedGoal,
    {
      stepMetrics: stepInput.stepMetrics,
      // Match the recorded daily snapshot / ledger: this user's canonical TEF
      // mode with the same goal-seeded refinement. No context would silently
      // drop TEF and disagree with the header, the snapshot and the ledger.
      tefContext: buildDisplayTefContext(userData, { nutritionTotals }),
      customTdeeModifierContext: {
        enabled: modifierEnabled,
        percent: modifierEnabled
          ? clampCustomTdeeModifierPercent(
              userData?.customTdeeModifierPercent,
              0
            )
          : 0,
      },
      dateKey: todayDateKey,
    }
  );

  return {
    stepInput,
    /** Not synced: the figures stand on the planned steps for now. */
    isEstimatedSteps: stepInput.stepSource === STEP_SOURCES.CALORIE_TARGET,
    nutritionTotals,
    breakdown,
    tdee: Math.round(Number(breakdown?.total) || 0),
  };
};

let last: {
  inputs: TodayEnergyInputs;
  result: ReturnType<typeof computeTodayEnergy>;
} | null = null;

/**
 * Home and the Activity bar are mounted together and ask for the same day, and
 * one answer is several full breakdowns, so the last one is shared. Every value
 * `calculateTargetForGoal` reads from the store is part of the inputs.
 */
const getTodayEnergy = (inputs: TodayEnergyInputs) => {
  if (!last || !shallow(last.inputs, inputs)) {
    last = { inputs, result: computeTodayEnergy(inputs) };
  }
  return last.result;
};

/** Today's steps, food totals and full energy breakdown. */
export const useTodayEnergy = ({
  userData,
  todayDateKey,
  isTrainingDay,
  selectedGoal,
  healthSyncConnected,
  cardioTypes,
  trainingTypes,
}: TodayEnergyOptions) => {
  const store = useEnergyMapStore(
    (state): StoreInputs => ({
      calculateTargetForGoal: state.calculateTargetForGoal,
      bmr: state.bmr,
      heartRateProfile: state.heartRateProfile,
      isGoalSetByPhase: state.isGoalSetByPhase,
      cardioTypes: state.cardioTypes,
      trainingTypes: state.trainingTypes,
    }),
    shallow
  );

  return useMemo(
    () =>
      getTodayEnergy({
        ...store,
        cardioTypes: cardioTypes ?? store.cardioTypes,
        trainingTypes: trainingTypes ?? store.trainingTypes,
        userData,
        todayDateKey,
        isTrainingDay,
        selectedGoal,
        healthSyncConnected,
      }),
    [
      store,
      cardioTypes,
      trainingTypes,
      userData,
      todayDateKey,
      isTrainingDay,
      selectedGoal,
      healthSyncConnected,
    ]
  );
};
