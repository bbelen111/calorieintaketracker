import { getDefaultEnergyMapData } from '../utils/data/storage.ts';
import {
  generateBulkAdditions,
  mergeDevAdditions,
  normalizeBulkOptions,
} from './dataGenerator.ts';
import { KCAL_PER_KG_BODYWEIGHT } from '../constants/goals/goalDefinitions.ts';
import { roundTo } from '../utils/units/unitFormatter.ts';
import { toSurplusKcal } from '../utils/calculations/energySign.ts';
import { addDays } from '../utils/phases/phasePlanning.ts';
import { startingWeightOn } from '../utils/phases/phaseTrend.ts';
import { getTodayDateKey, normalizeDateKey } from '../utils/data/dateKeys.ts';
import type { PhaseDraft } from '../types/store.ts';
import type { UserData } from '../types/userData.ts';
import type { BulkOptionsInput } from './dataGenerator.ts';
import type { DateKey } from '../types/primitives.ts';

export interface DevScenario {
  id: string;
  name: string;
  description: string;
  profile: Partial<UserData>;
  goalAgeDays: number;
  options: BulkOptionsInput;
  /** Built from the generated data, so the plan starts at its weight. */
  phase?: (endDateKey: DateKey, data: Partial<UserData>) => PhaseDraft;
}

interface ScenarioRequest {
  scenarioId?: string;
  endDateKey?: string;
  nowMs?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const baseCutOptions = {
  days: 28,
  seed: 'cut-28',
  steps: { enabled: true, count: 28, minSteps: 5000, maxSteps: 11000 },
  cardio: {
    enabled: true,
    count: 8,
    types: ['treadmill_walk', 'treadmill_jog', 'bike_stationary', 'elliptical'],
  },
  training: { enabled: true, count: 8, minHours: 1, maxHours: 2 },
  food: { enabled: true, perDay: 3 },
  weight: { enabled: true, count: 15, trendKgPerWeek: -0.5, noiseKg: 0.15 },
  bodyFat: {
    enabled: true,
    count: 8,
    trendPercentPerWeek: -0.1,
    noisePercent: 0.12,
  },
  heartRate: { enabled: false },
};

/**
 * Named, deterministic scenarios. Each produces a full fresh dataset (via the
 * normal export-shaped userData) and optionally a phase applied afterwards
 * through the store's canonical `startPhase` action.
 */
export const DEV_SCENARIOS: DevScenario[] = [
  {
    id: 'cut_28',
    name: 'Moderate cut · 28 days',
    description:
      'Steady cut goal, daily food and steps, weigh-ins trending −0.5 kg/wk, light training and cardio.',
    profile: {
      age: 32,
      weight: 82,
      height: 178,
      gender: 'male',
      selectedGoal: 'cutting',
      bodyFatTrackingEnabled: true,
    },
    goalAgeDays: 28,
    options: baseCutOptions,
  },
  {
    id: 'bulk_phase',
    name: 'Lean bulk · 8 weeks + active phase',
    description:
      'Running phase with an end date (Lean Bulk Phase, week 7 of 8), surplus eating, training 4×/wk, weight trending up.',
    profile: {
      age: 27,
      weight: 72,
      height: 180,
      gender: 'male',
      selectedGoal: 'bulking',
      bodyFatTrackingEnabled: true,
    },
    goalAgeDays: 42,
    options: {
      ...baseCutOptions,
      days: 56,
      seed: 'bulk-phase',
      steps: { enabled: true, count: 56, minSteps: 7000, maxSteps: 13000 },
      cardio: {
        enabled: true,
        count: 10,
        types: ['treadmill_jog', 'bike_stationary', 'rowing'],
      },
      training: { enabled: true, count: 18, minHours: 1, maxHours: 2.25 },
      food: { enabled: true, perDay: 4 },
      weight: { enabled: true, count: 28, trendKgPerWeek: 0.28, noiseKg: 0.15 },
      bodyFat: {
        enabled: true,
        count: 12,
        trendPercentPerWeek: 0.04,
        noisePercent: 0.1,
      },
    },
    phase: (endDateKey, data) => {
      const startDate = addDays(endDateKey, -42);
      const weight = startingWeightOn(
        data.weightEntries ?? [],
        startDate,
        data.weight ?? 72
      );
      const surplus = 300;
      const span = 55;
      return {
        name: 'Lean Bulk Phase',
        direction: 'bulk',
        finishBy: 'date',
        startDate,
        revisions: [
          {
            from: startDate,
            weight,
            targetWeight: roundTo(
              weight + (surplus * span) / KCAL_PER_KG_BODYWEIGHT,
              2
            ),
            dailyDelta: toSurplusKcal(surplus),
            span,
          },
        ],
      };
    },
  },
  {
    id: 'maintenance_plateau',
    name: 'Maintenance plateau · 30 days',
    description:
      'Maintenance goal with mixed adherence, flat weight, body fat tracked, no active phase.',
    profile: {
      age: 35,
      weight: 78,
      height: 175,
      gender: 'male',
      selectedGoal: 'maintenance',
      bodyFatTrackingEnabled: true,
    },
    goalAgeDays: 30,
    options: {
      ...baseCutOptions,
      days: 30,
      seed: 'maintenance-30',
      steps: { enabled: true, count: 30, minSteps: 6000, maxSteps: 12000 },
      cardio: {
        enabled: true,
        count: 4,
        types: ['walking_outdoor', 'bike_stationary'],
      },
      training: { enabled: true, count: 6 },
      food: { enabled: true, perDay: 3 },
      weight: { enabled: true, count: 16, trendKgPerWeek: 0, noiseKg: 0.25 },
      bodyFat: {
        enabled: true,
        count: 6,
        trendPercentPerWeek: 0,
        noisePercent: 0.12,
      },
    },
  },
  {
    id: 'staged_at_cut',
    name: 'Staged AT · 35-day aggressive cut',
    description:
      'Aggressive cut with Staged adaptive thermogenesis switched on so the 28-day pressure window fills.',
    profile: {
      age: 30,
      weight: 86,
      height: 176,
      gender: 'male',
      selectedGoal: 'aggressive_cut',
      bodyFatTrackingEnabled: true,
      adaptiveThermogenesisEnabled: true,
      adaptiveThermogenesisSmartMode: false,
    },
    goalAgeDays: 35,
    options: {
      ...baseCutOptions,
      days: 35,
      seed: 'staged-at-35',
      steps: { enabled: true, count: 35, minSteps: 5000, maxSteps: 10000 },
      cardio: { enabled: true, count: 10 },
      training: { enabled: true, count: 10 },
      food: { enabled: true, perDay: 3 },
      weight: { enabled: true, count: 18, trendKgPerWeek: -0.65, noiseKg: 0.2 },
      bodyFat: {
        enabled: true,
        count: 10,
        trendPercentPerWeek: -0.15,
        noisePercent: 0.12,
      },
    },
  },
  {
    id: 'smart_at',
    name: 'Smart AT + smoothing · 28 days',
    description:
      'Cut with Smart adaptive thermogenesis and weight smoothing enabled; fresh weigh-ins and logged food.',
    profile: {
      age: 29,
      weight: 80,
      height: 177,
      gender: 'male',
      selectedGoal: 'cutting',
      bodyFatTrackingEnabled: true,
      adaptiveThermogenesisEnabled: true,
      adaptiveThermogenesisSmartMode: true,
      adaptiveThermogenesisSmoothingEnabled: true,
      adaptiveThermogenesisSmoothingMethod: 'ema',
      adaptiveThermogenesisSmoothingWindowDays: 7,
    },
    goalAgeDays: 28,
    options: {
      ...baseCutOptions,
      days: 28,
      seed: 'smart-at-28',
      weight: { enabled: true, count: 22, trendKgPerWeek: -0.4, noiseKg: 0.1 },
    },
  },
  {
    id: 'hr_user',
    name: 'Heart rate & workouts · 30 days',
    description:
      'Daily heart-rate readings, HR-effort cardio and training sessions, body fat tracking on.',
    profile: {
      age: 31,
      weight: 79,
      height: 179,
      gender: 'male',
      selectedGoal: 'cutting',
      bodyFatTrackingEnabled: true,
      heartRateTrackingEnabled: true,
    },
    goalAgeDays: 30,
    options: {
      ...baseCutOptions,
      days: 30,
      seed: 'hr-user-30',
      steps: { enabled: true, count: 30, minSteps: 6000, maxSteps: 13000 },
      cardio: {
        enabled: true,
        count: 14,
        types: [
          'treadmill_jog',
          'treadmill_run',
          'bike_stationary',
          'rowing',
          'elliptical',
        ],
        heartRateEffort: true,
      },
      training: { enabled: true, count: 10, heartRateEffort: true },
      food: { enabled: true, perDay: 3 },
      weight: { enabled: true, count: 15, trendKgPerWeek: -0.2, noiseKg: 0.18 },
      bodyFat: {
        enabled: true,
        count: 8,
        trendPercentPerWeek: -0.05,
        noisePercent: 0.1,
      },
      heartRate: { enabled: true, count: 30 },
    },
  },
  {
    id: 'dense_history',
    name: 'Dense history · 180 days / 1,800 foods',
    description:
      'Six months of logs: daily steps and food, 60 cardio + 40 training sessions, weigh-ins and body fat.',
    profile: {
      age: 33,
      weight: 84,
      height: 176,
      gender: 'male',
      selectedGoal: 'cutting',
      bodyFatTrackingEnabled: true,
    },
    goalAgeDays: 180,
    options: {
      seed: 'dense-180',
      days: 180,
      steps: { enabled: true, count: 180, minSteps: 5000, maxSteps: 13000 },
      cardio: {
        enabled: true,
        count: 60,
        types: [
          'treadmill_jog',
          'bike_stationary',
          'elliptical',
          'walking_outdoor',
        ],
      },
      training: { enabled: true, count: 40, minHours: 1, maxHours: 2 },
      food: { enabled: true, perDay: 10 },
      weight: { enabled: true, count: 60, trendKgPerWeek: -0.2, noiseKg: 0.2 },
      bodyFat: {
        enabled: true,
        count: 30,
        trendPercentPerWeek: -0.05,
        noisePercent: 0.12,
      },
      heartRate: { enabled: true, count: 90 },
    },
  },
  {
    id: 'stress_365',
    name: 'Stress test · 365 days / 5,110 foods',
    description:
      'One year of history with 5k+ food entries, 180 cardio and 120 training sessions for list, chart and persistence load.',
    profile: {
      age: 34,
      weight: 88,
      height: 178,
      gender: 'male',
      selectedGoal: 'cutting',
      bodyFatTrackingEnabled: true,
    },
    goalAgeDays: 365,
    options: {
      seed: 'stress-365',
      days: 365,
      steps: { enabled: true, count: 365, minSteps: 4000, maxSteps: 14000 },
      cardio: {
        enabled: true,
        count: 180,
        types: ['treadmill_jog', 'bike_stationary', 'rowing', 'treadmill_walk'],
      },
      training: { enabled: true, count: 120, minHours: 1, maxHours: 2 },
      food: { enabled: true, perDay: 14 },
      weight: {
        enabled: true,
        count: 120,
        trendKgPerWeek: -0.15,
        noiseKg: 0.22,
      },
      bodyFat: {
        enabled: true,
        count: 60,
        trendPercentPerWeek: -0.04,
        noisePercent: 0.12,
      },
      heartRate: { enabled: true, count: 180 },
    },
  },
  {
    id: 'fresh_defaults',
    name: 'Fresh defaults · empty',
    description: 'Reset to the built-in defaults with no history.',
    profile: {},
    goalAgeDays: 0,
    options: {},
  },
];

export const getDevScenario = (scenarioId: string | undefined) =>
  DEV_SCENARIOS.find((scenario) => scenario.id === scenarioId) ?? null;

/** Build a complete fresh userData dataset for a named scenario. */
export const buildScenarioData = ({
  scenarioId,
  endDateKey,
  nowMs = Date.now(),
}: ScenarioRequest = {}) => {
  const scenario = getDevScenario(scenarioId) ?? DEV_SCENARIOS[0];
  const defaults = getDefaultEnergyMapData();
  const baseData = {
    ...defaults,
    ...scenario.profile,
    goalChangedAt: nowMs - (scenario.goalAgeDays ?? 0) * DAY_MS,
  };
  const options = normalizeBulkOptions(
    { ...scenario.options, days: scenario.options?.days ?? 1 },
    baseData
  );
  const { additions, affectedDates, stats } = generateBulkAdditions({
    endDateKey,
    currentUserData: baseData,
    options,
    nowMs,
  });
  const data = mergeDevAdditions(baseData, additions);
  const phaseSpec =
    scenario.phase?.(normalizeDateKey(endDateKey) ?? getTodayDateKey(), data) ??
    null;

  return {
    scenario,
    data: {
      ...data,
      dailySnapshots: {},
      dailyNeatOverrides: {},
      selectedGoal: scenario.profile?.selectedGoal ?? defaults.selectedGoal,
    },
    affectedDates,
    stats,
    phaseSpec,
  };
};
