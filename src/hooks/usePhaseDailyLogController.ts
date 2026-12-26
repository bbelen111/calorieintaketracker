import { useCallback, useMemo, useState } from 'react';
import { getTodayDateKey } from '../utils/data/dateKeys';
import { hasNutritionEntriesForDate } from '../utils/phases/phases';
import type { NutritionData } from '../types/food.ts';
import type { BodyFatEntry, WeightEntry } from '../types/measurements.ts';
import type { PhaseDailyLog } from '../types/phases.ts';
import type { DateKey, EntityId } from '../types/primitives.ts';
import type { EnergyMapActions } from '../types/store.ts';
import type {
  EntryMode,
  ModalControl,
  RequestConfirmAction,
} from '../types/ui.ts';

interface DailyLogDraft extends Pick<
  PhaseDailyLog,
  'weightRef' | 'bodyFatRef' | 'nutritionRef' | 'notes' | 'completed'
> {
  /** Empty until a day is picked. */
  date: DateKey | '';
  mode: EntryMode;
  error: string;
  isDateLocked: boolean;
}

interface PhaseDailyLogOptions {
  modal: ModalControl;
  selectedPhase: { id: EntityId } | null | undefined;
  nutritionData: NutritionData;
  weightEntries: WeightEntry[];
  bodyFatEntries: BodyFatEntry[];
  onAddDailyLog: EnergyMapActions['addDailyLog'];
  onUpdateDailyLog: EnergyMapActions['updateDailyLog'];
  onDeleteDailyLog: EnergyMapActions['deleteDailyLog'];
  onRequestConfirmAction: RequestConfirmAction;
  onNavigateToTrackerDate: (date: DateKey) => void;
}

export const usePhaseDailyLogController = ({
  modal,
  selectedPhase,
  nutritionData,
  weightEntries,
  bodyFatEntries,
  onAddDailyLog,
  onUpdateDailyLog,
  onDeleteDailyLog,
  onRequestConfirmAction,
  onNavigateToTrackerDate,
}: PhaseDailyLogOptions) => {
  const idleState = useMemo<DailyLogDraft>(
    () => ({
      date: getTodayDateKey(),
      weightRef: '',
      bodyFatRef: '',
      nutritionRef: '',
      notes: '',
      completed: false,
      mode: 'add',
      error: '',
      isDateLocked: false,
    }),
    []
  );

  const [formState, setFormState] = useState(idleState);

  const isModalActive = modal.isOpen || modal.isClosing;
  const state = isModalActive ? formState : idleState;

  const setDate = useCallback((value: DateKey | '') => {
    setFormState((prev) => ({ ...prev, date: value }));
  }, []);

  const setWeightRef = useCallback((value: string) => {
    setFormState((prev) => ({ ...prev, weightRef: value }));
  }, []);

  const setBodyFatRef = useCallback((value: string) => {
    setFormState((prev) => ({ ...prev, bodyFatRef: value }));
  }, []);

  const setNutritionRef = useCallback((value: string) => {
    setFormState((prev) => ({ ...prev, nutritionRef: value }));
  }, []);

  const setNotes = useCallback((value: string) => {
    setFormState((prev) => ({ ...prev, notes: value }));
  }, []);

  const setCompleted = useCallback((value: boolean) => {
    setFormState((prev) => ({ ...prev, completed: value }));
  }, []);

  const openAdd = useCallback(
    (date: DateKey | null = null) => {
      const targetDate = date || getTodayDateKey();
      setFormState({
        date: targetDate,
        weightRef: '',
        bodyFatRef: '',
        nutritionRef: hasNutritionEntriesForDate(nutritionData, targetDate)
          ? targetDate
          : '',
        notes: '',
        completed: false,
        mode: 'add',
        error: '',
        isDateLocked: false,
      });
      modal.open();
    },
    [modal, nutritionData]
  );

  const openEdit = useCallback(
    (log: PhaseDailyLog | null | undefined) => {
      if (!log) return;

      setFormState({
        date: log.date,
        weightRef: log.weightRef || '',
        bodyFatRef: log.bodyFatRef || '',
        nutritionRef:
          log.nutritionRef ||
          (hasNutritionEntriesForDate(nutritionData, log.date) ? log.date : ''),
        notes: log.notes || '',
        completed: log.completed || false,
        mode: 'edit',
        error: '',
        isDateLocked: true,
      });
      modal.open();
    },
    [modal, nutritionData]
  );

  const handleSave = useCallback(() => {
    if (!selectedPhase) {
      setFormState((prev) => ({ ...prev, error: 'No phase selected' }));
      return;
    }

    if (!state.date) {
      setFormState((prev) => ({ ...prev, error: 'Please select a date' }));
      return;
    }

    const matchingWeight = weightEntries.find(
      (entry) => entry.date === state.date
    );
    const matchingBodyFat = bodyFatEntries.find(
      (entry) => entry.date === state.date
    );

    const finalWeightRef = matchingWeight
      ? matchingWeight.date
      : state.weightRef || null;
    const finalBodyFatRef = matchingBodyFat
      ? matchingBodyFat.date
      : state.bodyFatRef || null;
    const finalNutritionRef = hasNutritionEntriesForDate(
      nutritionData,
      state.date
    )
      ? state.date
      : state.nutritionRef || null;

    const logData = {
      weightRef: finalWeightRef,
      bodyFatRef: finalBodyFatRef,
      nutritionRef: finalNutritionRef,
      notes: state.notes.trim(),
      completed: state.completed,
    };

    if (state.mode === 'add') {
      onAddDailyLog(selectedPhase.id, state.date, logData);
    } else {
      onUpdateDailyLog(selectedPhase.id, state.date, logData);
    }

    setFormState((prev) => (prev.error ? { ...prev, error: '' } : prev));
    modal.requestClose();
  }, [
    bodyFatEntries,
    modal,
    nutritionData,
    onAddDailyLog,
    onUpdateDailyLog,
    selectedPhase,
    state,
    weightEntries,
  ]);

  const handleManageNutrition = useCallback(() => {
    const todayKey = getTodayDateKey();
    const targetDate =
      state.date && state.date <= todayKey ? state.date : todayKey;
    modal.requestClose();
    onNavigateToTrackerDate(targetDate);
  }, [modal, onNavigateToTrackerDate, state.date]);

  const handleDelete = useCallback(() => {
    if (!selectedPhase || !state.date) {
      modal.requestClose();
      return;
    }

    const targetPhaseId = selectedPhase.id;
    const targetDate = state.date;

    onRequestConfirmAction({
      title: 'Delete Daily Log',
      description: `Are you sure you want to delete the daily log for ${targetDate}? This action cannot be undone.`,
      label: 'Delete',
      tone: 'danger',
      onConfirm: () => {
        onDeleteDailyLog(targetPhaseId, targetDate);
        modal.requestClose();
      },
    });
  }, [
    modal,
    onDeleteDailyLog,
    onRequestConfirmAction,
    selectedPhase,
    state.date,
  ]);

  return {
    date: state.date,
    weightRef: state.weightRef,
    bodyFatRef: state.bodyFatRef,
    nutritionRef: state.nutritionRef,
    notes: state.notes,
    completed: state.completed,
    mode: state.mode,
    error: state.error,
    isDateLocked: state.isDateLocked,
    setDate,
    setWeightRef,
    setBodyFatRef,
    setNutritionRef,
    setNotes,
    setCompleted,
    openAdd,
    openEdit,
    handleSave,
    handleManageNutrition,
    handleDelete,
  };
};
