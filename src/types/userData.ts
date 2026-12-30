import type { BodyTrendDays } from '../constants/goals/bodyTrend.ts';
import type { createDefaultNotificationSettings } from '../constants/notifications/notificationConfig.ts';
import type {
  FoodFavourite,
  FoodItem,
  MacroLocks,
  MacroMap,
  NutritionData,
  Recipe,
} from './food.ts';
import type {
  BodyFatEntry,
  HeartRateEntry,
  StepEntry,
  WeightEntry,
} from './measurements.ts';
import type { PhasePlan } from './phasePlan.ts';
import type { GoalKey } from './phases.ts';
import type {
  DateKey,
  DayType,
  EntityId,
  Gender,
  SurplusKcal,
} from './primitives.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  SessionFavourite,
  TrainingSession,
  TrainingTypeCatalog,
} from './sessions.ts';
import type { DailySnapshots } from './snapshots.ts';

export interface UnitPreferences {
  bodyWeight: 'kg' | 'lb' | 'st';
  height: 'cm' | 'ft';
  distance: 'km' | 'mi';
  foodWeight: 'g' | 'oz';
  energy: 'kcal' | 'kJ';
}
export type UnitQuantity = keyof UnitPreferences;

export type StepPace = 'casual' | 'normal' | 'brisk';
export type AverageStepWindow = '7d' | '30d' | '12m';
export type CalorieTargetType =
  'step_range' | 'live_steps' | 'step_goal' | 'average_steps';

export interface CalorieTargetSelection {
  type: CalorieTargetType;
  stepRange: string;
  averageWindow: AverageStepWindow;
}

export type ActivityHeroKey = 'steps' | 'workout' | 'cardio';
export type HomeSectionKey = 'progress' | 'quickStart' | 'calorieMap';
export type SmoothingMethod = 'ema' | 'sma';
export type NotificationSettings = ReturnType<
  typeof createDefaultNotificationSettings
>;

/** A day's own NEAT multiplier, replacing the profile's for that day. */
export interface DailyNeatOverride {
  multiplier: number;
  presetKey: string | null;
  label: string | null;
  updatedAt?: number;
}

/** What the user wrote about a day. */
export interface DayNote {
  text: string;
  updatedAt: number;
}

export interface HeartRateSensor {
  deviceId: string;
  name: string;
}

/**
 * Everything the user owns, always metric. The fields of `HistoryData` live in
 * Dexie, the rest in Preferences. Replace immutably: saving compares references.
 */
export interface UserData extends HistoryData {
  age: number;
  weight: number;
  height: number;
  gender: Gender;
  stepGoal: number;
  stepPace: StepPace;
  customStepLengthCm: number | null;
  stepRanges: string[];
  calorieTargetSelection: CalorieTargetSelection;
  bodyFatTrackingEnabled: boolean;

  theme: string;
  backdropStyle: string;
  homeHeroStyle: string;
  fontScale: string;
  uiDensity: string;
  motionPreference: string;
  unitPreferences: UnitPreferences;
  onTargetToleranceKcal: number;
  /** Period of the Body & Composition trends. */
  bodyTrendDays: BodyTrendDays;
  /** The phase the user stopped comparing weight with; `null` for none. */
  phaseCompareOffFor: string | null;
  heroActionMetric: string;
  heroTileLeftMetric: string;
  heroTileRightMetric: string;
  screenOrder: string[];
  activityHeroOrder: ActivityHeroKey[];
  homeSectionOrder: HomeSectionKey[];
  screenLoopEnabled: boolean;
  homePhasePromptEnabled: boolean;
  confirmCalorieTargetSwitch: boolean;
  dismissedGoalNudge: string | null;
  hasSeenSwipeHint: boolean;
  hasSeenMacroHint: boolean;
  hasSeenPinHint: boolean;
  hasSeenTypePinHint: boolean;
  hasSeenCalorieMapPinHint: boolean;
  cardHintsSeen: Record<string, boolean>;
  calendarViewTab: string;
  foodSearchDefaultEntry: string;

  selectedGoal: GoalKey;
  goalChangedAt: number;
  /**
   * The running phase's own daily change, and that phase. Written only by
   * `syncPhaseGoal`; both `null` while no phase sets the goal.
   */
  phaseGoalCalorieDelta: SurplusKcal | null;
  phaseGoalCalorieDeltaSourcePhaseId: EntityId | null;
  /** The user's own goal, put back when the phase is deleted. */
  goalBeforePhase: GoalKey | null;

  smartTefEnabled: boolean;
  smartTefFoodTefBurnEnabled: boolean;
  smartTefQuickEstimatesTargetMode: boolean;
  smartTefLiveCardTargetMode: boolean;
  macroRecommendationSplit: MacroMap;
  macroLocks: MacroLocks;
  adaptiveThermogenesisEnabled: boolean;
  adaptiveThermogenesisSmartMode: boolean;
  adaptiveThermogenesisSmoothingEnabled: boolean;
  adaptiveThermogenesisSmoothingMethod: SmoothingMethod;
  adaptiveThermogenesisSmoothingWindowDays: number;
  epocEnabled: boolean;
  epocCarryoverHours: number;
  customTdeeModifierEnabled: boolean;
  customTdeeModifierPercent: number;

  activityPresets: Record<DayType, string>;
  activityMultipliers: Record<DayType, number>;
  customActivityMultipliers: Record<DayType, number>;
  selectedTrainingType: string;
  /** Hours. */
  trainingDuration: number;
  trainingType: TrainingTypeCatalog;
  customCardioTypes: CardioTypeCatalog;
  lastSelectedCardioType: string;

  cardioFavourites: SessionFavourite<CardioSession>[];
  trainingFavourites: SessionFavourite<TrainingSession>[];
  foodFavourites: FoodFavourite[];
  recipes: Recipe[];
  pinnedFoods: string[];
  pinnedCalorieTargets: string[];
  pinnedCardioTypes: string[];
  pinnedTrainingTypes: string[];

  heartRateTrackingEnabled: boolean;
  maxHeartRateCustom: number | null;
  vo2MaxCustom: number | null;
  heartRateSyncEnabled: boolean;
  heartRateSensor: HeartRateSensor | null;
  notifications: NotificationSettings;
}

export interface HistoryData {
  weightEntries: WeightEntry[];
  bodyFatEntries: BodyFatEntry[];
  stepEntries: StepEntry[];
  nutritionData: NutritionData;
  phasePlans: PhasePlan[];
  cardioSessions: CardioSession[];
  trainingSessions: TrainingSession[];
  cachedFoods: FoodItem[];
  dailySnapshots: DailySnapshots;
  dailyNeatOverrides: Record<DateKey, DailyNeatOverride>;
  dayNotes: Record<DateKey, DayNote>;
  heartRateEntries: HeartRateEntry[];
}

/**
 * What a calculation accepts: tests, previews and older data may hold only the
 * fields that calculation reads.
 */
export type UserDataInput = Partial<UserData> | null | undefined;
