import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useEnergyMapStore } from './useEnergyMapStore.ts';
import { formatDateKeyLocal, getTodayDateKey } from '../utils/data/dateKeys.ts';
import { getNutritionTotalsForDate } from '../utils/phases/phases.ts';
import { clampCustomActivityMultiplier } from '../constants/activity/activityPresets.ts';
import { getDefaultEnergyMapData } from '../utils/data/storage.ts';
import { PreferencesMock } from '../tests/mocks/capacitor.ts';
import type { BodyFatEntry, WeightEntry } from '../types/measurements.ts';
import type { DateKey } from '../types/primitives.ts';
import type { CalorieTargetSelection } from '../types/userData.ts';
import type { DailySnapshot } from '../types/snapshots.ts';

/**
 * Store action contracts.
 *
 * These run in the UI tier (Vitest + jsdom) because the store pulls in
 * `@capacitor/preferences` through `utils/data/storage.ts`; the plugin doubles in
 * `src/tests/setup.ts` give it a working web-shaped backend.
 *
 * The store boots with `getDefaultEnergyMapData()` synchronously, so actions can
 * be exercised without `setupEnergyMapStore()`/`initialize()` — no hydration and
 * no 1s save debounce involved.
 */
const INITIAL_STATE = useEnergyMapStore.getState();

const TODAY = getTodayDateKey();

const ENTRY = {
  id: 'entry-1',
  foodId: 'usda_171077',
  name: 'Chicken breast, raw',
  grams: 150,
  calories: 180,
  protein: 33.8,
  carbs: 0,
  fats: 3.9,
  timestamp: 1_700_000_000_000,
};

const get = () => useEnergyMapStore.getState();

beforeEach(() => {
  useEnergyMapStore.setState(INITIAL_STATE);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('store - addFoodEntry', () => {
  it('creates the date/meal bucket on demand', () => {
    get().addFoodEntry(TODAY, 'lunch', ENTRY);

    const { nutritionData } = get().userData;
    expect(nutritionData[TODAY].lunch).toEqual([ENTRY]);
  });

  it('appends to an existing meal without disturbing siblings', () => {
    get().addFoodEntry(TODAY, 'lunch', ENTRY);
    const second = { ...ENTRY, id: 'entry-2', calories: 220 };
    get().addFoodEntry(TODAY, 'lunch', second);
    get().addFoodEntry(TODAY, 'breakfast', { ...ENTRY, id: 'entry-3' });

    const { nutritionData } = get().userData;
    expect(nutritionData[TODAY].lunch).toEqual([ENTRY, second]);
    expect(nutritionData[TODAY].breakfast).toEqual([
      { ...ENTRY, id: 'entry-3' },
    ]);
  });

  it('is reflected by the canonical nutrition totals helper', () => {
    get().addFoodEntry(TODAY, 'lunch', ENTRY);
    get().addFoodEntry(TODAY, 'lunch', { ...ENTRY, id: 'entry-2' });

    const totals = getNutritionTotalsForDate(
      get().userData.nutritionData,
      TODAY
    );
    expect(totals.calories).toBe(360);
    expect(totals.protein).toBeCloseTo(67.6, 5);
  });

  it('ignores calls with missing arguments', () => {
    const before = get().userData;

    get().addFoodEntry(null!, 'lunch', ENTRY);
    get().addFoodEntry(TODAY, null!, ENTRY);
    get().addFoodEntry(TODAY, 'lunch', null!);

    expect(get().userData).toBe(before);
  });

  it('refreshes the daily snapshot for the written date', () => {
    get().addFoodEntry(TODAY, 'lunch', ENTRY);

    const snapshot = get().userData.dailySnapshots[TODAY];
    expect(snapshot).toBeTruthy();
    expect(snapshot.date).toBe(TODAY);
    expect(snapshot.intake).toBe(180);
  });
});

// Logging surfaces number their entries from a counter that restarts every time
// they mount, so the store is what guarantees an id is unique within a day.
describe('store - food entry ids', () => {
  const first = { ...ENTRY, id: 1, name: 'First', calories: 100 };
  const second = { ...ENTRY, id: 1, name: 'Second', calories: 200 };

  const idsFor = (meal: string) =>
    get().userData.nutritionData[TODAY][meal].map((entry) => entry.id);

  it('gives a repeated id a new one', () => {
    get().addFoodEntry(TODAY, 'lunch', first);
    get().addFoodEntry(TODAY, 'lunch', second);

    const [firstId, secondId] = idsFor('lunch');
    expect(firstId).toBe(1);
    expect(secondId).not.toBe(1);
  });

  it('keeps ids unique across the meals of one day', () => {
    get().addFoodEntry(TODAY, 'breakfast', first);
    get().addFoodEntry(TODAY, 'lunch', second);

    expect(idsFor('lunch')[0]).not.toBe(idsFor('breakfast')[0]);
  });

  it('assigns an id to an entry that has none', () => {
    get().addFoodEntry(TODAY, 'lunch', { ...first, id: undefined! });

    expect(idsFor('lunch')[0]).toEqual(expect.any(Number));
  });

  it('deletes only the chosen entry', () => {
    get().addFoodEntry(TODAY, 'lunch', first);
    get().addFoodEntry(TODAY, 'lunch', second);

    get().deleteFoodEntry(TODAY, 'lunch', idsFor('lunch')[1]);

    expect(get().userData.nutritionData[TODAY].lunch).toEqual([first]);
  });

  it('edits only the chosen entry', () => {
    get().addFoodEntry(TODAY, 'lunch', first);
    get().addFoodEntry(TODAY, 'lunch', second);

    get().updateFoodEntry(TODAY, 'lunch', {
      ...second,
      id: idsFor('lunch')[1],
      calories: 250,
    });

    const entries = get().userData.nutritionData[TODAY].lunch;
    expect(entries.map((entry) => entry.calories)).toEqual([100, 250]);
    expect(entries.map((entry) => entry.name)).toEqual(['First', 'Second']);
  });
});

describe('store - updateFoodEntry', () => {
  it('replaces the matching entry only', () => {
    const sibling = { ...ENTRY, id: 'entry-2', calories: 90 };
    get().addFoodEntry(TODAY, 'lunch', ENTRY);
    get().addFoodEntry(TODAY, 'lunch', sibling);

    const updated = { ...ENTRY, grams: 200, calories: 240 };
    get().updateFoodEntry(TODAY, 'lunch', updated);

    const entries = get().userData.nutritionData[TODAY].lunch;
    expect(entries).toEqual([updated, sibling]);
  });

  it('leaves the meal untouched when no entry matches', () => {
    get().addFoodEntry(TODAY, 'lunch', ENTRY);
    const before = get().userData.nutritionData[TODAY].lunch;

    get().updateFoodEntry(TODAY, 'lunch', { ...ENTRY, id: 'nope', grams: 999 });

    expect(get().userData.nutritionData[TODAY].lunch).toEqual(before);
  });

  it('tolerates an unknown meal bucket by creating it empty', () => {
    get().updateFoodEntry(TODAY, 'dinner', ENTRY);

    expect(get().userData.nutritionData[TODAY].dinner).toEqual([]);
  });
});

describe('store - deleteFoodEntry', () => {
  it('removes only the matching entry', () => {
    const sibling = { ...ENTRY, id: 'entry-2' };
    get().addFoodEntry(TODAY, 'lunch', ENTRY);
    get().addFoodEntry(TODAY, 'lunch', sibling);

    get().deleteFoodEntry(TODAY, 'lunch', ENTRY.id);

    expect(get().userData.nutritionData[TODAY].lunch).toEqual([sibling]);
  });

  it('is a no-op for an unknown id', () => {
    get().addFoodEntry(TODAY, 'lunch', ENTRY);

    get().deleteFoodEntry(TODAY, 'lunch', 'missing');

    expect(get().userData.nutritionData[TODAY].lunch).toEqual([ENTRY]);
  });

  it('ignores calls with missing arguments', () => {
    const before = get().userData;

    get().deleteFoodEntry(null!, 'lunch', ENTRY.id);
    get().deleteFoodEntry(TODAY, null!, ENTRY.id);
    get().deleteFoodEntry(TODAY, 'lunch', null!);

    expect(get().userData).toBe(before);
  });

  it('zeroes the day back out through the canonical totals helper', () => {
    get().addFoodEntry(TODAY, 'lunch', ENTRY);
    get().deleteFoodEntry(TODAY, 'lunch', ENTRY.id);

    const totals = getNutritionTotalsForDate(
      get().userData.nutritionData,
      TODAY
    );
    expect(totals.calories).toBe(0);
  });
});

describe('store - deleteWeightEntry', () => {
  it('keeps the final weight entry', () => {
    const entry = { date: '2026-01-01', weight: 74 };
    get().saveWeightEntry(entry);
    const before = get().userData;

    get().deleteWeightEntry(entry.date);

    expect(get().userData).toBe(before);
    expect(get().userData.weightEntries).toEqual([entry]);
  });

  it('deletes an entry when another weight entry remains', () => {
    get().saveWeightEntry({ date: '2026-01-01', weight: 74 });
    get().saveWeightEntry({ date: '2026-01-02', weight: 74.5 });

    get().deleteWeightEntry('2026-01-01');

    expect(get().userData.weightEntries).toEqual([
      { date: '2026-01-02', weight: 74.5 },
    ]);
  });
});

describe('store - deleteBodyFatEntry', () => {
  it('keeps the final body fat entry', () => {
    const entry = { date: '2026-01-01', bodyFat: 18 };
    get().saveBodyFatEntry(entry);
    const before = get().userData;

    get().deleteBodyFatEntry(entry.date);

    expect(get().userData).toBe(before);
    expect(get().userData.bodyFatEntries).toEqual([entry]);
  });

  it('deletes an entry when another body fat entry remains', () => {
    get().saveBodyFatEntry({ date: '2026-01-01', bodyFat: 18 });
    get().saveBodyFatEntry({ date: '2026-01-02', bodyFat: 17.5 });

    get().deleteBodyFatEntry('2026-01-01');

    expect(get().userData.bodyFatEntries).toEqual([
      { date: '2026-01-02', bodyFat: 17.5 },
    ]);
  });
});

describe('store - setSelectedGoal', () => {
  it('stores the goal and change timestamp', () => {
    get().setSelectedGoal('cutting', 1_700_000_000_000);

    expect(get().userData.selectedGoal).toBe('cutting');
    expect(get().userData.goalChangedAt).toBe(1_700_000_000_000);
  });

  it('falls back to now for a non-finite timestamp', () => {
    get().setSelectedGoal('cutting', 'not-a-number' as unknown as number);

    expect(get().userData.selectedGoal).toBe('cutting');
    expect(Number.isFinite(get().userData.goalChangedAt)).toBe(true);
  });

  it('leaves the goal and its timestamp untouched when unchanged', () => {
    const before = get().userData;

    get().setSelectedGoal(before.selectedGoal, 1_700_000_000_000);

    // The goal fields are untouched; today's snapshot may still be refreshed,
    // so this asserts the action's own contract rather than whole-state identity.
    expect(get().userData.selectedGoal).toBe(before.selectedGoal);
    expect(get().userData.goalChangedAt).toBe(before.goalChangedAt);
    expect(get().userData.goalChangedAt).not.toBe(1_700_000_000_000);
  });

  it('stamps today’s snapshot so the new goal feeds the crude AT history', () => {
    get().setSelectedGoal('cutting');

    expect(get().userData.dailySnapshots[TODAY]?.goalAtSnapshot).toBe(
      'cutting'
    );
  });

  it('is refused while an active phase owns the goal delta', () => {
    // The derived lock flag is what HomeScreen consumes; the action must respect
    // it so a locked goal cannot be switched behind the phase's back.
    useEnergyMapStore.setState({ isGoalLockedByActivePhase: true });
    const before = get().userData;

    get().setSelectedGoal('aggressive_bulk');

    expect(get().userData).toBe(before);
  });
});

describe('store - createPhase', () => {
  it('creates a target phase that has only a body fat target', () => {
    const weightEntries = [{ date: '2026-01-01', weight: 80 }] as WeightEntry[];
    const bodyFatEntries = [
      { date: '2026-01-01', bodyFat: 20 },
    ] as BodyFatEntry[];
    useEnergyMapStore.setState({
      weightEntries,
      bodyFatEntries,
      userData: { ...get().userData, weightEntries, bodyFatEntries },
    });

    get().createPhase({
      name: 'Lean out',
      startDate: '2026-01-01' as DateKey,
      endDate: '2026-04-01' as DateKey,
      creationMode: 'target',
      targetWeight: null,
      targetBodyFat: 17,
    });

    const { phaseLogV2, phaseGoalCalorieDelta } = get().userData;
    expect(phaseLogV2.phasesById[phaseLogV2.activePhaseId!]).toMatchObject({
      targetMetric: 'bodyFat',
      targetWeight: null,
      targetBodyFat: 17,
    });
    expect(phaseGoalCalorieDelta).toBe(-205);
    // The Home goal card reads the target from the phase view.
    expect(get().phases.at(-1)!.targetBodyFat).toBe(17);
  });
});

describe('store - the active phase sets the goal', () => {
  const shiftDays = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return formatDateKeyLocal(date);
  };

  const seedWeight = (weight: number) => {
    const weightEntries = [{ date: TODAY, weight }];
    useEnergyMapStore.setState({
      weightEntries,
      userData: { ...get().userData, weightEntries },
    });
  };

  it('a +684 kcal/day bulk phase started from Maintenance selects Aggressive Bulk', () => {
    get().setSelectedGoal('maintenance', 1_700_000_000_000);
    seedWeight(74);

    get().createPhase({
      name: 'Bulk',
      startDate: TODAY,
      endDate: shiftDays(90),
      creationMode: 'target',
      targetWeight: 82,
      targetBodyFat: null,
    });

    const { userData, goalDailyBalanceTarget, isGoalLockedByActivePhase } =
      get();
    const delta = userData.phaseGoalCalorieDelta;
    // +8 kg in 90 days.
    expect(delta).toBe(684);
    // The goal and the delta in force agree: not "Maintenance, +692 surplus",
    // and not "Lean Bulk" either (that is +300; Aggressive starts at +500).
    expect(userData.selectedGoal).toBe('aggressive_bulk');
    expect(userData.goalChangedAt).not.toBe(1_700_000_000_000);
    expect(goalDailyBalanceTarget).toBe(-delta!);
    expect(isGoalLockedByActivePhase).toBe(true);
    // Today's record carries the same goal as its target.
    expect(userData.dailySnapshots[TODAY]).toMatchObject({
      goalAtSnapshot: 'aggressive_bulk',
      goalTarget: -delta!,
    });
  });

  it('a target phase takes its goal from the delta it stores, not the caller', () => {
    seedWeight(74);

    get().createPhase({
      name: 'Cut',
      startDate: TODAY,
      endDate: shiftDays(60),
      creationMode: 'target',
      // A stale draft value must not contradict the planned deficit.
      goalType: 'bulking',
      // -2 kg in 60 days = -257 kcal/day: a Moderate Cut.
      targetWeight: 72,
    });

    expect(get().userData.phaseGoalCalorieDelta).toBeLessThan(0);
    expect(get().userData.selectedGoal).toBe('cutting');
    expect(get().phases.at(-1)!.goalType).toBe('cutting');
  });

  it('a goal-mode phase applies its goal (it used to leave the old one locked in)', () => {
    get().setSelectedGoal('maintenance');

    get().createPhase({
      name: 'Cut',
      startDate: TODAY,
      creationMode: 'goal',
      goalType: 'cutting',
    });

    expect(get().userData.selectedGoal).toBe('cutting');
    expect(get().goalDailyBalanceTarget).toBe(300);
    expect(get().userData.dailySnapshots[TODAY]?.goalAtSnapshot).toBe(
      'cutting'
    );
  });

  it('switching phases follows the new phase; ending one keeps its goal and unlocks', () => {
    const cutId = get().createPhase({
      name: 'Cut',
      startDate: TODAY,
      creationMode: 'goal',
      goalType: 'aggressive_cut',
    });
    // Distinct ids (they are Date.now()-based).
    const bulkId = (cutId as number) + 1;
    vi.spyOn(Date, 'now').mockReturnValueOnce(bulkId);
    get().createPhase({
      name: 'Bulk',
      startDate: TODAY,
      creationMode: 'goal',
      goalType: 'aggressive_bulk',
    });
    expect(get().userData.selectedGoal).toBe('aggressive_bulk');

    get().setActivePhase(cutId);
    expect(get().userData.selectedGoal).toBe('aggressive_cut');

    get().setActivePhase(null);
    expect(get().userData.selectedGoal).toBe('aggressive_cut');
    expect(get().isGoalLockedByActivePhase).toBe(false);
    get().setSelectedGoal('maintenance');
    expect(get().userData.selectedGoal).toBe('maintenance');
  });

  it('a goal that drifted from the active phase is put back on the next write', () => {
    get().createPhase({
      name: 'Bulk',
      startDate: TODAY,
      creationMode: 'goal',
      goalType: 'bulking',
    });
    // State saved by an older build: phase active, goal never followed it.
    useEnergyMapStore.setState({
      userData: { ...get().userData, selectedGoal: 'maintenance' },
    });

    get().markSwipeHintSeen();

    expect(get().userData.selectedGoal).toBe('bulking');
    expect(get().selectedGoal).toBe('bulking');
  });
});

describe('store - markSwipeHintSeen', () => {
  it('flips the one-time flag', () => {
    expect(get().userData.hasSeenSwipeHint).toBe(false);

    get().markSwipeHintSeen();

    expect(get().userData.hasSeenSwipeHint).toBe(true);
  });

  it('short-circuits on repeat calls', () => {
    get().markSwipeHintSeen();
    const afterFirst = get().userData;

    get().markSwipeHintSeen();

    expect(get().userData).toBe(afterFirst);
  });
});

describe('store - dismissGoalNudge', () => {
  it('stores a valid nudge kind, short-circuits repeats, and clears', () => {
    expect(get().userData.dismissedGoalNudge).toBe(null);

    get().dismissGoalNudge('longCut');
    expect(get().userData.dismissedGoalNudge).toBe('longCut');
    const afterFirst = get().userData;

    get().dismissGoalNudge('longCut');
    expect(get().userData).toBe(afterFirst);

    get().clearGoalNudgeDismissal();
    expect(get().userData.dismissedGoalNudge).toBe(null);
    const cleared = get().userData;

    get().clearGoalNudgeDismissal();
    expect(get().userData).toBe(cleared);
  });

  it('ignores unknown nudge kinds', () => {
    const before = get().userData;

    get().dismissGoalNudge('bogus');
    get().dismissGoalNudge(null!);
    get().dismissGoalNudge(undefined!);

    expect(get().userData).toBe(before);
  });

  it('clears a dismissal when the goal changes', () => {
    get().dismissGoalNudge('longCut');
    expect(get().userData.dismissedGoalNudge).toBe('longCut');

    get().setSelectedGoal('bulking');

    expect(get().userData.dismissedGoalNudge).toBe(null);
  });
});

describe('store - markMacroHintSeen', () => {
  it('flips the one-time flag and short-circuits on repeat calls', () => {
    expect(get().userData.hasSeenMacroHint).toBe(false);

    get().markMacroHintSeen();
    const afterFirst = get().userData;
    expect(afterFirst.hasSeenMacroHint).toBe(true);

    get().markMacroHintSeen();
    expect(get().userData).toBe(afterFirst);
  });
});

describe('store - markPinHintSeen', () => {
  it('flips the one-time flag and short-circuits on repeat calls', () => {
    expect(get().userData.hasSeenPinHint).toBe(false);

    get().markPinHintSeen();
    const afterFirst = get().userData;
    expect(afterFirst.hasSeenPinHint).toBe(true);

    get().markPinHintSeen();
    expect(get().userData).toBe(afterFirst);
  });
});

describe('store - markCalorieMapPinHintSeen', () => {
  it('flips the one-time flag and short-circuits on repeat calls', () => {
    expect(get().userData.hasSeenCalorieMapPinHint).toBe(false);

    get().markCalorieMapPinHintSeen();
    const afterFirst = get().userData;
    expect(afterFirst.hasSeenCalorieMapPinHint).toBe(true);

    get().markCalorieMapPinHintSeen();
    expect(get().userData).toBe(afterFirst);
  });
});

describe('store - setDailyNeatOverride', () => {
  it('ignores an invalid date key', () => {
    const before = get().userData;

    get().setDailyNeatOverride('not-a-date', { multiplier: 0.3 });

    expect(get().userData).toBe(before);
  });

  it('stores a clamped override with normalised metadata', () => {
    get().setDailyNeatOverride(TODAY, {
      multiplier: 0.3,
      presetKey: 'active',
      label: 'Highly Active',
    });

    const override = get().userData.dailyNeatOverrides[TODAY];
    expect(override.multiplier).toBe(0.3);
    expect(override.presetKey).toBe('active');
    expect(override.label).toBe('Highly Active');
    expect(Number.isFinite(override.updatedAt)).toBe(true);
  });

  it('clamps out-of-range multipliers through the canonical clamp helper', () => {
    get().setDailyNeatOverride(TODAY, { multiplier: 5 });
    expect(get().userData.dailyNeatOverrides[TODAY].multiplier).toBe(
      clampCustomActivityMultiplier(5)
    );

    get().setDailyNeatOverride(TODAY, { multiplier: 0.0001 });
    expect(get().userData.dailyNeatOverrides[TODAY].multiplier).toBe(
      clampCustomActivityMultiplier(0.0001)
    );
  });

  it('coerces blank preset metadata to null', () => {
    get().setDailyNeatOverride(TODAY, {
      multiplier: 0.25,
      presetKey: '   ',
      label: '',
    });

    const override = get().userData.dailyNeatOverrides[TODAY];
    expect(override.presetKey).toBeNull();
    expect(override.label).toBeNull();
  });

  it('ignores a non-numeric multiplier', () => {
    const before = get().userData;

    get().setDailyNeatOverride(TODAY, {
      multiplier: 'abc' as unknown as number,
    });

    // The override map is untouched. (The action still refreshes the day's
    // snapshot afterwards, so this is not whole-state identity.)
    expect(get().userData.dailyNeatOverrides).toEqual(
      before.dailyNeatOverrides
    );
    expect(get().userData.dailyNeatOverrides[TODAY]).toBeUndefined();
  });

  it('clears the override when passed null', () => {
    get().setDailyNeatOverride(TODAY, { multiplier: 0.3 });
    expect(get().userData.dailyNeatOverrides[TODAY]).toBeTruthy();

    get().setDailyNeatOverride(TODAY, null);

    expect(get().userData.dailyNeatOverrides[TODAY]).toBeUndefined();
  });

  it('leaves the override map alone when clearing a date that has none', () => {
    const before = get().userData;

    get().setDailyNeatOverride(TODAY, null);

    expect(get().userData.dailyNeatOverrides).toEqual(
      before.dailyNeatOverrides
    );
  });

  it('only affects the requested date', () => {
    get().setDailyNeatOverride('2026-09-12', { multiplier: 0.3 });
    get().setDailyNeatOverride(TODAY, { multiplier: 0.35 });

    expect(
      get().userData.dailyNeatOverrides['2026-09-12' as DateKey].multiplier
    ).toBe(0.3);
    expect(get().userData.dailyNeatOverrides[TODAY].multiplier).toBe(0.35);
  });

  it('refreshes the daily snapshot for the overridden date', () => {
    get().setDailyNeatOverride(TODAY, { multiplier: 0.3 });

    expect(get().userData.dailySnapshots[TODAY]).toBeTruthy();
  });
});

describe('store - togglePinnedFood', () => {
  it('pins then unpins', () => {
    get().togglePinnedFood('usda_171077');
    expect(get().userData.pinnedFoods).toEqual(['usda_171077']);

    get().togglePinnedFood('usda_171077');
    expect(get().userData.pinnedFoods).toEqual([]);
  });

  it('ignores a blank id without changing the pinned list', () => {
    // A nullish id hits the action's early return; a whitespace-only id passes
    // that guard but resolves to no change in the list itself.
    const before = get().userData;

    get().togglePinnedFood(null!);
    expect(get().userData).toBe(before);

    get().togglePinnedFood('   ');
    expect(get().userData.pinnedFoods).toEqual(before.pinnedFoods);
  });

  it('does not duplicate an existing pin', () => {
    get().togglePinnedFood('a');
    get().togglePinnedFood('b');
    get().togglePinnedFood('a');
    get().togglePinnedFood('a');

    expect(get().userData.pinnedFoods).toEqual(['b', 'a']);
  });
});

describe('store - calorieTargetSelection', () => {
  it('updates selection, preserves untouched fields, and short-circuits no-ops', () => {
    get().setCalorieTargetSelection({ type: 'step_range', stepRange: '16k' });
    expect(get().userData.calorieTargetSelection).toEqual({
      type: 'step_range',
      stepRange: '16k',
      averageWindow: '7d',
    });

    get().setCalorieTargetSelection({
      type: 'average_steps',
      averageWindow: '30d',
    });
    expect(get().userData.calorieTargetSelection).toEqual({
      type: 'average_steps',
      stepRange: '16k',
      averageWindow: '30d',
    });

    const beforeNoop = get().userData;
    get().setCalorieTargetSelection({
      type: 'average_steps',
      averageWindow: '30d',
    });
    expect(get().userData).toBe(beforeNoop);
  });

  it('remaps stored stepRange when removing or replacing step ranges', () => {
    get().setCalorieTargetSelection({ type: 'step_range', stepRange: '14k' });
    get().removeStepRange('14k');
    expect(get().userData.calorieTargetSelection.stepRange).not.toBe('14k');

    get().setStepRanges(['<6k', '6k-8k', '10k-12k', '>15k']);
    expect(['<6k', '6k-8k', '10k-12k', '>15k']).toContain(
      get().userData.calorieTargetSelection.stepRange
    );
  });
});

describe('store - healthSyncConnected', () => {
  it('defaults to null, refreshes today snapshot on transitions, and drives Option A fallback only when disconnected', () => {
    const yesterday = formatDateKeyLocal(new Date(Date.now() - 86_400_000));
    expect(get().healthSyncConnected).toBeNull();

    useEnergyMapStore.setState({
      isLoaded: true,
      healthSyncConnected: null,
      userData: {
        ...get().userData,
        stepGoal: 10000,
        stepRanges: ['10k', '12k', '14k'],
        calorieTargetSelection: {
          type: 'step_range',
          stepRange: '12k',
        } as CalorieTargetSelection,
        dailySnapshots: {
          [yesterday!]: {
            date: yesterday,
            tdee: 2200,
            intake: 2000,
            deficit: 200,
            stepCount: 5000,
            stepSource: 'tracked',
            stepSourceLabel: null,
          } as unknown as DailySnapshot,
        },
      },
    });

    get().setHealthSyncConnected(false);
    const todaySnapAfterOff = get().userData.dailySnapshots[TODAY];
    expect(todaySnapAfterOff.stepCount).toBe(12000);
    expect(todaySnapAfterOff.stepSource).toBe('calorie_target');
    expect(todaySnapAfterOff.stepSourceLabel).toBe('12k steps');
    // Past snapshot stays untouched.
    expect(get().userData.dailySnapshots[yesterday!].stepCount).toBe(5000);
    expect(get().userData.dailySnapshots[yesterday!].stepSource).toBe(
      'tracked'
    );

    // Switching Calorie Target while disconnected updates today's snapshot immediately.
    get().setCalorieTargetSelection({ type: 'step_goal' });
    expect(get().userData.dailySnapshots[TODAY].stepCount).toBe(10000);
    expect(get().userData.dailySnapshots[TODAY].stepSourceLabel).toBe(
      'Daily Step Target'
    );

    // Updating step goal while disconnected updates today's snapshot immediately.
    get().setStepGoal(15000);
    expect(get().userData.dailySnapshots[TODAY].stepCount).toBe(15000);

    // Switching back to a range and updating ranges refreshes today's snapshot.
    get().setCalorieTargetSelection({ type: 'step_range', stepRange: '14k' });
    expect(get().userData.dailySnapshots[TODAY].stepCount).toBe(14000);

    get().setStepRanges(['10k']);
    expect(get().userData.dailySnapshots[TODAY].stepCount).toBe(10000);
    expect(get().userData.dailySnapshots[TODAY].stepSourceLabel).toBe(
      '10k steps'
    );

    // Connecting reverts today's snapshot back to tracked (0 here) without touching yesterday.
    get().setHealthSyncConnected(true);
    expect(get().userData.dailySnapshots[TODAY].stepCount).toBe(0);
    expect(get().userData.dailySnapshots[TODAY].stepSource).toBe('tracked');
    expect(get().userData.dailySnapshots[yesterday!].stepCount).toBe(5000);

    // Repeat call is a no-op (userData identity preserved).
    const beforeNoop = get().userData;
    get().setHealthSyncConnected(true);
    expect(get().userData).toBe(beforeNoop);

    // While connected, changing stepGoal / calorieTargetSelection keeps today's snapshot tracked.
    get().setStepGoal(16000);
    get().setCalorieTargetSelection({ type: 'step_goal' });
    expect(get().userData.dailySnapshots[TODAY].stepCount).toBe(0);
    expect(get().userData.dailySnapshots[TODAY].stepSource).toBe('tracked');

    // Reset runtime flag for later tests.
    useEnergyMapStore.setState({ healthSyncConnected: null });
  });
});

describe('store - today snapshot refreshes on calculation mutations', () => {
  it('refreshes today snapshot on weight and body fat entry mutations', () => {
    get().upsertDailySnapshot(TODAY);
    const initialTdee = get().userData.dailySnapshots[TODAY].tdee;

    get().saveWeightEntry({ date: TODAY, weight: 95 });
    const afterSaveWeight = get().userData.dailySnapshots[TODAY].tdee;
    expect(afterSaveWeight).toBeGreaterThan(initialTdee);

    get().saveWeightEntry({ date: '2025-01-01', weight: 70 });
    get().deleteWeightEntry(TODAY);
    expect(get().userData.dailySnapshots[TODAY].tdee).toBeLessThan(
      afterSaveWeight
    );

    get().handleUserDataChange('bodyFatTrackingEnabled', true);
    const beforeBf = get().userData.dailySnapshots[TODAY].tdee;
    get().saveBodyFatEntry({ date: TODAY, bodyFat: 32 });
    const afterSaveBf = get().userData.dailySnapshots[TODAY].tdee;
    expect(afterSaveBf).not.toBe(beforeBf);

    get().saveBodyFatEntry({ date: '2025-01-01', bodyFat: 12 });
    get().deleteBodyFatEntry(TODAY);
    expect(get().userData.dailySnapshots[TODAY].tdee).not.toBe(afterSaveBf);
  });

  it('re-prices today sessions when body fat changes', () => {
    get().handleUserDataChange('bodyFatTrackingEnabled', false);
    get().addTrainingSession({
      date: TODAY,
      type: 'trainingtype_1',
      activeDurationSeconds: 3600,
    });
    get().addCardioSession({
      date: TODAY,
      type: 'road_run',
      activeDurationSeconds: 3600,
      effortType: 'heartRate',
      averageHeartRate: 150,
    });
    const before = [get().trainingCalories, get().totalCardioBurn];

    get().saveBodyFatEntry({ date: TODAY, bodyFat: 32 });
    expect([get().trainingCalories, get().totalCardioBurn]).toEqual(before);

    get().handleUserDataChange('bodyFatTrackingEnabled', true);
    expect(get().trainingCalories).toBeLessThan(before[0]);
    const tracked = [get().trainingCalories, get().totalCardioBurn];
    expect(tracked[1]).not.toBe(before[1]);

    get().saveBodyFatEntry({ date: TODAY, bodyFat: 12 });
    expect(get().trainingCalories).toBeGreaterThan(tracked[0]);
    expect(get().totalCardioBurn).toBeLessThan(tracked[1]);
  });

  it('refreshes today snapshot on profile, activity, EPOC, Smart TEF, AT, and type catalog changes', () => {
    get().addTrainingSession({
      date: TODAY,
      type: 'trainingtype_1',
      activeDurationSeconds: 3600,
      effortType: 'intensity',
    });
    const baseTdee = get().userData.dailySnapshots[TODAY].tdee;

    get().handleUserDataChange('age', 50);
    const afterAge = get().userData.dailySnapshots[TODAY].tdee;
    expect(afterAge).not.toBe(baseTdee);

    get().handleUserDataChange('height', 195);
    const afterHeight = get().userData.dailySnapshots[TODAY].tdee;
    expect(afterHeight).not.toBe(afterAge);

    get().handleUserDataChange('gender', 'female');
    const afterGender = get().userData.dailySnapshots[TODAY].tdee;
    expect(afterGender).not.toBe(afterHeight);

    get().handleUserDataChange('activityMultipliers', {
      ...get().userData.activityMultipliers,
      training: 0.6,
    });
    const afterMultiplier = get().userData.dailySnapshots[TODAY].tdee;
    expect(afterMultiplier).toBeGreaterThan(afterGender);

    get().handleUserDataChange('epocEnabled', false);
    const afterEpocOff = get().userData.dailySnapshots[TODAY].tdee;
    expect(afterEpocOff).toBeLessThan(afterMultiplier);

    get().handleUserDataChange('smartTefEnabled', true);
    expect(get().userData.dailySnapshots[TODAY].tefMode).toBe('target');

    get().handleUserDataChange('adaptiveThermogenesisEnabled', true);
    expect(get().userData.dailySnapshots[TODAY].adaptiveThermogenesisMode).toBe(
      'crude'
    );

    get().updateTrainingType('trainingtype_1', {
      name: 'Bodybuilding',
      calories: 500,
    });
    // 500 kcal/hr at 75 kg, for the default 74 kg profile
    expect(get().userData.dailySnapshots[TODAY].trainingBurn).toBe(493);

    get().removeTrainingType('trainingtype_1');
    expect(get().userData.dailySnapshots[TODAY].trainingBurn).not.toBe(493);

    const customKey = get().addCustomCardioType({
      label: 'Test Rowing',
      met: { light: 5, moderate: 8, vigorous: 12 },
    });
    get().addCardioSession({
      date: TODAY,
      type: customKey,
      activeDurationSeconds: 1800,
      intensity: 'vigorous',
      effortType: 'intensity',
    });
    const withCustomCardio = get().userData.dailySnapshots[TODAY].cardioBurn;
    get().removeCustomCardioType(customKey);
    expect(get().userData.dailySnapshots[TODAY].cardioBurn).not.toBe(
      withCustomCardio
    );
  });

  it('refreshes today snapshot when yesterday cardio or training changes for EPOC carryover', () => {
    const yesterday = formatDateKeyLocal(new Date(Date.now() - 86_400_000));
    get().upsertDailySnapshot(TODAY);
    const initialCarryIn =
      get().userData.dailySnapshots[TODAY].epocCarryInCalories;

    get().addCardioSession({
      date: yesterday!,
      type: 'treadmill_run',
      activeDurationSeconds: 3600,
      intensity: 'vigorous',
      effortType: 'intensity',
      startTime: '23:00',
    });
    const afterAddCarryIn =
      get().userData.dailySnapshots[TODAY].epocCarryInCalories;
    expect(afterAddCarryIn).toBeGreaterThan(initialCarryIn);

    const sessionId = get().userData.cardioSessions[0].id;
    get().removeCardioSession(sessionId);
    expect(get().userData.dailySnapshots[TODAY].epocCarryInCalories).toBe(
      initialCarryIn
    );
  });

  it('upgrades a persisted tracked:0 today snapshot when healthSyncConnected is false before initialize()', async () => {
    const persistedProfile = {
      ...getDefaultEnergyMapData(),
      stepGoal: 10000,
      stepEntries: [],
      calorieTargetSelection: {
        type: 'step_goal',
        stepRange: '10k',
        averageWindow: '7d',
      },
      dailySnapshots: {
        [TODAY]: {
          dateKey: TODAY,
          tdee: 2000,
          intake: 0,
          deficit: 0,
          bmr: 1650,
          neat: 350,
          stepBurn: 0,
          stepCount: 0,
          stepSource: 'tracked',
          stepSourceLabel: null,
          trainingBurn: 0,
          cardioBurn: 0,
          tef: 0,
          tefMode: 'off',
          epocBurn: 0,
          epocCarryInCalories: 0,
          isTrainingDay: false,
          goalAtSnapshot: 'maintenance',
          goalTarget: 0,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    };
    await PreferencesMock.set({
      key: 'energyMapData_profile',
      value: JSON.stringify(persistedProfile),
    });

    useEnergyMapStore.setState({
      isLoaded: false,
      healthSyncConnected: null,
      userData: getDefaultEnergyMapData(),
    });

    // Called before initialize() resolves (mirrors mount effect on web/offline).
    get().setHealthSyncConnected(false);
    expect(get().healthSyncConnected).toBe(false);
    expect(get().userData.dailySnapshots[TODAY]).toBeUndefined();

    await get().initialize();
    expect(get().userData.dailySnapshots[TODAY].stepSource).toBe(
      'calorie_target'
    );
    expect(get().userData.dailySnapshots[TODAY].stepCount).toBe(10000);
  });
});
