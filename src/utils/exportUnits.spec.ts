import type { Mock } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { exportPhaseAsCSV, exportPhaseAsJSON } from './export.ts';
import { saveTextFile } from '../services/fileShare.ts';
import { createUnitFormatter } from './units/unitFormatter.ts';
import { DEFAULT_UNIT_PREFERENCES } from '../constants/units/units.ts';
import type { PhaseView } from '../types/phases.ts';
import type { WeightEntry } from '../types/measurements.ts';
import type { NutritionData } from '../types/food.ts';

vi.mock('../services/fileShare.ts', () => ({
  saveTextFile: vi.fn(async () => ({ success: true })),
  saveTextFileToDevice: vi.fn(),
}));

const PHASE = {
  name: 'Cut',
  startDate: '2026-01-01',
  endDate: '2026-01-31',
  startingWeight: 80,
  targetWeight: 75,
  dailyLogs: { '2026-01-01': { nutritionRef: '2026-01-01' } },
} as unknown as PhaseView;
const WEIGHTS = [
  { date: '2026-01-01', weight: 80 },
  { date: '2026-01-15', weight: 78 },
] as WeightEntry[];
const NUTRITION = {
  '2026-01-01': {
    lunch: [{ id: 1, calories: 500, protein: 20, carbs: 50, fats: 10 }],
  },
} as NutritionData;

const lastContent = () =>
  (saveTextFile as Mock<typeof saveTextFile>).mock.calls.at(-1)![0]!.content!;

const lastDocument = () =>
  JSON.parse(lastContent()) as {
    phase: PhaseView;
    weightEntries: WeightEntry[];
  };

describe('phase export units', () => {
  beforeEach(() => (saveTextFile as Mock).mockClear());

  it('keeps the metric CSV as it was', async () => {
    await exportPhaseAsCSV(PHASE, WEIGHTS, NUTRITION, []);

    const csv = lastContent();
    expect(csv).toContain('Target Weight,75 kg\n');
    expect(csv).toContain('Weight Change,-2.00 kg\n');
    expect(csv).toContain('Nutrition Ref,Calories,Protein');
    expect(csv).toContain('2026-01-01,500.0,20.0');
    expect(csv).toContain('Date,Weight (kg)\n2026-01-01,80\n');
  });

  it('writes numeric pound and kJ columns, with stone as pounds', async () => {
    const units = createUnitFormatter({
      ...DEFAULT_UNIT_PREFERENCES,
      bodyWeight: 'st',
      energy: 'kJ',
    });
    await exportPhaseAsCSV(PHASE, WEIGHTS, NUTRITION, [], units);

    const csv = lastContent();
    expect(csv).toContain('Target Weight,165.3 lb\n');
    expect(csv).toContain('Weight Change,-4.41 lb\n');
    expect(csv).toContain('Nutrition Ref,Energy (kJ),Protein');
    expect(csv).toContain('2026-01-01,2092.0,20.0');
    expect(csv).toContain('Date,Weight (lb)\n2026-01-01,176.4\n');
  });

  it('keeps the JSON export in stored units', async () => {
    await exportPhaseAsJSON(PHASE, WEIGHTS, NUTRITION, []);

    const data = lastDocument();
    expect(data.phase.targetWeight).toBe(75);
    expect(data.weightEntries[0].weight).toBe(80);
  });
});

describe('phase export status', () => {
  beforeEach(() => (saveTextFile as Mock).mockClear());

  it.each([
    ['active', 'Active'],
    ['completed', 'Completed'],
  ])('reports a phase that is %s', async (status, label) => {
    const phase = { ...PHASE, status } as PhaseView;

    await exportPhaseAsCSV(phase, WEIGHTS, NUTRITION, []);
    expect(lastContent()).toContain(`Status,${label}\n`);

    await exportPhaseAsJSON(phase, WEIGHTS, NUTRITION, []);
    expect(lastDocument().phase.status).toBe(status);
  });

  it('only calls a phase without an end date ongoing while it is active', async () => {
    const openEnded = { ...PHASE, endDate: null };

    await exportPhaseAsCSV({ ...openEnded, status: 'active' }, WEIGHTS);
    expect(lastContent()).toContain('End Date,Ongoing\n');

    await exportPhaseAsCSV({ ...openEnded, status: 'completed' }, WEIGHTS);
    expect(lastContent()).toContain('End Date,Not recorded\n');
  });
});
