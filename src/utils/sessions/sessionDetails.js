/**
 * The lazy detail record of one session: pauses, laps, telemetry curves and
 * GPS route (pure; Node-tested in tests/utils/sessionDetails.test.js).
 *
 * Everything written to the `sessionDetails` table goes through
 * `normalizeSessionDetails`, including records read from a backup file, so a
 * reader can trust the shape. A part that is missing or unusable is absent.
 */
const TELEMETRY_CHANNELS = ['hr', 'speedMps', 'altitudeM', 'powerW'];
const LAP_NUMBER_FIELDS = [
  'distanceMeters',
  'avgHeartRate',
  'avgSpeedMps',
  'elevationGainMeters',
  'avgPowerWatts',
];
const BOUND_FIELDS = ['minLat', 'maxLat', 'minLng', 'maxLng'];

const asArray = (value) => (Array.isArray(value) ? value : []);
const isPositive = (value) => Number.isFinite(value) && value > 0;

const normalizePauses = (pauses) =>
  asArray(pauses)
    .filter(
      (pause) =>
        isPositive(pause?.pausedAt) &&
        Number.isFinite(pause?.resumedAt) &&
        pause.resumedAt > pause.pausedAt
    )
    .map(({ pausedAt, resumedAt }) => ({ pausedAt, resumedAt }));

const normalizeLaps = (laps) =>
  asArray(laps)
    .filter(
      (lap) =>
        isPositive(lap?.durationSeconds) &&
        Number.isFinite(lap.startOffsetSeconds) &&
        lap.startOffsetSeconds >= 0
    )
    .map((lap, index) => {
      const next = {
        index,
        startOffsetSeconds: lap.startOffsetSeconds,
        durationSeconds: lap.durationSeconds,
      };
      if (typeof lap.kind === 'string') {
        next.kind = lap.kind;
      }
      LAP_NUMBER_FIELDS.forEach((field) => {
        if (Number.isFinite(lap[field])) {
          next[field] = lap[field];
        }
      });
      return next;
    });

const normalizeTelemetry = (telemetry) => {
  const t = asArray(telemetry?.t);
  if (t.length === 0 || !t.every(Number.isFinite)) {
    return null;
  }
  const next = { t };
  if (isPositive(telemetry.sampleIntervalSeconds)) {
    next.sampleIntervalSeconds = telemetry.sampleIntervalSeconds;
  }
  let hasValues = false;
  TELEMETRY_CHANNELS.forEach((channel) => {
    const values = asArray(telemetry[channel]);
    if (values.length === t.length && values.some(Number.isFinite)) {
      next[channel] = values.map((value) =>
        Number.isFinite(value) ? value : null
      );
      hasValues = true;
    }
  });
  return hasValues ? next : null;
};

const normalizeRoute = (route) => {
  const polylines = asArray(route?.polylines).filter(
    (line) => typeof line === 'string' && line.length > 0
  );
  if (
    polylines.length === 0 ||
    !BOUND_FIELDS.every((field) => Number.isFinite(route.bounds?.[field]))
  ) {
    return null;
  }
  const next = {
    polylines,
    bounds: Object.fromEntries(
      BOUND_FIELDS.map((field) => [field, route.bounds[field]])
    ),
  };
  if (typeof route.source === 'string') {
    next.source = route.source;
  }
  return next;
};

/** @returns {object | null} `null` when there is nothing worth storing. */
export const normalizeSessionDetails = (details) => {
  const parts = {
    pauseIntervals: normalizePauses(details?.pauseIntervals),
    laps: normalizeLaps(details?.laps),
    telemetry: normalizeTelemetry(details?.telemetry),
    route: normalizeRoute(details?.route),
  };
  const present = Object.entries(parts).filter(([, part]) =>
    Array.isArray(part) ? part.length > 0 : part
  );
  return present.length > 0 ? Object.fromEntries(present) : null;
};
