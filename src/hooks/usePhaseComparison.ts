import { useCallback, useMemo } from 'react';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { buildPhaseComparison } from '../utils/phases/phaseComparison.ts';
import { findCurrentPhase } from '../utils/phases/phaseProgress.ts';
import { usePhaseData } from './usePhaseData.ts';
import type { PhasePlan } from '../types/phasePlan.ts';
import type { DateKey } from '../types/primitives.ts';
import type { PhaseComparison } from '../utils/phases/phaseComparison.ts';
import type { PhaseData } from '../utils/phases/phaseProgress.ts';

interface PhaseComparisonState {
  /** The running phase, whether or not the user compares with it. */
  running: PhaseComparison | null;
  /** The same while "Compare with phase" is on, else `null`. */
  compared: PhaseComparison | null;
  setCompared: (isOn: boolean) => void;
  phasePlans: readonly PhasePlan[];
  data: PhaseData;
  today: DateKey;
}

/**
 * The running phase as something to measure weight against. One switch for the
 * Insights card and the weight tracker: on by itself when a phase starts, and
 * off only for the phase it was turned off for.
 */
export const usePhaseComparison = (): PhaseComparisonState => {
  const { phasePlans, offFor, handleUserDataChange } = useEnergyMapStore(
    (state) => ({
      phasePlans: state.phasePlans,
      offFor: state.userData.phaseCompareOffFor,
      handleUserDataChange: state.handleUserDataChange,
    }),
    shallow
  );
  const { data, today } = usePhaseData();
  const phase = useMemo(
    () => findCurrentPhase(phasePlans, today),
    [phasePlans, today]
  );
  const running = useMemo(
    () => phase && buildPhaseComparison(phase, data, today),
    [phase, data, today]
  );
  const phaseId = phase?.id ?? null;
  const setCompared = useCallback(
    (isOn: boolean) =>
      handleUserDataChange('phaseCompareOffFor', isOn ? null : phaseId),
    [handleUserDataChange, phaseId]
  );

  return {
    running,
    compared: phaseId !== null && phaseId !== offFor ? running : null,
    setCompared,
    phasePlans,
    data,
    today,
  };
};
