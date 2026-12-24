import React from 'react';
import { OptionalNumberField } from './OptionalNumberField';
import { useUnits } from '../../../hooks/useUnits';
import { setSessionMetric } from '../../../utils/sessions/sessionEdits';

/**
 * Distance, incline and power of a cardio session. Incline and power appear
 * only for the types they can price.
 */
export const CardioMetricFields = ({ session, onChange, cardioType }) => {
  const { distance, stepLength } = useUnits();
  const metrics = session.metrics ?? {};
  const setMetric = (key, value) =>
    onChange(setSessionMetric(session, key, value));
  const climb = metrics.elevationGainMeters;

  return (
    <>
      {/* An incline only matters beside a distance, so the two share a row. */}
      <div className={`grid gap-3 ${cardioType?.gait ? 'grid-cols-2' : ''}`}>
        <OptionalNumberField
          label="Distance"
          unit={distance.unit}
          decimals={2}
          min={0.01}
          max={1000}
          value={
            metrics.distanceMeters == null
              ? null
              : distance.toNumber(metrics.distanceMeters / 1000)
          }
          onChange={(value) =>
            setMetric(
              'distanceMeters',
              value == null ? null : value * distance.kmPerUnit * 1000
            )
          }
        />
        {cardioType?.gait && (
          <OptionalNumberField
            label="Average incline"
            unit="%"
            decimals={1}
            max={50}
            value={metrics.avgInclinePercent}
            onChange={(value) => setMetric('avgInclinePercent', value)}
          />
        )}
      </div>
      {cardioType?.gait && (
        <p className="-mt-2 text-xs text-muted">
          {climb == null
            ? 'Enter 0 for flat ground. With both, distance prices the session instead of heart rate.'
            : `Recorded climb: ${stepLength.formatMeters(climb, { digits: 0 })}. An incline replaces it.`}
        </p>
      )}
      {cardioType?.powerEfficiency && (
        <OptionalNumberField
          label="Average power"
          unit="W"
          min={1}
          max={2000}
          value={metrics.avgPowerWatts}
          onChange={(value) => setMetric('avgPowerWatts', value)}
          hint="Measured watts give the most accurate estimate."
        />
      )}
    </>
  );
};
