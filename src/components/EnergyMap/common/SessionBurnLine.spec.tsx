import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { cardioTypes } from '../../../constants/cardio/cardioTypes';
import { calculateCalorieBreakdown } from '../../../utils/calculations/calculations';
import { createUnitFormatter } from '../../../utils/units/unitFormatter';
import { CardioBurnLine, TrainingBurnLine } from './SessionBurnLine';
import type {
  CardioSession,
  TrainingSession,
} from '../../../types/sessions.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { UserDataInput } from '../../../types/userData.ts';

const DATE = '2026-03-10' as DateKey;
const METRIC = createUnitFormatter({
  bodyWeight: 'kg',
  height: 'cm',
  distance: 'km',
  foodWeight: 'g',
  energy: 'kcal',
});
const IMPERIAL = createUnitFormatter({
  bodyWeight: 'lb',
  height: 'ft',
  distance: 'mi',
  foodWeight: 'oz',
  energy: 'kJ',
});

const breakdownOf = (sessions: UserDataInput) =>
  calculateCalorieBreakdown({
    steps: 0,
    bmr: 1699,
    dateKey: DATE,
    cardioTypes,
    trainingTypes: { lift: { label: 'Lift', caloriesPerHour: 220 } },
    userData: {
      age: 30,
      weight: 75,
      height: 175,
      gender: 'male',
      ...sessions,
    },
  });

const cardioText = (session: object, units = METRIC) => {
  const breakdown = breakdownOf({
    cardioSessions: [
      { date: DATE, activeDurationSeconds: 3600, ...session } as CardioSession,
    ],
  });
  const { container } = render(
    <CardioBurnLine detail={breakdown.cardioDetails[0]} units={units} />
  );
  return container.textContent;
};

const trainingText = (session: object) => {
  const breakdown = breakdownOf({
    trainingSessions: [
      {
        date: DATE,
        type: 'lift',
        activeDurationSeconds: 3600,
        ...session,
      } as TrainingSession,
    ],
  });
  const { container } = render(
    <TrainingBurnLine detail={breakdown.trainingDetails[0]} units={METRIC} />
  );
  return container.textContent;
};

describe('SessionBurnLine', () => {
  it('names the signal that priced a cardio session', () => {
    expect(cardioText({ type: 'treadmill_walk' })).toBe(
      'Treadmill Walk (moderate · MET): (4.0 − 1 resting) × 75.0 kg × 1.00 hr = 225 kcal'
    );
    expect(
      cardioText({ type: 'bike_outdoor', metrics: { avgPowerWatts: 200 } })
    ).toBe(
      'Outdoor Cycling (power): 200 W × 60 min ÷ 24% efficiency = 717 kcal'
    );
    expect(
      cardioText({
        type: 'treadmill_walk',
        metrics: { distanceMeters: 5800, avgInclinePercent: 5 },
      })
    ).toBe(
      'Treadmill Walk (distance · 5.8 km/h): 5.80 km × 46.5 kcal/km + 290 m climb (196 kcal) = 465 kcal'
    );
    expect(
      cardioText({ type: 'road_run', metrics: { distanceMeters: 10000 } })
    ).toMatch(/= 750 kcal, assumed flat$/);
    expect(
      cardioText({
        type: 'road_run',
        effortType: 'heartRate',
        averageHeartRate: 150,
      })
    ).toBe(
      'Road Running (avg HR 150 bpm): (14.46 − 1.18 resting) kcal/min × 60 min = 797 kcal'
    );
  });

  it('follows the unit preferences', () => {
    const text = cardioText(
      {
        type: 'treadmill_walk',
        metrics: { distanceMeters: 5800, avgInclinePercent: 5 },
      },
      IMPERIAL
    );
    expect(text).toContain('3.60 mi');
    expect(text).toContain('951 ft climb');
    expect(text).not.toMatch(/kcal|km/);
  });

  it('shows every multiplier of a training session', () => {
    expect(trainingText({ rpe: 8, bodyRegion: 'lower' })).toBe(
      'Lift (RPE 8): 220 kcal/hr × 1.00 body size × 1.05 effort × 1.15 lower × 60 min ÷ 60 = 266 kcal'
    );
    expect(
      trainingText({ effortType: 'heartRate', averageHeartRate: 140 })
    ).toContain('avg HR 140 bpm · 75% of max');
  });
});
