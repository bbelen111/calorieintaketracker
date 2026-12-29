import type { MacroLocks, MacroMap, MicroValues, NutrientKey } from './food.ts';
import type { HeartRateEntry } from './measurements.ts';
import type { GoalKey } from './phases.ts';
import type { DateKey, DeficitKcal } from './primitives.ts';

export type TefMode = 'off' | 'dynamic' | 'target';
export type AdaptiveThermogenesisMode = 'off' | 'crude' | 'smart';
export type StepSource = 'tracked' | 'calorie_target';

/**
 * A day's recorded energy budget (`userData.dailySnapshots`). Derived cache:
 * written only by `upsertDailySnapshot`. `intake: 0` means nothing was logged,
 * so check `hasLoggedFood` before reading `deficit`.
 */
export interface DailySnapshot extends Pick<
  HeartRateEntry,
  'restingHr' | 'restingHrMethod' | 'avgHr' | 'maxHr' | 'vo2Max'
> {
  date: DateKey;
  goalAtSnapshot: GoalKey;
  /** `null` on days recorded before targets were. */
  goalTarget: DeficitKcal | null;
  /** The macro split and locks the day was eaten under; `null` as above. */
  macroSplit: MacroMap | null;
  macroLocks: MacroLocks | null;
  /** Grams those settings give for the day's own target (`tdee - goalTarget`). */
  macroTargets: MacroMap | null;
  tdee: number;
  baselineTdee: number;
  customTdeeModifierPercent: number;
  customTdeeModifierCalories: number;
  adaptiveThermogenesisCorrection: number;
  adaptiveThermogenesisMode: AdaptiveThermogenesisMode;
  intake: number;
  deficit: DeficitKcal;
  micros: MicroValues;
  /** Whether part of that day's food lacked the nutrient. */
  microsCoverage: Record<NutrientKey, boolean>;
  stepCount: number;
  stepSource: StepSource;
  stepSourceLabel: string | null;
  isTrainingDay: boolean;
  bmr: number;
  stepCalories: number;
  trainingBurn: number;
  cardioBurn: number;
  tef: number;
  tefMode: TefMode;
  epoc: number;
  epocTraining: number;
  epocCardio: number;
  epocFromTodaySessions: number;
  epocCarryInCalories: number;
  createdAt: number;
  updatedAt: number;
}

export type DailySnapshots = Record<DateKey, DailySnapshot>;
