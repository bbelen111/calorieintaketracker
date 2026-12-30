import assert from 'node:assert/strict';
import { makePhase } from '../helpers/phasePlanFixtures.ts';
import test from 'node:test';

import { Preferences } from '@capacitor/preferences';
import {
  getDefaultEnergyMapData,
  loadEnergyMapData,
  saveEnergyMapData,
} from '../../src/utils/data/storage.ts';
import {
  deleteHistoryDocumentsFromDexie,
  loadAllHistoryDocuments,
} from '../../src/utils/data/historyDatabase.ts';
import {
  getTodayDateKey,
  withWindowStorage,
} from '../helpers/capacitorShims.ts';
import { parseJson } from '../helpers/parseJson.ts';
import type { DailyNeatOverride, UserData } from '../../src/types/userData.ts';
import type { WeightEntry } from '../../src/types/measurements.ts';
import type { CardioSession } from '../../src/types/sessions.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type { FoodItem } from '../../src/types/food.ts';

const PROFILE_KEY = 'energyMapData_profile';

const clearDexieHistory = async () => {
  const snapshot = await loadAllHistoryDocuments();
  if (!snapshot.available || snapshot.documents.length === 0) {
    return;
  }

  await deleteHistoryDocumentsFromDexie(
    snapshot.documents
      .map((document) => document?.id)
      .filter((id) => typeof id === 'string')
  );
};

// Suppress console.warn noise from expected Dexie-unavailable warnings
// during tests that call saveEnergyMapData with history payloads.
// The dedicated "warns when Dexie history write is unavailable" test
// captures console.warn itself and is unaffected by this suppression.
let originalConsoleWarn: typeof console.warn;

test.beforeEach(() => {
  originalConsoleWarn = console.warn;
  console.warn = () => {};
});

test.afterEach(() => {
  console.warn = originalConsoleWarn;
});

test('saveEnergyMapData writes profile payload and attempts Dexie history persistence', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      age: 29,
      theme: 'dark',
      weightEntries: [{ date: '2026-03-20', weight: 80.5 }],
    } as UserData;

    await saveEnergyMapData(payload);

    const profileRes = await Preferences.get({ key: PROFILE_KEY });

    assert.ok(profileRes.value, 'Expected profile payload to be persisted');

    const profile = parseJson<Partial<UserData>>(profileRes.value);

    assert.equal(profile.age, 29);
    assert.equal(profile.theme, 'dark');
    assert.equal(profile.weightEntries, undefined);
    assert.equal(profile.cachedFoods, undefined);

    const historySnapshot = await loadAllHistoryDocuments();
    if (historySnapshot.available) {
      assert.equal(
        historySnapshot.hasAnyHistory,
        true,
        'Expected Dexie history to contain persisted documents'
      );
    }
  });
});

test('loadEnergyMapData keeps a valid dismissed goal nudge and sanitizes unknown values', async () => {
  await withWindowStorage(async () => {
    const clearHistory = async () => {
      const snapshot = await loadAllHistoryDocuments();
      if (!snapshot.available || snapshot.documents.length === 0) {
        return;
      }
      await deleteHistoryDocumentsFromDexie(
        snapshot.documents
          .map((document) => document?.id)
          .filter((id) => typeof id === 'string')
      );
    };
    await clearHistory();

    assert.equal(getDefaultEnergyMapData().dismissedGoalNudge, null);

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ dismissedGoalNudge: 'longCut' }),
    });
    assert.equal((await loadEnergyMapData()).dismissedGoalNudge, 'longCut');

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ dismissedGoalNudge: 'not-a-nudge' }),
    });
    assert.equal((await loadEnergyMapData()).dismissedGoalNudge, null);

    // A profile saved before the field existed.
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ age: 30 }),
    });
    assert.equal((await loadEnergyMapData()).dismissedGoalNudge, null);
  });
});

test('loadEnergyMapData normalizes the per-card hint map', async () => {
  await withWindowStorage(async () => {
    await clearDexieHistory();

    assert.deepEqual(getDefaultEnergyMapData().cardHintsSeen, {});

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({
        cardHintsSeen: {
          activitySteps: true,
          insightsWeight: true,
          insightsBodyFat: false,
          unknownCard: true,
        },
      }),
    });
    assert.deepEqual((await loadEnergyMapData()).cardHintsSeen, {
      activitySteps: true,
      insightsWeight: true,
    });

    // Corrupt/legacy values fall back to all hints pending.
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ cardHintsSeen: ['activitySteps'] }),
    });
    assert.deepEqual((await loadEnergyMapData()).cardHintsSeen, {});

    // A profile saved before the field existed.
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ age: 30 }),
    });
    assert.deepEqual((await loadEnergyMapData()).cardHintsSeen, {});
  });
});

test('loadEnergyMapData defaults confirmCalorieTargetSwitch to true and preserves false', async () => {
  await withWindowStorage(async () => {
    await clearDexieHistory();

    assert.equal(getDefaultEnergyMapData().confirmCalorieTargetSwitch, true);

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ confirmCalorieTargetSwitch: false }),
    });
    assert.equal((await loadEnergyMapData()).confirmCalorieTargetSwitch, false);

    // A profile saved before the field existed defaults to true.
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ age: 30 }),
    });
    assert.equal((await loadEnergyMapData()).confirmCalorieTargetSwitch, true);
  });
});

test('loadEnergyMapData returns defaults when storage is empty', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const loaded = await loadEnergyMapData();
    const defaults = getDefaultEnergyMapData();

    assert.equal(loaded.age, defaults.age);
    assert.equal(loaded.height, defaults.height);
    assert.equal(loaded.selectedGoal, defaults.selectedGoal);
    assert.ok(Number.isFinite(loaded.goalChangedAt));
    assert.deepEqual(loaded.weightEntries, defaults.weightEntries);
    assert.deepEqual(loaded.nutritionData, defaults.nutritionData);
  });
});

test('loadEnergyMapData merges profile data and keeps default history when unavailable', async () => {
  await withWindowStorage(async () => {
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ age: 34, theme: 'light', stepGoal: 12000 }),
    });
    await clearDexieHistory();

    const loaded = await loadEnergyMapData();

    assert.equal(loaded.age, 34);
    assert.equal(loaded.theme, 'light');
    assert.equal(loaded.stepGoal, 12000);
    assert.deepEqual(loaded.weightEntries, []);
    assert.deepEqual(loaded.nutritionData, {});
  });
});

test('saveEnergyMapData warns when Dexie history write is unavailable', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const originalWarn = console.warn;
    const warnCalls: unknown[][] = [];
    console.warn = (...args) => {
      warnCalls.push(args);
    };

    try {
      await saveEnergyMapData({
        ...getDefaultEnergyMapData(),
        age: 26,
        weightEntries: [{ date: '2026-03-21', weight: 77.4 }] as WeightEntry[],
      });
    } finally {
      console.warn = originalWarn;
    }

    const historySnapshot = await loadAllHistoryDocuments();
    const failureWarn = warnCalls.find(
      (args) => args[0] === 'One or more storage save operations failed'
    );

    if (historySnapshot.available) {
      assert.equal(
        failureWarn,
        undefined,
        'Did not expect warning when Dexie is available'
      );
    } else {
      assert.ok(
        failureWarn,
        'Expected warning when history persistence is unavailable'
      );
    }

    const profileRes = await Preferences.get({ key: PROFILE_KEY });
    assert.ok(profileRes.value, 'Profile write should still succeed');
  });
});

test('saveEnergyMapData trims and deduplicates cached foods before Dexie persistence', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const cachedFoods = Array.from({ length: 650 }, (_, index) => ({
      id: `food-${index % 420}`,
      name: `Food ${index % 420}`,
      calories: 100 + (index % 50),
      timestamp: 1700000000000 + index,
    })) as unknown as FoodItem[];

    await saveEnergyMapData({
      ...getDefaultEnergyMapData(),
      age: 31,
      cachedFoods,
    });

    const profileRes = await Preferences.get({ key: PROFILE_KEY });

    assert.ok(profileRes.value, 'Expected profile payload to be persisted');

    const profile = parseJson<Partial<UserData>>(profileRes.value);

    assert.equal(
      profile.cachedFoods,
      undefined,
      'cachedFoods should not be persisted in profile payload'
    );

    const historySnapshot = await loadAllHistoryDocuments();
    if (historySnapshot.available) {
      const cachedFoodDocs = historySnapshot.documents.filter((document) =>
        String(document?.id).startsWith('cachedFoods:')
      );

      assert.ok(
        cachedFoodDocs.length <= 500,
        'cachedFoods should be capped to MAX_CACHED_FOODS'
      );

      const ids = cachedFoodDocs
        .map(
          (document) =>
            (document?.payload as { entry?: { id?: string } })?.entry?.id
        )
        .filter(Boolean);
      assert.equal(
        ids.length,
        new Set(ids).size,
        'cachedFoods should be deduplicated by identity'
      );
    }
  });
});

test('save/loadEnergyMapData round-trips phaseLogV2 via sharded history documents', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      phaseLogV2: {
        version: 2,
        phasesById: {
          'phase-1': {
            id: 'phase-1',
            name: 'Mini Cut',
            startDate: '2026-03-01',
            goalType: 'cutting',
            status: 'active',
            createdAt: 1700000000000,
            updatedAt: 1700000000000,
          },
        },
        phaseOrder: ['phase-1'],
        activePhaseId: 'phase-1',
        logsById: {
          'phase-1:2026-03-21': {
            id: 'phase-1:2026-03-21',
            phaseId: 'phase-1',
            date: '2026-03-21',
            links: {
              weightEntryId: '2026-03-21',
              bodyFatEntryId: null,
              nutritionDayKey: '2026-03-21',
              stepEntryId: null,
              trainingSessionIds: [],
            },
            notes: 'Log note',
            metadata: {},
            createdAt: 1700000000000,
            updatedAt: 1700000000000,
          },
        },
        logIdsByPhaseId: {
          'phase-1': ['phase-1:2026-03-21'],
        },
        logIdByPhaseDate: {
          'phase-1': {
            '2026-03-21': 'phase-1:2026-03-21',
          },
        },
      },
    } as unknown as UserData;

    await saveEnergyMapData(payload);

    const historySnapshot = await loadAllHistoryDocuments();
    if (historySnapshot.available) {
      const phaseDocs = historySnapshot.documents.filter((document) =>
        String(document?.id).startsWith('phaseLogV2:')
      );
      assert.ok(
        phaseDocs.length >= 3,
        'Expected phaseLogV2 to be persisted as sharded documents'
      );
    }

    const loaded = await loadEnergyMapData();
    if (historySnapshot.available) {
      assert.equal(loaded.phaseLogV2.activePhaseId, 'phase-1');
      assert.equal(loaded.phaseLogV2.phaseOrder[0], 'phase-1');
      assert.equal(
        loaded.phaseLogV2.logsById['phase-1:2026-03-21'].notes,
        'Log note'
      );
    } else {
      assert.equal(
        loaded.phaseLogV2.activePhaseId,
        null,
        'Expected default phase state when Dexie is unavailable'
      );
    }
  });
});

test('save/loadEnergyMapData round-trips phases in their order', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();
    const phasePlans = [
      makePhase({ id: 'phase-b' }),
      makePhase({ id: 'phase-a', startDate: null }),
    ];
    const settingsBeforePhase = {
      goal: 'bulking' as const,
      macroLocks: { protein: 150, carbs: null, fats: null },
    };

    await saveEnergyMapData({
      ...getDefaultEnergyMapData(),
      phasePlans,
      settingsBeforePhase,
    });

    const { available } = await loadAllHistoryDocuments();
    const loaded = await loadEnergyMapData();
    assert.deepEqual(loaded.phasePlans, available ? phasePlans : []);
    assert.deepEqual(loaded.settingsBeforePhase, settingsBeforePhase);
  });
});

test('loadEnergyMapData normalizes cardio session overlap toggle defaults for existing payloads', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    await saveEnergyMapData({
      ...getDefaultEnergyMapData(),
      cardioSessions: [
        {
          id: 1,
          date: getTodayDateKey(),
          type: 'treadmill_walk',
          duration: 30,
          intensity: 'moderate',
          effortType: 'intensity',
        },
        {
          id: 2,
          date: getTodayDateKey(),
          type: 'bike_stationary',
          duration: 30,
          intensity: 'moderate',
          effortType: 'intensity',
        },
      ] as unknown as CardioSession[],
    });

    const historySnapshot = await loadAllHistoryDocuments();
    const loaded = await loadEnergyMapData();

    if (historySnapshot.available) {
      const walk = loaded.cardioSessions.find((session) => session.id === '1');
      const bike = loaded.cardioSessions.find((session) => session.id === '2');

      assert.equal(walk?.stepOverlapEnabled, true);
      assert.equal(bike?.stepOverlapEnabled, false);
    } else {
      assert.deepEqual(loaded.cardioSessions, []);
    }
  });
});
test('loadEnergyMapData normalizes dailyNeatOverrides multipliers and drops invalid dates', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    await saveEnergyMapData({
      ...getDefaultEnergyMapData(),
      dailyNeatOverrides: {
        [getTodayDateKey()]: {
          multiplier: '1.9',
          presetKey: 'active',
          label: 'Highly Active',
        },
        'invalid-date': {
          multiplier: 0.3,
        },
      } as unknown as Record<DateKey, DailyNeatOverride>,
    });

    const loaded = await loadEnergyMapData();
    const todayOverride = loaded.dailyNeatOverrides[getTodayDateKey()];

    // Values clamp, keys normalize, invalid keys are dropped.
    if (todayOverride) {
      assert.equal(todayOverride.multiplier, 1);
      assert.equal(todayOverride.presetKey, 'active');
    }
    assert.equal(
      Object.prototype.hasOwnProperty.call(
        loaded.dailyNeatOverrides,
        'invalid-date'
      ),
      false
    );
  });
});

test('save/loadEnergyMapData round-trips trainingSessions via sharded history documents', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      trainingSessions: [
        {
          id: 'train-1',
          date: getTodayDateKey(),
          type: 'trainingtype_1',
          duration: 90,
          effortType: 'intensity',
          intensity: 'moderate',
        },
      ],
    } as unknown as UserData;

    await saveEnergyMapData(payload);

    const historySnapshot = await loadAllHistoryDocuments();
    if (historySnapshot.available) {
      const trainingDocs = historySnapshot.documents.filter((document) =>
        String(document?.id).startsWith('trainingSessions:')
      );
      assert.ok(trainingDocs.length >= 1);
    }

    const loaded = await loadEnergyMapData();
    if (historySnapshot.available) {
      assert.equal(loaded.trainingSessions.length, 1);
      assert.equal(loaded.trainingSessions[0].type, 'trainingtype_1');
      // Saved before `activeDurationSeconds` existed (minutes).
      assert.equal(loaded.trainingSessions[0].activeDurationSeconds, 5400);
      assert.equal('duration' in loaded.trainingSessions[0], false);
    }
  });
});

test('load keeps recorded pauses and upgrades sessions saved in minutes', async () => {
  await withWindowStorage(async () => {
    const date = getTodayDateKey();
    const startedAt = new Date(`${date}T07:00:00`).getTime() + 12_000;
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({
        ...getDefaultEnergyMapData(),
        cardioSessions: [
          {
            id: 'crd_1',
            date,
            type: 'treadmill_walk',
            startTime: '07:00',
            startedAt,
            endedAt: startedAt + 2_100_000,
            activeDurationSeconds: 1800,
            pausedSeconds: 300,
          },
        ],
        trainingSessions: [
          { id: 7, date, type: 'trainingtype_1', duration: 90 },
        ],
        cardioFavourites: [{ id: 1, type: 'treadmill_walk', duration: 40 }],
        trainingFavourites: [{ id: 2, type: 'trainingtype_1', duration: 75 }],
      }),
    });

    const loaded = await loadEnergyMapData();
    assert.equal(loaded.cardioSessions[0].startedAt, startedAt);
    assert.equal(loaded.cardioSessions[0].endedAt, startedAt + 2_100_000);
    assert.equal(loaded.cardioSessions[0].elapsedDurationSeconds, 2100);
    assert.equal(loaded.trainingSessions[0].activeDurationSeconds, 5400);
    assert.equal(loaded.cardioFavourites[0].activeDurationSeconds, 2400);
    assert.equal(loaded.trainingFavourites[0].activeDurationSeconds, 4500);
  });
});

test('save/loadEnergyMapData round-trips dailySnapshots via sharded history documents', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      dailySnapshots: {
        '2026-03-20': {
          date: '2026-03-20',
          tdee: 3012,
          intake: 2200,
          deficit: 812,
          stepCount: 9876,
          isTrainingDay: true,
          bmr: 1720,
          stepCalories: 220,
          trainingBurn: 500,
          cardioBurn: 180,
          tef: 145,
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
        },
      },
    };

    await saveEnergyMapData(payload);

    const historySnapshot = await loadAllHistoryDocuments();
    if (historySnapshot.available) {
      const snapshotDocs = historySnapshot.documents.filter((document) =>
        String(document?.id).startsWith('dailySnapshots:')
      );
      assert.ok(snapshotDocs.length >= 1);
    }

    const loaded = await loadEnergyMapData();
    if (historySnapshot.available) {
      assert.equal(loaded.dailySnapshots['2026-03-20' as DateKey]?.tdee, 3012);
      assert.equal(
        loaded.dailySnapshots['2026-03-20' as DateKey]?.deficit,
        812
      );
    } else {
      assert.deepEqual(loaded.dailySnapshots, {});
    }
  });
});
test('save/loadEnergyMapData round-trips dailyNeatOverrides via sharded history documents', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      dailyNeatOverrides: {
        '2026-03-20': {
          multiplier: 0.35,
          presetKey: 'active',
          label: 'Highly Active',
          updatedAt: 1700000000000,
        },
      },
    };

    await saveEnergyMapData(payload);

    const historySnapshot = await loadAllHistoryDocuments();
    if (historySnapshot.available) {
      const overrideDocs = historySnapshot.documents.filter((document) =>
        String(document?.id).startsWith('dailyNeatOverrides:')
      );
      assert.ok(overrideDocs.length >= 1);
    }

    const loaded = await loadEnergyMapData();
    if (historySnapshot.available) {
      assert.equal(
        loaded.dailyNeatOverrides['2026-03-20' as DateKey]?.multiplier,
        0.35
      );
      assert.equal(
        loaded.dailyNeatOverrides['2026-03-20' as DateKey]?.presetKey,
        'active'
      );
    } else {
      assert.deepEqual(loaded.dailyNeatOverrides, {});
    }
  });
});

test('saveEnergyMapData skips redundant Preferences writes for unchanged payloads', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const originalSet = Preferences.set.bind(Preferences);
    const setCalls = [];

    Preferences.set = async (args) => {
      setCalls.push(args?.key);
      return originalSet(args);
    };

    try {
      const payload = {
        ...getDefaultEnergyMapData(),
        age: 52,
        weightEntries: [{ date: '2026-03-22', weight: 79.2 }],
      } as UserData;

      await saveEnergyMapData(payload);
      const firstSaveCallCount = setCalls.length;

      await saveEnergyMapData(payload);

      assert.equal(
        setCalls.length,
        firstSaveCallCount,
        'Second save with unchanged payload should not trigger additional Preferences writes'
      );
    } finally {
      Preferences.set = originalSet;
    }
  });
});

test('save/loadEnergyMapData persists selectedGoal and goalChangedAt in profile scope', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      selectedGoal: 'cutting',
      goalChangedAt: 1700000000000,
      weightEntries: [{ date: '2026-03-22', weight: 79.2 }],
    } as UserData;

    await saveEnergyMapData(payload);

    const loaded = await loadEnergyMapData();
    assert.equal(loaded.selectedGoal, 'cutting');
    assert.equal(loaded.goalChangedAt, 1700000000000);
  });
});

test('save/loadEnergyMapData persists pinnedCalorieTargets and pinnedCardioTypes in profile scope', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      pinnedCalorieTargets: ['step_range:12k', 'live_steps'],
      pinnedCardioTypes: ['treadmill_walk', 'custom_cardio_demo'],
      weightEntries: [{ date: '2026-03-22', weight: 79.2 }],
    } as UserData;

    await saveEnergyMapData(payload);

    const loaded = await loadEnergyMapData();
    assert.deepEqual(loaded.pinnedCalorieTargets, [
      'step_range:12k',
      'live_steps',
    ]);
    assert.deepEqual(loaded.pinnedCardioTypes, [
      'treadmill_walk',
      'custom_cardio_demo',
    ]);
  });
});

test('save/loadEnergyMapData persists calorieTargetSelection in profile scope and repairs invalid payloads', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      calorieTargetSelection: {
        type: 'average_steps',
        stepRange: '16k',
        averageWindow: '30d',
      },
    } as UserData;

    await saveEnergyMapData(payload);

    const loaded = await loadEnergyMapData();
    assert.deepEqual(loaded.calorieTargetSelection, {
      type: 'average_steps',
      stepRange: '16k',
      averageWindow: '30d',
    });

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({
        ...payload,
        calorieTargetSelection: {
          type: 'bogus',
          stepRange: '',
          averageWindow: '99d',
        },
      }),
    });

    const repaired = await loadEnergyMapData();
    assert.deepEqual(repaired.calorieTargetSelection, {
      type: 'live_steps',
      stepRange: '12k',
      averageWindow: '7d',
    });
  });
});

test('save/loadEnergyMapData persists adaptive thermogenesis profile fields', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      adaptiveThermogenesisEnabled: true,
      adaptiveThermogenesisSmartMode: true,
      adaptiveThermogenesisSmoothingEnabled: true,
      adaptiveThermogenesisSmoothingMethod: 'sma',
      adaptiveThermogenesisSmoothingWindowDays: 9,
      weightEntries: [{ date: '2026-03-22', weight: 79.2 }],
    } as UserData;

    await saveEnergyMapData(payload);

    const loaded = await loadEnergyMapData();
    assert.equal(loaded.adaptiveThermogenesisEnabled, true);
    assert.equal(loaded.adaptiveThermogenesisSmartMode, true);
    assert.equal(loaded.adaptiveThermogenesisSmoothingEnabled, true);
    assert.equal(loaded.adaptiveThermogenesisSmoothingMethod, 'sma');
    assert.equal(loaded.adaptiveThermogenesisSmoothingWindowDays, 9);
  });
});

test('save/loadEnergyMapData persists foodSearchDefaultEntry in profile scope', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    const payload = {
      ...getDefaultEnergyMapData(),
      foodSearchDefaultEntry: 'barcode',
      weightEntries: [{ date: '2026-03-22', weight: 79.2 }],
    } as UserData;

    await saveEnergyMapData(payload);

    const loaded = await loadEnergyMapData();
    assert.equal(loaded.foodSearchDefaultEntry, 'barcode');

    await saveEnergyMapData({ ...loaded, foodSearchDefaultEntry: 'recents' });
    const reloaded = await loadEnergyMapData();
    assert.equal(reloaded.foodSearchDefaultEntry, 'recents');
  });
});

test('loading gives repeated food entry ids on one day their own ids', async () => {
  await withWindowStorage(async () => {
    await clearDexieHistory();
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({
        nutritionData: {
          '2026-03-20': {
            lunch: [
              { id: 1, name: 'Rice', grams: 200 },
              { id: 1, name: 'Chicken', grams: 150 },
            ],
          },
          '2026-03-21': { lunch: [{ id: 1, name: 'Oats', grams: 60 }] },
        },
      }),
    });

    const loaded = await loadEnergyMapData();

    assert.deepEqual(
      loaded.nutritionData['2026-03-20' as DateKey].lunch.map(
        (entry) => entry.id
      ),
      [1, 2]
    );
    // Ids only have to be unique within a day.
    assert.equal(loaded.nutritionData['2026-03-21' as DateKey].lunch[0].id, 1);
  });
});

test('heart rate tracking defaults on and an off switch survives a reload', async () => {
  assert.equal(getDefaultEnergyMapData().heartRateTrackingEnabled, true);

  await withWindowStorage(async () => {
    await clearDexieHistory();
    // A profile saved before the switch existed
    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ age: 29 }),
    });
    assert.equal((await loadEnergyMapData()).heartRateTrackingEnabled, true);

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({ heartRateTrackingEnabled: false }),
    });
    assert.equal((await loadEnergyMapData()).heartRateTrackingEnabled, false);
  });
});

test('calorieTargetSelection defaults to live_steps, legacy injectCalorieTargetStepsToTdee is dropped on load, and snapshot stepSource normalizes cleanly', async () => {
  const defaults = getDefaultEnergyMapData();
  assert.equal(defaults.calorieTargetSelection.type, 'live_steps');
  assert.equal('injectCalorieTargetStepsToTdee' in defaults, false);

  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({
        injectCalorieTargetStepsToTdee: true,
        calorieTargetSelection: {
          type: 'step_range',
          stepRange: '14k',
          averageWindow: '7d',
        },
        dailySnapshots: {
          '2026-12-08': {
            date: '2026-12-08',
            tdee: 2400,
            intake: 2000,
            stepCount: 8000,
          },
          '2026-12-09': {
            date: '2026-12-09',
            tdee: 2550,
            intake: 2000,
            stepCount: 12000,
            stepSource: 'calorie_target',
            stepSourceLabel: '12k steps',
          },
        },
      }),
    });

    const loaded = await loadEnergyMapData();
    assert.equal('injectCalorieTargetStepsToTdee' in loaded, false);
    assert.deepEqual(loaded.calorieTargetSelection, {
      type: 'step_range',
      stepRange: '14k',
      averageWindow: '7d',
    });
    assert.equal(
      loaded.dailySnapshots['2026-12-08' as DateKey].stepSource,
      'tracked'
    );
    assert.equal(
      loaded.dailySnapshots['2026-12-08' as DateKey].stepSourceLabel,
      null
    );
    assert.equal(
      loaded.dailySnapshots['2026-12-09' as DateKey].stepSource,
      'calorie_target'
    );
    assert.equal(
      loaded.dailySnapshots['2026-12-09' as DateKey].stepSourceLabel,
      '12k steps'
    );
  });
});

test('loadEnergyMapData keeps saved macro targets and reads older days as unknown', async () => {
  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({
        dailySnapshots: {
          '2026-12-08': { date: '2026-12-08', tdee: 2400, intake: 2000 },
          '2026-12-09': {
            date: '2026-12-09',
            tdee: 2550,
            intake: 2000,
            macroSplit: { protein: 0.25, carbs: 0.5, fats: 0.25 },
            macroLocks: { protein: 150, carbs: null, fats: null },
            macroTargets: { protein: 150, carbs: 270, fats: 60 },
          },
        },
      }),
    });

    const { dailySnapshots } = await loadEnergyMapData();
    const legacy = dailySnapshots['2026-12-08' as DateKey];
    assert.equal(legacy.macroSplit, null);
    assert.equal(legacy.macroLocks, null);
    assert.equal(legacy.macroTargets, null);
    const saved = dailySnapshots['2026-12-09' as DateKey];
    assert.deepEqual(saved.macroSplit, {
      protein: 0.25,
      carbs: 0.5,
      fats: 0.25,
    });
    assert.equal(saved.macroLocks!.protein, 150);
    assert.deepEqual(saved.macroTargets, {
      protein: 150,
      carbs: 270,
      fats: 60,
    });
  });
});

test('customTdeeModifier fields default, clamp, persist in profile, and normalize on snapshots', async () => {
  const defaults = getDefaultEnergyMapData();
  assert.equal(defaults.customTdeeModifierEnabled, false);
  assert.equal(defaults.customTdeeModifierPercent, 0);

  await withWindowStorage(async () => {
    await Preferences.remove({ key: PROFILE_KEY });
    await clearDexieHistory();

    await saveEnergyMapData({
      ...defaults,
      customTdeeModifierEnabled: true,
      customTdeeModifierPercent: 99,
    });

    const loaded = await loadEnergyMapData();
    assert.equal(loaded.customTdeeModifierEnabled, true);
    assert.equal(loaded.customTdeeModifierPercent, 25);

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({
        customTdeeModifierEnabled: true,
        customTdeeModifierPercent: -40,
        dailySnapshots: {
          '2026-12-08': {
            date: '2026-12-08',
            tdee: 2400,
          },
          '2026-12-09': {
            date: '2026-12-09',
            tdee: 2750,
            customTdeeModifierPercent: 10,
            customTdeeModifierCalories: 250.4,
          },
        },
      }),
    });

    const clamped = await loadEnergyMapData();
    assert.equal(clamped.customTdeeModifierPercent, -25);
    assert.equal(
      clamped.dailySnapshots['2026-12-08' as DateKey].customTdeeModifierPercent,
      0
    );
    assert.equal(
      clamped.dailySnapshots['2026-12-08' as DateKey]
        .customTdeeModifierCalories,
      0
    );
    assert.equal(
      clamped.dailySnapshots['2026-12-09' as DateKey].customTdeeModifierPercent,
      10
    );
    assert.equal(
      clamped.dailySnapshots['2026-12-09' as DateKey]
        .customTdeeModifierCalories,
      250
    );
  });
});

test('loadEnergyMapData defaults and normalizes homeSectionOrder', async () => {
  await withWindowStorage(async () => {
    await clearDexieHistory();

    assert.deepEqual(getDefaultEnergyMapData().homeSectionOrder, [
      'progress',
      'quickStart',
      'calorieMap',
    ]);

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({
        homeSectionOrder: ['calorieMap', 'quickStart', 'progress'],
      }),
    });
    assert.deepEqual((await loadEnergyMapData()).homeSectionOrder, [
      'calorieMap',
      'quickStart',
      'progress',
    ]);

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({
        homeSectionOrder: ['quickStart', 'made-up', 'quickStart'],
      }),
    });
    assert.deepEqual((await loadEnergyMapData()).homeSectionOrder, [
      'quickStart',
      'progress',
      'calorieMap',
    ]);

    await Preferences.set({
      key: PROFILE_KEY,
      value: JSON.stringify({}),
    });
    assert.deepEqual((await loadEnergyMapData()).homeSectionOrder, [
      'progress',
      'quickStart',
      'calorieMap',
    ]);
  });
});
