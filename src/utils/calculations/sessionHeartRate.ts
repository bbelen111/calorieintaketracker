/**
 * Heart-rate fields on cardio / training sessions (pure; Node-tested in
 * tests/utils/sessionHeartRate.test.ts).
 *
 * Optional session fields (all absent for intensity sessions):
 * - `averageHeartRate` (canonical, priced) — whole bpm, 60-220
 * - `maxHeartRate` — the session's peak (feeds the observed-max estimate)
 * - `heartRateSource` — 'manual' | 'healthConnect' | 'ble'
 * - `heartRateCoverage` — 0..1 share of the session the samples covered
 * - `heartRateZoneSeconds` — [z1..z5] seconds
 * - `healthWorkoutId` — the imported workout's platform id (dedupes imports)
 */
import {
  SESSION_HEART_RATE_SOURCES,
  normalizeDailyHeartRate,
  normalizeSessionHeartRate,
} from '../../constants/health/heartRate.ts';
import type {
  HeartRateSource,
  SessionDraft,
  TimeWindow,
} from '../../types/sessions.ts';

type DetailField =
  | 'maxHeartRate'
  | 'heartRateSource'
  | 'heartRateCoverage'
  | 'heartRateZoneSeconds';

/** What a watch read or a live recording reports; either spelling is used. */
export interface HeartRateSummary {
  average?: number | null;
  averageHeartRate?: number | null;
  max?: number | null;
  maxHeartRate?: number | null;
  coverage?: number | null;
  zoneSeconds?: number[] | null;
}

/** A finished live recording, ready to fill a session form. */
export interface LiveRecordingSummary extends HeartRateSummary {
  kind: 'cardio' | 'training';
  startedAt: number;
  startTime: string;
  durationMinutes: number;
}

const DETAIL_FIELDS: DetailField[] = [
  'maxHeartRate',
  'heartRateSource',
  'heartRateCoverage',
  'heartRateZoneSeconds',
];

const omitFields = <S extends SessionDraft>(
  session: S,
  fields: (keyof SessionDraft)[]
): S => {
  const next = { ...session };
  fields.forEach((field) => {
    delete next[field];
  });
  return next;
};

/** The user typed / picked an average: drop the wearable details it replaces. */
export const applyManualHeartRate = <S extends SessionDraft>(
  session: S,
  bpm: S['averageHeartRate']
): S => ({
  ...omitFields(session, DETAIL_FIELDS),
  averageHeartRate: bpm,
  heartRateSource: 'manual',
});

/**
 * Fills a draft from a wearable / sensor summary (readSessionHeartRate or a
 * live recording). Switches the draft to heart-rate effort.
 */
export const applyHeartRateSummary = <S extends SessionDraft>(
  session: S,
  summary: HeartRateSummary | null | undefined,
  source: unknown
): S => {
  const average = normalizeSessionHeartRate(
    summary?.average ?? summary?.averageHeartRate
  );
  if (average == null) {
    return session;
  }
  const next = {
    ...omitFields(session, DETAIL_FIELDS),
    effortType: 'heartRate',
    averageHeartRate: average,
    heartRateSource: SESSION_HEART_RATE_SOURCES.includes(
      source as HeartRateSource
    )
      ? source
      : 'manual',
  };
  const max = normalizeDailyHeartRate(summary?.max ?? summary?.maxHeartRate);
  if (max != null) {
    next.maxHeartRate = max;
  }
  const coverage = Number(summary?.coverage);
  if (Number.isFinite(coverage) && coverage >= 0 && coverage <= 1) {
    next.heartRateCoverage = coverage;
  }
  if (
    Array.isArray(summary?.zoneSeconds) &&
    summary.zoneSeconds.length === 5 &&
    summary.zoneSeconds.every((value) => Number.isFinite(value) && value >= 0)
  ) {
    next.heartRateZoneSeconds = summary.zoneSeconds.map((value) =>
      Math.round(value)
    );
  }
  return next;
};

/** Switching a draft to intensity effort removes every heart-rate field. */
export const clearHeartRateFields = <S extends SessionDraft>(session: S): S =>
  omitFields(session, [...DETAIL_FIELDS, 'averageHeartRate']);

/**
 * Validates the optional heart-rate detail fields on a saved session
 * (orchestrator sanitizers + storage load). Invalid values are dropped, never
 * clamped; the canonical `averageHeartRate` is validated by the caller.
 */
export const sanitizeSessionHeartRateDetails = <S extends SessionDraft>(
  session: S
): S => {
  const next = { ...session };
  const max = normalizeDailyHeartRate(next.maxHeartRate);
  if (max == null) {
    delete next.maxHeartRate;
  } else {
    next.maxHeartRate = max;
  }
  if (
    !SESSION_HEART_RATE_SOURCES.includes(
      next.heartRateSource as HeartRateSource
    )
  ) {
    delete next.heartRateSource;
  }
  const coverage = Number(next.heartRateCoverage);
  if (!(Number.isFinite(coverage) && coverage >= 0 && coverage <= 1)) {
    delete next.heartRateCoverage;
  }
  if (!(
    Array.isArray(next.heartRateZoneSeconds) &&
    next.heartRateZoneSeconds.length === 5 &&
    next.heartRateZoneSeconds.every(
      (value) => Number.isFinite(value) && value >= 0
    )
  )) {
    delete next.heartRateZoneSeconds;
  }
  if (
    typeof next.healthWorkoutId !== 'string' ||
    !next.healthWorkoutId.trim()
  ) {
    delete next.healthWorkoutId;
  }
  return next;
};

/**
 * [start, end] epoch ms of a draft from its date + start time + duration, or
 * null when incomplete. `durationMinutes` is minutes for cardio, the caller
 * converts training hours.
 */
export const resolveDraftWindow = ({
  dateKey,
  startTime,
  durationMinutes,
}: {
  dateKey: unknown;
  startTime: unknown;
  durationMinutes: unknown;
}): TimeWindow | null => {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey ?? ''));
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(
    String(startTime ?? '').trim()
  );
  const minutes = Number(durationMinutes);
  if (!dateMatch || !timeMatch || !Number.isFinite(minutes) || minutes <= 0) {
    return null;
  }
  const start = new Date(
    Number(dateMatch[1]),
    Number(dateMatch[2]) - 1,
    Number(dateMatch[3]),
    Number(timeMatch[1]),
    Number(timeMatch[2])
  ).getTime();
  return { startMs: start, endMs: start + minutes * 60_000 };
};
