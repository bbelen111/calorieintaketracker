import type {
  BreakdownOptions,
  CalorieBreakdown,
} from '../utils/calculations/calculations.ts';
import type { StoredUserData } from '../utils/data/storage.ts';
import type { FoodEntry, FoodFavourite, FoodItem, Recipe } from './food.ts';
import type { ImportBatch, ImportWrite } from './imports.ts';
import type { HeartRateEntry, StepEntry } from './measurements.ts';
import type { PhasePlan } from './phasePlan.ts';
import type {
  GoalKey,
  Phase,
  PhaseCreationMode,
  PhaseLogInput,
} from './phases.ts';
import type { DateKey, EntityId, Untrusted } from './primitives.ts';
import type {
  CardioSession,
  Session,
  SessionDetails,
  SessionDetailsRecord,
  SessionDraft,
  TrainingSession,
} from './sessions.ts';
import type { DailySnapshot } from './snapshots.ts';
import type {
  CalorieTargetSelection,
  DailyNeatOverride,
  UserData,
} from './userData.ts';

export interface SessionByName {
  CardioSession: CardioSession;
  TrainingSession: TrainingSession;
}

/** `add…`, `update…` and `remove…` for one session list. */
export type SessionActions<Name extends keyof SessionByName> = {
  [Key in `add${Name}`]: (
    session: SessionDraft<SessionByName[Name]>,
    details?: SessionDetails | null
  ) => Promise<void>;
} & {
  [Key in `update${Name}`]: (
    id: EntityId,
    edited: SessionDraft<SessionByName[Name]>,
    details?: SessionDetails | null
  ) => Promise<void>;
} & {
  [Key in `remove${Name}`]: (id: EntityId) => void;
};

/** Values used for one breakdown instead of the stored settings. */
export type BreakdownOverrides = Pick<
  BreakdownOptions,
  | 'stepMetrics'
  | 'tefContext'
  | 'adaptiveThermogenesisContext'
  | 'customTdeeModifierContext'
  | 'dateKey'
>;

/** A new phase, as the creation steps hand it over. */
export type PhaseDraft = Pick<
  PhasePlan,
  | 'name'
  | 'direction'
  | 'finishBy'
  | 'startDate'
  | 'revisions'
  | 'proteinTarget'
>;

/** The phase form; targets may still be text. */
export interface NewPhase {
  name?: string;
  startDate: DateKey;
  endDate?: DateKey | null;
  goalType?: string;
  creationMode?: PhaseCreationMode;
  targetWeight?: number | string | null;
  targetBodyFat?: number | string | null;
  color?: string;
}

/** Everything the store can do. Each write replaces `userData` immutably. */
export interface EnergyMapActions
  extends SessionActions<'CardioSession'>, SessionActions<'TrainingSession'> {
  initialize: () => Promise<void>;
  importUserData: (
    importedData: StoredUserData,
    sessionDetails?: SessionDetailsRecord[] | null
  ) => Promise<boolean>;
  /**
   * Adds a confirmed import (`resolveImportWrite`) to the user's data, or
   * returns `null` and changes nothing when it could not be saved.
   */
  applyImportBatch: (
    write: ImportWrite
  ) => Promise<{ batch: ImportBatch; canUndo: boolean } | null>;
  /** Takes one import back; returns whether it was. */
  undoImportBatch: (batchId: string) => Promise<boolean>;
  handleUserDataChange: <Field extends keyof UserData>(
    field: Field,
    value: UserData[Field]
  ) => void;

  setSelectedGoal: (goalKey: GoalKey, changedAt?: number) => void;
  dismissGoalNudge: (kind: string) => void;
  clearGoalNudgeDismissal: () => void;

  setFoodSearchDefaultEntry: (nextEntry: string) => void;
  addStepRange: (newStepRange: string) => void;
  removeStepRange: (stepRange: string) => void;
  setStepRanges: (nextRanges: string[]) => void;
  setCalorieTargetSelection: (
    selection: Partial<CalorieTargetSelection>
  ) => void;
  setStepGoal: (goal: number) => void;
  setHealthSyncConnected: (connected: boolean | null) => void;

  addCardioFavourite: (session: SessionDraft<CardioSession>) => void;
  addTrainingFavourite: (session: SessionDraft<TrainingSession>) => void;
  removeCardioFavourite: (id: EntityId) => void;
  removeTrainingFavourite: (id: EntityId) => void;

  updateTrainingType: (
    key: string,
    type: { name: string; calories: number | string }
  ) => void;
  removeTrainingType: (key: string) => void;
  addCustomCardioType: (type: {
    label?: string;
    met?: Partial<Record<NonNullable<Session['intensity']>, number | string>>;
  }) => string;
  removeCustomCardioType: (key: string) => void;

  calculateBreakdown: (
    steps: BreakdownOptions['steps'],
    isTrainingDay: boolean,
    options?: BreakdownOverrides
  ) => CalorieBreakdown;
  calculateTargetForGoal: (
    steps: BreakdownOptions['steps'],
    isTrainingDay: boolean,
    goalKey: string,
    options?: BreakdownOverrides
  ) => {
    breakdown: CalorieBreakdown;
    targetCalories: number;
    /** Target minus TDEE, so positive = surplus. */
    difference: number;
  };
  calculateCardioSessionCalories: (
    session: SessionDraft<CardioSession>
  ) => number;
  calculateTrainingSessionCalories: (
    session: SessionDraft<TrainingSession>
  ) => number;

  upsertDailySnapshot: (
    dateKey: string | null,
    options?: { onlyIfMissing?: boolean }
  ) => DailySnapshot | null;
  upsertDailySnapshots: (
    dateKeys: string[],
    options?: { onlyIfExisting?: boolean }
  ) => void;

  /** `originalDate` is the day an edited entry was moved from. */
  saveWeightEntry: (
    entry: { date: string; weight: unknown },
    originalDate?: string | null
  ) => void;
  deleteWeightEntry: (date: string) => void;
  saveBodyFatEntry: (
    entry: { date: string; bodyFat: unknown },
    originalDate?: string | null
  ) => void;
  deleteBodyFatEntry: (date: string) => void;
  saveStepEntry: (
    entry: Pick<StepEntry, 'steps'> & {
      date: string;
      source?: string;
      distanceMeters?: number | null;
      flightsClimbed?: number | null;
    }
  ) => void;
  saveHeartRateEntries: (
    incomingEntries: Untrusted<HeartRateEntry>[]
  ) => DateKey[];
  setManualRestingHeartRate: (
    dateKey: string,
    bpmOrNull: number | null
  ) => void;
  /** An empty note removes the day's note. */
  setDayNote: (dateKey: DateKey, text: string) => void;
  setDailyNeatOverride: (
    dateKey: string,
    overrideOrNull: Partial<DailyNeatOverride> | null
  ) => void;

  markSwipeHintSeen: () => void;
  markMacroHintSeen: () => void;
  markPinHintSeen: () => void;
  markTypePinHintSeen: () => void;
  markCalorieMapPinHintSeen: () => void;
  markCardHintSeen: (hintKey: string) => void;

  /**
   * Adds a phase and returns its id. While another one runs it is queued, and
   * starts when that one has been reviewed.
   */
  startPhase: (draft: PhaseDraft) => string;
  /** One edit (`phaseRecords`, `phaseCheckIn`); the same phase = no change. */
  changePhase: (
    phaseId: string,
    change: (phase: PhasePlan, now: number) => PhasePlan
  ) => void;
  /**
   * Closes the running phase, as finished or ended early. `startNext` starts
   * the queued one; otherwise the goal becomes `nextGoal` (maintenance).
   */
  endPhase: (
    phaseId: string,
    options?: { nextGoal?: GoalKey; startNext?: boolean }
  ) => void;
  removePhase: (phaseId: string) => void;

  /** Returns the new id, or `null` when a target phase has no usable plan. */
  createPhase: (phaseData: NewPhase) => EntityId | null;
  updatePhase: (phaseId: EntityId, updates: Partial<Phase>) => void;
  deletePhase: (phaseId: EntityId) => void;
  archivePhase: (phaseId: EntityId) => void;
  setActivePhase: (phaseId: EntityId | null) => void;
  addDailyLog: (
    phaseId: EntityId,
    date: DateKey,
    logData?: PhaseLogInput
  ) => void;
  updateDailyLog: (
    phaseId: EntityId,
    date: DateKey,
    updates?: PhaseLogInput
  ) => void;
  deleteDailyLog: (phaseId: EntityId, date: DateKey) => void;

  addFoodEntry: (date: DateKey, mealType: string, entry: FoodEntry) => void;
  updateFoodEntry: (
    date: DateKey,
    mealType: string,
    updatedEntry: FoodEntry
  ) => void;
  deleteFoodEntry: (date: DateKey, mealType: string, entryId: EntityId) => void;
  deleteMeal: (date: DateKey, mealType: string) => void;
  updateCachedFoods: (newCachedFoods: FoodItem[]) => void;

  togglePinnedFood: (foodId: string) => void;
  togglePinnedCalorieTarget: (targetId: string) => void;
  togglePinnedCardioType: (typeKey: string) => void;
  togglePinnedTrainingType: (typeKey: string) => void;

  addFoodFavourite: (foodFavourite: Omit<FoodFavourite, 'id'>) => void;
  updateFoodFavourite: (id: EntityId, updates: Partial<FoodFavourite>) => void;
  removeFoodFavourite: (id: EntityId) => void;

  /** The recipe actions return whether the change was applied. */
  addRecipe: (recipe: Untrusted<Recipe>) => boolean;
  updateRecipe: (id: string, updates: Partial<Recipe>) => boolean;
  removeRecipe: (id: string) => boolean;
}
