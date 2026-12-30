/**
 * Display helpers for heart-rate values (presentation only; the numbers come
 * from utils/calculations/heartRate.ts and the stored entries).
 */

const RESTING_METHOD_LABELS: Record<string, string> = {
  device: 'watch',
  manual: 'manual',
  estimated: 'estimated',
};

/** 'watch' | 'manual' | 'estimated' | null */
export const describeRestingHrMethod = (
  method: string | null | undefined
): string | null => RESTING_METHOD_LABELS[method ?? ''] ?? null;

const SESSION_SOURCE_LABELS: Record<string, string> = {
  healthConnect: 'From watch',
  ble: 'From sensor',
  file: 'From a file',
  manual: 'Entered',
};

export const describeSessionHeartRateSource = (
  source: string | null | undefined
): string | null => SESSION_SOURCE_LABELS[source ?? ''] ?? null;

const MAX_SOURCE_LABELS: Record<string, string> = {
  custom: 'custom',
  observed: 'observed',
  predicted: 'age-predicted',
};

export const describeMaxHrSource = (
  source: string | null | undefined
): string => MAX_SOURCE_LABELS[source ?? ''] ?? '';

/** "+2.4 bpm" / "-3 bpm" / "0 bpm" (uncoloured by design). */
export const formatSignedBpm = (value: unknown): string => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return '';
  }
  const rounded = Math.round(numeric * 10) / 10;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '-' : '';
  return `${sign}${Math.abs(rounded)} bpm`;
};

/** "12:34" mm:ss, or "1:02:03" past an hour. */
export const formatElapsed = (totalSeconds: unknown): string => {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  const mm = String(minutes).padStart(hours ? 2 : 1, '0');
  const ss = String(remainder).padStart(2, '0');
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
};
