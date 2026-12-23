import { normalizeDateKey } from './weight.js';

export const hasDatedMetricConflict = (
  entries,
  dateKey,
  originalDateKey = null
) => {
  if (!Array.isArray(entries)) {
    return false;
  }

  return entries.some((entry) => {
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
}) => ({
  date: prefillDate || todayDateKey,
  value: clampValue(fallbackValue) ?? defaultValue,
});

export const buildEditMetricDraft = ({
  entry,
  valueKey,
  todayDateKey,
  clampValue,
  defaultValue,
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
}) => {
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
