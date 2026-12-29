import { TrackerEntryModal } from '../../common/TrackerEntryModal.tsx';
import { HeartRatePicker } from '../pickers/HeartRatePickerModal.tsx';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import {
  DEFAULT_RESTING_HEART_RATE_BPM,
  RESTING_HEART_RATE_MAX_BPM,
  RESTING_HEART_RATE_MIN_BPM,
} from '../../../../constants/health/heartRate.ts';
import { describeRestingHrMethod } from '../../../../utils/formatting/heartRate.ts';
import type { TrackerEntryProps } from '../../common/TrackerEntryModal.tsx';
import type { HeartRateEntry } from '../../../../types/measurements.ts';

interface RestingHeartRateEntryModalProps extends TrackerEntryProps {
  bpm: number | string | null | undefined;
  entries?: HeartRateEntry[];
  onBpmChange?: (bpm: number) => void;
}

const findEntryForDate = (
  entries: HeartRateEntry[] | null | undefined,
  dateKey: string | null | undefined
) =>
  (Array.isArray(entries) ? entries : []).find(
    (entry) => entry?.date === dateKey
  ) ?? null;

/**
 * Morning resting heart rate (manual), for one date.
 *
 * A thin wrapper over the shared `TrackerEntryModal`, exactly like the weight
 * and body fat entry modals: add/edit title, date locked while editing,
 * confirmed delete, error line and settle-relayed wheel drafts all come from
 * the shell, and the draft (`mode` / `date` / `bpm` / `error`) is owned by the
 * orchestrator. What is specific here: the wheel's bounds, the note about what
 * the day already holds (a watch reading is never overwritten — a manual one
 * is layered over it, and deleting the manual reading only removes that).
 */
export const RestingHeartRateEntryModal = ({
  isOpen,
  isClosing,
  mode = 'add',
  date,
  bpm,
  entries = [],
  markedDates = null,
  error,
  onDateChange,
  onBpmChange,
  onCancel,
  onSave,
  onDelete,
}: RestingHeartRateEntryModalProps) => {
  const existingEntry = findEntryForDate(entries, date);
  const methodLabel = describeRestingHrMethod(existingEntry?.restingHrMethod);

  return (
    <TrackerEntryModal
      isOpen={isOpen}
      isClosing={isClosing}
      mode={mode}
      title={
        mode === 'edit' ? 'Edit Resting Heart Rate' : 'Add Resting Heart Rate'
      }
      unitLabel="BPM"
      value={bpm}
      onValueChange={onBpmChange}
      Picker={HeartRatePicker}
      pickerProps={{
        value: bpm,
        min: RESTING_HEART_RATE_MIN_BPM,
        max: RESTING_HEART_RATE_MAX_BPM,
        defaultValue: DEFAULT_RESTING_HEART_RATE_BPM,
      }}
      date={date}
      onDateChange={onDateChange}
      dateMax={getTodayDateKey()}
      markedDates={markedDates}
      dateNote={
        methodLabel && existingEntry?.restingHr != null ? (
          <p className="text-muted text-xs mt-1">
            This day: current {existingEntry.restingHr} bpm ({methodLabel})
          </p>
        ) : null
      }
      error={error}
      deleteTitle="Delete resting heart rate?"
      deleteDescription="This removes your manual reading for the selected day. A watch reading, if there is one, will show again."
      onCancel={onCancel}
      onSave={onSave}
      onDelete={onDelete}
    />
  );
};
