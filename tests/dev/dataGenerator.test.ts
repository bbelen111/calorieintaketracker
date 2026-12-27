import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildQuickCardioSession,
  buildQuickFoodEntry,
  buildQuickTrainingSession,
  generateBulkAdditions,
  mergeDevAdditions,
  normalizeBulkOptions,
} from '../../src/dev/dataGenerator.ts';
import { createDevRng, hashSeed } from '../../src/dev/rng.ts';
import {
  dateKeyToLocalEpochMs,
  shiftDateKey,
} from '../../src/dev/dateUtils.ts';
import type { TrainingType } from '../../src/types/sessions.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type { UserData, HistoryData } from '../../src/types/userData.ts';

const END = '2026-03-31' as DateKey;
const NOW = Date.UTC(2026, 2, 31, 12, 0, 0);

const fullOptions = {
  seed: 'deterministic-seed',
  days: 10,
  steps: { enabled: true, count: 10, minSteps: 4000, maxSteps: 9000 },
  cardio: { enabled: true, count: 6 },
  training: { enabled: true, count: 4 },
  food: { enabled: true, perDay: 3 },
  weight: { enabled: true, count: 6, trendKgPerWeek: -0.5, noiseKg: 0 },
  bodyFat: {
    enabled: true,
    count: 4,
    trendPercentPerWeek: -0.1,
    noisePercent: 0,
  },
  heartRate: { enabled: true, count: 5 },
};

test('rng is deterministic and bounded', () => {
  const first = createDevRng('seed-a');
  const second = createDevRng('seed-a');
  assert.equal(hashSeed('seed-a'), hashSeed('seed-a'));
  assert.notEqual(hashSeed('seed-a'), hashSeed('seed-b'));
  for (let index = 0; index < 20; index += 1) {
    assert.equal(first.next(), second.next());
  }
  const rng = createDevRng('bounds');
  for (let index = 0; index < 100; index += 1) {
    const value = rng.int(3, 7);
    assert.ok(value >= 3 && value <= 7);
    assert.ok(Number.isInteger(value));
  }
});

test('shiftDateKey and local epoch helpers handle month boundaries', () => {
  assert.equal(shiftDateKey('2026-03-31', -1), '2026-03-30');
  assert.equal(shiftDateKey('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDateKey('not-a-date', 1), null);
  const epoch = dateKeyToLocalEpochMs('2026-03-15', 8, 30);
  const local = new Date(epoch!);
  assert.equal(local.getFullYear(), 2026);
  assert.equal(local.getMonth(), 2);
  assert.equal(local.getDate(), 15);
  assert.equal(local.getHours(), 8);
  assert.equal(local.getMinutes(), 30);
});

test('bulk generation is deterministic for the same seed/options/clock', () => {
  const first = generateBulkAdditions({
    endDateKey: END,
    currentUserData: {
      weight: 80,
      trainingType: { trainingtype_1: {} as TrainingType },
    },
    options: fullOptions,
    nowMs: NOW,
  });
  const second = generateBulkAdditions({
    endDateKey: END,
    currentUserData: {
      weight: 80,
      trainingType: { trainingtype_1: {} as TrainingType },
    },
    options: fullOptions,
    nowMs: NOW,
  });
  assert.deepEqual(first, second);
});

test('bulk generation counts, dates and entry shapes are valid', () => {
  const { additions, affectedDates, stats } = generateBulkAdditions({
    endDateKey: END,
    currentUserData: {
      weight: 80,
      trainingType: {
        trainingtype_1: {} as TrainingType,
        trainingtype_2: {} as TrainingType,
      },
    },
    options: fullOptions,
    nowMs: NOW,
  });

  assert.equal(stats.days, 10);
  assert.equal(stats.steps, 10);
  assert.equal(stats.cardio, 6);
  assert.equal(stats.training, 4);
  assert.equal(stats.foodEntries, 30);
  assert.equal(stats.weight, 6);
  assert.equal(stats.bodyFat, 4);
  assert.equal(stats.heartRate, 5);
  assert.equal(stats.totalEntries, 10 + 6 + 4 + 30 + 6 + 4 + 5);

  assert.equal(additions.stepEntries!.length, 10);
  additions.stepEntries!.forEach((entry) => {
    assert.ok(entry.date >= '2026-03-22' && entry.date <= END);
    assert.ok(entry.steps >= 4000 && entry.steps <= 9000);
    assert.equal(entry.source, 'healthConnect');
    assert.ok(entry.distanceMeters! > 0);
  });

  additions.cardioSessions!.forEach((session) => {
    assert.equal(session.effortType, 'intensity');
    assert.ok(
      session.activeDurationSeconds >= 20 * 60 &&
        session.activeDurationSeconds <= 60 * 60
    );
    assert.ok(session.startedAt! < session.endedAt!);
    assert.ok(typeof session.stepOverlapEnabled === 'boolean');
    assert.equal(typeof session.id, 'number');
  });

  additions.trainingSessions!.forEach((session) => {
    assert.ok(session.activeDurationSeconds >= 45 * 60);
    assert.ok(session.startedAt! < session.endedAt!);
  });

  const nutritionDates = Object.keys(additions.nutritionData!);
  assert.equal(nutritionDates.length, 10);
  const allFoodEntries = Object.values(additions.nutritionData!).flatMap(
    (meals) => Object.values(meals).flat()
  );
  assert.equal(allFoodEntries.length, 30);
  const foodIds = new Set(allFoodEntries.map((entry) => entry.id));
  assert.equal(foodIds.size, 30);
  allFoodEntries.forEach((entry) => {
    assert.ok(entry.grams! >= 40 && entry.grams! <= 320);
    assert.ok(entry.calories > 0);
    assert.equal(typeof entry.name, 'string');
    assert.ok((entry.timestamp as number) > 0);
    assert.ok(entry.protein >= 0 && entry.fats >= 0 && entry.carbs >= 0);
  });

  additions.weightEntries!.forEach((entry) => {
    assert.ok(entry.weight >= 30 && entry.weight <= 210);
  });
  additions.bodyFatEntries!.forEach((entry) => {
    assert.ok(entry.bodyFat >= 3 && entry.bodyFat <= 70);
  });
  additions.heartRateEntries!.forEach((entry) => {
    assert.ok(entry.restingHr! >= 48 && entry.restingHr! <= 70);
    assert.ok(entry.maxHr! > entry.avgHr!);
    assert.equal(entry.updatedAt, NOW);
  });

  assert.ok(affectedDates.includes(END));
  assert.ok(affectedDates.every((key) => key >= '2026-03-22' && key <= END));
});

test('weights trend down toward the baseline over the window', () => {
  const { additions } = generateBulkAdditions({
    endDateKey: END,
    currentUserData: { weight: 80 },
    options: {
      days: 28,
      seed: 'trend-test',
      weight: { enabled: true, count: 15, trendKgPerWeek: -0.5, noiseKg: 0 },
    },
    nowMs: NOW,
  });
  const first = additions.weightEntries![0];
  const last = additions.weightEntries![additions.weightEntries!.length - 1];
  assert.ok(first.weight > last.weight);
  assert.ok(first.weight - last.weight > 1);
});

test('normalizeBulkOptions clamps unsafe or extreme inputs', () => {
  const normalized = normalizeBulkOptions(
    {
      days: 999999,
      steps: { enabled: true, count: 9999, minSteps: 9000, maxSteps: 100 },
      food: { enabled: true, perDay: 9999 },
      cardio: { enabled: true, count: -5 },
    },
    { trainingType: { trainingtype_1: {} as TrainingType } }
  );
  assert.equal(normalized.days, 3650);
  assert.equal(normalized.steps.maxSteps >= normalized.steps.minSteps, true);
  assert.equal(normalized.food.perDay <= 5000, true);
  assert.equal(normalized.cardio.count, 0);
  assert.deepEqual(normalized.cardio.types.includes('treadmill_walk'), true);
});

test('generation honours step count limits and enabled switches', () => {
  const { additions, stats } = generateBulkAdditions({
    endDateKey: END,
    options: {
      days: 10,
      seed: 'counts',
      steps: { enabled: true, count: 3 },
      food: { enabled: false, perDay: 4 },
    },
    nowMs: NOW,
  });
  assert.equal(additions.stepEntries!.length, 3);
  assert.equal(stats.foodEntries, 0);
  assert.equal(additions.nutritionData, undefined);
  assert.equal(additions.cardioSessions, undefined);
});

test('invalid date span yields empty additions without throwing', () => {
  const result = generateBulkAdditions({
    endDateKey: 'not-a-date',
    options: fullOptions,
  });
  assert.deepEqual(result.additions, {});
  assert.deepEqual(result.affectedDates, []);
  assert.equal(result.stats.totalEntries, 0);
});

test('mergeDevAdditions appends sessions/food and overwrites day-keyed entries', () => {
  const current = {
    weight: 80,
    weightEntries: [
      { date: '2026-03-01', weight: 81 },
      { date: '2026-03-05', weight: 80.5 },
    ],
    stepEntries: [{ date: '2026-03-05', steps: 1234, source: 'manual' }],
    nutritionData: {
      '2026-03-05': { lunch: [{ id: 1, name: 'Existing' }] },
    },
    cardioSessions: [{ id: 1, date: '2026-03-01' }],
    trainingSessions: [],
    bodyFatEntries: [],
    heartRateEntries: [],
    cachedFoods: [{ id: 'keep' }],
    recipes: [{ id: 'recipe_keep' }],
  } as unknown as Partial<UserData>;
  const additions = {
    weightEntries: [{ date: '2026-03-05', weight: 79.9 }],
    stepEntries: [{ date: '2026-03-05', steps: 5000, source: 'healthConnect' }],
    bodyFatEntries: [{ date: '2026-03-05', bodyFat: 20 }],
    heartRateEntries: [{ date: '2026-03-05', restingHr: 60 }],
    nutritionData: {
      '2026-03-05': {
        lunch: [{ id: 2, name: 'New' }],
        dinner: [{ id: 3, name: 'Dinner' }],
      },
      '2026-03-06': { breakfast: [{ id: 4, name: 'Breakfast' }] },
    },
    cardioSessions: [{ id: 2, date: '2026-03-05' }],
    trainingSessions: [{ id: 3, date: '2026-03-05' }],
  } as unknown as Partial<HistoryData>;

  const merged = mergeDevAdditions(current, additions);
  assert.deepEqual(merged.weightEntries, [
    { date: '2026-03-01', weight: 81 },
    { date: '2026-03-05', weight: 79.9 },
  ]);
  assert.deepEqual(merged.stepEntries, [
    { date: '2026-03-05', steps: 5000, source: 'healthConnect' },
  ]);
  assert.deepEqual(
    merged.nutritionData!['2026-03-05' as DateKey].lunch.map(
      (entry) => entry.name
    ),
    ['Existing', 'New']
  );
  assert.equal(merged.nutritionData!['2026-03-05' as DateKey].dinner.length, 1);
  assert.equal(
    merged.nutritionData!['2026-03-06' as DateKey].breakfast.length,
    1
  );
  assert.equal(merged.cardioSessions!.length, 2);
  assert.equal(merged.trainingSessions!.length, 1);
  // Untouched fields are preserved by reference / value.
  assert.deepEqual(merged.cachedFoods, [{ id: 'keep' }]);
  assert.deepEqual(merged.recipes, [{ id: 'recipe_keep' }]);
  assert.equal(merged.weight, 80);
});

test('quick builders produce store-ready session objects', () => {
  const cardio = buildQuickCardioSession({
    dateKey: END,
    type: 'bike_stationary',
    durationMinutes: 45,
    effortType: 'heartRate',
    averageHeartRate: 150,
  });
  assert.equal(cardio.date, END);
  assert.equal(cardio.activeDurationSeconds, 2700);
  assert.equal(cardio.effortType, 'heartRate');
  assert.equal(cardio.averageHeartRate, 150);
  assert.ok(cardio.startedAt! < cardio.endedAt!);
  assert.equal(cardio.stepOverlapEnabled, false);

  const walk = buildQuickCardioSession({
    dateKey: END,
    type: 'treadmill_walk',
  });
  assert.equal(walk.stepOverlapEnabled, true);
  assert.equal(walk.effortType, 'intensity');

  const training = buildQuickTrainingSession({
    dateKey: END,
    type: 'trainingtype_1',
    durationHours: 2,
    effortType: 'heartRate',
    averageHeartRate: 135,
  });
  assert.equal(training.activeDurationSeconds, 7200);
  assert.equal(training.averageHeartRate, 135);

  const food = buildQuickFoodEntry({ dateKey: END, foodIndex: 2, grams: 200 });
  assert.equal(food.entry.grams, 200);
  assert.equal(food.mealType, 'lunch');
  assert.ok(food.entry.calories > 0);
});
