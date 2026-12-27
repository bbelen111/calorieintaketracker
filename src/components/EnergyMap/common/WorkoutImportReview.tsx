import React from 'react';
import { useUnits } from '../../../hooks/useUnits';
import { formatWorkoutTypeLabel } from '../../../constants/health/workoutTypeMap';
import { mapWorkoutTypeToCardioType } from '../../../utils/sessions/workoutImport';
import type { CardioTypeCatalog } from '../../../types/sessions.ts';
import type { SessionHeartRateSummary } from '../../../utils/calculations/heartRate.ts';
import type { SessionKind } from '../../../utils/notifications/notificationPlanner.ts';
import type {
  HealthWorkout,
  WorkoutImport,
} from '../../../utils/sessions/workoutImport.ts';
import type { UnitFormatter } from '../../../utils/units/unitFormatter.ts';

/** A label and what to show for it; falsy values are left out. */
type ReviewRow = [label: string, value: string | false | null | undefined];

interface WorkoutImportReviewProps {
  imported: WorkoutImport;
  kind: SessionKind;
  cardioTypes?: CardioTypeCatalog;
}

const formatClock = (epochMs: number) =>
  new Date(epochMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

const formatMinutes = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
};

const describeHeartRate = (heartRate: WorkoutImport['heartRate']) => {
  if (!heartRate) {
    return 'Not recorded';
  }
  const { average, max } = heartRate.summary as SessionHeartRateSummary;
  return max ? `avg ${average}, peak ${max} bpm` : `avg ${average} bpm`;
};

/** Cardio-only measurements; a missing one is left out, never shown as 0. */
const getCardioRows = (
  { metrics }: WorkoutImport,
  { distance, stepLength }: UnitFormatter
): ReviewRow[] => [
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

const getCardioTypeLabel = (
  workout: HealthWorkout,
  cardioTypes: CardioTypeCatalog | undefined
) => {
  const key = mapWorkoutTypeToCardioType(
    workout.workoutType,
    cardioTypes,
    workout.isIndoor
  );
  return key ? cardioTypes![key].label : 'No match, keeps your current type';
};

/** Everything one workout would bring into the draft, before it is applied. */
export const WorkoutImportReview = ({
  imported,
  kind,
  cardioTypes,
}: WorkoutImportReviewProps) => {
  const units = useUnits();
  const { workout, timing, details } = imported;
  const isCardio = kind === 'cardio';
  const rows = (
    [
      ['Logged as', isCardio && getCardioTypeLabel(workout, cardioTypes)],
      [
        'Time',
        `${formatClock(workout.startMs)} – ${formatClock(workout.endMs)}`,
      ],
      ['Active time', formatMinutes(timing.activeDurationSeconds)],
      [
        'Paused',
        timing.pausedSeconds > 0 && formatMinutes(timing.pausedSeconds),
      ],
      ['Heart rate', describeHeartRate(imported.heartRate)],
      ...(isCardio ? getCardioRows(imported, units) : []),
      ['Laps', details.laps!.length > 0 && String(details.laps!.length)],
      ['Route', Boolean(details.route) && 'Saved with this session'],
      ['Title', imported.title],
      ['Notes', imported.notes],
      ['Source', workout.sourceName],
    ] satisfies ReviewRow[]
  ).filter(([, value]) => value);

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
