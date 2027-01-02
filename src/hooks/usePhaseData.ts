import { useMemo } from 'react';
import { shallow } from 'zustand/shallow';
import { normalizeOnTargetTolerance } from '../constants/goals/onTarget.ts';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { averageTdee } from '../utils/phases/phaseProgress.ts';
import type { PhaseData } from '../utils/phases/phaseProgress.ts';
import type { BodyFatEntry } from '../types/measurements.ts';
import type { DateKey } from '../types/primitives.ts';

// A day of light movement over BMR, until the first day is recorded.
const TDEE_FALLBACK_FACTOR = 1.4;

const NO_BODY_FAT: readonly BodyFatEntry[] = [];

export interface PhaseContext {
  data: PhaseData;
  today: DateKey;
  /** Average daily TDEE of the last two weeks (kcal). */
  tdee: number;
  bmr: number;
}

/** What every phase screen reads besides the phase itself. */
export const usePhaseData = (): PhaseContext => {
  const { weightEntries, dailySnapshots, tolerance, bmr } = useEnergyMapStore(
    (state) => ({
      weightEntries: state.weightEntries,
      dailySnapshots: state.userData.dailySnapshots,
      tolerance: normalizeOnTargetTolerance(
        state.userData.onTargetToleranceKcal
      ),
      bmr: state.bmr,
    }),
    shallow
  );
  const today = getTodayDateKey();

  return useMemo(
    () => ({
      data: { weightEntries, dailySnapshots, tolerance },
      today,
      tdee:
        averageTdee(dailySnapshots, today) ??
        Math.round(bmr * TDEE_FALLBACK_FACTOR),
      bmr,
    }),
    [weightEntries, dailySnapshots, tolerance, bmr, today]
  );
};

/** Body fat readings for a phase review: none while tracking is off. */
export const usePhaseBodyFat = (): readonly BodyFatEntry[] =>
  useEnergyMapStore((state) =>
    state.userData.bodyFatTrackingEnabled ? state.bodyFatEntries : NO_BODY_FAT
  );
