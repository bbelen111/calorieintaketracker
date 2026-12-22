import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { shallow } from 'zustand/shallow';
import { goals } from '../../constants/goals/goals';
import { isGoalKey } from '../../constants/goals/goalDefinitions';
import {
  clampCustomActivityMultiplier,
  clampCustomActivityPercent,
  DEFAULT_ACTIVITY_MULTIPLIERS,
  getCustomActivityPercent,
} from '../../constants/activity/activityPresets';
import { estimateAutoStepLengthCm } from '../../constants/activity/stepBurn';
import {
  runResumeDayTurnoverCatchUp,
  setupEnergyMapStore,
  useEnergyMapStore,
} from '../../store/useEnergyMapStore';
import { useSwipeableScreens } from '../../hooks/useSwipeableScreens';
import { useAnimatedModal } from '../../hooks/useAnimatedModal';
import { useHardwareBackButton } from '../../hooks/useHardwareBackButton';
import { useHealthConnect } from '../../hooks/useHealthConnect';
import { useFoodCatalogWarmUp } from '../../hooks/useFoodCatalogWarmUp';
import { HealthConnectStatus } from '../../constants/health/healthSources.js';
import {
  DEFAULT_RESTING_HEART_RATE_BPM,
  isHeartRateTrackingEnabled,
  normalizeRestingHeartRate,
  normalizeSessionHeartRate,
} from '../../constants/health/heartRate.js';
import {
  applyHeartRateSummary,
  clearHeartRateFields,
  getStoredTrainingHrBurnModel,
  resolveTrainingHrBurnModel,
  sanitizeSessionHeartRateDetails,
} from '../../utils/calculations/sessionHeartRate.js';
import { saveLastSelectedCardioType } from '../../utils/data/storage';
import {
  STEP_SOURCES,
  calculateStepAverages,
  normalizeCalorieTargetSelection,
  resolveClosestStepRange,
  resolveStepInputForDate,
} from '../../utils/calculations/steps';
import {
  getSettingsParentPage,
  SETTINGS_HOME_PAGE,
} from '../../utils/settings/settingsNavigation';
import { DEV_TOOLS_ENABLED } from '../../dev/devToolsFlag';
import {
  ScreenTabs,
  SCREEN_TABS_BOTTOM_CLEARANCE_PX,
} from './common/ScreenTabs';
import { buildScreenTabs } from './common/screenIcons';
import {
  SCREEN_KEYS,
  normalizeScreenOrder,
} from '../../constants/navigation/screens';
import { AppHeader } from './common/AppHeader';
import { InAppNotificationBanner } from './common/InAppNotificationBanner';
import { GoalSwitchUndoBanner } from './common/GoalSwitchUndoBanner';
import { ToastHost } from './common/ToastHost';
import { showFoodLogToast } from '../../services/toast';
import { LogbookScreen } from './screens/LogbookScreen';
import { TrackerScreen } from './screens/TrackerScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ActivityScreen } from './screens/ActivityScreen';
import { StepsHubScreen } from './screens/StepsHubScreen';
import { WorkoutHubScreen } from './screens/WorkoutHubScreen';
import { CardioHubScreen } from './screens/CardioHubScreen';
import { InsightsScreen } from './screens/InsightsScreen';
import { PhaseDetailScreen } from './screens/PhaseDetailScreen';
import { GoalModal } from './modals/forms/GoalModal';
import { BmrInfoModal } from './modals/info/BmrInfoModal';
import { BmiInfoModal } from './modals/info/BmiInfoModal';
import { FfmiInfoModal } from './modals/info/FfmiInfoModal';
import { AgePickerModal } from './modals/pickers/AgePickerModal';
import { MEAL_TYPE_ORDER } from '../../constants/meal/mealTypes';
import { HeightPickerModal } from './modals/pickers/HeightPickerModal';
import { WeightEntryModal } from './modals/forms/WeightEntryModal';
import { BodyFatEntryModal } from './modals/forms/BodyFatEntryModal';
import { TrainingFavouritesModal } from './modals/lists/TrainingFavouritesModal';
import { StepRangesModal } from './modals/forms/StepRangesModal';
import { DurationPickerModal } from './modals/pickers/DurationPickerModal';
import { CardioFavouritesModal } from './modals/lists/CardioFavouritesModal';
import { TefInfoModal } from './modals/info/TefInfoModal';
import { AdaptiveThermogenesisInfoModal } from './modals/info/AdaptiveThermogenesisInfoModal';
import { RollingEnergyBalanceInfoModal } from './modals/info/RollingEnergyBalanceInfoModal';
import { EpocInfoModal } from './modals/info/EpocInfoModal';
import { CustomTdeeModifierInfoModal } from './modals/info/CustomTdeeModifierInfoModal';
import { NeatInfoModal } from './modals/info/NeatInfoModal';
import { StepsInfoModal } from './modals/info/StepsInfoModal';
import { TrainingInfoModal } from './modals/info/TrainingInfoModal';
import { CardioInfoModal } from './modals/info/CardioInfoModal';
import { GoalInfoModal } from './modals/info/GoalInfoModal';
import { TimePickerModal } from './modals/pickers/TimePickerModal';
import { EpocWindowPickerModal } from './modals/pickers/EpocWindowPickerModal';
import { CustomTdeeModifierPickerModal } from './modals/pickers/CustomTdeeModifierPickerModal';
import {
  DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT,
  MAX_CUSTOM_TDEE_MODIFIER_PERCENT,
  MIN_CUSTOM_TDEE_MODIFIER_PERCENT,
  clampCustomTdeeModifierPercent,
} from '../../utils/calculations/customTdeeModifier';
import { DailyActivityEditorModal } from './modals/forms/DailyActivityEditorModal';
import { DailyActivityCustomModal } from './modals/forms/DailyActivityCustomModal';
import { DailyNeatOverrideModal } from './modals/forms/DailyNeatOverrideModal';
import { RestingHeartRateEntryModal } from './modals/forms/RestingHeartRateEntryModal';
import { HeartRateZonesInfoModal } from './modals/info/HeartRateZonesInfoModal';
import { HeartRatePickerModal } from './modals/pickers/HeartRatePickerModal';
import { useHeartRateSync } from '../../hooks/useHeartRateSync';
import { useNotifications } from '../../hooks/useNotifications';
import { NOTIFICATION_ROUTES } from '../../constants/notifications/notificationConfig';
import {
  MAX_HEART_RATE_MAX_BPM,
  MAX_HEART_RATE_MIN_BPM,
  VO2_MAX_MAX,
  VO2_MAX_MIN,
} from '../../constants/health/heartRate.js';
import { toLocalDateKey } from '../../utils/healthConnectWindow.js';
import {
  discardInterruptedRecording,
  readInterruptedRecording,
} from '../../services/heartRateSensor.js';
import { assessNeatFromHeartRate } from '../../utils/calculations/heartRate.js';
import { TemplatePickerModal } from './modals/pickers/TemplatePickerModal';
import { FoodEntryModal } from './modals/forms/FoodEntryModal';
import { MealTypePickerModal } from './modals/pickers/MealTypePickerModal';
import { StepGoalPickerModal } from './modals/pickers/StepGoalPickerModal';
import { NumericValuePickerModal } from './modals/pickers/NumericValuePickerModal';
import { EnergyPickerModal } from './modals/pickers/EnergyPickerModal';
import { createUnitFormatter } from '../../utils/units/unitFormatter';
import { CalorieTargetModal } from './modals/lists/CalorieTargetModal';
// ...existing code...
import { ConfirmActionModal } from './modals/common/ConfirmActionModal';
import {
  MAX_WEIGHT_KG,
  MIN_WEIGHT_KG,
  clampWeight,
  normalizeDateKey,
} from '../../utils/measurements/weight';
import { clampBodyFat, formatBodyFat } from '../../utils/measurements/bodyFat';
import { normalizeCalendarViewTab } from '../../utils/visuals/calendarList';
import { exportPhaseAsCSV, exportPhaseAsJSON } from '../../utils/export';
import { describeFullExportSummary } from '../../utils/data/fullExport';
import {
  getNutritionTotalsForDate,
  hasNutritionEntriesForDate,
} from '../../utils/phases/phases';
import { resolveSnapshotBreakdownContexts } from '../../utils/calculations/dailySnapshots';
import { resolveDayCalorieTarget } from '../../utils/calculations/dayLedgerPresentation';
import { isStepBasedCardioType } from '../../utils/calculations/steps';
import {
  deriveSessionTimestamps,
  getCurrentLocalTimeString,
  getTimeOfDayFromEpochMs,
  normalizeTimeOfDay,
} from '../../utils/formatting/time';
import { formatDateKeyUtc, getTodayDateKey } from '../../utils/data/dateKeys';
import {
  normalizeMacroLocks,
  normalizeMacroRecommendationSplit,
} from '../../utils/calculations/macroRecommendations';
import { estimateRequiredDailyEnergyDelta } from '../../utils/calculations/phaseTargetPlanning';
import {
  NUTRIENT_PICKER_FIELDS,
  isPickerValueUnchanged,
  formatPickerValueForState,
  normalizePickerValue,
} from '../../utils/food/nutrientPicker';
import { buildRecipeFood, getRecipeStartGrams } from '../../utils/food/recipe';
import {
  buildFallbackFoodFromEntry,
  pickManualRelogIdentity,
  resolveFoodForRelog,
} from '../../utils/food/loggedEntry';
import { closeTopmostStackedModal } from '../../utils/visuals/modalStack';

const WeightTrackerModal = lazy(() =>
  import('./modals/fullscreen/WeightTrackerModal').then((module) => ({
    default: module.WeightTrackerModal,
  }))
);
const BodyFatTrackerModal = lazy(() =>
  import('./modals/fullscreen/BodyFatTrackerModal').then((module) => ({
    default: module.BodyFatTrackerModal,
  }))
);
const StepTrackerModal = lazy(() =>
  import('./modals/fullscreen/StepTrackerModal').then((module) => ({
    default: module.StepTrackerModal,
  }))
);
const CalorieMapModal = lazy(() =>
  import('./modals/fullscreen/CalorieMapModal').then((module) => ({
    default: module.CalorieMapModal,
  }))
);
const CalorieStatsTrackerModal = lazy(() =>
  import('./modals/fullscreen/CalorieStatsTrackerModal').then((module) => ({
    default: module.CalorieStatsTrackerModal,
  }))
);
const SettingsModal = lazy(() =>
  import('./modals/fullscreen/SettingsModal').then((module) => ({
    default: module.SettingsModal,
  }))
);
const NotificationsModal = lazy(() =>
  import('./modals/fullscreen/NotificationsModal').then((module) => ({
    default: module.NotificationsModal,
  }))
);
const FoodSearchModal = lazy(() =>
  import('./modals/fullscreen/FoodSearchModal').then((module) => ({
    default: module.FoodSearchModal,
  }))
);
const CalorieBreakdownModal = lazy(() =>
  import('./modals/info/CalorieBreakdownModal').then((module) => ({
    default: module.CalorieBreakdownModal,
  }))
);
const TrainingModal = lazy(() =>
  import('./modals/forms/TrainingModal').then((module) => ({
    default: module.TrainingModal,
  }))
);
const CardioModal = lazy(() =>
  import('./modals/forms/CardioModal').then((module) => ({
    default: module.CardioModal,
  }))
);
const PhaseCreationModal = lazy(() =>
  import('./modals/forms/PhaseCreationModal').then((module) => ({
    default: module.PhaseCreationModal,
  }))
);
const DailyLogModal = lazy(() =>
  import('./modals/forms/DailyLogModal').then((module) => ({
    default: module.DailyLogModal,
  }))
);
const DayLedgerModal = lazy(() =>
  import('./modals/info/DayLedgerModal').then((module) => ({
    default: module.DayLedgerModal,
  }))
);
const ActivityDayModal = lazy(() =>
  import('./modals/info/ActivityDayModal').then((module) => ({
    default: module.ActivityDayModal,
  }))
);

const AdaptiveThermogenesisModal = lazy(() =>
  import('./modals/fullscreen/AdaptiveThermogenesisModal').then((module) => ({
    default: module.AdaptiveThermogenesisModal,
  }))
);
const RollingEnergyBalanceModal = lazy(() =>
  import('./modals/fullscreen/RollingEnergyBalanceModal').then((module) => ({
    default: module.RollingEnergyBalanceModal,
  }))
);
// Heart-rate surfaces: the tracker and the live-sensor view are fullscreen and
// rarely opened; the pairing sheet pulls in the sensor service.
const HeartRateTrackerModal = lazy(() =>
  import('./modals/fullscreen/HeartRateTrackerModal').then((module) => ({
    default: module.HeartRateTrackerModal,
  }))
);
const LiveHeartRateSessionModal = lazy(() =>
  import('./modals/fullscreen/LiveHeartRateSessionModal').then((module) => ({
    default: module.LiveHeartRateSessionModal,
  }))
);
const HeartRateSensorPairingModal = lazy(() =>
  import('./modals/lists/HeartRateSensorPairingModal').then((module) => ({
    default: module.HeartRateSensorPairingModal,
  }))
);
// Heavy pickers, lazy like the fullscreen modals above: CalendarModal
// (shared Tracker + Daily Ledger calendar), FoodPortionModal and
// MacroPickerModal stay out of the boot-critical bundle.
const CalendarModal = lazy(() =>
  import('./modals/common/CalendarModal').then((module) => ({
    default: module.CalendarModal,
  }))
);
const FoodPortionModal = lazy(() =>
  import('./modals/pickers/FoodPortionModal').then((module) => ({
    default: module.FoodPortionModal,
  }))
);
const MacroPickerModal = lazy(() =>
  import('./modals/pickers/MacroPickerModal').then((module) => ({
    default: module.MacroPickerModal,
  }))
);
const MODAL_CLOSE_DELAY = 180; // Match CSS animation duration (150ms) + buffer
// Weight <-> Body Fat switch: the incoming tracker's fade-in is 200ms
// (`modal-content-fade`); the outgoing one is unmounted once it is fully covered.
const TRACKER_CROSSFADE_MS = 220;
const DEFAULT_TRAINING_INTENSITY = 'moderate';
const FALLBACK_TRAINING_TYPE = 'trainingtype_1';

const defaultCardioSession = {
  date: '',
  type: 'treadmill_walk',
  startTime: '12:00',
  duration: 30,
  intensity: 'moderate',
  effortType: 'intensity',
  averageHeartRate: '',
  stepOverlapEnabled: true,
};

const getDefaultCardioSessionForType = (typeKey, cardioTypes = {}) => {
  const normalizedTypeKey = String(typeKey ?? '').trim();
  const resolvedType = cardioTypes?.[normalizedTypeKey]
    ? normalizedTypeKey
    : defaultCardioSession.type;

  return {
    ...defaultCardioSession,
    date: getTodayDateString(),
    startTime: getCurrentLocalTimeString(),
    type: resolvedType,
    stepOverlapEnabled: isStepBasedCardioType(
      resolvedType,
      cardioTypes?.[resolvedType]
    )
      ? true
      : false,
  };
};

const sanitizeCardioDraft = (draft, cardioTypes = {}) => {
  if (!draft) {
    return null;
  }

  const normalizedDate = normalizeDateKey(draft.date);
  if (!normalizedDate) {
    return null;
  }

  const parsedDuration = Number.parseInt(draft.duration, 10);
  const duration = Number.isFinite(parsedDuration)
    ? Math.max(parsedDuration, 0)
    : 0;

  if (!duration) {
    return null;
  }

  const effortType = draft.effortType ?? 'intensity';
  const startTime = normalizeTimeOfDay(draft.startTime, '12:00');
  const timestamps = deriveSessionTimestamps({
    dateKey: normalizedDate,
    timeOfDay: startTime,
    durationMinutes: duration,
    fallbackStartedAt: draft?.startedAt,
  });
  const session = {
    ...defaultCardioSession,
    ...draft,
    date: normalizedDate,
    startTime,
    startedAt: timestamps.startedAt,
    endedAt: timestamps.endedAt,
    duration,
    intensity: draft.intensity ?? 'moderate',
    effortType,
  };

  if (effortType === 'heartRate') {
    // Out-of-range averages would price at 0 kcal; reject them at save time
    // with the same bounds every calculation uses.
    const heartRate = normalizeSessionHeartRate(
      Number.parseInt(draft.averageHeartRate, 10)
    );

    if (heartRate == null) {
      return null;
    }

    Object.assign(session, sanitizeSessionHeartRateDetails(session));
    session.averageHeartRate = heartRate;
  } else {
    // Intensity sessions carry no heart-rate fields (average, peak, source…).
    const cleared = clearHeartRateFields(session);
    Object.keys(session).forEach((key) => {
      if (!(key in cleared)) {
        delete session[key];
      }
    });
  }

  const selectedType = cardioTypes?.[session.type];
  const isStepBased = isStepBasedCardioType(session.type, selectedType);
  session.stepOverlapEnabled = isStepBased
    ? Boolean(session.stepOverlapEnabled ?? true)
    : false;

  if (session.id !== undefined) {
    delete session.id;
  }

  return session;
};

const defaultTrainingSession = {
  date: '',
  type: FALLBACK_TRAINING_TYPE,
  startTime: '12:00',
  durationHours: 2,
  intensity: 'moderate',
  effortType: 'intensity',
  averageHeartRate: '',
};

const getDefaultTrainingDraftForType = (typeKey, userData = {}) => {
  const normalizedTypeKey = String(typeKey ?? '').trim();
  const selectedType =
    Object.prototype.hasOwnProperty.call(
      userData.trainingType ?? {},
      normalizedTypeKey
    ) || normalizedTypeKey === FALLBACK_TRAINING_TYPE
      ? normalizedTypeKey
      : defaultTrainingSession.type;

  return {
    ...defaultTrainingSession,
    date: getTodayDateString(),
    startTime: getCurrentLocalTimeString(),
    type: selectedType,
    durationHours: Number.isFinite(Number(userData.trainingDuration))
      ? Number(userData.trainingDuration)
      : defaultTrainingSession.durationHours,
  };
};

const sanitizeTrainingSession = (draft) => {
  if (!draft || typeof draft !== 'object') {
    return null;
  }

  const durationHours = Number(draft.durationHours);
  const durationMinutes = Number.isFinite(durationHours)
    ? Math.round(durationHours * 60)
    : 0;

  if (durationMinutes <= 0) {
    return null;
  }

  const effortType = draft.effortType ?? 'intensity';
  const startTime = normalizeTimeOfDay(draft.startTime, '12:00');
  const timestamps = deriveSessionTimestamps({
    dateKey: getTodayDateString(),
    timeOfDay: startTime,
    durationMinutes,
    fallbackStartedAt: draft?.startedAt,
  });

  const session = {
    ...defaultTrainingSession,
    ...draft,
    date: getTodayDateString(),
    startTime,
    startedAt: timestamps.startedAt,
    endedAt: timestamps.endedAt,
    duration: durationMinutes,
    intensity: draft.intensity ?? 'moderate',
    effortType,
  };

  if (effortType === 'heartRate') {
    const heartRate = normalizeSessionHeartRate(
      Number.parseInt(draft.averageHeartRate, 10)
    );

    if (heartRate == null) {
      return null;
    }

    Object.assign(session, sanitizeSessionHeartRateDetails(session));
    session.averageHeartRate = heartRate;
    // New HR lifting sessions let HR pick the intensity; a session loaded for
    // editing carries its stored model, so history never switches formula.
    session.hrBurnModel = resolveTrainingHrBurnModel(draft);
  } else {
    const cleared = clearHeartRateFields(session);
    Object.keys(session).forEach((key) => {
      if (!(key in cleared)) {
        delete session[key];
      }
    });
  }

  if (session.id !== undefined) {
    delete session.id;
  }

  delete session.durationHours;

  return session;
};

const getTodayDateString = () => getTodayDateKey();

const DEFAULT_PORTION_GRAMS = 100;

const parseNullablePhaseNumber = (value) => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return null;
  }

  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? numeric : null;
};

const createDefaultPhaseDraft = () => ({
  name: '',
  creationMode: 'goal',
  startDate: getTodayDateString(),
  endDate: '',
  goalType: 'maintenance',
  targetWeight: '',
  targetBodyFat: '',
});

export const EnergyMapCalculator = () => {
  useEffect(() => {
    setupEnergyMapStore();
  }, []);

  const {
    isLoaded,
    userData,
    weightEntries,
    bodyFatEntries,
    stepEntries,
    stepGoal,
    trainingTypes,
    cardioTypes,
    customCardioTypes,
    cardioFavourites,
    foodFavourites,
    recipes,
    phases,
    activePhaseId,
    isGoalLockedByActivePhase,
    goalDurationDays,
    bmr,
    trainingCalories,
    totalCardioBurn,
    trainingSessions,
    handleUserDataChange,
    setSelectedGoal,
    addStepRange,
    removeStepRange,
    setStepRanges,
    setCalorieTargetSelection,
    addCardioSession,
    removeCardioSession,
    updateCardioSession,
    addTrainingSession,
    updateTrainingSession,
    removeTrainingSession,
    addCardioFavourite,
    removeCardioFavourite,
    trainingFavourites,
    addTrainingFavourite,
    removeTrainingFavourite,
    updateTrainingType,
    removeTrainingType,
    addCustomCardioType,
    removeCustomCardioType,
    calculateTargetForGoal,
    calculateCardioSessionCalories,
    calculateTrainingSessionCalories,
    saveWeightEntry,
    deleteWeightEntry,
    saveBodyFatEntry,
    deleteBodyFatEntry,
    saveStepEntry,
    setStepGoal,
    setDailyNeatOverride,
    nutritionData,
    pinnedFoods,
    cachedFoods,
    addFoodEntry,
    updateFoodEntry,
    deleteFoodEntry,
    deleteMeal,
    togglePinnedFood,
    addFoodFavourite,
    removeFoodFavourite,
    updateFoodFavourite,
    addRecipe,
    updateRecipe,
    updateCachedFoods,
    importUserData,
    createPhase,
    deletePhase,
    archivePhase,
    addDailyLog,
    updateDailyLog,
    deleteDailyLog,
    markSwipeHintSeen,
    markMacroHintSeen,
  } = useEnergyMapStore(
    (state) => ({
      isLoaded: state.isLoaded,
      userData: state.userData,
      weightEntries: state.weightEntries,
      bodyFatEntries: state.bodyFatEntries,
      stepEntries: state.stepEntries,
      stepGoal: state.stepGoal,
      trainingTypes: state.trainingTypes,
      cardioTypes: state.cardioTypes,
      customCardioTypes: state.customCardioTypes,
      cardioFavourites: state.cardioFavourites,
      foodFavourites: state.foodFavourites,
      recipes: state.recipes,
      phases: state.phases,
      activePhaseId: state.activePhaseId,
      isGoalLockedByActivePhase: state.isGoalLockedByActivePhase,
      goalDurationDays: state.goalDurationDays,
      bmr: state.bmr,
      trainingCalories: state.trainingCalories,
      totalCardioBurn: state.totalCardioBurn,
      trainingSessions: state.trainingSessions,
      handleUserDataChange: state.handleUserDataChange,
      setSelectedGoal: state.setSelectedGoal,
      addStepRange: state.addStepRange,
      removeStepRange: state.removeStepRange,
      setStepRanges: state.setStepRanges,
      setCalorieTargetSelection: state.setCalorieTargetSelection,
      addCardioSession: state.addCardioSession,
      removeCardioSession: state.removeCardioSession,
      updateCardioSession: state.updateCardioSession,
      addTrainingSession: state.addTrainingSession,
      updateTrainingSession: state.updateTrainingSession,
      removeTrainingSession: state.removeTrainingSession,
      addCardioFavourite: state.addCardioFavourite,
      removeCardioFavourite: state.removeCardioFavourite,
      trainingFavourites: state.trainingFavourites,
      addTrainingFavourite: state.addTrainingFavourite,
      removeTrainingFavourite: state.removeTrainingFavourite,
      updateTrainingType: state.updateTrainingType,
      removeTrainingType: state.removeTrainingType,
      addCustomCardioType: state.addCustomCardioType,
      removeCustomCardioType: state.removeCustomCardioType,
      calculateTargetForGoal: state.calculateTargetForGoal,
      calculateCardioSessionCalories: state.calculateCardioSessionCalories,
      calculateTrainingSessionCalories: state.calculateTrainingSessionCalories,
      saveWeightEntry: state.saveWeightEntry,
      deleteWeightEntry: state.deleteWeightEntry,
      saveBodyFatEntry: state.saveBodyFatEntry,
      deleteBodyFatEntry: state.deleteBodyFatEntry,
      saveStepEntry: state.saveStepEntry,
      setStepGoal: state.setStepGoal,
      setDailyNeatOverride: state.setDailyNeatOverride,
      markSwipeHintSeen: state.markSwipeHintSeen,
      markMacroHintSeen: state.markMacroHintSeen,
      nutritionData: state.nutritionData,
      pinnedFoods: state.pinnedFoods,
      cachedFoods: state.cachedFoods,
      addFoodEntry: state.addFoodEntry,
      updateFoodEntry: state.updateFoodEntry,
      deleteFoodEntry: state.deleteFoodEntry,
      deleteMeal: state.deleteMeal,
      togglePinnedFood: state.togglePinnedFood,
      addFoodFavourite: state.addFoodFavourite,
      removeFoodFavourite: state.removeFoodFavourite,
      updateFoodFavourite: state.updateFoodFavourite,
      addRecipe: state.addRecipe,
      updateRecipe: state.updateRecipe,
      updateCachedFoods: state.updateCachedFoods,
      importUserData: state.importUserData,
      createPhase: state.createPhase,
      deletePhase: state.deletePhase,
      archivePhase: state.archivePhase,
      addDailyLog: state.addDailyLog,
      updateDailyLog: state.updateDailyLog,
      deleteDailyLog: state.deleteDailyLog,
    }),
    shallow
  );
  // Display / input units (stable until the preference object changes).
  const units = createUnitFormatter(userData.unitPreferences);

  // Health Connect integration for live step tracking
  const healthConnect = useHealthConnect();

  // Heart-rate sync lifecycle (status lives in services/heartRateSync.js).
  const heartRateTrackingEnabled = isHeartRateTrackingEnabled(userData);
  useHeartRateSync({ isLoaded, enabled: heartRateTrackingEnabled });
  // Memoized in the store on its inputs, so this rarely changes identity.
  const heartRateProfile = useEnergyMapStore((state) => state.heartRateProfile);

  // Idle warm-up for the local food catalog (sql.js + bundled SQLite): hides
  // the first-search initialization cost once the app has settled. See
  // hooks/useFoodCatalogWarmUp.js.
  useFoodCatalogWarmUp();

  // Screen arrangement (Settings -> Navigation). Slot numbers move with the
  // user's order, so look screens up by key.
  const screenOrder = useMemo(
    () => normalizeScreenOrder(userData.screenOrder),
    [userData.screenOrder]
  );
  const screenTabs = useMemo(() => buildScreenTabs(screenOrder), [screenOrder]);
  const loopScreens = userData.screenLoopEnabled !== false;
  const homeIndex = screenOrder.indexOf(SCREEN_KEYS.HOME);
  const logbookIndex = screenOrder.indexOf(SCREEN_KEYS.LOGBOOK);
  const trackerIndex = screenOrder.indexOf(SCREEN_KEYS.TRACKER);
  const activityIndex = screenOrder.indexOf(SCREEN_KEYS.ACTIVITY);

  const viewportRef = useRef(null);
  const {
    currentScreen,
    visibleScreen,
    getSlideProps,
    handlers,
    goToScreen,
    isSwiping,
  } = useSwipeableScreens(screenTabs.length, viewportRef, homeIndex, {
    loop: loopScreens,
    screenKeys: screenOrder,
  });

  // Swipe-affordance coach mark: shown until the user swipes or taps a tab
  const hasSeenSwipeHint = userData.hasSeenSwipeHint === true;

  useEffect(() => {
    if (!hasSeenSwipeHint && isSwiping) {
      markSwipeHintSeen();
    }
  }, [hasSeenSwipeHint, isSwiping, markSwipeHintSeen]);

  const handleTabSelect = useCallback(
    (index) => {
      if (!hasSeenSwipeHint) {
        markSwipeHintSeen();
      }
      goToScreen(index);
    },
    [goToScreen, hasSeenSwipeHint, markSwipeHintSeen]
  );

  // Today's local date key (shared across derived selectors and snapshot reads
  // so midnight rollover stays synchronized).
  const todayDateKey = getTodayDateString();
  // Today's derived snapshot (cache) feeds the header's glanceable stats
  const todaySnapshot = userData.dailySnapshots?.[todayDateKey] ?? null;

  const selectedGoal = userData.selectedGoal ?? 'maintenance';
  const [tempSelectedGoal, setTempSelectedGoal] = useState('maintenance');
  const [goalSwitchUndo, setGoalSwitchUndo] = useState(null);
  const goalSwitchUndoSeqRef = useRef(0);
  const [tempAge, setTempAge] = useState(userData.age);
  const [tempHeight, setTempHeight] = useState(userData.height);
  const [trainingDraft, setTrainingDraft] = useState(() =>
    getDefaultTrainingDraftForType(userData.selectedTrainingType, userData)
  );
  const [trainingFavouriteDraft, setTrainingFavouriteDraft] = useState(() =>
    getDefaultTrainingDraftForType(userData.selectedTrainingType, userData)
  );
  const [trainingModalMode, setTrainingModalMode] = useState('session');
  const [editingTrainingSessionId, setEditingTrainingSessionId] =
    useState(null);
  const [tempTimePickerValue, setTempTimePickerValue] = useState('12:00');
  const [timePickerTarget, setTimePickerTarget] = useState(null);
  const [timePickerTitle, setTimePickerTitle] = useState('Select Time');
  const notificationTimePickerCallbackRef = useRef(null);
  const [tempEpocWindowValue, setTempEpocWindowValue] = useState(
    userData.epocCarryoverHours ?? 6
  );
  const [tempCustomTdeeModifierPercent, setTempCustomTdeeModifierPercent] =
    useState(() =>
      clampCustomTdeeModifierPercent(
        userData.customTdeeModifierPercent,
        DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
      )
    );
  const [selectedBreakdownRequest, setSelectedBreakdownRequest] =
    useState(null);
  const [cardioDraft, setCardioDraft] = useState(() =>
    getDefaultCardioSessionForType(
      userData?.lastSelectedCardioType,
      cardioTypes
    )
  );
  const [favouriteDraft, setFavouriteDraft] = useState(() =>
    getDefaultCardioSessionForType(
      userData?.lastSelectedCardioType,
      cardioTypes
    )
  );
  const [cardioModalMode, setCardioModalMode] = useState('add');
  const [activityEditorDay, setActivityEditorDay] = useState(null);
  const [dailyNeatOverrideVersion, setDailyNeatOverrideVersion] = useState(0);
  const [customActivityPercent, setCustomActivityPercent] = useState(
    Math.round(DEFAULT_ACTIVITY_MULTIPLIERS.training * 100)
  );
  const [durationPickerValue, setDurationPickerValue] = useState(
    userData.trainingDuration
  );
  const [durationPickerTitle, setDurationPickerTitle] =
    useState('Training Duration');
  const durationPickerOnSaveRef = useRef(null);
  const [editingCardioId, setEditingCardioId] = useState(null);
  const [weightEntryDraft, setWeightEntryDraft] = useState(() => ({
    date: getTodayDateString(),
    weight: clampWeight(userData.weight) ?? userData.weight,
  }));
  const [weightEntryMode, setWeightEntryMode] = useState('add');
  const [weightEntryOriginalDate, setWeightEntryOriginalDate] = useState(null);
  const [isWeightDateLocked, setIsWeightDateLocked] = useState(false);
  const [weightEntryError, setWeightEntryError] = useState('');

  const [bodyFatEntryDraft, setBodyFatEntryDraft] = useState(() => ({
    date: getTodayDateString(),
    bodyFat: clampBodyFat(18) ?? 18,
  }));
  const [bodyFatEntryMode, setBodyFatEntryMode] = useState('add');
  const [bodyFatEntryOriginalDate, setBodyFatEntryOriginalDate] =
    useState(null);
  const [isBodyFatDateLocked, setIsBodyFatDateLocked] = useState(false);
  const [bodyFatEntryError, setBodyFatEntryError] = useState('');

  // Phase-related state
  const [phaseDraft, setPhaseDraft] = useState(createDefaultPhaseDraft);
  const [phaseError, setPhaseError] = useState('');
  const [selectedPhaseId, setSelectedPhaseId] = useState(null);
  const [activeActivityHub, setActiveActivityHub] = useState(null);

  const selectedPhase = useMemo(
    () =>
      selectedPhaseId == null
        ? null
        : (phases.find((phase) => phase.id === selectedPhaseId) ?? null),
    [phases, selectedPhaseId]
  );

  const setPhaseDraftField = useCallback((field, value) => {
    setPhaseDraft((prev) => ({ ...prev, [field]: value }));
  }, []);

  const setPhaseCreationMode = useCallback((nextMode) => {
    const mode = nextMode === 'target' ? 'target' : 'goal';
    setPhaseDraft((prev) => ({
      ...prev,
      creationMode: mode,
      endDate: mode === 'goal' ? '' : prev.endDate,
    }));
  }, []);

  // Daily log state (reference-based)
  const [dailyLogDate, setDailyLogDate] = useState(getTodayDateString());
  const [dailyLogWeightRef, setDailyLogWeightRef] = useState('');
  const [dailyLogBodyFatRef, setDailyLogBodyFatRef] = useState('');
  const [dailyLogNutritionRef, setDailyLogNutritionRef] = useState('');
  const [dailyLogNotes, setDailyLogNotes] = useState('');
  const [dailyLogCompleted, setDailyLogCompleted] = useState(false);
  const [dailyLogMode, setDailyLogMode] = useState('add');
  const [dailyLogError, setDailyLogError] = useState('');
  const [dailyLogDateLocked, setDailyLogDateLocked] = useState(false);

  // Calendar picker state
  const [trackerSelectedDate, setTrackerSelectedDate] =
    useState(getTodayDateString());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());

  // Day Ledger state (daily snapshot browser; picked calendar day)
  const [dayLedgerSelectedDate, setDayLedgerSelectedDate] = useState(null);

  // Food entry state
  const [foodEntryMode, setFoodEntryMode] = useState('add'); // 'add' or 'edit'
  const [editingFoodEntryId, setEditingFoodEntryId] = useState(null);
  const [editingMealType, setEditingMealType] = useState(null);
  const [editingManualFavouriteId, setEditingManualFavouriteId] =
    useState(null);
  // The weightless recent entry a prefilled Manual Entry form was opened from.
  const [manualRelogEntry, setManualRelogEntry] = useState(null);
  const [foodMealType, setFoodMealType] = useState('');
  const [foodName, setFoodName] = useState('');
  const [foodCalories, setFoodCalories] = useState('');
  const [foodProtein, setFoodProtein] = useState('');
  const [foodCarbs, setFoodCarbs] = useState('');
  const [foodFats, setFoodFats] = useState('');
  const [foodFiber, setFoodFiber] = useState('');
  const [foodSodium, setFoodSodium] = useState('');
  const [foodSaturatedFats, setFoodSaturatedFats] = useState('');
  const [foodSugars, setFoodSugars] = useState('');
  const [foodNutrientPickerConfig, setFoodNutrientPickerConfig] =
    useState(null);
  const [selectedFoodForPortion, setSelectedFoodForPortion] = useState(null);
  const [editingPortionEntry, setEditingPortionEntry] = useState(null);
  const [portionInitialGrams, setPortionInitialGrams] = useState(null);
  const [tempMacroRecommendationSplit, setTempMacroRecommendationSplit] =
    useState(() =>
      normalizeMacroRecommendationSplit(userData.macroRecommendationSplit)
    );
  const [tempMacroLocks, setTempMacroLocks] = useState(() =>
    normalizeMacroLocks(userData.macroLocks)
  );
  const trackerSwitchTimeoutRef = useRef(null);
  const trackerSwitchIdRef = useRef(0);
  // Per-tracker fade flag for Weight <-> Body Fat switches. Tracked
  // independently (never as a single active target) so switching away from a
  // crossfaded tracker never drops its `modal-content-fade` class while it is
  // still mounted underneath (which would re-trigger `.modal-content`'s
  // slide-up animation from opacity 0).
  const [trackerFadeIn, setTrackerFadeIn] = useState({
    weight: false,
    bodyFat: false,
  });

  const todayTrainingSessions = useMemo(
    () =>
      (trainingSessions ?? []).filter(
        (session) => normalizeDateKey(session?.date) === todayDateKey
      ),
    [trainingSessions, todayDateKey]
  );

  const selectedDay = todayTrainingSessions.length > 0 ? 'training' : 'rest';
  const todayNeatOverride = userData.dailyNeatOverrides?.[todayDateKey] ?? null;

  // Confirm action state
  const [confirmActionTitle, setConfirmActionTitle] = useState('');
  const [confirmActionDescription, setConfirmActionDescription] = useState('');
  const [confirmActionLabel, setConfirmActionLabel] = useState('Confirm');
  const [confirmActionTone, setConfirmActionTone] = useState('danger');
  const [confirmActionCallback, setConfirmActionCallback] = useState(null);
  const confirmActionModal = useAnimatedModal();

  const handleConfirmAction = useCallback(() => {
    try {
      if (typeof confirmActionCallback === 'function') {
        confirmActionCallback();
      }
    } finally {
      confirmActionModal.requestClose();
    }
  }, [confirmActionCallback, confirmActionModal]);

  const handleCancelConfirmAction = useCallback(() => {
    confirmActionModal.requestClose();
  }, [confirmActionModal]);

  const goalModal = useAnimatedModal();
  const bmrModal = useAnimatedModal();
  const bmiModal = useAnimatedModal();
  const ffmiModal = useAnimatedModal();
  const ageModal = useAnimatedModal();
  const heightModal = useAnimatedModal();
  const weightTrackerModal = useAnimatedModal();
  const weightEntryModal = useAnimatedModal();
  const bodyFatTrackerModal = useAnimatedModal();
  const bodyFatEntryModal = useAnimatedModal();
  const settingsModal = useAnimatedModal();
  const notificationsModal = useAnimatedModal();
  const [settingsPage, setSettingsPage] = useState('home');
  const openSettingsModal = useCallback(() => {
    setSettingsPage('home');
    settingsModal.open();
  }, [settingsModal.open]);
  const openNotificationsModal = useCallback(() => {
    notificationsModal.open();
  }, [notificationsModal.open]);
  const openNotificationSettingsFromInbox = useCallback(() => {
    notificationsModal.requestClose();
    setSettingsPage('notifications');
    settingsModal.open();
  }, [notificationsModal.requestClose, settingsModal.open]);
  const handleSettingsBack = useCallback(() => {
    const parentPage = getSettingsParentPage(settingsPage);
    if (parentPage) {
      setSettingsPage(parentPage);
      return true;
    }

    settingsModal.requestClose();
    return true;
  }, [settingsModal.requestClose, settingsPage]);
  const dailyActivityEditorModal = useAnimatedModal();
  const dailyActivityCustomModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const dailyNeatOverrideModal = useAnimatedModal();
  const stepRangesModal = useAnimatedModal();
  const trainingModal = useAnimatedModal();
  const durationPickerModal = useAnimatedModal();
  const cardioModal = useAnimatedModal();
  const cardioFavouritesModal = useAnimatedModal();
  const cardioFavouriteEditorModal = useAnimatedModal();
  const trainingFavouritesModal = useAnimatedModal();
  const trainingFavouriteEditorModal = useAnimatedModal();
  const calorieBreakdownModal = useAnimatedModal();
  const tefInfoModal = useAnimatedModal();
  const adaptiveThermogenesisInfoModal = useAnimatedModal();
  const adaptiveThermogenesisModal = useAnimatedModal();
  const rollingEnergyBalanceInfoModal = useAnimatedModal();
  const rollingEnergyBalanceModal = useAnimatedModal();
  const epocInfoModal = useAnimatedModal();
  const customTdeeModifierInfoModal = useAnimatedModal();
  const neatInfoModal = useAnimatedModal();
  const stepsInfoModal = useAnimatedModal();
  const trainingInfoModal = useAnimatedModal();
  const cardioInfoModal = useAnimatedModal();
  const goalInfoModal = useAnimatedModal();
  const timePickerModal = useAnimatedModal();
  const epocWindowPickerModal = useAnimatedModal();
  const customTdeeModifierPickerModal = useAnimatedModal();
  const phaseCreationModal = useAnimatedModal();
  const templatePickerModal = useAnimatedModal();
  const dailyLogModal = useAnimatedModal();
  const calendarModal = useAnimatedModal();
  const [calendarModalMode, setCalendarModalMode] = useState('tracker');
  const [measurementHistoryMetric, setMeasurementHistoryMetric] =
    useState('weight');
  const { open: openCalendarModal } = calendarModal;
  const openTrackerCalendar = useCallback(() => {
    setCalendarModalMode('tracker');
    openCalendarModal();
  }, [openCalendarModal]);
  const openDayLedgerCalendar = useCallback(() => {
    setDayLedgerSelectedDate(null);
    setCalendarModalMode('ledger');
    openCalendarModal();
  }, [openCalendarModal]);
  const openActivityCalendar = useCallback(() => {
    const todayKey = getTodayDateKey();
    const [yearStr, monthStr] = todayKey.split('-');
    const parsedYear = Number(yearStr);
    const parsedMonth = Number(monthStr) - 1;
    if (
      Number.isInteger(parsedYear) &&
      Number.isInteger(parsedMonth) &&
      parsedMonth >= 0 &&
      parsedMonth <= 11
    ) {
      setCalendarYear(parsedYear);
      setCalendarMonth(parsedMonth);
    }
    setCalendarModalMode('activity');
    openCalendarModal();
  }, [openCalendarModal]);
  const openMeasurementHistory = useCallback(
    (metric) => {
      const storeState = useEnergyMapStore.getState();
      const entriesForMetric =
        metric === 'bodyFat'
          ? (storeState.bodyFatEntries ?? [])
          : metric === 'heartRate'
            ? (storeState.heartRateEntries ?? [])
            : (storeState.weightEntries ?? []);
      const latestDateKey =
        normalizeDateKey(entriesForMetric.at(-1)?.date) ?? getTodayDateKey();
      const [yearStr, monthStr] = latestDateKey.split('-');
      const parsedYear = Number(yearStr);
      const parsedMonth = Number(monthStr) - 1;
      if (
        Number.isInteger(parsedYear) &&
        Number.isInteger(parsedMonth) &&
        parsedMonth >= 0 &&
        parsedMonth <= 11
      ) {
        setCalendarYear(parsedYear);
        setCalendarMonth(parsedMonth);
      }
      setMeasurementHistoryMetric(metric);
      setCalendarModalMode('measurement');
      openCalendarModal();
    },
    [openCalendarModal]
  );
  const openWeightHistory = useCallback(
    () => openMeasurementHistory('weight'),
    [openMeasurementHistory]
  );
  const openBodyFatHistory = useCallback(
    () => openMeasurementHistory('bodyFat'),
    [openMeasurementHistory]
  );
  const openHeartRateHistory = useCallback(
    () => openMeasurementHistory('heartRate'),
    [openMeasurementHistory]
  );
  const trackerCalendarHandle = useMemo(
    () => ({ open: openTrackerCalendar }),
    [openTrackerCalendar]
  );
  const calorieStatsTrackerModal = useAnimatedModal();
  const dayLedgerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const activityDayModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const [activityDayDate, setActivityDayDate] = useState(null);
  const foodEntryModal = useAnimatedModal();
  const foodNutrientPickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const mealTypePickerModal = useAnimatedModal();
  const foodSearchModal = useAnimatedModal();
  const foodPortionModal = useAnimatedModal();
  const stepTrackerModal = useAnimatedModal();
  const calorieMapModal = useAnimatedModal();
  const stepGoalPickerModal = useAnimatedModal();
  const stepLengthPickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const macroPickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const calorieTargetModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  // --- Heart rate (see docs/agents/heart-rate.md) ---
  const heartRateTrackerModal = useAnimatedModal();
  const restingHeartRateEntryModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const heartRateZonesInfoModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const maxHeartRatePickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const vo2MaxPickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const heartRateSensorPairingModal = useAnimatedModal(
    false,
    MODAL_CLOSE_DELAY
  );
  const liveHeartRateModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  // The entry draft follows the weight / body fat entry modals (`mode`, `date`,
  // `originalDate`, `error`); the sheet is also keyed by `version` so each open
  // starts with fresh camera state.
  const [restingHeartRateEntry, setRestingHeartRateEntry] = useState({
    version: 0,
    mode: 'add',
    date: null,
    originalDate: null,
    bpm: DEFAULT_RESTING_HEART_RATE_BPM,
    error: '',
  });
  const [liveRecordingKind, setLiveRecordingKind] = useState('cardio');
  // ...existing code...

  // --- Cross-navigation: Adaptive Thermogenesis <-> Rolling Energy Balance ---
  // Transient, parent-owned analysis context. It pins Rolling Energy Balance to
  // the Smart signal's exact 28-calendar-day source range; it never changes any
  // calculation, only which days the ledger is viewing.
  const [energyAnalysisContext, setEnergyAnalysisContext] = useState(null);

  const dismissEnergyAnalysisContext = useCallback(() => {
    setEnergyAnalysisContext(null);
  }, []);

  const handleOpenRollingBalanceFromThermogenesis = useCallback(
    (smartDetails) => {
      const rangeStart = normalizeDateKey(smartDetails?.windowStart);
      const rangeEnd = normalizeDateKey(smartDetails?.windowEnd);
      if (rangeStart && rangeEnd && rangeStart <= rangeEnd) {
        setEnergyAnalysisContext({
          origin: 'adaptive-thermogenesis',
          rangeStart,
          rangeEnd,
        });
      }
      rollingEnergyBalanceModal.open();
      adaptiveThermogenesisModal.requestClose();
    },
    [adaptiveThermogenesisModal, rollingEnergyBalanceModal]
  );

  const handleOpenThermogenesisFromRollingBalance = useCallback(() => {
    adaptiveThermogenesisModal.open();
    rollingEnergyBalanceModal.requestClose();
  }, [adaptiveThermogenesisModal, rollingEnergyBalanceModal]);

  // --- Day Ledger (daily snapshot browser) ---
  // Toggle contract: same date again clears the selection (null).
  const handleDayLedgerSelectDay = useCallback((dateKey) => {
    setDayLedgerSelectedDate(normalizeDateKey(dateKey));
  }, []);

  // The detail modal opens ONLY from the tappable preview panel.
  const handleOpenDayLedgerDetail = useCallback(
    (dateKey) => {
      const normalized = normalizeDateKey(dateKey);
      if (!normalized) {
        return;
      }
      setDayLedgerSelectedDate(normalized);
      dayLedgerModal.open();
    },
    [dayLedgerModal]
  );

  // Reset picked-day temp state shortly after the ledger calendar finishes closing.
  useEffect(() => {
    if (!calendarModal.isClosing || calendarModalMode !== 'ledger') {
      return undefined;
    }
    const timeout = setTimeout(() => {
      setDayLedgerSelectedDate(null);
    }, MODAL_CLOSE_DELAY);
    return () => clearTimeout(timeout);
  }, [calendarModal.isClosing, calendarModalMode]);

  // Reset standalone DayLedgerModal selection when closing without an underlying CalendarModal.
  useEffect(() => {
    if (
      !dayLedgerModal.isClosing ||
      calendarModal.isOpen ||
      calendarModal.isClosing
    ) {
      return undefined;
    }
    const timeout = setTimeout(() => {
      setDayLedgerSelectedDate(null);
    }, MODAL_CLOSE_DELAY);
    return () => clearTimeout(timeout);
  }, [calendarModal.isClosing, calendarModal.isOpen, dayLedgerModal.isClosing]);

  const handleOpenActivityDay = useCallback(
    (dateKey) => {
      const normalized = normalizeDateKey(dateKey);
      if (!normalized) {
        return;
      }
      setActivityDayDate(normalized);
      activityDayModal.open();
    },
    [activityDayModal]
  );

  useEffect(() => {
    if (!calendarModal.isClosing || calendarModalMode !== 'activity') {
      return undefined;
    }
    const timeout = setTimeout(() => {
      setActivityDayDate(null);
    }, MODAL_CLOSE_DELAY);
    return () => clearTimeout(timeout);
  }, [calendarModal.isClosing, calendarModalMode]);

  useEffect(() => {
    if (
      !activityDayModal.isClosing ||
      calendarModal.isOpen ||
      calendarModal.isClosing
    ) {
      return undefined;
    }
    const timeout = setTimeout(() => {
      setActivityDayDate(null);
    }, MODAL_CLOSE_DELAY);
    return () => clearTimeout(timeout);
  }, [
    activityDayModal.isClosing,
    calendarModal.isClosing,
    calendarModal.isOpen,
  ]);

  // The analysis context is transient: once Rolling Balance has fully closed
  // (exit animation included), drop any leftover pinned range so the next
  // visit starts from the ordinary ledger view. Deferred to the next frame to
  // match the modal's deferred-scroll effect idiom.
  useEffect(() => {
    if (
      rollingEnergyBalanceModal.isOpen ||
      rollingEnergyBalanceModal.isClosing
    ) {
      return undefined;
    }
    const frame = requestAnimationFrame(() => {
      setEnergyAnalysisContext((prev) => (prev === null ? prev : null));
    });
    return () => cancelAnimationFrame(frame);
  }, [rollingEnergyBalanceModal.isOpen, rollingEnergyBalanceModal.isClosing]);

  const isAnyModalOpen = [
    confirmActionModal,
    heartRateSensorPairingModal,
    maxHeartRatePickerModal,
    vo2MaxPickerModal,
    heartRateZonesInfoModal,
    restingHeartRateEntryModal,
    liveHeartRateModal,
    heartRateTrackerModal,
    foodPortionModal,
    foodEntryModal,
    foodNutrientPickerModal,
    foodSearchModal,
    mealTypePickerModal,
    calorieStatsTrackerModal,
    calendarModal,
    dayLedgerModal,
    dailyLogModal,
    templatePickerModal,
    phaseCreationModal,
    adaptiveThermogenesisInfoModal,
    adaptiveThermogenesisModal,
    rollingEnergyBalanceInfoModal,
    rollingEnergyBalanceModal,
    tefInfoModal,
    neatInfoModal,
    stepsInfoModal,
    trainingInfoModal,
    cardioInfoModal,
    goalInfoModal,
    calorieBreakdownModal,
    cardioFavouriteEditorModal,
    cardioFavouritesModal,
    cardioModal,
    durationPickerModal,
    trainingModal,
    trainingFavouritesModal,
    trainingFavouriteEditorModal,
    stepRangesModal,
    stepTrackerModal,
    stepGoalPickerModal,
    stepLengthPickerModal,
    macroPickerModal,
    calorieTargetModal,
    dailyActivityCustomModal,
    dailyActivityEditorModal,
    dailyNeatOverrideModal,
    calorieMapModal,
    notificationsModal,
    settingsModal,
    bodyFatEntryModal,
    bodyFatTrackerModal,
    weightEntryModal,
    weightTrackerModal,
    heightModal,
    ageModal,
    ffmiModal,
    bmiModal,
    bmrModal,
    goalModal,
    timePickerModal,
    epocWindowPickerModal,
    customTdeeModifierPickerModal,
  ].some((modal) => modal?.isOpen || modal?.isClosing);

  const closeTopmostModal = useCallback(() => {
    // Hardware back behaves like Escape on whatever modal is visually on top.
    // That has to come from the shared modal stack, not the list below: the list
    // only knows the orchestrator's own modals, so a child modal opened from
    // inside one (the Add Custom Food form, the recipe ingredient page, the
    // portion sheet it opens, a wheel picker...) was invisible to it and back
    // closed its PARENT - e.g. the whole Food Search page - underneath it.
    if (closeTopmostStackedModal()) {
      return true;
    }

    // Fallback for anything that is open but has no stacked dismissal.
    const modalStack = [
      confirmActionModal,
      // Heart-rate children sit above their parents (pairing over the live
      // view, pickers/info/entry over Settings or the HR tracker, the live
      // view over the cardio/training form).
      heartRateSensorPairingModal,
      maxHeartRatePickerModal,
      vo2MaxPickerModal,
      heartRateZonesInfoModal,
      restingHeartRateEntryModal,
      bodyFatEntryModal,
      weightEntryModal,
      liveHeartRateModal,
      // Detail sits above the calendar when both are open: close it first.
      dayLedgerModal,
      foodPortionModal,
      foodEntryModal,
      foodNutrientPickerModal,
      foodSearchModal,
      mealTypePickerModal,
      calorieStatsTrackerModal,
      // Rolling Energy Balance can be opened over the Daily Ledger calendar,
      // so it (and its info child) closes before the calendar underneath.
      rollingEnergyBalanceInfoModal,
      rollingEnergyBalanceModal,
      calendarModal,
      heartRateTrackerModal,
      dailyLogModal,
      templatePickerModal,
      phaseCreationModal,
      adaptiveThermogenesisInfoModal,
      adaptiveThermogenesisModal,
      rollingEnergyBalanceInfoModal,
      rollingEnergyBalanceModal,
      tefInfoModal,
      neatInfoModal,
      stepsInfoModal,
      trainingInfoModal,
      cardioInfoModal,
      goalInfoModal,
      calorieBreakdownModal,
      cardioFavouriteEditorModal,
      cardioFavouritesModal,
      cardioModal,
      durationPickerModal,
      trainingModal,
      trainingFavouritesModal,
      trainingFavouriteEditorModal,
      stepRangesModal,
      stepTrackerModal,
      stepGoalPickerModal,
      stepLengthPickerModal,
      macroPickerModal,
      calorieTargetModal,
      dailyActivityCustomModal,
      dailyActivityEditorModal,
      dailyNeatOverrideModal,
      bodyFatTrackerModal,
      weightTrackerModal,
      heightModal,
      ageModal,
      ffmiModal,
      bmiModal,
      bmrModal,
      goalModal,
      timePickerModal,
      epocWindowPickerModal,
      epocInfoModal,
      customTdeeModifierPickerModal,
      customTdeeModifierInfoModal,
      calorieMapModal,
      notificationsModal,
      settingsModal,
    ];

    for (const modal of modalStack) {
      if (modal?.isOpen && !modal.isClosing) {
        if (modal === settingsModal) {
          handleSettingsBack();
        } else {
          modal.requestClose();
        }
        return true;
      }
    }

    if (
      screenOrder[visibleScreen] === SCREEN_KEYS.ACTIVITY &&
      activeActivityHub !== null
    ) {
      setActiveActivityHub(null);
      return true;
    }

    if (
      screenOrder[visibleScreen] === SCREEN_KEYS.LOGBOOK &&
      selectedPhaseId !== null
    ) {
      setSelectedPhaseId(null);
      return true;
    }

    return false;
  }, [
    activeActivityHub,
    selectedPhaseId,
    adaptiveThermogenesisInfoModal,
    adaptiveThermogenesisModal,
    rollingEnergyBalanceInfoModal,
    rollingEnergyBalanceModal,
    ageModal,
    bmiModal,
    bmrModal,
    bodyFatEntryModal,
    bodyFatTrackerModal,
    calorieBreakdownModal,
    calorieMapModal,
    calorieStatsTrackerModal,
    calendarModal,
    calorieTargetModal,
    cardioFavouriteEditorModal,
    cardioFavouritesModal,
    cardioModal,
    confirmActionModal,
    dailyActivityCustomModal,
    dailyActivityEditorModal,
    dailyNeatOverrideModal,
    dayLedgerModal,
    dailyLogModal,
    durationPickerModal,
    epocInfoModal,
    epocWindowPickerModal,
    customTdeeModifierInfoModal,
    customTdeeModifierPickerModal,
    ffmiModal,
    foodEntryModal,
    foodNutrientPickerModal,
    foodPortionModal,
    foodSearchModal,
    goalModal,
    heightModal,
    mealTypePickerModal,
    macroPickerModal,
    phaseCreationModal,
    notificationsModal,
    screenOrder,
    settingsModal,
    stepGoalPickerModal,
    stepLengthPickerModal,
    stepRangesModal,
    stepTrackerModal,
    tefInfoModal,
    neatInfoModal,
    stepsInfoModal,
    trainingInfoModal,
    cardioInfoModal,
    goalInfoModal,
    templatePickerModal,
    timePickerModal,
    trainingFavouriteEditorModal,
    trainingFavouritesModal,
    trainingModal,
    weightEntryModal,
    weightTrackerModal,
    heartRateSensorPairingModal,
    maxHeartRatePickerModal,
    vo2MaxPickerModal,
    heartRateZonesInfoModal,
    restingHeartRateEntryModal,
    liveHeartRateModal,
    heartRateTrackerModal,
    handleSettingsBack,
    visibleScreen,
  ]);

  const { showExitHint } = useHardwareBackButton({
    currentScreen,
    homeIndex,
    goToScreen,
    closeTopmostModal,
  });

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      return undefined;
    }

    let appStateListener = null;

    const setup = async () => {
      appStateListener = await App.addListener(
        'appStateChange',
        ({ isActive }) => {
          if (!isActive) {
            return;
          }

          const store = useEnergyMapStore.getState();
          if (!store.isLoaded) {
            return;
          }

          // Defer the day-turnover catch-up out of the native listener
          // callback: it performs synchronous store updates, which must
          // never run inside the listener (midnight turnover freeze guard).
          setTimeout(() => {
            try {
              runResumeDayTurnoverCatchUp();
            } catch (error) {
              console.error('Failed resume day-turnover catch-up', error);
            }
          }, 0);
        }
      );
    };

    setup();

    return () => {
      appStateListener?.remove?.();
    };
  }, []);

  useEffect(() => {
    setTempAge(userData.age);
  }, [userData.age]);

  useEffect(() => {
    setTempHeight(userData.height);
  }, [userData.height]);

  useEffect(() => {
    if (!durationPickerModal.isOpen) {
      durationPickerOnSaveRef.current = null;
    }
  }, [durationPickerModal.isOpen]);

  const latestWeightEntry = useMemo(
    () =>
      weightEntries.length ? weightEntries[weightEntries.length - 1] : null,
    [weightEntries]
  );

  const latestBodyFatEntry = useMemo(
    () =>
      bodyFatEntries.length ? bodyFatEntries[bodyFatEntries.length - 1] : null,
    [bodyFatEntries]
  );

  const openWeightTracker = useCallback(() => {
    setWeightEntryError('');
    setTrackerFadeIn((prev) =>
      prev.weight ? { ...prev, weight: false } : prev
    );
    weightTrackerModal.open();
  }, [weightTrackerModal]);

  const openBodyFatTracker = useCallback(() => {
    // Enable tracking implicitly if accessed via quick tile
    if (!userData.bodyFatTrackingEnabled) {
      // We'll just open it, the modal works without the setting being explicitly on,
      // or we could dispatch an update here.
      // For now, let's just open the tracker.
    }
    setBodyFatEntryError('');
    setTrackerFadeIn((prev) =>
      prev.bodyFat ? { ...prev, bodyFat: false } : prev
    );
    bodyFatTrackerModal.open();
  }, [bodyFatTrackerModal, userData.bodyFatTrackingEnabled]);

  const closeWeightTracker = useCallback(() => {
    trackerSwitchIdRef.current += 1;
    weightTrackerModal.requestClose();
  }, [weightTrackerModal]);

  const closeBodyFatTracker = useCallback(() => {
    trackerSwitchIdRef.current += 1;
    bodyFatTrackerModal.requestClose();
  }, [bodyFatTrackerModal]);

  // Weight <-> Body Fat switch is a crossfade, not close-then-open: the target
  // fades in (`modal-content-fade`) on top of the source, which stays fully
  // opaque underneath and is only unmounted once the target covers it, so the
  // app never shows through between the two. The source is force-closed on
  // purpose: it is entirely hidden by then, so there is no exit animation to cut.
  const runTrackerSwitch = useCallback(
    ({ target, targetModal, source, preload, openTarget }) => {
      // Ignore re-entrant taps while a crossfade is already playing or if the
      // target is still mounted underneath: canceling the pending unmount would
      // leave the target trapped below the source's z-index lane.
      if (
        trackerSwitchTimeoutRef.current !== null ||
        !source.isOpen ||
        source.isClosing ||
        targetModal.isOpen ||
        targetModal.isClosing
      ) {
        return;
      }
      const switchId = ++trackerSwitchIdRef.current;
      // The target's lazy chunk may not be loaded yet; wait for it so the fade
      // starts the moment the modal mounts instead of racing the unmount timer.
      Promise.resolve(preload())
        .catch(() => {})
        .then(() => {
          if (trackerSwitchIdRef.current !== switchId) return;
          // Flag after the opener: the plain opener clears only `target`'s flag,
          // and in the same batch setting `target: true` wins without touching
          // the outgoing source's flag.
          openTarget();
          setTrackerFadeIn((prev) =>
            prev[target] ? prev : { ...prev, [target]: true }
          );
          trackerSwitchTimeoutRef.current = setTimeout(() => {
            trackerSwitchTimeoutRef.current = null;
            source.forceClose();
          }, TRACKER_CROSSFADE_MS);
        });
    },
    []
  );

  const handleSwitchToBodyFat = useCallback(() => {
    runTrackerSwitch({
      target: 'bodyFat',
      targetModal: bodyFatTrackerModal,
      source: weightTrackerModal,
      preload: () => import('./modals/fullscreen/BodyFatTrackerModal'),
      openTarget: openBodyFatTracker,
    });
  }, [
    bodyFatTrackerModal,
    openBodyFatTracker,
    runTrackerSwitch,
    weightTrackerModal,
  ]);

  const handleSwitchToWeight = useCallback(() => {
    runTrackerSwitch({
      target: 'weight',
      targetModal: weightTrackerModal,
      source: bodyFatTrackerModal,
      preload: () => import('./modals/fullscreen/WeightTrackerModal'),
      openTarget: openWeightTracker,
    });
  }, [
    bodyFatTrackerModal,
    openWeightTracker,
    runTrackerSwitch,
    weightTrackerModal,
  ]);

  const handleOpenWeightTrackerFromRollingBalance = useCallback(() => {
    dismissEnergyAnalysisContext();
    setTrackerFadeIn((prev) =>
      prev.weight ? { ...prev, weight: false } : prev
    );
    weightTrackerModal.open();
    rollingEnergyBalanceModal.requestClose();
  }, [
    dismissEnergyAnalysisContext,
    weightTrackerModal,
    rollingEnergyBalanceModal,
  ]);

  useEffect(
    () => () => {
      trackerSwitchIdRef.current += 1;
      if (trackerSwitchTimeoutRef.current) {
        clearTimeout(trackerSwitchTimeoutRef.current);
        trackerSwitchTimeoutRef.current = null;
      }
    },
    []
  );

  const openAddWeightEntryModal = useCallback(
    (prefillDate) => {
      const todayKey = prefillDate || getTodayDateString();
      const fallbackWeight =
        clampWeight(latestWeightEntry?.weight ?? userData.weight) ??
        userData.weight;

      setWeightEntryMode('add');
      setWeightEntryDraft({ date: todayKey, weight: fallbackWeight });
      setWeightEntryOriginalDate(null);
      setIsWeightDateLocked(false);
      setWeightEntryError('');
      weightEntryModal.open();
    },
    [latestWeightEntry, userData.weight, weightEntryModal]
  );

  const openAddBodyFatEntryModal = useCallback(
    (prefillDate) => {
      const todayKey = prefillDate || getTodayDateString();
      const fallbackBodyFat =
        clampBodyFat(latestBodyFatEntry?.bodyFat ?? 18) ?? 18;

      setBodyFatEntryMode('add');
      setBodyFatEntryDraft({ date: todayKey, bodyFat: fallbackBodyFat });
      setBodyFatEntryOriginalDate(null);
      setIsBodyFatDateLocked(false);
      setBodyFatEntryError('');
      bodyFatEntryModal.open();
    },
    [bodyFatEntryModal, latestBodyFatEntry?.bodyFat]
  );

  const openEditWeightEntryModal = useCallback(
    (entry) => {
      if (!entry) {
        return;
      }

      const dateKey = normalizeDateKey(entry.date);
      if (!dateKey) {
        return;
      }

      const fallbackWeight = clampWeight(entry.weight) ?? userData.weight;
      const isToday = dateKey === getTodayDateString();

      setWeightEntryMode('edit');
      setWeightEntryDraft({ date: dateKey, weight: fallbackWeight });
      setWeightEntryOriginalDate(dateKey);
      setIsWeightDateLocked(isToday);
      setWeightEntryError('');
      weightEntryModal.open();
    },
    [userData.weight, weightEntryModal]
  );

  const openEditBodyFatEntryModal = useCallback(
    (entry) => {
      if (!entry) {
        return;
      }

      const dateKey = normalizeDateKey(entry.date);
      if (!dateKey) {
        return;
      }

      const fallbackBodyFat = clampBodyFat(entry.bodyFat) ?? 18;
      const isToday = dateKey === getTodayDateString();

      setBodyFatEntryMode('edit');
      setBodyFatEntryDraft({ date: dateKey, bodyFat: fallbackBodyFat });
      setBodyFatEntryOriginalDate(dateKey);
      setIsBodyFatDateLocked(isToday);
      setBodyFatEntryError('');
      bodyFatEntryModal.open();
    },
    [bodyFatEntryModal]
  );

  // `nextWeight` is passed by the entry modal's Save button (the wheel
  // relays drafts on a settle debounce, so the draft state here can lag one
  // settle window behind the picker when Save is tapped right after a
  // flick). Falls back to the draft when called without an argument.
  const handleWeightEntrySave = useCallback(
    (nextWeight) => {
      const normalizedDate = normalizeDateKey(weightEntryDraft.date);
      if (!normalizedDate) {
        setWeightEntryError('Select a valid date.');
        return;
      }

      const sourceWeight = Number.isFinite(Number(nextWeight))
        ? nextWeight
        : weightEntryDraft.weight;
      const normalizedWeight = clampWeight(sourceWeight);
      if (normalizedWeight == null) {
        setWeightEntryError('Select a valid weight.');
        return;
      }

      const originalDateKey =
        weightEntryMode === 'edit' ? weightEntryOriginalDate : null;
      const hasConflict = weightEntries.some((entry) => {
        if (!entry?.date) {
          return false;
        }
        if (originalDateKey && entry.date === originalDateKey) {
          return false;
        }
        return entry.date === normalizedDate;
      });

      const saveEntry = () => {
        saveWeightEntry(
          { date: normalizedDate, weight: normalizedWeight },
          originalDateKey
        );
        setWeightEntryError('');
        weightEntryModal.requestClose();
      };

      if (hasConflict) {
        if (weightEntryMode === 'add') {
          setConfirmActionTitle('Overwrite weight entry?');
          setConfirmActionDescription(
            'A weight entry already exists for this date. Do you want to overwrite it?'
          );
          setConfirmActionLabel('Overwrite');
          setConfirmActionTone('default');
          setConfirmActionCallback(() => saveEntry);
          confirmActionModal.open();
        } else {
          setWeightEntryError(
            'An entry already exists for this date. Edit that entry instead.'
          );
        }
        return;
      }

      saveEntry();
    },
    [
      confirmActionModal,
      saveWeightEntry,
      weightEntries,
      weightEntryDraft.date,
      weightEntryDraft.weight,
      weightEntryMode,
      weightEntryOriginalDate,
      weightEntryModal,
    ]
  );

  // `nextBodyFat` is passed by the entry modal's Save button (the wheel
  // relays drafts on a settle debounce, so the draft state here can lag one
  // settle window behind the picker when Save is tapped right after a
  // flick). Falls back to the draft when called without an argument.
  const handleBodyFatEntrySave = useCallback(
    (nextBodyFat) => {
      const normalizedDate = normalizeDateKey(bodyFatEntryDraft.date);
      if (!normalizedDate) {
        setBodyFatEntryError('Select a valid date.');
        return;
      }

      const sourceBodyFat = Number.isFinite(Number(nextBodyFat))
        ? nextBodyFat
        : bodyFatEntryDraft.bodyFat;
      const normalizedBodyFat = clampBodyFat(sourceBodyFat);
      if (normalizedBodyFat == null) {
        setBodyFatEntryError('Select a valid body fat percentage.');
        return;
      }

      const originalDateKey =
        bodyFatEntryMode === 'edit' ? bodyFatEntryOriginalDate : null;
      const hasConflict = bodyFatEntries.some((entry) => {
        if (!entry?.date) {
          return false;
        }
        if (originalDateKey && entry.date === originalDateKey) {
          return false;
        }
        return entry.date === normalizedDate;
      });

      const saveEntry = () => {
        saveBodyFatEntry(
          { date: normalizedDate, bodyFat: normalizedBodyFat },
          originalDateKey
        );
        setBodyFatEntryError('');
        bodyFatEntryModal.requestClose();
      };

      if (hasConflict) {
        if (bodyFatEntryMode === 'add') {
          setConfirmActionTitle('Overwrite body fat entry?');
          setConfirmActionDescription(
            'A body fat entry already exists for this date. Do you want to overwrite it?'
          );
          setConfirmActionLabel('Overwrite');
          setConfirmActionTone('default');
          setConfirmActionCallback(() => saveEntry);
          confirmActionModal.open();
        } else {
          setBodyFatEntryError(
            'An entry already exists for this date. Edit that entry instead.'
          );
        }
        return;
      }

      saveEntry();
    },
    [
      bodyFatEntries,
      confirmActionModal,
      bodyFatEntryDraft.bodyFat,
      bodyFatEntryDraft.date,
      bodyFatEntryMode,
      bodyFatEntryOriginalDate,
      bodyFatEntryModal,
      saveBodyFatEntry,
    ]
  );

  const handleWeightEntryDelete = useCallback(() => {
    const targetDate = normalizeDateKey(
      weightEntryOriginalDate ?? weightEntryDraft.date
    );
    if (!targetDate) {
      weightEntryModal.requestClose();
      return;
    }

    // Deletion confirmation should be handled by custom modal, not browser confirm
    deleteWeightEntry(targetDate);
    weightEntryModal.requestClose();
  }, [
    deleteWeightEntry,
    weightEntryDraft.date,
    weightEntryModal,
    weightEntryOriginalDate,
  ]);

  const handleBodyFatEntryDelete = useCallback(() => {
    const targetDate = normalizeDateKey(
      bodyFatEntryOriginalDate ?? bodyFatEntryDraft.date
    );
    if (!targetDate) {
      bodyFatEntryModal.requestClose();
      return;
    }

    deleteBodyFatEntry(targetDate);
    bodyFatEntryModal.requestClose();
  }, [
    bodyFatEntryDraft.date,
    bodyFatEntryModal,
    bodyFatEntryOriginalDate,
    deleteBodyFatEntry,
  ]);

  const handleWeightEntryFromListEdit = useCallback(
    (entry) => {
      openEditWeightEntryModal(entry);
    },
    [openEditWeightEntryModal]
  );

  const handleBodyFatEntryFromListEdit = useCallback(
    (entry) => {
      openEditBodyFatEntryModal(entry);
    },
    [openEditBodyFatEntryModal]
  );

  const weightMarkedDates = useMemo(() => {
    const map = new Map();
    weightEntries.forEach((entry) => {
      if (entry?.date && Number.isFinite(Number(entry.weight))) {
        map.set(entry.date, units.bodyWeight.format(entry.weight));
      }
    });
    return map;
  }, [units.bodyWeight, weightEntries]);

  const bodyFatMarkedDates = useMemo(() => {
    const map = new Map();
    bodyFatEntries.forEach((entry) => {
      if (entry?.date && Number.isFinite(Number(entry.bodyFat))) {
        map.set(entry.date, `${formatBodyFat(entry.bodyFat)}%`);
      }
    });
    return map;
  }, [bodyFatEntries]);

  const heartRateMarkedDates = useMemo(() => {
    const map = new Map();
    (userData.heartRateEntries ?? []).forEach((entry) => {
      if (entry?.date && entry.restingHr != null) {
        map.set(entry.date, `${Math.round(entry.restingHr)} bpm`);
      }
    });
    return map;
  }, [userData.heartRateEntries]);

  const handleWeightEntryDateChange = useCallback((value) => {
    setWeightEntryDraft((prev) => ({ ...prev, date: value }));
    setWeightEntryError('');
  }, []);

  const handleBodyFatEntryDateChange = useCallback((value) => {
    setBodyFatEntryDraft((prev) => ({ ...prev, date: value }));
    setBodyFatEntryError('');
  }, []);

  const handleWeightEntryWeightChange = useCallback((value) => {
    const sanitized = clampWeight(value);
    if (sanitized == null) {
      return;
    }
    setWeightEntryDraft((prev) => ({ ...prev, weight: sanitized }));
    setWeightEntryError('');
  }, []);

  const handleBodyFatEntryBodyFatChange = useCallback((value) => {
    const sanitized = clampBodyFat(value);
    if (sanitized == null) {
      return;
    }
    setBodyFatEntryDraft((prev) => ({ ...prev, bodyFat: sanitized }));
    setBodyFatEntryError('');
  }, []);

  useEffect(() => {
    if (weightEntryModal.isOpen || weightEntryModal.isClosing) {
      return;
    }

    const fallbackWeight = clampWeight(userData.weight) ?? userData.weight;

    setWeightEntryDraft({ date: getTodayDateString(), weight: fallbackWeight });
    setWeightEntryMode('add');
    setWeightEntryOriginalDate(null);
    setIsWeightDateLocked(false);
    setWeightEntryError('');
  }, [userData.weight, weightEntryModal.isClosing, weightEntryModal.isOpen]);

  useEffect(() => {
    if (bodyFatEntryModal.isOpen || bodyFatEntryModal.isClosing) {
      return;
    }

    const fallbackBodyFat =
      clampBodyFat(latestBodyFatEntry?.bodyFat ?? 18) ?? 18;

    setBodyFatEntryDraft({
      date: getTodayDateString(),
      bodyFat: fallbackBodyFat,
    });
    setBodyFatEntryMode('add');
    setBodyFatEntryOriginalDate(null);
    setIsBodyFatDateLocked(false);
    setBodyFatEntryError('');
  }, [
    bodyFatEntryModal.isClosing,
    bodyFatEntryModal.isOpen,
    latestBodyFatEntry?.bodyFat,
  ]);

  const handleTrainingDayClick = useCallback(
    (targetDateKey) => {
      const resolvedDate =
        typeof targetDateKey === 'string'
          ? (normalizeDateKey(targetDateKey) ?? getTodayDateString())
          : getTodayDateString();
      setTrainingModalMode('session');
      setEditingTrainingSessionId(null);
      setTrainingDraft({
        ...getDefaultTrainingDraftForType(
          userData.selectedTrainingType,
          userData
        ),
        date: resolvedDate,
      });
      trainingModal.open();
    },
    [trainingModal, userData]
  );

  const handleEditTrainingSession = useCallback(
    (sessionId) => {
      const existing = userData.trainingSessions.find(
        (session) => session.id === sessionId
      );
      if (!existing) {
        return;
      }

      const normalizedEffortType = existing.effortType ?? 'intensity';
      const durationMinutes = Number(existing.duration);
      const durationHours =
        Number.isFinite(durationMinutes) && durationMinutes > 0
          ? Math.round((durationMinutes / 60) * 10) / 10
          : userData.trainingDuration;

      setTrainingModalMode('session');
      setEditingTrainingSessionId(sessionId);
      setTrainingDraft({
        date: normalizeDateKey(existing.date) ?? getTodayDateString(),
        type: existing.type ?? userData.selectedTrainingType,
        durationHours,
        effortType: normalizedEffortType,
        intensity: existing.intensity ?? DEFAULT_TRAINING_INTENSITY,
        startTime: normalizeTimeOfDay(
          existing?.startTime,
          getTimeOfDayFromEpochMs(
            existing?.startedAt,
            getCurrentLocalTimeString()
          )
        ),
        averageHeartRate:
          normalizedEffortType === 'heartRate'
            ? (existing.averageHeartRate ?? '')
            : '',
        // Keep how the stored session is priced (legacy HR sessions stay on
        // Keytel) and its wearable details.
        ...(normalizedEffortType === 'heartRate'
          ? sanitizeSessionHeartRateDetails({
              hrBurnModel: getStoredTrainingHrBurnModel(existing),
              maxHeartRate: existing.maxHeartRate,
              heartRateSource: existing.heartRateSource,
              heartRateCoverage: existing.heartRateCoverage,
              heartRateZoneSeconds: existing.heartRateZoneSeconds,
              healthWorkoutId: existing.healthWorkoutId,
            })
          : {}),
      });
      trainingModal.open();
    },
    [
      trainingModal,
      userData.selectedTrainingType,
      userData.trainingDuration,
      userData.trainingSessions,
    ]
  );

  const handleRemoveTrainingSession = useCallback(
    (sessionId) => {
      const existing = userData.trainingSessions.find(
        (session) => session.id === sessionId
      );
      if (!existing) {
        return;
      }

      const trainingLabel =
        trainingTypes?.[existing.type]?.label ?? 'this training session';
      const duration = Number.parseInt(existing.duration, 10);
      const durationText =
        Number.isFinite(duration) && duration > 0 ? ` (${duration} min)` : '';

      setConfirmActionTitle('Delete Training Session');
      setConfirmActionDescription(
        `Are you sure you want to delete ${trainingLabel}${durationText}? This action cannot be undone.`
      );
      setConfirmActionLabel('Delete');
      setConfirmActionTone('danger');
      setConfirmActionCallback(() => () => {
        removeTrainingSession(sessionId);
      });
      confirmActionModal.open();
    },
    [
      confirmActionModal,
      removeTrainingSession,
      trainingTypes,
      userData.trainingSessions,
    ]
  );

  const handleTrainingDraftChange = useCallback(
    (nextDraft) => {
      setTrainingDraft((prevDraft) => {
        const resolvedNextDraft =
          typeof nextDraft === 'function' ? nextDraft(prevDraft) : nextDraft;

        if (!resolvedNextDraft || typeof resolvedNextDraft !== 'object') {
          return prevDraft;
        }

        const nextType = String(resolvedNextDraft.type ?? '').trim();
        const previousType = String(prevDraft?.type ?? '').trim();
        if (nextType && nextType !== previousType) {
          handleUserDataChange('selectedTrainingType', nextType);
        }

        return resolvedNextDraft;
      });
    },
    [handleUserDataChange]
  );

  const handleTrainingFavouriteDraftChange = useCallback((nextDraft) => {
    setTrainingFavouriteDraft((prevDraft) => {
      const resolvedNextDraft =
        typeof nextDraft === 'function' ? nextDraft(prevDraft) : nextDraft;

      if (!resolvedNextDraft || typeof resolvedNextDraft !== 'object') {
        return prevDraft;
      }

      return resolvedNextDraft;
    });
  }, []);

  const handleAddCustomTrainingType = useCallback(
    ({ name, calories }) => {
      const fallbackLabel = 'Custom Training';
      const sanitizedLabel = String(name ?? '').trim() || fallbackLabel;
      const numericCalories = Number(calories);
      const sanitizedCalories = Number.isFinite(numericCalories)
        ? Math.max(0, numericCalories)
        : 0;
      const key = `custom_training_${Date.now()}_${Math.round(Math.random() * 1000)}`;

      updateTrainingType(key, {
        name: sanitizedLabel,
        calories: sanitizedCalories,
      });

      return key;
    },
    [updateTrainingType]
  );

  const handleDeleteCustomTrainingType = useCallback(
    (typeKey) => {
      removeTrainingType(typeKey);
    },
    [removeTrainingType]
  );

  const openGoalSheet = goalModal.open;
  const openGoalModal = useCallback(
    (initialGoalKey) => {
      if (isGoalLockedByActivePhase) {
        return;
      }
      const stagedGoal =
        typeof initialGoalKey === 'string' && isGoalKey(initialGoalKey)
          ? initialGoalKey
          : selectedGoal;
      setTempSelectedGoal(stagedGoal);
      openGoalSheet();
    },
    [openGoalSheet, isGoalLockedByActivePhase, selectedGoal]
  );

  const openAgeModal = useCallback(() => {
    setTempAge(userData.age);
    ageModal.open();
  }, [ageModal, userData.age]);

  const openHeightModal = useCallback(() => {
    setTempHeight(userData.height);
    heightModal.open();
  }, [heightModal, userData.height]);

  const openDailyActivityEditor = useCallback(
    (dayType) => {
      setActivityEditorDay(dayType);
      dailyActivityEditorModal.open();
    },
    [dailyActivityEditorModal]
  );

  const closeDailyActivityEditor = useCallback(() => {
    dailyActivityEditorModal.requestClose();
    setTimeout(() => {
      if (!dailyActivityCustomModal.isOpen) {
        setActivityEditorDay(null);
      }
    }, MODAL_CLOSE_DELAY);
  }, [dailyActivityCustomModal.isOpen, dailyActivityEditorModal]);

  const handleDailyActivityPresetSelect = useCallback(
    (dayType, presetKey, multiplier) => {
      const nextPresets = {
        ...(userData.activityPresets ?? {
          training: 'default',
          rest: 'default',
        }),
        [dayType]: presetKey,
      };

      handleUserDataChange('activityPresets', nextPresets);

      if (presetKey === 'custom') {
        const existingCustom = userData.customActivityMultipliers?.[dayType];
        const fallback =
          userData.activityMultipliers?.[dayType] ??
          DEFAULT_ACTIVITY_MULTIPLIERS[dayType];
        const resolved = clampCustomActivityMultiplier(
          Number.isFinite(existingCustom) ? existingCustom : fallback
        );

        handleUserDataChange('customActivityMultipliers', {
          ...(userData.customActivityMultipliers ?? {
            training: DEFAULT_ACTIVITY_MULTIPLIERS.training,
            rest: DEFAULT_ACTIVITY_MULTIPLIERS.rest,
          }),
          [dayType]: resolved,
        });

        handleUserDataChange('activityMultipliers', {
          ...(userData.activityMultipliers ?? DEFAULT_ACTIVITY_MULTIPLIERS),
          [dayType]: resolved,
        });
      } else if (Number.isFinite(multiplier)) {
        handleUserDataChange('activityMultipliers', {
          ...(userData.activityMultipliers ?? DEFAULT_ACTIVITY_MULTIPLIERS),
          [dayType]: multiplier,
        });
      }
    },
    [handleUserDataChange, userData]
  );

  const handleDailyActivityCustomSelect = useCallback(
    (dayType, alreadySelected) => {
      const existingCustom = userData.customActivityMultipliers?.[dayType];
      const fallback =
        userData.activityMultipliers?.[dayType] ??
        DEFAULT_ACTIVITY_MULTIPLIERS[dayType];
      const resolvedMultiplier = clampCustomActivityMultiplier(
        Number.isFinite(existingCustom) ? existingCustom : fallback
      );

      handleDailyActivityPresetSelect(dayType, 'custom');

      const percentValue = getCustomActivityPercent(resolvedMultiplier);
      setActivityEditorDay(dayType);
      setCustomActivityPercent(percentValue);

      if (alreadySelected || !Number.isFinite(existingCustom)) {
        dailyActivityCustomModal.open();
      }
    },
    [dailyActivityCustomModal, handleDailyActivityPresetSelect, userData]
  );

  const handleCustomActivityCancel = useCallback(() => {
    dailyActivityCustomModal.requestClose();
  }, [dailyActivityCustomModal]);

  const handleCustomActivitySave = useCallback(
    (percentValue) => {
      if (!activityEditorDay) {
        dailyActivityCustomModal.requestClose();
        return;
      }

      const numericPercent = Number(percentValue ?? customActivityPercent);
      if (!Number.isFinite(numericPercent)) {
        return;
      }

      const clampedPercent = clampCustomActivityPercent(numericPercent);
      const multiplier = clampCustomActivityMultiplier(clampedPercent / 100);

      const nextCustoms = {
        ...(userData.customActivityMultipliers ?? {
          training: DEFAULT_ACTIVITY_MULTIPLIERS.training,
          rest: DEFAULT_ACTIVITY_MULTIPLIERS.rest,
        }),
        [activityEditorDay]: multiplier,
      };

      handleUserDataChange('customActivityMultipliers', nextCustoms);
      handleUserDataChange('activityPresets', {
        ...(userData.activityPresets ?? {
          training: 'default',
          rest: 'default',
        }),
        [activityEditorDay]: 'custom',
      });
      handleUserDataChange('activityMultipliers', {
        ...(userData.activityMultipliers ?? DEFAULT_ACTIVITY_MULTIPLIERS),
        [activityEditorDay]: multiplier,
      });

      setCustomActivityPercent(clampedPercent);
      dailyActivityCustomModal.requestClose();
    },
    [
      activityEditorDay,
      customActivityPercent,
      dailyActivityCustomModal,
      handleUserDataChange,
      userData,
    ]
  );

  const openDailyNeatOverrideModal = useCallback(() => {
    setDailyNeatOverrideVersion((version) => version + 1);
    dailyNeatOverrideModal.open();
  }, [dailyNeatOverrideModal]);

  const closeDailyNeatOverrideModal = useCallback(() => {
    dailyNeatOverrideModal.requestClose();
  }, [dailyNeatOverrideModal]);

  const handleDailyNeatOverrideApply = useCallback(
    ({ multiplier, presetKey, label }) => {
      if (!Number.isFinite(Number(multiplier))) {
        return;
      }

      setDailyNeatOverride(getTodayDateKey(), { multiplier, presetKey, label });
      dailyNeatOverrideModal.requestClose();
    },
    [dailyNeatOverrideModal, setDailyNeatOverride]
  );

  const handleDailyNeatOverrideClear = useCallback(() => {
    setDailyNeatOverride(getTodayDateKey(), null);
    dailyNeatOverrideModal.requestClose();
  }, [dailyNeatOverrideModal, setDailyNeatOverride]);

  const persistLastSelectedCardioType = useCallback(
    (typeKey) => {
      const normalizedTypeKey = String(typeKey ?? '').trim();
      if (!normalizedTypeKey) {
        return;
      }

      handleUserDataChange('lastSelectedCardioType', normalizedTypeKey);
      void saveLastSelectedCardioType(normalizedTypeKey);
    },
    [handleUserDataChange]
  );

  const handleCardioDraftChange = useCallback(
    (nextDraft) => {
      setCardioDraft((prevDraft) => {
        const resolvedNextDraft =
          typeof nextDraft === 'function' ? nextDraft(prevDraft) : nextDraft;

        if (!resolvedNextDraft || typeof resolvedNextDraft !== 'object') {
          return prevDraft;
        }

        const nextType = String(resolvedNextDraft.type ?? '').trim();
        const previousType = String(prevDraft?.type ?? '').trim();
        if (nextType && nextType !== previousType) {
          persistLastSelectedCardioType(nextType);
        }

        return resolvedNextDraft;
      });
    },
    [persistLastSelectedCardioType]
  );

  const handleFavouriteDraftChange = useCallback(
    (nextDraft) => {
      setFavouriteDraft((prevDraft) => {
        const resolvedNextDraft =
          typeof nextDraft === 'function' ? nextDraft(prevDraft) : nextDraft;

        if (!resolvedNextDraft || typeof resolvedNextDraft !== 'object') {
          return prevDraft;
        }

        const nextType = String(resolvedNextDraft.type ?? '').trim();
        const previousType = String(prevDraft?.type ?? '').trim();
        if (nextType && nextType !== previousType) {
          persistLastSelectedCardioType(nextType);
        }

        return resolvedNextDraft;
      });
    },
    [persistLastSelectedCardioType]
  );

  const lastSelectedCardioType = userData.lastSelectedCardioType;

  const openCardioModal = useCallback(
    (targetDateKey) => {
      const resolvedDate =
        typeof targetDateKey === 'string'
          ? (normalizeDateKey(targetDateKey) ?? getTodayDateString())
          : getTodayDateString();
      setEditingCardioId(null);
      setCardioDraft({
        ...getDefaultCardioSessionForType(lastSelectedCardioType, cardioTypes),
        date: resolvedDate,
      });
      setCardioModalMode('add');
      cardioModal.open();
    },
    [cardioModal, cardioTypes, lastSelectedCardioType]
  );

  // --- Heart rate handlers -------------------------------------------------
  // The modal hooks' functions are stable (useCallback) while the returned
  // object is not, so callbacks depend on the functions themselves.
  const { open: openHeartRateTrackerModal } = heartRateTrackerModal;
  const {
    open: openRestingHeartRateEntryModal,
    requestClose: closeRestingHeartRateEntryModal,
  } = restingHeartRateEntryModal;
  const {
    open: openLiveHeartRateModal,
    requestClose: closeLiveHeartRateModal,
  } = liveHeartRateModal;

  const openHeartRateTracker = useCallback(() => {
    openHeartRateTrackerModal();
  }, [openHeartRateTrackerModal]);

  // Same split as the weight modal: the "Log" entry points (HR tracker button,
  // Insights card, Settings) ALWAYS open an add for the given day (today when
  // none) — a day that already holds a manual reading is then caught by the
  // overwrite confirm on save — while re-tapping a point / its card opens an
  // edit (date locked, delete offered) of that day's MANUAL reading. A day
  // with only a watch reading is never edited: the manual value layers over it
  // as an add, pre-filled with whatever the day shows. Entries are read from
  // the store at call time so the openers stay referentially stable.
  const openRestingHeartRateDraft = useCallback(
    (dateKey, wantsEdit) => {
      const date = normalizeDateKey(dateKey) ?? getTodayDateKey();
      const entry =
        (useEnergyMapStore.getState().userData.heartRateEntries ?? []).find(
          (candidate) => candidate?.date === date
        ) ?? null;
      const isEdit = wantsEdit && entry?.restingHrMethod === 'manual';

      setRestingHeartRateEntry((previous) => ({
        version: previous.version + 1,
        mode: isEdit ? 'edit' : 'add',
        date,
        originalDate: isEdit ? date : null,
        bpm:
          normalizeRestingHeartRate(entry?.restingHr) ??
          DEFAULT_RESTING_HEART_RATE_BPM,
        error: '',
      }));
      openRestingHeartRateEntryModal();
    },
    [openRestingHeartRateEntryModal]
  );

  const openRestingHeartRateEntry = useCallback(
    (dateKey) => openRestingHeartRateDraft(dateKey, false),
    [openRestingHeartRateDraft]
  );

  const editRestingHeartRateEntry = useCallback(
    (dateKey) => openRestingHeartRateDraft(dateKey, true),
    [openRestingHeartRateDraft]
  );

  const handleEditMeasurementFromCalendar = useCallback(
    (entryOrDate) => {
      if (measurementHistoryMetric === 'bodyFat') {
        openEditBodyFatEntryModal(entryOrDate);
      } else if (measurementHistoryMetric === 'heartRate') {
        editRestingHeartRateEntry(entryOrDate);
      } else {
        openEditWeightEntryModal(entryOrDate);
      }
    },
    [
      editRestingHeartRateEntry,
      measurementHistoryMetric,
      openEditBodyFatEntryModal,
      openEditWeightEntryModal,
    ]
  );

  const handleAddMeasurementFromCalendar = useCallback(
    (dateKey) => {
      if (measurementHistoryMetric === 'bodyFat') {
        openAddBodyFatEntryModal(dateKey);
      } else if (measurementHistoryMetric === 'heartRate') {
        openRestingHeartRateEntry(dateKey);
      } else {
        openAddWeightEntryModal(dateKey);
      }
    },
    [
      measurementHistoryMetric,
      openAddBodyFatEntryModal,
      openAddWeightEntryModal,
      openRestingHeartRateEntry,
    ]
  );

  // `nextBpm` is the entry modal's live wheel value (the draft relays on a
  // settle debounce, so it can lag one settle window behind; see
  // handleWeightEntrySave). Falls back to the draft.
  const handleRestingHeartRateSave = useCallback(
    (nextBpm) => {
      const normalizedDate = normalizeDateKey(restingHeartRateEntry.date);
      if (!normalizedDate) {
        setRestingHeartRateEntry((previous) => ({
          ...previous,
          error: 'Select a valid date.',
        }));
        return;
      }

      const normalizedBpm = normalizeRestingHeartRate(
        Number.isFinite(Number(nextBpm)) ? nextBpm : restingHeartRateEntry.bpm
      );
      if (normalizedBpm == null) {
        setRestingHeartRateEntry((previous) => ({
          ...previous,
          error: 'Select a valid resting heart rate.',
        }));
        return;
      }

      const originalDateKey =
        restingHeartRateEntry.mode === 'edit'
          ? restingHeartRateEntry.originalDate
          : null;
      // Only a manual reading is something to overwrite: a watch reading is
      // never replaced, the manual value simply takes precedence over it.
      const hasConflict =
        normalizedDate !== originalDateKey &&
        (useEnergyMapStore.getState().userData.heartRateEntries ?? []).some(
          (entry) =>
            entry?.date === normalizedDate && entry.restingHrMethod === 'manual'
        );

      const saveEntry = () => {
        useEnergyMapStore
          .getState()
          .setManualRestingHeartRate(normalizedDate, normalizedBpm);
        closeRestingHeartRateEntryModal();
      };

      if (hasConflict) {
        setConfirmActionTitle('Overwrite resting heart rate?');
        setConfirmActionDescription(
          'A manual reading already exists for this date. Do you want to overwrite it?'
        );
        setConfirmActionLabel('Overwrite');
        setConfirmActionTone('default');
        setConfirmActionCallback(() => saveEntry);
        confirmActionModal.open();
        return;
      }

      saveEntry();
    },
    [
      closeRestingHeartRateEntryModal,
      confirmActionModal,
      restingHeartRateEntry.bpm,
      restingHeartRateEntry.date,
      restingHeartRateEntry.mode,
      restingHeartRateEntry.originalDate,
    ]
  );

  const handleRestingHeartRateDelete = useCallback(() => {
    const targetDate = normalizeDateKey(
      restingHeartRateEntry.originalDate ?? restingHeartRateEntry.date
    );
    if (targetDate) {
      useEnergyMapStore.getState().setManualRestingHeartRate(targetDate, null);
    }
    closeRestingHeartRateEntryModal();
  }, [
    closeRestingHeartRateEntryModal,
    restingHeartRateEntry.date,
    restingHeartRateEntry.originalDate,
  ]);

  const handleRestingHeartRateDateChange = useCallback((value) => {
    if (!value) {
      return;
    }
    setRestingHeartRateEntry((previous) => ({
      ...previous,
      date: value,
      error: '',
    }));
  }, []);

  const handleRestingHeartRateBpmChange = useCallback((value) => {
    const sanitized = normalizeRestingHeartRate(value);
    if (sanitized == null) {
      return;
    }
    setRestingHeartRateEntry((previous) => ({
      ...previous,
      bpm: sanitized,
      error: '',
    }));
  }, []);

  const openLiveHeartRate = useCallback(
    (kind) => {
      setLiveRecordingKind(kind === 'training' ? 'training' : 'cardio');
      openLiveHeartRateModal();
    },
    [openLiveHeartRateModal]
  );

  /**
   * A finished live recording (or one recovered after an app kill) fills the
   * cardio / training form, which the user then saves the normal way. Opens
   * the form when the recording outlived it.
   */
  const applyLiveRecordingToDraft = useCallback(
    (summary) => {
      if (!summary) {
        return;
      }
      if (summary.kind === 'training') {
        setTrainingDraft((previous) =>
          applyHeartRateSummary(
            {
              ...(previous ??
                getDefaultTrainingDraftForType(
                  userData.selectedTrainingType,
                  userData
                )),
              startTime: summary.startTime,
              durationHours: summary.durationMinutes / 60,
            },
            summary,
            'ble'
          )
        );
        if (!trainingModal.isOpen) {
          setTrainingModalMode('session');
          setEditingTrainingSessionId(null);
          trainingModal.open();
        }
        return;
      }
      setCardioDraft((previous) =>
        applyHeartRateSummary(
          {
            ...(previous ??
              getDefaultCardioSessionForType(
                lastSelectedCardioType,
                cardioTypes
              )),
            date: toLocalDateKey(summary.startedAt) ?? getTodayDateString(),
            startTime: summary.startTime,
            duration: summary.durationMinutes,
          },
          summary,
          'ble'
        )
      );
      if (!cardioModal.isOpen) {
        setEditingCardioId(null);
        setCardioModalMode('add');
        cardioModal.open();
      }
    },
    [cardioModal, cardioTypes, lastSelectedCardioType, trainingModal, userData]
  );

  const handleLiveRecordingFinish = useCallback(
    (summary) => {
      closeLiveHeartRateModal();
      applyLiveRecordingToDraft(summary);
    },
    [applyLiveRecordingToDraft, closeLiveHeartRateModal]
  );

  // A recording interrupted by an app kill: offer to keep it, once.
  useEffect(() => {
    if (!isLoaded) {
      return undefined;
    }
    let cancelled = false;
    readInterruptedRecording().then((summary) => {
      if (cancelled || !summary) {
        return;
      }
      discardInterruptedRecording();
      setConfirmActionTitle('Save interrupted recording?');
      setConfirmActionDescription(
        `A ${summary.durationMinutes} min heart-rate recording (avg ${summary.averageHeartRate} bpm) stopped when the app closed. Add it as a ${summary.kind === 'training' ? 'training' : 'cardio'} session?`
      );
      setConfirmActionLabel('Review session');
      setConfirmActionTone('success');
      setConfirmActionCallback(() => () => applyLiveRecordingToDraft(summary));
      confirmActionModal.open();
    });
    return () => {
      cancelled = true;
    };
    // Once per hydration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded]);

  // Advisory NEAT suggestion for the override sheet (never auto-applied).
  const neatHeartRateAdvice = useMemo(
    () =>
      heartRateTrackingEnabled
        ? assessNeatFromHeartRate({
            heartRateEntries: userData.heartRateEntries,
            stepEntries,
            dateKey: getTodayDateKey(),
          })
        : null,
    [heartRateTrackingEnabled, userData.heartRateEntries, stepEntries]
  );

  const heartRateSettingsOpeners = useMemo(
    () => ({
      heartRateTracker: openHeartRateTracker,
      restingHeartRateEntry: () => openRestingHeartRateEntry(),
      maxHeartRatePicker: maxHeartRatePickerModal.open,
      vo2MaxPicker: vo2MaxPickerModal.open,
      heartRateSensor: heartRateSensorPairingModal.open,
      heartRateZonesInfo: heartRateZonesInfoModal.open,
    }),
    [
      openHeartRateTracker,
      openRestingHeartRateEntry,
      maxHeartRatePickerModal.open,
      vo2MaxPickerModal.open,
      heartRateSensorPairingModal.open,
      heartRateZonesInfoModal.open,
    ]
  );

  const handleEditCardioSession = useCallback(
    (sessionId) => {
      const existing = userData.cardioSessions.find(
        (session) => session.id === sessionId
      );
      if (!existing) {
        return;
      }

      const normalizedEffortType = existing.effortType ?? 'intensity';
      const draft = {
        ...defaultCardioSession,
        ...existing,
        type: existing.type ?? defaultCardioSession.type,
        startTime: normalizeTimeOfDay(
          existing?.startTime,
          getTimeOfDayFromEpochMs(
            existing?.startedAt,
            getCurrentLocalTimeString()
          )
        ),
        duration: existing.duration ?? defaultCardioSession.duration,
        intensity: existing.intensity ?? defaultCardioSession.intensity,
        effortType: normalizedEffortType,
        averageHeartRate:
          normalizedEffortType === 'heartRate'
            ? (existing.averageHeartRate ?? '')
            : '',
        stepOverlapEnabled: isStepBasedCardioType(
          existing.type,
          cardioTypes?.[existing.type]
        )
          ? (existing.stepOverlapEnabled ?? true)
          : false,
      };

      setCardioDraft(draft);
      setEditingCardioId(sessionId);
      setCardioModalMode('edit');
      cardioModal.open();
    },
    [cardioModal, cardioTypes, userData.cardioSessions]
  );

  const handleRemoveCardioSession = useCallback(
    (sessionId) => {
      const existing = userData.cardioSessions.find(
        (session) => session.id === sessionId
      );
      if (!existing) {
        return;
      }

      const cardioLabel =
        cardioTypes?.[existing.type]?.label ?? 'this cardio session';
      const duration = Number.parseInt(existing.duration, 10);
      const durationText =
        Number.isFinite(duration) && duration > 0 ? ` (${duration} min)` : '';

      setConfirmActionTitle('Delete Cardio Session');
      setConfirmActionDescription(
        `Are you sure you want to delete ${cardioLabel}${durationText}? This action cannot be undone.`
      );
      setConfirmActionLabel('Delete');
      setConfirmActionTone('danger');
      setConfirmActionCallback(() => () => {
        removeCardioSession(sessionId);
      });
      confirmActionModal.open();
    },
    [
      cardioTypes,
      confirmActionModal,
      removeCardioSession,
      userData.cardioSessions,
    ]
  );

  const macroTotalsByDate = useMemo(
    () => ({
      today: getNutritionTotalsForDate(nutritionData, todayDateKey),
      trackerSelected: getNutritionTotalsForDate(
        nutritionData,
        trackerSelectedDate
      ),
    }),
    [nutritionData, todayDateKey, trackerSelectedDate]
  );

  const useTargetModeForQuickEstimates =
    userData.smartTefQuickEstimatesTargetMode ?? true;
  const useTargetModeForLiveCard =
    useTargetModeForQuickEstimates &&
    (userData.smartTefLiveCardTargetMode ?? false);

  const quickEstimateTefContext = useMemo(
    () =>
      useTargetModeForQuickEstimates
        ? { mode: 'target' }
        : {
            mode: 'dynamic',
            totals: macroTotalsByDate.today,
          },
    [macroTotalsByDate.today, useTargetModeForQuickEstimates]
  );

  const liveCardTefContext = useMemo(
    () =>
      useTargetModeForLiveCard
        ? { mode: 'target' }
        : {
            mode: 'dynamic',
            totals: macroTotalsByDate.today,
          },
    [macroTotalsByDate.today, useTargetModeForLiveCard]
  );

  const defaultAdaptiveThermogenesisMode = useMemo(() => {
    if (!userData.adaptiveThermogenesisEnabled) {
      return 'off';
    }

    return userData.adaptiveThermogenesisSmartMode ? 'smart' : 'crude';
  }, [
    userData.adaptiveThermogenesisEnabled,
    userData.adaptiveThermogenesisSmartMode,
  ]);

  const defaultCustomTdeeModifierContext = useMemo(() => {
    const enabled = Boolean(userData.customTdeeModifierEnabled);
    const percent = enabled
      ? clampCustomTdeeModifierPercent(
          userData.customTdeeModifierPercent,
          DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
        )
      : 0;
    return { enabled, percent };
  }, [userData.customTdeeModifierEnabled, userData.customTdeeModifierPercent]);

  const openCalorieBreakdown = useCallback(
    (requestOrSteps) => {
      const normalizedRequest =
        requestOrSteps && typeof requestOrSteps === 'object'
          ? {
              ...requestOrSteps,
              tefContext: requestOrSteps.tefContext ?? quickEstimateTefContext,
              adaptiveThermogenesisContext:
                requestOrSteps.adaptiveThermogenesisContext ?? {
                  mode: defaultAdaptiveThermogenesisMode,
                },
            }
          : {
              steps: requestOrSteps,
              stepMetrics:
                typeof requestOrSteps === 'string' ? null : undefined,
              ...(typeof requestOrSteps === 'string'
                ? {
                    stepSource: 'estimate',
                    stepSourceLabel: `${requestOrSteps} steps`,
                  }
                : {}),
              tefContext: quickEstimateTefContext,
              adaptiveThermogenesisContext: {
                mode: defaultAdaptiveThermogenesisMode,
              },
            };

      setSelectedBreakdownRequest(normalizedRequest);
      calorieBreakdownModal.open();
    },
    [
      calorieBreakdownModal,
      defaultAdaptiveThermogenesisMode,
      quickEstimateTefContext,
    ]
  );

  const openTodayCalorieBreakdown = useCallback(() => {
    const todayKey = getTodayDateKey();
    const stepInput = resolveStepInputForDate({
      dateKey: todayKey,
      todayKey,
      userData,
    });
    openCalorieBreakdown({
      steps: stepInput.steps,
      stepMetrics:
        stepInput.stepSource === STEP_SOURCES.CALORIE_TARGET
          ? null
          : {
              distanceMeters:
                stepInput.stepMetrics?.distanceMeters ??
                healthConnect.distanceMeters ??
                null,
              flightsClimbed:
                stepInput.stepMetrics?.flightsClimbed ??
                healthConnect.flightsClimbed ??
                null,
            },
      stepSource: stepInput.stepSource,
      stepSourceLabel: stepInput.stepSourceLabel,
      isToday: true,
    });
  }, [
    healthConnect.distanceMeters,
    healthConnect.flightsClimbed,
    openCalorieBreakdown,
    userData,
  ]);

  // Open the calorie breakdown recomputed for a historical ledger day:
  // that date's steps/sessions/nutrition totals with current formulas.
  // The store action applies date-scoped NEAT overrides via options.dateKey.
  const handleOpenDayLedgerBreakdown = useCallback(
    (dateKey) => {
      const normalized = normalizeDateKey(dateKey);
      const snapshot = normalized
        ? userData.dailySnapshots?.[normalized]
        : null;
      if (!normalized || !snapshot) {
        return;
      }
      const totals = getNutritionTotalsForDate(nutritionData, normalized);
      // Recompute with the modes the snapshot was RECORDED with (target TEF for
      // non-logging users), not today's settings — otherwise toggling Smart TEF
      // or Adaptive Thermogenesis silently rewrites a historical breakdown.
      const {
        tefContext,
        adaptiveThermogenesisContext,
        customTdeeModifierContext,
      } = resolveSnapshotBreakdownContexts(snapshot, {
        nutritionTotals: totals,
      });
      if (snapshot.stepSource === STEP_SOURCES.CALORIE_TARGET) {
        openCalorieBreakdown({
          steps: Math.max(0, Math.round(Number(snapshot.stepCount) || 0)),
          stepMetrics: null,
          stepSource: STEP_SOURCES.CALORIE_TARGET,
          stepSourceLabel: snapshot.stepSourceLabel ?? null,
          tefContext,
          adaptiveThermogenesisContext,
          customTdeeModifierContext,
          dateKey: normalized,
        });
        return;
      }
      const stepEntry = (userData.stepEntries ?? []).find(
        (entry) => entry?.date === normalized
      );
      openCalorieBreakdown({
        steps: Number(stepEntry?.steps) || 0,
        stepMetrics: {
          distanceMeters: stepEntry?.distanceMeters ?? null,
          flightsClimbed: stepEntry?.flightsClimbed ?? null,
        },
        stepSource: STEP_SOURCES.TRACKED,
        stepSourceLabel: null,
        tefContext,
        adaptiveThermogenesisContext,
        customTdeeModifierContext,
        dateKey: normalized,
      });
    },
    [nutritionData, openCalorieBreakdown, userData]
  );

  const closeCalorieBreakdown = useCallback(() => {
    calorieBreakdownModal.requestClose();
    setTimeout(() => {
      setSelectedBreakdownRequest(null);
    }, MODAL_CLOSE_DELAY);
  }, [calorieBreakdownModal]);

  // Historical-day breakdown support: when a ledger day requests the
  // breakdown, resolve that day's training flag and its recorded goal, and
  // pass the date through so date-scoped NEAT/TEF inputs apply to that day.
  const breakdownRequestDateKey = normalizeDateKey(
    selectedBreakdownRequest?.dateKey ?? null
  );
  const isHistoricalBreakdownRequest = Boolean(breakdownRequestDateKey);
  const historicalSnapshotGoalRaw = isHistoricalBreakdownRequest
    ? userData.dailySnapshots?.[breakdownRequestDateKey]?.goalAtSnapshot
    : null;
  const historicalSnapshotGoal =
    historicalSnapshotGoalRaw && goals[historicalSnapshotGoalRaw]
      ? historicalSnapshotGoalRaw
      : 'maintenance';
  const historicalBreakdownIsTrainingDay = isHistoricalBreakdownRequest
    ? (trainingSessions ?? []).some(
        (session) => normalizeDateKey(session?.date) === breakdownRequestDateKey
      )
    : false;

  const targetCalcDeps = useMemo(
    () => ({
      userData,
      bmr,
      cardioTypes,
      trainingTypes,
      heartRateProfile,
      isGoalLockedByActivePhase,
      activePhaseId,
      todayDateKey,
    }),
    [
      userData,
      bmr,
      cardioTypes,
      trainingTypes,
      heartRateProfile,
      isGoalLockedByActivePhase,
      activePhaseId,
      todayDateKey,
    ]
  );

  const runCalculateTargetForGoal = useCallback(
    (steps, isTrainingDay, goalKey, options) =>
      calculateTargetForGoal(steps, isTrainingDay, goalKey, options),
    // targetCalcDeps carries reactive store state read inside calculateTargetForGoal via get().
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calculateTargetForGoal, targetCalcDeps]
  );

  const selectedRangeData = useMemo(() => {
    const selectedSteps = selectedBreakdownRequest?.steps;
    if (selectedSteps === null || selectedSteps === undefined) {
      return null;
    }

    return runCalculateTargetForGoal(
      selectedSteps,
      isHistoricalBreakdownRequest
        ? historicalBreakdownIsTrainingDay
        : selectedDay === 'training',
      isHistoricalBreakdownRequest ? historicalSnapshotGoal : selectedGoal,
      {
        stepMetrics: selectedBreakdownRequest?.stepMetrics,
        tefContext: selectedBreakdownRequest?.tefContext,
        adaptiveThermogenesisContext:
          selectedBreakdownRequest?.adaptiveThermogenesisContext,
        customTdeeModifierContext:
          selectedBreakdownRequest?.customTdeeModifierContext ??
          defaultCustomTdeeModifierContext,
        ...(isHistoricalBreakdownRequest
          ? { dateKey: breakdownRequestDateKey }
          : {}),
      }
    );
  }, [
    breakdownRequestDateKey,
    runCalculateTargetForGoal,
    defaultCustomTdeeModifierContext,
    historicalBreakdownIsTrainingDay,
    historicalSnapshotGoal,
    isHistoricalBreakdownRequest,
    selectedBreakdownRequest,
    selectedDay,
    selectedGoal,
  ]);

  const getRangeDetails = useCallback(
    (steps) =>
      runCalculateTargetForGoal(
        steps,
        selectedDay === 'training',
        selectedGoal,
        {
          stepMetrics: null,
          tefContext: quickEstimateTefContext,
          adaptiveThermogenesisContext: {
            mode: defaultAdaptiveThermogenesisMode,
          },
          customTdeeModifierContext: defaultCustomTdeeModifierContext,
        }
      ),
    [
      runCalculateTargetForGoal,
      defaultAdaptiveThermogenesisMode,
      defaultCustomTdeeModifierContext,
      quickEstimateTefContext,
      selectedDay,
      selectedGoal,
    ]
  );

  const isSelectedRange = useCallback(
    (range) =>
      calorieBreakdownModal.isOpen &&
      selectedBreakdownRequest?.steps === range &&
      (selectedBreakdownRequest?.tefContext?.mode ??
        quickEstimateTefContext.mode) === quickEstimateTefContext.mode,
    [
      calorieBreakdownModal.isOpen,
      quickEstimateTefContext.mode,
      selectedBreakdownRequest,
    ]
  );

  // Live step data from Health Connect
  const liveStepData = useMemo(() => {
    if (
      healthConnect.status !== HealthConnectStatus.CONNECTED ||
      healthConnect.steps === null
    ) {
      return null;
    }

    const stepCount = healthConnect.steps;
    const distanceMeters = healthConnect.distanceMeters ?? null;
    const flightsClimbed = healthConnect.flightsClimbed ?? null;
    const tefContext = liveCardTefContext;
    const details = runCalculateTargetForGoal(
      stepCount, // Pass raw step count instead of range string
      selectedDay === 'training',
      selectedGoal,
      {
        stepMetrics: { distanceMeters, flightsClimbed },
        tefContext,
        adaptiveThermogenesisContext: {
          mode: defaultAdaptiveThermogenesisMode,
        },
        customTdeeModifierContext: defaultCustomTdeeModifierContext,
      }
    );

    return {
      stepCount,
      distanceMeters,
      flightsClimbed,
      breakdown: details.breakdown,
      targetCalories: details.targetCalories,
      difference: details.difference,
      lastSynced: healthConnect.lastSynced,
      tefContext,
    };
  }, [
    healthConnect.status,
    healthConnect.steps,
    healthConnect.distanceMeters,
    healthConnect.flightsClimbed,
    healthConnect.lastSynced,
    runCalculateTargetForGoal,
    defaultAdaptiveThermogenesisMode,
    defaultCustomTdeeModifierContext,
    liveCardTefContext,
    selectedDay,
    selectedGoal,
  ]);

  const normalizedStepRanges = useMemo(
    () => (Array.isArray(userData.stepRanges) ? userData.stepRanges : []),
    [userData.stepRanges]
  );

  const calorieTargetSelection = useMemo(
    () => normalizeCalorieTargetSelection(userData.calorieTargetSelection),
    [userData.calorieTargetSelection]
  );
  const selectedCalorieTargetType = calorieTargetSelection.type;
  const trackerStepRange = calorieTargetSelection.stepRange;
  const selectedAverageStepWindow = calorieTargetSelection.averageWindow;

  const effectiveTrackerStepRange = useMemo(
    () => resolveClosestStepRange(normalizedStepRanges, trackerStepRange),
    [normalizedStepRanges, trackerStepRange]
  );

  const averageStepTargets = useMemo(() => {
    const averages = calculateStepAverages(stepEntries, todayDateKey);
    return averages.map((entry) => {
      const details = getRangeDetails(entry.averageSteps);
      return {
        id: `average_steps:${entry.windowKey}`,
        key: `average_steps:${entry.windowKey}`,
        type: 'average_steps',
        windowKey: entry.windowKey,
        badge: entry.windowKey,
        dayCount: entry.dayCount,
        label: 'Average Steps',
        steps: entry.averageSteps,
        targetCalories: details?.targetCalories ?? 0,
        tdee: details?.breakdown?.total ?? 0,
        difference: details?.difference ?? 0,
      };
    });
  }, [getRangeDetails, stepEntries, todayDateKey]);

  const dailyStepTarget = useMemo(() => {
    const numericGoal = Math.round(Number(stepGoal));
    if (!Number.isFinite(numericGoal) || numericGoal <= 0) {
      return null;
    }
    const details = getRangeDetails(numericGoal);
    return {
      id: 'step_goal',
      key: 'step_goal',
      type: 'step_goal',
      label: 'Daily Step Target',
      steps: numericGoal,
      targetCalories: details?.targetCalories ?? 0,
      tdee: details?.breakdown?.total ?? 0,
      difference: details?.difference ?? 0,
    };
  }, [getRangeDetails, stepGoal]);

  const activeAverageStepTarget = useMemo(() => {
    if (selectedCalorieTargetType !== 'average_steps') {
      return null;
    }
    return (
      averageStepTargets.find(
        (item) => item.windowKey === selectedAverageStepWindow
      ) ??
      averageStepTargets[0] ??
      null
    );
  }, [
    averageStepTargets,
    selectedAverageStepWindow,
    selectedCalorieTargetType,
  ]);

  const effectiveCalorieTargetType =
    selectedCalorieTargetType === 'live_steps' && liveStepData
      ? 'live_steps'
      : selectedCalorieTargetType === 'step_goal' && dailyStepTarget
        ? 'step_goal'
        : selectedCalorieTargetType === 'average_steps' &&
            activeAverageStepTarget
          ? 'average_steps'
          : 'step_range';

  const trackerRangeData = useMemo(() => {
    if (!effectiveTrackerStepRange) {
      return null;
    }

    return getRangeDetails(effectiveTrackerStepRange);
  }, [getRangeDetails, effectiveTrackerStepRange]);

  const selectedCalorieTargetData = useMemo(() => {
    if (selectedCalorieTargetType === 'live_steps' && liveStepData) {
      return {
        type: 'live_steps',
        id: 'live_steps',
        key: 'live_steps',
        steps: liveStepData.stepCount,
        label: `${liveStepData.stepCount.toLocaleString()} live steps`,
        targetCalories: liveStepData.targetCalories,
        tdee: liveStepData.breakdown?.total ?? null,
      };
    }

    if (selectedCalorieTargetType === 'step_goal' && dailyStepTarget) {
      return {
        type: 'step_goal',
        id: dailyStepTarget.id,
        key: dailyStepTarget.key,
        steps: dailyStepTarget.steps,
        label: `${dailyStepTarget.steps.toLocaleString()} steps · daily target`,
        targetCalories: dailyStepTarget.targetCalories,
        tdee: dailyStepTarget.tdee ?? null,
      };
    }

    if (
      selectedCalorieTargetType === 'average_steps' &&
      activeAverageStepTarget
    ) {
      return {
        type: 'average_steps',
        id: activeAverageStepTarget.id,
        key: activeAverageStepTarget.key,
        windowKey: activeAverageStepTarget.windowKey,
        steps: activeAverageStepTarget.steps,
        label: `${activeAverageStepTarget.steps.toLocaleString()} steps · ${activeAverageStepTarget.windowKey} avg`,
        targetCalories: activeAverageStepTarget.targetCalories,
        tdee: activeAverageStepTarget.tdee ?? null,
      };
    }

    if (!effectiveTrackerStepRange || !trackerRangeData) {
      return {
        type: 'step_range',
        id: effectiveTrackerStepRange
          ? `step_range:${effectiveTrackerStepRange}`
          : null,
        key: effectiveTrackerStepRange
          ? `step_range:${effectiveTrackerStepRange}`
          : null,
        steps: effectiveTrackerStepRange,
        label: effectiveTrackerStepRange
          ? `${effectiveTrackerStepRange} steps`
          : 'No target',
        targetCalories: 2500,
        tdee: null,
      };
    }

    return {
      type: 'step_range',
      id: `step_range:${effectiveTrackerStepRange}`,
      key: `step_range:${effectiveTrackerStepRange}`,
      steps: effectiveTrackerStepRange,
      label: `${effectiveTrackerStepRange} steps`,
      targetCalories: trackerRangeData.targetCalories ?? 2500,
      tdee: trackerRangeData.breakdown?.total ?? null,
    };
  }, [
    activeAverageStepTarget,
    dailyStepTarget,
    effectiveTrackerStepRange,
    liveStepData,
    selectedCalorieTargetType,
    trackerRangeData,
  ]);

  // Opens the calorie breakdown for the exact target displayed on the Home
  // "Your Goal" tile (live steps with Health Connect metrics, or the chosen
  // step goal / average / step range).
  const openGoalCalorieBreakdown = useCallback(() => {
    if (selectedCalorieTargetData?.type === 'live_steps' && liveStepData) {
      openCalorieBreakdown({
        steps: liveStepData.stepCount,
        stepMetrics: {
          distanceMeters: liveStepData.distanceMeters,
          flightsClimbed: liveStepData.flightsClimbed,
        },
        stepSource: STEP_SOURCES.TRACKED,
        stepSourceLabel: null,
        tefContext: liveStepData.tefContext,
        isToday: true,
      });
      return;
    }

    if (
      selectedCalorieTargetData?.steps !== null &&
      selectedCalorieTargetData?.steps !== undefined
    ) {
      const targetType = selectedCalorieTargetData.type;
      const stepSourceLabel =
        targetType === 'step_goal'
          ? 'Daily Step Target'
          : targetType === 'average_steps'
            ? selectedCalorieTargetData.windowKey
              ? `${selectedCalorieTargetData.windowKey} avg`
              : 'Avg steps'
            : `${selectedCalorieTargetData.steps} steps`;
      openCalorieBreakdown({
        steps: selectedCalorieTargetData.steps,
        stepMetrics: null,
        stepSource: STEP_SOURCES.CALORIE_TARGET,
        stepSourceLabel,
        tefContext: quickEstimateTefContext,
        isToday: true,
      });
      return;
    }

    openTodayCalorieBreakdown();
  }, [
    liveStepData,
    openCalorieBreakdown,
    openTodayCalorieBreakdown,
    quickEstimateTefContext,
    selectedCalorieTargetData,
  ]);

  const handleOpenBreakdownFromGoalModal = useCallback(() => {
    if (calorieBreakdownModal.isOpen && !calorieBreakdownModal.isClosing) {
      goalModal.requestClose();
      return;
    }
    openGoalCalorieBreakdown();
  }, [
    calorieBreakdownModal.isClosing,
    calorieBreakdownModal.isOpen,
    goalModal,
    openGoalCalorieBreakdown,
  ]);

  const handleOpenGoalModalFromBreakdown = useCallback(
    (initialGoalKey) => {
      if (isGoalLockedByActivePhase) {
        return;
      }
      if (goalModal.isOpen && !goalModal.isClosing) {
        if (typeof initialGoalKey === 'string' && isGoalKey(initialGoalKey)) {
          setTempSelectedGoal(initialGoalKey);
        }
        closeCalorieBreakdown();
        return;
      }
      openGoalModal(initialGoalKey);
    },
    [
      closeCalorieBreakdown,
      goalModal.isClosing,
      goalModal.isOpen,
      isGoalLockedByActivePhase,
      openGoalModal,
    ]
  );

  // The header's Tracker chip follows the Tracker card: a finished day is
  // measured against the target saved with it.
  const { targetCalories: trackerDayCalorieTarget } = resolveDayCalorieTarget({
    dateKey: trackerSelectedDate,
    todayKey: todayDateKey,
    snapshot: userData.dailySnapshots?.[trackerSelectedDate],
    liveTargetCalories: selectedCalorieTargetData.targetCalories,
  });

  const todayTrackedSteps = useMemo(
    () =>
      resolveStepInputForDate({
        dateKey: todayDateKey,
        todayKey: todayDateKey,
        userData,
      }).trackedSteps,
    [todayDateKey, userData]
  );

  // Per-step-range goal-seeded TDEE details, computed ONCE for every
  // consumer (Calorie Map cards + calorie target options). Previously the
  // Calorie Map cards called `getRangeDetails` inline per card, per render —
  // ~24 full breakdowns per render (3 per range in target-TEF mode), each
  // scanning today's sessions. Consumers must read from this map instead of
  // re-running `getRangeDetails` per render. (Plain object, not a `Map` —
  // this module imports the lucide `Map` icon, which shadows the global.)
  const stepRangeDetailsBySteps = useMemo(() => {
    const detailsBySteps = {};
    normalizedStepRanges.forEach((range) => {
      detailsBySteps[range] = getRangeDetails(range);
    });
    return detailsBySteps;
  }, [getRangeDetails, normalizedStepRanges]);

  const calorieTargetOptions = useMemo(() => {
    const stepRangeOptions = normalizedStepRanges.map((range) => {
      const details = stepRangeDetailsBySteps[range];
      return {
        id: `step_range:${range}`,
        key: `step_range:${range}`,
        type: 'step_range',
        label: 'Step Range',
        steps: range,
        targetCalories: details?.targetCalories ?? 0,
        tdee: details?.breakdown?.total ?? 0,
        difference: details?.difference ?? 0,
      };
    });

    const syncedStepOptions = [];
    if (liveStepData) {
      syncedStepOptions.push({
        id: 'live_steps',
        key: 'live_steps',
        type: 'live_steps',
        label: "Today's Steps",
        badge: 'Live',
        badgeTone: 'live',
        steps: liveStepData.stepCount,
        targetCalories: liveStepData.targetCalories ?? 0,
        tdee: liveStepData.breakdown?.total ?? 0,
        difference: liveStepData.difference ?? 0,
      });
    }

    if (dailyStepTarget) {
      syncedStepOptions.push(dailyStepTarget);
    }

    if (averageStepTargets.length > 0) {
      syncedStepOptions.push(...averageStepTargets);
    }

    return [...syncedStepOptions, ...stepRangeOptions];
  }, [
    averageStepTargets,
    dailyStepTarget,
    liveStepData,
    normalizedStepRanges,
    stepRangeDetailsBySteps,
  ]);

  // Auto-save step entries when Health Connect data updates
  useEffect(() => {
    if (
      healthConnect.status === HealthConnectStatus.CONNECTED &&
      healthConnect.steps != null &&
      healthConnect.steps > 0
    ) {
      const todayKey = getTodayDateString();
      saveStepEntry({
        date: todayKey,
        steps: healthConnect.steps,
        distanceMeters: healthConnect.distanceMeters,
        flightsClimbed: healthConnect.flightsClimbed,
        source: 'healthConnect',
      });
    }
  }, [
    healthConnect.status,
    healthConnect.steps,
    healthConnect.distanceMeters,
    healthConnect.flightsClimbed,
    saveStepEntry,
  ]);

  const openStepTracker = useCallback(() => {
    stepTrackerModal.open();
  }, [stepTrackerModal]);

  const { open: openCalorieStatsTrackerModal } = calorieStatsTrackerModal;
  const openCalorieStatsTracker = useCallback(() => {
    openCalorieStatsTrackerModal();
  }, [openCalorieStatsTrackerModal]);

  const openStepGoalPicker = useCallback(() => {
    stepGoalPickerModal.open();
  }, [stepGoalPickerModal]);

  const handleStepGoalSave = useCallback(
    (newGoal) => {
      setStepGoal(newGoal);
      stepGoalPickerModal.requestClose();
    },
    [setStepGoal, stepGoalPickerModal]
  );

  const handleCardioSave = useCallback(() => {
    const sessionToSave = sanitizeCardioDraft(cardioDraft, cardioTypes);
    if (!sessionToSave) {
      return;
    }

    const todayDate = getTodayDateString();
    const normalizedDraftDate = normalizeDateKey(sessionToSave.date);
    if (!normalizedDraftDate || normalizedDraftDate > todayDate) {
      return;
    }

    const resolvedSession = {
      ...sessionToSave,
      date: normalizedDraftDate,
    };

    if (editingCardioId != null) {
      updateCardioSession(editingCardioId, resolvedSession);
    } else {
      addCardioSession(resolvedSession);
    }

    cardioModal.requestClose();
  }, [
    addCardioSession,
    cardioTypes,
    cardioDraft,
    cardioModal,
    editingCardioId,
    updateCardioSession,
  ]);

  const handleFavouriteSave = useCallback(() => {
    const favouriteToSave = sanitizeCardioDraft(favouriteDraft, cardioTypes);
    if (!favouriteToSave) {
      return;
    }

    addCardioFavourite(favouriteToSave);
    cardioFavouriteEditorModal.requestClose();
  }, [
    addCardioFavourite,
    cardioFavouriteEditorModal,
    cardioTypes,
    favouriteDraft,
  ]);

  const handleApplyFavourite = useCallback(
    (favourite) => {
      const resolvedDate =
        normalizeDateKey(cardioDraft?.date) ?? getTodayDateString();
      const sanitized = sanitizeCardioDraft(
        {
          ...favourite,
          date: resolvedDate,
        },
        cardioTypes
      );
      if (!sanitized) {
        return;
      }

      const effortType = sanitized.effortType ?? 'intensity';
      setCardioDraft({
        ...defaultCardioSession,
        ...sanitized,
        date: resolvedDate,
        startTime: normalizeTimeOfDay(
          sanitized?.startTime,
          getCurrentLocalTimeString()
        ),
        averageHeartRate:
          effortType === 'heartRate' ? (sanitized.averageHeartRate ?? '') : '',
      });

      if (cardioModalMode === 'edit' && editingCardioId != null) {
        updateCardioSession(editingCardioId, sanitized);
      } else {
        addCardioSession(sanitized);
      }

      persistLastSelectedCardioType(sanitized.type);

      cardioFavouritesModal.requestClose();
      cardioModal.requestClose();
    },
    [
      addCardioSession,
      cardioDraft?.date,
      cardioFavouritesModal,
      cardioModal,
      cardioModalMode,
      cardioTypes,
      editingCardioId,
      persistLastSelectedCardioType,
      updateCardioSession,
    ]
  );

  const handleOpenCardioFavourites = useCallback(() => {
    cardioFavouritesModal.open();
  }, [cardioFavouritesModal]);

  // Food Entry Handlers (following CardioSession pattern)
  const resetFoodEntryForm = useCallback(() => {
    setFoodName('');
    setFoodCalories('');
    setFoodProtein('');
    setFoodCarbs('');
    setFoodFats('');
    setFoodFiber('');
    setFoodSodium('');
    setFoodSaturatedFats('');
    setFoodSugars('');
    setEditingFoodEntryId(null);
    setEditingMealType(null);
    setEditingManualFavouriteId(null);
    setManualRelogEntry(null);
    setFoodEntryMode('add');
  }, []);

  const fillFoodEntryForm = useCallback((entry) => {
    setFoodName(entry.name || '');
    setFoodCalories(String(entry.calories || ''));
    setFoodProtein(String(entry.protein || ''));
    setFoodCarbs(String(entry.carbs || ''));
    setFoodFats(String(entry.fats || ''));
    setFoodFiber(entry.fiber != null ? String(entry.fiber) : '');
    setFoodSodium(entry.sodium != null ? String(entry.sodium) : '');
    setFoodSaturatedFats(
      entry.saturatedFats != null ? String(entry.saturatedFats) : ''
    );
    setFoodSugars(entry.sugars != null ? String(entry.sugars) : '');
  }, []);

  // Begin meal entry flow by ensuring meal type is selected, then opening search
  const startMealEntryFlow = useCallback(
    (mealType = '') => {
      if (!mealType) {
        mealTypePickerModal.open();
        return;
      }

      setFoodMealType(mealType);
      resetFoodEntryForm();
      foodSearchModal.open();
    },
    [foodSearchModal, mealTypePickerModal, resetFoodEntryForm]
  );

  // Home's "Log food" shortcut. The canonical add path writes to
  // `trackerSelectedDate`, so pin it to today first: a tap from Home must
  // never silently log onto whatever past date the Tracker was left browsing.
  const handleLogFoodFromHome = useCallback(() => {
    setTrackerSelectedDate(getTodayDateString());
    startMealEntryFlow();
  }, [startMealEntryFlow]);

  // Handle meal type selection from picker modal
  const handleMealTypeSelect = useCallback(
    (mealType) => {
      if (!mealType) {
        return;
      }

      setFoodMealType(mealType);
      // Open search immediately for snappier feel while picker closes
      startMealEntryFlow(mealType);
    },
    [startMealEntryFlow]
  );

  const openFoodSearchForMeal = useCallback(
    (mealType) => {
      startMealEntryFlow(mealType);
    },
    [startMealEntryFlow]
  );

  // Handle selecting a food from search - opens portion modal
  const handleSelectFoodFromSearch = useCallback(
    (food) => {
      // Reset editing state to ensure we're in "add" mode
      setEditingPortionEntry(null);
      // A recipe opens on one serving's weight; every other food keeps the
      // portion modal's own default.
      setPortionInitialGrams(getRecipeStartGrams(food));
      setSelectedFoodForPortion(food);
      foodPortionModal.open();
    },
    [foodPortionModal]
  );

  // Handle opening manual entry from search modal
  const handleOpenManualEntry = useCallback(() => {
    resetFoodEntryForm();
    setFoodEntryMode('add');
    foodEntryModal.open();
  }, [foodEntryModal, resetFoodEntryForm]);

  const openFoodNutrientPicker = useCallback(
    (fieldKey) => {
      const fieldConfig = NUTRIENT_PICKER_FIELDS[fieldKey];
      if (!fieldConfig) {
        return;
      }

      let currentValue = 0;
      if (fieldKey === 'calories') {
        currentValue = Number.parseFloat(foodCalories);
      } else if (fieldKey === 'protein') {
        currentValue = Number.parseFloat(foodProtein);
      } else if (fieldKey === 'carbs') {
        currentValue = Number.parseFloat(foodCarbs);
      } else if (fieldKey === 'fats') {
        currentValue = Number.parseFloat(foodFats);
      } else if (fieldKey === 'fiber') {
        currentValue = Number.parseFloat(foodFiber);
      } else if (fieldKey === 'sodium') {
        currentValue = Number.parseFloat(foodSodium);
      } else if (fieldKey === 'saturatedFats') {
        currentValue = Number.parseFloat(foodSaturatedFats);
      } else if (fieldKey === 'sugars') {
        currentValue = Number.parseFloat(foodSugars);
      }

      // Energy in kJ has its own picker, so a label's value can be entered to
      // the unit; it works in kcal on both sides.
      const isEnergy = fieldKey === 'calories' && units.energy.isKj;
      setFoodNutrientPickerConfig({
        ...fieldConfig,
        fieldKey,
        isEnergy,
        value: isEnergy
          ? currentValue || 0
          : normalizePickerValue(currentValue, fieldConfig),
        currentValue,
      });
      foodNutrientPickerModal.open();
    },
    [
      foodCalories,
      foodCarbs,
      foodFats,
      foodFiber,
      foodNutrientPickerModal,
      foodProtein,
      foodSaturatedFats,
      foodSodium,
      foodSugars,
      units,
    ]
  );

  const handleFoodNutrientPickerSave = useCallback(
    (nextValue) => {
      if (!foodNutrientPickerConfig?.fieldKey) {
        foodNutrientPickerModal.requestClose();
        return;
      }

      const { isEnergy, currentValue } = foodNutrientPickerConfig;
      const normalizedValue = isEnergy
        ? Number(nextValue)
        : normalizePickerValue(Number(nextValue), foodNutrientPickerConfig);
      const isUnchanged = isEnergy
        ? normalizedValue === currentValue
        : isPickerValueUnchanged(
            currentValue,
            normalizedValue,
            foodNutrientPickerConfig
          );
      if (isUnchanged) {
        foodNutrientPickerModal.requestClose();
        return;
      }
      const formattedValue = isEnergy
        ? String(normalizedValue)
        : formatPickerValueForState(
            normalizedValue,
            foodNutrientPickerConfig.step
          );

      if (foodNutrientPickerConfig.fieldKey === 'calories') {
        setFoodCalories(formattedValue);
      } else if (foodNutrientPickerConfig.fieldKey === 'protein') {
        setFoodProtein(formattedValue);
      } else if (foodNutrientPickerConfig.fieldKey === 'carbs') {
        setFoodCarbs(formattedValue);
      } else if (foodNutrientPickerConfig.fieldKey === 'fats') {
        setFoodFats(formattedValue);
      } else if (foodNutrientPickerConfig.fieldKey === 'fiber') {
        setFoodFiber(formattedValue);
      } else if (foodNutrientPickerConfig.fieldKey === 'sodium') {
        setFoodSodium(formattedValue);
      } else if (foodNutrientPickerConfig.fieldKey === 'saturatedFats') {
        setFoodSaturatedFats(formattedValue);
      } else if (foodNutrientPickerConfig.fieldKey === 'sugars') {
        setFoodSugars(formattedValue);
      }

      foodNutrientPickerModal.requestClose();
    },
    [foodNutrientPickerConfig, foodNutrientPickerModal]
  );

  const handleFoodNutrientPickerCancel = useCallback(() => {
    foodNutrientPickerModal.requestClose();
  }, [foodNutrientPickerModal]);

  // Handle adding food from portion modal
  const handleAddFoodFromPortion = useCallback(
    (foodEntry, options = {}) => {
      const shouldClosePortionModal =
        options?.closePortionModal ?? options?.closeModal !== false;
      const shouldCloseSearchModal =
        options?.closeSearchModal ?? shouldClosePortionModal;

      if (editingPortionEntry) {
        const targetMealType = editingPortionEntry.mealType || foodMealType;
        if (!targetMealType) {
          return;
        }

        // The portion modal only rebuilds the food and portion, so everything
        // else on the logged entry (category, source...) is carried over.
        const previousEntry = { ...editingPortionEntry };
        delete previousEntry.mealType;

        const updatedEntry = {
          ...previousEntry,
          ...foodEntry,
          id: editingPortionEntry.id,
          timestamp: editingPortionEntry.timestamp ?? foodEntry.timestamp,
          foodId:
            foodEntry.foodId ??
            selectedFoodForPortion?.id ??
            editingPortionEntry.foodId,
        };

        updateFoodEntry(trackerSelectedDate, targetMealType, updatedEntry);

        showFoodLogToast(
          {
            action: 'updated',
            name: updatedEntry.name,
            mealType: targetMealType,
            grams: updatedEntry.grams,
            calories: updatedEntry.calories,
            dateKey: trackerSelectedDate,
          },
          { units }
        );

        if (shouldClosePortionModal) {
          foodPortionModal.requestClose();
        }
        return;
      }

      if (!foodMealType) {
        return;
      }

      const nextEntry = {
        ...selectedFoodForPortion?.entryMetadata,
        ...foodEntry,
      };

      addFoodEntry(trackerSelectedDate, foodMealType, nextEntry);

      showFoodLogToast(
        {
          action: 'logged',
          name: nextEntry.name,
          mealType: foodMealType,
          grams: nextEntry.grams,
          calories: nextEntry.calories,
          dateKey: trackerSelectedDate,
        },
        { units }
      );

      if (shouldClosePortionModal) {
        foodPortionModal.requestClose();
      }

      if (shouldCloseSearchModal) {
        foodSearchModal.requestClose();
      }
    },
    [
      addFoodEntry,
      editingPortionEntry,
      foodMealType,
      foodPortionModal,
      foodSearchModal,
      selectedFoodForPortion,
      trackerSelectedDate,
      units,
      updateFoodEntry,
    ]
  );

  // Edit food entry from TrackerScreen
  const handleEditFoodEntry = useCallback(
    async (mealType, entryId) => {
      const dateData = nutritionData[trackerSelectedDate] || {};
      const mealEntries = Array.isArray(dateData[mealType])
        ? dateData[mealType]
        : [];
      const existing = mealEntries.find((entry) => entry.id === entryId);
      if (!existing) {
        return;
      }

      // Check if this is a manual entry (no grams value)
      const isManualEntry =
        !Number.isFinite(existing.grams) || existing.grams <= 0;

      if (isManualEntry) {
        // Open FoodEntryModal for manual entries
        setFoodMealType(mealType);
        setEditingMealType(mealType);
        setEditingFoodEntryId(existing.id);
        fillFoodEntryForm(existing);
        setFoodEntryMode('edit');
        foodEntryModal.open();
        return;
      }

      // Open FoodPortionModal for entries with grams. A recipe entry resolves
      // to the live recipe (so its "1 serving" portion is still offered); a
      // recipe that has since been deleted falls back to the entry's own
      // snapshot like any other custom food.
      const recipeFood = existing.foodId
        ? buildRecipeFood((recipes ?? []).find((r) => r.id === existing.foodId))
        : null;
      let resolvedFood = recipeFood;
      if (!resolvedFood) {
        const { getFoodById: getFoodByIdFromCatalog } =
          await import('../../services/foodCatalog');
        const resolvedFoodFromCatalog = existing.foodId
          ? await getFoodByIdFromCatalog(existing.foodId)
          : null;
        resolvedFood =
          resolvedFoodFromCatalog || buildFallbackFoodFromEntry(existing);
      }

      setFoodMealType(mealType);
      setSelectedFoodForPortion(resolvedFood);
      setEditingPortionEntry({ ...existing, mealType });
      setPortionInitialGrams(existing.grams);
      foodPortionModal.open();
    },
    [
      nutritionData,
      trackerSelectedDate,
      foodPortionModal,
      foodEntryModal,
      fillFoodEntryForm,
      recipes,
    ]
  );

  // A food picked from Recents. Nothing is logged yet: the portion picker opens
  // on the last amount or, for an entry with no weight, the Manual Entry form
  // opens filled in with its last values.
  const handleSelectRecentFood = useCallback(
    async (recentEntry) => {
      if (!recentEntry) {
        return;
      }

      if (!(Number(recentEntry.grams) > 0)) {
        resetFoodEntryForm();
        fillFoodEntryForm(recentEntry);
        setManualRelogEntry(recentEntry);
        foodEntryModal.open();
        return;
      }

      const food = await resolveFoodForRelog(recentEntry, {
        recipes,
        favourites: foodFavourites,
        cachedFoods,
        getCatalogFoodById: async (foodId) => {
          const { getFoodById } = await import('../../services/foodCatalog');
          return getFoodById(foodId);
        },
      });

      setEditingPortionEntry(null);
      setPortionInitialGrams(recentEntry.grams);
      setSelectedFoodForPortion(food);
      foodPortionModal.open();
    },
    [
      cachedFoods,
      fillFoodEntryForm,
      foodEntryModal,
      foodFavourites,
      foodPortionModal,
      recipes,
      resetFoodEntryForm,
    ]
  );

  // Delete food entry from meal
  const handleFoodEntrySave = useCallback(
    (options = {}) => {
      const shouldCloseEntryModal =
        options?.closeEntryModal ?? options?.closeModal !== false;
      const shouldCloseSearchModal =
        options?.closeSearchModal ?? shouldCloseEntryModal;

      // If editing a manual favourite, update the favourite AND add to tracker
      if (editingManualFavouriteId) {
        // Update the favourite
        updateFoodFavourite(editingManualFavouriteId, {
          calories: parseFloat(foodCalories) || 0,
          protein: parseFloat(foodProtein) || 0,
          carbs: parseFloat(foodCarbs) || 0,
          fats: parseFloat(foodFats) || 0,
          fiber: foodFiber !== '' ? parseFloat(foodFiber) : null,
          sodium: foodSodium !== '' ? parseFloat(foodSodium) : null,
          saturatedFats:
            foodSaturatedFats !== '' ? parseFloat(foodSaturatedFats) : null,
          sugars: foodSugars !== '' ? parseFloat(foodSugars) : null,
        });

        // Also add to tracker if we have a meal type
        if (foodMealType) {
          const entry = {
            id: Date.now(),
            name: foodName.trim(),
            calories: parseFloat(foodCalories) || 0,
            protein: parseFloat(foodProtein) || 0,
            carbs: parseFloat(foodCarbs) || 0,
            fats: parseFloat(foodFats) || 0,
            fiber: foodFiber !== '' ? parseFloat(foodFiber) : null,
            sodium: foodSodium !== '' ? parseFloat(foodSodium) : null,
            saturatedFats:
              foodSaturatedFats !== '' ? parseFloat(foodSaturatedFats) : null,
            sugars: foodSugars !== '' ? parseFloat(foodSugars) : null,
            grams: null,
            timestamp: new Date().toISOString(),
          };
          addFoodEntry(trackerSelectedDate, foodMealType, entry);
          showFoodLogToast(
            {
              action: 'logged',
              name: entry.name,
              mealType: foodMealType,
              grams: entry.grams,
              calories: entry.calories,
              dateKey: trackerSelectedDate,
            },
            { units }
          );
        }

        if (shouldCloseEntryModal) {
          foodEntryModal.requestClose();
        }

        if (shouldCloseSearchModal) {
          // Close search modal after editing favourite
          setTimeout(() => {
            foodSearchModal.requestClose();
          }, 250);
        }
        return;
      }

      const entry = {
        ...pickManualRelogIdentity(manualRelogEntry, foodName),
        id: editingFoodEntryId || Date.now(),
        name: foodName.trim(),
        calories: parseFloat(foodCalories) || 0,
        protein: parseFloat(foodProtein) || 0,
        carbs: parseFloat(foodCarbs) || 0,
        fats: parseFloat(foodFats) || 0,
        fiber: foodFiber !== '' ? parseFloat(foodFiber) : null,
        sodium: foodSodium !== '' ? parseFloat(foodSodium) : null,
        saturatedFats:
          foodSaturatedFats !== '' ? parseFloat(foodSaturatedFats) : null,
        sugars: foodSugars !== '' ? parseFloat(foodSugars) : null,
        // Manual entries do not have a measured gram amount by default.
        grams: null,
        timestamp: new Date().toISOString(),
      };

      if (editingFoodEntryId && editingMealType) {
        updateFoodEntry(trackerSelectedDate, editingMealType, entry);
        showFoodLogToast(
          {
            action: 'updated',
            name: entry.name,
            mealType: editingMealType,
            grams: entry.grams,
            calories: entry.calories,
            dateKey: trackerSelectedDate,
          },
          { units }
        );
      } else if (foodMealType) {
        addFoodEntry(trackerSelectedDate, foodMealType, entry);
        showFoodLogToast(
          {
            action: 'logged',
            name: entry.name,
            mealType: foodMealType,
            grams: entry.grams,
            calories: entry.calories,
            dateKey: trackerSelectedDate,
          },
          { units }
        );
      }

      if (shouldCloseEntryModal) {
        foodEntryModal.requestClose();
      }

      if (shouldCloseSearchModal && !editingFoodEntryId) {
        // Close search modal after a short delay so nested modals finish closing
        setTimeout(() => {
          foodSearchModal.requestClose();
        }, 250);
      }
    },
    [
      addFoodEntry,
      editingFoodEntryId,
      editingManualFavouriteId,
      editingMealType,
      foodCalories,
      foodCarbs,
      foodEntryModal,
      foodFats,
      foodFiber,
      foodMealType,
      foodName,
      foodProtein,
      foodSaturatedFats,
      foodSearchModal,
      foodSodium,
      foodSugars,
      manualRelogEntry,
      trackerSelectedDate,
      units,
      updateFoodEntry,
      updateFoodFavourite,
    ]
  );

  const openCalorieTargetPicker = useCallback(() => {
    calorieTargetModal.open();
  }, [calorieTargetModal]);

  const handleCalorieTargetSelect = useCallback(
    (option) => {
      if (!option) {
        return;
      }

      if (option.type === 'live_steps') {
        setCalorieTargetSelection({ type: 'live_steps' });
        return;
      }

      if (option.type === 'step_goal') {
        setCalorieTargetSelection({ type: 'step_goal' });
        return;
      }

      if (option.type === 'average_steps') {
        const nextWindow =
          option.windowKey ??
          String(option.key ?? option.id ?? '').replace(/^average_steps:/, '');
        setCalorieTargetSelection({
          type: 'average_steps',
          ...(nextWindow ? { averageWindow: nextWindow } : {}),
        });
        return;
      }

      const optionSteps = String(option.steps ?? '').trim();
      if (!optionSteps) {
        return;
      }
      setCalorieTargetSelection({
        type: 'step_range',
        stepRange: optionSteps,
      });
    },
    [setCalorieTargetSelection]
  );

  const handleSelectActiveStepRange = useCallback(
    (nextRange) => {
      const trimmed = String(nextRange ?? '').trim();
      if (!trimmed) {
        return;
      }
      setCalorieTargetSelection({
        type: 'step_range',
        stepRange: trimmed,
      });
    },
    [setCalorieTargetSelection]
  );

  const handleOpenCalorieTargetFromStepRanges = useCallback(() => {
    if (calorieTargetModal.isOpen && !calorieTargetModal.isClosing) {
      stepRangesModal.requestClose();
      return;
    }
    calorieTargetModal.open();
  }, [calorieTargetModal, stepRangesModal]);

  const handleOpenStepRangesFromCalorieTarget = useCallback(() => {
    if (stepRangesModal.isOpen && !stepRangesModal.isClosing) {
      calorieTargetModal.requestClose();
      return;
    }
    stepRangesModal.open();
  }, [calorieTargetModal, stepRangesModal]);

  const handleMacroPickerChange = useCallback((nextSplit) => {
    setTempMacroRecommendationSplit(
      normalizeMacroRecommendationSplit(nextSplit)
    );
  }, []);

  const handleMacroLocksChange = useCallback((nextLocks) => {
    setTempMacroLocks(normalizeMacroLocks(nextLocks));
  }, []);

  const openMacroPickerModal = useCallback(() => {
    setTempMacroRecommendationSplit(
      normalizeMacroRecommendationSplit(userData.macroRecommendationSplit)
    );
    setTempMacroLocks(normalizeMacroLocks(userData.macroLocks));
    macroPickerModal.open();
  }, [
    macroPickerModal,
    userData.macroRecommendationSplit,
    userData.macroLocks,
  ]);

  const handleMacroPickerSave = useCallback(
    (nextSplit) => {
      const normalized = normalizeMacroRecommendationSplit(nextSplit);
      setTempMacroRecommendationSplit(normalized);
      handleUserDataChange('macroRecommendationSplit', normalized);
      handleUserDataChange('macroLocks', normalizeMacroLocks(tempMacroLocks));
      macroPickerModal.requestClose();
    },
    [handleUserDataChange, macroPickerModal, tempMacroLocks]
  );

  const handleToggleSmartTefLiveTargetMode = useCallback(
    (nextEnabled) => {
      if (nextEnabled) {
        handleUserDataChange('smartTefQuickEstimatesTargetMode', true);
        handleUserDataChange('smartTefLiveCardTargetMode', true);
      } else {
        handleUserDataChange('smartTefLiveCardTargetMode', false);
      }
    },
    [handleUserDataChange]
  );

  useEffect(() => {
    if (foodEntryModal.isClosing) {
      const timer = setTimeout(() => {
        resetFoodEntryForm();
      }, MODAL_CLOSE_DELAY);
      return () => clearTimeout(timer);
    }
  }, [foodEntryModal.isClosing, resetFoodEntryForm]);

  useEffect(() => {
    if (foodNutrientPickerModal.isOpen || foodNutrientPickerModal.isClosing) {
      return;
    }

    setFoodNutrientPickerConfig(null);
  }, [foodNutrientPickerModal.isClosing, foodNutrientPickerModal.isOpen]);

  useEffect(() => {
    if (foodSearchModal.isClosing) {
      // No cleanup needed for this modal
    }
  }, [foodSearchModal.isClosing]);

  const handleFoodSearchCancel = useCallback(() => {
    foodSearchModal.requestClose();
  }, [foodSearchModal]);

  // Custom foods state (in-memory, added via AddCustomFoodModal)
  const [customFoods, setCustomFoods] = useState([]);

  // Handle adding or editing a custom food - keeps the session list and
  // favourites store in sync. `options.log` (Save & log) then opens the
  // portion picker for the food so logging runs through the canonical flow.
  const handleAddCustomFood = useCallback(
    (customFood, options = {}) => {
      const favourite = {
        foodId: customFood.id,
        name: customFood.name,
        category: customFood.category || 'custom',
        tags:
          Array.isArray(customFood.tags) && customFood.tags.length > 0
            ? customFood.tags
            : [customFood.category || 'custom', 'custom'],
        grams: 100, // Default to 100g since it's per 100g
        calories: customFood.per100g?.calories || 0,
        protein: customFood.per100g?.protein || 0,
        carbs: customFood.per100g?.carbs || 0,
        fats: customFood.per100g?.fats || 0,
        fiber: customFood.per100g?.fiber ?? null,
        sodium: customFood.per100g?.sodium ?? null,
        saturatedFats: customFood.per100g?.saturatedFats ?? null,
        sugars: customFood.per100g?.sugars ?? null,
        isCustom: true,
        source: 'user',
        per100g: customFood.per100g,
        portions: customFood.portions || [],
      };

      if (options.isEditing) {
        setCustomFoods((prev) =>
          prev.map((item) => (item.id === customFood.id ? customFood : item))
        );
        const targetFavouriteId =
          options.favouriteId ??
          (foodFavourites ?? []).find((fav) => fav.foodId === customFood.id)
            ?.id;
        if (targetFavouriteId != null) {
          updateFoodFavourite(targetFavouriteId, favourite);
        } else {
          addFoodFavourite(favourite);
        }
      } else {
        setCustomFoods((prev) => [...prev, customFood]);
        addFoodFavourite(favourite);
      }

      if (options.log) {
        setEditingPortionEntry(null);
        setPortionInitialGrams(null);
        setSelectedFoodForPortion(customFood);
        foodPortionModal.open();
      }
    },
    [addFoodFavourite, foodFavourites, foodPortionModal, updateFoodFavourite]
  );

  // Removing a custom food from favourites also drops its session-scoped entry
  // so it disappears from Local search right away as well as after reload.
  const handleDeleteFoodFavourite = useCallback(
    (favouriteId) => {
      const target = (foodFavourites ?? []).find(
        (fav) => fav.id === favouriteId
      );
      if (target?.foodId) {
        setCustomFoods((prev) =>
          prev.filter((item) => item.id !== target.foodId)
        );
      }
      removeFoodFavourite(favouriteId);
    },
    [foodFavourites, removeFoodFavourite]
  );

  // Save a recipe built in the Add Custom Food form. Unlike a custom food it is
  // NOT auto-favourited: a favourite would freeze a copy of the nutrition that
  // goes stale on the next edit, and the saved recipe is always searchable from
  // the store anyway. `options.log` (Save & log) opens the portion picker on the
  // recipe, starting at one serving.
  const handleSaveRecipe = useCallback(
    (recipe, options = {}) => {
      const saved = options.isEditing
        ? updateRecipe(recipe.id, recipe)
        : addRecipe(recipe);
      if (!saved || !options.log) {
        return;
      }

      const food = buildRecipeFood(recipe);
      if (!food) {
        return;
      }
      setEditingPortionEntry(null);
      setPortionInitialGrams(getRecipeStartGrams(food));
      setSelectedFoodForPortion(food);
      foodPortionModal.open();
    },
    [addRecipe, foodPortionModal, updateRecipe]
  );

  // Food Favourites Handlers
  // When user clicks "Quick Add" on a favourite - instantly add to meal
  const handleSelectFoodFavourite = useCallback(
    (foodEntry, options = {}) => {
      if (!foodMealType) {
        // No meal type selected - can't add
        return;
      }

      addFoodEntry(trackerSelectedDate, foodMealType, foodEntry);

      showFoodLogToast(
        {
          action: 'logged',
          name: foodEntry?.name,
          mealType: foodMealType,
          grams: foodEntry?.grams,
          calories: foodEntry?.calories,
          dateKey: trackerSelectedDate,
        },
        { units }
      );

      if (options?.closeModal === false) {
        return;
      }

      // Close search modal after quick add
      foodSearchModal.requestClose();
    },
    [addFoodEntry, foodMealType, foodSearchModal, trackerSelectedDate, units]
  );

  // Check if a food with given name already exists in favourites
  const checkFoodExistsInFavourites = useCallback(
    (foodName) => {
      if (!foodName) return false;
      const lowerName = foodName.toLowerCase().trim();
      return foodFavourites.some(
        (fav) => fav.name?.toLowerCase().trim() === lowerName
      );
    },
    [foodFavourites]
  );

  // When user clicks "Edit" on a favourite - open portion modal to customize (or FoodEntryModal for manual)
  const handleEditFoodFavourite = useCallback(
    (displayFood, favourite) => {
      // For manual entries, open FoodEntryModal in edit mode
      if (favourite?.source === 'manual' || favourite?.category === 'manual') {
        setFoodName(favourite.name || '');
        setFoodCalories(String(favourite.calories || ''));
        setFoodProtein(String(favourite.protein || ''));
        setFoodCarbs(String(favourite.carbs || ''));
        setFoodFats(String(favourite.fats || ''));
        setFoodFiber(favourite.fiber != null ? String(favourite.fiber) : '');
        setFoodSodium(favourite.sodium != null ? String(favourite.sodium) : '');
        setFoodSaturatedFats(
          favourite.saturatedFats != null ? String(favourite.saturatedFats) : ''
        );
        setFoodSugars(favourite.sugars != null ? String(favourite.sugars) : '');
        setFoodEntryMode('edit');
        setEditingManualFavouriteId(favourite.id);
        foodEntryModal.open();
        return;
      }

      // For other foods, open portion modal
      setSelectedFoodForPortion(displayFood);
      setPortionInitialGrams(favourite?.grams ?? DEFAULT_PORTION_GRAMS);
      foodPortionModal.open();
    },
    [foodPortionModal, foodEntryModal]
  );

  const handleDeleteFoodEntry = useCallback(
    (date, mealType, entryId) => {
      if (!date || !mealType || entryId == null) {
        return;
      }

      const mealEntries =
        useEnergyMapStore.getState().userData?.nutritionData?.[date]?.[
          mealType
        ];
      const existing = Array.isArray(mealEntries)
        ? mealEntries.find((entry) => entry.id === entryId)
        : null;

      deleteFoodEntry(date, mealType, entryId);

      if (existing) {
        showFoodLogToast(
          {
            action: 'removed',
            name: existing.name,
            mealType,
            dateKey: date,
          },
          { units }
        );
      }
    },
    [deleteFoodEntry, units]
  );

  const handleDeleteMeal = useCallback(
    (date, mealType) => {
      if (!date || !mealType) {
        return;
      }

      const mealEntries =
        useEnergyMapStore.getState().userData?.nutritionData?.[date]?.[
          mealType
        ];
      const count = Array.isArray(mealEntries) ? mealEntries.length : 0;

      deleteMeal(date, mealType);

      if (count > 0) {
        showFoodLogToast(
          {
            action: 'removed_meal',
            mealType,
            count,
            dateKey: date,
          },
          { units }
        );
      }
    },
    [deleteMeal, units]
  );

  const handleDeleteFoodEntryFromSearch = useCallback(
    (mealType, entryId) => {
      handleDeleteFoodEntry(trackerSelectedDate, mealType, entryId);
    },
    [handleDeleteFoodEntry, trackerSelectedDate]
  );

  // When user wants to create a new favourite from the current food/portion
  const handleCreateFoodFavourite = useCallback(
    (foodEntry, sourceFood) => {
      if (!foodEntry) return;

      // Determine source properly:
      // - 'cloud'/'openfoodfacts' for cached online foods
      // - 'manual' for manual entries (from FoodEntryModal)
      // - 'user' for custom foods (from AddCustomFoodModal)
      // - null for local database foods
      const source = foodEntry.source || sourceFood?.source || null;
      const resolvedCategory =
        foodEntry.category ||
        sourceFood?.category ||
        (source ? 'cached' : 'custom');

      const favourite = {
        foodId: foodEntry.foodId || sourceFood?.id || null,
        name: foodEntry.name || sourceFood?.name || 'Custom Food',
        brand: sourceFood?.brand || foodEntry.brand || null,
        category: resolvedCategory,
        grams: foodEntry.grams,
        calories: foodEntry.calories || 0,
        protein: foodEntry.protein || 0,
        carbs: foodEntry.carbs || 0,
        fats: foodEntry.fats || 0,
        isCustom: !foodEntry.foodId && !sourceFood?.id && !source,
        source,
        per100g: sourceFood?.per100g || null,
        portions: sourceFood?.portions || [],
        // Smart portion info - remember what portion was selected
        ...(foodEntry.portionInfo && { portionInfo: foodEntry.portionInfo }),
      };

      addFoodFavourite(favourite);
    },
    [addFoodFavourite]
  );

  useEffect(() => {
    if (foodPortionModal.isClosing) {
      const timer = setTimeout(() => {
        setSelectedFoodForPortion(null);
        setEditingPortionEntry(null);
        setPortionInitialGrams(null);
      }, MODAL_CLOSE_DELAY + 50); // Slightly longer for nested modal
      return () => clearTimeout(timer);
    }
  }, [foodPortionModal.isClosing]);

  const handleCreateFavourite = useCallback(
    (template) => {
      const source = template ?? cardioDraft;
      const effortType = source?.effortType ?? 'intensity';
      const nextDraft = {
        ...defaultCardioSession,
        ...source,
        startTime: normalizeTimeOfDay(
          source?.startTime,
          getCurrentLocalTimeString()
        ),
        effortType,
        averageHeartRate:
          effortType === 'heartRate' ? (source?.averageHeartRate ?? '') : '',
      };
      if (nextDraft.id !== undefined) {
        delete nextDraft.id;
      }
      setFavouriteDraft(nextDraft);
      cardioFavouriteEditorModal.open();
    },
    [cardioDraft, cardioFavouriteEditorModal]
  );

  const handleRemoveFavourite = useCallback(
    (id) => {
      removeCardioFavourite(id);
    },
    [removeCardioFavourite]
  );

  const handleGoalSave = useCallback(() => {
    if (isGoalLockedByActivePhase) {
      goalModal.requestClose();
      return;
    }
    if (tempSelectedGoal && tempSelectedGoal !== selectedGoal) {
      const undoPayload = {
        id: `goal-undo-${++goalSwitchUndoSeqRef.current}`,
        previousGoal: selectedGoal,
        previousGoalChangedAt: userData.goalChangedAt,
        previousDurationDays: goalDurationDays,
        nextGoal: tempSelectedGoal,
      };
      setSelectedGoal(tempSelectedGoal);
      setGoalSwitchUndo(undoPayload);
    }
    goalModal.requestClose();
  }, [
    goalDurationDays,
    goalModal,
    isGoalLockedByActivePhase,
    selectedGoal,
    setSelectedGoal,
    tempSelectedGoal,
    userData.goalChangedAt,
  ]);

  const dismissGoalSwitchUndo = useCallback(() => {
    setGoalSwitchUndo(null);
  }, []);

  const handleUndoGoalSwitch = useCallback(() => {
    if (!goalSwitchUndo || isGoalLockedByActivePhase) {
      setGoalSwitchUndo(null);
      return;
    }
    setSelectedGoal(
      goalSwitchUndo.previousGoal,
      goalSwitchUndo.previousGoalChangedAt
    );
    setGoalSwitchUndo(null);
  }, [goalSwitchUndo, isGoalLockedByActivePhase, setSelectedGoal]);

  if (
    goalSwitchUndo &&
    (isGoalLockedByActivePhase || selectedGoal !== goalSwitchUndo.nextGoal)
  ) {
    setGoalSwitchUndo(null);
  }

  const activeGoalSwitchUndo =
    goalSwitchUndo &&
    !isGoalLockedByActivePhase &&
    selectedGoal === goalSwitchUndo.nextGoal
      ? goalSwitchUndo
      : null;

  const handleAgeSave = useCallback(
    (value) => {
      // Accept value from picker or fallback to temp state
      const age = value ?? tempAge;
      handleUserDataChange('age', age);
      ageModal.requestClose();
    },
    [ageModal, handleUserDataChange, tempAge]
  );

  const handleHeightSave = useCallback(
    (value) => {
      // Accept value from picker or fallback to temp state
      const height = value ?? tempHeight;
      handleUserDataChange('height', height);
      heightModal.requestClose();
    },
    [handleUserDataChange, heightModal, tempHeight]
  );

  const handleTimePickerSave = useCallback(
    (value) => {
      const normalizedValue = normalizeTimeOfDay(value, '12:00');
      setTempTimePickerValue(normalizedValue);

      if (timePickerTarget === 'training') {
        setTrainingDraft((prev) => ({
          ...prev,
          startTime: normalizedValue,
        }));
      } else if (timePickerTarget === 'favourite-training') {
        setTrainingFavouriteDraft((prev) => ({
          ...prev,
          startTime: normalizedValue,
        }));
      } else if (timePickerTarget === 'cardio') {
        setCardioDraft((prev) => ({
          ...prev,
          startTime: normalizedValue,
        }));
      } else if (timePickerTarget === 'favourite-cardio') {
        setFavouriteDraft((prev) => ({
          ...prev,
          startTime: normalizedValue,
        }));
      } else if (timePickerTarget === 'notification-time') {
        notificationTimePickerCallbackRef.current?.(normalizedValue);
      }

      notificationTimePickerCallbackRef.current = null;
      setTimePickerTarget(null);
      timePickerModal.requestClose();
    },
    [timePickerModal, timePickerTarget]
  );

  const handleTimePickerCancel = useCallback(() => {
    setTimeout(() => {
      setTempTimePickerValue('12:00');
      setTimePickerTitle('Select Time');
    }, MODAL_CLOSE_DELAY);
    notificationTimePickerCallbackRef.current = null;
    setTimePickerTarget(null);
    timePickerModal.requestClose();
  }, [timePickerModal]);

  const openNotificationTimePicker = useCallback(
    ({ title, value, onSave } = {}) => {
      setTempTimePickerValue(normalizeTimeOfDay(value, '09:00'));
      setTimePickerTitle(title || 'Select Time');
      notificationTimePickerCallbackRef.current =
        typeof onSave === 'function' ? onSave : null;
      setTimePickerTarget('notification-time');
      timePickerModal.open();
    },
    [timePickerModal]
  );

  const openTrainingStartTimePicker = useCallback(() => {
    setTempTimePickerValue(
      normalizeTimeOfDay(trainingDraft?.startTime, '12:00')
    );
    setTimePickerTarget('training');
    timePickerModal.open();
  }, [trainingDraft?.startTime, timePickerModal]);

  const openFavouriteTrainingStartTimePicker = useCallback(() => {
    setTempTimePickerValue(
      normalizeTimeOfDay(trainingFavouriteDraft?.startTime, '12:00')
    );
    setTimePickerTarget('favourite-training');
    timePickerModal.open();
  }, [trainingFavouriteDraft?.startTime, timePickerModal]);

  const openCardioStartTimePicker = useCallback(() => {
    setTempTimePickerValue(normalizeTimeOfDay(cardioDraft?.startTime, '12:00'));
    setTimePickerTarget('cardio');
    timePickerModal.open();
  }, [cardioDraft?.startTime, timePickerModal]);

  const openFavouriteCardioStartTimePicker = useCallback(() => {
    setTempTimePickerValue(
      normalizeTimeOfDay(favouriteDraft?.startTime, '12:00')
    );
    setTimePickerTarget('favourite-cardio');
    timePickerModal.open();
  }, [favouriteDraft?.startTime, timePickerModal]);

  const handleEpocWindowSave = useCallback(
    (value) => {
      const clamped = Math.min(Math.max(Math.round(value), 1), 24);
      handleUserDataChange('epocCarryoverHours', clamped);
      epocWindowPickerModal.requestClose();
    },
    [epocWindowPickerModal, handleUserDataChange]
  );

  const handleEpocWindowCancel = useCallback(() => {
    setTimeout(() => {
      setTempEpocWindowValue(userData.epocCarryoverHours ?? 6);
    }, MODAL_CLOSE_DELAY);
    epocWindowPickerModal.requestClose();
  }, [epocWindowPickerModal, userData.epocCarryoverHours]);
  const openEpocWindowPickerModal = useCallback(() => {
    setTempEpocWindowValue(userData.epocCarryoverHours ?? 6);
    epocWindowPickerModal.open();
  }, [epocWindowPickerModal, userData.epocCarryoverHours]);

  const handleCustomTdeeModifierSave = useCallback(
    (value) => {
      const clamped = clampCustomTdeeModifierPercent(
        value,
        DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
      );
      handleUserDataChange('customTdeeModifierPercent', clamped);
      customTdeeModifierPickerModal.requestClose();
    },
    [customTdeeModifierPickerModal, handleUserDataChange]
  );

  const handleCustomTdeeModifierCancel = useCallback(() => {
    setTimeout(() => {
      setTempCustomTdeeModifierPercent(
        clampCustomTdeeModifierPercent(
          userData.customTdeeModifierPercent,
          DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
        )
      );
    }, MODAL_CLOSE_DELAY);
    customTdeeModifierPickerModal.requestClose();
  }, [customTdeeModifierPickerModal, userData.customTdeeModifierPercent]);

  const openCustomTdeeModifierPickerModal = useCallback(() => {
    setTempCustomTdeeModifierPercent(
      clampCustomTdeeModifierPercent(
        userData.customTdeeModifierPercent,
        DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
      )
    );
    customTdeeModifierPickerModal.open();
  }, [customTdeeModifierPickerModal, userData.customTdeeModifierPercent]);

  const handleTrainingSave = useCallback(() => {
    if (trainingModalMode === 'session') {
      const todayDate = getTodayDateString();
      const resolvedDate = normalizeDateKey(trainingDraft?.date) ?? todayDate;
      if (resolvedDate > todayDate) {
        return;
      }
      const sessionToSave = sanitizeTrainingSession({
        ...trainingDraft,
        date: resolvedDate,
      });

      if (!sessionToSave) {
        return;
      }

      if (editingTrainingSessionId != null) {
        updateTrainingSession(editingTrainingSessionId, sessionToSave);
      } else {
        addTrainingSession(sessionToSave);
      }

      trainingModal.requestClose();
      return;
    }

    handleUserDataChange('selectedTrainingType', trainingDraft.type);
    handleUserDataChange('trainingDuration', trainingDraft.durationHours);
    trainingModal.requestClose();
  }, [
    handleUserDataChange,
    trainingModal,
    trainingDraft,
    trainingModalMode,
    addTrainingSession,
    editingTrainingSessionId,
    updateTrainingSession,
  ]);

  const handleTrainingFavouriteSave = useCallback(() => {
    const favouriteToSave = sanitizeTrainingSession({
      ...trainingFavouriteDraft,
    });

    if (!favouriteToSave) {
      return;
    }

    addTrainingFavourite(favouriteToSave);
    trainingFavouriteEditorModal.requestClose();
  }, [
    addTrainingFavourite,
    trainingFavouriteDraft,
    trainingFavouriteEditorModal,
  ]);

  const handleOpenTrainingFavourites = useCallback(() => {
    trainingFavouritesModal.open();
  }, [trainingFavouritesModal]);

  const handleApplyTrainingFavourite = useCallback(
    (favourite) => {
      const resolvedDate =
        normalizeDateKey(trainingDraft?.date) ?? getTodayDateString();
      const sanitized = sanitizeTrainingSession({
        ...favourite,
        date: resolvedDate,
      });
      if (!sanitized) {
        return;
      }

      const effortType = sanitized.effortType ?? 'intensity';
      const durationMinutes = Number(sanitized.duration);
      const durationHours = Number.isFinite(durationMinutes)
        ? Math.round((durationMinutes / 60) * 10) / 10
        : userData.trainingDuration;

      setTrainingDraft({
        date: resolvedDate,
        type: sanitized.type,
        durationHours,
        effortType,
        intensity: sanitized.intensity ?? DEFAULT_TRAINING_INTENSITY,
        startTime: normalizeTimeOfDay(
          sanitized?.startTime,
          getCurrentLocalTimeString()
        ),
        averageHeartRate:
          effortType === 'heartRate' ? (sanitized.averageHeartRate ?? '') : '',
      });

      if (editingTrainingSessionId != null) {
        updateTrainingSession(editingTrainingSessionId, sanitized);
      } else {
        addTrainingSession(sanitized);
      }

      handleUserDataChange('selectedTrainingType', sanitized.type);

      trainingFavouritesModal.requestClose();
      trainingModal.requestClose();
    },
    [
      addTrainingSession,
      editingTrainingSessionId,
      handleUserDataChange,
      trainingDraft?.date,
      trainingFavouritesModal,
      trainingModal,
      updateTrainingSession,
      userData.trainingDuration,
    ]
  );

  const handleCreateTrainingFavourite = useCallback(
    (template) => {
      const source = template ?? trainingDraft;
      const effortType = source?.effortType ?? 'intensity';
      setTrainingFavouriteDraft({
        date: getTodayDateString(),
        type: source?.type ?? userData.selectedTrainingType,
        durationHours: Number.isFinite(Number(source?.durationHours))
          ? Number(source.durationHours)
          : userData.trainingDuration,
        effortType,
        intensity: source?.intensity ?? DEFAULT_TRAINING_INTENSITY,
        startTime: normalizeTimeOfDay(
          source?.startTime,
          getCurrentLocalTimeString()
        ),
        averageHeartRate:
          effortType === 'heartRate' ? (source?.averageHeartRate ?? '') : '',
      });
      trainingFavouriteEditorModal.open();
    },
    [
      trainingDraft,
      trainingFavouriteEditorModal,
      userData.selectedTrainingType,
      userData.trainingDuration,
    ]
  );

  const handleRemoveTrainingFavourite = useCallback(
    (id) => {
      removeTrainingFavourite(id);
    },
    [removeTrainingFavourite]
  );

  const openDurationPicker = useCallback(
    (initialValue, onConfirm, title = 'Training Duration') => {
      const sanitizedInitial = Number.isFinite(initialValue) ? initialValue : 0;
      setDurationPickerValue(sanitizedInitial);
      setDurationPickerTitle(title ?? 'Training Duration');
      durationPickerOnSaveRef.current = onConfirm;
      durationPickerModal.open();
    },
    [durationPickerModal]
  );

  const handleDurationPickerCancel = useCallback(() => {
    durationPickerOnSaveRef.current = null;
    durationPickerModal.requestClose();
  }, [durationPickerModal]);

  const handleDurationPickerSave = useCallback(
    (nextDuration) => {
      if (typeof durationPickerOnSaveRef.current === 'function') {
        durationPickerOnSaveRef.current(nextDuration);
      }
      durationPickerOnSaveRef.current = null;
      durationPickerModal.requestClose();
    },
    [durationPickerModal]
  );

  // Phase handlers
  // Depends on the modal's stable `open`, not the hook object (a new object
  // every render), so the memoized Logbook screen keeps its memo.
  const openPhaseCreationSheet = phaseCreationModal.open;
  const openPhaseCreationModal = useCallback(() => {
    setPhaseDraft(createDefaultPhaseDraft());
    setPhaseError('');
    openPhaseCreationSheet();
  }, [openPhaseCreationSheet]);

  const handlePhaseCreationSave = useCallback(() => {
    const phaseName = phaseDraft.name;
    const phaseStartDate = phaseDraft.startDate;
    const phaseEndDate = phaseDraft.endDate;
    const phaseGoalType = phaseDraft.goalType;
    const phaseCreationMode =
      phaseDraft.creationMode === 'target' ? 'target' : 'goal';

    // Validation
    if (!phaseName.trim()) {
      setPhaseError('Please enter a phase name');
      return;
    }

    if (!phaseStartDate) {
      setPhaseError('Please select a start date');
      return;
    }

    if (phaseEndDate && phaseEndDate < phaseStartDate) {
      setPhaseError('End date must be after start date');
      return;
    }

    const targetWeight = parseNullablePhaseNumber(phaseDraft.targetWeight);
    if (
      targetWeight != null &&
      (targetWeight < MIN_WEIGHT_KG || targetWeight > MAX_WEIGHT_KG)
    ) {
      const { bodyWeight } = units;
      const lowest = bodyWeight.isStone
        ? bodyWeight.format(MIN_WEIGHT_KG)
        : bodyWeight.parts(MIN_WEIGHT_KG).value;
      setPhaseError(
        `Target weight must be between ${lowest} and ${bodyWeight.format(MAX_WEIGHT_KG)}`
      );
      return;
    }

    const isBodyFatTrackingEnabled = Boolean(userData.bodyFatTrackingEnabled);
    const targetBodyFat = isBodyFatTrackingEnabled
      ? parseNullablePhaseNumber(phaseDraft.targetBodyFat)
      : null;
    if (targetBodyFat != null && (targetBodyFat <= 0 || targetBodyFat >= 100)) {
      setPhaseError('Target body fat must be between 1 and 99%');
      return;
    }

    let resolvedGoalType = phaseGoalType;

    if (phaseCreationMode === 'target') {
      if (!phaseEndDate) {
        setPhaseError('Target mode requires an end date.');
        return;
      }

      if (targetWeight == null && targetBodyFat == null) {
        setPhaseError(
          isBodyFatTrackingEnabled
            ? 'Set a target weight or target body fat for target mode.'
            : 'Set a target weight for target mode.'
        );
        return;
      }

      const currentWeight = latestWeightEntry?.weight ?? userData.weight;
      const currentBodyFat = isBodyFatTrackingEnabled
        ? (latestBodyFatEntry?.bodyFat ?? null)
        : null;

      const targetPlan = estimateRequiredDailyEnergyDelta({
        startDate: phaseStartDate,
        endDate: phaseEndDate,
        startWeightKg: currentWeight,
        targetWeightKg: targetWeight,
        startBodyFatPercent: currentBodyFat,
        targetBodyFatPercent: targetBodyFat,
      });

      if (!targetPlan) {
        setPhaseError(
          'Unable to evaluate this target plan. Check your target values and date range.'
        );
        return;
      }

      if (targetPlan.aggressivenessBand === 'blocked') {
        setPhaseError(
          'Selected target/date pair is too aggressive. Choose a less aggressive pace or a longer timeline.'
        );
        return;
      }

      resolvedGoalType = targetPlan.recommendedGoalType;
    }

    if (
      phaseCreationMode === 'goal' &&
      !Object.prototype.hasOwnProperty.call(goals, phaseGoalType)
    ) {
      setPhaseError('Please select a valid goal.');
      return;
    }

    // Create phase
    createPhase({
      name: phaseName.trim(),
      startDate: phaseStartDate,
      endDate:
        phaseCreationMode === 'target' ? phaseEndDate : phaseEndDate || null,
      goalType: resolvedGoalType,
      creationMode: phaseCreationMode,
      targetWeight,
      targetBodyFat,
    });

    setPhaseError('');
    phaseCreationModal.requestClose();
  }, [
    createPhase,
    latestBodyFatEntry?.bodyFat,
    latestWeightEntry?.weight,
    phaseCreationModal,
    phaseDraft,
    units,
    userData.bodyFatTrackingEnabled,
    userData.weight,
  ]);

  const handleTemplateSelect = useCallback(
    (template) => {
      if (!template) return;

      const today = new Date();
      const startDate = getTodayDateKey();

      const endDate = new Date(today);
      endDate.setDate(endDate.getDate() + template.suggestedDuration);

      let targetWeight = '';
      const currentWeight = latestWeightEntry?.weight ?? userData.weight;
      if (currentWeight && template.targetWeightChange !== 0) {
        const calculated = currentWeight + template.targetWeightChange;
        targetWeight = String(Math.max(30, Math.min(210, calculated)));
      }

      setPhaseDraft((prev) => ({
        ...prev,
        name: template.defaultName,
        creationMode: template.creationMode === 'goal' ? 'goal' : 'target',
        startDate,
        endDate: formatDateKeyUtc(endDate),
        goalType: template.goalType,
        targetWeight,
        targetBodyFat: '',
      }));
      setPhaseError('');
    },
    [latestWeightEntry, userData.weight]
  );

  const handlePhaseClick = useCallback((phase) => {
    setSelectedPhaseId(phase?.id ?? null);
  }, []);

  const handleBackToLogbook = useCallback(() => {
    setSelectedPhaseId(null);
  }, []);

  // --- Home hero shortcuts (pill + two tiles) ---
  // Each configurable Home metric opens the screen that owns it. Today's
  // ledger needs a recorded snapshot (the detail sheet renders nothing without
  // one), so a day with none falls back to the ledger calendar. Read from the
  // store at tap time so this map stays reference-stable across snapshot churn
  // (it is a prop of the memoized HomeScreen).
  const openTodayDayLedger = useCallback(() => {
    const todayKey = getTodayDateKey();
    const snapshots = useEnergyMapStore.getState().userData?.dailySnapshots;
    if (snapshots?.[todayKey]) {
      handleOpenDayLedgerDetail(todayKey);
      return;
    }
    openDayLedgerCalendar();
  }, [openDayLedgerCalendar, handleOpenDayLedgerDetail]);

  const openActivePhaseFromHome = useCallback(() => {
    const allPhases = useEnergyMapStore.getState().phases ?? [];
    const match = allPhases.find((phase) => phase.status === 'active') ?? null;
    goToScreen(logbookIndex);
    if (match) {
      setSelectedPhaseId(match.id);
    }
  }, [goToScreen, logbookIndex]);

  // Home's "Start a phase": go to the Logbook list (leaving any open phase
  // detail), where phases are created.
  const openLogbookFromHome = useCallback(() => {
    setSelectedPhaseId(null);
    goToScreen(logbookIndex);
  }, [goToScreen, logbookIndex]);

  const openActivityHubFromHome = useCallback(
    (hub) => {
      setActiveActivityHub(
        hub === 'steps' || hub === 'workout' || hub === 'cardio' ? hub : null
      );
      goToScreen(activityIndex);
    },
    [activityIndex, goToScreen]
  );

  const openActivitySettingsFromActivity = useCallback(() => {
    setSettingsPage('activity');
    settingsModal.open();
  }, [settingsModal]);

  const handleBackToActivity = useCallback(() => {
    setActiveActivityHub(null);
  }, []);

  const openStepsHub = useCallback(() => setActiveActivityHub('steps'), []);
  const openWorkoutHub = useCallback(() => setActiveActivityHub('workout'), []);
  const openCardioHub = useCallback(() => setActiveActivityHub('cardio'), []);

  const openTrainingFavouritesFromHub = useCallback(() => {
    setEditingTrainingSessionId(null);
    setTrainingModalMode('session');
    trainingFavouritesModal.open();
  }, [trainingFavouritesModal]);

  const openCardioFavouritesFromHub = useCallback(() => {
    setEditingCardioId(null);
    setCardioModalMode('add');
    cardioFavouritesModal.open();
  }, [cardioFavouritesModal]);

  const heroActionOpeners = useMemo(
    () => ({
      calories: handleLogFoodFromHome,
      caloriesLeft: handleLogFoodFromHome,
      protein: handleLogFoodFromHome,
      steps: openStepTracker,
      deficit: openTodayDayLedger,
      balance7d: rollingEnergyBalanceModal.open,
      phase: openActivePhaseFromHome,
      streak: openDayLedgerCalendar,
      restingHr: openHeartRateTracker,
      burn: openTodayCalorieBreakdown,
      weight: openWeightTracker,
      bodyFat: openBodyFatTracker,
    }),
    [
      openDayLedgerCalendar,
      handleLogFoodFromHome,
      openActivePhaseFromHome,
      openBodyFatTracker,
      openWeightTracker,
      openHeartRateTracker,
      openStepTracker,
      openTodayCalorieBreakdown,
      openTodayDayLedger,
      rollingEnergyBalanceModal.open,
    ]
  );

  // Notification tap deep-link router (Layer 1 local + Layer 2 remote push).
  const handleNotificationAction = useCallback(
    (extra) => {
      const route = extra?.route;
      if (!route) {
        return;
      }

      switch (route) {
        case NOTIFICATION_ROUTES.OPEN_WEIGHT_ENTRY:
          openAddWeightEntryModal(extra.dateKey);
          break;
        case NOTIFICATION_ROUTES.OPEN_BODY_FAT_ENTRY:
          openAddBodyFatEntryModal(extra.dateKey);
          break;
        case NOTIFICATION_ROUTES.OPEN_FOOD_SEARCH:
          openFoodSearchForMeal(extra.mealType || 'lunch');
          break;
        case NOTIFICATION_ROUTES.OPEN_DAY_LEDGER:
          handleOpenDayLedgerDetail(extra.dateKey || getTodayDateKey());
          break;
        case NOTIFICATION_ROUTES.OPEN_DAILY_NEAT:
          openDailyNeatOverrideModal();
          break;
        case NOTIFICATION_ROUTES.OPEN_PHASE_DETAIL: {
          const allPhases = useEnergyMapStore.getState().phases ?? [];
          const match =
            allPhases.find((p) => String(p.id) === String(extra.phaseId)) ??
            allPhases.find((p) => p.status === 'active') ??
            null;
          goToScreen(logbookIndex);
          if (match) {
            setSelectedPhaseId(match.id);
          }
          break;
        }
        case NOTIFICATION_ROUTES.OPEN_ROLLING_BALANCE:
          rollingEnergyBalanceModal.open();
          break;
        case NOTIFICATION_ROUTES.OPEN_STEP_TRACKER:
          openStepTracker();
          break;
        case NOTIFICATION_ROUTES.OPEN_LIVE_HR:
          openLiveHeartRate(extra.kind === 'training' ? 'training' : 'cardio');
          break;
        case NOTIFICATION_ROUTES.OPEN_CARDIO_IMPORT:
          openCardioModal();
          break;
        case NOTIFICATION_ROUTES.OPEN_SETTINGS_PAGE:
          setSettingsPage(
            typeof extra.page === 'string' && extra.page ? extra.page : 'home'
          );
          settingsModal.open();
          break;
        case NOTIFICATION_ROUTES.OPEN_HOME:
        default:
          goToScreen(homeIndex);
          break;
      }
    },
    [
      goToScreen,
      handleOpenDayLedgerDetail,
      homeIndex,
      logbookIndex,
      openAddBodyFatEntryModal,
      openAddWeightEntryModal,
      openCardioModal,
      openDailyNeatOverrideModal,
      openFoodSearchForMeal,
      openLiveHeartRate,
      openStepTracker,
      rollingEnergyBalanceModal,
      settingsModal,
    ]
  );

  useNotifications({
    isLoaded,
    onAction: handleNotificationAction,
  });

  // Daily log handlers (reference-based)
  const openDailyLogModal = useCallback(
    (date = null) => {
      const targetDate = date || getTodayDateString();
      setDailyLogDate(targetDate);
      setDailyLogWeightRef('');
      setDailyLogBodyFatRef('');
      setDailyLogNutritionRef(
        hasNutritionEntriesForDate(nutritionData, targetDate) ? targetDate : ''
      );
      setDailyLogNotes('');
      setDailyLogCompleted(false);
      setDailyLogMode('add');
      setDailyLogError('');
      setDailyLogDateLocked(false);
      dailyLogModal.open();
    },
    [dailyLogModal, nutritionData]
  );

  const openEditDailyLogModal = useCallback(
    (log) => {
      if (!log) return;

      setDailyLogDate(log.date);
      setDailyLogWeightRef(log.weightRef || '');
      setDailyLogBodyFatRef(log.bodyFatRef || '');
      setDailyLogNutritionRef(
        log.nutritionRef ||
          (hasNutritionEntriesForDate(nutritionData, log.date) ? log.date : '')
      );
      setDailyLogNotes(log.notes || '');
      setDailyLogCompleted(log.completed || false);
      setDailyLogMode('edit');
      setDailyLogError('');
      setDailyLogDateLocked(true);
      dailyLogModal.open();
    },
    [dailyLogModal, nutritionData]
  );

  const handleDailyLogSave = useCallback(() => {
    if (!selectedPhase) {
      setDailyLogError('No phase selected');
      return;
    }

    // Validate date
    if (!dailyLogDate) {
      setDailyLogError('Please select a date');
      return;
    }

    // Auto-set entry references to matching date where available
    const matchingWeight = weightEntries.find(
      (entry) => entry.date === dailyLogDate
    );
    const matchingBodyFat = bodyFatEntries.find(
      (entry) => entry.date === dailyLogDate
    );

    const finalWeightRef = matchingWeight
      ? matchingWeight.date
      : dailyLogWeightRef || null;
    const finalBodyFatRef = matchingBodyFat
      ? matchingBodyFat.date
      : dailyLogBodyFatRef || null;
    const finalNutritionRef = hasNutritionEntriesForDate(
      nutritionData,
      dailyLogDate
    )
      ? dailyLogDate
      : dailyLogNutritionRef || null;

    // Build log data with references
    const logData = {
      weightRef: finalWeightRef,
      bodyFatRef: finalBodyFatRef,
      nutritionRef: finalNutritionRef,
      notes: dailyLogNotes.trim(),
      completed: dailyLogCompleted,
    };

    if (dailyLogMode === 'add') {
      addDailyLog(selectedPhase.id, dailyLogDate, logData);
    } else {
      updateDailyLog(selectedPhase.id, dailyLogDate, logData);
    }

    setDailyLogError('');
    dailyLogModal.requestClose();
  }, [
    addDailyLog,
    bodyFatEntries,
    dailyLogBodyFatRef,
    dailyLogCompleted,
    dailyLogDate,
    dailyLogModal,
    dailyLogMode,
    dailyLogNotes,
    dailyLogWeightRef,
    dailyLogNutritionRef,
    selectedPhase,
    updateDailyLog,
    weightEntries,
    nutritionData,
  ]);

  const handleSelectTrackerDate = useCallback((nextDate) => {
    const todayKey = getTodayDateString();
    if (!nextDate || nextDate > todayKey) {
      return;
    }
    setTrackerSelectedDate(nextDate);
  }, []);

  const handleManageDailyLogNutrition = useCallback(() => {
    const todayKey = getTodayDateString();
    const targetDate =
      dailyLogDate && dailyLogDate <= todayKey ? dailyLogDate : todayKey;
    setTrackerSelectedDate(targetDate);
    dailyLogModal.requestClose();
    goToScreen(trackerIndex);
  }, [dailyLogDate, dailyLogModal, goToScreen, trackerIndex]);

  const handleDailyLogDelete = useCallback(() => {
    if (!selectedPhase || !dailyLogDate) {
      dailyLogModal.requestClose();
      return;
    }

    const targetPhaseId = selectedPhase.id;
    const targetDate = dailyLogDate;

    setConfirmActionTitle('Delete Daily Log');
    setConfirmActionDescription(
      `Are you sure you want to delete the daily log for ${targetDate}? This action cannot be undone.`
    );
    setConfirmActionLabel('Delete');
    setConfirmActionTone('danger');
    setConfirmActionCallback(() => () => {
      deleteDailyLog(targetPhaseId, targetDate);
      dailyLogModal.requestClose();
    });
    confirmActionModal.open();
  }, [
    confirmActionModal,
    dailyLogDate,
    dailyLogModal,
    deleteDailyLog,
    selectedPhase,
  ]);

  // Phase insights handlers
  // Phase insights modal removed

  const handleExportPhase = useCallback(
    (format = 'csv') => {
      if (!selectedPhase) return;

      const heartRateEntries = userData.heartRateEntries ?? [];
      if (format === 'json') {
        exportPhaseAsJSON(
          selectedPhase,
          weightEntries,
          nutritionData,
          heartRateEntries
        );
      } else {
        exportPhaseAsCSV(
          selectedPhase,
          weightEntries,
          nutritionData,
          heartRateEntries,
          units
        );
      }
    },
    [
      nutritionData,
      selectedPhase,
      units,
      userData.heartRateEntries,
      weightEntries,
    ]
  );

  const handleExportPhaseCsv = useCallback(
    () => handleExportPhase('csv'),
    [handleExportPhase]
  );

  // Phase archive/delete handlers
  const handleArchivePhase = useCallback(() => {
    if (!selectedPhase) return;

    setConfirmActionTitle('Archive Phase');
    setConfirmActionDescription(
      `Are you sure you want to archive "${selectedPhase.name}"? You can still view it later, but it will be moved to completed phases.`
    );
    setConfirmActionLabel('Archive');
    setConfirmActionTone('success');
    setConfirmActionCallback(() => () => {
      archivePhase(selectedPhase.id);
      setSelectedPhaseId(null);
    });
    confirmActionModal.open();
  }, [selectedPhase, archivePhase, confirmActionModal]);

  const handleDeletePhase = useCallback(() => {
    if (!selectedPhase) return;

    setConfirmActionTitle('Delete Phase');
    setConfirmActionDescription(
      `Are you sure you want to permanently delete "${selectedPhase.name}"? This will remove all daily logs and cannot be undone.`
    );
    setConfirmActionLabel('Delete');
    setConfirmActionTone('danger');
    setConfirmActionCallback(() => () => {
      deletePhase(selectedPhase.id);
      setSelectedPhaseId(null);
    });
    confirmActionModal.open();
  }, [selectedPhase, deletePhase, confirmActionModal]);

  // Settings -> Food & Macros. Favourites hold full food objects and logged
  // meals carry their own values, so only the online/barcode foods that were
  // cached on select go away (plus the pins that pointed at them).
  const handleClearCachedFoods = useCallback(() => {
    setConfirmActionTitle('Clear cached foods?');
    setConfirmActionDescription(
      'Foods saved from online search and barcode scans will no longer appear in local search, and any pins on them will stop showing. Your favourites and logged meals are not affected.'
    );
    setConfirmActionLabel('Clear');
    setConfirmActionTone('danger');
    setConfirmActionCallback(() => () => {
      updateCachedFoods([]);
    });
    confirmActionModal.open();
  }, [confirmActionModal, updateCachedFoods]);

  // Settings -> Integrations -> Your data -> Import. The file was already read
  // and validated by the Settings page; this is the destructive-action gate. The
  // result goes back through `onResult` because the confirm modal itself closes
  // as soon as the callback is invoked.
  const handleImportData = useCallback(
    ({ data, summary }, onResult) => {
      setConfirmActionTitle('Replace all your data?');
      setConfirmActionDescription(
        `This replaces everything in the app with the contents of this file (${describeFullExportSummary(summary)}). Your current data on this device will be lost, so export it first if you want to keep a copy.`
      );
      setConfirmActionLabel('Replace');
      setConfirmActionTone('danger');
      setConfirmActionCallback(() => async () => {
        const applied = await importUserData(data);
        if (applied) {
          // A phase opened from the old Logbook would be a dangling copy.
          setSelectedPhaseId(null);
        }
        onResult?.(applied);
      });
      confirmActionModal.open();
    },
    [confirmActionModal, importUserData]
  );

  useEffect(() => {
    if (!dailyLogModal.isOpen && !dailyLogModal.isClosing) {
      setDailyLogDate(getTodayDateString());
      setDailyLogWeightRef('');
      setDailyLogBodyFatRef('');
      setDailyLogNutritionRef('');
      setDailyLogNotes('');
      setDailyLogCompleted(false);
      setDailyLogMode('add');
      setDailyLogError('');
      setDailyLogDateLocked(false);
    }
  }, [dailyLogModal.isClosing, dailyLogModal.isOpen]);

  useEffect(() => {
    if (!phaseCreationModal.isOpen && !phaseCreationModal.isClosing) {
      setPhaseDraft(createDefaultPhaseDraft());
      setPhaseError('');
    }
  }, [phaseCreationModal.isClosing, phaseCreationModal.isOpen]);

  useEffect(() => {
    if (!cardioModal.isOpen && !cardioModal.isClosing) {
      setCardioDraft(
        getDefaultCardioSessionForType(
          userData?.lastSelectedCardioType,
          cardioTypes
        )
      );
      setEditingCardioId(null);
      setCardioModalMode('add');
    }
  }, [
    cardioModal.isClosing,
    cardioModal.isOpen,
    cardioTypes,
    userData?.lastSelectedCardioType,
  ]);

  useEffect(() => {
    if (
      !cardioFavouriteEditorModal.isOpen &&
      !cardioFavouriteEditorModal.isClosing
    ) {
      setFavouriteDraft(
        getDefaultCardioSessionForType(
          userData?.lastSelectedCardioType,
          cardioTypes
        )
      );
    }
  }, [
    cardioFavouriteEditorModal.isClosing,
    cardioFavouriteEditorModal.isOpen,
    cardioTypes,
    userData?.lastSelectedCardioType,
  ]);

  const activityPresets = useMemo(
    () => ({
      training: userData.activityPresets?.training ?? 'default',
      rest: userData.activityPresets?.rest ?? 'default',
    }),
    [userData.activityPresets]
  );

  const activityMultipliers = useMemo(
    () => ({
      training:
        userData.activityMultipliers?.training ??
        DEFAULT_ACTIVITY_MULTIPLIERS.training,
      rest:
        userData.activityMultipliers?.rest ?? DEFAULT_ACTIVITY_MULTIPLIERS.rest,
    }),
    [userData.activityMultipliers]
  );

  const showFavouritesButton =
    cardioModalMode !== 'edit' && !cardioFavouriteEditorModal.isOpen;

  const showTrainingFavouritesButton =
    editingTrainingSessionId == null && !trainingFavouriteEditorModal.isOpen;

  const activityHubContent = useMemo(() => {
    if (activeActivityHub === 'steps') {
      return (
        <StepsHubScreen
          userData={userData}
          stepEntries={stepEntries}
          stepGoal={userData.stepGoal}
          liveStepData={liveStepData}
          healthConnectStatus={healthConnect.status}
          healthConnectLoading={healthConnect.isLoading}
          onConnectHealth={healthConnect.connect}
          onRefreshSteps={healthConnect.refresh}
          onOpenStepTracker={openStepTracker}
          onOpenCalorieMap={calorieMapModal.open}
          onOpenStepsInfo={stepsInfoModal.open}
          onOpenStepGoalPicker={openStepGoalPicker}
          onOpenActivityCalendar={openActivityCalendar}
        />
      );
    }
    if (activeActivityHub === 'workout') {
      return (
        <WorkoutHubScreen
          userData={userData}
          trainingSessions={trainingSessions}
          trainingTypes={trainingTypes}
          onAddTrainingSession={handleTrainingDayClick}
          onEditTrainingSession={handleEditTrainingSession}
          onRemoveTrainingSession={handleRemoveTrainingSession}
          onOpenTrainingInfo={trainingInfoModal.open}
          onOpenLiveHeartRate={openLiveHeartRate}
          onOpenTrainingFavourites={openTrainingFavouritesFromHub}
          onOpenActivityCalendar={openActivityCalendar}
        />
      );
    }
    if (activeActivityHub === 'cardio') {
      return (
        <CardioHubScreen
          userData={userData}
          cardioSessions={userData.cardioSessions}
          cardioTypes={cardioTypes}
          calculateCardioCalories={calculateCardioSessionCalories}
          onAddCardioSession={openCardioModal}
          onEditCardioSession={handleEditCardioSession}
          onRemoveCardioSession={handleRemoveCardioSession}
          onOpenCardioInfo={cardioInfoModal.open}
          onOpenLiveHeartRate={openLiveHeartRate}
          onOpenCardioFavourites={openCardioFavouritesFromHub}
          onOpenActivityCalendar={openActivityCalendar}
        />
      );
    }
    return null;
  }, [
    activeActivityHub,
    calculateCardioSessionCalories,
    calorieMapModal.open,
    cardioInfoModal.open,
    cardioTypes,
    handleEditCardioSession,
    handleEditTrainingSession,
    handleRemoveCardioSession,
    handleRemoveTrainingSession,
    handleTrainingDayClick,
    healthConnect.connect,
    healthConnect.isLoading,
    healthConnect.refresh,
    healthConnect.status,
    liveStepData,
    openActivityCalendar,
    openCardioFavouritesFromHub,
    openCardioModal,
    openLiveHeartRate,
    openStepGoalPicker,
    openStepTracker,
    openTrainingFavouritesFromHub,
    stepEntries,
    stepsInfoModal.open,
    trainingInfoModal.open,
    trainingSessions,
    trainingTypes,
    userData,
  ]);

  const phaseDetailContent = useMemo(() => {
    if (!selectedPhase) return null;
    return (
      <PhaseDetailScreen
        phase={selectedPhase}
        weightEntries={weightEntries}
        nutritionData={nutritionData}
        onAddLog={openDailyLogModal}
        onEditLog={openEditDailyLogModal}
        onExport={handleExportPhaseCsv}
        onArchive={handleArchivePhase}
        onDelete={handleDeletePhase}
      />
    );
  }, [
    handleArchivePhase,
    handleDeletePhase,
    handleExportPhaseCsv,
    nutritionData,
    openDailyLogModal,
    openEditDailyLogModal,
    selectedPhase,
    weightEntries,
  ]);

  if (!isLoaded) {
    return (
      <div
        className="app-backdrop min-h-screen p-4 md:p-6 flex items-center justify-center"
        style={{
          paddingTop: 'calc(var(--spacing) * 4 + var(--sat))',
          paddingBottom: 'calc(var(--spacing) * 4 + var(--sab))',
          paddingLeft: 'calc(var(--spacing) * 4 + var(--sal))',
          paddingRight: 'calc(var(--spacing) * 4 + var(--sar))',
        }}
      >
        <div className="flex flex-col items-center gap-3 text-muted">
          <div className="h-10 w-10 rounded-full border-2 border-accent-blue border-t-transparent animate-spin" />
          <p className="text-sm">Loading your data…</p>
        </div>
      </div>
    );
  }

  // One entry per screen; the carousel renders them in the user's order.
  const screenContent = {
    [SCREEN_KEYS.LOGBOOK]: (
      <LogbookScreen
        phases={phases}
        weightEntries={weightEntries}
        nutritionData={nutritionData}
        activePhaseId={selectedPhase?.id ?? null}
        detailContent={phaseDetailContent}
        onBack={handleBackToLogbook}
        onCreatePhase={openPhaseCreationModal}
        onPhaseClick={handlePhaseClick}
        onOpenDayLedger={openDayLedgerCalendar}
        onOpenDayDetail={handleOpenDayLedgerDetail}
      />
    ),
    [SCREEN_KEYS.TRACKER]: (
      <TrackerScreen
        nutritionData={nutritionData}
        onAddMealEntry={startMealEntryFlow}
        onAddFoodToMeal={openFoodSearchForMeal}
        onEditFoodEntry={handleEditFoodEntry}
        onDeleteFoodEntry={handleDeleteFoodEntry}
        onDeleteMeal={handleDeleteMeal}
        macroRecommendationSplit={userData.macroRecommendationSplit}
        macroLocks={userData.macroLocks}
        calendarModal={trackerCalendarHandle}
        onOpenCalorieStats={openCalorieStatsTracker}
        selectedDate={trackerSelectedDate}
        onSelectedDateChange={handleSelectTrackerDate}
        calorieTargetLabel={selectedCalorieTargetData.label}
        calorieTargetCalories={selectedCalorieTargetData.targetCalories}
        calorieTargetKey={selectedCalorieTargetData.key}
        calorieTargetOptions={calorieTargetOptions}
        onSelectCalorieTarget={handleCalorieTargetSelect}
        onTargetToleranceKcal={userData.onTargetToleranceKcal}
        onOpenCalorieTargetModal={openCalorieTargetPicker}
        onManageStepRanges={stepRangesModal.open}
        onOpenMacroPicker={openMacroPickerModal}
        isScreenActive={visibleScreen === trackerIndex}
        macroHintSeen={userData.hasSeenMacroHint === true}
        onMacroHintSeen={markMacroHintSeen}
      />
    ),
    [SCREEN_KEYS.HOME]: (
      <HomeScreen
        userData={userData}
        goals={goals}
        selectedGoal={selectedGoal}
        isGoalLocked={isGoalLockedByActivePhase}
        onGoalClick={openGoalModal}
        onOpenGoalInfo={goalInfoModal.open}
        onOpenActivePhase={openActivePhaseFromHome}
        onStartPhase={openLogbookFromHome}
        calorieTarget={selectedCalorieTargetData}
        calorieTargetCalories={selectedCalorieTargetData?.targetCalories}
        onTrainingDayClick={handleTrainingDayClick}
        trainingCalories={trainingCalories}
        trainingSessions={trainingSessions}
        trainingTypes={trainingTypes}
        cardioTypes={cardioTypes}
        onAddCardioClick={openCardioModal}
        cardioSessions={userData.cardioSessions}
        calculateCardioCalories={calculateCardioSessionCalories}
        totalCardioBurn={totalCardioBurn}
        onOpenDailyActivityOverride={openDailyNeatOverrideModal}
        onOpenTodayBreakdown={openTodayCalorieBreakdown}
        onOpenGoalBreakdown={openGoalCalorieBreakdown}
        onOpenCalorieMap={calorieMapModal.open}
        onOpenActivityHub={openActivityHubFromHome}
        heroActionOpeners={heroActionOpeners}
      />
    ),
    [SCREEN_KEYS.ACTIVITY]: (
      <ActivityScreen
        userData={userData}
        activeHub={activeActivityHub}
        onBack={handleBackToActivity}
        hubContent={activityHubContent}
        isLiveStepsTarget={effectiveCalorieTargetType === 'live_steps'}
        liveStepData={liveStepData}
        healthConnectStatus={healthConnect.status}
        healthConnectLoading={healthConnect.isLoading}
        healthConnectError={healthConnect.error}
        onConnectHealth={healthConnect.connect}
        onRefreshSteps={healthConnect.refresh}
        onOpenBreakdown={openCalorieBreakdown}
        onOpenStepTracker={openStepTracker}
        onOpenCalorieMap={calorieMapModal.open}
        onOpenStepsHub={openStepsHub}
        onOpenWorkoutHub={openWorkoutHub}
        onOpenCardioHub={openCardioHub}
        onAddTrainingSession={handleTrainingDayClick}
        onAddCardioSession={openCardioModal}
        onOpenActivitySettings={openActivitySettingsFromActivity}
        onOpenActivityCalendar={openActivityCalendar}
        trainingCalories={trainingCalories}
        trainingSessions={trainingSessions}
        trainingTypes={trainingTypes}
        cardioTypes={cardioTypes}
        cardioSessions={userData.cardioSessions}
        calculateCardioCalories={calculateCardioSessionCalories}
        totalCardioBurn={totalCardioBurn}
      />
    ),
    [SCREEN_KEYS.INSIGHTS]: (
      <InsightsScreen
        userData={userData}
        selectedGoal={selectedGoal}
        weightEntries={weightEntries}
        onOpenWeightTracker={openWeightTracker}
        bodyFatEntries={bodyFatEntries}
        bodyFatTrackingEnabled={userData.bodyFatTrackingEnabled}
        onOpenBodyFatTracker={openBodyFatTracker}
        onOpenBmiInfo={bmiModal.open}
        onOpenFfmiInfo={ffmiModal.open}
        onOpenAdaptiveThermogenesis={adaptiveThermogenesisModal.open}
        onOpenRollingEnergyBalance={rollingEnergyBalanceModal.open}
        onOpenHeartRateTracker={openHeartRateTracker}
      />
    ),
  };

  return (
    <div
      className="app-backdrop min-h-screen p-4 md:p-6"
      style={{
        paddingTop: 'calc(var(--spacing) * 4 + var(--sat))',
        // Extra bottom space clears the floating glass tab bar. The value is
        // derived from ScreenTabs' own geometry so the two cannot drift apart.
        paddingBottom: `calc(${SCREEN_TABS_BOTTOM_CLEARANCE_PX}px + var(--sab))`,
        paddingLeft: 'calc(var(--spacing) * 4 + var(--sal))',
        paddingRight: 'calc(var(--spacing) * 4 + var(--sar))',
      }}
    >
      {/* Status bar vignette overlay */}
      <div
        className={`status-bar-vignette ${isAnyModalOpen ? 'hidden' : ''}`}
        aria-hidden="true"
      />

      <AnimatePresence>
        {showExitHint && !isAnyModalOpen ? (
          <motion.div
            key="exit-hint"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
            className="fixed inset-x-0 z-1300 flex justify-center pointer-events-none"
            style={{
              bottom: `calc(var(--sab) + ${SCREEN_TABS_BOTTOM_CLEARANCE_PX}px)`,
            }}
            role="status"
            aria-live="polite"
          >
            <div className="rounded-full border border-border bg-surface/95 px-4 py-2 text-sm text-foreground shadow-xl backdrop-blur-xs">
              Swipe or tap again to exit
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Floating live in-app notification banner (portaled above modals) */}
      <InAppNotificationBanner onAction={handleNotificationAction} />

      {/* Floating Undo banner after an independent goal switch */}
      <GoalSwitchUndoBanner
        undoState={activeGoalSwitchUndo}
        goals={goals}
        onUndo={handleUndoGoalSwitch}
        onDismiss={dismissGoalSwitchUndo}
      />

      {/* Floating bottom-centre toast for food logging feedback */}
      <ToastHost />

      {/* Bottom glass tab bar — always visible, below modal z-lanes */}
      <ScreenTabs
        tabs={screenTabs}
        activeScreen={visibleScreen}
        onSelect={handleTabSelect}
        loop={loopScreens}
      />

      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top header zone: greeting + per-screen glanceable stat + swipe dots */}
        <AppHeader
          activeScreen={visibleScreen}
          activeScreenKey={screenOrder[visibleScreen]}
          screenCount={screenTabs.length}
          loopScreens={loopScreens}
          nutritionData={nutritionData}
          trackerSelectedDate={trackerSelectedDate}
          calorieTargetCalories={trackerDayCalorieTarget}
          onTargetToleranceKcal={userData.onTargetToleranceKcal}
          phases={phases}
          weightEntries={weightEntries}
          todaySnapshot={todaySnapshot}
          todayTrackedSteps={todayTrackedSteps}
          showSwipeHint={!hasSeenSwipeHint && !isAnyModalOpen}
          onDismissSwipeHint={markSwipeHintSeen}
          onOpenNotifications={openNotificationsModal}
          onOpenSettings={openSettingsModal}
          onOpenLiveHeartRate={openLiveHeartRate}
        />

        <div className="relative">
          <div
            ref={viewportRef}
            className="relative -mx-4 md:-mx-6 overflow-hidden touch-pan-y cursor-grab active:cursor-grabbing"
            {...handlers}
          >
            {/* Edge tap guards (invisible): the peek slivers belong to the
                swipe gesture, not to taps on the hidden neighbour screens.
                They are children of the viewport, so drags still bubble up to
                the carousel handlers. Width matches SCREEN_EDGE_PEEK_PX. */}
            <div
              aria-hidden="true"
              className="absolute inset-y-0 left-0 z-10 w-4"
            />
            <div
              aria-hidden="true"
              className="absolute inset-y-0 right-0 z-10 w-4"
            />
            {/* Pure layout row: each slide positions itself with its own wrapped
                transform (written imperatively by useSwipeableScreens), so the
                row is never transformed and its height still tracks the tallest
                screen while the carousel loops in both directions. `items-start`
                keeps each slide at its own height instead of stretching sibling
                slides (and their peek masks) whenever the active screen grows. */}
            <div className="flex items-start w-full">
              {screenOrder.map((screenKey, index) => (
                <div
                  key={screenKey}
                  {...getSlideProps(index)}
                  className="carousel-slide shrink-0 px-2 sm:px-4 md:px-6"
                >
                  {screenContent[screenKey]}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {(calorieBreakdownModal.isOpen || calorieBreakdownModal.isClosing) && (
        <Suspense fallback={null}>
          <CalorieBreakdownModal
            isOpen={calorieBreakdownModal.isOpen}
            isClosing={calorieBreakdownModal.isClosing}
            stepRange={selectedBreakdownRequest?.steps ?? null}
            selectedDay={
              isHistoricalBreakdownRequest
                ? historicalBreakdownIsTrainingDay
                  ? 'training'
                  : 'rest'
                : selectedDay
            }
            selectedGoal={
              isHistoricalBreakdownRequest
                ? historicalSnapshotGoal
                : selectedGoal
            }
            goals={goals}
            breakdown={selectedRangeData?.breakdown ?? null}
            targetCalories={selectedRangeData?.targetCalories ?? null}
            difference={selectedRangeData?.difference ?? null}
            dateKey={breakdownRequestDateKey}
            stepMetrics={selectedBreakdownRequest?.stepMetrics}
            tefContext={selectedBreakdownRequest?.tefContext}
            adaptiveThermogenesisContext={
              selectedBreakdownRequest?.adaptiveThermogenesisContext
            }
            customTdeeModifierContext={
              selectedBreakdownRequest?.customTdeeModifierContext ??
              defaultCustomTdeeModifierContext
            }
            stepSource={selectedBreakdownRequest?.stepSource ?? null}
            stepSourceLabel={selectedBreakdownRequest?.stepSourceLabel ?? null}
            isToday={Boolean(selectedBreakdownRequest?.isToday)}
            onOpenBmrInfo={bmrModal.open}
            onOpenNeatInfo={neatInfoModal.open}
            onOpenStepsInfo={stepsInfoModal.open}
            onOpenTrainingInfo={trainingInfoModal.open}
            onOpenCardioInfo={cardioInfoModal.open}
            onOpenTefInfo={tefInfoModal.open}
            onOpenAdaptiveThermogenesisInfo={
              adaptiveThermogenesisInfoModal.open
            }
            onOpenCustomTdeeModifierInfo={customTdeeModifierInfoModal.open}
            onOpenEpocInfo={epocInfoModal.open}
            onOpenGoalModal={handleOpenGoalModalFromBreakdown}
            onClose={closeCalorieBreakdown}
          />
        </Suspense>
      )}

      <GoalModal
        isOpen={goalModal.isOpen}
        isClosing={goalModal.isClosing}
        goals={goals}
        tempSelectedGoal={tempSelectedGoal}
        currentGoal={selectedGoal}
        goalDurationDays={goalDurationDays}
        tdee={selectedCalorieTargetData?.tdee ?? null}
        onSelect={setTempSelectedGoal}
        onCancel={goalModal.requestClose}
        onSave={handleGoalSave}
        onOpenInfo={goalInfoModal.open}
        onOpenBreakdown={handleOpenBreakdownFromGoalModal}
      />

      <BmrInfoModal
        isOpen={bmrModal.isOpen}
        isClosing={bmrModal.isClosing}
        userData={userData}
        bmr={bmr}
        onClose={bmrModal.requestClose}
      />

      <TefInfoModal
        isOpen={tefInfoModal.isOpen}
        isClosing={tefInfoModal.isClosing}
        onClose={tefInfoModal.requestClose}
      />

      <AdaptiveThermogenesisInfoModal
        isOpen={adaptiveThermogenesisInfoModal.isOpen}
        isClosing={adaptiveThermogenesisInfoModal.isClosing}
        onClose={adaptiveThermogenesisInfoModal.requestClose}
      />

      <RollingEnergyBalanceInfoModal
        isOpen={rollingEnergyBalanceInfoModal.isOpen}
        isClosing={rollingEnergyBalanceInfoModal.isClosing}
        onClose={rollingEnergyBalanceInfoModal.requestClose}
      />

      {(adaptiveThermogenesisModal.isOpen ||
        adaptiveThermogenesisModal.isClosing) && (
        <Suspense fallback={null}>
          <AdaptiveThermogenesisModal
            isOpen={adaptiveThermogenesisModal.isOpen}
            isClosing={adaptiveThermogenesisModal.isClosing}
            onClose={adaptiveThermogenesisModal.requestClose}
            onOpenInfo={adaptiveThermogenesisInfoModal.open}
            onOpenRollingBalance={handleOpenRollingBalanceFromThermogenesis}
          />
        </Suspense>
      )}
      {(rollingEnergyBalanceModal.isOpen ||
        rollingEnergyBalanceModal.isClosing) && (
        <Suspense fallback={null}>
          <RollingEnergyBalanceModal
            isOpen={rollingEnergyBalanceModal.isOpen}
            isClosing={rollingEnergyBalanceModal.isClosing}
            onClose={rollingEnergyBalanceModal.requestClose}
            onOpenInfo={rollingEnergyBalanceInfoModal.open}
            analysisContext={energyAnalysisContext}
            onDismissAnalysisContext={dismissEnergyAnalysisContext}
            onOpenThermogenesis={handleOpenThermogenesisFromRollingBalance}
            onOpenWeightTracker={handleOpenWeightTrackerFromRollingBalance}
          />
        </Suspense>
      )}
      <EpocInfoModal
        isOpen={epocInfoModal.isOpen}
        isClosing={epocInfoModal.isClosing}
        onClose={epocInfoModal.requestClose}
      />

      <CustomTdeeModifierInfoModal
        isOpen={customTdeeModifierInfoModal.isOpen}
        isClosing={customTdeeModifierInfoModal.isClosing}
        onClose={customTdeeModifierInfoModal.requestClose}
      />

      <NeatInfoModal
        isOpen={neatInfoModal.isOpen}
        isClosing={neatInfoModal.isClosing}
        onClose={neatInfoModal.requestClose}
      />

      <StepsInfoModal
        isOpen={stepsInfoModal.isOpen}
        isClosing={stepsInfoModal.isClosing}
        onClose={stepsInfoModal.requestClose}
      />

      <TrainingInfoModal
        isOpen={trainingInfoModal.isOpen}
        isClosing={trainingInfoModal.isClosing}
        onClose={trainingInfoModal.requestClose}
      />

      <CardioInfoModal
        isOpen={cardioInfoModal.isOpen}
        isClosing={cardioInfoModal.isClosing}
        onClose={cardioInfoModal.requestClose}
      />

      <GoalInfoModal
        isOpen={goalInfoModal.isOpen}
        isClosing={goalInfoModal.isClosing}
        onClose={goalInfoModal.requestClose}
      />

      <BmiInfoModal
        isOpen={bmiModal.isOpen}
        isClosing={bmiModal.isClosing}
        userData={userData}
        onClose={bmiModal.requestClose}
      />

      <FfmiInfoModal
        isOpen={ffmiModal.isOpen}
        isClosing={ffmiModal.isClosing}
        userData={userData}
        onClose={ffmiModal.requestClose}
      />

      <AgePickerModal
        isOpen={ageModal.isOpen}
        isClosing={ageModal.isClosing}
        value={tempAge}
        onChange={setTempAge}
        onCancel={ageModal.requestClose}
        onSave={handleAgeSave}
      />

      <HeightPickerModal
        isOpen={heightModal.isOpen}
        isClosing={heightModal.isClosing}
        value={tempHeight}
        onChange={setTempHeight}
        onCancel={heightModal.requestClose}
        onSave={handleHeightSave}
      />

      {(weightTrackerModal.isOpen || weightTrackerModal.isClosing) && (
        <Suspense fallback={null}>
          <WeightTrackerModal
            isOpen={weightTrackerModal.isOpen}
            isClosing={weightTrackerModal.isClosing}
            entries={weightEntries}
            latestWeight={userData.weight}
            selectedGoal={selectedGoal}
            onClose={closeWeightTracker}
            onAddEntry={openAddWeightEntryModal}
            onEditEntry={handleWeightEntryFromListEdit}
            onOpenHistory={openWeightHistory}
            canSwitchToBodyFat={userData.bodyFatTrackingEnabled}
            onSwitchToBodyFat={handleSwitchToBodyFat}
            fadeIn={trackerFadeIn.weight}
          />
        </Suspense>
      )}

      {userData.bodyFatTrackingEnabled &&
        (bodyFatTrackerModal.isOpen || bodyFatTrackerModal.isClosing) && (
          <Suspense fallback={null}>
            <BodyFatTrackerModal
              isOpen={bodyFatTrackerModal.isOpen}
              isClosing={bodyFatTrackerModal.isClosing}
              entries={bodyFatEntries}
              latestBodyFat={latestBodyFatEntry?.bodyFat}
              selectedGoal={selectedGoal}
              onClose={closeBodyFatTracker}
              onAddEntry={openAddBodyFatEntryModal}
              onEditEntry={handleBodyFatEntryFromListEdit}
              onOpenHistory={openBodyFatHistory}
              onSwitchToWeight={handleSwitchToWeight}
              fadeIn={trackerFadeIn.bodyFat}
            />
          </Suspense>
        )}

      {(calorieMapModal.isOpen || calorieMapModal.isClosing) && (
        <Suspense fallback={null}>
          <CalorieMapModal
            isOpen={calorieMapModal.isOpen}
            isClosing={calorieMapModal.isClosing}
            onClose={calorieMapModal.requestClose}
            stepRanges={userData.stepRanges}
            selectedGoal={selectedGoal}
            selectedDay={selectedDay}
            goals={goals}
            activeStepRange={
              effectiveCalorieTargetType === 'step_range'
                ? effectiveTrackerStepRange
                : null
            }
            isLiveStepsTarget={effectiveCalorieTargetType === 'live_steps'}
            quickEstimateTefContext={quickEstimateTefContext}
            adaptiveThermogenesisMode={defaultAdaptiveThermogenesisMode}
            onOpenCalorieTargetModal={openCalorieTargetPicker}
            onManageStepRanges={stepRangesModal.open}
            onOpenBreakdown={openCalorieBreakdown}
            rangeDetailsBySteps={stepRangeDetailsBySteps}
            isSelectedRange={isSelectedRange}
            liveStepData={liveStepData}
            healthConnectStatus={healthConnect.status}
            healthConnectLoading={healthConnect.isLoading}
            healthConnectError={healthConnect.error}
            onConnectHealth={healthConnect.connect}
            onRefreshSteps={healthConnect.refresh}
            onOpenStepTracker={openStepTracker}
          />
        </Suspense>
      )}

      {(stepTrackerModal.isOpen || stepTrackerModal.isClosing) && (
        <Suspense fallback={null}>
          <StepTrackerModal
            isOpen={stepTrackerModal.isOpen}
            isClosing={stepTrackerModal.isClosing}
            entries={stepEntries}
            todaySteps={healthConnect.steps}
            todayDistanceMeters={healthConnect.distanceMeters}
            todayFlightsClimbed={healthConnect.flightsClimbed}
            stepGoal={stepGoal}
            onClose={stepTrackerModal.requestClose}
            onSetGoal={openStepGoalPicker}
            onOpenStepsInfo={stepsInfoModal.open}
          />
        </Suspense>
      )}

      <StepGoalPickerModal
        isOpen={stepGoalPickerModal.isOpen}
        isClosing={stepGoalPickerModal.isClosing}
        value={stepGoal}
        onCancel={stepGoalPickerModal.requestClose}
        onSave={handleStepGoalSave}
      />

      <NumericValuePickerModal
        isOpen={stepLengthPickerModal.isOpen}
        isClosing={stepLengthPickerModal.isClosing}
        title="Step length"
        value={units.stepLength.toPicker(
          userData.customStepLengthCm ??
            estimateAutoStepLengthCm({
              height: userData.height,
              gender: userData.gender,
              stepPace: userData.stepPace,
            })
        )}
        min={units.stepLength.pickerRange.min}
        max={units.stepLength.pickerRange.max}
        step={units.stepLength.pickerStep}
        unitLabel={units.stepLength.unit}
        onCancel={stepLengthPickerModal.requestClose}
        onSave={(picked) => {
          const nextCm = units.stepLength.fromPicker(
            picked,
            userData.customStepLengthCm
          );
          handleUserDataChange('customStepLengthCm', nextCm);
          stepLengthPickerModal.requestClose();
        }}
      />

      {(macroPickerModal.isOpen || macroPickerModal.isClosing) && (
        <Suspense fallback={null}>
          <MacroPickerModal
            isOpen={macroPickerModal.isOpen}
            isClosing={macroPickerModal.isClosing}
            value={tempMacroRecommendationSplit}
            onChange={handleMacroPickerChange}
            macroLocks={tempMacroLocks}
            onLocksChange={handleMacroLocksChange}
            targetCalories={selectedCalorieTargetData.targetCalories ?? 2500}
            userData={userData}
            targetLabel={selectedCalorieTargetData.label}
            onOpenCalorieTargetModal={openCalorieTargetPicker}
            onToggleSmartTefLiveTargetMode={handleToggleSmartTefLiveTargetMode}
            onCancel={macroPickerModal.requestClose}
            onSave={handleMacroPickerSave}
          />
        </Suspense>
      )}

      <CalorieTargetModal
        isOpen={calorieTargetModal.isOpen}
        isClosing={calorieTargetModal.isClosing}
        onClose={calorieTargetModal.requestClose}
        options={calorieTargetOptions}
        selectedKey={selectedCalorieTargetData.key}
        onSelect={handleCalorieTargetSelect}
        selectedGoal={selectedGoal}
        selectedDay={selectedDay}
        goals={goals}
        onTargetToleranceKcal={userData.onTargetToleranceKcal}
        onManageStepRanges={handleOpenStepRangesFromCalorieTarget}
        injectStepsToTdee={Boolean(userData.injectCalorieTargetStepsToTdee)}
        onInjectStepsToTdeeChange={(next) =>
          handleUserDataChange('injectCalorieTargetStepsToTdee', Boolean(next))
        }
      />

      <TimePickerModal
        isOpen={timePickerModal.isOpen}
        isClosing={timePickerModal.isClosing}
        title={timePickerTitle}
        value={tempTimePickerValue}
        onCancel={handleTimePickerCancel}
        onSave={handleTimePickerSave}
      />

      <EpocWindowPickerModal
        isOpen={epocWindowPickerModal.isOpen}
        isClosing={epocWindowPickerModal.isClosing}
        title="Carryover Window"
        value={tempEpocWindowValue}
        min={1}
        max={24}
        unitLabel="Hours"
        onCancel={handleEpocWindowCancel}
        onSave={handleEpocWindowSave}
      />

      <CustomTdeeModifierPickerModal
        isOpen={customTdeeModifierPickerModal.isOpen}
        isClosing={customTdeeModifierPickerModal.isClosing}
        title="Custom TDEE Modifier"
        value={tempCustomTdeeModifierPercent}
        min={MIN_CUSTOM_TDEE_MODIFIER_PERCENT}
        max={MAX_CUSTOM_TDEE_MODIFIER_PERCENT}
        unitLabel="Percent (%)"
        onCancel={handleCustomTdeeModifierCancel}
        onSave={handleCustomTdeeModifierSave}
      />

      <EnergyPickerModal
        isOpen={
          foodNutrientPickerModal.isOpen &&
          Boolean(foodNutrientPickerConfig?.isEnergy)
        }
        isClosing={foodNutrientPickerModal.isClosing}
        value={foodNutrientPickerConfig?.value ?? 0}
        onCancel={handleFoodNutrientPickerCancel}
        onSave={handleFoodNutrientPickerSave}
      />

      <NumericValuePickerModal
        isOpen={
          foodNutrientPickerModal.isOpen && !foodNutrientPickerConfig?.isEnergy
        }
        isClosing={foodNutrientPickerModal.isClosing}
        title={foodNutrientPickerConfig?.title ?? 'Select Value'}
        value={foodNutrientPickerConfig?.value ?? 0}
        min={foodNutrientPickerConfig?.min ?? 0}
        max={foodNutrientPickerConfig?.max ?? 100}
        step={foodNutrientPickerConfig?.step ?? 1}
        unitLabel={foodNutrientPickerConfig?.unitLabel ?? ''}
        onCancel={handleFoodNutrientPickerCancel}
        onSave={handleFoodNutrientPickerSave}
      />

      <WeightEntryModal
        isOpen={weightEntryModal.isOpen}
        isClosing={weightEntryModal.isClosing}
        mode={weightEntryMode}
        date={weightEntryDraft.date}
        weight={weightEntryDraft.weight}
        canDelete={weightEntries.length > 1}
        isDateLocked={isWeightDateLocked}
        markedDates={weightMarkedDates}
        error={weightEntryError}
        onDateChange={handleWeightEntryDateChange}
        onWeightChange={handleWeightEntryWeightChange}
        onCancel={weightEntryModal.requestClose}
        onSave={handleWeightEntrySave}
        onDelete={
          weightEntryMode === 'edit' ? handleWeightEntryDelete : undefined
        }
      />

      {userData.bodyFatTrackingEnabled && (
        <BodyFatEntryModal
          isOpen={bodyFatEntryModal.isOpen}
          isClosing={bodyFatEntryModal.isClosing}
          mode={bodyFatEntryMode}
          date={bodyFatEntryDraft.date}
          bodyFat={bodyFatEntryDraft.bodyFat}
          canDelete={bodyFatEntries.length > 1}
          isDateLocked={isBodyFatDateLocked}
          markedDates={bodyFatMarkedDates}
          error={bodyFatEntryError}
          onDateChange={handleBodyFatEntryDateChange}
          onBodyFatChange={handleBodyFatEntryBodyFatChange}
          onCancel={bodyFatEntryModal.requestClose}
          onSave={handleBodyFatEntrySave}
          onDelete={
            bodyFatEntryMode === 'edit' ? handleBodyFatEntryDelete : undefined
          }
        />
      )}

      {(notificationsModal.isOpen || notificationsModal.isClosing) && (
        <Suspense fallback={null}>
          <NotificationsModal
            isOpen={notificationsModal.isOpen}
            isClosing={notificationsModal.isClosing}
            userData={userData}
            onClose={notificationsModal.requestClose}
            onFieldChange={handleUserDataChange}
            onOpenNotificationSettings={openNotificationSettingsFromInbox}
            onNotificationAction={handleNotificationAction}
          />
        </Suspense>
      )}

      {(settingsModal.isOpen || settingsModal.isClosing) && (
        <Suspense fallback={null}>
          <SettingsModal
            isOpen={settingsModal.isOpen}
            isClosing={settingsModal.isClosing}
            activePage={settingsPage}
            onNavigate={setSettingsPage}
            userData={userData}
            weightEntries={weightEntries}
            bodyFatEntries={bodyFatEntries}
            bodyFatTrackingEnabled={userData.bodyFatTrackingEnabled}
            calorieTargetCalories={selectedCalorieTargetData?.targetCalories}
            calorieTargetLabel={selectedCalorieTargetData?.label}
            isGoalLocked={isGoalLockedByActivePhase}
            bmr={bmr}
            stepSync={healthConnect}
            devToolsEnabled={DEV_TOOLS_ENABLED}
            devActions={
              DEV_TOOLS_ENABLED
                ? {
                    goToScreen: (screenKey) => {
                      const targetIndex = screenOrder.indexOf(screenKey);
                      if (targetIndex < 0) return;
                      setSettingsPage(SETTINGS_HOME_PAGE);
                      settingsModal.requestClose();
                      goToScreen(targetIndex);
                    },
                    setSelectedDate: (dateKey) => {
                      const normalized = normalizeDateKey(dateKey);
                      if (!normalized) return;
                      setSettingsPage(SETTINGS_HOME_PAGE);
                      settingsModal.requestClose();
                      setTrackerSelectedDate(normalized);
                      goToScreen(trackerIndex);
                    },
                    modalOpeners: {
                      weightTracker: openWeightTracker,
                      bodyFatTracker: openBodyFatTracker,
                      stepTracker: openStepTracker,
                      goal: openGoalModal,
                      macroPicker: openMacroPickerModal,
                      heartRateTracker: openHeartRateTracker,
                      phaseCreation: openPhaseCreationModal,
                      notifications: openNotificationsModal,
                      calendar: openTrackerCalendar,
                      mealEntryFlow: startMealEntryFlow,
                      dailyNeatOverride: openDailyNeatOverrideModal,
                      adaptiveThermogenesis: adaptiveThermogenesisModal.open,
                      rollingEnergyBalance: rollingEnergyBalanceModal.open,
                    },
                  }
                : null
            }
            actions={{
              onFieldChange: handleUserDataChange,
              openers: {
                agePicker: openAgeModal,
                heightPicker: openHeightModal,
                manageWeight: openWeightTracker,
                manageBodyFat: openBodyFatTracker,
                dailyActivity: openDailyActivityEditor,
                epocWindowPicker: openEpocWindowPickerModal,
                customTdeeModifierPicker: openCustomTdeeModifierPickerModal,
                stepGoalPicker: openStepGoalPicker,
                stepLengthPicker: stepLengthPickerModal.open,
                stepRanges: stepRangesModal.open,
                goalPicker: openGoalModal,
                calorieTargetPicker: openCalorieTargetPicker,
                macroPicker: openMacroPickerModal,
                clearCachedFoods: handleClearCachedFoods,
                importData: handleImportData,
                notificationTimePicker: openNotificationTimePicker,
                ...heartRateSettingsOpeners,
              },
              info: {
                bmr: bmrModal.open,
                goal: goalInfoModal.open,
                neat: neatInfoModal.open,
                tef: tefInfoModal.open,
                adaptiveThermogenesis: adaptiveThermogenesisInfoModal.open,
                epoc: epocInfoModal.open,
                customTdeeModifier: customTdeeModifierInfoModal.open,
              },
              lifecycle: {
                cancel: settingsModal.requestClose,
              },
              navigation: {
                activePage: settingsPage,
                navigate: setSettingsPage,
                back: handleSettingsBack,
              },
            }}
          />
        </Suspense>
      )}

      {(heartRateTrackerModal.isOpen || heartRateTrackerModal.isClosing) && (
        <Suspense fallback={null}>
          <HeartRateTrackerModal
            isOpen={heartRateTrackerModal.isOpen}
            isClosing={heartRateTrackerModal.isClosing}
            onClose={heartRateTrackerModal.requestClose}
            onAddReading={openRestingHeartRateEntry}
            onEditReading={editRestingHeartRateEntry}
            onOpenHistory={openHeartRateHistory}
            onOpenZonesInfo={heartRateZonesInfoModal.open}
          />
        </Suspense>
      )}

      {(restingHeartRateEntryModal.isOpen ||
        restingHeartRateEntryModal.isClosing) && (
        <RestingHeartRateEntryModal
          key={restingHeartRateEntry.version}
          isOpen={restingHeartRateEntryModal.isOpen}
          isClosing={restingHeartRateEntryModal.isClosing}
          mode={restingHeartRateEntry.mode}
          date={restingHeartRateEntry.date}
          bpm={restingHeartRateEntry.bpm}
          entries={userData.heartRateEntries}
          markedDates={heartRateMarkedDates}
          error={restingHeartRateEntry.error}
          onDateChange={handleRestingHeartRateDateChange}
          onBpmChange={handleRestingHeartRateBpmChange}
          onCancel={restingHeartRateEntryModal.requestClose}
          onSave={handleRestingHeartRateSave}
          onDelete={
            restingHeartRateEntry.mode === 'edit'
              ? handleRestingHeartRateDelete
              : undefined
          }
        />
      )}

      <HeartRateZonesInfoModal
        isOpen={heartRateZonesInfoModal.isOpen}
        isClosing={heartRateZonesInfoModal.isClosing}
        onClose={heartRateZonesInfoModal.requestClose}
      />

      <HeartRatePickerModal
        isOpen={maxHeartRatePickerModal.isOpen}
        isClosing={maxHeartRatePickerModal.isClosing}
        title="Max heart rate"
        value={userData.maxHeartRateCustom ?? heartRateProfile?.maxHr ?? ''}
        min={MAX_HEART_RATE_MIN_BPM}
        max={MAX_HEART_RATE_MAX_BPM}
        defaultValue={heartRateProfile?.predictedMaxHr ?? 190}
        helperText="Only set this from a lab test or a hard all-out effort."
        onCancel={maxHeartRatePickerModal.requestClose}
        onSave={(bpm) => {
          handleUserDataChange('maxHeartRateCustom', bpm);
          maxHeartRatePickerModal.requestClose();
        }}
      />

      <NumericValuePickerModal
        isOpen={vo2MaxPickerModal.isOpen}
        isClosing={vo2MaxPickerModal.isClosing}
        title="VO2 max"
        value={userData.vo2MaxCustom ?? heartRateProfile?.vo2Max ?? 40}
        min={VO2_MAX_MIN}
        max={VO2_MAX_MAX}
        step={0.5}
        unitLabel="mL/kg/min"
        onCancel={vo2MaxPickerModal.requestClose}
        onSave={(value) => {
          handleUserDataChange('vo2MaxCustom', value);
          vo2MaxPickerModal.requestClose();
        }}
      />

      {(heartRateSensorPairingModal.isOpen ||
        heartRateSensorPairingModal.isClosing) && (
        <Suspense fallback={null}>
          <HeartRateSensorPairingModal
            isOpen={heartRateSensorPairingModal.isOpen}
            isClosing={heartRateSensorPairingModal.isClosing}
            pairedSensor={userData.heartRateSensor ?? null}
            onPaired={(sensor) => {
              handleUserDataChange('heartRateSensor', sensor);
              heartRateSensorPairingModal.requestClose();
            }}
            onForget={() => handleUserDataChange('heartRateSensor', null)}
            onClose={heartRateSensorPairingModal.requestClose}
          />
        </Suspense>
      )}

      {(liveHeartRateModal.isOpen || liveHeartRateModal.isClosing) && (
        <Suspense fallback={null}>
          <LiveHeartRateSessionModal
            isOpen={liveHeartRateModal.isOpen}
            isClosing={liveHeartRateModal.isClosing}
            kind={liveRecordingKind}
            onClose={liveHeartRateModal.requestClose}
            onFinish={handleLiveRecordingFinish}
            onOpenPairing={heartRateSensorPairingModal.open}
          />
        </Suspense>
      )}

      {(dailyNeatOverrideModal.isOpen || dailyNeatOverrideModal.isClosing) && (
        <DailyNeatOverrideModal
          key={dailyNeatOverrideVersion}
          isOpen={dailyNeatOverrideModal.isOpen}
          isClosing={dailyNeatOverrideModal.isClosing}
          dayType={selectedDay}
          globalMultiplier={activityMultipliers[selectedDay]}
          currentPresetKey={todayNeatOverride?.presetKey ?? null}
          heartRateAdvice={neatHeartRateAdvice}
          onApply={handleDailyNeatOverrideApply}
          onClear={handleDailyNeatOverrideClear}
          onClose={closeDailyNeatOverrideModal}
        />
      )}

      <DailyActivityEditorModal
        isOpen={dailyActivityEditorModal.isOpen}
        isClosing={dailyActivityEditorModal.isClosing}
        dayType={activityEditorDay}
        currentPreset={
          activityEditorDay ? activityPresets[activityEditorDay] : 'default'
        }
        currentMultiplier={
          activityEditorDay ? activityMultipliers[activityEditorDay] : undefined
        }
        onSelectPreset={handleDailyActivityPresetSelect}
        onSelectCustom={handleDailyActivityCustomSelect}
        onClose={closeDailyActivityEditor}
      />

      <DailyActivityCustomModal
        isOpen={dailyActivityCustomModal.isOpen}
        isClosing={dailyActivityCustomModal.isClosing}
        dayType={activityEditorDay}
        value={customActivityPercent}
        onCancel={handleCustomActivityCancel}
        onSave={handleCustomActivitySave}
      />

      <StepRangesModal
        isOpen={stepRangesModal.isOpen}
        isClosing={stepRangesModal.isClosing}
        stepRanges={userData.stepRanges}
        activeStepRange={
          effectiveCalorieTargetType === 'step_range'
            ? effectiveTrackerStepRange
            : null
        }
        onSelectActiveRange={handleSelectActiveStepRange}
        onOpenCalorieTargetModal={handleOpenCalorieTargetFromStepRanges}
        onAddRange={addStepRange}
        onRemoveRange={removeStepRange}
        onReplaceRanges={setStepRanges}
        onClose={stepRangesModal.requestClose}
      />

      {(trainingModal.isOpen || trainingModal.isClosing) && (
        <Suspense fallback={null}>
          <TrainingModal
            isOpen={trainingModal.isOpen}
            isClosing={trainingModal.isClosing}
            mode={trainingModalMode}
            trainingTypes={trainingTypes}
            session={trainingDraft}
            onChange={handleTrainingDraftChange}
            onAddCustomTrainingType={handleAddCustomTrainingType}
            onDeleteCustomTrainingType={handleDeleteCustomTrainingType}
            onDurationClick={() =>
              openDurationPicker(trainingDraft?.durationHours, (nextHours) =>
                setTrainingDraft((prev) => ({
                  ...prev,
                  durationHours: nextHours,
                }))
              )
            }
            onStartTimePickerClick={openTrainingStartTimePicker}
            onOpenFavourites={handleOpenTrainingFavourites}
            onOpenInfo={trainingInfoModal.open}
            showFavouritesButton={showTrainingFavouritesButton}
            isEditing={editingTrainingSessionId != null}
            userWeight={userData.weight}
            userAge={userData.age}
            userGender={userData.gender}
            onCancel={trainingModal.requestClose}
            onSave={handleTrainingSave}
          />
        </Suspense>
      )}

      <DurationPickerModal
        isOpen={durationPickerModal.isOpen}
        isClosing={durationPickerModal.isClosing}
        mode="hours"
        title={durationPickerTitle}
        initialDuration={durationPickerValue}
        onCancel={handleDurationPickerCancel}
        onSave={handleDurationPickerSave}
      />

      {(cardioModal.isOpen || cardioModal.isClosing) && (
        <Suspense fallback={null}>
          <CardioModal
            isOpen={cardioModal.isOpen}
            isClosing={cardioModal.isClosing}
            cardioTypes={cardioTypes}
            customCardioTypes={customCardioTypes}
            onAddCustomCardioType={addCustomCardioType}
            onDeleteCustomCardioType={removeCustomCardioType}
            session={cardioDraft}
            onChange={handleCardioDraftChange}
            onCancel={cardioModal.requestClose}
            onSave={handleCardioSave}
            userWeight={userData.weight}
            userAge={userData.age}
            userGender={userData.gender}
            onOpenFavourites={handleOpenCardioFavourites}
            onOpenInfo={cardioInfoModal.open}
            onStartTimePickerClick={openCardioStartTimePicker}
            showFavouritesButton={showFavouritesButton}
            isEditing={cardioModalMode === 'edit'}
          />
        </Suspense>
      )}

      <CardioFavouritesModal
        isOpen={cardioFavouritesModal.isOpen}
        isClosing={cardioFavouritesModal.isClosing}
        favourites={cardioFavourites}
        cardioTypes={cardioTypes}
        currentSession={cardioDraft}
        onSelectFavourite={handleApplyFavourite}
        onCreateFavourite={handleCreateFavourite}
        onDeleteFavourite={handleRemoveFavourite}
        onClose={cardioFavouritesModal.requestClose}
        calculateCardioCalories={calculateCardioSessionCalories}
      />

      {(cardioFavouriteEditorModal.isOpen ||
        cardioFavouriteEditorModal.isClosing) && (
        <Suspense fallback={null}>
          <CardioModal
            isOpen={cardioFavouriteEditorModal.isOpen}
            isClosing={cardioFavouriteEditorModal.isClosing}
            cardioTypes={cardioTypes}
            customCardioTypes={customCardioTypes}
            onAddCustomCardioType={addCustomCardioType}
            onDeleteCustomCardioType={removeCustomCardioType}
            session={favouriteDraft}
            onChange={handleFavouriteDraftChange}
            onCancel={cardioFavouriteEditorModal.requestClose}
            onSave={handleFavouriteSave}
            userWeight={userData.weight}
            userAge={userData.age}
            userGender={userData.gender}
            onStartTimePickerClick={openFavouriteCardioStartTimePicker}
            onOpenInfo={cardioInfoModal.open}
            showFavouritesButton={false}
            mode="favourite"
            isEditing={false}
          />
        </Suspense>
      )}

      <TrainingFavouritesModal
        isOpen={trainingFavouritesModal.isOpen}
        isClosing={trainingFavouritesModal.isClosing}
        favourites={trainingFavourites}
        trainingTypes={trainingTypes}
        currentSession={trainingDraft}
        onSelectFavourite={handleApplyTrainingFavourite}
        onCreateFavourite={handleCreateTrainingFavourite}
        onDeleteFavourite={handleRemoveTrainingFavourite}
        onClose={trainingFavouritesModal.requestClose}
        calculateTrainingCalories={calculateTrainingSessionCalories}
      />

      {(trainingFavouriteEditorModal.isOpen ||
        trainingFavouriteEditorModal.isClosing) && (
        <Suspense fallback={null}>
          <TrainingModal
            isOpen={trainingFavouriteEditorModal.isOpen}
            isClosing={trainingFavouriteEditorModal.isClosing}
            mode="favourite"
            trainingTypes={trainingTypes}
            session={trainingFavouriteDraft}
            onChange={handleTrainingFavouriteDraftChange}
            onAddCustomTrainingType={handleAddCustomTrainingType}
            onDeleteCustomTrainingType={handleDeleteCustomTrainingType}
            onDurationClick={() =>
              openDurationPicker(
                trainingFavouriteDraft?.durationHours,
                (nextHours) =>
                  setTrainingFavouriteDraft((prev) => ({
                    ...prev,
                    durationHours: nextHours,
                  }))
              )
            }
            onStartTimePickerClick={openFavouriteTrainingStartTimePicker}
            onOpenInfo={trainingInfoModal.open}
            showFavouritesButton={false}
            isEditing={false}
            userWeight={userData.weight}
            userAge={userData.age}
            userGender={userData.gender}
            onCancel={trainingFavouriteEditorModal.requestClose}
            onSave={handleTrainingFavouriteSave}
          />
        </Suspense>
      )}

      {(phaseCreationModal.isOpen || phaseCreationModal.isClosing) && (
        <Suspense fallback={null}>
          <PhaseCreationModal
            isOpen={phaseCreationModal.isOpen}
            isClosing={phaseCreationModal.isClosing}
            phaseName={phaseDraft.name}
            creationMode={phaseDraft.creationMode}
            startDate={phaseDraft.startDate}
            endDate={phaseDraft.endDate}
            goalType={phaseDraft.goalType}
            targetWeight={phaseDraft.targetWeight}
            targetBodyFat={phaseDraft.targetBodyFat}
            currentWeight={latestWeightEntry?.weight || userData.weight}
            currentBodyFat={latestBodyFatEntry?.bodyFat ?? null}
            bodyFatTrackingEnabled={userData.bodyFatTrackingEnabled}
            onNameChange={(value) => setPhaseDraftField('name', value)}
            onCreationModeChange={setPhaseCreationMode}
            onStartDateChange={(value) =>
              setPhaseDraftField('startDate', value)
            }
            onEndDateChange={(value) => setPhaseDraftField('endDate', value)}
            onGoalTypeChange={(value) => setPhaseDraftField('goalType', value)}
            onTargetWeightChange={(value) =>
              setPhaseDraftField('targetWeight', value)
            }
            onTargetBodyFatChange={(value) =>
              setPhaseDraftField('targetBodyFat', value)
            }
            onTemplatesClick={() => {
              templatePickerModal.open();
            }}
            onCancel={phaseCreationModal.requestClose}
            onSave={handlePhaseCreationSave}
            error={phaseError}
          />
        </Suspense>
      )}

      <TemplatePickerModal
        isOpen={templatePickerModal.isOpen}
        isClosing={templatePickerModal.isClosing}
        selectedMode={phaseDraft.creationMode}
        onSelectTemplate={(template) => {
          handleTemplateSelect(template);
          templatePickerModal.requestClose();
        }}
        onClose={templatePickerModal.requestClose}
      />

      {(dailyLogModal.isOpen || dailyLogModal.isClosing) && (
        <Suspense fallback={null}>
          <DailyLogModal
            isOpen={dailyLogModal.isOpen}
            isClosing={dailyLogModal.isClosing}
            mode={dailyLogMode}
            date={dailyLogDate}
            weightRef={dailyLogWeightRef}
            bodyFatRef={dailyLogBodyFatRef}
            nutritionRef={dailyLogNutritionRef}
            notes={dailyLogNotes}
            completed={dailyLogCompleted}
            availableWeightEntries={weightEntries}
            availableBodyFatEntries={bodyFatEntries}
            availableNutritionData={nutritionData}
            onDateChange={setDailyLogDate}
            onWeightRefChange={setDailyLogWeightRef}
            onBodyFatRefChange={setDailyLogBodyFatRef}
            onNutritionRefChange={setDailyLogNutritionRef}
            onNotesChange={setDailyLogNotes}
            onCompletedChange={setDailyLogCompleted}
            onManageWeightClick={openWeightTracker}
            onManageBodyFatClick={
              userData.bodyFatTrackingEnabled ? openBodyFatTracker : undefined
            }
            onManageNutritionClick={handleManageDailyLogNutrition}
            bodyFatTrackingEnabled={userData.bodyFatTrackingEnabled}
            onCancel={dailyLogModal.requestClose}
            onSave={handleDailyLogSave}
            onDelete={
              dailyLogMode === 'edit' ? handleDailyLogDelete : undefined
            }
            error={dailyLogError}
            isDateLocked={dailyLogDateLocked}
          />
        </Suspense>
      )}

      {(calendarModal.isOpen || calendarModal.isClosing) && (
        <Suspense fallback={null}>
          <CalendarModal
            mode={calendarModalMode}
            isOpen={calendarModal.isOpen}
            isClosing={calendarModal.isClosing}
            onClose={calendarModal.requestClose}
            currentMonth={calendarMonth}
            currentYear={calendarYear}
            onMonthChange={(month, year) => {
              setCalendarMonth(month);
              setCalendarYear(year);
            }}
            dailySnapshots={userData.dailySnapshots ?? {}}
            onTargetTolerance={userData.onTargetToleranceKcal}
            selectedDate={
              calendarModalMode === 'ledger'
                ? dayLedgerSelectedDate
                : trackerSelectedDate
            }
            activeViewTab={userData.calendarViewTab}
            onViewTabChange={(tab) =>
              handleUserDataChange(
                'calendarViewTab',
                normalizeCalendarViewTab(tab)
              )
            }
            onSelectDate={handleSelectTrackerDate}
            onOpenStats={openCalorieStatsTracker}
            nutritionData={nutritionData}
            liveTargetCalories={selectedCalorieTargetData?.targetCalories}
            weightEntries={weightEntries}
            bodyFatEntries={bodyFatEntries}
            bodyFatTrackingEnabled={userData.bodyFatTrackingEnabled}
            onSelectDay={handleDayLedgerSelectDay}
            onOpenDayDetail={handleOpenDayLedgerDetail}
            onOpenRollingBalance={rollingEnergyBalanceModal.open}
            measurementMetric={measurementHistoryMetric}
            measurementEntries={
              measurementHistoryMetric === 'bodyFat'
                ? bodyFatEntries
                : measurementHistoryMetric === 'heartRate'
                  ? (userData.heartRateEntries ?? [])
                  : weightEntries
            }
            onEditMeasurement={handleEditMeasurementFromCalendar}
            onAddMeasurement={handleAddMeasurementFromCalendar}
            stepEntries={stepEntries}
            stepGoal={userData.stepGoal}
            liveStepData={liveStepData}
            healthConnectStatus={healthConnect.status}
            trainingSessions={trainingSessions}
            cardioSessions={userData.cardioSessions ?? []}
            trainingTypes={trainingTypes}
            cardioTypes={cardioTypes}
            userData={userData}
            dailyNeatOverrides={userData.dailyNeatOverrides ?? {}}
            onOpenActivityDay={handleOpenActivityDay}
          />
        </Suspense>
      )}

      {(activityDayModal.isOpen || activityDayModal.isClosing) && (
        <Suspense fallback={null}>
          <ActivityDayModal
            isOpen={activityDayModal.isOpen}
            isClosing={activityDayModal.isClosing}
            onClose={activityDayModal.requestClose}
            dateKey={activityDayDate}
            onSelectDate={setActivityDayDate}
            stepEntries={stepEntries}
            stepGoal={userData.stepGoal}
            liveStepData={liveStepData}
            healthConnectStatus={healthConnect.status}
            trainingSessions={trainingSessions}
            cardioSessions={userData.cardioSessions ?? []}
            trainingTypes={trainingTypes}
            cardioTypes={cardioTypes}
            userData={userData}
            dailyNeatOverrides={userData.dailyNeatOverrides ?? {}}
            dailySnapshots={userData.dailySnapshots ?? {}}
            onAddTrainingSession={handleTrainingDayClick}
            onEditTrainingSession={handleEditTrainingSession}
            onRemoveTrainingSession={handleRemoveTrainingSession}
            onAddCardioSession={openCardioModal}
            onEditCardioSession={handleEditCardioSession}
            onRemoveCardioSession={handleRemoveCardioSession}
            onOpenDayLedger={handleOpenDayLedgerDetail}
          />
        </Suspense>
      )}

      {(calorieStatsTrackerModal.isOpen ||
        calorieStatsTrackerModal.isClosing) && (
        <Suspense fallback={null}>
          <CalorieStatsTrackerModal
            isOpen={calorieStatsTrackerModal.isOpen}
            isClosing={calorieStatsTrackerModal.isClosing}
            onClose={calorieStatsTrackerModal.requestClose}
          />
        </Suspense>
      )}

      {(dayLedgerModal.isOpen || dayLedgerModal.isClosing) && (
        <Suspense fallback={null}>
          <DayLedgerModal
            isOpen={dayLedgerModal.isOpen}
            isClosing={dayLedgerModal.isClosing}
            onClose={dayLedgerModal.requestClose}
            dateKey={dayLedgerSelectedDate}
            snapshot={
              dayLedgerSelectedDate
                ? (userData.dailySnapshots?.[dayLedgerSelectedDate] ?? null)
                : null
            }
            dailySnapshots={userData.dailySnapshots ?? {}}
            weightEntries={weightEntries}
            bodyFatEntries={bodyFatEntries}
            stepEntries={stepEntries}
            bodyFatTrackingEnabled={userData.bodyFatTrackingEnabled}
            nutritionData={nutritionData}
            userData={userData}
            cardioSessions={userData.cardioSessions ?? []}
            trainingSessions={trainingSessions}
            cardioTypes={cardioTypes}
            trainingTypes={trainingTypes}
            neatOverride={
              dayLedgerSelectedDate
                ? (userData.dailyNeatOverrides?.[dayLedgerSelectedDate] ?? null)
                : null
            }
            phaseLogV2={userData.phaseLogV2 ?? null}
            onSelectDate={setDayLedgerSelectedDate}
            onOpenBreakdown={handleOpenDayLedgerBreakdown}
          />
        </Suspense>
      )}
      <FoodEntryModal
        isOpen={foodEntryModal.isOpen}
        isClosing={foodEntryModal.isClosing}
        onClose={foodEntryModal.requestClose}
        onSave={handleFoodEntrySave}
        onSaveAsFavourite={(favourite) => {
          addFoodFavourite(favourite);
        }}
        onCheckFoodExists={checkFoodExistsInFavourites}
        foodName={foodName}
        setFoodName={setFoodName}
        calories={foodCalories}
        protein={foodProtein}
        carbs={foodCarbs}
        fats={foodFats}
        fiber={foodFiber}
        sodium={foodSodium}
        saturatedFats={foodSaturatedFats}
        sugars={foodSugars}
        onOpenCaloriesPicker={() => openFoodNutrientPicker('calories')}
        onOpenProteinPicker={() => openFoodNutrientPicker('protein')}
        onOpenCarbsPicker={() => openFoodNutrientPicker('carbs')}
        onOpenFatsPicker={() => openFoodNutrientPicker('fats')}
        onOpenFiberPicker={() => openFoodNutrientPicker('fiber')}
        onOpenSodiumPicker={() => openFoodNutrientPicker('sodium')}
        onOpenSaturatedFatsPicker={() =>
          openFoodNutrientPicker('saturatedFats')
        }
        onOpenSugarsPicker={() => openFoodNutrientPicker('sugars')}
        smartTefEnabled={
          userData.smartTefEnabled &&
          (userData.smartTefFoodTefBurnEnabled ?? true)
        }
        isEditing={foodEntryMode === 'edit'}
      />

      <MealTypePickerModal
        isOpen={mealTypePickerModal.isOpen}
        isClosing={mealTypePickerModal.isClosing}
        onClose={mealTypePickerModal.requestClose}
        onSelect={handleMealTypeSelect}
        selectedMealType={foodMealType}
        mealTypeItemCounts={(() => {
          const dateData = nutritionData[trackerSelectedDate] || {};
          const counts = {};
          for (const mealTypeId of MEAL_TYPE_ORDER) {
            counts[mealTypeId] = Array.isArray(dateData[mealTypeId])
              ? dateData[mealTypeId].length
              : 0;
          }
          return counts;
        })()}
      />

      {(foodSearchModal.isOpen || foodSearchModal.isClosing) && (
        <Suspense fallback={null}>
          <FoodSearchModal
            isOpen={foodSearchModal.isOpen}
            isClosing={foodSearchModal.isClosing}
            onClose={handleFoodSearchCancel}
            onSelectFood={handleSelectFoodFromSearch}
            onOpenManualEntry={handleOpenManualEntry}
            favourites={foodFavourites}
            onSelectFavourite={handleSelectFoodFavourite}
            onEditFavourite={handleEditFoodFavourite}
            onDeleteFavourite={handleDeleteFoodFavourite}
            onSelectRecent={handleSelectRecentFood}
            pinnedFoods={pinnedFoods}
            onTogglePin={togglePinnedFood}
            cachedFoods={cachedFoods}
            onUpdateCachedFoods={updateCachedFoods}
            customFoods={customFoods}
            onAddCustomFood={handleAddCustomFood}
            onSaveRecipe={handleSaveRecipe}
            onSaveAsFavourite={handleCreateFoodFavourite}
            selectedMealType={foodMealType}
            mealNutritionEntries={
              Array.isArray(
                nutritionData?.[trackerSelectedDate]?.[foodMealType]
              )
                ? nutritionData[trackerSelectedDate][foodMealType]
                : []
            }
            onSwitchMealType={setFoodMealType}
            onEditMealEntry={handleEditFoodEntry}
            onDeleteMealEntry={handleDeleteFoodEntryFromSearch}
          />
        </Suspense>
      )}

      {(foodPortionModal.isOpen || foodPortionModal.isClosing) && (
        <Suspense fallback={null}>
          <FoodPortionModal
            isOpen={foodPortionModal.isOpen}
            isClosing={foodPortionModal.isClosing}
            onClose={foodPortionModal.requestClose}
            onAddFood={handleAddFoodFromPortion}
            onSaveAsFavourite={handleCreateFoodFavourite}
            selectedFood={selectedFoodForPortion}
            initialGrams={portionInitialGrams ?? undefined}
            smartTefEnabled={
              userData.smartTefEnabled &&
              (userData.smartTefFoodTefBurnEnabled ?? true)
            }
            isEditing={Boolean(editingPortionEntry)}
            isFoodFavourited={
              selectedFoodForPortion
                ? Boolean(selectedFoodForPortion.isRecipe) ||
                  foodFavourites.some(
                    (fav) =>
                      // Check by foodId first for database foods
                      (selectedFoodForPortion.id &&
                        fav.foodId === selectedFoodForPortion.id) ||
                      // Check by name for all foods (prevents duplicates)
                      fav.name?.toLowerCase() ===
                        selectedFoodForPortion.name?.toLowerCase()
                  )
                : false
            }
          />
        </Suspense>
      )}

      {/* PhaseInsightsModal removed */}

      <ConfirmActionModal
        isOpen={confirmActionModal.isOpen}
        isClosing={confirmActionModal.isClosing}
        title={confirmActionTitle}
        description={confirmActionDescription}
        confirmLabel={confirmActionLabel}
        tone={confirmActionTone}
        onConfirm={handleConfirmAction}
        onCancel={handleCancelConfirmAction}
      />
    </div>
  );
};
