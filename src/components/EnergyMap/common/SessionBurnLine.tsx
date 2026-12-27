import React from 'react';
import type { ReactNode } from 'react';
import type {
  CardioDetail,
  CardioMetDetail,
  TrainingDetail,
} from '../../../utils/calculations/calculations.ts';
import type { UnitFormatter } from '../../../utils/units/unitFormatter.ts';

interface LineShellProps {
  detail: { typeLabel: string };
  note: string;
  children: ReactNode;
}

interface CardioBurnLineProps {
  detail: CardioDetail;
  units: UnitFormatter;
}

interface TrainingBurnLineProps {
  detail: TrainingDetail;
  units: UnitFormatter;
}

const formatNumber = (value: number, digits: number) =>
  Number.isFinite(value) ? value.toFixed(digits) : '—';

/**
 * One priced session in the Calorie Breakdown: the equation behind its
 * calories, from the pricing result that produced them (`cardioDetails` /
 * `trainingDetails`). Everything shown is net of resting burn.
 */
const LineShell = ({ detail, note, children }: LineShellProps) => (
  <p>
    <strong>{detail.typeLabel}</strong> ({note}): {children}
  </p>
);

const CardioMetLine = ({
  detail,
  units,
}: {
  detail: CardioMetDetail;
  units: UnitFormatter;
}) => {
  const { bodyWeight, energy } = units;
  const calories = detail.calories.toLocaleString();
  // Defined in kg and kcal; converted values are appended.
  return (
    <LineShell detail={detail} note={`${detail.intensityKey} · MET`}>
      ({formatNumber(detail.met, 1)} − 1 resting) ×{' '}
      {formatNumber(detail.weightKg, 1)} kg
      {bodyWeight.unit !== 'kg' &&
        ` (${bodyWeight.format(detail.weightKg, { fixed: 1 })})`}{' '}
      × {formatNumber(detail.durationMinutes / 60, 2)} hr = {calories} kcal
      {energy.isKj && ` (${energy.format(detail.calories)})`}
    </LineShell>
  );
};

export const CardioBurnLine = ({ detail, units }: CardioBurnLineProps) => {
  const { distance, energy, stepLength } = units;
  const total = `${energy.value(detail.calories)} ${energy.unit}`;
  const minutes = Math.round(detail.durationMinutes);

  if (detail.tier === 'met') {
    return <CardioMetLine detail={detail} units={units} />;
  }

  if (detail.tier === 'power') {
    return (
      <LineShell detail={detail} note="power">
        {Math.round(detail.watts)} W × {minutes} min ÷{' '}
        {Math.round(detail.efficiency * 100)}% efficiency = {total}
      </LineShell>
    );
  }

  if (detail.tier === 'distance') {
    const perUnit = detail.levelCost * detail.weightKg * distance.kmPerUnit;
    const climbCalories =
      detail.climbCost * detail.weightKg * detail.climbMeters;
    const speed = distance.formatSpeed(detail.speedMps * 3.6);
    return (
      <LineShell detail={detail} note={`distance · ${speed}`}>
        {distance.format(detail.distanceMeters / 1000, { digits: 2 })} ×{' '}
        {energy.decimal(perUnit, 1)} {energy.unit}/{distance.unit}
        {detail.climbMeters > 0 &&
          ` + ${stepLength.formatMeters(detail.climbMeters, { digits: 0 })} climb (${energy.value(climbCalories)} ${energy.unit})`}{' '}
        = {total}
        {!detail.climbKnown && ', assumed flat'}
      </LineShell>
    );
  }

  if (detail.tier === 'heartRate') {
    return (
      <LineShell
        detail={detail}
        note={`avg HR ${Math.round(detail.heartRate)} bpm${
          detail.vo2Max != null
            ? `, VO2 max ${formatNumber(detail.vo2Max, 1)}`
            : ''
        }`}
      >
        ({energy.decimal(detail.grossPerMinute, 2)} −{' '}
        {energy.decimal(detail.restingPerMinute, 2)} resting) {energy.unit}/min
        × {minutes} min = {total}
      </LineShell>
    );
  }

  return (
    <LineShell detail={detail} note="not enough data">
      {total}
    </LineShell>
  );
};

const describeTrainingEffort = (detail: TrainingDetail) => {
  if (detail.tier === 'heartRate') {
    return `avg HR ${Math.round(detail.heartRate)} bpm · ${detail.heartRatePercent}% ${
      detail.heartRateModel === 'hrr' ? 'HRR' : 'of max'
    }`;
  }
  return detail.tier === 'rpe' ? `RPE ${detail.rpe}` : detail.intensityKey;
};

export const TrainingBurnLine = ({ detail, units }: TrainingBurnLineProps) => {
  const { energy } = units;
  const total = `${energy.value(detail.calories)} ${energy.unit}`;

  if (!detail.tier) {
    return (
      <LineShell detail={detail} note="not enough data">
        {total}
      </LineShell>
    );
  }

  return (
    <LineShell detail={detail} note={describeTrainingEffort(detail)}>
      {energy.value(detail.baseCaloriesPerHour)} {energy.unit}/hr ×{' '}
      {formatNumber(detail.massFactor, 2)} body size ×{' '}
      {formatNumber(detail.effortMultiplier, 2)} effort
      {detail.regionLabel &&
        ` × ${formatNumber(detail.regionMultiplier, 2)} ${detail.regionLabel.toLowerCase()}`}{' '}
      × {Math.round(detail.durationMinutes)} min ÷ 60 = {total}
    </LineShell>
  );
};
