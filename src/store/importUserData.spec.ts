import { beforeEach, describe, expect, it, vi } from 'vitest';

const { table, failures } = vi.hoisted(() => ({
  table: new Map(),
  failures: { saveDocuments: false },
}));

// An in-memory stand-in for the Dexie history table: the Node-style IndexedDB
// the real adapter needs does not exist under jsdom. The adapter's public
// surface is all `saveEnergyMapData` ever touches.
vi.mock('../utils/data/historyDatabase.ts', () => ({
  SESSION_DETAILS_TABLE: 'sessionDetails',
  IMPORT_BATCHES_TABLE: 'importBatches',
  getDatabase: () => null,
  loadAllHistoryDocuments: vi.fn(async () => ({
    available: true,
    hasAnyHistory: table.size > 0,
    documents: Array.from(table, ([id, payload]) => ({ id, payload })),
  })),
  loadHistoryDocumentsByIds: vi.fn(async () => ({
    available: true,
    hasAnyHistory: false,
    documents: [],
  })),
  saveHistoryToDexie: vi.fn(async (data) => {
    Object.entries(data).forEach(([id, payload]) => table.set(id, payload));
    return true;
  }),
  saveHistoryDocumentsToDexie: vi.fn(async (documents: HistoryDocument[]) => {
    if (failures.saveDocuments) {
      return false;
    }
    documents.forEach(({ id, payload }) => table.set(id, payload));
    return true;
  }),
  deleteHistoryDocumentsFromDexie: vi.fn(async (ids: string[]) => {
    ids.forEach((id) => table.delete(id));
    return true;
  }),
}));

import { useEnergyMapStore } from './useEnergyMapStore.ts';
import {
  getDefaultEnergyMapData,
  loadEnergyMapData,
  resetPersistenceTracking,
} from '../utils/data/storage.ts';
import type { HistoryDocument } from '../utils/data/historyDatabase.ts';
import type { DateKey, SurplusKcal } from '../types/primitives.ts';

const INITIAL_STORE = useEnergyMapStore.getInitialState();
const get = () => useEnergyMapStore.getState();

const meal = (id: string, calories: number) => ({
  id,
  foodId: id,
  name: id,
  grams: 100,
  calories,
  protein: 10,
  carbs: 10,
  fats: 5,
  timestamp: 1_700_000_000_000,
});

const nutritionFor = (days: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(days).map(([date, calories]) => [
      date,
      { lunch: [meal(`meal-${date}`, calories)] },
    ])
  );

const seedCurrent = (overrides = {}) => {
  useEnergyMapStore.setState({
    userData: { ...getDefaultEnergyMapData(), ...overrides },
  });
};

describe('importUserData', () => {
  beforeEach(() => {
    table.clear();
    failures.saveDocuments = false;
    resetPersistenceTracking();
    useEnergyMapStore.setState(INITIAL_STORE, true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('replaces memory and disk, deleting history the file does not contain', async () => {
    seedCurrent({
      nutritionData: nutritionFor({ '2026-03-01': 500, '2026-03-02': 600 }),
      weightEntries: [{ date: '2026-03-01', weight: 80 }],
    });

    const applied = await get().importUserData({
      ...getDefaultEnergyMapData(),
      age: 41,
      nutritionData: nutritionFor({ '2026-03-02': 900, '2026-03-03': 700 }),
      weightEntries: [{ date: '2026-03-03' as DateKey, weight: 77 }],
    });

    expect(applied).toBe(true);

    // Memory
    expect(get().userData.age).toBe(41);
    expect(Object.keys(get().userData.nutritionData).sort()).toEqual([
      '2026-03-02',
      '2026-03-03',
    ]);
    expect(get().userData.weightEntries.map((entry) => entry.date)).toEqual([
      '2026-03-03',
    ]);

    // Disk: the day only the OLD data had is gone, the new days are written.
    expect(table.has('nutritionData:2026-03-01')).toBe(false);
    expect(table.has('nutritionData:2026-03-02')).toBe(true);
    expect(table.has('nutritionData:2026-03-03')).toBe(true);
    expect(table.has('weightEntries:2026-03-01')).toBe(false);
    expect(table.has('weightEntries:2026-03-03')).toBe(true);
  });

  it('keeps this device’s own sensor and sync opt-in', async () => {
    seedCurrent({
      heartRateSensor: { deviceId: 'strap-here', name: 'Strap (this phone)' },
      heartRateSyncEnabled: true,
    });

    await get().importUserData({
      ...getDefaultEnergyMapData(),
      heartRateSensor: { deviceId: 'strap-there', name: 'Other phone strap' },
      heartRateSyncEnabled: false,
      age: 33,
    });

    expect(get().userData.age).toBe(33);
    expect(get().userData.heartRateSensor).toEqual({
      deviceId: 'strap-here',
      name: 'Strap (this phone)',
    });
    expect(get().userData.heartRateSyncEnabled).toBe(true);
  });

  it('leaves memory exactly as it was when the write fails', async () => {
    seedCurrent({ age: 29 });
    const before = get().userData;
    failures.saveDocuments = true;

    const applied = await get().importUserData({
      ...getDefaultEnergyMapData(),
      age: 55,
      weightEntries: [{ date: '2026-03-03' as DateKey, weight: 77 }],
    });

    expect(applied).toBe(false);
    expect(get().userData).toBe(before);
    expect(get().userData.age).toBe(29);
  });

  it('drops the phases of the old system without touching the goal', async () => {
    seedCurrent();

    await get().importUserData({
      ...getDefaultEnergyMapData(),
      selectedGoal: 'bulking',
      phaseGoalCalorieDelta: 692 as SurplusKcal,
      phaseGoalCalorieDeltaSourcePhaseId: 42,
      phaseLogV2: { activePhaseId: 42, phasesById: { 42: { id: 42 } } },
    });

    const { userData, goalDailyBalanceTarget } = get();
    expect(userData.phasePlans).toEqual([]);
    expect(userData).not.toHaveProperty('phaseLogV2');
    expect(userData.selectedGoal).toBe('bulking');
    expect(userData.phaseGoalCalorieDeltaSourcePhaseId).toBeNull();
    expect(goalDailyBalanceTarget).toBe(-300);
  });

  it('deletes the stored phases of the old system on the next load', async () => {
    table.set('phaseLogV2:meta', { activePhaseId: null });
    table.set('phaseLogV2:log%3Aphase-1%3A2026-03-21', { notes: 'Good day' });
    table.set('dayNotes:2026-03-21', { text: 'Long hike', updatedAt: 1 });

    const loaded = await loadEnergyMapData();

    expect(Object.keys(loaded.dayNotes)).toEqual(['2026-03-21']);
    expect([...table.keys()]).toEqual(['dayNotes:2026-03-21']);
  });

  it('seeds today’s snapshot so the header is not empty after an import', async () => {
    seedCurrent();

    await get().importUserData({ ...getDefaultEnergyMapData() });

    const snapshots = Object.keys(get().userData.dailySnapshots ?? {});
    expect(snapshots.length).toBeGreaterThan(0);
  });
});
