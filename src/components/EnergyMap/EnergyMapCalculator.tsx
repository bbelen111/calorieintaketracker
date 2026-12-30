import {
  Suspense,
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
import { goals } from '../../constants/goals/goals.ts';
import { isGoalKey } from '../../constants/goals/goalDefinitions.ts';
import {
  clampCustomActivityMultiplier,
  clampCustomActivityPercent,
  DEFAULT_ACTIVITY_MULTIPLIERS,
  getCustomActivityPercent,
} from '../../constants/activity/activityPresets.ts';
import { estimateAutoStepLengthCm } from '../../constants/activity/stepBurn.ts';
import {
  runResumeDayTurnoverCatchUp,
  setupEnergyMapStore,
  useEnergyMapStore,
} from '../../store/useEnergyMapStore.ts';
import { useSwipeableScreens } from '../../hooks/useSwipeableScreens.ts';
import {
  ScrollJumpContext,
  useScrollJumpCover,
} from '../../hooks/useScrollJumpCover.ts';
import { useAnimatedModal } from '../../hooks/useAnimatedModal.ts';
import { useHardwareBackButton } from '../../hooks/useHardwareBackButton.ts';
import { useHealthConnect } from '../../hooks/useHealthConnect.ts';
import { useFoodCatalogWarmUp } from '../../hooks/useFoodCatalogWarmUp.ts';
import { useModalWarmUp } from '../../hooks/useModalWarmUp.ts';
import { lazyModal } from '../../utils/lazyModal.ts';
import { HealthConnectStatus } from '../../constants/health/healthSources.ts';
import { isHeartRateTrackingEnabled } from '../../constants/health/heartRate.ts';
import {
  getSettingsParentPage,
  SETTINGS_HOME_PAGE,
} from '../../utils/settings/settingsNavigation.ts';
import { DEV_TOOLS_ENABLED } from '../../dev/devToolsFlag.ts';
import {
  ScreenTabs,
  SCREEN_TABS_BOTTOM_CLEARANCE_PX,
} from './common/ScreenTabs.tsx';
import { buildScreenTabs } from './common/screenIcons.ts';
import {
  SCREEN_KEYS,
  normalizeScreenOrder,
} from '../../constants/navigation/screens.ts';
import { AppHeader } from './common/AppHeader.tsx';
import { InAppNotificationBanner } from './common/InAppNotificationBanner.tsx';
import { GoalSwitchUndoBanner } from './common/GoalSwitchUndoBanner.tsx';
import { ToastHost } from './common/ToastHost.tsx';
import { LogbookScreen } from './screens/LogbookScreen.tsx';
import { TrackerScreen } from './screens/TrackerScreen.tsx';
import { HomeScreen } from './screens/HomeScreen.tsx';
import { ActivityScreen } from './screens/ActivityScreen.tsx';
import { StepsHubScreen } from './screens/StepsHubScreen.tsx';
import { WorkoutHubScreen } from './screens/WorkoutHubScreen.tsx';
import { CardioHubScreen } from './screens/CardioHubScreen.tsx';
import { InsightsScreen } from './screens/InsightsScreen.tsx';
import { PhaseDetailScreen } from './screens/PhaseDetailScreen.tsx';
import { GoalModal } from './modals/forms/GoalModal.tsx';
import { AgePickerModal } from './modals/pickers/AgePickerModal.tsx';
import { MEAL_TYPE_ORDER } from '../../constants/meal/mealTypes.ts';
import { HeightPickerModal } from './modals/pickers/HeightPickerModal.tsx';
import { WeightEntryModal } from './modals/forms/WeightEntryModal.tsx';
import { BodyFatEntryModal } from './modals/forms/BodyFatEntryModal.tsx';
import { TrainingFavouritesModal } from './modals/lists/TrainingFavouritesModal.tsx';
import { StepRangesModal } from './modals/forms/StepRangesModal.tsx';
import { DurationPickerModal } from './modals/pickers/DurationPickerModal.tsx';
import { CardioFavouritesModal } from './modals/lists/CardioFavouritesModal.tsx';
import { TimePickerModal } from './modals/pickers/TimePickerModal.tsx';
import { EpocWindowPickerModal } from './modals/pickers/EpocWindowPickerModal.tsx';
import { CustomTdeeModifierPickerModal } from './modals/pickers/CustomTdeeModifierPickerModal.tsx';
import {
  MAX_CUSTOM_TDEE_MODIFIER_PERCENT,
  MIN_CUSTOM_TDEE_MODIFIER_PERCENT,
} from '../../utils/calculations/customTdeeModifier.ts';
import { DailyActivityEditorModal } from './modals/forms/DailyActivityEditorModal.tsx';
import { DailyActivityCustomModal } from './modals/forms/DailyActivityCustomModal.tsx';
import { DailyNeatOverrideModal } from './modals/forms/DailyNeatOverrideModal.tsx';
import { RestingHeartRateEntryModal } from './modals/forms/RestingHeartRateEntryModal.tsx';
import { HeartRatePickerModal } from './modals/pickers/HeartRatePickerModal.tsx';
import { InfoModalsLayer } from './modals/layers/InfoModalsLayer.tsx';
import { PhaseModalsLayer } from './modals/layers/PhaseModalsLayer.tsx';
import { useHeartRateSync } from '../../hooks/useHeartRateSync.ts';
import { useNotifications } from '../../hooks/useNotifications.ts';
import { useCardioSessionController } from '../../hooks/useCardioSessionController.ts';
import { useTrainingSessionController } from '../../hooks/useTrainingSessionController.ts';
import { useManualFoodEntry } from '../../hooks/useManualFoodEntry.ts';
import { useFoodLoggingFlow } from '../../hooks/useFoodLoggingFlow.ts';
import { useFoodNutrientPicker } from '../../hooks/useFoodNutrientPicker.ts';
import { usePhaseCreationController } from '../../hooks/usePhaseCreationController.ts';
import { usePhaseDailyLogController } from '../../hooks/usePhaseDailyLogController.ts';
import { useRestingHeartRateEntry } from '../../hooks/useRestingHeartRateEntry.ts';
import { useLiveHeartRateFlow } from '../../hooks/useLiveHeartRateFlow.ts';
import { useCalorieTargetAndBreakdown } from '../../hooks/useCalorieTargetAndBreakdown.ts';
import { useProfilePickersController } from '../../hooks/useProfilePickersController.ts';
import { useDatedMetricEntry } from '../../hooks/useDatedMetricEntry.ts';
import { useTrackerCrossfade } from '../../hooks/useTrackerCrossfade.ts';
import { NOTIFICATION_ROUTES } from '../../constants/notifications/notificationConfig.ts';
import {
  MAX_HEART_RATE_MAX_BPM,
  MAX_HEART_RATE_MIN_BPM,
  VO2_MAX_MAX,
  VO2_MAX_MIN,
} from '../../constants/health/heartRate.ts';
import { assessNeatFromHeartRate } from '../../utils/calculations/heartRate.ts';
import { FoodEntryModal } from './modals/forms/FoodEntryModal.tsx';
import { MealTypePickerModal } from './modals/pickers/MealTypePickerModal.tsx';
import { StepGoalPickerModal } from './modals/pickers/StepGoalPickerModal.tsx';
import { NumericValuePickerModal } from './modals/pickers/NumericValuePickerModal.tsx';
import { EnergyPickerModal } from './modals/pickers/EnergyPickerModal.tsx';
import { createUnitFormatter } from '../../utils/units/unitFormatter.ts';
// ...existing code...
import { ConfirmActionModal } from './modals/common/ConfirmActionModal.tsx';
import { clampWeight } from '../../utils/measurements/weight.ts';
import {
  clampBodyFat,
  formatBodyFat,
} from '../../utils/measurements/bodyFat.ts';
import { normalizeCalendarViewTab } from '../../utils/visuals/calendarList.ts';
import { describeFullExportSummary } from '../../utils/data/fullExport.ts';
import { normalizeTimeOfDay } from '../../utils/formatting/time.ts';
import {
  getTodayDateKey,
  normalizeDateKey,
} from '../../utils/data/dateKeys.ts';
import { isAndroid } from '../../utils/platform.ts';
import { closeTopmostStackedModal } from '../../utils/visuals/modalStack.ts';
import type { ComponentProps, JSX } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import type { ActivityHubTitle } from './common/ActivityHubTitle.tsx';
import type { GoalSwitchUndo } from './common/GoalSwitchUndoBanner.tsx';
import type { TimePickerRequest } from './modals/fullscreen/settingsTypes.ts';
import type { FullExportSummary } from '../../utils/data/fullExport.ts';
import type { NotificationExtra } from '../../utils/notifications/notificationPlanner.ts';
import type { ScreenKey } from '../../constants/navigation/screens.ts';
import type { GoalKey } from '../../types/phases.ts';
import type { DateKey, DayType, EntityId } from '../../types/primitives.ts';
import type { EnergyMapActions } from '../../types/store.ts';
import type {
  ConfirmActionRequest,
  RequestConfirmAction,
} from '../../types/ui.ts';

type ActivityHub = ComponentProps<typeof ActivityHubTitle>['activeHub'];
type CalendarProps = ComponentProps<typeof CalendarModal>;
type MeasurementMetric = NonNullable<CalendarProps['measurementMetric']>;
type AnalysisContext = ComponentProps<
  typeof RollingEnergyBalanceModal
>['analysisContext'];
type MetricEntryCopy = Parameters<typeof useDatedMetricEntry>[0]['copy'];
type ImportHubProps = ComponentProps<typeof ImportHubModal>;
type ImportArgs = Parameters<EnergyMapActions['importUserData']>;

const WeightTrackerModal = lazyModal(() =>
  import('./modals/fullscreen/WeightTrackerModal.tsx').then(
    (module) => module.WeightTrackerModal
  )
);
const BodyFatTrackerModal = lazyModal(() =>
  import('./modals/fullscreen/BodyFatTrackerModal.tsx').then(
    (module) => module.BodyFatTrackerModal
  )
);
const StepTrackerModal = lazyModal(() =>
  import('./modals/fullscreen/StepTrackerModal.tsx').then(
    (module) => module.StepTrackerModal
  )
);
const CalorieMapModal = lazyModal(() =>
  import('./modals/fullscreen/CalorieMapModal.tsx').then(
    (module) => module.CalorieMapModal
  )
);
const CalorieStatsTrackerModal = lazyModal(() =>
  import('./modals/fullscreen/CalorieStatsTrackerModal.tsx').then(
    (module) => module.CalorieStatsTrackerModal
  )
);
const SettingsModal = lazyModal(() =>
  import('./modals/fullscreen/SettingsModal.tsx').then(
    (module) => module.SettingsModal
  )
);
const NotificationsModal = lazyModal(() =>
  import('./modals/fullscreen/NotificationsModal.tsx').then(
    (module) => module.NotificationsModal
  )
);
const ImportHubModal = lazyModal(() =>
  import('./modals/fullscreen/ImportHubModal.tsx').then(
    (module) => module.ImportHubModal
  )
);
const FoodSearchModal = lazyModal(() =>
  import('./modals/fullscreen/FoodSearchModal.tsx').then(
    (module) => module.FoodSearchModal
  )
);
const CalorieBreakdownModal = lazyModal(() =>
  import('./modals/info/CalorieBreakdownModal.tsx').then(
    (module) => module.CalorieBreakdownModal
  )
);
const QuickTrainingModal = lazyModal(() =>
  import('./modals/forms/QuickTrainingModal.tsx').then(
    (module) => module.QuickTrainingModal
  )
);
const QuickCardioModal = lazyModal(() =>
  import('./modals/forms/QuickCardioModal.tsx').then(
    (module) => module.QuickCardioModal
  )
);
const DayLedgerModal = lazyModal(() =>
  import('./modals/info/DayLedgerModal.tsx').then(
    (module) => module.DayLedgerModal
  )
);
const ActivityDayModal = lazyModal(() =>
  import('./modals/info/ActivityDayModal.tsx').then(
    (module) => module.ActivityDayModal
  )
);

const AdaptiveThermogenesisModal = lazyModal(() =>
  import('./modals/fullscreen/AdaptiveThermogenesisModal.tsx').then(
    (module) => module.AdaptiveThermogenesisModal
  )
);
const RollingEnergyBalanceModal = lazyModal(() =>
  import('./modals/fullscreen/RollingEnergyBalanceModal.tsx').then(
    (module) => module.RollingEnergyBalanceModal
  )
);
// Heart-rate surfaces: the tracker and the live-sensor view are fullscreen and
// rarely opened; the pairing sheet pulls in the sensor service.
const HeartRateTrackerModal = lazyModal(() =>
  import('./modals/fullscreen/HeartRateTrackerModal.tsx').then(
    (module) => module.HeartRateTrackerModal
  )
);
const LiveHeartRateSessionModal = lazyModal(() =>
  import('./modals/fullscreen/LiveHeartRateSessionModal.tsx').then(
    (module) => module.LiveHeartRateSessionModal
  )
);
const HeartRateSensorPairingModal = lazyModal(() =>
  import('./modals/lists/HeartRateSensorPairingModal.tsx').then(
    (module) => module.HeartRateSensorPairingModal
  )
);
// Heavy pickers, lazy like the fullscreen modals above: CalendarModal
// (shared Tracker + Daily Ledger calendar), FoodPortionModal and
// MacroPickerModal stay out of the boot-critical bundle.
const CalendarModal = lazyModal(() =>
  import('./modals/common/CalendarModal.tsx').then(
    (module) => module.CalendarModal
  )
);
const FoodPortionModal = lazyModal(() =>
  import('./modals/pickers/FoodPortionModal.tsx').then(
    (module) => module.FoodPortionModal
  )
);
const MacroPickerModal = lazyModal(() =>
  import('./modals/pickers/MacroPickerModal.tsx').then(
    (module) => module.MacroPickerModal
  )
);
// Loaded first once the app is idle; the other lazy modals follow.
const FIRST_MODALS_TO_LOAD = [
  WeightTrackerModal.preload,
  BodyFatTrackerModal.preload,
  FoodSearchModal.preload,
  SettingsModal.preload,
];
const MODAL_CLOSE_DELAY = 180; // Match CSS animation duration (150ms) + buffer

const getTodayDateString = () => getTodayDateKey();

const WEIGHT_ENTRY_COPY: MetricEntryCopy = {
  invalidDateError: 'Select a valid date.',
  invalidValueError: 'Select a valid weight.',
  editConflictError:
    'An entry already exists for this date. Edit that entry instead.',
  overwriteTitle: 'Overwrite weight entry?',
  overwriteDescription:
    'A weight entry already exists for this date. Do you want to overwrite it?',
  overwriteLabel: 'Overwrite',
  overwriteTone: 'default',
};

const BODY_FAT_ENTRY_COPY: MetricEntryCopy = {
  invalidDateError: 'Select a valid date.',
  invalidValueError: 'Select a valid body fat percentage.',
  editConflictError:
    'An entry already exists for this date. Edit that entry instead.',
  overwriteTitle: 'Overwrite body fat entry?',
  overwriteDescription:
    'A body fat entry already exists for this date. Do you want to overwrite it?',
  overwriteLabel: 'Overwrite',
  overwriteTone: 'default',
};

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
    pinnedCalorieTargets,
    togglePinnedCalorieTarget,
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
    setHealthSyncConnected,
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
      pinnedCalorieTargets: state.pinnedCalorieTargets,
      togglePinnedCalorieTarget: state.togglePinnedCalorieTarget,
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
      setHealthSyncConnected: state.setHealthSyncConnected,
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

  // Heart-rate sync lifecycle (status lives in services/heartRateSync.ts).
  const heartRateTrackingEnabled = isHeartRateTrackingEnabled(userData);
  useHeartRateSync({ isLoaded, enabled: heartRateTrackingEnabled });
  // Memoized in the store on its inputs, so this rarely changes identity.
  const heartRateProfile = useEnergyMapStore((state) => state.heartRateProfile);

  // Idle warm-up for the local food catalog (sql.js + bundled SQLite): hides
  // the first-search initialization cost once the app has settled. See
  // hooks/useFoodCatalogWarmUp.ts.
  useFoodCatalogWarmUp();
  useModalWarmUp(FIRST_MODALS_TO_LOAD);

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

  // Swipe-affordance coach mark: shown until the user swipes or taps a tab
  const hasSeenSwipeHint = userData.hasSeenSwipeHint === true;
  const handleSwipeStart = useCallback(() => {
    if (!hasSeenSwipeHint) {
      markSwipeHintSeen();
    }
  }, [hasSeenSwipeHint, markSwipeHintSeen]);

  const viewportRef = useRef<HTMLDivElement>(null);
  const { headerRef, veilRef, coverScrollJump } = useScrollJumpCover();
  const { currentScreen, visibleScreen, getSlideProps, handlers, goToScreen } =
    useSwipeableScreens(screenTabs.length, viewportRef, homeIndex, {
      loop: loopScreens,
      screenKeys: screenOrder,
      onSwipeStart: handleSwipeStart,
      scrollPageTo: coverScrollJump,
    });

  const handleTabSelect = useCallback(
    (index: number) => {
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
  const [tempSelectedGoal, setTempSelectedGoal] =
    useState<GoalKey>('maintenance');
  const [goalSwitchUndo, setGoalSwitchUndo] = useState<GoalSwitchUndo | null>(
    null
  );
  const goalSwitchUndoSeqRef = useRef(0);
  const [tempTimePickerValue, setTempTimePickerValue] = useState('12:00');
  const [timePickerTarget, setTimePickerTarget] = useState<string | null>(null);
  const [timePickerTitle, setTimePickerTitle] = useState('Select Time');
  const notificationTimePickerCallbackRef = useRef<
    TimePickerRequest['onSave'] | null
  >(null);
  const [activityEditorDay, setActivityEditorDay] = useState<DayType | null>(
    null
  );
  const [dailyNeatOverrideVersion, setDailyNeatOverrideVersion] = useState(0);
  const [customActivityPercent, setCustomActivityPercent] = useState(
    Math.round(DEFAULT_ACTIVITY_MULTIPLIERS.training * 100)
  );
  const [durationPickerValue, setDurationPickerValue] = useState(
    userData.trainingDuration
  );
  const [durationPickerTitle, setDurationPickerTitle] =
    useState('Training Duration');
  const durationPickerOnSaveRef = useRef<((duration: number) => void) | null>(
    null
  );

  // Phase-related state
  const [selectedPhaseId, setSelectedPhaseId] = useState<EntityId | null>(null);
  const [activeActivityHub, setActiveActivityHub] = useState<ActivityHub>(null);

  const selectedPhase = useMemo(
    () =>
      selectedPhaseId == null
        ? null
        : (phases.find((phase) => phase.id === selectedPhaseId) ?? null),
    [phases, selectedPhaseId]
  );

  // Calendar picker state
  const [trackerSelectedDate, setTrackerSelectedDate] =
    useState(getTodayDateString());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());

  // Day Ledger state (daily snapshot browser; picked calendar day)
  const [dayLedgerSelectedDate, setDayLedgerSelectedDate] =
    useState<DateKey | null>(null);

  // Food entry state
  const [foodMealType, setFoodMealType] = useState('');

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
  const [confirmActionTone, setConfirmActionTone] =
    useState<ConfirmActionRequest['tone']>('danger');
  const [confirmActionCallback, setConfirmActionCallback] = useState<
    (() => void) | null
  >(null);
  const confirmActionModal = useAnimatedModal();
  const { requestClose: hideConfirmActionModal, open: showConfirmActionModal } =
    confirmActionModal;

  const handleConfirmAction = useCallback(() => {
    try {
      if (typeof confirmActionCallback === 'function') {
        confirmActionCallback();
      }
    } finally {
      hideConfirmActionModal();
    }
  }, [confirmActionCallback, hideConfirmActionModal]);

  const handleCancelConfirmAction = useCallback(() => {
    hideConfirmActionModal();
  }, [hideConfirmActionModal]);

  const requestConfirmAction = useCallback(
    ({
      title,
      description,
      label = 'Confirm',
      tone = 'default',
      onConfirm,
    }: Parameters<RequestConfirmAction>[0]) => {
      setConfirmActionTitle(title);
      setConfirmActionDescription(description);
      setConfirmActionLabel(label);
      setConfirmActionTone(tone);
      setConfirmActionCallback(() => onConfirm);
      showConfirmActionModal();
    },
    [showConfirmActionModal]
  );

  const goalModal = useAnimatedModal();
  const { requestClose: hideGoalModal } = goalModal;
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
  const { requestClose: hideSettingsModal, open: showSettingsModal } =
    settingsModal;
  const notificationsModal = useAnimatedModal();
  const importHubModal = useAnimatedModal();
  const { open: showImportHubModal } = importHubModal;
  const [importHubKind, setImportHubKind] =
    useState<ImportHubProps['initialKind']>(null);
  const openImportHub = useCallback(() => {
    setImportHubKind(null);
    showImportHubModal();
  }, [showImportHubModal]);
  const openWeightImport = useCallback(() => {
    setImportHubKind('weight');
    showImportHubModal();
  }, [showImportHubModal]);
  const openBodyFatImport = useCallback(() => {
    setImportHubKind('bodyFat');
    showImportHubModal();
  }, [showImportHubModal]);
  const [settingsPage, setSettingsPage] = useState('home');
  const { open: openSettingsSheet } = settingsModal;
  const {
    open: openNotificationsSheet,
    requestClose: closeNotificationsSheet,
  } = notificationsModal;
  const openSettingsModal = useCallback(() => {
    setSettingsPage('home');
    openSettingsSheet();
  }, [openSettingsSheet]);
  const openNotificationsModal = useCallback(() => {
    openNotificationsSheet();
  }, [openNotificationsSheet]);
  const openNotificationSettingsFromInbox = useCallback(() => {
    closeNotificationsSheet();
    setSettingsPage('notifications');
    openSettingsSheet();
  }, [closeNotificationsSheet, openSettingsSheet]);
  const handleSettingsBack = useCallback(() => {
    const parentPage = getSettingsParentPage(settingsPage);
    if (parentPage) {
      setSettingsPage(parentPage);
      return true;
    }

    hideSettingsModal();
    return true;
  }, [hideSettingsModal, settingsPage]);
  const dailyActivityEditorModal = useAnimatedModal();
  const {
    open: showDailyActivityEditorModal,
    requestClose: hideDailyActivityEditorModal,
  } = dailyActivityEditorModal;
  const dailyActivityCustomModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const {
    open: showDailyActivityCustomModal,
    requestClose: hideDailyActivityCustomModal,
  } = dailyActivityCustomModal;
  const dailyNeatOverrideModal = useAnimatedModal();
  const {
    open: showDailyNeatOverrideModal,
    requestClose: hideDailyNeatOverrideModal,
  } = dailyNeatOverrideModal;
  const stepRangesModal = useAnimatedModal();
  const trainingModal = useAnimatedModal();
  const durationPickerModal = useAnimatedModal();
  const {
    open: showDurationPickerModal,
    requestClose: hideDurationPickerModal,
  } = durationPickerModal;
  const cardioModal = useAnimatedModal();
  const cardioFavouritesModal = useAnimatedModal();
  const cardioFavouriteEditorModal = useAnimatedModal();
  const trainingFavouritesModal = useAnimatedModal();
  const trainingFavouriteEditorModal = useAnimatedModal();
  const calorieBreakdownModal = useAnimatedModal();
  const tefInfoModal = useAnimatedModal();
  const adaptiveThermogenesisInfoModal = useAnimatedModal();
  const adaptiveThermogenesisModal = useAnimatedModal();
  const {
    requestClose: hideAdaptiveThermogenesisModal,
    open: showAdaptiveThermogenesisModal,
  } = adaptiveThermogenesisModal;
  const rollingEnergyBalanceInfoModal = useAnimatedModal();
  const rollingEnergyBalanceModal = useAnimatedModal();
  const {
    open: showRollingEnergyBalanceModal,
    requestClose: hideRollingEnergyBalanceModal,
  } = rollingEnergyBalanceModal;
  const epocInfoModal = useAnimatedModal();
  const customTdeeModifierInfoModal = useAnimatedModal();
  const neatInfoModal = useAnimatedModal();
  const stepsInfoModal = useAnimatedModal();
  const { open: showStepsInfoModal } = stepsInfoModal;
  const trainingInfoModal = useAnimatedModal();
  const { open: showTrainingInfoModal } = trainingInfoModal;
  const cardioInfoModal = useAnimatedModal();
  const { open: showCardioInfoModal } = cardioInfoModal;
  const goalInfoModal = useAnimatedModal();
  const timePickerModal = useAnimatedModal();
  const { open: showTimePickerModal, requestClose: hideTimePickerModal } =
    timePickerModal;
  const epocWindowPickerModal = useAnimatedModal();
  const customTdeeModifierPickerModal = useAnimatedModal();
  const phaseCreationModal = useAnimatedModal();
  const templatePickerModal = useAnimatedModal();
  const dailyLogModal = useAnimatedModal();
  const calendarModal = useAnimatedModal();
  const [calendarModalMode, setCalendarModalMode] =
    useState<NonNullable<CalendarProps['mode']>>('tracker');
  const [measurementHistoryMetric, setMeasurementHistoryMetric] =
    useState<MeasurementMetric>('weight');
  const { open: openCalendarModal } = calendarModal;
  const showCalendarMonthOf = useCallback((dateKey: string) => {
    const [year, month] = dateKey.split('-').map(Number);
    if (Number.isInteger(year) && month >= 1 && month <= 12) {
      setCalendarYear(year);
      setCalendarMonth(month - 1);
    }
  }, []);
  const openTrackerCalendar = useCallback(() => {
    showCalendarMonthOf(trackerSelectedDate);
    setCalendarModalMode('tracker');
    openCalendarModal();
  }, [openCalendarModal, showCalendarMonthOf, trackerSelectedDate]);
  const openDayLedgerCalendar = useCallback(() => {
    setDayLedgerSelectedDate(null);
    setCalendarModalMode('ledger');
    openCalendarModal();
  }, [openCalendarModal]);
  const openActivityCalendar = useCallback(() => {
    showCalendarMonthOf(getTodayDateKey());
    setCalendarModalMode('activity');
    openCalendarModal();
  }, [openCalendarModal, showCalendarMonthOf]);
  const openMeasurementHistory = useCallback(
    (metric: MeasurementMetric) => {
      const storeState = useEnergyMapStore.getState();
      const entriesForMetric =
        metric === 'bodyFat'
          ? (storeState.bodyFatEntries ?? [])
          : metric === 'heartRate'
            ? (storeState.heartRateEntries ?? [])
            : (storeState.weightEntries ?? []);
      showCalendarMonthOf(
        normalizeDateKey(entriesForMetric.at(-1)?.date) ?? getTodayDateKey()
      );
      setMeasurementHistoryMetric(metric);
      setCalendarModalMode('measurement');
      openCalendarModal();
    },
    [openCalendarModal, showCalendarMonthOf]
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
  const { open: showDayLedgerModal } = dayLedgerModal;
  const activityDayModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const { open: showActivityDayModal } = activityDayModal;
  const [activityDayDate, setActivityDayDate] = useState<DateKey | null>(null);
  const foodEntryModal = useAnimatedModal();
  const foodNutrientPickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const mealTypePickerModal = useAnimatedModal();
  const foodSearchModal = useAnimatedModal();
  const foodPortionModal = useAnimatedModal();
  const stepTrackerModal = useAnimatedModal();
  const { open: showStepTrackerModal } = stepTrackerModal;
  const calorieMapModal = useAnimatedModal();
  const { open: showCalorieMapModal } = calorieMapModal;
  const stepGoalPickerModal = useAnimatedModal();
  const stepLengthPickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const macroPickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  // --- Heart rate (see docs/agents/heart-rate.md) ---
  const heartRateTrackerModal = useAnimatedModal();
  const restingHeartRateEntryModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const heartRateZonesInfoModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const { open: showHeartRateZonesInfoModal } = heartRateZonesInfoModal;
  const maxHeartRatePickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const { open: showMaxHeartRatePickerModal } = maxHeartRatePickerModal;
  const vo2MaxPickerModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  const { open: showVo2MaxPickerModal } = vo2MaxPickerModal;
  const heartRateSensorPairingModal = useAnimatedModal(
    false,
    MODAL_CLOSE_DELAY
  );
  const { open: showHeartRateSensorPairingModal } = heartRateSensorPairingModal;
  const liveHeartRateModal = useAnimatedModal(false, MODAL_CLOSE_DELAY);
  // ...existing code...

  // --- Cross-navigation: Adaptive Thermogenesis <-> Rolling Energy Balance ---
  // Transient, parent-owned analysis context. It pins Rolling Energy Balance to
  // the Smart signal's exact 28-calendar-day source range; it never changes any
  // calculation, only which days the ledger is viewing.
  const [energyAnalysisContext, setEnergyAnalysisContext] =
    useState<AnalysisContext>(null);

  const dismissEnergyAnalysisContext = useCallback(() => {
    setEnergyAnalysisContext(null);
  }, []);

  const handleOpenRollingBalanceFromThermogenesis = useCallback(
    (smartDetails?: {
      windowStart?: string | null;
      windowEnd?: string | null;
    }) => {
      const rangeStart = normalizeDateKey(smartDetails?.windowStart);
      const rangeEnd = normalizeDateKey(smartDetails?.windowEnd);
      if (rangeStart && rangeEnd && rangeStart <= rangeEnd) {
        setEnergyAnalysisContext({
          origin: 'adaptive-thermogenesis',
          rangeStart,
          rangeEnd,
        });
      }
      showRollingEnergyBalanceModal();
      hideAdaptiveThermogenesisModal();
    },
    [hideAdaptiveThermogenesisModal, showRollingEnergyBalanceModal]
  );

  const handleOpenThermogenesisFromRollingBalance = useCallback(() => {
    showAdaptiveThermogenesisModal();
    hideRollingEnergyBalanceModal();
  }, [showAdaptiveThermogenesisModal, hideRollingEnergyBalanceModal]);

  // --- Day Ledger (daily snapshot browser) ---
  // Toggle contract: same date again clears the selection (null).
  const handleDayLedgerSelectDay = useCallback((dateKey: unknown) => {
    setDayLedgerSelectedDate(normalizeDateKey(dateKey));
  }, []);

  // Opened from the calendar's day panel or list, and from the Logbook card.
  const handleOpenDayLedgerDetail = useCallback(
    (dateKey: unknown) => {
      const normalized = normalizeDateKey(dateKey);
      if (!normalized) {
        return;
      }
      setDayLedgerSelectedDate(normalized);
      showDayLedgerModal();
    },
    [showDayLedgerModal]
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
    (dateKey: unknown) => {
      const normalized = normalizeDateKey(dateKey);
      if (!normalized) {
        return;
      }
      setActivityDayDate(normalized);
      showActivityDayModal();
    },
    [showActivityDayModal]
  );

  // The two day sheets link to each other. If the other one is already open
  // underneath, go back to it on this day instead of stacking it again.
  const handleSwitchToDayLedger = (dateKey: DateKey) => {
    if (dayLedgerModal.isOpen && !dayLedgerModal.isClosing) {
      setDayLedgerSelectedDate(dateKey);
      activityDayModal.requestClose();
    } else {
      handleOpenDayLedgerDetail(dateKey);
    }
  };

  const handleSwitchToActivityDay = (dateKey: DateKey) => {
    if (activityDayModal.isOpen && !activityDayModal.isClosing) {
      setActivityDayDate(dateKey);
      dayLedgerModal.requestClose();
    } else {
      handleOpenActivityDay(dateKey);
    }
  };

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
    activityDayModal,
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
    dailyActivityCustomModal,
    dailyActivityEditorModal,
    dailyNeatOverrideModal,
    calorieMapModal,
    notificationsModal,
    importHubModal,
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
      importHubModal,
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
      // Opens over the activity calendar, and the day ledger opens over it.
      activityDayModal,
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
    activityDayModal,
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
    importHubModal,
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

    let appStateListener: PluginListenerHandle | null = null;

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

  const weightEntry = useDatedMetricEntry({
    entries: weightEntries,
    valueKey: 'weight',
    clampValue: clampWeight,
    addFallbackValue: latestWeightEntry?.weight ?? userData.weight,
    editFallbackValue: userData.weight,
    resetFallbackValue: userData.weight,
    defaultValue: userData.weight,
    modal: weightEntryModal,
    onSaveEntry: saveWeightEntry,
    onDeleteEntry: deleteWeightEntry,
    onRequestOverwriteConfirm: requestConfirmAction,
    copy: WEIGHT_ENTRY_COPY,
  });

  const bodyFatEntry = useDatedMetricEntry({
    entries: bodyFatEntries,
    valueKey: 'bodyFat',
    clampValue: clampBodyFat,
    addFallbackValue: latestBodyFatEntry?.bodyFat ?? 18,
    editFallbackValue: 18,
    resetFallbackValue: latestBodyFatEntry?.bodyFat ?? 18,
    defaultValue: 18,
    modal: bodyFatEntryModal,
    onSaveEntry: saveBodyFatEntry,
    onDeleteEntry: deleteBodyFatEntry,
    onRequestOverwriteConfirm: requestConfirmAction,
    copy: BODY_FAT_ENTRY_COPY,
  });

  const trackerCrossfade = useTrackerCrossfade({
    weightModal: weightTrackerModal,
    bodyFatModal: bodyFatTrackerModal,
    preloadWeight: WeightTrackerModal.preload,
    preloadBodyFat: BodyFatTrackerModal.preload,
    onOpenWeight: weightEntry.clearError,
    onOpenBodyFat: bodyFatEntry.clearError,
  });

  // The trackers' openers are handed to memoized screens, so depend on them and
  // not on `trackerCrossfade`, which changes whenever a tracker opens.
  const { openWeight: openWeightTracker, openBodyFat: openBodyFatTracker } =
    trackerCrossfade;
  const { openAdd: openWeightAdd, openEdit: openWeightEdit } = weightEntry;
  const { openAdd: openBodyFatAdd, openEdit: openBodyFatEdit } = bodyFatEntry;

  const openSessionTimePicker = useCallback(
    (target: string, initialValue: unknown) => {
      setTempTimePickerValue(normalizeTimeOfDay(initialValue, '12:00'));
      setTimePickerTarget(target);
      showTimePickerModal();
    },
    [showTimePickerModal]
  );

  const openDurationPicker = useCallback(
    (
      initialValue: number,
      onConfirm: (duration: number) => void,
      title: string | null = 'Training Duration'
    ) => {
      const sanitizedInitial = Number.isFinite(initialValue) ? initialValue : 0;
      setDurationPickerValue(sanitizedInitial);
      setDurationPickerTitle(title ?? 'Training Duration');
      durationPickerOnSaveRef.current = onConfirm;
      showDurationPickerModal();
    },
    [showDurationPickerModal]
  );

  const {
    draft: cardioDraft,
    favouriteDraft,
    mode: cardioModalMode,
    showFavouritesButton,
    handleDraftChange: handleCardioDraftChange,
    handleFavouriteDraftChange,
    openAdd: openCardioModal,
    openEdit: handleEditCardioSession,
    requestDelete: handleRemoveCardioSession,
    handleSave: handleCardioSave,
    handleFavouriteSave,
    handleApplyFavourite,
    openFavourites: handleOpenCardioFavourites,
    openFavouritesFromHub: openCardioFavouritesFromHub,
    openFavouriteEditor: handleCreateFavourite,
    handleRemoveFavourite,
    openStartTimePicker: openCardioStartTimePicker,
    openFavouriteStartTimePicker: openFavouriteCardioStartTimePicker,
    setStartTime: setCardioStartTime,
    setFavouriteStartTime: setFavouriteCardioStartTime,
    applyLiveRecording: applyLiveRecordingToCardioDraft,
  } = useCardioSessionController({
    cardioSessions: userData.cardioSessions,
    cardioTypes,
    lastSelectedCardioType: userData.lastSelectedCardioType,
    cardioModal,
    cardioFavouritesModal,
    cardioFavouriteEditorModal,
    onUserDataChange: handleUserDataChange,
    onAddCardioSession: addCardioSession,
    onUpdateCardioSession: updateCardioSession,
    onRemoveCardioSession: removeCardioSession,
    onAddCardioFavourite: addCardioFavourite,
    onRemoveCardioFavourite: removeCardioFavourite,
    onRequestConfirmAction: requestConfirmAction,
    onOpenTimePicker: openSessionTimePicker,
  });

  const {
    draft: trainingDraft,
    favouriteDraft: trainingFavouriteDraft,
    editingId: editingTrainingSessionId,
    showFavouritesButton: showTrainingFavouritesButton,
    handleDraftChange: handleTrainingDraftChange,
    handleFavouriteDraftChange: handleTrainingFavouriteDraftChange,
    openAdd: handleTrainingDayClick,
    openEdit: handleEditTrainingSession,
    requestDelete: handleRemoveTrainingSession,
    handleSave: handleTrainingSave,
    handleFavouriteSave: handleTrainingFavouriteSave,
    handleApplyFavourite: handleApplyTrainingFavourite,
    openFavourites: handleOpenTrainingFavourites,
    openFavouritesFromHub: openTrainingFavouritesFromHub,
    openFavouriteEditor: handleCreateTrainingFavourite,
    handleRemoveFavourite: handleRemoveTrainingFavourite,
    openStartTimePicker: openTrainingStartTimePicker,
    openFavouriteStartTimePicker: openFavouriteTrainingStartTimePicker,
    setStartTime: setTrainingStartTime,
    setFavouriteStartTime: setFavouriteTrainingStartTime,
    openDurationPicker: openTrainingDurationPicker,
    openFavouriteDurationPicker: openFavouriteTrainingDurationPicker,
    applyLiveRecording: applyLiveRecordingToTrainingDraft,
  } = useTrainingSessionController({
    trainingSessions: userData.trainingSessions,
    trainingTypes,
    trainingTypeMap: userData.trainingType,
    selectedTrainingType: userData.selectedTrainingType,
    trainingDuration: userData.trainingDuration,
    trainingModal,
    trainingFavouritesModal,
    trainingFavouriteEditorModal,
    onUserDataChange: handleUserDataChange,
    onAddTrainingSession: addTrainingSession,
    onUpdateTrainingSession: updateTrainingSession,
    onRemoveTrainingSession: removeTrainingSession,
    onAddTrainingFavourite: addTrainingFavourite,
    onRemoveTrainingFavourite: removeTrainingFavourite,
    onRequestConfirmAction: requestConfirmAction,
    onOpenTimePicker: openSessionTimePicker,
    onOpenDurationPicker: openDurationPicker,
  });

  const manualFoodEntry = useManualFoodEntry({
    modal: foodEntryModal,
    searchModal: foodSearchModal,
    foodMealType,
    trackerSelectedDate,
    units,
    onAddFoodEntry: addFoodEntry,
    onUpdateFoodEntry: updateFoodEntry,
    onUpdateFoodFavourite: updateFoodFavourite,
  });

  const {
    config: foodNutrientPickerConfig,
    openPicker: openFoodNutrientPicker,
    handleSave: handleFoodNutrientPickerSave,
    handleCancel: handleFoodNutrientPickerCancel,
  } = useFoodNutrientPicker({
    modal: foodNutrientPickerModal,
    values: manualFoodEntry.nutrientValues,
    onChangeField: manualFoodEntry.setNutrientField,
    isEnergyKj: units.energy.isKj,
  });

  const getNutritionData = useCallback(
    () => useEnergyMapStore.getState().userData?.nutritionData,
    []
  );

  const {
    selectedFoodForPortion,
    editingPortionEntry,
    portionInitialGrams,
    customFoods,
    startMealEntryFlow,
    handleLogFoodFromHome,
    handleMealTypeSelect,
    openFoodSearchForMeal,
    handleFoodSearchCancel,
    handleSelectFoodFromSearch,
    handleAddFoodFromPortion,
    handleEditFoodEntry,
    handleSelectRecentFood,
    handleAddCustomFood,
    handleDeleteFoodFavourite,
    handleSaveRecipe,
    handleSelectFoodFavourite,
    checkFoodExistsInFavourites,
    handleEditFoodFavourite,
    handleDeleteFoodEntry,
    handleDeleteMeal,
    handleDeleteFoodEntryFromSearch,
    handleCreateFoodFavourite,
  } = useFoodLoggingFlow({
    mealType: foodMealType,
    setMealType: setFoodMealType,
    trackerSelectedDate,
    onSetTrackerSelectedDate: setTrackerSelectedDate,
    nutritionData,
    getNutritionData,
    recipes,
    foodFavourites,
    cachedFoods,
    units,
    mealTypePickerModal,
    foodSearchModal,
    foodPortionModal,
    onAddFoodEntry: addFoodEntry,
    onUpdateFoodEntry: updateFoodEntry,
    onDeleteFoodEntry: deleteFoodEntry,
    onDeleteMeal: deleteMeal,
    onAddFoodFavourite: addFoodFavourite,
    onUpdateFoodFavourite: updateFoodFavourite,
    onRemoveFoodFavourite: removeFoodFavourite,
    onAddRecipe: addRecipe,
    onUpdateRecipe: updateRecipe,
    onResetManualEntry: manualFoodEntry.reset,
    onOpenManualEdit: manualFoodEntry.openEditEntry,
    onOpenManualRelog: manualFoodEntry.openRelogRecent,
    onOpenManualEditFavourite: manualFoodEntry.openEditFavourite,
  });

  const phaseCreation = usePhaseCreationController({
    modal: phaseCreationModal,
    units,
    bodyFatTrackingEnabled: userData.bodyFatTrackingEnabled,
    userWeight: userData.weight,
    latestWeight: latestWeightEntry?.weight,
    latestBodyFat: latestBodyFatEntry?.bodyFat,
    onCreatePhase: createPhase,
  });

  const handleNavigateToTrackerDate = useCallback(
    (targetDate: DateKey) => {
      setTrackerSelectedDate(targetDate);
      goToScreen(trackerIndex);
    },
    [goToScreen, trackerIndex]
  );

  const phaseDailyLog = usePhaseDailyLogController({
    modal: dailyLogModal,
    selectedPhase,
    nutritionData,
    weightEntries,
    bodyFatEntries,
    onAddDailyLog: addDailyLog,
    onUpdateDailyLog: updateDailyLog,
    onDeleteDailyLog: deleteDailyLog,
    onRequestConfirmAction: requestConfirmAction,
    onNavigateToTrackerDate: handleNavigateToTrackerDate,
  });

  const handleOpenWeightTrackerFromRollingBalance = useCallback(() => {
    dismissEnergyAnalysisContext();
    openWeightTracker();
    hideRollingEnergyBalanceModal();
  }, [
    dismissEnergyAnalysisContext,
    openWeightTracker,
    hideRollingEnergyBalanceModal,
  ]);

  const weightMarkedDates = useMemo(() => {
    const map = new Map<string, string>();
    weightEntries.forEach((entry) => {
      if (entry?.date && Number.isFinite(Number(entry.weight))) {
        map.set(entry.date, units.bodyWeight.format(entry.weight));
      }
    });
    return map;
  }, [units.bodyWeight, weightEntries]);

  const bodyFatMarkedDates = useMemo(() => {
    const map = new Map<string, string>();
    bodyFatEntries.forEach((entry) => {
      if (entry?.date && Number.isFinite(Number(entry.bodyFat))) {
        map.set(entry.date, `${formatBodyFat(entry.bodyFat)}%`);
      }
    });
    return map;
  }, [bodyFatEntries]);

  const heartRateMarkedDates = useMemo(() => {
    const map = new Map<string, string>();
    (userData.heartRateEntries ?? []).forEach((entry) => {
      if (entry?.date && entry.restingHr != null) {
        map.set(entry.date, `${Math.round(entry.restingHr)} bpm`);
      }
    });
    return map;
  }, [userData.heartRateEntries]);

  const handleAddCustomTrainingType = useCallback(
    ({ name, calories }: { name: string; calories: number }) => {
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
    (typeKey: string) => {
      removeTrainingType(typeKey);
    },
    [removeTrainingType]
  );

  const openGoalSheet = goalModal.open;
  const openGoalModal = useCallback(
    (initialGoalKey?: unknown) => {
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

  const openDailyActivityEditor = useCallback(
    (dayType: DayType) => {
      setActivityEditorDay(dayType);
      showDailyActivityEditorModal();
    },
    [showDailyActivityEditorModal]
  );

  const closeDailyActivityEditor = useCallback(() => {
    hideDailyActivityEditorModal();
    setTimeout(() => {
      if (!dailyActivityCustomModal.isOpen) {
        setActivityEditorDay(null);
      }
    }, MODAL_CLOSE_DELAY);
  }, [dailyActivityCustomModal.isOpen, hideDailyActivityEditorModal]);

  const handleDailyActivityPresetSelect = useCallback(
    (dayType: DayType, presetKey: string, multiplier?: number) => {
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
    (dayType: DayType, alreadySelected: boolean) => {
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
        showDailyActivityCustomModal();
      }
    },
    [showDailyActivityCustomModal, handleDailyActivityPresetSelect, userData]
  );

  const handleCustomActivityCancel = useCallback(() => {
    hideDailyActivityCustomModal();
  }, [hideDailyActivityCustomModal]);

  const handleCustomActivitySave = useCallback(
    (percentValue: number) => {
      if (!activityEditorDay) {
        hideDailyActivityCustomModal();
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
      hideDailyActivityCustomModal();
    },
    [
      activityEditorDay,
      customActivityPercent,
      hideDailyActivityCustomModal,
      handleUserDataChange,
      userData,
    ]
  );

  const openDailyNeatOverrideModal = useCallback(() => {
    setDailyNeatOverrideVersion((version) => version + 1);
    showDailyNeatOverrideModal();
  }, [showDailyNeatOverrideModal]);

  const closeDailyNeatOverrideModal = useCallback(() => {
    hideDailyNeatOverrideModal();
  }, [hideDailyNeatOverrideModal]);

  const handleDailyNeatOverrideApply = useCallback(
    ({
      multiplier,
      presetKey,
      label,
    }: {
      multiplier: number;
      presetKey: string;
      label: string;
    }) => {
      if (!Number.isFinite(Number(multiplier))) {
        return;
      }

      setDailyNeatOverride(getTodayDateKey(), { multiplier, presetKey, label });
      hideDailyNeatOverrideModal();
    },
    [hideDailyNeatOverrideModal, setDailyNeatOverride]
  );

  const handleDailyNeatOverrideClear = useCallback(() => {
    setDailyNeatOverride(getTodayDateKey(), null);
    hideDailyNeatOverrideModal();
  }, [hideDailyNeatOverrideModal, setDailyNeatOverride]);

  // --- Heart rate handlers -------------------------------------------------
  // The modal hooks' functions are stable (useCallback) while the returned
  // object is not, so callbacks depend on the functions themselves.
  const { open: openHeartRateTrackerModal } = heartRateTrackerModal;

  const openHeartRateTracker = useCallback(() => {
    openHeartRateTrackerModal();
  }, [openHeartRateTrackerModal]);

  const getHeartRateEntries = useCallback(
    () => useEnergyMapStore.getState().userData.heartRateEntries,
    []
  );

  const saveManualRestingHeartRate = useCallback<
    EnergyMapActions['setManualRestingHeartRate']
  >((dateKey, bpmOrNull) => {
    useEnergyMapStore.getState().setManualRestingHeartRate(dateKey, bpmOrNull);
  }, []);

  const {
    entry: restingHeartRateEntry,
    openAdd: openRestingHeartRateEntry,
    openEdit: editRestingHeartRateEntry,
    handleSave: handleRestingHeartRateSave,
    handleDelete: handleRestingHeartRateDelete,
    handleDateChange: handleRestingHeartRateDateChange,
    handleBpmChange: handleRestingHeartRateBpmChange,
  } = useRestingHeartRateEntry({
    modal: restingHeartRateEntryModal,
    getHeartRateEntries,
    onSaveManualRestingHeartRate: saveManualRestingHeartRate,
    onRequestConfirmAction: requestConfirmAction,
  });

  const handleEditMeasurementFromCalendar = useCallback(
    (
      entryOrDate: Parameters<
        NonNullable<CalendarProps['onEditMeasurement']>
      >[0]
    ) => {
      if (typeof entryOrDate === 'string') {
        editRestingHeartRateEntry(entryOrDate);
      } else if (measurementHistoryMetric === 'bodyFat') {
        openBodyFatEdit(entryOrDate);
      } else {
        openWeightEdit(entryOrDate);
      }
    },
    [
      openBodyFatEdit,
      editRestingHeartRateEntry,
      measurementHistoryMetric,
      openWeightEdit,
    ]
  );

  const handleAddMeasurementFromCalendar = useCallback(
    (dateKey: string) => {
      if (measurementHistoryMetric === 'bodyFat') {
        openBodyFatAdd(dateKey);
      } else if (measurementHistoryMetric === 'heartRate') {
        openRestingHeartRateEntry(dateKey);
      } else {
        openWeightAdd(dateKey);
      }
    },
    [
      openBodyFatAdd,
      measurementHistoryMetric,
      openRestingHeartRateEntry,
      openWeightAdd,
    ]
  );

  const { liveRecordingKind, openLiveHeartRate, handleLiveRecordingFinish } =
    useLiveHeartRateFlow({
      isLoaded,
      modal: liveHeartRateModal,
      onApplyCardioRecording: applyLiveRecordingToCardioDraft,
      onApplyTrainingRecording: applyLiveRecordingToTrainingDraft,
      onRequestConfirmAction: requestConfirmAction,
    });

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
      maxHeartRatePicker: showMaxHeartRatePickerModal,
      vo2MaxPicker: showVo2MaxPickerModal,
      heartRateSensor: showHeartRateSensorPairingModal,
      heartRateZonesInfo: showHeartRateZonesInfoModal,
    }),
    [
      openHeartRateTracker,
      openRestingHeartRateEntry,
      showMaxHeartRatePickerModal,
      showVo2MaxPickerModal,
      showHeartRateSensorPairingModal,
      showHeartRateZonesInfoModal,
    ]
  );

  const {
    selectedBreakdownRequest,
    breakdownRequestDateKey,
    isHistoricalBreakdownRequest,
    historicalSnapshotGoal,
    historicalBreakdownIsTrainingDay,
    quickEstimateTefContext,
    defaultAdaptiveThermogenesisMode,
    defaultCustomTdeeModifierContext,
    selectedRangeData,
    isSelectedRange,
    liveStepData,
    effectiveTrackerStepRange,
    healthSyncConnected,
    activeTargetResolution,
    activeTargetCue,
    isExplicitStepRangeSelected,
    selectedCalorieTargetData,
    trackerDayCalorieTarget,
    stepRangeDetailsBySteps,
    calorieTargetOptions,
    openCalorieBreakdown,
    openTodayCalorieBreakdown,
    handleOpenDayLedgerBreakdown,
    closeCalorieBreakdown,
    openGoalCalorieBreakdown,
    handleOpenBreakdownFromGoalModal,
    handleOpenGoalModalFromBreakdown,
    handleCalorieTargetSelect,
    handleSelectActiveStepRange,
  } = useCalorieTargetAndBreakdown({
    userData,
    bmr,
    cardioTypes,
    trainingTypes,
    trainingSessions,
    stepEntries,
    stepGoal,
    nutritionData,
    heartRateProfile,
    isGoalLockedByActivePhase,
    activePhaseId,
    todayDateKey,
    trackerSelectedDate,
    selectedDay,
    selectedGoal,
    healthConnect,
    calculateTargetForGoal,
    setCalorieTargetSelection,
    calorieBreakdownModal,
    goalModal,
    openGoalModal,
    setTempSelectedGoal,
  });

  useEffect(() => {
    setHealthSyncConnected(healthSyncConnected);
  }, [healthSyncConnected, setHealthSyncConnected]);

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
    showStepTrackerModal();
  }, [showStepTrackerModal]);

  const {
    open: openCalorieStatsTrackerModal,
    requestClose: closeCalorieStatsTrackerModal,
  } = calorieStatsTrackerModal;
  const openCalorieStatsTracker = useCallback(() => {
    openCalorieStatsTrackerModal();
  }, [openCalorieStatsTrackerModal]);
  // Calorie Stats and the food calendar link to each other. If the other one is
  // already open underneath, the link goes back to it instead of stacking more.
  const handleOpenStatsFromCalendar = () => {
    if (calorieStatsTrackerModal.isOpen) {
      calendarModal.requestClose();
    } else {
      openCalorieStatsTracker();
    }
  };
  const handleOpenCalendarFromStats = (dateKey: string) => {
    showCalendarMonthOf(dateKey);
    if (calendarModal.isOpen) {
      closeCalorieStatsTrackerModal();
    } else {
      setCalendarModalMode('tracker');
      openCalendarModal();
    }
  };
  // Picking a day in either one makes both give way to the Tracker.
  const handleOpenStatsDay = (date: DateKey) => {
    handleNavigateToTrackerDate(date);
    closeCalorieStatsTrackerModal();
    if (calendarModal.isOpen) {
      calendarModal.requestClose();
    }
  };

  const {
    tempAge,
    openAgeModal,
    handleAgeSave,
    tempHeight,
    openHeightModal,
    handleHeightSave,
    tempEpocWindowValue,
    openEpocWindowPickerModal,
    handleEpocWindowSave,
    handleEpocWindowCancel,
    tempCustomTdeeModifierPercent,
    openCustomTdeeModifierPickerModal,
    handleCustomTdeeModifierSave,
    handleCustomTdeeModifierCancel,
    tempMacroRecommendationSplit,
    tempMacroLocks,
    openMacroPickerModal,
    handleMacroPickerChange,
    handleMacroLocksChange,
    handleMacroPickerSave,
    handleToggleSmartTefLiveTargetMode,
    openStepGoalPicker,
    handleStepGoalSave,
  } = useProfilePickersController({
    userData,
    ageModal,
    heightModal,
    epocWindowPickerModal,
    customTdeeModifierPickerModal,
    macroPickerModal,
    stepGoalPickerModal,
    onUserDataChange: handleUserDataChange,
    onSetStepGoal: setStepGoal,
  });

  // Handle opening manual entry from search modal
  const handleOpenManualEntry = manualFoodEntry.openAdd;

  const { isOpen: isCalorieMapOpen, isClosing: isCalorieMapClosing } =
    calorieMapModal;

  const handleGoalSave = useCallback(() => {
    if (isGoalLockedByActivePhase) {
      hideGoalModal();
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
    hideGoalModal();
  }, [
    goalDurationDays,
    hideGoalModal,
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
      goalSwitchUndo.previousGoalChangedAt ?? undefined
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

  const handleTimePickerSave = useCallback(
    (value: string) => {
      const normalizedValue = normalizeTimeOfDay(value, '12:00');
      setTempTimePickerValue(normalizedValue);

      if (timePickerTarget === 'training') {
        setTrainingStartTime(normalizedValue);
      } else if (timePickerTarget === 'favourite-training') {
        setFavouriteTrainingStartTime(normalizedValue);
      } else if (timePickerTarget === 'cardio') {
        setCardioStartTime(normalizedValue);
      } else if (timePickerTarget === 'favourite-cardio') {
        setFavouriteCardioStartTime(normalizedValue);
      } else if (timePickerTarget === 'notification-time') {
        notificationTimePickerCallbackRef.current?.(normalizedValue);
      }

      notificationTimePickerCallbackRef.current = null;
      setTimePickerTarget(null);
      hideTimePickerModal();
    },
    [
      setCardioStartTime,
      setFavouriteCardioStartTime,
      setFavouriteTrainingStartTime,
      setTrainingStartTime,
      hideTimePickerModal,
      timePickerTarget,
    ]
  );

  const handleTimePickerCancel = useCallback(() => {
    setTimeout(() => {
      setTempTimePickerValue('12:00');
      setTimePickerTitle('Select Time');
    }, MODAL_CLOSE_DELAY);
    notificationTimePickerCallbackRef.current = null;
    setTimePickerTarget(null);
    hideTimePickerModal();
  }, [hideTimePickerModal]);

  const openNotificationTimePicker = useCallback(
    ({ title, value, onSave }: Partial<TimePickerRequest> = {}) => {
      setTempTimePickerValue(normalizeTimeOfDay(value, '09:00'));
      setTimePickerTitle(title || 'Select Time');
      notificationTimePickerCallbackRef.current =
        typeof onSave === 'function' ? onSave : null;
      setTimePickerTarget('notification-time');
      showTimePickerModal();
    },
    [showTimePickerModal]
  );

  const handleDurationPickerCancel = useCallback(() => {
    durationPickerOnSaveRef.current = null;
    hideDurationPickerModal();
  }, [hideDurationPickerModal]);

  const handleDurationPickerSave = useCallback(
    (nextDuration: number) => {
      if (typeof durationPickerOnSaveRef.current === 'function') {
        durationPickerOnSaveRef.current(nextDuration);
      }
      durationPickerOnSaveRef.current = null;
      hideDurationPickerModal();
    },
    [hideDurationPickerModal]
  );

  const handlePhaseClick = useCallback((phase: { id: EntityId } | null) => {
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
    (hub: string) => {
      setActiveActivityHub(
        hub === 'steps' || hub === 'workout' || hub === 'cardio' ? hub : null
      );
      goToScreen(activityIndex);
    },
    [activityIndex, goToScreen]
  );

  const openActivitySettingsFromActivity = useCallback(() => {
    setSettingsPage('activity');
    showSettingsModal();
  }, [showSettingsModal]);

  const handleBackToActivity = useCallback(() => {
    setActiveActivityHub(null);
  }, []);

  const openStepsHub = useCallback(() => setActiveActivityHub('steps'), []);
  const openWorkoutHub = useCallback(() => setActiveActivityHub('workout'), []);
  const openCardioHub = useCallback(() => setActiveActivityHub('cardio'), []);

  const heroActionOpeners = useMemo(
    () => ({
      calories: handleLogFoodFromHome,
      caloriesLeft: handleLogFoodFromHome,
      protein: handleLogFoodFromHome,
      steps: openStepTracker,
      deficit: openTodayDayLedger,
      balance7d: showRollingEnergyBalanceModal,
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
      openWeightTracker,
      openBodyFatTracker,
      openHeartRateTracker,
      openStepTracker,
      openTodayCalorieBreakdown,
      openTodayDayLedger,
      showRollingEnergyBalanceModal,
    ]
  );

  // Notification tap deep-link router (Layer 1 local + Layer 2 remote push).
  const handleJumpTrackerToToday = useCallback(() => {
    setTrackerSelectedDate(getTodayDateKey());
  }, []);

  const handleNotificationAction = useCallback(
    (extra?: NotificationExtra) => {
      const route = extra?.route;
      if (!route) {
        return;
      }

      switch (route) {
        case NOTIFICATION_ROUTES.OPEN_WEIGHT_ENTRY:
          openWeightAdd(normalizeDateKey(extra.dateKey));
          break;
        case NOTIFICATION_ROUTES.OPEN_BODY_FAT_ENTRY:
          openBodyFatAdd(normalizeDateKey(extra.dateKey));
          break;
        case NOTIFICATION_ROUTES.OPEN_FOOD_SEARCH:
          openFoodSearchForMeal(
            (typeof extra.mealType === 'string' && extra.mealType) || 'lunch'
          );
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
          showRollingEnergyBalanceModal();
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
          showSettingsModal();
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
      openBodyFatAdd,
      openWeightAdd,
      openCardioModal,
      openDailyNeatOverrideModal,
      openFoodSearchForMeal,
      openLiveHeartRate,
      openStepTracker,
      showRollingEnergyBalanceModal,
      showSettingsModal,
    ]
  );

  useNotifications({
    isLoaded,
    onAction: handleNotificationAction,
    todayCalorieTarget: selectedCalorieTargetData.targetCalories,
  });

  const handleSelectTrackerDate = useCallback((nextDate: DateKey) => {
    const todayKey = getTodayDateString();
    if (!nextDate || nextDate > todayKey) {
      return;
    }
    setTrackerSelectedDate(nextDate);
  }, []);

  // Phase insights handlers
  // Phase insights modal removed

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
    showConfirmActionModal();
  }, [selectedPhase, archivePhase, showConfirmActionModal]);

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
    showConfirmActionModal();
  }, [selectedPhase, deletePhase, showConfirmActionModal]);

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
    showConfirmActionModal();
  }, [showConfirmActionModal, updateCachedFoods]);

  // Settings -> Integrations -> Your data -> Import. The file was already read
  // and validated by the Settings page; this is the destructive-action gate. The
  // result goes back through `onResult` because the confirm modal itself closes
  // as soon as the callback is invoked.
  const handleImportData = useCallback(
    (
      {
        data,
        sessionDetails,
        summary,
      }: {
        data: ImportArgs[0];
        sessionDetails: ImportArgs[1];
        summary: FullExportSummary;
      },
      onResult?: (applied: boolean) => void
    ) => {
      setConfirmActionTitle('Replace all your data?');
      setConfirmActionDescription(
        `This replaces everything in the app with the contents of this file (${describeFullExportSummary(summary)}). Your current data on this device will be lost, so export it first if you want to keep a copy.`
      );
      setConfirmActionLabel('Replace');
      setConfirmActionTone('danger');
      setConfirmActionCallback(() => async () => {
        const applied = await importUserData(data, sessionDetails);
        if (applied) {
          // A phase opened from the old Logbook would be a dangling copy.
          setSelectedPhaseId(null);
        }
        onResult?.(applied);
      });
      showConfirmActionModal();
    },
    [showConfirmActionModal, importUserData]
  );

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
          onOpenCalorieMap={showCalorieMapModal}
          onOpenStepsInfo={showStepsInfoModal}
          onOpenStepGoalPicker={openStepGoalPicker}
          onOpenActivityCalendar={openActivityCalendar}
          onOpenActivityDay={handleOpenActivityDay}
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
          onOpenTrainingInfo={showTrainingInfoModal}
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
          onOpenCardioInfo={showCardioInfoModal}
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
    showCalorieMapModal,
    showCardioInfoModal,
    cardioTypes,
    handleEditCardioSession,
    handleEditTrainingSession,
    handleOpenActivityDay,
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
    showStepsInfoModal,
    showTrainingInfoModal,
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
        onAddLog={phaseDailyLog.openAdd}
        onEditLog={phaseDailyLog.openEdit}
        onArchive={handleArchivePhase}
        onDelete={handleDeletePhase}
      />
    );
  }, [
    handleArchivePhase,
    handleDeletePhase,
    nutritionData,
    phaseDailyLog.openAdd,
    phaseDailyLog.openEdit,
    selectedPhase,
    weightEntries,
  ]);

  const selectedDateMealTypeItemCounts = useMemo(() => {
    const dateData = nutritionData?.[trackerSelectedDate] || {};
    const counts: Record<string, number> = {};
    for (const mealTypeId of MEAL_TYPE_ORDER) {
      counts[mealTypeId] = Array.isArray(dateData[mealTypeId])
        ? dateData[mealTypeId].length
        : 0;
    }
    return counts;
  }, [nutritionData, trackerSelectedDate]);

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
  const screenContent: Record<ScreenKey, JSX.Element> = {
    [SCREEN_KEYS.LOGBOOK]: (
      <LogbookScreen
        phases={phases}
        weightEntries={weightEntries}
        nutritionData={nutritionData}
        activePhaseId={selectedPhase?.id ?? null}
        detailContent={phaseDetailContent}
        onBack={handleBackToLogbook}
        onCreatePhase={phaseCreation.open}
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
        activeTargetCue={activeTargetCue}
        onTargetToleranceKcal={userData.onTargetToleranceKcal}
        onOpenCalorieMap={showCalorieMapModal}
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
        healthSyncConnected={healthSyncConnected}
        activeTargetResolution={activeTargetResolution}
        activeTargetCue={activeTargetCue}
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
        liveStepData={liveStepData}
        healthConnectStatus={healthConnect.status}
        healthConnectLoading={healthConnect.isLoading}
        healthConnectError={healthConnect.error}
        onConnectHealth={healthConnect.connect}
        onRefreshSteps={healthConnect.refresh}
        onOpenBreakdown={openCalorieBreakdown}
        onOpenStepTracker={openStepTracker}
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
        onOpenWeightTracker={trackerCrossfade.openWeight}
        bodyFatEntries={bodyFatEntries}
        bodyFatTrackingEnabled={userData.bodyFatTrackingEnabled}
        onOpenBodyFatTracker={trackerCrossfade.openBodyFat}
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
      {/* The backdrop as it was before the page jumped to another scroll
          position; useScrollJumpCover shows it for the crossfade. */}
      <div
        ref={veilRef}
        aria-hidden="true"
        className="invisible absolute inset-x-0 top-0 -z-1 h-lvh max-h-full overflow-hidden pointer-events-none"
      >
        <div className="app-backdrop" />
      </div>

      {/* Status bar vignette overlay */}
      <div
        className="status-bar-vignette"
        data-hidden={isAnyModalOpen}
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
        {/* Top header zone: eyebrow + fused actions + tappable companion pill */}
        <div ref={headerRef}>
          <AppHeader
            activeScreen={visibleScreen}
            activeScreenKey={screenOrder[visibleScreen]}
            screenCount={screenTabs.length}
            loopScreens={loopScreens}
            nutritionData={nutritionData}
            trackerSelectedDate={trackerSelectedDate}
            calorieTargetCalories={trackerDayCalorieTarget}
            todayCalorieTargetCalories={
              selectedCalorieTargetData?.targetCalories
            }
            onTargetToleranceKcal={userData.onTargetToleranceKcal}
            weightEntries={weightEntries}
            todaySnapshot={todaySnapshot}
            dailySnapshots={userData.dailySnapshots}
            selectedGoal={selectedGoal}
            goalChangedAt={userData.goalChangedAt}
            adaptiveThermogenesisEnabled={userData.adaptiveThermogenesisEnabled}
            adaptiveThermogenesisSmartMode={
              userData.adaptiveThermogenesisSmartMode
            }
            adaptiveThermogenesisSmoothingEnabled={
              userData.adaptiveThermogenesisSmoothingEnabled
            }
            adaptiveThermogenesisSmoothingMethod={
              userData.adaptiveThermogenesisSmoothingMethod
            }
            adaptiveThermogenesisSmoothingWindowDays={
              userData.adaptiveThermogenesisSmoothingWindowDays
            }
            showSwipeHint={!hasSeenSwipeHint && !isAnyModalOpen}
            onDismissSwipeHint={markSwipeHintSeen}
            onOpenNotifications={openNotificationsModal}
            onOpenSettings={openSettingsModal}
            onOpenLiveHeartRate={openLiveHeartRate}
            onJumpTrackerToToday={handleJumpTrackerToToday}
            onOpenYesterdayLedger={handleOpenDayLedgerDetail}
            onOpenDayLedgerCalendar={openDayLedgerCalendar}
            onOpenTodayBreakdown={openTodayCalorieBreakdown}
            onOpenCalorieMap={showCalorieMapModal}
            onOpenRollingEnergyBalance={showRollingEnergyBalanceModal}
          />
        </div>

        <div className="relative">
          <div
            ref={viewportRef}
            className="relative -mx-4 md:-mx-6 overflow-x-clip touch-pan-y cursor-grab active:cursor-grabbing"
            {...handlers}
          >
            {/* Clipped sideways only: a slide leaving a scrolled page reaches up
                over the header's space while it slides out. */}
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
            <ScrollJumpContext.Provider value={coverScrollJump}>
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
            </ScrollJumpContext.Provider>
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
            onOpenCalorieMap={
              isCalorieMapOpen && !isCalorieMapClosing
                ? undefined
                : showCalorieMapModal
            }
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

      <InfoModalsLayer
        modals={{
          bmr: bmrModal,
          tef: tefInfoModal,
          adaptiveThermogenesis: adaptiveThermogenesisInfoModal,
          rollingEnergyBalance: rollingEnergyBalanceInfoModal,
          epoc: epocInfoModal,
          customTdeeModifier: customTdeeModifierInfoModal,
          neat: neatInfoModal,
          steps: stepsInfoModal,
          training: trainingInfoModal,
          cardio: cardioInfoModal,
          goal: goalInfoModal,
          bmi: bmiModal,
          ffmi: ffmiModal,
          heartRateZones: heartRateZonesInfoModal,
        }}
        userData={userData}
        bmr={bmr}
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

      <AgePickerModal
        isOpen={ageModal.isOpen}
        isClosing={ageModal.isClosing}
        value={tempAge}
        onCancel={ageModal.requestClose}
        onSave={handleAgeSave}
      />

      <HeightPickerModal
        isOpen={heightModal.isOpen}
        isClosing={heightModal.isClosing}
        value={tempHeight}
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
            onClose={trackerCrossfade.closeWeight}
            onAddEntry={weightEntry.openAdd}
            onEditEntry={weightEntry.openEdit}
            onOpenHistory={openWeightHistory}
            onImport={openWeightImport}
            canSwitchToBodyFat={userData.bodyFatTrackingEnabled}
            onSwitchToBodyFat={trackerCrossfade.switchToBodyFat}
            fadeIn={trackerCrossfade.fadeIn.weight}
            onEntered={trackerCrossfade.handleWeightEntered}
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
              onClose={trackerCrossfade.closeBodyFat}
              onAddEntry={bodyFatEntry.openAdd}
              onEditEntry={bodyFatEntry.openEdit}
              onOpenHistory={openBodyFatHistory}
              onImport={openBodyFatImport}
              onSwitchToWeight={trackerCrossfade.switchToWeight}
              fadeIn={trackerCrossfade.fadeIn.bodyFat}
              onEntered={trackerCrossfade.handleBodyFatEntered}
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
              isExplicitStepRangeSelected ? effectiveTrackerStepRange : null
            }
            stepGoal={stepGoal}
            calorieTargetOptions={calorieTargetOptions}
            selectedCalorieTargetKey={selectedCalorieTargetData.key}
            currentTargetCalories={selectedCalorieTargetData.targetCalories}
            activeTargetResolution={activeTargetResolution}
            activeTargetCue={activeTargetCue}
            healthSyncConnected={healthSyncConnected}
            onSelectCalorieTarget={handleCalorieTargetSelect}
            pinnedCalorieTargets={pinnedCalorieTargets}
            onTogglePinnedCalorieTarget={togglePinnedCalorieTarget}
            onTargetToleranceKcal={userData.onTargetToleranceKcal}
            quickEstimateTefContext={quickEstimateTefContext}
            adaptiveThermogenesisMode={defaultAdaptiveThermogenesisMode}
            onManageStepRanges={stepRangesModal.open}
            onOpenBreakdown={openCalorieBreakdown}
            rangeDetailsBySteps={stepRangeDetailsBySteps}
            isSelectedRange={isSelectedRange}
            liveStepData={liveStepData}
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
            onOpenCalorieMap={showCalorieMapModal}
            onToggleSmartTefLiveTargetMode={handleToggleSmartTefLiveTargetMode}
            onCancel={macroPickerModal.requestClose}
            onSave={handleMacroPickerSave}
          />
        </Suspense>
      )}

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
        mode={weightEntry.mode}
        date={weightEntry.date}
        weight={weightEntry.value}
        canDelete={weightEntries.length > 1}
        isDateLocked={weightEntry.isDateLocked}
        markedDates={weightMarkedDates}
        error={weightEntry.error}
        onDateChange={weightEntry.handleDateChange}
        onWeightChange={weightEntry.handleValueChange}
        onCancel={weightEntryModal.requestClose}
        onSave={weightEntry.handleSave}
        onDelete={
          weightEntry.mode === 'edit' ? weightEntry.handleDelete : undefined
        }
      />

      {userData.bodyFatTrackingEnabled && (
        <BodyFatEntryModal
          isOpen={bodyFatEntryModal.isOpen}
          isClosing={bodyFatEntryModal.isClosing}
          mode={bodyFatEntry.mode}
          date={bodyFatEntry.date}
          bodyFat={bodyFatEntry.value}
          canDelete={bodyFatEntries.length > 1}
          isDateLocked={bodyFatEntry.isDateLocked}
          markedDates={bodyFatMarkedDates}
          error={bodyFatEntry.error}
          onDateChange={bodyFatEntry.handleDateChange}
          onBodyFatChange={bodyFatEntry.handleValueChange}
          onCancel={bodyFatEntryModal.requestClose}
          onSave={bodyFatEntry.handleSave}
          onDelete={
            bodyFatEntry.mode === 'edit' ? bodyFatEntry.handleDelete : undefined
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
                    goToScreen: (screenKey: ScreenKey) => {
                      const targetIndex = screenOrder.indexOf(screenKey);
                      if (targetIndex < 0) return;
                      setSettingsPage(SETTINGS_HOME_PAGE);
                      settingsModal.requestClose();
                      goToScreen(targetIndex);
                    },
                    setSelectedDate: (dateKey: unknown) => {
                      const normalized = normalizeDateKey(dateKey);
                      if (!normalized) return;
                      setSettingsPage(SETTINGS_HOME_PAGE);
                      settingsModal.requestClose();
                      setTrackerSelectedDate(normalized);
                      goToScreen(trackerIndex);
                    },
                    modalOpeners: {
                      weightTracker: trackerCrossfade.openWeight,
                      bodyFatTracker: trackerCrossfade.openBodyFat,
                      stepTracker: openStepTracker,
                      goal: openGoalModal,
                      macroPicker: openMacroPickerModal,
                      heartRateTracker: openHeartRateTracker,
                      phaseCreation: phaseCreation.open,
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
                manageWeight: trackerCrossfade.openWeight,
                manageBodyFat: trackerCrossfade.openBodyFat,
                dailyActivity: openDailyActivityEditor,
                epocWindowPicker: openEpocWindowPickerModal,
                customTdeeModifierPicker: openCustomTdeeModifierPickerModal,
                stepGoalPicker: openStepGoalPicker,
                stepLengthPicker: stepLengthPickerModal.open,
                goalPicker: openGoalModal,
                calorieMap: showCalorieMapModal,
                macroPicker: openMacroPickerModal,
                clearCachedFoods: handleClearCachedFoods,
                importHub: openImportHub,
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

      {(importHubModal.isOpen || importHubModal.isClosing) && (
        <Suspense fallback={null}>
          <ImportHubModal
            isOpen={importHubModal.isOpen}
            isClosing={importHubModal.isClosing}
            onClose={importHubModal.requestClose}
            initialKind={importHubKind}
            onRestoreBackup={handleImportData}
            onRequestConfirm={requestConfirmAction}
            onManageAccess={
              isAndroid() ? healthConnect.openSettings : undefined
            }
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
          isExplicitStepRangeSelected ? effectiveTrackerStepRange : null
        }
        onSelectActiveRange={handleSelectActiveStepRange}
        onAddRange={addStepRange}
        onRemoveRange={removeStepRange}
        onReplaceRanges={setStepRanges}
        onClose={stepRangesModal.requestClose}
      />

      {(trainingModal.isOpen || trainingModal.isClosing) && (
        <Suspense fallback={null}>
          <QuickTrainingModal
            isOpen={trainingModal.isOpen}
            isClosing={trainingModal.isClosing}
            trainingTypes={trainingTypes}
            session={trainingDraft}
            onChange={handleTrainingDraftChange}
            onAddCustomTrainingType={handleAddCustomTrainingType}
            onDeleteCustomTrainingType={handleDeleteCustomTrainingType}
            onDurationClick={openTrainingDurationPicker}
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
          <QuickCardioModal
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
          <QuickCardioModal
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
          <QuickTrainingModal
            isOpen={trainingFavouriteEditorModal.isOpen}
            isClosing={trainingFavouriteEditorModal.isClosing}
            mode="favourite"
            trainingTypes={trainingTypes}
            session={trainingFavouriteDraft}
            onChange={handleTrainingFavouriteDraftChange}
            onAddCustomTrainingType={handleAddCustomTrainingType}
            onDeleteCustomTrainingType={handleDeleteCustomTrainingType}
            onDurationClick={openFavouriteTrainingDurationPicker}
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

      <PhaseModalsLayer
        phaseCreation={phaseCreation}
        phaseDailyLog={phaseDailyLog}
        modals={{
          phaseCreation: phaseCreationModal,
          templatePicker: templatePickerModal,
          dailyLog: dailyLogModal,
        }}
        userData={userData}
        latestWeight={latestWeightEntry?.weight}
        latestBodyFat={latestBodyFatEntry?.bodyFat}
        weightEntries={weightEntries}
        bodyFatEntries={bodyFatEntries}
        nutritionData={nutritionData}
        onManageWeight={trackerCrossfade.openWeight}
        onManageBodyFat={trackerCrossfade.openBodyFat}
      />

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
            onSelectDate={(date) => {
              handleSelectTrackerDate(date);
              if (calorieStatsTrackerModal.isOpen) {
                closeCalorieStatsTrackerModal();
              }
            }}
            onOpenStats={handleOpenStatsFromCalendar}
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
            onOpenStepTracker={openStepTracker}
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
            onOpenDayLedger={handleSwitchToDayLedger}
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
            liveTargetCalories={selectedCalorieTargetData?.targetCalories}
            onOpenDay={handleOpenStatsDay}
            onOpenCalendar={handleOpenCalendarFromStats}
            onEditCalorieTarget={showCalorieMapModal}
            onEditMacroTargets={openMacroPickerModal}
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
            neatOverride={
              dayLedgerSelectedDate
                ? (userData.dailyNeatOverrides?.[dayLedgerSelectedDate] ?? null)
                : null
            }
            phaseLogV2={userData.phaseLogV2 ?? null}
            onSelectDate={setDayLedgerSelectedDate}
            onOpenBreakdown={handleOpenDayLedgerBreakdown}
            onOpenActivityDay={handleSwitchToActivityDay}
          />
        </Suspense>
      )}
      <FoodEntryModal
        isOpen={foodEntryModal.isOpen}
        isClosing={foodEntryModal.isClosing}
        onClose={foodEntryModal.requestClose}
        onSave={manualFoodEntry.handleSave}
        onSaveAsFavourite={(favourite) => {
          addFoodFavourite(favourite);
        }}
        onCheckFoodExists={checkFoodExistsInFavourites}
        foodName={manualFoodEntry.name}
        setFoodName={manualFoodEntry.setName}
        calories={manualFoodEntry.calories}
        protein={manualFoodEntry.protein}
        carbs={manualFoodEntry.carbs}
        fats={manualFoodEntry.fats}
        fiber={manualFoodEntry.fiber}
        sodium={manualFoodEntry.sodium}
        saturatedFats={manualFoodEntry.saturatedFats}
        sugars={manualFoodEntry.sugars}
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
        isEditing={manualFoodEntry.mode === 'edit'}
      />

      <MealTypePickerModal
        isOpen={mealTypePickerModal.isOpen}
        isClosing={mealTypePickerModal.isClosing}
        onClose={mealTypePickerModal.requestClose}
        onSelect={handleMealTypeSelect}
        mealTypeItemCounts={selectedDateMealTypeItemCounts}
        dateKey={trackerSelectedDate}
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
            mealTypeItemCounts={selectedDateMealTypeItemCounts}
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
