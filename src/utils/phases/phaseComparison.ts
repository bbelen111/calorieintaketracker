/**
 * A phase as the weight tracker and the Insights card read it: the verdict of
 * the phase screens, the pace the plan asks for today, and the plan's weight on
 * any day.
 */
import { isBreakDay, plannedWeightOn } from './phasePlanning.ts';
import { describeVerdict } from './phasePresentation.ts';
import { buildPhaseProgress } from './phaseProgress.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { PhaseTone } from './phasePresentation.ts';
import type { PhaseData, PhaseProgress } from './phaseProgress.ts';

export interface PhaseComparison {
  phase: PhasePlan;
  progress: PhaseProgress;
  verdict: { label: string; tone: PhaseTone };
  /** Signed kg per week; 0 when the plan holds weight (maintain, a break). */
  plannedKgPerWeek: number;
}

export const buildPhaseComparison = (
  phase: PhasePlan,
  data: PhaseData,
  today: DateKey
): PhaseComparison => {
  const progress = buildPhaseProgress(phase, data, today);
  const holds = progress.stage === 'break' || progress.stage === 'lapsed';
  return {
    phase,
    progress,
    verdict: describeVerdict(phase, progress, today),
    plannedKgPerWeek: holds ? 0 : progress.plannedKgPerWeek,
  };
};

/** The last day the plan line covers. */
const lastPlannedDay = ({ phase, progress }: PhaseComparison): DateKey => {
  const { plannedEnd } = progress;
  const lastDay = phase.closing?.lastDay;
  return lastDay && lastDay < plannedEnd ? lastDay : plannedEnd;
};

/** The plan's weight (kg) on a day, or `null` outside the plan. */
export const comparedWeightOn = (
  comparison: PhaseComparison,
  date: DateKey
): number | null =>
  date < comparison.progress.startDate || date > lastPlannedDay(comparison)
    ? null
    : plannedWeightOn(comparison.phase, date);

export const isComparedBreak = (
  { phase }: PhaseComparison,
  date: DateKey
): boolean => isBreakDay(phase.breaks, date);
