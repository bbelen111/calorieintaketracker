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
  chooseFoodApp,
  countImportWrite,
  getDefaultSelection,
  planImport,
  resolveImportWrite,
} from '../utils/imports/planImport.ts';
import {
  getFileLabel,
  readImportFile,
} from '../utils/imports/files/readImportFile.ts';
import {
  MAX_FILE_WORKOUTS,
  readActivityFiles,
} from '../utils/imports/files/activityFiles.ts';
import { MAX_WORKOUTS_PER_IMPORT } from '../services/workoutHistory.ts';
import { ImportFileError } from '../utils/imports/files/importFileError.ts';
import {
  isCronometer,
  readCronometer,
} from '../utils/imports/files/cronometer.ts';
import {
  FILE_KINDS,
  getMissing,
  readMatchedTable,
  suggestMatch,
} from '../utils/imports/files/matchColumns.ts';
import type { HealthStatus } from '../constants/health/healthSources.ts';
import type { ImportRangeId } from '../constants/imports/importKinds.ts';
import type {
  HealthImportKind,
  HealthImportProgress,
  HealthImportRead,
} from '../services/healthHistory.ts';
import type {
  ImportBatch,
  ImportCandidates,
  ImportPlan,
} from '../types/imports.ts';
import type { FileTable } from '../utils/imports/files/fileTable.ts';
import type { ColumnMatch } from '../utils/imports/files/matchColumns.ts';
import type { FullExport } from '../utils/imports/files/readImportFile.ts';

type ImportStep =
  | 'home'
  | 'options'
  | 'reading'
  | 'opening'
  | 'match'
  | 'review'
  | 'saving'
  | 'done';

export interface ImportOutcome extends Pick<
  HealthImportRead,
  'refused' | 'failed' | 'history' | 'hasMoreWorkouts'
> {
  /** Workouts one import takes from this source. */
  workoutLimit: number;
  /** Files only: what it held that is not part of the import. */
  leftOut?: string[];
}

/** Asks first; reports whether everything was replaced. */
export type RestoreBackup = (
  backup: FullExport,
  onResult: (isApplied: boolean) => void
) => void;

/** An opened file whose columns the user matches. */
export interface ImportFileState {
  label: string;
  tables: readonly FileTable[];
  tableIndex: number;
  table: FileTable;
  match: ColumnMatch;
}

const FILE_OUTCOME: ImportOutcome = {
  refused: [],
  failed: [],
  history: 'full',
  hasMoreWorkouts: false,
  workoutLimit: MAX_FILE_WORKOUTS,
  leftOut: [],
};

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
  onRestoreBackup,
  onClose,
}: {
  initialKind?: HealthImportKind | null;
  /** Asks before it replaces everything; the hub only recognises the file. */
  onRestoreBackup: RestoreBackup;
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

  const fileKinds = useMemo(
    () =>
      FILE_KINDS.filter((kind) =>
        kind === 'bodyFat'
          ? bodyFatTracked
          : kind === 'heartRate'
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
  const [message, setMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<HealthImportProgress | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    new Set()
  );
  /** Types the user picked for unmatched activities, by `getWorkoutTypeKey`. */
  const [chosenTypes, setChosenTypes] = useState<Record<string, string>>({});
  const [file, setFile] = useState<ImportFileState | null>(null);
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
    setMessage(null);
    setStep(next);
  };

  const toggleKind = (kind: HealthImportKind) =>
    setKinds((current) =>
      current.includes(kind)
        ? current.filter((other) => other !== kind)
        : [...current, kind]
    );

  const review = (candidates: ImportCandidates, nextOutcome: ImportOutcome) => {
    const nextPlan = planImport(
      candidates,
      useEnergyMapStore.getState().userData
    );
    setPlan(nextPlan);
    setOutcome(nextOutcome);
    setChosenTypes({});
    setSelectedIds(getDefaultSelection(nextPlan));
    go('review');
  };

  const matchTable = (
    label: string,
    tables: readonly FileTable[],
    tableIndex: number
  ) => {
    const table = tables[tableIndex];
    if (!table) {
      return;
    }
    const match = suggestMatch(table);
    setFile({
      label,
      tables,
      tableIndex,
      table,
      match: {
        ...match,
        kinds: match.kinds.filter((kind) => fileKinds.includes(kind)),
      },
    });
  };

  const reviewCronometer = (tables: readonly FileTable[]) => {
    const { bodyFat, ...candidates } = readCronometer(
      tables.filter(isCronometer),
      cardioTypes
    );
    const unused = tables.filter((table) => !isCronometer(table));
    const isBodyFatUnused = !bodyFatTracked && (bodyFat?.length ?? 0) > 0;
    review(bodyFatTracked ? { ...candidates, bodyFat } : candidates, {
      ...FILE_OUTCOME,
      leftOut: [
        ...unused.map(({ name }) => name),
        ...(isBodyFatUnused ? ['body fat, because its tracking is off'] : []),
      ],
    });
  };

  const openFile = async (picked: File) => {
    const controller = new AbortController();
    readRef.current = controller;
    setFile(null);
    setProgress(null);
    go('opening');
    try {
      const opened = await readImportFile(picked);
      if (controller.signal.aborted) {
        return;
      }
      if (opened.kind === 'backup') {
        go('home');
        onRestoreBackup(opened.backup, (isApplied) => {
          if (!isApplied) {
            setError("The backup couldn't be restored. Nothing was changed.");
            return;
          }
          setMessage('Backup restored. Your data has been replaced.');
          // The undo records belonged to the old data.
          setBatches([]);
        });
        return;
      }
      if (opened.kind === 'activities') {
        const sourceLabel = getFileLabel(picked.name);
        const { workouts, problems, hasMore } = await readActivityFiles(
          opened.files,
          {
            sourceLabel,
            userData: useEnergyMapStore.getState().userData,
            cardioTypes,
            isHeartRateTracked: heartRateTracked,
            signal: controller.signal,
            onProgress: (doneCount, total) => {
              if (!controller.signal.aborted && total > 1) {
                setProgress({ kind: 'workouts', done: doneCount, total });
              }
            },
          }
        );
        if (!controller.signal.aborted) {
          review(
            { sourceLabel, workouts, problems },
            {
              ...FILE_OUTCOME,
              hasMoreWorkouts: hasMore,
              leftOut:
                opened.listCount > 0
                  ? ['the lists that are also in this zip']
                  : [],
            }
          );
        }
        return;
      }
      const { tables } = opened;
      if (tables.some(isCronometer)) {
        reviewCronometer(tables);
        return;
      }
      // The list the app understands best comes first; the user can change it.
      const known = tables.findIndex(
        (table) => suggestMatch(table).kinds.length > 0
      );
      matchTable(getFileLabel(picked.name), tables, Math.max(0, known));
      go('match');
    } catch (openError) {
      if (controller.signal.aborted) {
        return;
      }
      console.warn('[Import] File could not be opened:', openError);
      go('home');
      setError(
        openError instanceof ImportFileError
          ? openError.message
          : "The file couldn't be read. Try again."
      );
    }
  };

  const changeMatch = (change: Partial<ColumnMatch>) =>
    setFile(
      (current) =>
        current && { ...current, match: { ...current.match, ...change } }
    );

  const reviewFile = () => {
    if (file) {
      review(
        readMatchedTable(file.table, file.match, {
          sourceLabel: file.label,
          cardioTypes,
          isHeartRateTracked: heartRateTracked,
        }),
        FILE_OUTCOME
      );
    }
  };

  const read = async () => {
    const { userData } = useEnergyMapStore.getState();
    const controller = new AbortController();
    readRef.current = controller;
    const { signal } = controller;
    setFile(null);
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
      review(result.candidates, {
        ...result,
        workoutLimit: MAX_WORKOUTS_PER_IMPORT,
      });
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

  const isHealthPlan = outcome !== null && !outcome.leftOut;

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
      case 'opening':
        readRef.current?.abort();
        go('home');
        break;
      case 'match':
        go('home');
        break;
      case 'review':
        go(file ? 'match' : isHealthPlan ? 'options' : 'home');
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
    message,
    progress,
    plan,
    outcome,
    selectedIds,
    select,
    chosenTypes,
    chooseType: (typeKey: string, type: string) =>
      setChosenTypes((current) => ({ ...current, [typeKey]: type })),
    chooseFoodApp: (app: string, itemId?: string) =>
      setPlan((current) => current && chooseFoodApp(current, app, itemId)),
    selectedCount: write ? countImportWrite(write) : 0,
    done,
    batches,
    undoingId,
    openOptions: () => go('options'),
    read,
    isHealthPlan,
    file,
    fileKinds,
    missing: file ? getMissing(file.table, file.match) : [],
    openFile,
    chooseTable: (index: number) => {
      if (file) {
        matchTable(file.label, file.tables, index);
      }
    },
    changeMatch,
    reviewFile,
    /** Back to the matching, for another list of the same file. */
    openMatch: () => go('match'),
    save,
    undo,
    back,
  };
};

export type ImportHub = ReturnType<typeof useImportHub>;
