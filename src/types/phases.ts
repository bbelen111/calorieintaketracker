import type { DateKey, EntityId, SurplusKcal } from './primitives.ts';

export type GoalKey =
  'aggressive_bulk' | 'bulking' | 'maintenance' | 'cutting' | 'aggressive_cut';

export type GoalMetric = 'weight' | 'bodyFat';

export type PhaseStatus = 'draft' | 'active' | 'completed' | 'archived';
export type PhaseCreationMode = 'goal' | 'target';
export type PhaseTargetMetric = GoalMetric | 'weight_and_body_fat';
export type AggressivenessBand = 'strict' | 'lenient' | 'blocked';

export interface EnergyDeltaComponents {
  weightDeltaKcal: number | null;
  bodyFatDeltaKcal: number | null;
}

/** The daily change a target-mode phase needs to reach its target. */
export interface SmartCaloriePlan {
  requiredDailyDeltaCalories: SurplusKcal;
  totalDeltaCalories: number;
  daySpan: number;
  aggressivenessBand: AggressivenessBand | null;
  startDate: DateKey | null;
  endDate: DateKey | null;
  components: EnergyDeltaComponents;
}

export interface Phase {
  id: EntityId;
  name: string;
  startDate: DateKey;
  endDate: DateKey | null;
  /** A `GoalKey`, except on records an old version wrote; see `isGoalKey`. */
  goalType: string;
  goalFamily: 'bulk' | 'cut' | 'maintenance' | 'other';
  creationMode: PhaseCreationMode;
  targetMetric: PhaseTargetMetric | null;
  targetDateRequired: boolean;
  targetAggressivenessBand: AggressivenessBand | null;
  targetWeight: number | null;
  targetBodyFat: number | null;
  smartCaloriePlan: SmartCaloriePlan | null;
  startingWeight: number | null;
  status: PhaseStatus;
  color: string;
  createdAt: number;
  updatedAt: number;
}

export interface PhaseLogLinks {
  weightEntryId: string | null;
  bodyFatEntryId: string | null;
  nutritionDayKey: string | null;
  stepEntryId: string | null;
  trainingSessionIds: EntityId[];
}

export interface PhaseLog {
  id: string;
  phaseId: EntityId;
  date: DateKey;
  links: PhaseLogLinks;
  notes: string;
  metadata: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

/** Canonical phase storage; `phases` in the store is a view of it. */
export interface PhaseLogV2 {
  version: number;
  phasesById: Record<EntityId, Phase>;
  phaseOrder: EntityId[];
  activePhaseId: EntityId | null;
  logsById: Record<string, PhaseLog>;
  logIdsByPhaseId: Record<EntityId, string[]>;
  logIdByPhaseDate: Record<EntityId, Record<DateKey, string>>;
}

/** What a daily-log form sends; the `…Ref` names are the older spelling. */
export interface PhaseLogInput extends Partial<PhaseLogLinks> {
  weightRef?: string | null;
  bodyFatRef?: string | null;
  nutritionRef?: string | null;
  stepRef?: string | null;
  notes?: string;
  metadata?: Record<string, unknown>;
}

/** A day of the phase view. An empty ref means "nothing linked". */
export interface PhaseDailyLog {
  date: DateKey;
  weightRef: string;
  bodyFatRef: string;
  nutritionRef: string;
  stepRef: string;
  trainingSessionIds: EntityId[];
  notes: string;
  completed: boolean;
}

/** The phase as screens read it, derived from `PhaseLogV2`. */
export interface PhaseView extends Pick<
  Phase,
  | 'id'
  | 'name'
  | 'startDate'
  | 'endDate'
  | 'goalType'
  | 'targetWeight'
  | 'targetBodyFat'
  | 'startingWeight'
  | 'color'
  | 'createdAt'
> {
  status: 'active' | 'completed';
  dailyLogs: Record<DateKey, PhaseDailyLog>;
  metrics: Record<string, number>;
}
