import { useMemo } from 'react';
import { OptionalWheelField } from './OptionalWheelField.tsx';
import { SessionFieldHint } from './SessionFormShell.tsx';
import { useUnits } from '../../../hooks/useUnits.ts';
import { setSessionMetric } from '../../../utils/sessions/sessionEdits.ts';
import {
  buildHundredsWheel,
  buildHundredthsWheel,
  buildTenthsWheel,
} from '../../../utils/units/wheelConfigs.ts';
import type { CardioType, SessionDraft } from '../../../types/sessions.ts';
import type { CardioMetrics } from '../../../types/sessions.ts';

interface CardioMetricFieldsProps {
  session: SessionDraft;
  onChange: (session: SessionDraft) => void;
  cardioType?: CardioType | null;
}

const MAX_WHEEL_DISTANCE = 300;
const INCLINE_WHEEL = buildTenthsWheel({ min: 0, max: 50 });
const POWER_WHEEL = buildHundredsWheel({ min: 1, max: 2000 });

const formatIncline = (value: number) => `${value}%`;
const formatPower = (value: number) => `${value} W`;

/**
 * Distance, incline and power of a cardio session. Incline and power appear
 * only for the types they can price.
 */
export const CardioMetricFields = ({
  session,
  onChange,
  cardioType,
}: CardioMetricFieldsProps) => {
  const { distance, stepLength } = useUnits();
  const metrics = session.metrics ?? {};
  const setMetric = (key: keyof CardioMetrics, value: number | null) =>
    onChange(setSessionMetric(session, key, value));
  const climb = metrics.elevationGainMeters;
  const shownDistance =
    metrics.distanceMeters == null
      ? null
      : distance.toNumber(metrics.distanceMeters / 1000);
  // An import may be longer than the wheel usually goes.
  const maxDistance = Math.max(
    MAX_WHEEL_DISTANCE,
    Math.ceil(shownDistance ?? 0)
  );
  const distanceWheel = useMemo(
    () => buildHundredthsWheel({ min: 0.01, max: maxDistance }),
    [maxDistance]
  );

  return (
    <>
      <div>
        {/* An incline only matters beside a distance, so the two share a row. */}
        <div className={`grid gap-3 ${cardioType?.gait ? 'grid-cols-2' : ''}`}>
          <OptionalWheelField
            label="Distance"
            decimals={2}
            config={distanceWheel}
            startAt={5}
            format={(value) => `${value} ${distance.unit}`}
            value={shownDistance}
            onChange={(value) =>
              setMetric(
                'distanceMeters',
                value == null ? null : value * distance.kmPerUnit * 1000
              )
            }
          />
          {cardioType?.gait && (
            <OptionalWheelField
              label="Average incline"
              decimals={1}
              config={INCLINE_WHEEL}
              startAt={0}
              format={formatIncline}
              value={metrics.avgInclinePercent}
              onChange={(value) => setMetric('avgInclinePercent', value)}
            />
          )}
        </div>
        {cardioType?.gait && (
          <SessionFieldHint>
            {climb == null
              ? '0% = flat ground. Distance with incline overrides heart rate.'
              : `Recorded climb: ${stepLength.formatMeters(climb, { digits: 0 })}. Overridden by incline.`}
          </SessionFieldHint>
        )}
      </div>
      {cardioType?.powerEfficiency && (
        <div>
          <OptionalWheelField
            label="Average power"
            config={POWER_WHEEL}
            startAt={150}
            format={formatPower}
            value={metrics.avgPowerWatts}
            onChange={(value) => setMetric('avgPowerWatts', value)}
          />
          <SessionFieldHint>
            Average measured output. Overrides all other inputs.
          </SessionFieldHint>
        </div>
      )}
    </>
  );
};
