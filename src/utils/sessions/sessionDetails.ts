import type { Untrusted } from '../../types/primitives.ts';
import type {
  PauseInterval,
  RouteBounds,
  SessionDetails,
  SessionLap,
  SessionRoute,
  SessionTelemetry,
  TelemetryChannel,
} from '../../types/sessions.ts';

/** A route as found on disk or in a backup file. */
type StoredRoute = Omit<NonNullable<Untrusted<SessionRoute>>, 'bounds'> & {
  bounds?: Partial<RouteBounds>;
};

/**
 * The lazy detail record of one session: pauses, laps, telemetry curves and
 * GPS route (pure; Node-tested in tests/utils/sessionDetails.test.ts).
 *
 * Everything written to the `sessionDetails` table goes through
 * `normalizeSessionDetails`, including records read from a backup file, so a
 * reader can trust the shape. A part that is missing or unusable is absent.
 */
const TELEMETRY_CHANNELS: TelemetryChannel[] = [
  'hr',
  'speedMps',
  'altitudeM',
  'powerW',
];
const LAP_NUMBER_FIELDS = [
  'distanceMeters',
  'avgHeartRate',
  'avgSpeedMps',
  'elevationGainMeters',
  'avgPowerWatts',
] as const;
const BOUND_FIELDS: (keyof RouteBounds)[] = [
  'minLat',
  'maxLat',
  'minLng',
  'maxLng',
];

const asArray = <T = unknown>(value: unknown): T[] =>
  Array.isArray(value) ? (value as T[]) : [];
const isPositive = (value: unknown): value is number =>
  Number.isFinite(value) && value > 0;

const normalizePauses = (pauses: unknown): PauseInterval[] =>
  asArray<Untrusted<PauseInterval>>(pauses)
    .filter(
      (pause): pause is PauseInterval =>
        isPositive(pause?.pausedAt) &&
        Number.isFinite(pause?.resumedAt) &&
        pause.resumedAt > pause.pausedAt
    )
    .map(({ pausedAt, resumedAt }) => ({ pausedAt, resumedAt }));

const normalizeLaps = (laps: unknown): SessionLap[] =>
  asArray<Untrusted<SessionLap>>(laps)
    .filter(
      (lap): lap is SessionLap =>
        isPositive(lap?.durationSeconds) &&
        Number.isFinite(lap.startOffsetSeconds) &&
        lap.startOffsetSeconds >= 0
    )
    .map((lap, index) => {
      const next: SessionLap = {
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

const normalizeTelemetry = (
  telemetry: Untrusted<SessionTelemetry>
): SessionTelemetry | null => {
  const t = asArray<number>(telemetry?.t);
  if (!telemetry || t.length === 0 || !t.every(Number.isFinite)) {
    return null;
  }
  const next: SessionTelemetry = { t };
  if (isPositive(telemetry.sampleIntervalSeconds)) {
    next.sampleIntervalSeconds = telemetry.sampleIntervalSeconds;
  }
  let hasValues = false;
  TELEMETRY_CHANNELS.forEach((channel) => {
    const values = asArray<number | null>(telemetry[channel]);
    if (values.length === t.length && values.some(Number.isFinite)) {
      next[channel] = values.map((value) =>
        Number.isFinite(value) ? value : null
      );
      hasValues = true;
    }
  });
  return hasValues ? next : null;
};

const normalizeRoute = (
  route: StoredRoute | null | undefined
): SessionRoute | null => {
  const polylines = asArray(route?.polylines).filter(
    (line): line is string => typeof line === 'string' && line.length > 0
  );
  const bounds = route?.bounds;
  if (
    polylines.length === 0 ||
    !bounds ||
    !BOUND_FIELDS.every((field) => Number.isFinite(bounds[field]))
  ) {
    return null;
  }
  const next: SessionRoute = {
    polylines,
    bounds: Object.fromEntries(
      BOUND_FIELDS.map((field) => [field, bounds[field]])
    ) as RouteBounds,
  };
  if (typeof route.source === 'string') {
    next.source = route.source;
  }
  return next;
};

/** @returns `null` when there is nothing worth storing. */
export const normalizeSessionDetails = (
  details: Untrusted<SessionDetails>
): SessionDetails | null => {
  const parts = {
    pauseIntervals: normalizePauses(details?.pauseIntervals),
    laps: normalizeLaps(details?.laps),
    telemetry: normalizeTelemetry(
      details?.telemetry as Untrusted<SessionTelemetry>
    ),
    route: normalizeRoute(details?.route as StoredRoute),
  };
  const present = Object.entries(parts).filter(([, part]) =>
    Array.isArray(part) ? part.length > 0 : part
  );
  return present.length > 0 ? Object.fromEntries(present) : null;
};
