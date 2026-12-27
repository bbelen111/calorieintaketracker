import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_HERO_ACTION_METRIC,
  HERO_ACTION_CATEGORIES,
  HERO_ACTION_METRICS,
  HERO_ACTION_OPTIONS,
  HERO_SLOT_DEFAULTS,
  HERO_SLOT_FIELDS,
  assignHeroSlot,
  getHeroAvailability,
  getHeroOptionGroupsForSlot,
  getHeroOptionsForSlot,
  normalizeHeroActionMetric,
  readHeroSlots,
  resolveHeroSlots,
} from '../../src/constants/appearance/heroAction.ts';
import {
  HOME_LAYOUT_PAGE,
  SETTINGS_HOME_PAGE,
  getSettingsPageDepth,
  getSettingsParentPage,
  makeHomeSlotPickerPage,
  parseHomeSlotPickerPage,
} from '../../src/utils/settings/settingsNavigation.ts';
import {
  HERO_ACTION_TONES,
  buildHeroActionModel,
  getProgressPercent,
} from '../../src/utils/calculations/heroActionMetrics.ts';
import type {
  DailySnapshot,
  DailySnapshots,
} from '../../src/types/snapshots.ts';
import type { DateKey, DeficitKcal } from '../../src/types/primitives.ts';
import type {
  HeroSlot,
  HeroSlots,
} from '../../src/constants/appearance/heroAction.ts';
import type { GoalKey } from '../../src/types/phases.ts';
import type { UserData } from '../../src/types/userData.ts';

type HeroInput = NonNullable<Parameters<typeof buildHeroActionModel>[0]>;

const fmt = (n: number) => Math.round(n).toLocaleString();
const TODAY = '2026-11-24';

const snapshot = (date: string, overrides: Record<string, unknown> = {}) =>
  ({
    date,
    tdee: 2500,
    intake: 2000,
    deficit: 500,
    goalAtSnapshot: 'cut',
    goalTarget: 500,
    ...overrides,
  }) as unknown as DailySnapshot;

const build = (metric: string, extra: Partial<HeroInput> = {}) =>
  buildHeroActionModel({ metric, todayKey: TODAY, userData: {}, ...extra });

test('every option has a distinct key and a builder', () => {
  const keys = HERO_ACTION_OPTIONS.map((option) => option.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual([...keys].sort(), Object.values(HERO_ACTION_METRICS).sort());
  const addMetrics = new Set(['calories', 'caloriesLeft', 'protein']);
  keys.forEach((metric) => {
    const model = build(metric);
    assert.equal(model.metric, metric, `${metric} builds its own model`);
    assert.equal(
      model.actionKind,
      addMetrics.has(metric) ? 'add' : 'navigate',
      `${metric} sets expected actionKind`
    );
    assert.ok(model.ariaLabel.length > 0);
    assert.ok(model.shortLabel.length > 0);
  });
});

test('the top-tile normalizer accepts all valid metrics and rejects unknown ones', () => {
  assert.equal(normalizeHeroActionMetric('steps'), 'steps');
  assert.equal(normalizeHeroActionMetric('weight'), 'weight');
  assert.equal(normalizeHeroActionMetric('bodyFat'), 'bodyFat');
  assert.equal(normalizeHeroActionMetric('nope'), DEFAULT_HERO_ACTION_METRIC);
  assert.equal(normalizeHeroActionMetric(null), DEFAULT_HERO_ACTION_METRIC);
});

test('getHeroOptionsForSlot returns all 12 metrics for every slot', () => {
  const pillKeys = getHeroOptionsForSlot('pill').map((option) => option.key);
  const leftKeys = getHeroOptionsForSlot('left').map((option) => option.key);
  const rightKeys = getHeroOptionsForSlot('right').map((option) => option.key);
  assert.equal(pillKeys.length, HERO_ACTION_OPTIONS.length);
  assert.equal(leftKeys.length, HERO_ACTION_OPTIONS.length);
  assert.equal(rightKeys.length, HERO_ACTION_OPTIONS.length);
  assert.ok(pillKeys.includes('weight'));
  assert.ok(pillKeys.includes('bodyFat'));
});

test('getHeroOptionGroupsForSlot partitions every option once for every slot', () => {
  const categoryKeys = HERO_ACTION_CATEGORIES.flatMap((c) => c.metrics);
  assert.equal(new Set(categoryKeys).size, HERO_ACTION_OPTIONS.length);
  assert.deepEqual(
    [...categoryKeys].sort(),
    Object.values(HERO_ACTION_METRICS).sort()
  );

  const pillGroups = getHeroOptionGroupsForSlot('pill');
  const pillBody = pillGroups.find((g) => g.id === 'body');
  assert.deepEqual(
    pillBody!.options.map((o) => o.key),
    ['weight', 'bodyFat', 'restingHr']
  );

  const leftGroups = getHeroOptionGroupsForSlot('left');
  const leftBody = leftGroups.find((g) => g.id === 'body');
  assert.deepEqual(
    leftBody!.options.map((o) => o.key),
    ['weight', 'bodyFat', 'restingHr']
  );
});

test('settingsNavigation routes Home & Tips slot pickers cleanly for back and depth', () => {
  assert.equal(makeHomeSlotPickerPage('pill'), 'homeLayout:pill');
  assert.equal(makeHomeSlotPickerPage('left'), 'homeLayout:left');
  assert.equal(makeHomeSlotPickerPage('right'), 'homeLayout:right');
  assert.equal(makeHomeSlotPickerPage('invalid'), 'homeLayout:pill');

  assert.equal(parseHomeSlotPickerPage('homeLayout:left'), 'left');
  assert.equal(parseHomeSlotPickerPage('homeLayout'), null);
  assert.equal(parseHomeSlotPickerPage('homeLayout:bogus'), null);
  assert.equal(parseHomeSlotPickerPage(null), null);

  assert.equal(getSettingsParentPage('homeLayout:right'), HOME_LAYOUT_PAGE);
  assert.equal(getSettingsParentPage(HOME_LAYOUT_PAGE), SETTINGS_HOME_PAGE);
  assert.equal(getSettingsParentPage('appearance'), SETTINGS_HOME_PAGE);
  assert.equal(getSettingsParentPage(SETTINGS_HOME_PAGE), null);

  assert.equal(getSettingsPageDepth(SETTINGS_HOME_PAGE), 0);
  assert.equal(getSettingsPageDepth(HOME_LAYOUT_PAGE), 1);
  assert.equal(getSettingsPageDepth('homeLayout:pill'), 2);
});

test('defaults keep Home as it always was: calories, Weight, Body Fat', () => {
  assert.deepEqual(resolveHeroSlots(), {
    pill: 'calories',
    left: 'weight',
    right: 'bodyFat',
  });
  assert.deepEqual(HERO_SLOT_DEFAULTS, resolveHeroSlots());
});

test('resolveHeroSlots: every slot valid, available and unique', () => {
  const all = Object.values(HERO_ACTION_METRICS);
  // Exhaustive over every pill/left/right combination, with and without
  // body fat tracking.
  [true, false].forEach((bodyFatTrackingEnabled) => {
    all.forEach((pill) => {
      all.forEach((left) => {
        all.forEach((right) => {
          const slots = resolveHeroSlots(
            { pill, left, right },
            { bodyFatTrackingEnabled }
          );
          const picked: string[] = [slots.pill, slots.left, slots.right];
          assert.equal(new Set(picked).size, 3, JSON.stringify(slots));
          picked.forEach((key) => assert.ok((all as string[]).includes(key)));
          if (!bodyFatTrackingEnabled) {
            assert.ok(!picked.includes('bodyFat'));
          }
        });
      });
    });
  });
});

test('resolveHeroSlots: collisions and invalid values settle cleanly', () => {
  // Earlier slots win: the top tile keeps steps, the left tile moves to its default.
  assert.deepEqual(
    resolveHeroSlots({ pill: 'steps', left: 'steps', right: 'bodyFat' }),
    { pill: 'steps', left: 'weight', right: 'bodyFat' }
  );
  // Weight on the top tile is kept; the left tile moves to a free metric.
  assert.deepEqual(
    resolveHeroSlots({ pill: 'weight', left: 'weight', right: 'bodyFat' }),
    { pill: 'weight', left: 'steps', right: 'bodyFat' }
  );
  // Body Fat on the top tile is kept; the right tile moves to a free metric.
  assert.deepEqual(
    resolveHeroSlots({ pill: 'bodyFat', left: 'weight', right: 'bodyFat' }),
    { pill: 'bodyFat', left: 'weight', right: 'steps' }
  );
  // Corrupt keys fall back to defaults.
  assert.deepEqual(resolveHeroSlots({ pill: 'nope', left: 42, right: null }), {
    pill: 'calories',
    left: 'weight',
    right: 'bodyFat',
  });
});

test('Body Fat steps aside while tracking is off, without being rewritten', () => {
  const stored = { pill: 'calories', left: 'weight', right: 'bodyFat' };
  assert.deepEqual(
    resolveHeroSlots(stored, { bodyFatTrackingEnabled: false }),
    { pill: 'calories', left: 'weight', right: 'steps' }
  );
  // Resolving never mutates what was stored, so tracking coming back restores it.
  assert.equal(stored.right, 'bodyFat');
  assert.equal(resolveHeroSlots(stored).right, 'bodyFat');
});

test('assignHeroSlot swaps any two allowed metrics across all three tiles', () => {
  const slots: HeroSlots = {
    pill: 'calories',
    left: 'weight',
    right: 'bodyFat',
  };

  assert.deepEqual(assignHeroSlot(slots, 'pill', 'steps'), {
    pill: 'steps',
    left: 'weight',
    right: 'bodyFat',
  });
  // Top tile accepts Weight and Body Fat and swaps with their current slot.
  assert.deepEqual(assignHeroSlot(slots, 'pill', 'weight'), {
    pill: 'weight',
    left: 'calories',
    right: 'bodyFat',
  });
  assert.deepEqual(assignHeroSlot(slots, 'pill', 'bodyFat'), {
    pill: 'bodyFat',
    left: 'weight',
    right: 'calories',
  });

  // When a tile takes the top tile's metric, they swap directly.
  assert.deepEqual(assignHeroSlot(slots, 'right', 'calories'), {
    pill: 'bodyFat',
    left: 'weight',
    right: 'calories',
  });

  // Tiles swap freely with each other, including Weight and Body Fat.
  assert.deepEqual(assignHeroSlot(slots, 'left', 'bodyFat'), {
    pill: 'calories',
    left: 'bodyFat',
    right: 'weight',
  });

  // No-ops hand back the same object.
  assert.equal(assignHeroSlot(slots, 'pill', 'calories'), slots);
  assert.equal(assignHeroSlot(slots, 'pill', 'nope'), slots);
  assert.equal(assignHeroSlot(slots, 'nowhere' as HeroSlot, 'steps'), slots);
});

test('assignHeroSlot refuses Body Fat while tracking is off', () => {
  const slots: HeroSlots = { pill: 'calories', left: 'weight', right: 'steps' };
  assert.equal(
    assignHeroSlot(slots, 'right', 'bodyFat', {
      bodyFatTrackingEnabled: false,
    }),
    slots
  );
});

test('readHeroSlots reads the stored fields and settles them', () => {
  const userData = {
    [HERO_SLOT_FIELDS.pill]: 'steps',
    [HERO_SLOT_FIELDS.left]: 'steps',
    [HERO_SLOT_FIELDS.right]: 'protein',
  };
  assert.deepEqual(readHeroSlots(userData), {
    pill: 'steps',
    left: 'weight',
    right: 'protein',
  });
  // A profile from before the feature has none of the fields: the defaults.
  assert.deepEqual(readHeroSlots({}), HERO_SLOT_DEFAULTS);
});

test('weight and body fat are plain readings with their staleness note', () => {
  const weight = build('weight', {
    weight: {
      display: '74',
      dateLabel: 'Tue, Nov 24, 2026',
      warning: '5d old',
    },
  });
  assert.equal(weight.value, '74');
  assert.equal(weight.unit, 'kg');
  assert.equal(weight.primary, '74 kg');
  assert.equal(weight.caption, 'Tue, Nov 24, 2026');
  assert.equal(weight.warning, '5d old');
  assert.equal(weight.warningSeverity, 'warning');
  assert.equal(weight.tone, HERO_ACTION_TONES.DEFAULT);
  assert.equal(weight.progress, null);
  assert.equal(weight.shortLabel, 'Weight');

  const criticalWeight = build('weight', {
    weight: {
      display: '74',
      dateLabel: 'Tue, Nov 10, 2026',
      warning: '14d old',
      warningSeverity: 'critical',
    },
  });
  assert.equal(criticalWeight.warning, '14d old');
  assert.equal(criticalWeight.warningSeverity, 'critical');
  assert.equal(criticalWeight.tone, HERO_ACTION_TONES.OVER);
  assert.equal(criticalWeight.toneTarget, 'warning');
  assert.equal(criticalWeight.progress, null);

  const bodyFat = build('bodyFat', {
    bodyFat: { display: '21', dateLabel: 'Wed, Nov 25, 2026', warning: null },
  });
  assert.equal(bodyFat.primary, '21%');
  assert.equal(bodyFat.shortLabel, 'Body Fat %');
  assert.equal(bodyFat.warning, null);
  assert.equal(bodyFat.warningSeverity, null);
  assert.equal(bodyFat.tone, HERO_ACTION_TONES.DEFAULT);

  const criticalBodyFat = build('bodyFat', {
    bodyFat: {
      display: '21',
      dateLabel: 'Tue, Nov 10, 2026',
      warning: '14d old',
      warningSeverity: 'critical',
    },
  });
  assert.equal(criticalBodyFat.warningSeverity, 'critical');
  assert.equal(criticalBodyFat.tone, HERO_ACTION_TONES.OVER);
  assert.equal(criticalBodyFat.toneTarget, 'warning');
  assert.equal(criticalBodyFat.progress, null);

  const empty = build('weight');
  assert.equal(empty.primary, '—');
  assert.equal(empty.caption, 'No entries yet');
});

test('getProgressPercent clamps and never divides by a bad goal', () => {
  assert.equal(getProgressPercent(0, 2000), 0);
  assert.equal(getProgressPercent(50, 200), 25);
  assert.equal(getProgressPercent(400, 200), 100);
  assert.equal(getProgressPercent(-10, 200), 0);
  assert.equal(getProgressPercent(100, 0), 0);
  assert.equal(getProgressPercent(100, null), 0);
  assert.equal(getProgressPercent(NaN, 200), 0);
});

test('calories: readout, progress, tones and a missing goal', () => {
  const model = build('calories', { consumed: 1272, calorieTarget: 2545 });
  assert.equal(model.shortLabel, 'Calories logged');
  assert.equal(model.value, `${fmt(1272)} / ${fmt(2545)}`);
  assert.equal(model.unit, 'kcal');
  assert.equal(model.progress, (1272 / 2545) * 100);
  assert.equal(model.primary, fmt(1272));
  assert.equal(model.primaryUnit, 'kcal');
  assert.equal(model.caption, `${fmt(1273)} left`);
  assert.equal(model.tone, HERO_ACTION_TONES.DEFAULT);

  const empty = build('calories', { consumed: 0, calorieTarget: 2545 });
  assert.equal(empty.caption, `${fmt(2545)} left`);
  assert.equal(empty.tone, HERO_ACTION_TONES.DEFAULT);

  const over = build('calories', { consumed: 5929, calorieTarget: 2623 });
  assert.equal(over.caption, `${fmt(3306)} over target`);
  assert.equal(over.tone, HERO_ACTION_TONES.OVER);

  const onTarget = build('calories', {
    consumed: 2520,
    calorieTarget: 2545,
    userData: { onTargetToleranceKcal: 100 },
  });
  assert.equal(onTarget.caption, 'On target');
  assert.equal(onTarget.tone, HERO_ACTION_TONES.ON_TARGET);

  const slightlyOverWithinTolerance = build('calories', {
    consumed: 2600,
    calorieTarget: 2545,
    userData: { onTargetToleranceKcal: 100 },
  });
  assert.equal(slightlyOverWithinTolerance.caption, 'On target');
  assert.equal(slightlyOverWithinTolerance.tone, HERO_ACTION_TONES.ON_TARGET);

  const noGoal = build('calories', { consumed: 800 });
  assert.equal(noGoal.value, `${fmt(800)} / —`);
  assert.equal(noGoal.primaryUnit, 'kcal');
  assert.equal(noGoal.caption, 'Logged today');
  assert.equal(noGoal.progress, 0);
  assert.equal(noGoal.tone, HERO_ACTION_TONES.DEFAULT);
});

test('calories left: remaining, on target, then over target', () => {
  const under = build('caloriesLeft', { consumed: 447, calorieTarget: 2583 });
  assert.equal(under.shortLabel, 'Calories left');
  assert.equal(under.primary, fmt(2136));
  assert.equal(under.primaryUnit, 'kcal');
  assert.equal(under.caption, `${fmt(447)} logged`);
  assert.equal(under.unit, 'kcal left');
  assert.equal(under.tone, HERO_ACTION_TONES.DEFAULT);
  assert.equal(under.toneTarget, 'caption');

  const onTargetUnder = build('caloriesLeft', {
    consumed: 2520,
    calorieTarget: 2583,
    userData: { onTargetToleranceKcal: 100 },
  });
  assert.equal(onTargetUnder.shortLabel, 'Calories left');
  assert.equal(onTargetUnder.primary, fmt(63));
  assert.equal(onTargetUnder.caption, 'On target');
  assert.equal(onTargetUnder.tone, HERO_ACTION_TONES.ON_TARGET);
  assert.equal(onTargetUnder.toneTarget, 'caption');

  const onTargetSlightlyOver = build('caloriesLeft', {
    consumed: 2620,
    calorieTarget: 2583,
    userData: { onTargetToleranceKcal: 100 },
  });
  assert.equal(onTargetSlightlyOver.shortLabel, 'Calories left');
  assert.equal(onTargetSlightlyOver.primary, '0');
  assert.equal(onTargetSlightlyOver.caption, 'On target');
  assert.equal(onTargetSlightlyOver.tone, HERO_ACTION_TONES.ON_TARGET);
  assert.equal(onTargetSlightlyOver.toneTarget, 'caption');

  const over = build('caloriesLeft', { consumed: 2900, calorieTarget: 2583 });
  assert.equal(over.shortLabel, 'Calories over target');
  assert.equal(over.primary, fmt(317));
  assert.equal(over.primaryUnit, 'kcal');
  assert.equal(over.caption, `${fmt(2900)} logged`);
  assert.equal(over.unit, 'kcal over target');
  assert.equal(over.progress, 100);
  assert.equal(over.tone, HERO_ACTION_TONES.OVER);
  assert.equal(over.toneTarget, 'label');

  const noGoal = build('caloriesLeft', { consumed: 500 });
  assert.equal(noGoal.shortLabel, 'Calories left');
  assert.equal(noGoal.primary, '—');
  assert.equal(noGoal.primaryUnit, '');
  assert.equal(noGoal.caption, 'No target');
  assert.equal(noGoal.tone, HERO_ACTION_TONES.DEFAULT);
});

test('protein: target comes from the macro engine, with on-target and over-target tones', () => {
  const userData = {
    weight: 80,
    height: 180,
    age: 30,
    gender: 'male',
  } as Partial<UserData>;
  const model = build('protein', {
    userData,
    proteinGrams: 80,
    calorieTarget: 2500,
  });
  assert.match(model.value, /^80 \/ \d/);
  assert.equal(model.unit, 'g');
  assert.equal(model.primaryUnit, 'g');
  assert.match(model.caption, /^of \d[\d,]* g$/);
  assert.ok(model.progress! > 0 && model.progress! <= 100);
  assert.equal(model.tone, HERO_ACTION_TONES.DEFAULT);

  const targetGrams = Number(model.value.split(' / ')[1].replace(/,/g, ''));
  const inRange = build('protein', {
    userData,
    proteinGrams: Math.round(targetGrams * 0.95),
    calorieTarget: 2500,
  });
  assert.equal(inRange.tone, HERO_ACTION_TONES.ON_TARGET);
  assert.equal(inRange.caption, `of ${fmt(targetGrams)} g`);

  const slightlyHigh = build('protein', {
    userData,
    proteinGrams: Math.round(targetGrams * 1.05),
    calorieTarget: 2500,
  });
  assert.equal(slightlyHigh.tone, HERO_ACTION_TONES.ON_TARGET);
  assert.equal(slightlyHigh.caption, `of ${fmt(targetGrams)} g`);

  const overGrams = Math.round(targetGrams * 1.2);
  const over = build('protein', {
    userData,
    proteinGrams: overGrams,
    calorieTarget: 2500,
  });
  assert.equal(over.tone, HERO_ACTION_TONES.OVER);
  assert.equal(over.caption, `${fmt(overGrams - targetGrams)} g over target`);

  const noTarget = build('protein', { userData, proteinGrams: 80 });
  assert.equal(noTarget.value, '80 / —');
  assert.equal(noTarget.primaryUnit, 'g');
  assert.equal(noTarget.caption, 'Logged today');
  assert.equal(noTarget.progress, 0);
  assert.equal(noTarget.tone, HERO_ACTION_TONES.DEFAULT);
});

test('steps: progress against the step goal turns green when reached or exceeded', () => {
  const model = build('steps', { steps: 6420, stepGoal: 10000 });
  assert.equal(model.value, `${fmt(6420)} / ${fmt(10000)}`);
  assert.equal(model.unit, 'steps');
  assert.equal(model.primaryUnit, '');
  assert.equal(model.caption, `of ${fmt(10000)} steps`);
  assert.equal(model.progress, 64.2);
  assert.equal(model.tone, HERO_ACTION_TONES.DEFAULT);

  const reached = build('steps', { steps: 10000, stepGoal: 10000 });
  assert.equal(reached.tone, HERO_ACTION_TONES.ON_TARGET);
  assert.equal(reached.progress, 100);

  const exceeded = build('steps', { steps: 12500, stepGoal: 10000 });
  assert.equal(exceeded.tone, HERO_ACTION_TONES.ON_TARGET);
  assert.equal(exceeded.progress, 100);

  const noGoal = build('steps', { steps: 100 });
  assert.equal(noGoal.progress, 0);
  assert.equal(noGoal.caption, 'Today');
  assert.equal(noGoal.tone, HERO_ACTION_TONES.DEFAULT);
});

test('today’s balance: no verdict until something is eaten', () => {
  const none = build('deficit', {
    tdee: 2500,
    consumed: 0,
    goalDailyBalanceTarget: 500 as DeficitKcal,
  });
  assert.equal(none.primary, '—');
  assert.equal(none.primaryUnit, '');
  assert.equal(none.caption, 'No intake yet');
  assert.equal(none.progress, null);
});

test('today’s balance: deficit toward a cut, surplus toward a bulk', () => {
  const cut = build('deficit', {
    tdee: 2500,
    consumed: 2188,
    goalDailyBalanceTarget: 500 as DeficitKcal,
  });
  assert.equal(cut.primary, fmt(312));
  assert.equal(cut.primaryUnit, 'kcal');
  assert.equal(cut.caption, `of ${fmt(500)} deficit`);
  assert.equal(cut.unit, 'kcal deficit');
  assert.equal(cut.value, `${fmt(312)} / ${fmt(500)}`);
  assert.equal(cut.progress, (312 / 500) * 100);
  assert.equal(cut.tone, HERO_ACTION_TONES.OVER);

  const cutOnTarget = build('deficit', {
    tdee: 2500,
    consumed: 2050,
    goalDailyBalanceTarget: 500 as DeficitKcal,
  });
  assert.equal(cutOnTarget.tone, HERO_ACTION_TONES.ON_TARGET);

  const cutUnder = build('deficit', {
    tdee: 2500,
    consumed: 1700,
    goalDailyBalanceTarget: 500 as DeficitKcal,
  });
  assert.equal(cutUnder.tone, HERO_ACTION_TONES.DEFAULT);

  const bulk = build('deficit', {
    tdee: 2500,
    consumed: 2620,
    goalDailyBalanceTarget: -300 as DeficitKcal,
  });
  assert.equal(bulk.unit, 'kcal surplus');
  assert.equal(bulk.primary, fmt(120));
  assert.equal(bulk.primaryUnit, 'kcal');
  assert.equal(bulk.caption, `of ${fmt(300)} surplus`);
  assert.equal(bulk.progress, (120 / 300) * 100);
  assert.equal(bulk.tone, HERO_ACTION_TONES.DEFAULT);

  const bulkOnTarget = build('deficit', {
    tdee: 2500,
    consumed: 2780,
    goalDailyBalanceTarget: -300 as DeficitKcal,
  });
  assert.equal(bulkOnTarget.tone, HERO_ACTION_TONES.ON_TARGET);

  const bulkOver = build('deficit', {
    tdee: 2500,
    consumed: 3000,
    goalDailyBalanceTarget: -300 as DeficitKcal,
  });
  assert.equal(bulkOver.tone, HERO_ACTION_TONES.OVER);
});

test('today’s balance: moving against the goal is 0 %, maintenance has no ring', () => {
  const wrongWay = build('deficit', {
    tdee: 2500,
    consumed: 2700,
    goalDailyBalanceTarget: 500 as DeficitKcal,
  });
  assert.equal(wrongWay.unit, 'kcal surplus');
  assert.equal(wrongWay.primaryUnit, 'kcal');
  assert.equal(wrongWay.caption, 'Surplus');
  assert.equal(wrongWay.progress, 0);
  assert.equal(wrongWay.tone, HERO_ACTION_TONES.OVER);

  const maintenance = build('deficit', {
    tdee: 2500,
    consumed: 2300,
    goalDailyBalanceTarget: 0 as DeficitKcal,
  });
  assert.equal(maintenance.progress, null);
  assert.equal(maintenance.primary, fmt(200));
  assert.equal(maintenance.primaryUnit, 'kcal');
  assert.equal(maintenance.caption, 'Deficit');
  assert.equal(maintenance.tone, HERO_ACTION_TONES.DEFAULT);

  const maintenanceOnTarget = build('deficit', {
    tdee: 2500,
    consumed: 2550,
    goalDailyBalanceTarget: 0 as DeficitKcal,
  });
  assert.equal(maintenanceOnTarget.progress, null);
  assert.equal(maintenanceOnTarget.tone, HERO_ACTION_TONES.ON_TARGET);

  const maintenanceOver = build('deficit', {
    tdee: 2500,
    consumed: 2700,
    goalDailyBalanceTarget: 0 as DeficitKcal,
  });
  assert.equal(maintenanceOver.progress, null);
  assert.equal(maintenanceOver.tone, HERO_ACTION_TONES.OVER);
});

test('7-day balance totals the window; no data reads a dash', () => {
  const snapshots: DailySnapshots = {};
  (['2026-11-18', '2026-11-19', '2026-11-20'] as DateKey[]).forEach((date) => {
    snapshots[date] = snapshot(date);
  });
  const model = build('balance7d', {
    userData: { dailySnapshots: snapshots },
    goalDailyBalanceTarget: 500 as DeficitKcal,
  });
  assert.equal(model.primary, fmt(1500));
  assert.equal(model.primaryUnit, 'kcal');
  assert.equal(model.caption, 'Deficit');
  assert.equal(model.unit, 'kcal deficit');
  assert.equal(model.progress, null);

  const balanced = build('balance7d', {
    userData: {
      dailySnapshots: {
        '2026-11-18': snapshot('2026-11-18', {
          tdee: 2500,
          intake: 2500,
          deficit: 0,
        }),
      } as DailySnapshots,
    },
    goalDailyBalanceTarget: 0 as DeficitKcal,
  });
  assert.equal(balanced.primary, '0');
  assert.equal(balanced.primaryUnit, 'kcal');
  assert.equal(balanced.caption, 'Balanced');

  const empty = build('balance7d', { userData: { dailySnapshots: {} } });
  assert.equal(empty.primary, '—');
  assert.equal(empty.primaryUnit, '');
  assert.equal(empty.caption, 'No data yet');
});

test('phase: day x of y, open-ended, not started, none', () => {
  const ranged = build('phase', {
    activePhase: { startDate: '2026-11-07', endDate: '2026-12-18' },
  });
  assert.equal(ranged.primary, 'Day 18');
  assert.equal(ranged.value, 'Day 18 / 42');
  assert.equal(ranged.caption, 'of 42 days');
  assert.equal(ranged.progress, (18 / 42) * 100);

  const open = build('phase', {
    activePhase: { startDate: '2026-11-07', endDate: null },
  });
  assert.equal(open.value, 'Day 18');
  assert.equal(open.caption, 'No end date');
  assert.equal(open.progress, null);

  const finished = build('phase', {
    activePhase: { startDate: '2026-10-01', endDate: '2026-10-10' },
  });
  assert.equal(finished.value, 'Day 10 / 10');
  assert.equal(finished.progress, 100);

  const future = build('phase', {
    activePhase: { startDate: '2026-12-01', endDate: null },
  });
  assert.equal(future.primary, 'Not started');

  assert.equal(build('phase').primary, 'No phase');
});

test('streak: counts consecutive on-target days ending yesterday', () => {
  const snapshots = {
    '2026-11-21': snapshot('2026-11-21'),
    '2026-11-22': snapshot('2026-11-22'),
    '2026-11-23': snapshot('2026-11-23'),
  };
  const model = build('streak', {
    userData: {
      dailySnapshots: snapshots,
      selectedGoal: 'cut' as GoalKey,
      onTargetToleranceKcal: 100,
    },
  });
  assert.equal(model.primary, '3');
  assert.equal(model.primaryUnit, 'days');
  assert.equal(model.caption, 'On target');
  assert.equal(model.unit, 'day streak');

  const one = build('streak', {
    userData: {
      dailySnapshots: {
        '2026-11-23': snapshot('2026-11-23'),
      } as DailySnapshots,
      selectedGoal: 'cut' as GoalKey,
      onTargetToleranceKcal: 100,
    },
  });
  assert.equal(one.primaryUnit, 'day');

  const none = build('streak', { userData: { dailySnapshots: {} } });
  assert.equal(none.primary, '0');
  assert.equal(none.primaryUnit, 'days');
});

test('resting HR and exercise burn are plain readouts', () => {
  const hr = build('restingHr', { restingHr: 61 });
  assert.equal(hr.primary, '61');
  assert.equal(hr.primaryUnit, 'bpm');
  assert.equal(hr.caption, 'Baseline');
  assert.equal(hr.unit, 'bpm');
  assert.equal(hr.progress, null);

  const emptyHr = build('restingHr');
  assert.equal(emptyHr.primary, '—');
  assert.equal(emptyHr.primaryUnit, '');
  assert.equal(emptyHr.caption, 'No entries yet');

  const burn = build('burn', { exerciseBurn: 340.4 });
  assert.equal(burn.shortLabel, 'Exercise burn');
  assert.equal(burn.primary, '340');
  assert.equal(burn.primaryUnit, 'kcal');
  assert.equal(burn.caption, 'Burned today');
  assert.equal(burn.unit, 'kcal burned');
  assert.equal(burn.progress, null);
  assert.equal(burn.tone, HERO_ACTION_TONES.DEFAULT);
  assert.equal(build('burn').primary, '0');
});

test('neutral metrics stay at the default tone', () => {
  assert.equal(build('balance7d').tone, HERO_ACTION_TONES.DEFAULT);
  assert.equal(build('phase').tone, HERO_ACTION_TONES.DEFAULT);
  assert.equal(build('streak').tone, HERO_ACTION_TONES.DEFAULT);
  assert.equal(build('restingHr').tone, HERO_ACTION_TONES.DEFAULT);
  assert.equal(build('burn').tone, HERO_ACTION_TONES.DEFAULT);
  assert.equal(build('weight').tone, HERO_ACTION_TONES.DEFAULT);
  assert.equal(build('bodyFat').tone, HERO_ACTION_TONES.DEFAULT);
});

test('Resting HR steps aside while heart rate tracking is off', () => {
  const stored = { pill: 'restingHr', left: 'weight', right: 'bodyFat' };
  const off = getHeroAvailability({ heartRateTrackingEnabled: false });

  const slots = resolveHeroSlots(stored, off);
  assert.ok(!Object.values(slots).includes('restingHr'));
  assert.equal(slots.left, 'weight');
  // The stored pick is untouched, so switching tracking back on restores it.
  assert.equal(resolveHeroSlots(stored).pill, 'restingHr');
  // It cannot be picked while tracking is off.
  assert.equal(assignHeroSlot(slots, 'right', 'restingHr', off), slots);
  // A profile saved before the switch existed keeps it available.
  assert.deepEqual(getHeroAvailability({}), {
    bodyFatTrackingEnabled: true,
    heartRateTrackingEnabled: true,
  });
});
