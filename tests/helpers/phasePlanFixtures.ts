import { toDeficitKcal } from '../../src/utils/calculations/energySign.ts';
import { addDays, buildPlan } from '../../src/utils/phases/phasePlanning.ts';
import type { PhasePlan } from '../../src/types/phasePlan.ts';
import type { WeightEntry } from '../../src/types/measurements.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type {
  DailySnapshot,
  DailySnapshots,
} from '../../src/types/snapshots.ts';
import type { PhaseData } from '../../src/utils/phases/phaseProgress.ts';

export const key = (value: string) => value as DateKey;

export const TDEE = 2605;
export const BMR = 1790;
export const START = key('2026-11-26');

export const makePhase = (
  overrides: Partial<PhasePlan> = {},
  plan: Partial<Parameters<typeof buildPlan>[0]> = {}
): PhasePlan => ({
  id: 'p1',
  name: 'Cut · Nov 2026',
  direction: plan.direction ?? 'cut',
  finishBy: plan.finish?.by ?? 'weight',
  startDate: START,
  revisions: [
    buildPlan({
      direction: 'cut',
      from: START,
      weight: 82,
      pacePercent: 0.75,
      tdee: TDEE,
      bmr: BMR,
      finish: { by: 'weight', targetWeight: 76 },
      ...plan,
    }).revision,
  ],
  proteinTarget: 160,
  breaks: [],
  checkIns: [],
  closing: null,
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

/** One logged day: `gap` kcal over its target. */
export const makeDay = (
  date: DateKey,
  { delta = -680, gap = 0, tdee = TDEE, correction = 0 } = {}
): DailySnapshot =>
  ({
    date,
    tdee,
    intake: tdee + delta + gap,
    deficit: toDeficitKcal(-delta - gap),
    goalTarget: toDeficitKcal(-delta),
    goalAtSnapshot: 'aggressive_cut',
    adaptiveThermogenesisCorrection: correction,
  }) as DailySnapshot;

/**
 * `days` days of data from the start, today not logged yet: weight moves
 * `kgPerWeek`, intake is `gap` over target.
 */
export const makeData = ({
  days,
  kgPerWeek,
  start = START,
  startWeight = 82,
  weighEvery = 1,
  day = {},
}: {
  days: number;
  kgPerWeek: number;
  start?: DateKey;
  startWeight?: number;
  weighEvery?: number;
  day?: Parameters<typeof makeDay>[1];
}): PhaseData => {
  const weightEntries: WeightEntry[] = [];
  const dailySnapshots: DailySnapshots = {};
  for (let index = 0; index <= days; index += 1) {
    const date = addDays(start, index);
    if (index % weighEvery === 0) {
      // Two decimals like a stored weigh-in, with a day-to-day wobble that
      // averages out.
      const wobble = [0.2, -0.2, 0.1, -0.1][index % 4];
      weightEntries.push({
        date,
        weight:
          Math.round((startWeight + (kgPerWeek / 7) * index + wobble) * 100) /
          100,
      });
    }
    if (index < days) {
      dailySnapshots[date] = makeDay(date, day);
    }
  }
  return { weightEntries, dailySnapshots, tolerance: 100 };
};
