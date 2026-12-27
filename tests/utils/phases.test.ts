import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calculatePhaseMetrics,
  getPhaseCalendarData,
  getNutritionTotalsForDate,
  hasNutritionEntriesForDate,
} from '../../src/utils/phases/phases.ts';
import type { PhaseView } from '../../src/types/phases.ts';
import type { NutritionData } from '../../src/types/food.ts';
import type { WeightEntry } from '../../src/types/measurements.ts';

test('calendar marks day as completed when body-fat and nutrition references exist', () => {
  const phase = {
    startDate: '2026-03-10',
    endDate: '2026-03-10',
    dailyLogs: {
      '2026-03-10': {
        date: '2026-03-10',
        bodyFatRef: '2026-03-10',
        nutritionRef: '2026-03-10',
        completed: false,
      },
    },
  } as unknown as PhaseView;

  const [day] = getPhaseCalendarData(phase);
  assert.equal(day.status, 'completed');
});

test('calendar marks day as partial when only body-fat reference exists', () => {
  const phase = {
    startDate: '2026-03-10',
    endDate: '2026-03-10',
    dailyLogs: {
      '2026-03-10': {
        date: '2026-03-10',
        bodyFatRef: '2026-03-10',
        nutritionRef: '',
        completed: false,
      },
    },
  } as unknown as PhaseView;

  const [day] = getPhaseCalendarData(phase);
  assert.equal(day.status, 'partial');
});

test('phase metrics aggregate linked nutrition calories and macros', () => {
  const phase = {
    startDate: '2026-03-10',
    endDate: '2026-03-11',
    dailyLogs: {
      '2026-03-10': {
        date: '2026-03-10',
        nutritionRef: '2026-03-10',
      },
      '2026-03-11': {
        date: '2026-03-11',
        nutritionRef: '2026-03-11',
      },
    },
  } as unknown as PhaseView;

  const nutritionData = {
    '2026-03-10': {
      breakfast: [
        { calories: 500, protein: 40, carbs: 45, fats: 20 },
        { calories: 200, protein: 10, carbs: 20, fats: 8 },
      ],
      lunch: [],
      dinner: [],
      snacks: [],
    },
    '2026-03-11': {
      breakfast: [{ calories: 600, protein: 50, carbs: 65, fats: 15 }],
      lunch: [{ calories: 300, protein: 20, carbs: 30, fats: 10 }],
      dinner: [],
      snacks: [],
    },
  };

  const metrics = calculatePhaseMetrics(phase, [], nutritionData);

  assert.equal(metrics.nutritionDays, 2);
  assert.equal(metrics.avgCalories, 800);
  assert.equal(metrics.avgProtein, 60);
  assert.equal(metrics.avgCarbs, 80);
  assert.equal(metrics.avgFats, 26.5);
});

test('calendar treats stale nutrition ref as missing when nutrition data is provided', () => {
  const phase = {
    startDate: '2026-03-10',
    endDate: '2026-03-10',
    dailyLogs: {
      '2026-03-10': {
        date: '2026-03-10',
        weightRef: '2026-03-10',
        nutritionRef: '2026-03-10',
      },
    },
  } as unknown as PhaseView;

  const [day] = getPhaseCalendarData(phase, {
    '2026-03-10': {
      breakfast: [],
      lunch: [],
      dinner: [],
      snacks: [],
    },
  } as NutritionData);

  assert.equal(day.status, 'partial');
});

test('nutrition helpers detect linked day entries and totals', () => {
  const nutritionData = {
    '2026-03-10': {
      breakfast: [{ calories: 450, protein: 35, carbs: 45, fats: 12 }],
      lunch: [{ calories: 300, protein: 20, carbs: 30, fats: 10 }],
      dinner: [],
      snacks: [],
    },
  };

  assert.equal(hasNutritionEntriesForDate(nutritionData, '2026-03-10'), true);
  assert.equal(hasNutritionEntriesForDate(nutritionData, '2026-03-11'), false);

  const totals = getNutritionTotalsForDate(nutritionData, '2026-03-10');
  assert.equal(totals.calories, 750);
  assert.equal(totals.protein, 55);
  assert.equal(totals.carbs, 75);
  assert.equal(totals.fats, 22);
});

test('nutrition totals include micro nutrients and coverage (partial sums flagged)', () => {
  const nutritionData = {
    '2026-03-10': {
      breakfast: [
        {
          calories: 200,
          protein: 10,
          carbs: 30,
          fats: 5,
          fiber: 3,
          sodium: 200,
          saturatedFats: 1,
          sugars: 6,
        },
      ],
      lunch: [
        {
          calories: 300,
          protein: 15,
          carbs: 40,
          fats: 8,
          fiber: null,
          sodium: null,
          saturatedFats: null,
          sugars: null,
        },
      ],
      dinner: [],
      snacks: [],
    },
  };

  const totals = getNutritionTotalsForDate(nutritionData, '2026-03-10');

  assert.equal(totals.calories, 500);
  assert.equal(totals.fiber, 3);
  assert.equal(totals.sodium, 200);
  assert.equal(totals.saturatedFats, 1);
  assert.equal(totals.sugars, 6);
  assert.equal(totals.microCoverage.fiber.hasUntracked, true);
  assert.equal(totals.microCoverage.fiber.knownCount, 1);
  assert.equal(totals.microCoverage.fiber.untrackedCount, 1);

  const empty = getNutritionTotalsForDate(nutritionData, '2026-03-11');
  assert.equal(empty.fiber, null);
  assert.equal(empty.microCoverage.fiber.hasUntracked, false);
});

test('phase metrics average micro nutrients only over days where data exists', () => {
  const phase = {
    startDate: '2026-03-10',
    endDate: '2026-03-11',
    dailyLogs: {
      '2026-03-10': { nutritionRef: '2026-03-10' },
      '2026-03-11': { nutritionRef: '2026-03-11' },
    },
  } as unknown as PhaseView;

  const nutritionData = {
    '2026-03-10': {
      breakfast: [
        {
          calories: 400,
          protein: 20,
          carbs: 40,
          fats: 10,
          fiber: 12,
          sodium: 500,
        },
      ],
      lunch: [],
      dinner: [],
      snacks: [],
    },
    '2026-03-11': {
      breakfast: [{ calories: 200, protein: 10, carbs: 20, fats: 5 }],
      lunch: [],
      dinner: [],
      snacks: [],
    },
  };

  const metrics = calculatePhaseMetrics(phase, [], nutritionData);

  assert.equal(metrics.avgCalories, 300);
  // Fiber only logged on day 1 -> 12g, not diluted by the untracked day.
  assert.equal(metrics.avgFiber, 12);
  assert.equal(metrics.avgSodium, 500);
  assert.equal(metrics.avgSaturatedFats, null);
  assert.equal(metrics.avgSugars, null);
});

test('phase metrics and calendar WeakMap caches reuse results and invalidate on reference changes', () => {
  const phase = {
    startDate: '2026-03-10',
    endDate: '2026-03-11',
    startingWeight: 80,
    dailyLogs: {
      '2026-03-10': {
        date: '2026-03-10',
        weightRef: '2026-03-10',
        nutritionRef: '2026-03-10',
      },
    },
  } as unknown as PhaseView;
  const weightEntries = [
    { date: '2026-03-10', weight: 80 },
    { date: '2026-03-11', weight: 79.5 },
  ] as WeightEntry[];
  const nutritionData = {
    '2026-03-10': {
      breakfast: [{ calories: 500, protein: 35, carbs: 50, fats: 15 }],
      lunch: [],
      dinner: [],
      snacks: [],
    },
  };

  const firstMetrics = calculatePhaseMetrics(
    phase,
    weightEntries,
    nutritionData
  );
  // 4-arg call with a distinct empty heartRateEntries array shares the cache hit
  const secondMetrics = calculatePhaseMetrics(
    phase,
    weightEntries,
    nutritionData,
    []
  );
  assert.equal(secondMetrics, firstMetrics);

  // Reference change on weightEntries invalidates metrics cache
  const updatedWeights = [
    { date: '2026-03-10', weight: 80 },
    { date: '2026-03-11', weight: 79 },
  ] as WeightEntry[];
  const thirdMetrics = calculatePhaseMetrics(
    phase,
    updatedWeights,
    nutritionData
  );
  assert.notEqual(thirdMetrics, firstMetrics);
  assert.equal(thirdMetrics.weightChange, -1);

  const firstCalendar = getPhaseCalendarData(phase, nutritionData);
  const secondCalendar = getPhaseCalendarData(phase, nutritionData);
  assert.equal(secondCalendar, firstCalendar);

  const updatedNutrition = {
    ...nutritionData,
    '2026-03-11': {
      breakfast: [{ calories: 400, protein: 30, carbs: 40, fats: 10 }],
      lunch: [],
      dinner: [],
      snacks: [],
    },
  };
  const thirdCalendar = getPhaseCalendarData(phase, updatedNutrition);
  assert.notEqual(thirdCalendar, firstCalendar);
});
