import type { DayMeals, FoodEntry } from './food.ts';
import type {
  BodyFatEntry,
  HeartRateEntry,
  StepEntry,
  WeightEntry,
} from './measurements.ts';
import type { DateKey, EntityId, Untrusted } from './primitives.ts';
import type {
  CardioSession,
  SessionBase,
  SessionDetails,
  SessionDraft,
  TrainingSession,
} from './sessions.ts';
import type { DailySnapshot } from './snapshots.ts';

export type ImportKind =
  'weight' | 'bodyFat' | 'food' | 'workouts' | 'steps' | 'heartRate';

/** One weigh-in or body-fat reading as its source wrote it (kg or percent). */
export interface ReadingCandidate {
  date: string;
  value: number;
  /** When it was measured; the day's earliest reading is the one used. */
  timeMs?: number | null;
  /** The app or device that wrote it. */
  source?: string | null;
}

/** One day's imported entries per meal type; ids come with the save. */
export type ImportedMeals = Record<string, Omit<FoodEntry, 'id'>[]>;

export interface FoodCandidate extends Omit<FoodEntry, 'id'> {
  date: string;
  /** A key of `MEAL_TYPES`. */
  mealType: string;
  /** The app that logged it, where one source holds food from several. */
  app?: string;
}

export interface WorkoutCandidate {
  /** Stable across imports of the same workout; saved as `healthWorkoutId`. */
  key: string;
  kind: 'cardio' | 'training';
  date: string;
  /** `null` when the source only knows the day. */
  startMs: number | null;
  /** The source's own name for the activity, shown to the user. */
  label: string;
  /** `null` when no type of the app honestly matches; the user picks one. */
  type: string | null;
  draft: SessionDraft;
  details?: SessionDetails | null;
}

export interface StepCandidate {
  date: string;
  steps: number;
  distanceMeters?: number | null;
  flightsClimbed?: number | null;
}

/** Something a source holds that cannot be imported. */
export interface ImportProblem {
  kind: ImportKind;
  /** The date or line it is about. */
  label: string;
  reason: string;
}

/** What every source reader produces. */
export interface ImportCandidates {
  /** Shown to the user, e.g. "Health Connect" or "Cronometer". */
  sourceLabel: string;
  /**
   * A file fills gaps only: unlike the health store's own sync, it may not
   * replace a synced heart rate without asking.
   */
  isFromFile?: boolean;
  weight?: ReadingCandidate[];
  bodyFat?: ReadingCandidate[];
  food?: FoodCandidate[];
  workouts?: WorkoutCandidate[];
  steps?: StepCandidate[];
  heartRate?: Untrusted<HeartRateEntry>[];
  problems?: ImportProblem[];
}

/**
 * - `new`: nothing of the user's is in the way
 * - `same`: already in the app, so there is nothing to import
 * - `clash`: the user has something else there; theirs stays unless they switch
 */
export type ImportStatus = 'new' | 'same' | 'clash';

interface PlanItemBase {
  id: string;
  date: DateKey;
  status: ImportStatus;
}

export type ImportPlanItem = PlanItemBase &
  (
    | { kind: 'weight' | 'bodyFat'; incoming: number; current: number | null }
    | {
        kind: 'food';
        incoming: ImportedMeals;
        current: DayMeals | null;
        /** The app `incoming` comes from. */
        app: string | null;
        /** Every app that logged this day, when there are several. */
        apps: { name: string; meals: ImportedMeals }[];
      }
    | {
        kind: 'workouts';
        incoming: WorkoutCandidate;
        /** The logged session it overlaps, or the other import it repeats. */
        current: string | null;
      }
    | { kind: 'steps'; incoming: StepEntry; current: StepEntry | null }
    | {
        kind: 'heartRate';
        incoming: HeartRateEntry;
        current: HeartRateEntry | null;
      }
  );

export interface ImportPlan {
  sourceLabel: string;
  /** Oldest first within each kind. */
  items: ImportPlanItem[];
  problems: ImportProblem[];
}

interface ImportedSession<S extends SessionBase> {
  session: SessionDraft<S>;
  details: SessionDetails | null;
}

/** The part of a plan the user confirmed, ready for `applyImportBatch`. */
export interface ImportWrite {
  sourceLabel: string;
  weight: WeightEntry[];
  bodyFat: BodyFatEntry[];
  food: { date: DateKey; meals: ImportedMeals }[];
  cardio: ImportedSession<CardioSession>[];
  training: ImportedSession<TrainingSession>[];
  steps: StepEntry[];
  heartRate: HeartRateEntry[];
}

/** What one record was before an import and what the import made of it. */
interface Replaced<Value> {
  date: DateKey;
  added: Value;
  previous: Value | null;
}

/** One finished import: enough to show it in a list and to take it back. */
export interface ImportBatch {
  id: string;
  createdAt: number;
  sourceLabel: string;
  counts: Partial<Record<ImportKind, number>>;
  weight: Replaced<number>[];
  bodyFat: Replaced<number>[];
  food: Replaced<DayMeals>[];
  steps: Replaced<StepEntry>[];
  heartRate: Replaced<HeartRateEntry>[];
  cardioIds: EntityId[];
  trainingIds: EntityId[];
  /** The profile weight before, for when no weigh-in is left after an undo. */
  previousWeight: number;
  /** Snapshots the import wrote over; `null` where there was none. */
  previousSnapshots: Record<DateKey, DailySnapshot | null>;
}
