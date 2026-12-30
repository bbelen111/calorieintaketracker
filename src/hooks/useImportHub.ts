import { useEffect, useMemo, useRef, useState } from 'react';
import { shallow } from 'zustand/shallow';
import {
  HEALTH_IMPORT_KINDS,
  readHealthHistory,
} from '../services/healthHistory.ts';
import { resolveHealthAvailability } from '../services/healthBridge.ts';
import { isHeartRateTrackingEnabled } from '../constants/health/heartRate.ts';
import { HealthConnectStatus } from '../constants/health/healthSources.ts';
import { IMPORT_RANGES } from '../constants/imports/importKinds.ts';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { loadImportBatches } from '../utils/data/importBatchesDatabase.ts';
import {
  countImportWrite,
  getDefaultSelection,
  planImport,
  resolveImportWrite,
} from '../utils/imports/planImport.ts';
import type { HealthStatus } from '../constants/health/healthSources.ts';
import type { ImportRangeId } from '../constants/imports/importKinds.ts';
import type {
  HealthImportKind,
  HealthImportProgress,
  HealthImportRead,
} from '../services/healthHistory.ts';
import type { ImportBatch, ImportPlan } from '../types/imports.ts';

type ImportStep = 'home' | 'options' | 'reading' | 'review' | 'saving' | 'done';

export type ImportOutcome = Pick<
  HealthImportRead,
  'refused' | 'failed' | 'history' | 'hasMoreWorkouts'
>;

export interface ImportDone {
  batch: ImportBatch;
  canUndo: boolean;
  undone: boolean;
}

/**
 * The import hub's state, from picking a source to the undo. Its modal is
 * mounted only while open, so every opening starts over.
 */
export const useImportHub = ({
  initialKind = null,
  onClose,
}: {
  initialKind?: HealthImportKind | null;
  onClose: () => void;
}) => {
  const { bodyFatTracked, heartRateTracked, cardioTypes } = useEnergyMapStore(
    (state) => ({
      bodyFatTracked: state.userData.bodyFatTrackingEnabled,
      heartRateTracked: isHeartRateTrackingEnabled(state.userData),
      cardioTypes: state.cardioTypes,
    }),
    shallow
  );
  // Workouts bring heart rate along, so that switch turns off both.
  const availableKinds = useMemo(
    () =>
      HEALTH_IMPORT_KINDS.filter((kind) =>
        kind === 'bodyFat'
          ? bodyFatTracked
          : kind === 'heartRate' || kind === 'workouts'
            ? heartRateTracked
            : true
      ),
    [bodyFatTracked, heartRateTracked]
  );

  const [step, setStep] = useState<ImportStep>(
    initialKind ? 'options' : 'home'
  );
  // `undefined` while checking, `null` once the health store is usable.
  const [healthProblem, setHealthProblem] = useState<
    HealthStatus | null | undefined
  >(undefined);
  const [kinds, setKinds] = useState<readonly HealthImportKind[]>(
    initialKind ? [initialKind] : availableKinds
  );
  const [range, setRange] = useState<ImportRangeId>('90');
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<HealthImportProgress | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    new Set()
  );
  /** Types the user picked for unmatched activities, by `getWorkoutTypeKey`. */
  const [chosenTypes, setChosenTypes] = useState<Record<string, string>>({});
  const [done, setDone] = useState<ImportDone | null>(null);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  // A cancelled read finishes its last call in the background and is ignored.
  const readRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let isCurrent = true;
    resolveHealthAvailability('[Import]').then(({ status }) => {
      if (isCurrent) {
        setHealthProblem(status);
      }
    });
    loadImportBatches().then((loaded) => {
      if (isCurrent) {
        setBatches(loaded);
      }
    });
    return () => {
      isCurrent = false;
      readRef.current?.abort();
    };
  }, []);

  const go = (next: ImportStep) => {
    setError(null);
    setStep(next);
  };

  const toggleKind = (kind: HealthImportKind) =>
    setKinds((current) =>
      current.includes(kind)
        ? current.filter((other) => other !== kind)
        : [...current, kind]
    );

  const read = async () => {
    const { userData } = useEnergyMapStore.getState();
    const controller = new AbortController();
    readRef.current = controller;
    const { signal } = controller;
    setProgress(null);
    go('reading');
    try {
      const result = await readHealthHistory({
        kinds,
        days: IMPORT_RANGES.find(({ id }) => id === range)?.days ?? null,
        userData,
        cardioTypes,
        signal,
        onProgress: (next) => {
          if (!signal.aborted) {
            setProgress(next);
          }
        },
      });
      if (signal.aborted) {
        return;
      }
      const nextPlan = planImport(
        result.candidates,
        useEnergyMapStore.getState().userData
      );
      setPlan(nextPlan);
      setOutcome(result);
      setChosenTypes({});
      setSelectedIds(getDefaultSelection(nextPlan));
      go('review');
    } catch (readError) {
      console.warn('[Import] Read failed:', readError);
      if (!signal.aborted) {
        go('options');
        setError("The data couldn't be read. Try again.");
      }
    }
  };

  /** Switches items on or off together. */
  const select = (ids: readonly string[], isOn: boolean) =>
    setSelectedIds((current) => {
      const next = new Set(current);
      ids.forEach((id) => (isOn ? next.add(id) : next.delete(id)));
      return next;
    });

  const write = useMemo(
    () =>
      plan
        ? resolveImportWrite(plan, selectedIds, { chosenTypes, cardioTypes })
        : null,
    [plan, selectedIds, chosenTypes, cardioTypes]
  );

  const save = async () => {
    if (!write) {
      return;
    }
    go('saving');
    const result = await useEnergyMapStore
      .getState()
      .applyImportBatch(write)
      .catch(() => null);
    if (!result) {
      go('review');
      setError("The import couldn't be saved. Nothing was changed.");
      return;
    }
    setDone({ ...result, undone: false });
    go('done');
    setBatches(await loadImportBatches());
  };

  const undo = async (batchId: string) => {
    setError(null);
    setUndoingId(batchId);
    const isUndone = await useEnergyMapStore
      .getState()
      .undoImportBatch(batchId)
      .catch(() => false);
    setUndoingId(null);
    if (!isUndone) {
      setError("The import couldn't be undone. Nothing was changed.");
      return;
    }
    setDone((current) =>
      current?.batch.id === batchId ? { ...current, undone: true } : current
    );
    setBatches(await loadImportBatches());
  };

  /** One step back; closes from the first step. A save is never interrupted. */
  const back = () => {
    switch (step) {
      case 'home':
      case 'done':
        onClose();
        break;
      case 'options':
        // The tracker shortcut opened here, so there is no step before it.
        if (initialKind) {
          onClose();
        } else {
          go('home');
        }
        break;
      case 'reading':
        readRef.current?.abort();
        go('options');
        break;
      case 'review':
        go('options');
        break;
      case 'saving':
        break;
    }
  };

  return {
    step,
    isCheckingHealth: healthProblem === undefined,
    healthProblem: healthProblem ?? null,
    isHealthReady: healthProblem === null,
    isHealthInstallable: healthProblem === HealthConnectStatus.NOT_INSTALLED,
    availableKinds,
    kinds,
    toggleKind,
    range,
    setRange,
    error,
    progress,
    plan,
    outcome,
    selectedIds,
    select,
    chosenTypes,
    chooseType: (typeKey: string, type: string) =>
      setChosenTypes((current) => ({ ...current, [typeKey]: type })),
    selectedCount: write ? countImportWrite(write) : 0,
    done,
    batches,
    undoingId,
    openOptions: () => go('options'),
    read,
    save,
    undo,
    back,
  };
};

export type ImportHub = ReturnType<typeof useImportHub>;
