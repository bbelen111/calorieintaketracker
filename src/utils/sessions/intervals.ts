/** Time intervals `{ startMs, endMs }`, such as the pauses of a workout. */

import type { TimeWindow } from '../../types/sessions.ts';

/** Clipped to the window, in order, with overlapping ones merged. */
export const clipIntervals = (
  intervals: readonly TimeWindow[] | null | undefined,
  windowStartMs: number,
  windowEndMs: number
): TimeWindow[] => {
  const clipped = (intervals ?? [])
    .map(({ startMs, endMs }) => ({
      startMs: Math.max(startMs, windowStartMs),
      endMs: Math.min(endMs, windowEndMs),
    }))
    .filter(({ startMs, endMs }) => endMs > startMs)
    .sort((left, right) => left.startMs - right.startMs);

  const merged: TimeWindow[] = [];
  clipped.forEach((interval) => {
    const last = merged.at(-1);
    if (last && interval.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, interval.endMs);
    } else {
      merged.push(interval);
    }
  });
  return merged;
};

/** Milliseconds of `[startMs, endMs]` covered by non-overlapping intervals. */
export const getOverlapMs = (
  intervals: readonly TimeWindow[],
  startMs: number,
  endMs: number
): number =>
  intervals.reduce(
    (sum, interval) =>
      sum +
      Math.max(
        0,
        Math.min(interval.endMs, endMs) - Math.max(interval.startMs, startMs)
      ),
    0
  );
