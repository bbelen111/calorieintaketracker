import { useCallback, useState } from 'react';
import { getTodayDateKey } from '../utils/data/dateKeys';
import {
  buildAddMetricDraft,
  buildEditMetricDraft,
  hasDatedMetricConflict,
  validateDatedMetricSave,
} from '../utils/measurements/datedMetricEntry';
import { normalizeDateKey } from '../utils/measurements/weight';

export const useDatedMetricEntry = ({
  entries,
  valueKey,
  clampValue,
  addFallbackValue,
  editFallbackValue,
  resetFallbackValue,
  defaultValue,
  modal,
  onSaveEntry,
  onDeleteEntry,
  onRequestOverwriteConfirm,
  copy,
}) => {
  const [session, setSession] = useState(() => ({
    mode: 'add',
    date: getTodayDateKey(),
    value: clampValue(resetFallbackValue) ?? defaultValue,
    originalDate: null,
    isDateLocked: false,
    error: '',
  }));

  const isModalActive = modal.isOpen || modal.isClosing;

  const mode = isModalActive ? session.mode : 'add';
  const date = isModalActive ? session.date : getTodayDateKey();
  const value = isModalActive
    ? session.value
    : (clampValue(resetFallbackValue) ?? defaultValue);
  const originalDate = isModalActive ? session.originalDate : null;
  const isDateLocked = isModalActive ? session.isDateLocked : false;
  const error = isModalActive ? session.error : '';

  const openAdd = useCallback(
    (prefillDate) => {
      const draft = buildAddMetricDraft({
        prefillDate,
        todayDateKey: getTodayDateKey(),
        clampValue,
        fallbackValue: addFallbackValue,
        defaultValue,
      });

      setSession({
        mode: 'add',
        date: draft.date,
        value: draft.value,
        originalDate: null,
        isDateLocked: false,
        error: '',
      });
      modal.open();
    },
    [addFallbackValue, clampValue, defaultValue, modal]
  );

  const openEdit = useCallback(
    (entry) => {
      const draft = buildEditMetricDraft({
        entry,
        valueKey,
        todayDateKey: getTodayDateKey(),
        clampValue,
        defaultValue: editFallbackValue,
      });
      if (!draft) {
        return;
      }

      setSession({
        mode: 'edit',
        date: draft.date,
        value: draft.value,
        originalDate: draft.originalDate,
        isDateLocked: draft.isDateLocked,
        error: '',
      });
      modal.open();
    },
    [clampValue, editFallbackValue, modal, valueKey]
  );

  const clearError = useCallback(() => {
    setSession((prev) => (prev.error ? { ...prev, error: '' } : prev));
  }, []);

  const handleDateChange = useCallback((nextDate) => {
    setSession((prev) => ({ ...prev, date: nextDate, error: '' }));
  }, []);

  const handleValueChange = useCallback(
    (nextValue) => {
      const sanitized = clampValue(nextValue);
      if (sanitized == null) {
        return;
      }
      setSession((prev) => ({ ...prev, value: sanitized, error: '' }));
    },
    [clampValue]
  );

  // `nextValue` is passed by the entry modal's Save button (the wheel relays
  // drafts on a settle debounce, so the draft state here can lag one settle
  // window behind the picker when Save is tapped right after a flick). Falls
  // back to the draft when called without an argument.
  const handleSave = useCallback(
    (nextValue) => {
      const result = validateDatedMetricSave({
        date: session.date,
        value: session.value,
        nextValue,
        clampValue,
        invalidDateError: copy.invalidDateError,
        invalidValueError: copy.invalidValueError,
      });

      if (!result.ok) {
        setSession((prev) => ({ ...prev, error: result.error }));
        return;
      }

      const originalDateKey =
        session.mode === 'edit' ? session.originalDate : null;
      const hasConflict = hasDatedMetricConflict(
        entries,
        result.date,
        originalDateKey
      );

      const saveEntry = () => {
        onSaveEntry(
          { date: result.date, [valueKey]: result.value },
          originalDateKey
        );
        setSession((prev) => (prev.error ? { ...prev, error: '' } : prev));
        modal.requestClose();
      };

      if (hasConflict) {
        if (session.mode === 'add') {
          onRequestOverwriteConfirm({
            title: copy.overwriteTitle,
            description: copy.overwriteDescription,
            label: copy.overwriteLabel,
            tone: copy.overwriteTone,
            onConfirm: saveEntry,
          });
        } else {
          setSession((prev) => ({ ...prev, error: copy.editConflictError }));
        }
        return;
      }

      saveEntry();
    },
    [
      clampValue,
      copy,
      entries,
      modal,
      onRequestOverwriteConfirm,
      onSaveEntry,
      session.date,
      session.mode,
      session.originalDate,
      session.value,
      valueKey,
    ]
  );

  const handleDelete = useCallback(() => {
    const targetDate = normalizeDateKey(session.originalDate ?? session.date);
    if (!targetDate) {
      modal.requestClose();
      return;
    }

    onDeleteEntry(targetDate);
    modal.requestClose();
  }, [modal, onDeleteEntry, session.date, session.originalDate]);

  return {
    mode,
    date,
    value,
    originalDate,
    isDateLocked,
    error,
    openAdd,
    openEdit,
    handleDateChange,
    handleValueChange,
    handleSave,
    handleDelete,
    clearError,
  };
};
