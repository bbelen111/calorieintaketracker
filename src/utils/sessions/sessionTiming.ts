/**
 * The one owner of cardio / training session timing (pure; Node-tested in
 * tests/utils/sessionTiming.test.js).
 *
 * Stored on every session:
 * - `activeDurationSeconds` — time actually spent working; the only duration
 *   any burn, EPOC or step formula may use
 * - `pausedSeconds` — mid-session pauses
 * - `elapsedDurationSeconds`, `endedAt` — always derived from the two above
 *
 * Read durations through the getters here, never through a session field, so
 * units can never drift between the two session types again.
 */
import {
  deriveSessionTimestamps,
  getDateKeyFromEpochMs,
  getTimeOfDayFromEpochMs,
} from '../formatting/time.ts';
import type { Untrusted } from '../../types/primitives.ts';
import type {
  AnySessionFields,
  CardioMetrics,
  SessionDraft,
  SessionTiming,
  TimeWindow,
} from '../../types/sessions.ts';

/** A stored, imported or half-filled session; the getters validate it. */
export type TimedSession = Untrusted<
  Pick<AnySessionFields, keyof SessionTiming | 'date'>
>;

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

const toWholeSeconds = (value: unknown): number => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : 0;
};

export const getSessionActiveSeconds = (session: TimedSession): number =>
  toWholeSeconds(session?.activeDurationSeconds);

/** Active minutes, unrounded (round only for display). */
export const getSessionActiveMinutes = (session: TimedSession): number =>
  getSessionActiveSeconds(session) / SECONDS_PER_MINUTE;

export const getSessionActiveHours = (session: TimedSession): number =>
  getSessionActiveSeconds(session) / SECONDS_PER_HOUR;

export const getSessionPausedSeconds = (session: TimedSession): number =>
  toWholeSeconds(session?.pausedSeconds);

/** Wall-clock length: active time plus pauses. */
export const getSessionElapsedSeconds = (session: TimedSession): number =>
  getSessionActiveSeconds(session) + getSessionPausedSeconds(session);

/** When a saved session ran, or `null` when its times are not known. */
export const getSessionWindow = (session: TimedSession): TimeWindow | null => {
  const startMs = Number(session?.startedAt);
  const endMs = Number(session?.endedAt);
  return startMs > 0 && endMs > startMs ? { startMs, endMs } : null;
};

export const minutesToSeconds = (minutes: unknown): number =>
  toWholeSeconds(Number(minutes) * SECONDS_PER_MINUTE);

/**
 * Hours from the duration picker, which rounds to 2 decimals (20 min arrives
 * as 0.33 h). Snapping to the minute recovers what the user picked.
 */
export const hoursToSeconds = (hours: unknown): number =>
  minutesToSeconds(Math.round(Number(hours) * 60));

/**
 * Consistent timing fields for a session. An existing `startedAt` keeps its
 * seconds (imports) as long as it still falls on the session's date and start
 * time; otherwise it is rebuilt from those two.
 */
export const resolveSessionTiming = ({
  date,
  startTime,
  startedAt,
  activeDurationSeconds,
  pausedSeconds,
}: NonNullable<TimedSession>): SessionTiming => {
  const active = toWholeSeconds(activeDurationSeconds);
  const paused = toWholeSeconds(pausedSeconds);
  const elapsed = active + paused;
  const derived = deriveSessionTimestamps({
    dateKey: date,
    timeOfDay: startTime,
    durationMinutes: elapsed / SECONDS_PER_MINUTE,
    fallbackStartedAt: startedAt,
  });
  const recordedStart = Number(startedAt);
  const resolvedStart =
    derived.startedAt != null &&
    getDateKeyFromEpochMs(recordedStart) ===
      getDateKeyFromEpochMs(derived.startedAt) &&
    getTimeOfDayFromEpochMs(recordedStart) === derived.startTime
      ? Math.round(recordedStart)
      : derived.startedAt;

  return {
    startTime: derived.startTime as string,
    startedAt: resolvedStart,
    endedAt: resolvedStart == null ? null : resolvedStart + elapsed * 1000,
    activeDurationSeconds: active,
    pausedSeconds: paused,
    elapsedDurationSeconds: elapsed,
  };
};

/** Same date, start time and active duration? */
export const hasSameSessionTiming = (
  left: TimedSession,
  right: TimedSession
): boolean =>
  left?.date === right?.date &&
  left?.startTime === right?.startTime &&
  getSessionActiveSeconds(left) === getSessionActiveSeconds(right);

/** Counts measured over the session's exact time window. */
const WINDOW_METRICS: (keyof CardioMetrics)[] = [
  'recordedSteps',
  'recordedStepsSource',
  'floorsClimbed',
];

/** Drops counts that only hold for the window they were measured over. */
export const omitWindowMetrics = <S extends SessionDraft>(session: S): S => {
  if (!session?.metrics) {
    return session;
  }
  const metrics = { ...session.metrics };
  WINDOW_METRICS.forEach((key) => {
    delete metrics[key];
  });
  const next = { ...session, metrics };
  if (Object.keys(metrics).length === 0) {
    delete (next as SessionDraft).metrics;
  }
  return next;
};

/**
 * Applies a user's edit of date, start time and/or active duration to a draft.
 * A new duration replaces the recorded active / paused split, and any real
 * change moves the window that imported steps, floors and details describe.
 */
export const applySessionTimingEdit = <S extends SessionDraft>(
  session: S,
  changes: Partial<S>
): S => {
  const next = { ...session, ...changes };
  if (hasSameSessionTiming(session, next)) {
    return next;
  }
  if (getSessionActiveSeconds(session) !== getSessionActiveSeconds(next)) {
    next.pausedSeconds = 0;
  }
  delete next.pendingDetails;
  return omitWindowMetrics(next);
};

/**
 * Load-time upgrade of sessions and favourites saved before
 * `activeDurationSeconds`: both types stored `duration` in minutes, and
 * training carried an `hrBurnModel` for a formula that no longer exists.
 */
export const upgradeLegacySession = <S extends SessionDraft>(session: S): S => {
  if (!session || typeof session !== 'object') {
    return session;
  }
  const { duration, ...rest } = session as S & {
    duration?: unknown;
    hrBurnModel?: unknown;
  };
  delete (rest as { hrBurnModel?: unknown }).hrBurnModel;
  return getSessionActiveSeconds(rest) > 0
    ? (rest as unknown as S)
    : ({
        ...rest,
        activeDurationSeconds: minutesToSeconds(duration),
      } as unknown as S);
};
