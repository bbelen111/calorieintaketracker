import { normalizeDateKey } from '../data/dateKeys.ts';
import type { DateKey, Untrusted } from '../../types/primitives.ts';

type ClampValue = (value: unknown) => number | null;

export const hasDatedMetricConflict = (
  entries: unknown,
  dateKey: string,
  originalDateKey: string | null = null
): boolean => {
  if (!Array.isArray(entries)) {
    return false;
  }

  return (entries as Untrusted<{ date: string }>[]).some((entry) => {
    if (!entry?.date) {
      return false;
    }
    if (originalDateKey && entry.date === originalDateKey) {
      return false;
    }
    return entry.date === dateKey;
  });
};

export const buildAddMetricDraft = ({
  prefillDate,
  todayDateKey,
  clampValue,
  fallbackValue,
  defaultValue,
}: {
  prefillDate?: string | null;
  todayDateKey: string;
  clampValue: ClampValue;
  fallbackValue?: unknown;
  defaultValue: number;
}): { date: string; value: number } => ({
  date: prefillDate || todayDateKey,
  value: clampValue(fallbackValue) ?? defaultValue,
});

export const buildEditMetricDraft = ({
  entry,
  valueKey,
  todayDateKey,
  clampValue,
  defaultValue,
}: {
  entry: Record<string, unknown> | null | undefined;
  valueKey: string;
  todayDateKey: string;
  clampValue: ClampValue;
  defaultValue: number;
}) => {
  if (!entry) {
    return null;
  }

  const dateKey = normalizeDateKey(entry.date);
  if (!dateKey) {
    return null;
  }

  return {
    date: dateKey,
    value: clampValue(entry[valueKey]) ?? defaultValue,
    originalDate: dateKey,
    isDateLocked: dateKey === todayDateKey,
  };
};

export const validateDatedMetricSave = ({
  date,
  value,
  nextValue,
  clampValue,
  invalidDateError = 'Select a valid date.',
  invalidValueError = 'Select a valid value.',
}: {
  date?: unknown;
  value?: unknown;
  nextValue?: unknown;
  clampValue: ClampValue;
  invalidDateError?: string;
  invalidValueError?: string;
}):
  { ok: false; error: string } | { ok: true; date: DateKey; value: number } => {
  const normalizedDate = normalizeDateKey(date);
  if (!normalizedDate) {
    return { ok: false, error: invalidDateError };
  }

  const sourceValue = Number.isFinite(Number(nextValue)) ? nextValue : value;
  const normalizedValue = clampValue(sourceValue);
  if (normalizedValue == null) {
    return { ok: false, error: invalidValueError };
  }

  return { ok: true, date: normalizedDate, value: normalizedValue };
};
