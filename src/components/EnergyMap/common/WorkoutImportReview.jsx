import React from 'react';
import { useUnits } from '../../../hooks/useUnits';
import { formatWorkoutTypeLabel } from '../../../constants/health/workoutTypeMap';
import { mapWorkoutTypeToCardioType } from '../../../utils/sessions/workoutImport';

const formatClock = (epochMs) =>
  new Date(epochMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

const formatMinutes = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
};

const describeHeartRate = (heartRate) => {
  if (!heartRate) {
    return 'Not recorded';
  }
  const { average, max } = heartRate.summary;
  return max ? `avg ${average}, peak ${max} bpm` : `avg ${average} bpm`;
};

/** Cardio-only measurements; a missing one is left out, never shown as 0. */
const getCardioRows = ({ metrics }, { distance, stepLength }) => [
  [
    'Distance',
    metrics.distanceMeters != null &&
      distance.format(metrics.distanceMeters / 1000, { digits: 2 }),
  ],
  [
    'Climb',
    metrics.elevationGainMeters != null &&
      stepLength.formatMeters(metrics.elevationGainMeters, { digits: 0 }),
  ],
  [
    'Top speed',
    metrics.maxSpeedMps != null &&
      distance.formatSpeed(metrics.maxSpeedMps * 3.6),
  ],
  [
    'Average power',
    metrics.avgPowerWatts != null && `${Math.round(metrics.avgPowerWatts)} W`,
  ],
  [
    'Steps',
    metrics.recordedSteps != null && metrics.recordedSteps.toLocaleString(),
  ],
  [
    'Floors climbed',
    metrics.floorsClimbed != null && String(metrics.floorsClimbed),
  ],
];

const getCardioTypeLabel = (workout, cardioTypes) => {
  const key = mapWorkoutTypeToCardioType(
    workout.workoutType,
    cardioTypes,
    workout.isIndoor
  );
  return key ? cardioTypes[key].label : 'No match, keeps your current type';
};

/** Everything one workout would bring into the draft, before it is applied. */
export const WorkoutImportReview = ({ imported, kind, cardioTypes }) => {
  const units = useUnits();
  const { workout, timing, details } = imported;
  const isCardio = kind === 'cardio';
  const rows = [
    ['Logged as', isCardio && getCardioTypeLabel(workout, cardioTypes)],
    ['Time', `${formatClock(workout.startMs)} – ${formatClock(workout.endMs)}`],
    ['Active time', formatMinutes(timing.activeDurationSeconds)],
    ['Paused', timing.pausedSeconds > 0 && formatMinutes(timing.pausedSeconds)],
    ['Heart rate', describeHeartRate(imported.heartRate)],
    ...(isCardio ? getCardioRows(imported, units) : []),
    ['Laps', details.laps.length > 0 && String(details.laps.length)],
    ['Route', Boolean(details.route) && 'Saved with this session'],
    ['Title', imported.title],
    ['Notes', imported.notes],
    ['Source', workout.sourceName],
  ].filter(([, value]) => value);

  return (
    <>
      <p className="mb-3 font-semibold text-foreground">
        {formatWorkoutTypeLabel(workout.workoutType)}
      </p>
      <dl className="max-h-[50vh] divide-y divide-border/60 overflow-y-auto">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex items-start justify-between gap-4 py-2 text-sm"
          >
            <dt className="shrink-0 text-muted">{label}</dt>
            <dd className="min-w-0 text-right font-medium text-foreground wrap-break-word">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
};
