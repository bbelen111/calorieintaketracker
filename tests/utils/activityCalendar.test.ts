import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HealthConnectStatus } from '../../src/constants/health/healthSources.ts';
import {
  ACTIVITY_CALENDAR_FILTERS,
  buildActivityBurnSegments,
  buildActivityCardSummary,
  buildActivityDayDetail,
  buildActivityDayIndex,
  buildTrackedStepsByDateMap,
  filterActivityDayRecords,
  normalizeActivityCalendarFilter,
  summarizeActivityMonth,
} from '../../src/utils/calculations/activityCalendar.ts';
import type {
  CardioSession,
  TrainingSession,
} from '../../src/types/sessions.ts';
import type { StepEntry } from '../../src/types/measurements.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type { UserData } from '../../src/types/userData.ts';

const USER_PROFILE = {
  weight: 75,
  height: 175,
  age: 30,
  gender: 'male',
  stepGoal: 10000,
  epocEnabled: true,
} as Partial<UserData>;

const TRAINING_TYPES = {
  strength: { label: 'Strength Training', caloriesPerHour: 400 },
};

const CARDIO_TYPES = {
  running: {
    label: 'Running',
    met: { light: 7, moderate: 9.8, vigorous: 11.5 },
    ambulatory: true,
  },
};

describe('activityCalendar calculations', () => {
  it('normalizes calendar filters with fallback to all', () => {
    assert.equal(normalizeActivityCalendarFilter('steps'), 'steps');
    assert.equal(normalizeActivityCalendarFilter(' WORKOUT '), 'workout');
    assert.equal(normalizeActivityCalendarFilter('cardio'), 'cardio');
    assert.equal(normalizeActivityCalendarFilter('unknown'), 'all');
    assert.equal(
      normalizeActivityCalendarFilter(null),
      ACTIVITY_CALENDAR_FILTERS.ALL
    );
  });

  it('tracks only stepEntries and live Health Connect steps (never snapshot estimates)', () => {
    const map = buildTrackedStepsByDateMap({
      stepEntries: [
        { date: '2026-03-01', steps: 8200 },
        { date: '2026-03-02', steps: 0 },
        { date: '2026-03-03', steps: 4000 },
      ] as StepEntry[],
      liveStepData: { stepCount: 11250 },
      healthConnectStatus: HealthConnectStatus.CONNECTED,
      todayDateKey: '2026-03-03',
    });

    assert.equal(map.get('2026-03-01' as DateKey), 8200);
    assert.equal(map.has('2026-03-02' as DateKey), false);
    assert.equal(map.get('2026-03-03' as DateKey), 11250);
  });

  it('computes stepProgress (null for 0, capped at 100) and sessionDotKind', () => {
    const dayIndex = buildActivityDayIndex({
      stepEntries: [
        { date: '2026-03-01', steps: 12500 },
        { date: '2026-03-02', steps: 5000 },
      ] as StepEntry[],
      trainingSessions: [
        {
          id: 1,
          date: '2026-03-01',
          type: 'strength',
          activeDurationSeconds: 3600,
          intensity: 'moderate',
        },
        {
          id: 2,
          date: '2026-03-03',
          type: 'strength',
          activeDurationSeconds: 2700,
          intensity: 'vigorous',
        },
      ] as TrainingSession[],
      cardioSessions: [
        {
          id: 3,
          date: '2026-03-01',
          type: 'running',
          activeDurationSeconds: 1800,
          intensity: 'moderate',
        },
        {
          id: 4,
          date: '2026-03-04',
          type: 'running',
          activeDurationSeconds: 2400,
          intensity: 'light',
        },
      ] as CardioSession[],
      trainingTypes: TRAINING_TYPES,
      cardioTypes: CARDIO_TYPES,
      userData: USER_PROFILE,
      stepGoal: 10000,
      todayDateKey: '2026-03-05',
    });

    const day1 = dayIndex.get('2026-03-01' as DateKey);
    assert.equal(day1!.stepProgress, 100);
    assert.equal(day1!.stepGoalMet, true);
    assert.equal(day1!.sessionDotKind, 'both');
    assert.equal(day1!.totalSessions, 2);
    assert.equal(day1!.totalSessionMinutes, 90);
    assert.ok(day1!.totalActiveBurn > 0);

    const day2 = dayIndex.get('2026-03-02' as DateKey);
    assert.equal(day2!.stepProgress, 50);
    assert.equal(day2!.stepGoalMet, false);
    assert.equal(day2!.sessionDotKind, null);

    const day3 = dayIndex.get('2026-03-03' as DateKey);
    assert.equal(day3!.stepProgress, null);
    assert.equal(day3!.sessionDotKind, 'training');

    const day4 = dayIndex.get('2026-03-04' as DateKey);
    assert.equal(day4!.stepProgress, null);
    assert.equal(day4!.sessionDotKind, 'cardio');

    const emptyDetail = buildActivityDayDetail('2026-03-05', {
      userData: USER_PROFILE,
      stepGoal: 10000,
      todayDateKey: '2026-03-05',
    });
    assert.equal(emptyDetail!.hasAnyActivity, false);
    assert.equal(emptyDetail!.stepProgress, null);
    assert.equal(emptyDetail!.sessionDotKind, null);
  });

  it('summarizes a month up to todayDateKey excluding future days', () => {
    const dayIndex = buildActivityDayIndex({
      stepEntries: [
        { date: '2026-03-01', steps: 10000 },
        { date: '2026-03-02', steps: 6000 },
        { date: '2026-03-20', steps: 15000 }, // future relative to todayDateKey
      ] as StepEntry[],
      trainingSessions: [
        {
          id: 1,
          date: '2026-03-01',
          type: 'strength',
          activeDurationSeconds: 3600,
        },
      ] as TrainingSession[],
      cardioSessions: [
        {
          id: 2,
          date: '2026-03-03',
          type: 'running',
          activeDurationSeconds: 1800,
        },
      ] as CardioSession[],
      trainingTypes: TRAINING_TYPES,
      cardioTypes: CARDIO_TYPES,
      userData: USER_PROFILE,
      stepGoal: 10000,
      todayDateKey: '2026-03-10',
    });

    const summary = summarizeActivityMonth({
      dayIndex,
      year: 2026,
      month: 2, // March (0-indexed)
      todayDateKey: '2026-03-10',
      stepGoal: 10000,
    });

    assert.equal(summary.daysInMonth, 31);
    assert.equal(summary.finishedDays, 9);
    assert.equal(summary.recordedDays, 3);
    assert.equal(summary.activeDays, 3);
    assert.equal(summary.workoutSessions, 1);
    assert.equal(summary.workoutMinutes, 60);
    assert.equal(summary.cardioSessions, 1);
    assert.equal(summary.cardioMinutes, 30);
    assert.equal(summary.stepLoggedDays, 2);
    assert.equal(summary.stepGoalMetDays, 1);
    assert.equal(summary.avgSteps, 8000);
    assert.equal(summary.bestSteps, 10000);
    assert.equal(summary.bestStepDate, '2026-03-01');
    assert.ok(summary.totalStepCalories > 0);
    assert.equal(summary.avgWorkoutMinutes, 60);
    assert.ok(summary.avgWorkoutCalories > 0);
    assert.equal(summary.avgCardioMinutes, 30);
    assert.ok(summary.avgCardioCalories > 0);
  });

  it('counts sessions logged today but leaves its steps and burn until it is over', () => {
    const input = {
      stepEntries: [
        { date: '2026-03-01', steps: 10000 },
        { date: '2026-03-02', steps: 12000 },
      ] as StepEntry[],
      trainingSessions: [
        {
          id: 1,
          date: '2026-03-02',
          type: 'strength',
          activeDurationSeconds: 3600,
        },
      ] as TrainingSession[],
      trainingTypes: TRAINING_TYPES,
      cardioTypes: CARDIO_TYPES,
      userData: USER_PROFILE,
      stepGoal: 10000,
    };
    const summarize = (todayDateKey: string) =>
      summarizeActivityMonth({
        dayIndex: buildActivityDayIndex({ ...input, todayDateKey }),
        year: 2026,
        month: 2,
        todayDateKey,
        stepGoal: 10000,
      });

    const inProgress = summarize('2026-03-02');
    assert.equal(inProgress.workoutSessions, 1);
    assert.equal(inProgress.workoutMinutes, 60);
    assert.equal(inProgress.recordedDays, 2);
    assert.equal(inProgress.finishedDays, 1);
    assert.equal(inProgress.activeDays, 1);
    assert.equal(inProgress.avgSteps, 10000);
    assert.equal(inProgress.stepGoalMetDays, 1);

    const nextDay = summarize('2026-03-03');
    assert.equal(nextDay.workoutSessions, 1);
    assert.equal(nextDay.activeDays, 2);
    assert.equal(nextDay.avgSteps, 11000);
    assert.equal(nextDay.stepGoalMetDays, 2);
    assert.ok(nextDay.totalActiveBurn > inProgress.totalActiveBurn);
  });

  it('builds positive activity burn segments and filters list records per pillar', () => {
    const dayIndex = buildActivityDayIndex({
      stepEntries: [
        { date: '2026-03-01', steps: 10000 },
        { date: '2026-03-02', steps: 4000 },
      ] as StepEntry[],
      trainingSessions: [
        {
          id: 1,
          date: '2026-03-01',
          type: 'strength',
          activeDurationSeconds: 3600,
        },
      ] as TrainingSession[],
      cardioSessions: [
        {
          id: 2,
          date: '2026-03-03',
          type: 'running',
          activeDurationSeconds: 1800,
        },
        {
          id: 3,
          date: '2026-03-20',
          type: 'running',
          activeDurationSeconds: 1800,
        },
      ] as CardioSession[],
      trainingTypes: TRAINING_TYPES,
      cardioTypes: CARDIO_TYPES,
      userData: USER_PROFILE,
      stepGoal: 10000,
      todayDateKey: '2026-03-10',
    });

    const day1 = dayIndex.get('2026-03-01' as DateKey);
    const segmentsWithEpoc = buildActivityBurnSegments(day1, {
      epocEnabled: true,
    });
    assert.deepEqual(
      segmentsWithEpoc.map((s) => s.key),
      ['steps', 'workout', 'epoc']
    );
    const segmentsNoEpoc = buildActivityBurnSegments(day1, {
      epocEnabled: false,
    });
    assert.deepEqual(
      segmentsNoEpoc.map((s) => s.key),
      ['steps', 'workout']
    );

    const allItems = filterActivityDayRecords(dayIndex, {
      filter: 'all',
      todayDateKey: '2026-03-10',
    });
    assert.deepEqual(
      allItems.map((r) => r.date),
      ['2026-03-03', '2026-03-02', '2026-03-01']
    );

    const workoutItems = filterActivityDayRecords(dayIndex, {
      filter: 'workout',
      todayDateKey: '2026-03-10',
    });
    assert.deepEqual(
      workoutItems.map((r) => r.date),
      ['2026-03-01']
    );

    const cardioItems = filterActivityDayRecords(dayIndex, {
      filter: 'cardio',
      todayDateKey: '2026-03-10',
    });
    assert.deepEqual(
      cardioItems.map((r) => r.date),
      ['2026-03-03']
    );

    const stepItems = filterActivityDayRecords(dayIndex, {
      filter: 'steps',
      todayDateKey: '2026-03-10',
    });
    assert.deepEqual(
      stepItems.map((r) => r.date),
      ['2026-03-02', '2026-03-01']
    );
  });

  it('prices steps net of step-based cardio, matching the day resolver', () => {
    const base = {
      stepEntries: [{ date: '2026-03-01', steps: 10000 }],
      trainingSessions: [],
      trainingTypes: TRAINING_TYPES,
      cardioTypes: CARDIO_TYPES,
      userData: USER_PROFILE,
      stepGoal: 10000,
      todayDateKey: '2026-03-10',
    };
    const cardioSessions = [
      {
        id: 1,
        date: '2026-03-01',
        type: 'running',
        activeDurationSeconds: 1800,
        stepOverlapMode: 'manual',
        manualSteps: 4000,
      },
    ];
    const read = (sessions: unknown[]) =>
      buildActivityDayIndex({
        ...base,
        cardioSessions: sessions,
      } as unknown as Parameters<typeof buildActivityDayIndex>[0]).get(
        '2026-03-01' as DateKey
      );
    const gross = read([]);
    const net = read(cardioSessions);

    assert.equal(net!.steps, 10000);
    assert.equal(net!.stepDetails!.deductedSteps, 4000);
    assert.equal(net!.stepDetails!.remainingEstimatedSteps, 6000);
    assert.ok(Math.abs(net!.stepCalories - gross!.stepCalories * 0.6) <= 1);
    assert.ok(
      Math.abs(net!.stepDistanceKm - gross!.stepDistanceKm * 0.6) < 1e-6
    );

    const detail = buildActivityDayDetail('2026-03-01', {
      ...base,
      cardioSessions,
    } as unknown as Parameters<typeof buildActivityDayDetail>[1]);
    assert.equal(detail!.stepCalories, net!.stepCalories);
  });

  it('computes 14-day card summary and consecutive movement streak', () => {
    const dayIndex = buildActivityDayIndex({
      stepEntries: [
        { date: '2026-03-11', steps: 10500 }, // goal met
        { date: '2026-03-12', steps: 4000 }, // below goal, but has training below
        { date: '2026-03-13', steps: 11000 }, // goal met
      ] as StepEntry[],
      trainingSessions: [
        {
          id: 1,
          date: '2026-03-12',
          type: 'strength',
          activeDurationSeconds: 3000,
        },
      ] as TrainingSession[],
      cardioSessions: [],
      trainingTypes: TRAINING_TYPES,
      cardioTypes: CARDIO_TYPES,
      userData: USER_PROFILE,
      stepGoal: 10000,
      todayDateKey: '2026-03-14', // today has nothing yet -> streak ends yesterday (3 days)
    });

    const summary = buildActivityCardSummary({
      dayIndex,
      todayDateKey: '2026-03-14',
      windowDays: 14,
    });

    assert.equal(summary.totalActiveDays, 3);
    assert.equal(summary.firstActiveDate, '2026-03-11');
    assert.equal(summary.days.length, 14);
    assert.equal(summary.days.at(-1)!.date, '2026-03-14');
    assert.equal(summary.streak, 3);
    assert.equal(summary.sessions7, 1);
    assert.equal(summary.minutes7, 50);
    assert.equal(summary.stepGoalHits7, 2);
  });
});
