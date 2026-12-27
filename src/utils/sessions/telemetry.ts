import { keysOf } from '../data/typedObject.ts';
import type {
  SessionTelemetry,
  TelemetryChannel,
  TelemetrySample,
  TimeWindow,
} from '../../types/sessions.ts';

/**
 * Downsamples a workout's raw series into one shared time base (pure;
 * Node-tested in tests/utils/telemetry.test.ts).
 *
 * `t` is active seconds since the start. Every unpaused segment is averaged
 * into buckets of its own, so no bucket mixes the two sides of a pause, and an
 * all-null row marks each pause so a chart breaks its line there.
 */
const MAX_POINTS = 720;
const MIN_INTERVAL_SECONDS = 5;
/** A longer silence between two samples is a gap, not a steady value. */
const MAX_SAMPLE_GAP_SECONDS = 30;
/** An average must describe most of the session to stand for all of it. */
const MIN_AVERAGE_COVERAGE = 0.8;

const CHANNEL_DECIMALS: Record<TelemetryChannel, number> = {
  hr: 0,
  speedMps: 2,
  altitudeM: 1,
  powerW: 0,
};

const roundTo = (value: number, decimals: number): number =>
  Number(value.toFixed(decimals));

/** The stretches between pauses, in order. `pauses` are clipped and sorted. */
export const getActiveSegments = (
  { startMs, endMs }: TimeWindow,
  pauses: readonly TimeWindow[]
): TimeWindow[] => {
  const segments: TimeWindow[] = [];
  let from = startMs;
  pauses.forEach((pause) => {
    if (pause.startMs > from) {
      segments.push({ startMs: from, endMs: pause.startMs });
    }
    from = pause.endMs;
  });
  if (endMs > from) {
    segments.push({ startMs: from, endMs });
  }
  return segments;
};

const getActiveSeconds = (segments: readonly TimeWindow[]): number =>
  segments.reduce((sum, { startMs, endMs }) => sum + endMs - startMs, 0) / 1000;

const isKnown = ([, value]: TelemetrySample): boolean => Number.isFinite(value);

const samplesWithin = (
  samples: readonly TelemetrySample[],
  { startMs, endMs }: TimeWindow
): TelemetrySample[] =>
  samples.filter(
    (sample) => isKnown(sample) && sample[0] >= startMs && sample[0] <= endMs
  );

const averageIntoBuckets = (
  samples: readonly TelemetrySample[],
  segment: TimeWindow,
  intervalMs: number,
  bucketCount: number
): (number | null)[] => {
  const sums = new Array<number>(bucketCount).fill(0);
  const counts = new Array<number>(bucketCount).fill(0);
  samplesWithin(samples, segment).forEach(([timeMs, value]) => {
    const index = Math.min(
      bucketCount - 1,
      Math.floor((timeMs - segment.startMs) / intervalMs)
    );
    sums[index] += value;
    counts[index] += 1;
  });
  return sums.map((sum, index) =>
    counts[index] > 0 ? sum / counts[index] : null
  );
};

/**
 * @param segments from `getActiveSegments`
 * @param series raw
 *   `[timeMs, value]` samples per telemetry channel
 */
export const buildTelemetry = (
  segments: readonly TimeWindow[],
  series: Partial<Record<TelemetryChannel, readonly TelemetrySample[]>>
): SessionTelemetry | null => {
  const tracks = keysOf(CHANNEL_DECIMALS).flatMap((channel) => {
    const samples = series[channel];
    const values: (number | null)[] = [];
    return samples?.some(isKnown) ? [{ channel, samples, values }] : [];
  });
  if (tracks.length === 0 || segments.length === 0) {
    return null;
  }

  const sampleIntervalSeconds = Math.max(
    MIN_INTERVAL_SECONDS,
    Math.ceil(getActiveSeconds(segments) / MAX_POINTS)
  );
  const intervalMs = sampleIntervalSeconds * 1000;
  const telemetry: SessionTelemetry = { sampleIntervalSeconds, t: [] };
  tracks.forEach(({ channel, values }) => {
    telemetry[channel] = values;
  });

  let offsetSeconds = 0;
  segments.forEach((segment, segmentIndex) => {
    if (segmentIndex > 0) {
      telemetry.t.push(Math.round(offsetSeconds));
      tracks.forEach(({ values }) => values.push(null));
    }
    const lengthMs = segment.endMs - segment.startMs;
    const bucketCount = Math.max(1, Math.ceil(lengthMs / intervalMs));
    for (let index = 0; index < bucketCount; index += 1) {
      telemetry.t.push(
        Math.round(offsetSeconds + index * sampleIntervalSeconds)
      );
    }
    tracks.forEach(({ channel, samples, values }) => {
      averageIntoBuckets(samples, segment, intervalMs, bucketCount).forEach(
        (value) =>
          values.push(
            value == null ? null : roundTo(value, CHANNEL_DECIMALS[channel])
          )
      );
    });
    offsetSeconds += lengthMs / 1000;
  });
  return telemetry;
};

/**
 * Time-weighted average over active time, or `null` when the samples cover too
 * little of it: ten minutes of power must not price an hour.
 */
export const averageOverActiveTime = (
  segments: readonly TimeWindow[],
  samples: readonly TelemetrySample[]
): number | null => {
  let area = 0;
  let coveredSeconds = 0;
  segments.forEach((segment) => {
    const points = samplesWithin(samples, segment);
    for (let index = 1; index < points.length; index += 1) {
      const seconds = (points[index][0] - points[index - 1][0]) / 1000;
      if (seconds > 0 && seconds <= MAX_SAMPLE_GAP_SECONDS) {
        area += ((points[index][1] + points[index - 1][1]) / 2) * seconds;
        coveredSeconds += seconds;
      }
    }
  });
  return coveredSeconds > 0 &&
    coveredSeconds >= getActiveSeconds(segments) * MIN_AVERAGE_COVERAGE
    ? roundTo(area / coveredSeconds, 1)
    : null;
};
