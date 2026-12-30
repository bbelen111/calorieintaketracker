import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readHealthHistory as readHistory } from './healthHistory.ts';
import { MAX_WORKOUTS_PER_IMPORT } from './workoutHistory.ts';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import {
  CapacitorMock,
  HealthMock,
  HealthNutritionMock,
  WorkoutDetailsMock,
} from '../tests/mocks/capacitor.ts';
import type { UserData } from '../types/userData.ts';

type ReadOptions = Parameters<typeof readHistory>[0];

const { userData: USER_DATA, cardioTypes } =
  useEnergyMapStore.getInitialState();

const readHealthHistory = (
  options: Omit<ReadOptions, 'userData' | 'cardioTypes'>,
  userData: Partial<UserData> = {}
) =>
  readHistory({
    userData: { ...USER_DATA, ...userData },
    cardioTypes,
    ...options,
  });

const NOW = new Date(2026, 5, 30, 15, 0);

const useDevice = (platform: 'android' | 'ios') => {
  CapacitorMock.isNativePlatform.mockReturnValue(true);
  CapacitorMock.getPlatform.mockReturnValue(platform);
};

const sample = (value: number, startDate: Date, sourceId = 'com.scale') => ({
  value,
  startDate: startDate.toISOString(),
  endDate: startDate.toISOString(),
  sourceId,
});

describe('readHealthHistory', () => {
  beforeEach(() => {
    useDevice('android');
    HealthMock.requestAuthorization.mockReset().mockResolvedValue({
      readAuthorized: ['weight', 'bodyFat'],
      historyAccessAvailable: true,
      historyAccessAuthorized: true,
    });
    HealthMock.readSamples.mockReset().mockResolvedValue({ samples: [] });
    HealthMock.queryAggregated.mockReset().mockResolvedValue({ samples: [] });
    HealthMock.queryWorkouts.mockReset().mockResolvedValue({ workouts: [] });
    WorkoutDetailsMock.readWorkout.mockReset().mockResolvedValue({});
    HealthNutritionMock.readNutrition
      .mockReset()
      .mockResolvedValue({ records: [] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('asks only for the ticked kinds, and for older data only past 30 days', async () => {
    await readHealthHistory({ kinds: ['weight'], days: 30, now: NOW });
    expect(HealthMock.requestAuthorization).toHaveBeenLastCalledWith({
      read: ['weight'],
    });

    await readHealthHistory({ kinds: ['weight'], days: 90, now: NOW });
    expect(HealthMock.requestAuthorization).toHaveBeenLastCalledWith({
      read: ['weight'],
      requestHistoryAccess: true,
    });
  });

  it('reads whole local days, without a sample limit', async () => {
    await readHealthHistory({ kinds: ['weight'], days: 30, now: NOW });

    expect(HealthMock.readSamples).toHaveBeenCalledTimes(1);
    expect(HealthMock.readSamples).toHaveBeenCalledWith(
      expect.objectContaining({
        dataType: 'weight',
        startDate: new Date(2026, 5, 1).toISOString(),
        endDate: NOW.toISOString(),
        limit: 0,
      })
    );
  });

  it('files a reading under the local day it was taken', async () => {
    const lateEvening = new Date(2026, 5, 10, 23, 45);
    HealthMock.readSamples.mockResolvedValue({
      samples: [sample(81.36, lateEvening)],
    });

    const { candidates } = await readHealthHistory({
      kinds: ['weight'],
      days: null,
      now: NOW,
    });

    expect(candidates).toEqual({
      sourceLabel: 'Health Connect',
      weight: [
        {
          date: '2026-06-10',
          value: 81.36,
          timeMs: lateEvening.getTime(),
          source: 'com.scale',
        },
      ],
    });
  });

  it.each([
    ['android', 22.5],
    ['ios', 0.225],
  ] as const)(
    'reads body fat as a percentage on %s',
    async (platform, value) => {
      useDevice(platform);
      HealthMock.readSamples.mockResolvedValue({
        samples: [sample(value, NOW)],
      });

      const { candidates } = await readHealthHistory({
        kinds: ['bodyFat'],
        days: 90,
        now: NOW,
      });

      expect(candidates.bodyFat?.[0]?.value).toBeCloseTo(22.5, 6);
    }
  );

  describe('food', () => {
    const readFood = () =>
      readHealthHistory({ kinds: ['food'], days: 30, now: NOW });

    beforeEach(() => {
      HealthMock.requestAuthorization.mockResolvedValue({
        readAuthorized: ['dietaryEnergyConsumed'],
      });
    });

    it('keeps names, meals and nutrients; what is missing stays unknown', async () => {
      const lunch = new Date(2026, 5, 10, 12, 30);
      HealthNutritionMock.readNutrition.mockResolvedValue({
        records: [
          {
            source: 'com.food',
            sourceName: 'Food App',
            startMs: lunch.getTime(),
            name: 'Rice',
            meal: 'lunch',
            calories: 260.4,
            protein: 5,
            carbs: 56,
            fats: 1,
            sodium: 0,
          },
        ],
      });

      const { candidates, failed } = await readFood();

      expect(HealthNutritionMock.readNutrition).toHaveBeenCalledWith({
        startMs: new Date(2026, 5, 1).getTime(),
        endMs: NOW.getTime(),
      });
      expect(failed).toEqual([]);
      expect(candidates.food).toEqual([
        {
          date: '2026-06-10',
          mealType: 'lunch',
          app: 'Food App',
          name: 'Rice',
          grams: null,
          calories: 260.4,
          protein: 5,
          carbs: 56,
          fats: 1,
          fiber: null,
          sodium: 0,
          saturatedFats: null,
          sugars: null,
        },
      ]);
    });

    it('names an unnamed record after its meal, or else its time', async () => {
      const at = (hour: number, fields = {}) => ({
        sourceName: 'Food App',
        startMs: new Date(2026, 5, 10, hour, 5).getTime(),
        calories: 100,
        ...fields,
      });
      HealthNutritionMock.readNutrition.mockResolvedValue({
        records: [at(8, { meal: 'Breakfast' }), at(16, { meal: 'snack' })],
      });

      const { candidates } = await readFood();

      expect(
        candidates.food?.map(({ name, mealType }) => [name, mealType])
      ).toEqual([
        ['Breakfast (Food App)', 'breakfast'],
        ['Food 16:05 (Food App)', 'other'],
      ]);
    });

    it('skips water and vitamins, but keeps food without calories to report it', async () => {
      const startMs = NOW.getTime() - 1000;
      HealthNutritionMock.readNutrition.mockResolvedValue({
        records: [
          { startMs, name: 'Vitamin C', calories: 0 },
          { startMs, name: 'Coffee', sodium: 5 },
          { startMs, name: 'Shake', protein: 20 },
          'broken',
        ],
      });

      const { candidates } = await readFood();

      expect(candidates.food).toHaveLength(1);
      expect(candidates.food?.[0]).toMatchObject({
        name: 'Shake',
        calories: Number.NaN,
      });
    });

    it('reports a failed read instead of an empty diary', async () => {
      HealthNutritionMock.readNutrition.mockRejectedValue(new Error('quota'));
      expect((await readFood()).failed).toEqual(['food']);
    });
  });

  it('reads what is allowed and names what was refused', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['weight'],
      historyAccessAvailable: true,
      historyAccessAuthorized: false,
    });

    const result = await readHealthHistory({
      kinds: ['weight', 'bodyFat'],
      days: 365,
      now: NOW,
    });

    expect(result).toMatchObject({
      refused: ['bodyFat'],
      failed: [],
      history: 'refused',
    });
    expect(HealthMock.readSamples).toHaveBeenCalledTimes(1);
  });

  it('tells an old Health Connect from a refusal, and iOS has no cap', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['weight'],
      historyAccessAvailable: false,
      historyAccessAuthorized: false,
    });
    const options = { kinds: ['weight'], days: 365, now: NOW } as const;
    expect((await readHealthHistory(options)).history).toBe('unsupported');

    useDevice('ios');
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['weight'],
    });
    expect((await readHealthHistory(options)).history).toBe('full');
  });

  it('keeps the readings of one kind when the other fails', async () => {
    HealthMock.readSamples.mockImplementation(async (options) => {
      if (options?.dataType === 'bodyFat') {
        throw new Error('rate limited');
      }
      return { samples: [sample(80, NOW)] };
    });

    const { candidates, failed } = await readHealthHistory({
      kinds: ['weight', 'bodyFat'],
      days: 30,
      now: NOW,
    });

    expect(failed).toEqual(['bodyFat']);
    expect(candidates.weight).toHaveLength(1);
    expect(candidates.bodyFat).toEqual([]);
  });

  it('totals steps per local day from the store aggregate', async () => {
    const june10 = new Date(2026, 5, 10);
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['steps', 'distance'],
    });
    HealthMock.queryAggregated.mockImplementation(async (options) => ({
      samples: [
        {
          startDate: june10.toISOString(),
          endDate: NOW.toISOString(),
          value: options?.dataType === 'steps' ? 8421 : 6100,
        },
      ],
    }));

    const { candidates } = await readHealthHistory({
      kinds: ['steps'],
      days: 30,
      now: NOW,
    });

    expect(candidates.steps).toEqual([
      {
        date: '2026-06-10',
        steps: 8421,
        distanceMeters: 6100,
        flightsClimbed: null,
      },
    ]);
    // Floors were refused, so they are not read at all.
    expect(HealthMock.readSamples).not.toHaveBeenCalled();
  });

  it('starts "all" at the first record instead of reading empty years', async () => {
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['steps'],
      historyAccessAuthorized: true,
    });
    HealthMock.readSamples.mockResolvedValue({
      samples: [sample(10, new Date(2026, 4, 20))],
    });

    await readHealthHistory({ kinds: ['steps'], days: null, now: NOW });

    const starts = HealthMock.queryAggregated.mock.calls.map(
      ([options]) => options?.startDate
    );
    expect(starts.at(-1)).toBe(new Date(2026, 4, 20).toISOString());
    expect(starts.length).toBeLessThanOrEqual(3);
  });

  it('builds heart-rate days like the live sync does', async () => {
    const day = new Date(2026, 5, 10);
    HealthMock.requestAuthorization.mockResolvedValue({
      readAuthorized: ['heartRate', 'restingHeartRate', 'vo2Max'],
    });
    HealthMock.queryAggregated.mockImplementation(async (options) => ({
      samples:
        options?.bucket === 'day'
          ? [
              {
                startDate: day.toISOString(),
                value: 74,
                values: { average: 74, min: 49, max: 162 },
              },
            ]
          : [],
    }));
    HealthMock.readSamples.mockImplementation(async (options) => ({
      samples:
        options?.dataType === 'restingHeartRate'
          ? [sample(55, day)]
          : [sample(47.5, new Date(2026, 5, 11, 9))],
    }));

    const { candidates, failed } = await readHealthHistory({
      kinds: ['heartRate'],
      days: 30,
      now: NOW,
    });

    expect(failed).toEqual([]);
    expect(candidates.heartRate).toEqual([
      {
        date: '2026-06-10',
        avgHr: 74,
        minHr: 49,
        maxHr: 162,
        wakingAvgHr: null,
        restingHr: 55,
        restingHrMethod: 'device',
      },
      { date: '2026-06-11', vo2Max: 47.5 },
    ]);
  });

  describe('workouts', () => {
    const run = (id: string, day: number, hour = 8) => ({
      platformId: id,
      workoutType: 'running',
      duration: 1800,
      startDate: new Date(2026, 5, day, hour).toISOString(),
      endDate: new Date(2026, 5, day, hour, 30).toISOString(),
      sourceId: 'com.watch',
    });
    const useWorkouts = (workouts: ReturnType<typeof run>[]) =>
      HealthMock.queryWorkouts.mockResolvedValue({ workouts });

    beforeEach(() => {
      HealthMock.requestAuthorization.mockResolvedValue({
        readAuthorized: ['workouts', 'heartRate'],
      });
    });

    it('reads new ones in full without asking for each route', async () => {
      useWorkouts([run('old', 9), run('new', 10)]);
      const onProgress = vi.fn();

      const { candidates } = await readHealthHistory(
        { kinds: ['workouts'], days: 30, now: NOW, onProgress },
        {
          cardioSessions: [
            { ...USER_DATA.cardioSessions[0]!, healthWorkoutId: 'old' },
          ],
        }
      );

      expect(candidates.workouts?.map(({ key }) => key).sort()).toEqual([
        'new',
        'old',
      ]);
      expect(WorkoutDetailsMock.readWorkout.mock.calls).toEqual([
        [{ workoutId: 'new', askForRoute: false }],
      ]);
      expect(onProgress).toHaveBeenLastCalledWith({
        kind: 'workouts',
        done: 0,
        total: 1,
      });
    });

    it('stops at a failed heart-rate read and says so', async () => {
      useWorkouts([run('first', 9), run('second', 10)]);
      HealthMock.readSamples.mockImplementation(async (options) => {
        if (options?.dataType === 'heartRate') {
          throw new Error('Rate limited request quota has been exceeded');
        }
        return { samples: [] };
      });

      const { candidates, failed } = await readHealthHistory({
        kinds: ['workouts'],
        days: 30,
        now: NOW,
      });

      // Not imported as a workout that had no heart rate.
      expect(candidates.workouts).toEqual([]);
      expect(failed).toEqual(['workouts']);
    });

    it('takes the newest ones when there are too many for one import', async () => {
      const hours = Array.from(
        { length: MAX_WORKOUTS_PER_IMPORT + 5 },
        (_, index) => index
      );
      useWorkouts(hours.map((hour) => run(`w${hour}`, 1, hour)));

      const { candidates, hasMoreWorkouts } = await readHealthHistory({
        kinds: ['workouts'],
        days: 30,
        now: NOW,
      });

      expect(hasMoreWorkouts).toBe(true);
      expect(candidates.workouts).toHaveLength(MAX_WORKOUTS_PER_IMPORT);
      expect(candidates.workouts?.[0]?.key).toBe(`w${hours.length - 1}`);
    });

    it('stops reading when it is cancelled', async () => {
      useWorkouts([run('a', 9), run('b', 10), run('c', 11)]);
      const controller = new AbortController();

      await readHealthHistory({
        kinds: ['workouts'],
        days: 30,
        now: NOW,
        signal: controller.signal,
        onProgress: ({ total }) => {
          if (total) controller.abort();
        },
      });

      expect(WorkoutDetailsMock.readWorkout).toHaveBeenCalledTimes(1);
    });
  });
});
