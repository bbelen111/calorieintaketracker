import { useCallback, useState } from 'react';
import {
  DEFAULT_RESTING_HEART_RATE_BPM,
  normalizeRestingHeartRate,
} from '../constants/health/heartRate.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { normalizeDateKey } from '../utils/measurements/weight.ts';
import type { HeartRateEntry } from '../types/measurements.ts';
import type { EnergyMapActions } from '../types/store.ts';
import type {
  EntryMode,
  ModalControl,
  RequestConfirmAction,
} from '../types/ui.ts';

interface RestingHeartRateDraft {
  version: number;
  mode: EntryMode;
  date: string | null;
  originalDate: string | null;
  bpm: number;
  error: string;
}

export const useRestingHeartRateEntry = ({
  modal,
  getHeartRateEntries,
  onSaveManualRestingHeartRate,
  onRequestConfirmAction,
}: {
  modal: ModalControl;
  getHeartRateEntries: () => HeartRateEntry[] | null | undefined;
  onSaveManualRestingHeartRate: EnergyMapActions['setManualRestingHeartRate'];
  onRequestConfirmAction: RequestConfirmAction;
}) => {
  const { open: openModal, requestClose: closeModal } = modal;

  // The entry draft follows the weight / body fat entry modals (`mode`, `date`,
  // `originalDate`, `error`); the sheet is also keyed by `version` so each open
  // starts with fresh camera state.
  const [entry, setEntry] = useState<RestingHeartRateDraft>({
    version: 0,
    mode: 'add',
    date: null,
    originalDate: null,
    bpm: DEFAULT_RESTING_HEART_RATE_BPM,
    error: '',
  });

  // Same split as the weight modal: "Log" entry points ALWAYS open an add for
  // the given day (today when none) — a day with an existing manual reading is
  // caught by the overwrite confirm on save — while re-tapping a point / card
  // opens an edit (date locked, delete offered) of that day's MANUAL reading.
  // Watch-only days are never edited; the manual value layers over them.
  const openDraft = useCallback(
    (dateKey: string | null | undefined, wantsEdit: boolean) => {
      const date = normalizeDateKey(dateKey) ?? getTodayDateKey();
      const existing =
        (getHeartRateEntries() ?? []).find(
          (candidate) => candidate?.date === date
        ) ?? null;
      const isEdit = wantsEdit && existing?.restingHrMethod === 'manual';

      setEntry((previous) => ({
        version: previous.version + 1,
        mode: isEdit ? 'edit' : 'add',
        date,
        originalDate: isEdit ? date : null,
        bpm:
          normalizeRestingHeartRate(existing?.restingHr) ??
          DEFAULT_RESTING_HEART_RATE_BPM,
        error: '',
      }));
      openModal();
    },
    [getHeartRateEntries, openModal]
  );

  const openAdd = useCallback(
    (dateKey?: string | null) => openDraft(dateKey, false),
    [openDraft]
  );

  const openEdit = useCallback(
    (dateKey?: string | null) => openDraft(dateKey, true),
    [openDraft]
  );

  // `nextBpm` is the entry modal's live wheel value (the draft relays on a
  // settle debounce, so it can lag one settle window behind). Falls back to
  // the draft when omitted.
  const handleSave = useCallback(
    (nextBpm?: unknown) => {
      const normalizedDate = normalizeDateKey(entry.date);
      if (!normalizedDate) {
        setEntry((previous) => ({
          ...previous,
          error: 'Select a valid date.',
        }));
        return;
      }

      const normalizedBpm = normalizeRestingHeartRate(
        Number.isFinite(Number(nextBpm)) ? nextBpm : entry.bpm
      );
      if (normalizedBpm == null) {
        setEntry((previous) => ({
          ...previous,
          error: 'Select a valid resting heart rate.',
        }));
        return;
      }

      const originalDateKey = entry.mode === 'edit' ? entry.originalDate : null;
      // Only a manual reading is something to overwrite: a watch reading is
      // never replaced, the manual value simply takes precedence over it.
      const hasConflict =
        normalizedDate !== originalDateKey &&
        (getHeartRateEntries() ?? []).some(
          (candidate) =>
            candidate?.date === normalizedDate &&
            candidate.restingHrMethod === 'manual'
        );

      const saveEntry = () => {
        onSaveManualRestingHeartRate(normalizedDate, normalizedBpm);
        closeModal();
      };

      if (hasConflict) {
        onRequestConfirmAction({
          title: 'Overwrite resting heart rate?',
          description:
            'A manual reading already exists for this date. Do you want to overwrite it?',
          label: 'Overwrite',
          tone: 'default',
          onConfirm: saveEntry,
        });
        return;
      }

      saveEntry();
    },
    [
      closeModal,
      entry.bpm,
      entry.date,
      entry.mode,
      entry.originalDate,
      getHeartRateEntries,
      onRequestConfirmAction,
      onSaveManualRestingHeartRate,
    ]
  );

  const handleDelete = useCallback(() => {
    const targetDate = normalizeDateKey(entry.originalDate ?? entry.date);
    if (targetDate) {
      onSaveManualRestingHeartRate(targetDate, null);
    }
    closeModal();
  }, [
    closeModal,
    entry.date,
    entry.originalDate,
    onSaveManualRestingHeartRate,
  ]);

  const handleDateChange = useCallback((value: string) => {
    if (!value) {
      return;
    }
    setEntry((previous) => ({
      ...previous,
      date: value,
      error: '',
    }));
  }, []);

  const handleBpmChange = useCallback((value: unknown) => {
    const sanitized = normalizeRestingHeartRate(value);
    if (sanitized == null) {
      return;
    }
    setEntry((previous) => ({
      ...previous,
      bpm: sanitized,
      error: '',
    }));
  }, []);

  return {
    entry,
    openAdd,
    openEdit,
    handleSave,
    handleDelete,
    handleDateChange,
    handleBpmChange,
  };
};
