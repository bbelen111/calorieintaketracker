import { useCallback, useState } from 'react';
import { getTodayDateKey, normalizeDateKey } from '../utils/data/dateKeys.ts';
import {
  buildAddMetricDraft,
  buildEditMetricDraft,
  hasDatedMetricConflict,
  validateDatedMetricSave,
} from '../utils/measurements/datedMetricEntry.ts';
import { isRecord, recordOf } from '../utils/data/typedObject.ts';
import type { DateKey } from '../types/primitives.ts';
import type {
  EntryMode,
  ModalControl,
  RequestConfirmAction,
} from '../types/ui.ts';

interface MetricSession {
  mode: EntryMode;
  date: string;
  value: number;
  originalDate: string | null;
  isDateLocked: boolean;
  error: string;
}

interface MetricEntryCopy {
  invalidDateError?: string;
  invalidValueError?: string;
  overwriteTitle: string;
  overwriteDescription: string;
  overwriteLabel: string;
  overwriteTone: 'default' | 'danger' | 'success';
  editConflictError: string;
}

interface DatedMetricOptions<Key extends string> {
  entries: { date: DateKey }[];
  valueKey: Key;
  clampValue: (value: unknown) => number | null;
  addFallbackValue: number;
  editFallbackValue: number;
  resetFallbackValue: number;
  defaultValue: number;
  modal: ModalControl;
  onSaveEntry: (
    entry: { date: string } & Record<Key, number>,
    originalDate: string | null
  ) => void;
  onDeleteEntry: (date: DateKey) => void;
  onRequestOverwriteConfirm: RequestConfirmAction;
  copy: MetricEntryCopy;
}

export const useDatedMetricEntry = <Key extends string>({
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
}: DatedMetricOptions<Key>) => {
  const { open: showModal, requestClose: hideModal } = modal;
  const [session, setSession] = useState<MetricSession>(() => ({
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
    (prefillDate?: string | null) => {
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
      showModal();
    },
    [addFallbackValue, clampValue, defaultValue, showModal]
  );

  const openEdit = useCallback(
    (entry: object | null | undefined) => {
      const draft = buildEditMetricDraft({
        entry: isRecord(entry) ? entry : null,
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
      showModal();
    },
    [clampValue, editFallbackValue, showModal, valueKey]
  );

  const clearError = useCallback(() => {
    setSession((prev) => (prev.error ? { ...prev, error: '' } : prev));
  }, []);

  const handleDateChange = useCallback((nextDate: string) => {
    setSession((prev) => ({ ...prev, date: nextDate, error: '' }));
  }, []);

  const handleValueChange = useCallback(
    (nextValue: unknown) => {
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
    (nextValue?: unknown) => {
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
          {
            date: result.date,
            ...recordOf([valueKey], () => result.value),
          },
          originalDateKey
        );
        setSession((prev) => (prev.error ? { ...prev, error: '' } : prev));
        hideModal();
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
      hideModal,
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
      hideModal();
      return;
    }

    onDeleteEntry(targetDate);
    hideModal();
  }, [hideModal, onDeleteEntry, session.date, session.originalDate]);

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
