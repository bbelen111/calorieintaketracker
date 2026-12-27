import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Reorder, useDragControls } from 'framer-motion';
import {
  ChevronsUpDown,
  Mars,
  Venus,
  ChevronRight,
  GripVertical,
  Heart,
  Info,
  RotateCcw,
  UserRound,
  Palette,
  Activity,
  SlidersHorizontal,
  Type,
  Rows2,
  Rows3,
  Rows4,
  MonitorSmartphone,
  Sparkles,
  Feather,
  CircleOff,
  UtensilsCrossed,
  ChartPie,
  Trash2,
  LayoutGrid,
  Dumbbell,
  BedDouble,
  Plug,
  Footprints,
  HeartPulse,
  RefreshCw,
  Download,
  Upload,
  Share2,
  Bell,
  Ruler,
  PanelBottom,
  Settings2,
  Lock,
  Wrench,
} from 'lucide-react';
import {
  DEV_TOOLS_COMPILED,
  DEV_TOOLS_ENABLED,
} from '../../../../dev/devToolsFlag.ts';
import { NavigationSettingsSection } from './NavigationSettingsSection.tsx';
import { UnitsSettingsSection } from './UnitsSettingsSection.tsx';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { NotificationsSettingsSection } from './NotificationsSettingsSection.tsx';
import {
  HeroMetricPickerPage,
  HomeLayoutSettingsSection,
} from './HomeLayoutSettingsSection.tsx';
import {
  HOME_LAYOUT_PAGE,
  SETTINGS_HOME_PAGE,
  getSettingsPageDepth,
  makeHomeSlotPickerPage,
  parseHomeSlotPickerPage,
} from '../../../../utils/settings/settingsNavigation.ts';
import {
  DEFAULT_ACTIVITY_MULTIPLIERS,
  getActivityPresetByKey,
} from '../../../../constants/activity/activityPresets.ts';
import {
  ACTIVITY_HERO_DEFINITIONS,
  ACTIVITY_HERO_KEYS,
  DEFAULT_ACTIVITY_HERO_ORDER,
  isSameActivityHeroOrder,
  moveActivityHero,
  normalizeActivityHeroOrder,
} from '../../../../constants/activity/activityHeroes.ts';
import {
  STEP_PACE_PRESETS,
  estimateAutoStepLengthCm,
  getStepPaceOption,
  normalizeCustomStepLengthCm,
  normalizeStepPace,
} from '../../../../constants/activity/stepBurn.ts';
import {
  getStepCaloriesDetails,
  resolveCalorieTargetSteps,
} from '../../../../utils/calculations/steps.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import { FullscreenBackButton } from '../../common/FullscreenHeaderButtons.tsx';
import {
  formatDateLabel,
  normalizeDateKey,
} from '../../../../utils/measurements/weight.ts';
import { formatBodyFat } from '../../../../utils/measurements/bodyFat.ts';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  sanitizeAge,
  sanitizeHeight,
} from '../../../../utils/measurements/profile.ts';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import {
  DENSITY_OPTIONS,
  FONT_SCALE_OPTIONS,
  normalizeFontScaleKey,
  normalizeUiDensityKey,
} from '../../../../constants/appearance/uiScale.ts';
import {
  MOTION_PREFERENCE_OPTIONS,
  normalizeMotionPreferenceKey,
} from '../../../../constants/appearance/motion.ts';
import {
  BACKDROP_STYLE_OPTIONS,
  normalizeBackdropStyleKey,
} from '../../../../constants/appearance/backdrop.ts';
import {
  HOME_HERO_STYLE_OPTIONS,
  normalizeHomeHeroStyleKey,
} from '../../../../constants/appearance/homeHeroStyle.ts';
import {
  ON_TARGET_TOLERANCE_OPTIONS,
  normalizeOnTargetTolerance,
} from '../../../../constants/goals/onTarget.ts';
import { goals as GOAL_DEFINITIONS } from '../../../../constants/goals/goals.ts';
import { describeActiveGoalTarget } from '../../../../utils/units/goalDescription.ts';
import {
  formatIntakeRange,
  judgeIntakeAgainstTarget,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import { getAdaptiveThermogenesisSmartModeDataStatus } from '../../../../utils/calculations/adaptiveThermogenesis.ts';
import {
  DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT,
  clampCustomTdeeModifierPercent,
  formatCustomTdeeModifierPercent,
} from '../../../../utils/calculations/customTdeeModifier.ts';
import { SettingsReveal } from './SettingsReveal.tsx';
import {
  normalizeMacroLocks,
  normalizeMacroRecommendationSplit,
} from '../../../../utils/calculations/macroRecommendations.ts';
import {
  FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS,
  normalizeFoodSearchDefaultEntry,
} from '../pickers/MealTypePickerModal.tsx';
import {
  HealthConnectStatus,
  getHealthSourceName,
} from '../../../../constants/health/healthSources.ts';
import {
  connectHeartRateSync,
  disconnectHeartRateSync,
  refreshHeartRateSync,
  useHeartRateSyncState,
} from '../../../../services/heartRateSync.ts';
import { describeMaxHrSource } from '../../../../utils/formatting/heartRate.ts';
import { isHeartRateTrackingEnabled } from '../../../../constants/health/heartRate.ts';
import { isAndroid, isIOS } from '../../../../utils/platform.ts';
import { formatRelativeTime } from '../../../../utils/formatting/relativeTime.ts';
import { exportAllDataAsJSON } from '../../../../utils/export.ts';
import { parseFullExportText } from '../../../../utils/data/fullExport.ts';
import type { CSSProperties, ChangeEvent, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { useHealthConnect } from '../../../../hooks/useHealthConnect.ts';
import type { FullExportResult } from '../../../../utils/data/fullExport.ts';
import type { SmartModeDataStatus } from '../../../../utils/calculations/adaptiveThermogenesis.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type {
  ActivityHeroKey,
  DailyNeatOverride,
  UserData,
} from '../../../../types/userData.ts';
import type {
  BodyFatEntry,
  WeightEntry,
} from '../../../../types/measurements.ts';
import type { DayType, DeficitKcal } from '../../../../types/primitives.ts';
import type {
  BinarySwitchProps,
  SegmentedButtonProps,
  SettingsFieldChange,
  TimePickerRequest,
} from './settingsTypes.ts';
import type { DevActions } from '../../../../dev/panels/LauncherPanel.tsx';

type Opener = () => void;

/** Opens the pickers and managers that sit on top of Settings. */
interface SettingsOpeners {
  agePicker?: Opener;
  heightPicker?: Opener;
  manageWeight?: Opener;
  manageBodyFat?: Opener;
  dailyActivity?: (day: DayType) => void;
  epocWindowPicker?: Opener;
  customTdeeModifierPicker?: Opener;
  stepGoalPicker?: Opener;
  stepLengthPicker?: Opener;
  stepRanges?: Opener;
  goalPicker?: Opener;
  calorieTargetPicker?: Opener;
  macroPicker?: Opener;
  clearCachedFoods?: Opener;
  importData?: (
    parsed: Extract<FullExportResult, { ok: true }>,
    onApplied: (applied: boolean) => void
  ) => void;
  notificationTimePicker?: (request: TimePickerRequest) => void;
  heartRateTracker?: Opener;
  maxHeartRatePicker?: Opener;
  vo2MaxPicker?: Opener;
  heartRateZonesInfo?: Opener;
  heartRateSensor?: Opener;
}

interface SettingsInfoOpeners {
  bmr?: Opener;
  goal?: Opener;
  neat?: Opener;
  tef?: Opener;
  adaptiveThermogenesis?: Opener;
  epoc?: Opener;
  customTdeeModifier?: Opener;
}

interface SettingsActions {
  onFieldChange?: SettingsFieldChange;
  openers?: SettingsOpeners;
  info?: SettingsInfoOpeners;
  lifecycle?: { cancel?: Opener };
  navigation?: {
    activePage: string;
    navigate?: (page: string) => void;
    back?: Opener;
  };
}

type StepSync = ReturnType<typeof useHealthConnect>;

/** What the store and the props can both supply. */
interface SettingsDataProps {
  userData: UserData;
  bmr: number;
  weightEntries: WeightEntry[];
  bodyFatEntries: BodyFatEntry[];
  bodyFatTrackingEnabled: boolean;
}

interface SettingsModalProps extends Partial<SettingsDataProps> {
  isOpen: boolean;
  isClosing: boolean;
  /** A page id, `home`, or a hero-slot picker page. */
  activePage?: string;
  onNavigate?: (page: string) => void;
  onRequestBack?: Opener;
  onChange?: SettingsFieldChange;
  onDailyActivityClick?: (day: DayType) => void;
  onAgePickerClick?: Opener;
  onHeightPickerClick?: Opener;
  onManageWeightClick?: Opener;
  onManageBodyFatClick?: Opener;
  calorieTargetCalories?: number | null;
  calorieTargetLabel?: string | null;
  isGoalLocked?: boolean;
  onOpenBmrInfo?: Opener;
  onOpenGoalInfo?: Opener;
  onOpenNeatInfo?: Opener;
  onOpenTefInfo?: Opener;
  onOpenAdaptiveThermogenesisInfo?: Opener;
  onOpenEpocInfo?: Opener;
  onEpocWindowPickerClick?: Opener;
  onOpenCustomTdeeModifierInfo?: Opener;
  onCustomTdeeModifierPickerClick?: Opener;
  onStepGoalPickerClick?: Opener;
  onStepLengthPickerClick?: Opener;
  onStepRangesClick?: Opener;
  onGoalPickerClick?: Opener;
  onCalorieTargetPickerClick?: Opener;
  onMacroPickerClick?: Opener;
  onClearCachedFoodsClick?: Opener;
  onCancel?: Opener;
  stepSync?: StepSync | null;
  /** Replaces the single callbacks above when given. */
  actions?: SettingsActions;
  devToolsEnabled?: boolean;
  /** Handed as is to the Developer page. */
  devActions?: DevActions | null;
}

interface EpocSettings {
  epocEnabled: boolean;
  epocCarryoverHours: number;
}

interface SmartTefSettings {
  useTargetQuickEstimates: boolean;
  showFoodModalTefBurn: boolean;
  useTargetLiveCard: boolean;
}

interface AdaptiveThermogenesisSettings {
  adaptiveThermogenesisEnabled: boolean;
  adaptiveThermogenesisSmartMode: boolean;
  adaptiveThermogenesisSmartModeAvailable: boolean;
  adaptiveThermogenesisSmartModeDataStatus: SmartModeDataStatus;
  adaptiveThermogenesisSmoothingEnabled: boolean;
  adaptiveThermogenesisSmoothingMethod: 'sma' | 'ema';
  adaptiveThermogenesisSmoothingWindowDays: number;
}

interface CustomTdeeModifierSettings {
  customTdeeModifierEnabled: boolean;
  customTdeeModifierPercent: number;
}

interface GoalSettings {
  calorieTargetCalories?: number | null;
  calorieTargetLabel?: string | null;
  isGoalLocked?: boolean;
  goalDailyBalanceTarget?: DeficitKcal | null;
  goalDurationDays?: number | null;
}

interface ProfileReadings {
  displayedWeight: string;
  lastLoggedLabel: string;
  displayedBodyFat: string;
  bodyFatLoggedLabel: string;
}

interface SettingsSectionProps {
  userData: UserData;
  onFieldChange?: SettingsFieldChange;
}

type NavDirection = 'forward' | 'back';

interface SettingsPageContentProps
  extends
    SettingsDataProps,
    EpocSettings,
    SmartTefSettings,
    AdaptiveThermogenesisSettings,
    CustomTdeeModifierSettings,
    GoalSettings,
    ProfileReadings {
  page: string;
  transitionDirection?: NavDirection;
  onNavigate?: (page: string) => void;
  onFieldChange?: SettingsFieldChange;
  onOpenAgePicker?: Opener;
  onOpenHeightPicker?: Opener;
  onOpenWeightManager?: Opener;
  onOpenBodyFatManager?: Opener;
  onDailyActivityClick?: (day: DayType) => void;
  onOpenEpocWindowPicker?: Opener;
  onOpenCustomTdeeModifierPicker?: Opener;
  onOpenStepGoalPicker?: Opener;
  onOpenStepLengthPicker?: Opener;
  onOpenStepRanges?: Opener;
  onOpenGoalPicker?: Opener;
  onOpenCalorieTargetPicker?: Opener;
  onOpenMacroPicker?: Opener;
  onClearCachedFoods?: Opener;
  onOpenBmrInfo?: Opener;
  onOpenGoalInfo?: Opener;
  onOpenNeatInfo?: Opener;
  onOpenTefInfo?: Opener;
  onOpenAdaptiveThermogenesisInfo?: Opener;
  onOpenEpocInfo?: Opener;
  onOpenCustomTdeeModifierInfo?: Opener;
  heartRateOpeners?: SettingsOpeners;
  stepSync?: StepSync | null;
  showDevTools?: boolean;
  devActions?: DevActions | null;
}

interface ProfileSectionProps extends SettingsSectionProps, ProfileReadings {
  bmr: number;
  bodyFatTrackingEnabled: boolean;
  onOpenAgePicker?: Opener;
  onOpenHeightPicker?: Opener;
  onOpenWeightManager?: Opener;
  onOpenBodyFatManager?: Opener;
  onOpenBmrInfo?: Opener;
  units: UnitFormatter;
}

interface DailyActivitySectionProps extends SettingsSectionProps {
  bmr: number;
  onDailyActivityClick?: (day: DayType) => void;
  onOpenNeatInfo?: Opener;
  onOpenStepGoalPicker?: Opener;
  onOpenStepLengthPicker?: Opener;
  onOpenStepRanges?: Opener;
}

interface FoodNutritionSectionProps extends SettingsSectionProps, GoalSettings {
  onOpenGoalPicker?: Opener;
  onOpenGoalInfo?: Opener;
  onOpenCalorieTargetPicker?: Opener;
  onOpenMacroPicker?: Opener;
  onClearCachedFoods?: Opener;
}

interface IntegrationRowProps {
  icon: LucideIcon;
  title: string;
  status: string;
  tone: 'error' | 'muted';
  children?: ReactNode;
}

interface NeatDayCardProps {
  title: string;
  icon: LucideIcon;
  className: string;
  presetLabel: string;
  multiplier: number;
  baseline: number | null;
  isToday: boolean;
  todayOverride: DailyNeatOverride | null;
  onClick: () => void;
  energy: UnitFormatter['energy'];
}

interface ActivityHeroOrderRowProps {
  heroKey: ActivityHeroKey;
  index: number;
  count: number;
  onStep: (key: ActivityHeroKey, toIndex: number) => void;
  onDragEnd: () => void;
}

interface SettingToggleCardProps {
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
  disabled?: boolean;
  descriptionClassName?: string;
}

interface SettingsPage {
  id: string;
  title: string;
  icon: LucideIcon;
}

// `swatchClass` is the CSS class that carries the theme's variables, so the
// preview swatch below resolves its colours from the real theme definition in
// `index.css` instead of a hardcoded copy. `theme-dark` is a swatch-only alias
// of the `:root` default (the app never puts it on <body>); `auto` previews as
// a dark/light split.
const THEME_OPTIONS = [
  { value: 'auto', label: 'Auto', swatchClass: null },
  { value: 'dark', label: 'Dark', swatchClass: 'theme-dark' },
  { value: 'light', label: 'Light', swatchClass: 'theme-light' },
  { value: 'amoled_dark', label: 'Darker', swatchClass: 'theme-amoled-dark' },
  { value: 'forest', label: 'Forest', swatchClass: 'theme-forest' },
  { value: 'dawn', label: 'Dawn', swatchClass: 'theme-dawn' },
  { value: 'dusk', label: 'Dusk', swatchClass: 'theme-dusk' },
  { value: 'midnight', label: 'Midnight', swatchClass: 'theme-midnight' },
];

// One miniature app: page background, a surface card and the primary accent.
const ThemeSwatchFace = ({
  themeClass,
  className = '',
}: {
  themeClass: string;
  className?: string;
}) => (
  <span
    className={`${themeClass} relative block overflow-hidden bg-background ${className}`}
  >
    <span className="absolute inset-x-0 bottom-0 h-1/2 bg-surface" />
    <span className="absolute left-1 top-1 h-1.5 w-1.5 rounded-full bg-primary" />
  </span>
);

const ThemeSwatch = ({ swatchClass }: { swatchClass: string | null }) => (
  <span
    aria-hidden="true"
    className="relative flex h-6 w-9 shrink-0 overflow-hidden rounded-md border border-foreground/25 shadow-xs"
  >
    {swatchClass ? (
      <ThemeSwatchFace themeClass={swatchClass} className="h-full w-full" />
    ) : (
      <>
        <ThemeSwatchFace themeClass="theme-dark" className="h-full w-1/2" />
        <ThemeSwatchFace themeClass="theme-light" className="h-full w-1/2" />
      </>
    )}
  </span>
);

const BACKDROP_SWATCH_STYLES: Record<string, CSSProperties> = {
  spotlight: {
    backgroundColor: 'rgb(var(--background))',
    backgroundImage:
      'radial-gradient(circle, rgb(var(--foreground) / 0.28) 0.75px, transparent 0.9px), radial-gradient(120% 80% at 50% -10%, rgb(var(--primary) / 0.55), transparent 75%)',
    backgroundSize: '5px 5px, 100% 100%',
    backgroundRepeat: 'repeat, no-repeat',
  },
  gradient: {
    backgroundColor: 'rgb(var(--background))',
    backgroundImage:
      'linear-gradient(to bottom right, rgb(var(--background)), rgb(var(--surface)), rgb(var(--background)))',
  },
  plain: {
    backgroundColor: 'rgb(var(--background))',
  },
};

const BackdropSwatch = ({ styleKey }: { styleKey: string }) => (
  <span
    aria-hidden="true"
    style={BACKDROP_SWATCH_STYLES[styleKey]}
    className="relative block h-6 w-9 shrink-0 overflow-hidden rounded-md border border-foreground/25 shadow-xs"
  />
);

const HomeHeroStyleSwatch = ({ styleKey }: { styleKey: string }) => (
  <span
    aria-hidden="true"
    className="relative block h-6 w-9 shrink-0 overflow-hidden rounded-md border border-foreground/25 bg-surface shadow-xs"
  >
    {styleKey === 'dissolve' && (
      <span
        className="absolute inset-x-0 top-0 h-[18px]"
        style={{
          backgroundImage:
            'linear-gradient(to bottom, rgb(var(--accent-blue)) 0%, rgb(var(--accent-blue)) 65%, rgb(var(--accent-blue) / 0) 100%)',
        }}
      />
    )}
    {styleKey === 'arch' && (
      <span className="absolute inset-x-0 top-0 flex flex-col h-[17px]">
        <span className="flex-1 bg-accent-blue" />
        <svg
          viewBox="0 0 36 6"
          preserveAspectRatio="none"
          className="-mt-px block h-[6px] w-full shrink-0"
          style={{ fill: 'rgb(var(--accent-blue))' }}
        >
          <path d="M0,0 L36,0 L36,1 Q18,6 0,1 Z" />
        </svg>
      </span>
    )}
    {styleKey === 'wash' && (
      <span
        className="absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(125% 115% at 20% 0%, rgb(var(--accent-blue) / 0.68) 0%, rgb(var(--accent-blue) / 0.26) 55%, transparent 86%)',
        }}
      />
    )}
    <span className="absolute inset-x-1 bottom-1 grid grid-cols-2 gap-0.5">
      <span className="h-[6px] rounded-[2px] border border-border/80 bg-surface-highlight" />
      <span className="h-[6px] rounded-[2px] border border-border/80 bg-surface-highlight" />
    </span>
  </span>
);

// Dev-only Developer page. `DEV_TOOLS_COMPILED` is a compile-time constant:
// false in a normal production build, so Rollup drops the dynamic import and no
// dev chunk is emitted. True in dev/tests/QA builds (`VITE_DEV_TOOLS=true`).
const DeveloperSettingsSection = DEV_TOOLS_COMPILED
  ? lazy(() =>
      import('../../../../dev/DeveloperSettingsSection.tsx').then((module) => ({
        default: module.DeveloperSettingsSection,
      }))
    )
  : null;

const DEVELOPER_SETTINGS_PAGE: SettingsPage = {
  id: 'developer',
  title: 'Developer',
  icon: Wrench,
};

const SETTINGS_PAGES: SettingsPage[] = [
  {
    id: 'profile',
    title: 'Profile & Health',
    icon: UserRound,
  },
  {
    id: 'units',
    title: 'Units',
    icon: Ruler,
  },
  {
    id: 'appearance',
    title: 'Appearance',
    icon: Palette,
  },
  {
    id: HOME_LAYOUT_PAGE,
    title: 'Home & Tips',
    icon: LayoutGrid,
  },
  {
    id: 'navigation',
    title: 'Navigation',
    icon: PanelBottom,
  },
  {
    id: 'activity',
    title: 'Activity & Steps',
    icon: Activity,
  },
  {
    id: 'adjustments',
    title: 'Metabolic Adjustments',
    icon: SlidersHorizontal,
  },
  {
    id: 'food',
    title: 'Food & Macros',
    icon: UtensilsCrossed,
  },
  {
    id: 'notifications',
    title: 'Notifications',
    icon: Bell,
  },
  {
    id: 'integrations',
    title: 'Integrations',
    icon: Plug,
  },
];

// Compile-time: a release build (DEV_TOOLS_COMPILED false) drops the Developer
// page entry entirely, so no title/icon remnant ships. Dev/tests/QA builds can
// still show it via the `devToolsEnabled` prop.
const SETTINGS_PAGES_WITH_DEV = DEV_TOOLS_COMPILED
  ? [...SETTINGS_PAGES, DEVELOPER_SETTINGS_PAGE]
  : SETTINGS_PAGES;

const defaultPresetKeys = { training: 'default', rest: 'default' };

// Icons for the display-scale rows. Presentation only - the options themselves
// (keys, labels, multipliers) live in constants/appearance/uiScale.ts.
//  - Text size: the same glyph drawn progressively larger (px, so it does not move
//    with the setting it illustrates).
//  - Density: a stack of rows - more, tighter rows = more compact.
const FONT_SCALE_ICON_PX: Record<string, number> = {
  small: 14,
  default: 16,
  large: 18,
  xlarge: 20,
};
const DENSITY_ICONS: Record<string, LucideIcon> = {
  compact: Rows4,
  default: Rows3,
  comfortable: Rows2,
};
//  - Animations: Auto = "follow the device", Full = lively, Reduced = light,
//    Off = nothing.
const MOTION_ICONS: Record<string, LucideIcon> = {
  system: MonitorSmartphone,
  full: Sparkles,
  reduced: Feather,
  off: CircleOff,
};

const BUTTON_BASE_CLASS =
  'py-3 px-2 rounded-lg border-2 transition-all font-semibold flex items-center justify-center gap-2 focus-ring pressable-inline';
const BUTTON_INACTIVE_CLASS =
  'bg-surface-highlight border-border text-muted md:hover:border-muted/50';
const BUTTON_ACTIVE_PRIMARY_CLASS =
  'bg-primary border-primary text-primary-foreground md:hover:brightness-110';
const BUTTON_ACTIVE_BLUE_CLASS =
  'bg-primary border-primary text-primary-foreground md:hover:brightness-110';
const BUTTON_ACTIVE_INDIGO_CLASS =
  'bg-accent-indigo border-accent-indigo text-primary-foreground md:hover:brightness-110';

const clampInteger = (
  value: unknown,
  min: number,
  max: number,
  fallback: number
) => {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return fallback;
  }
  return Math.min(Math.max(Math.round(numericValue), min), max);
};

const resolveSettingsData = ({
  userData,
  bmr,
  weightEntries,
  bodyFatEntries,
  bodyFatTrackingEnabled,
}: Omit<SettingsDataProps, 'bodyFatTrackingEnabled'> & {
  bodyFatTrackingEnabled?: boolean;
}) => {
  const resolvedBodyFatTrackingEnabled =
    typeof bodyFatTrackingEnabled === 'boolean'
      ? bodyFatTrackingEnabled
      : userData.bodyFatTrackingEnabled;

  const useTargetQuickEstimates =
    userData.smartTefQuickEstimatesTargetMode ?? true;
  const showFoodModalTefBurn = userData.smartTefFoodTefBurnEnabled ?? true;
  const useTargetLiveCard =
    useTargetQuickEstimates && (userData.smartTefLiveCardTargetMode ?? false);

  return {
    resolvedUserData: userData,
    resolvedBmr: bmr,
    resolvedWeightEntries: weightEntries,
    resolvedBodyFatEntries: bodyFatEntries,
    resolvedBodyFatTrackingEnabled,
    useTargetQuickEstimates,
    showFoodModalTefBurn,
    useTargetLiveCard,
    adaptiveThermogenesisEnabled:
      userData.adaptiveThermogenesisEnabled ?? false,
    adaptiveThermogenesisSmartMode:
      userData.adaptiveThermogenesisSmartMode ?? false,
    adaptiveThermogenesisSmoothingEnabled:
      userData.adaptiveThermogenesisSmoothingEnabled ?? false,
    adaptiveThermogenesisSmoothingMethod:
      userData.adaptiveThermogenesisSmoothingMethod === 'sma'
        ? ('sma' as const)
        : ('ema' as const),
    adaptiveThermogenesisSmoothingWindowDays: clampInteger(
      userData.adaptiveThermogenesisSmoothingWindowDays,
      3,
      14,
      7
    ),
    epocEnabled: userData.epocEnabled ?? true,
    epocCarryoverHours: clampInteger(userData.epocCarryoverHours, 1, 24, 6),
    customTdeeModifierEnabled: Boolean(
      userData.customTdeeModifierEnabled ?? false
    ),
    customTdeeModifierPercent: clampCustomTdeeModifierPercent(
      userData.customTdeeModifierPercent,
      DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
    ),
  };
};

export const SettingsModal = ({
  isOpen,
  isClosing,
  activePage = 'home',
  onNavigate,
  onRequestBack,
  userData,
  onChange,
  bmr,
  onDailyActivityClick,
  onAgePickerClick,
  onHeightPickerClick,
  onManageWeightClick,
  onManageBodyFatClick,
  weightEntries,
  bodyFatEntries,
  bodyFatTrackingEnabled,
  calorieTargetCalories,
  calorieTargetLabel,
  isGoalLocked,
  onOpenBmrInfo,
  onOpenGoalInfo,
  onOpenNeatInfo,
  onOpenTefInfo,
  onOpenAdaptiveThermogenesisInfo,
  onOpenEpocInfo,
  onEpocWindowPickerClick,
  onOpenCustomTdeeModifierInfo,
  onCustomTdeeModifierPickerClick,
  onStepGoalPickerClick,
  onStepLengthPickerClick,
  onStepRangesClick,
  onGoalPickerClick,
  onCalorieTargetPickerClick,
  onMacroPickerClick,
  onClearCachedFoodsClick,
  onCancel,
  stepSync = null,
  actions,
  devToolsEnabled,
  devActions = null,
}: SettingsModalProps) => {
  const showDevTools =
    typeof devToolsEnabled === 'boolean' ? devToolsEnabled : DEV_TOOLS_ENABLED;
  const settingsPages = showDevTools ? SETTINGS_PAGES_WITH_DEV : SETTINGS_PAGES;
  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      bmr: state.bmr,
      weightEntries: state.weightEntries ?? [],
      bodyFatEntries: state.bodyFatEntries ?? [],
      dailySnapshots: state.dailySnapshots ?? {},
      isGoalLockedByActivePhase: state.isGoalLockedByActivePhase,
      goalDailyBalanceTarget: state.goalDailyBalanceTarget,
      goalDurationDays: state.goalDurationDays,
    }),
    shallow
  );

  const resolvedUserDataSource = userData ?? store.userData;
  const resolvedBmrSource = bmr ?? store.bmr;
  const resolvedWeightEntriesSource = weightEntries ?? store.weightEntries;
  const resolvedBodyFatEntriesSource = bodyFatEntries ?? store.bodyFatEntries;
  const resolvedDailySnapshotsSource =
    resolvedUserDataSource?.dailySnapshots ?? store.dailySnapshots;
  const resolvedIsGoalLocked =
    typeof isGoalLocked === 'boolean'
      ? isGoalLocked
      : Boolean(store.isGoalLockedByActivePhase);
  const resolvedGoalDailyBalanceTarget = resolvedIsGoalLocked
    ? Number.isFinite(Number(resolvedUserDataSource?.phaseGoalCalorieDelta))
      ? (-Math.round(
          Number(resolvedUserDataSource.phaseGoalCalorieDelta)
        ) as DeficitKcal)
      : store.goalDailyBalanceTarget
    : null;

  const resolvedActions = useMemo(
    () => ({
      onFieldChange: actions?.onFieldChange ?? onChange,
      openers: actions?.openers ?? {
        agePicker: onAgePickerClick,
        heightPicker: onHeightPickerClick,
        manageWeight: onManageWeightClick,
        manageBodyFat: onManageBodyFatClick,
        dailyActivity: onDailyActivityClick,
        epocWindowPicker: onEpocWindowPickerClick,
        customTdeeModifierPicker: onCustomTdeeModifierPickerClick,
        stepGoalPicker: onStepGoalPickerClick,
        stepLengthPicker: onStepLengthPickerClick,
        stepRanges: onStepRangesClick,
        goalPicker: onGoalPickerClick,
        calorieTargetPicker: onCalorieTargetPickerClick,
        macroPicker: onMacroPickerClick,
        clearCachedFoods: onClearCachedFoodsClick,
      },
      info: {
        bmr: actions?.info?.bmr ?? onOpenBmrInfo,
        goal: actions?.info?.goal ?? onOpenGoalInfo,
        neat: actions?.info?.neat ?? onOpenNeatInfo,
        tef: actions?.info?.tef ?? onOpenTefInfo,
        adaptiveThermogenesis:
          actions?.info?.adaptiveThermogenesis ??
          onOpenAdaptiveThermogenesisInfo,
        epoc: actions?.info?.epoc ?? onOpenEpocInfo,
        customTdeeModifier:
          actions?.info?.customTdeeModifier ?? onOpenCustomTdeeModifierInfo,
      },
      lifecycle: actions?.lifecycle ?? {
        cancel: onCancel,
      },
      navigation: actions?.navigation ?? {
        activePage,
        navigate: onNavigate,
        back: onRequestBack,
      },
    }),
    [
      actions?.info,
      actions?.lifecycle,
      actions?.navigation,
      actions?.onFieldChange,
      actions?.openers,
      activePage,
      onAgePickerClick,
      onCalorieTargetPickerClick,
      onCancel,
      onChange,
      onDailyActivityClick,
      onEpocWindowPickerClick,
      onCustomTdeeModifierPickerClick,
      onClearCachedFoodsClick,
      onGoalPickerClick,
      onHeightPickerClick,
      onMacroPickerClick,
      onManageBodyFatClick,
      onManageWeightClick,
      onOpenAdaptiveThermogenesisInfo,
      onOpenBmrInfo,
      onOpenCustomTdeeModifierInfo,
      onOpenEpocInfo,
      onOpenGoalInfo,
      onOpenNeatInfo,
      onOpenTefInfo,
      onNavigate,
      onRequestBack,
      onStepGoalPickerClick,
      onStepLengthPickerClick,
      onStepRangesClick,
    ]
  );

  const {
    resolvedUserData,
    resolvedBmr,
    resolvedWeightEntries,
    resolvedBodyFatEntries,
    resolvedBodyFatTrackingEnabled,
    useTargetQuickEstimates,
    showFoodModalTefBurn,
    useTargetLiveCard,
    adaptiveThermogenesisEnabled,
    adaptiveThermogenesisSmartMode,
    adaptiveThermogenesisSmoothingEnabled,
    adaptiveThermogenesisSmoothingMethod,
    adaptiveThermogenesisSmoothingWindowDays,
    epocEnabled,
    epocCarryoverHours,
    customTdeeModifierEnabled,
    customTdeeModifierPercent,
  } = useMemo(
    () =>
      resolveSettingsData({
        userData: resolvedUserDataSource,
        bmr: resolvedBmrSource,
        weightEntries: resolvedWeightEntriesSource,
        bodyFatEntries: resolvedBodyFatEntriesSource,
        bodyFatTrackingEnabled,
      }),
    [
      bodyFatTrackingEnabled,
      resolvedBodyFatEntriesSource,
      resolvedBmrSource,
      resolvedUserDataSource,
      resolvedWeightEntriesSource,
    ]
  );

  const adaptiveThermogenesisSmartModeDataStatus = useMemo(
    () =>
      getAdaptiveThermogenesisSmartModeDataStatus({
        dateKey: getTodayDateKey(),
        dailySnapshots: resolvedDailySnapshotsSource,
        weightEntries: resolvedWeightEntries,
      }),
    [resolvedDailySnapshotsSource, resolvedWeightEntries]
  );

  const adaptiveThermogenesisSmartModeAvailable =
    adaptiveThermogenesisSmartModeDataStatus.isSufficient;
  const handleFieldChange = resolvedActions.onFieldChange;

  useEffect(() => {
    if (
      adaptiveThermogenesisSmartMode &&
      !adaptiveThermogenesisSmartModeAvailable
    ) {
      handleFieldChange?.('adaptiveThermogenesisSmartMode', false);
    }
  }, [
    adaptiveThermogenesisSmartMode,
    adaptiveThermogenesisSmartModeAvailable,
    handleFieldChange,
  ]);

  const handleCancel = useCallback(() => {
    resolvedActions.lifecycle.cancel?.();
  }, [resolvedActions.lifecycle]);

  const handleBack = useCallback(() => {
    if (typeof resolvedActions.navigation.back === 'function') {
      resolvedActions.navigation.back();
      return;
    }
    handleCancel();
  }, [handleCancel, resolvedActions.navigation]);

  const handleOpenPage = useCallback(
    (page: string) => resolvedActions.navigation.navigate?.(page),
    [resolvedActions.navigation]
  );

  const latestWeightEntry = useMemo(
    () =>
      Array.isArray(resolvedWeightEntries) && resolvedWeightEntries.length
        ? resolvedWeightEntries[resolvedWeightEntries.length - 1]
        : null,
    [resolvedWeightEntries]
  );

  const units = useUnits();
  const displayedWeight = useMemo(
    () =>
      units.bodyWeight.format(
        latestWeightEntry?.weight ?? resolvedUserData.weight,
        { space: false }
      ),
    [latestWeightEntry?.weight, resolvedUserData.weight, units]
  );

  const lastLoggedLabel = useMemo(() => {
    if (!latestWeightEntry?.date) {
      return 'No entries yet';
    }
    return `Last logged ${formatDateLabel(latestWeightEntry.date, { month: 'short', day: 'numeric' })}`;
  }, [latestWeightEntry]);

  const latestBodyFatEntry = useMemo(
    () =>
      Array.isArray(resolvedBodyFatEntries) && resolvedBodyFatEntries.length
        ? resolvedBodyFatEntries[resolvedBodyFatEntries.length - 1]
        : null,
    [resolvedBodyFatEntries]
  );

  const displayedBodyFat = useMemo(() => {
    const formatted = formatBodyFat(latestBodyFatEntry?.bodyFat);
    return formatted ?? '—';
  }, [latestBodyFatEntry?.bodyFat]);

  const bodyFatLoggedLabel = useMemo(() => {
    if (!latestBodyFatEntry?.date) {
      return 'No entries yet';
    }
    return `Last logged ${formatDateLabel(latestBodyFatEntry.date, { month: 'short', day: 'numeric' })}`;
  }, [latestBodyFatEntry]);

  // Track navigation depth during render (no effect) so directional CSS enters
  // match the move: deeper -> from right, stepping back -> from left, and the
  // hub only slides in when returning from a page (never on modal open).
  const currentPage = resolvedActions.navigation.activePage;
  const currentDepth = getSettingsPageDepth(currentPage);
  const [navTrack, setNavTrack] = useState<{
    hasNavigated: boolean;
    lastDepth: number;
    direction: NavDirection;
  }>({
    hasNavigated: false,
    lastDepth: currentDepth,
    direction: 'forward',
  });
  if (!isOpen && (navTrack.hasNavigated || navTrack.lastDepth !== 0)) {
    setNavTrack({
      hasNavigated: false,
      lastDepth: 0,
      direction: 'forward',
    });
  } else if (isOpen && currentDepth !== navTrack.lastDepth) {
    setNavTrack({
      hasNavigated: navTrack.hasNavigated || currentDepth > 0,
      lastDepth: currentDepth,
      direction: currentDepth < navTrack.lastDepth ? 'back' : 'forward',
    });
  }

  const activeSlotPicker = parseHomeSlotPickerPage(currentPage);
  const headerTitle = activeSlotPicker
    ? 'Choose a metric'
    : (settingsPages.find((page) => page.id === currentPage)?.title ??
      'Settings');

  return (
    <FullscreenModalFrame
      isOpen={isOpen}
      isClosing={isClosing}
      onBack={handleBack}
      title={headerTitle}
    >
      {currentPage === SETTINGS_HOME_PAGE ? (
        <SettingsHome
          onOpenPage={handleOpenPage}
          pages={settingsPages}
          animateIn={navTrack.hasNavigated}
        />
      ) : (
        <SettingsPageContent
          page={currentPage}
          transitionDirection={navTrack.direction}
          userData={resolvedUserData}
          bmr={resolvedBmr}
          weightEntries={resolvedWeightEntries}
          bodyFatEntries={resolvedBodyFatEntries}
          calorieTargetCalories={calorieTargetCalories}
          calorieTargetLabel={calorieTargetLabel}
          isGoalLocked={resolvedIsGoalLocked}
          goalDailyBalanceTarget={resolvedGoalDailyBalanceTarget}
          goalDurationDays={store.goalDurationDays}
          displayedWeight={displayedWeight}
          lastLoggedLabel={lastLoggedLabel}
          displayedBodyFat={displayedBodyFat}
          bodyFatLoggedLabel={bodyFatLoggedLabel}
          bodyFatTrackingEnabled={resolvedBodyFatTrackingEnabled}
          onNavigate={handleOpenPage}
          onFieldChange={handleFieldChange}
          onOpenAgePicker={resolvedActions.openers.agePicker}
          onOpenHeightPicker={resolvedActions.openers.heightPicker}
          onOpenWeightManager={resolvedActions.openers.manageWeight}
          onOpenBodyFatManager={resolvedActions.openers.manageBodyFat}
          onDailyActivityClick={resolvedActions.openers.dailyActivity}
          onOpenEpocWindowPicker={resolvedActions.openers.epocWindowPicker}
          onOpenCustomTdeeModifierPicker={
            resolvedActions.openers.customTdeeModifierPicker
          }
          onOpenStepGoalPicker={resolvedActions.openers.stepGoalPicker}
          onOpenStepLengthPicker={resolvedActions.openers.stepLengthPicker}
          onOpenStepRanges={resolvedActions.openers.stepRanges}
          onOpenGoalPicker={resolvedActions.openers.goalPicker}
          onOpenCalorieTargetPicker={
            resolvedActions.openers.calorieTargetPicker
          }
          onOpenMacroPicker={resolvedActions.openers.macroPicker}
          onClearCachedFoods={resolvedActions.openers.clearCachedFoods}
          onOpenBmrInfo={resolvedActions.info.bmr}
          onOpenGoalInfo={resolvedActions.info.goal}
          onOpenNeatInfo={resolvedActions.info.neat}
          onOpenTefInfo={resolvedActions.info.tef}
          onOpenAdaptiveThermogenesisInfo={
            resolvedActions.info.adaptiveThermogenesis
          }
          onOpenEpocInfo={resolvedActions.info.epoc}
          onOpenCustomTdeeModifierInfo={resolvedActions.info.customTdeeModifier}
          epocEnabled={epocEnabled}
          epocCarryoverHours={epocCarryoverHours}
          customTdeeModifierEnabled={customTdeeModifierEnabled}
          customTdeeModifierPercent={customTdeeModifierPercent}
          useTargetQuickEstimates={useTargetQuickEstimates}
          showFoodModalTefBurn={showFoodModalTefBurn}
          useTargetLiveCard={useTargetLiveCard}
          adaptiveThermogenesisEnabled={adaptiveThermogenesisEnabled}
          adaptiveThermogenesisSmartMode={adaptiveThermogenesisSmartMode}
          adaptiveThermogenesisSmartModeAvailable={
            adaptiveThermogenesisSmartModeAvailable
          }
          adaptiveThermogenesisSmartModeDataStatus={
            adaptiveThermogenesisSmartModeDataStatus
          }
          adaptiveThermogenesisSmoothingEnabled={
            adaptiveThermogenesisSmoothingEnabled
          }
          adaptiveThermogenesisSmoothingMethod={
            adaptiveThermogenesisSmoothingMethod
          }
          adaptiveThermogenesisSmoothingWindowDays={
            adaptiveThermogenesisSmoothingWindowDays
          }
          heartRateOpeners={resolvedActions.openers}
          stepSync={stepSync}
          showDevTools={showDevTools}
          devActions={devActions}
        />
      )}
    </FullscreenModalFrame>
  );
};

const SettingsHome = ({
  onOpenPage,
  pages = SETTINGS_PAGES,
  animateIn = false,
}: {
  onOpenPage: (page: string) => void;
  pages?: SettingsPage[];
  animateIn?: boolean;
}) => (
  <nav
    aria-label="Settings categories"
    className={`mx-auto w-full max-w-3xl space-y-2 p-4 md:p-6 ${
      animateIn ? 'settings-hub-enter' : ''
    }`}
  >
    {pages.map(({ id, title, icon: Icon }) => (
      <button
        key={id}
        type="button"
        onClick={() => onOpenPage(id)}
        className="group flex min-h-14 w-full items-center gap-3 rounded-xl border border-border bg-surface-highlight/40 px-3 py-2.5 text-left shadow-sm transition-all pressable-card focus-ring md:hover:border-muted/50 md:hover:bg-surface-highlight/70"
        aria-label={`Open ${title}`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-blue/10 ring-1 ring-accent-blue/20 transition-transform duration-200 group-active:scale-90 md:group-hover:scale-105">
          <Icon
            size={19}
            className="shrink-0 text-accent-blue"
            aria-hidden="true"
          />
        </span>
        <span className="flex-1 font-medium text-foreground">{title}</span>
        <ChevronRight
          size={18}
          className="shrink-0 text-muted transition-transform group-active:translate-x-0.5 md:group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </button>
    ))}
  </nav>
);

const SettingsPageContent = ({
  page,
  transitionDirection = 'forward',
  userData,
  bmr,
  weightEntries,
  bodyFatEntries,
  calorieTargetCalories,
  calorieTargetLabel,
  isGoalLocked,
  goalDailyBalanceTarget,
  goalDurationDays,
  displayedWeight,
  lastLoggedLabel,
  displayedBodyFat,
  bodyFatLoggedLabel,
  bodyFatTrackingEnabled,
  onNavigate,
  onFieldChange,
  onOpenAgePicker,
  onOpenHeightPicker,
  onOpenWeightManager,
  onOpenBodyFatManager,
  onDailyActivityClick,
  onOpenEpocWindowPicker,
  onOpenCustomTdeeModifierPicker,
  onOpenStepGoalPicker,
  onOpenStepLengthPicker,
  onOpenStepRanges,
  onOpenGoalPicker,
  onOpenCalorieTargetPicker,
  onOpenMacroPicker,
  onClearCachedFoods,
  onOpenBmrInfo,
  onOpenGoalInfo,
  onOpenNeatInfo,
  onOpenTefInfo,
  onOpenAdaptiveThermogenesisInfo,
  onOpenEpocInfo,
  onOpenCustomTdeeModifierInfo,
  epocEnabled,
  epocCarryoverHours,
  customTdeeModifierEnabled,
  customTdeeModifierPercent,
  useTargetQuickEstimates,
  showFoodModalTefBurn,
  useTargetLiveCard,
  adaptiveThermogenesisEnabled,
  adaptiveThermogenesisSmartMode,
  adaptiveThermogenesisSmartModeAvailable,
  adaptiveThermogenesisSmartModeDataStatus,
  adaptiveThermogenesisSmoothingEnabled,
  adaptiveThermogenesisSmoothingMethod,
  adaptiveThermogenesisSmoothingWindowDays,
  heartRateOpeners,
  stepSync,
  showDevTools = false,
  devActions = null,
}: SettingsPageContentProps) => {
  const activeSlotPicker = parseHomeSlotPickerPage(page);
  const units = useUnits();
  // Keep one wrapper key across Top tile / Left tile / Right tile tabs inside
  // the picker so switching slots doesn't replay the whole-page enter motion.
  const pageKey = activeSlotPicker ? `${HOME_LAYOUT_PAGE}:picker` : page;
  const enterClass =
    transitionDirection === 'back'
      ? 'settings-page-back'
      : 'settings-page-enter';

  return (
    <div
      key={pageKey}
      className={`${enterClass} mx-auto w-full max-w-3xl p-4 pb-8 md:p-8`}
    >
      {page === 'profile' && (
        <ProfileSection
          units={units}
          userData={userData}
          bmr={bmr}
          displayedWeight={displayedWeight}
          lastLoggedLabel={lastLoggedLabel}
          displayedBodyFat={displayedBodyFat}
          bodyFatLoggedLabel={bodyFatLoggedLabel}
          bodyFatTrackingEnabled={bodyFatTrackingEnabled}
          onFieldChange={onFieldChange}
          onOpenAgePicker={onOpenAgePicker}
          onOpenHeightPicker={onOpenHeightPicker}
          onOpenWeightManager={onOpenWeightManager}
          onOpenBodyFatManager={onOpenBodyFatManager}
          onOpenBmrInfo={onOpenBmrInfo}
        />
      )}

      {page === 'profile' && (
        <HeartRateSettingsSection
          userData={userData}
          onFieldChange={onFieldChange}
          openers={heartRateOpeners}
        />
      )}

      {page === 'units' && (
        <UnitsSettingsSection
          userData={userData}
          onFieldChange={onFieldChange}
          SegmentedButton={SegmentedButton}
          SettingLabel={SettingLabel}
          activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
        />
      )}

      {page === 'appearance' && (
        <AppearanceSection userData={userData} onFieldChange={onFieldChange} />
      )}

      {page === HOME_LAYOUT_PAGE && (
        <HomeLayoutSettingsSection
          userData={userData}
          weightEntries={weightEntries}
          bodyFatEntries={bodyFatEntries}
          bodyFatTrackingEnabled={bodyFatTrackingEnabled}
          calorieTargetCalories={calorieTargetCalories}
          onFieldChange={onFieldChange}
          onOpenSlotPicker={(slot) =>
            onNavigate?.(makeHomeSlotPickerPage(slot))
          }
          BinarySwitch={BinarySwitch}
        />
      )}

      {activeSlotPicker && (
        <HeroMetricPickerPage
          activeSlot={activeSlotPicker}
          userData={userData}
          bodyFatTrackingEnabled={bodyFatTrackingEnabled}
          onSelectSlot={(slot) => onNavigate?.(makeHomeSlotPickerPage(slot))}
          onFieldChange={onFieldChange}
        />
      )}

      {page === 'navigation' && (
        <NavigationSettingsSection
          userData={userData}
          onFieldChange={onFieldChange}
          BinarySwitch={BinarySwitch}
          SettingLabel={SettingLabel}
        />
      )}

      {page === 'activity' && (
        <DailyActivitySection
          userData={userData}
          bmr={bmr}
          onFieldChange={onFieldChange}
          onDailyActivityClick={onDailyActivityClick}
          onOpenNeatInfo={onOpenNeatInfo}
          onOpenStepGoalPicker={onOpenStepGoalPicker}
          onOpenStepLengthPicker={onOpenStepLengthPicker}
          onOpenStepRanges={onOpenStepRanges}
        />
      )}

      {page === 'food' && (
        <FoodNutritionSection
          userData={userData}
          calorieTargetCalories={calorieTargetCalories}
          calorieTargetLabel={calorieTargetLabel}
          isGoalLocked={isGoalLocked}
          goalDailyBalanceTarget={goalDailyBalanceTarget}
          goalDurationDays={goalDurationDays}
          onFieldChange={onFieldChange}
          onOpenGoalPicker={onOpenGoalPicker}
          onOpenGoalInfo={onOpenGoalInfo}
          onOpenCalorieTargetPicker={onOpenCalorieTargetPicker}
          onOpenMacroPicker={onOpenMacroPicker}
          onClearCachedFoods={onClearCachedFoods}
        />
      )}

      {page === 'notifications' && (
        <NotificationsSettingsSection
          userData={userData}
          onFieldChange={onFieldChange}
          onOpenTimePicker={heartRateOpeners?.notificationTimePicker}
        />
      )}

      {page === 'integrations' && (
        <IntegrationsSection
          userData={userData}
          stepSync={stepSync}
          openers={heartRateOpeners}
        />
      )}

      {showDevTools && page === 'developer' && DeveloperSettingsSection ? (
        <Suspense fallback={null}>
          <DeveloperSettingsSection devActions={devActions} />
        </Suspense>
      ) : null}

      {page === 'adjustments' && (
        <div className="space-y-7">
          <EpocSection
            epocEnabled={epocEnabled}
            epocCarryoverHours={epocCarryoverHours}
            onOpenInfo={onOpenEpocInfo}
            onOpenWindowPicker={onOpenEpocWindowPicker}
            onFieldChange={onFieldChange}
          />

          <SmartTefSection
            userData={userData}
            useTargetQuickEstimates={useTargetQuickEstimates}
            showFoodModalTefBurn={showFoodModalTefBurn}
            useTargetLiveCard={useTargetLiveCard}
            onOpenInfo={onOpenTefInfo}
            onFieldChange={onFieldChange}
          />

          <AdaptiveThermogenesisSection
            adaptiveThermogenesisEnabled={adaptiveThermogenesisEnabled}
            adaptiveThermogenesisSmartMode={adaptiveThermogenesisSmartMode}
            adaptiveThermogenesisSmartModeAvailable={
              adaptiveThermogenesisSmartModeAvailable
            }
            adaptiveThermogenesisSmartModeDataStatus={
              adaptiveThermogenesisSmartModeDataStatus
            }
            adaptiveThermogenesisSmoothingEnabled={
              adaptiveThermogenesisSmoothingEnabled
            }
            adaptiveThermogenesisSmoothingMethod={
              adaptiveThermogenesisSmoothingMethod
            }
            adaptiveThermogenesisSmoothingWindowDays={
              adaptiveThermogenesisSmoothingWindowDays
            }
            onOpenInfo={onOpenAdaptiveThermogenesisInfo}
            onFieldChange={onFieldChange}
          />

          <CustomTdeeModifierSection
            customTdeeModifierEnabled={customTdeeModifierEnabled}
            customTdeeModifierPercent={customTdeeModifierPercent}
            onOpenInfo={onOpenCustomTdeeModifierInfo}
            onOpenPicker={onOpenCustomTdeeModifierPicker}
            onFieldChange={onFieldChange}
          />
        </div>
      )}
    </div>
  );
};

const FullscreenModalFrame = ({
  isOpen,
  isClosing,
  onBack,
  title,
  children,
}: {
  isOpen: boolean;
  isClosing: boolean;
  onBack: () => void;
  title: string;
  children: ReactNode;
}) => (
  <ModalShell
    isOpen={isOpen}
    isClosing={isClosing}
    onClose={onBack}
    fullHeight
    overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch!"
    contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
  >
    <header className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <FullscreenBackButton onClick={onBack} />
        {/* Re-keyed on the title: a short fade/rise when hub <-> page changes. */}
        <h3
          key={title}
          className="header-stat-in text-foreground font-bold text-xl leading-tight truncate"
        >
          {title}
        </h3>
      </div>
    </header>

    <div className="flex-1 fullscreen-body bg-surface border-t border-border overflow-y-auto flex flex-col">
      <div className="flex-1 overflow-y-auto">{children}</div>
    </div>
  </ModalShell>
);

const SettingLabel = ({ children }: { children: ReactNode }) => (
  <label className="text-foreground/80 text-sm block mb-2">{children}</label>
);

const PickerButton = ({
  onClick,
  ariaLabel,
  children,
}: {
  onClick: () => void;
  ariaLabel: string;
  children: ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    className="w-full bg-surface-highlight text-foreground px-4 py-3 rounded-lg border border-border transition-all text-left focus-ring md:hover:border-muted/50 flex items-center justify-between gap-3 pressable-inline"
  >
    <span className="font-medium text-base">{children}</span>
    <ChevronsUpDown size={16} className="text-muted shrink-0" />
  </button>
);

const BinarySwitch = ({
  checked,
  onClick,
  ariaLabel,
  disabled = false,
}: BinarySwitchProps) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    aria-disabled={disabled}
    disabled={disabled}
    onClick={onClick}
    className={`inline-flex items-center rounded-full ${
      disabled ? 'cursor-not-allowed opacity-60' : 'focus-ring pressable-inline'
    }`}
  >
    <span
      className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-[background-color,border-color,box-shadow] duration-300 ${
        checked
          ? 'bg-accent-emerald border-accent-emerald/70 shadow-[0_0_10px_rgb(var(--accent-emerald)/0.4)]'
          : 'bg-surface-highlight border-border shadow-none'
      }`}
    >
      {/* Springy thumb: a slight overshoot on the slide makes the flip feel
          physical instead of a linear glide. */}
      <span
        className={`h-4 w-4 rounded-full bg-primary-foreground shadow-xs transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </span>
  </button>
);

const SegmentedButton = ({
  active,
  activeClassName,
  children,
  ...props
}: SegmentedButtonProps) => {
  // The selection "pop" must play when the user CHANGES the selection, not on
  // mount (a page opening would otherwise pulse every already-selected button).
  // Tracked during render, not in an effect: remember the last `active` and arm
  // the pop only on a false -> true flip.
  const [lastActive, setLastActive] = useState(active);
  const [shouldPop, setShouldPop] = useState(false);
  if (lastActive !== active) {
    setLastActive(active);
    setShouldPop(active);
  }

  return (
    <button
      type="button"
      className={`${BUTTON_BASE_CLASS} ${
        active
          ? `${activeClassName} ${shouldPop ? 'settings-select-pop' : ''}`
          : BUTTON_INACTIVE_CLASS
      }`}
      {...props}
    >
      {children}
    </button>
  );
};

const InfoHeaderWithToggle = ({
  title,
  onInfoClick,
  checked,
  onToggle,
  ariaLabel,
}: {
  title: string;
  onInfoClick?: Opener;
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
}) => (
  <div className="flex items-center justify-between mb-2 gap-3">
    <button
      type="button"
      onClick={onInfoClick}
      className="inline-flex items-center gap-1.5 text-foreground/80 text-sm md:hover:text-foreground transition-colors focus-ring rounded-md px-1 pressable-inline"
    >
      <span>{title}</span>
      <Info size={14} />
    </button>
    <BinarySwitch checked={checked} onClick={onToggle} ariaLabel={ariaLabel} />
  </div>
);

const SettingToggleCard = ({
  title,
  description,
  checked,
  onToggle,
  ariaLabel,
  disabled = false,
  descriptionClassName = 'text-xs',
}: SettingToggleCardProps) => (
  <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5">
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p
          className={`text-sm font-medium leading-tight ${
            disabled ? 'text-muted' : 'text-foreground'
          }`}
        >
          {title}
        </p>
        <p className={`text-muted mt-0.5 leading-snug ${descriptionClassName}`}>
          {description}
        </p>
      </div>
      <BinarySwitch
        checked={checked}
        onClick={onToggle}
        ariaLabel={ariaLabel}
        disabled={disabled}
      />
    </div>
  </div>
);

const ProfileSection = ({
  userData,
  bmr,
  displayedWeight,
  lastLoggedLabel,
  displayedBodyFat,
  bodyFatLoggedLabel,
  bodyFatTrackingEnabled,
  onFieldChange,
  onOpenAgePicker,
  onOpenHeightPicker,
  onOpenWeightManager,
  onOpenBodyFatManager,
  onOpenBmrInfo,
  units,
}: ProfileSectionProps) => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
    <div>
      <SettingLabel>Age</SettingLabel>
      <PickerButton
        onClick={() => onOpenAgePicker?.()}
        ariaLabel="Open age picker"
      >
        {sanitizeAge(userData.age)} years
      </PickerButton>
    </div>

    <div>
      <SettingLabel>Gender</SettingLabel>
      <div className="grid grid-cols-2 gap-2">
        <SegmentedButton
          active={userData.gender === 'male'}
          activeClassName={BUTTON_ACTIVE_BLUE_CLASS}
          onClick={() => onFieldChange?.('gender', 'male')}
        >
          <Mars size={16} />
          <span>Male</span>
        </SegmentedButton>
        <SegmentedButton
          active={userData.gender === 'female'}
          activeClassName={BUTTON_ACTIVE_INDIGO_CLASS}
          onClick={() => onFieldChange?.('gender', 'female')}
        >
          <Venus size={16} />
          <span>Female</span>
        </SegmentedButton>
      </div>
    </div>

    <div>
      <SettingLabel>Weight ({units.bodyWeight.unit})</SettingLabel>
      <button
        type="button"
        onClick={() => onOpenWeightManager?.()}
        className="w-full px-3 py-2 md:px-4 md:py-3 rounded-lg border-2 border-primary/70 bg-primary text-primary-foreground transition-all press-feedback flex flex-wrap items-center gap-x-3 gap-y-1 text-left focus-ring md:hover:brightness-110 font-semibold"
      >
        <span className="font-semibold text-sm md:text-base">
          {displayedWeight}
        </span>
        <span className="text-xs md:text-sm opacity-90">{lastLoggedLabel}</span>
        <span className="text-[11px] opacity-80 ml-auto whitespace-nowrap">
          Tap to manage
        </span>
      </button>
    </div>

    <div>
      <div className="flex items-center justify-between mb-2">
        <label className="text-foreground/80 text-sm">Body Fat (%)</label>
        <BinarySwitch
          checked={bodyFatTrackingEnabled}
          ariaLabel="Toggle body fat tracking"
          onClick={() =>
            onFieldChange?.('bodyFatTrackingEnabled', !bodyFatTrackingEnabled)
          }
        />
      </div>
      <button
        type="button"
        onClick={() => onOpenBodyFatManager?.()}
        disabled={!bodyFatTrackingEnabled}
        className={`w-full px-3 py-2 md:px-4 md:py-3 rounded-lg border-2 transition-all press-feedback flex flex-wrap items-center gap-x-3 gap-y-1 text-left font-semibold focus-ring ${
          bodyFatTrackingEnabled
            ? 'border-primary/70 bg-primary text-primary-foreground md:hover:brightness-110'
            : 'bg-surface-highlight border-border text-muted cursor-not-allowed'
        }`}
      >
        <span className="font-semibold text-sm md:text-base">
          {displayedBodyFat !== '—' ? `${displayedBodyFat}%` : '—'}
        </span>
        <span className="text-xs md:text-sm opacity-90">
          {bodyFatTrackingEnabled ? bodyFatLoggedLabel : 'Tracking disabled'}
        </span>
        <span className="text-[11px] opacity-80 ml-auto whitespace-nowrap">
          {bodyFatTrackingEnabled ? 'Tap to manage' : 'Enable to use'}
        </span>
      </button>
    </div>

    <div>
      <SettingLabel>Height ({units.height.unit})</SettingLabel>
      <PickerButton
        onClick={() => onOpenHeightPicker?.()}
        ariaLabel="Open height picker"
      >
        {units.height.format(sanitizeHeight(userData.height))}
      </PickerButton>
    </div>

    <div>
      <SettingLabel>BMR</SettingLabel>
      <button
        type="button"
        onClick={() => onOpenBmrInfo?.()}
        aria-label="Open BMR info"
        className="w-full bg-surface-highlight text-foreground px-4 py-3 rounded-lg border border-border transition-all text-left focus-ring md:hover:border-muted/50 flex items-center justify-between gap-3 pressable-inline"
      >
        <span className="font-medium text-base tabular-nums">
          {Number.isFinite(bmr) ? `${units.energy.format(bmr)}/day` : '—'}
        </span>
        <Info size={16} className="text-muted shrink-0" aria-hidden="true" />
      </button>
    </div>
  </div>
);

/**
 * Profile & Health -> Heart rate. The switch is the master "Heart rate
 * tracking" setting (`heartRateTrackingEnabled`); Max HR / VO2 max overrides
 * apply immediately through onFieldChange (out-of-range = auto). Watch sync and
 * the BLE sensor live under Settings -> Integrations (`IntegrationsSection`);
 * this group keeps only the values that describe the user.
 */
const HeartRateSettingsSection = ({
  userData,
  onFieldChange,
  openers,
}: SettingsSectionProps & { openers?: SettingsOpeners }) => {
  const heartRateProfile = useEnergyMapStore((state) => state.heartRateProfile);
  const trackingEnabled = isHeartRateTrackingEnabled(userData);
  const hasCustomMax = userData.maxHeartRateCustom != null;
  const hasCustomVo2 = userData.vo2MaxCustom != null;

  return (
    <div className="mt-7 border-t border-border/70 pt-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-foreground font-semibold">Heart rate</p>
        <BinarySwitch
          checked={trackingEnabled}
          ariaLabel="Toggle heart rate tracking"
          onClick={() =>
            onFieldChange?.('heartRateTrackingEnabled', !trackingEnabled)
          }
        />
      </div>
      <SettingsReveal open={!trackingEnabled} className="pt-2">
        <p className="text-muted text-xs">
          Tracking disabled. Saved readings are kept, and logged sessions keep
          their numbers.
        </p>
      </SettingsReveal>
      <SettingsReveal open={trackingEnabled} className="pt-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
          <div>
            <SettingLabel>Resting heart rate</SettingLabel>
            <PickerButton
              onClick={() => openers?.heartRateTracker?.()}
              ariaLabel="Open heart rate tracker"
            >
              {heartRateProfile?.restingHr != null
                ? `${heartRateProfile.restingHr} bpm (7-day)`
                : 'No readings yet'}
            </PickerButton>
          </div>

          <div>
            <SettingLabel>Max heart rate</SettingLabel>
            <PickerButton
              onClick={() => openers?.maxHeartRatePicker?.()}
              ariaLabel="Set max heart rate"
            >
              {heartRateProfile?.maxHr != null
                ? `${heartRateProfile.maxHr} bpm · ${describeMaxHrSource(heartRateProfile.maxHrSource)}`
                : '—'}
            </PickerButton>
            {hasCustomMax && (
              <button
                type="button"
                onClick={() => onFieldChange?.('maxHeartRateCustom', null)}
                className="mt-1.5 text-xs font-medium text-accent-blue focus-ring rounded px-1 pressable-inline"
              >
                Use automatic estimate
              </button>
            )}
          </div>

          <div>
            <SettingLabel>VO2 max</SettingLabel>
            <PickerButton
              onClick={() => openers?.vo2MaxPicker?.()}
              ariaLabel="Set VO2 max"
            >
              {heartRateProfile?.vo2Max != null
                ? `${heartRateProfile.vo2Max} · ${
                    heartRateProfile.vo2MaxSource === 'custom'
                      ? 'custom'
                      : 'from watch'
                  }`
                : 'Not set'}
            </PickerButton>
            {hasCustomVo2 && (
              <button
                type="button"
                onClick={() => onFieldChange?.('vo2MaxCustom', null)}
                className="mt-1.5 text-xs font-medium text-accent-blue focus-ring rounded px-1 pressable-inline"
              >
                Use watch value
              </button>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => openers?.heartRateZonesInfo?.()}
          className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted md:hover:text-foreground focus-ring rounded px-1 pressable-inline"
        >
          <Info size={14} /> How heart rate affects your numbers
        </button>
      </SettingsReveal>
    </div>
  );
};

// An export is a few MB at most; anything near this is not one of ours.
const MAX_IMPORT_FILE_BYTES = 64 * 1024 * 1024;

const INTEGRATION_ACTION_CLASS =
  'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition-all focus-ring pressable-inline';
const INTEGRATION_PRIMARY_ACTION_CLASS = `${INTEGRATION_ACTION_CLASS} border-primary bg-primary text-primary-foreground md:hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60`;
const INTEGRATION_SECONDARY_ACTION_CLASS = `${INTEGRATION_ACTION_CLASS} border-border bg-surface-highlight text-foreground md:hover:border-muted/50 disabled:cursor-not-allowed disabled:opacity-60`;

const isHealthStoreReachable = (status: string) =>
  status !== HealthConnectStatus.UNAVAILABLE &&
  status !== HealthConnectStatus.NOT_INSTALLED;

const latestDate = (...dates: (Date | null | undefined)[]) =>
  dates
    .filter(
      (date): date is Date =>
        date instanceof Date && !Number.isNaN(date.getTime())
    )
    .reduce<Date | null>(
      (latest, date) => (!latest || date > latest ? date : latest),
      null
    );

/** One data source inside an integrations card: icon tile, title/status, control. */
const IntegrationRow = ({
  icon: Icon,
  title,
  status,
  tone,
  children,
}: IntegrationRowProps) => (
  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
    <div className="flex min-w-0 items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-blue/10 ring-1 ring-accent-blue/20">
        <Icon size={19} className="text-accent-blue" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-foreground text-sm font-medium leading-tight">
          {title}
        </p>
        <p
          className={`mt-0.5 text-xs ${
            tone === 'error' ? 'text-accent-red' : 'text-muted'
          }`}
        >
          {status}
        </p>
      </div>
    </div>
    {children}
  </div>
);

/**
 * Settings -> Integrations. Everything that moves data across the app boundary:
 * the on-device health store (steps, heart rate), Bluetooth devices, and the
 * user's own data going out as a file.
 *
 * - Steps and heart rate share one permission store but not one switch. Heart
 *   rate has a persisted opt-in (`heartRateSyncEnabled`); step sync has none -
 *   `useHealthConnect` reconnects on launch whenever the OS grants access - so
 *   its row offers Connect / Sync now, and revoking happens in the health app
 *   (the footnote says so). Do not fake a step "off" switch: it would not survive
 *   a relaunch.
 * - The copy never claims more than the code does: the app only reads.
 */
const IntegrationsSection = ({
  userData,
  stepSync,
  openers,
}: {
  userData: UserData;
  stepSync?: StepSync | null;
  openers?: SettingsOpeners;
}) => {
  const hrSync = useHeartRateSyncState();
  const healthSourceName = getHealthSourceName();
  // Only Android can open the permission screen; iOS users manage access in
  // the Health app itself (see useHealthConnect.openSettings).
  const android = !isIOS();
  // Where Export saves straight to the Documents folder (and a separate Share
  // button makes sense) rather than opening the share sheet.
  const savesToDocuments = isAndroid();

  // With heart-rate tracking off the page is about steps and files only.
  const heartRateTracked = isHeartRateTrackingEnabled(userData);
  const stepStatus = stepSync?.status ?? HealthConnectStatus.UNAVAILABLE;
  const stepsReachable = isHealthStoreReachable(stepStatus);
  const hrReachable = heartRateTracked && isHealthStoreReachable(hrSync.status);
  const stepsConnected = stepStatus === HealthConnectStatus.CONNECTED;
  const hrOn =
    heartRateTracked &&
    Boolean(userData.heartRateSyncEnabled) &&
    hrSync.status === HealthConnectStatus.CONNECTED;
  const notInstalled =
    stepStatus === HealthConnectStatus.NOT_INSTALLED ||
    (heartRateTracked && hrSync.status === HealthConnectStatus.NOT_INSTALLED);

  const isSyncing =
    Boolean(stepSync?.isLoading) || (heartRateTracked && hrSync.isLoading);
  const canSyncNow = (stepsConnected || hrOn) && !isSyncing;

  let stepsStatusText: string;
  if (stepStatus === HealthConnectStatus.CONNECTING) {
    stepsStatusText = 'Connecting…';
  } else if (stepSync?.error) {
    stepsStatusText = stepSync.error;
  } else if (stepsConnected) {
    const label = formatRelativeTime(stepSync?.lastSynced);
    stepsStatusText = label ? `Synced ${label}` : 'Connected';
  } else {
    stepsStatusText = 'Not connected';
  }

  const hrStatusText =
    hrSync.status === HealthConnectStatus.CONNECTING
      ? 'Connecting…'
      : (hrSync.error ??
        'Resting heart rate, daily heart rate, VO2 max and workouts');

  const lastSynced = latestDate(
    stepsConnected ? stepSync?.lastSynced : null,
    hrOn ? hrSync.lastSynced : null
  );
  const lastSyncedLabel = formatRelativeTime(lastSynced);

  const handleSyncNow = () => {
    if (stepsConnected) {
      stepSync?.refresh?.();
    }
    if (hrOn) {
      refreshHeartRateSync();
    }
  };

  // One status line serves export and import: `busy` names the running action,
  // `message` the last outcome ({ tone: 'ok' | 'error', text }).
  const [busy, setBusy] = useState<'share' | 'export' | 'import' | null>(null);
  const [dataMessage, setDataMessage] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const handleExport = async ({ share = false }: { share?: boolean } = {}) => {
    setBusy(share ? 'share' : 'export');
    setDataMessage(null);
    const result = await (share
      ? exportAllDataAsJSON(userData, { share: true })
      : exportAllDataAsJSON(userData));
    setBusy(null);
    const detailsNote = result.detailsMissing
      ? ' (Imported workout details could not be read and were left out.)'
      : '';

    if (!result.success) {
      setDataMessage({
        tone: 'error',
        text: `Export failed${result.error ? `: ${result.error}` : '.'}`,
      });
    } else if (result.canceled) {
      setDataMessage(null);
    } else if (result.method === 'saved') {
      setDataMessage({
        tone: 'ok',
        text: `Saved to ${result.location}/${result.fileName}${detailsNote}`,
      });
    } else if (result.method === 'download') {
      setDataMessage({
        tone: 'ok',
        text: `Saved ${result.fileName}${detailsNote}`,
      });
    } else {
      setDataMessage({
        tone: 'ok',
        text: `Choose where to save or send your export (Save to Files keeps a copy on this device).${detailsNote}`,
      });
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    // Reset first so choosing the same file again still fires `change`.
    input.value = '';
    if (!file) {
      return;
    }

    setDataMessage(null);
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setDataMessage({
        tone: 'error',
        text: 'That file is too large to be an Energy Map export.',
      });
      return;
    }

    setBusy('import');
    let text;
    try {
      text = await file.text();
    } catch {
      setBusy(null);
      setDataMessage({ tone: 'error', text: "Couldn't read that file." });
      return;
    }
    setBusy(null);

    const parsed = parseFullExportText(text);
    if (!parsed.ok) {
      setDataMessage({ tone: 'error', text: parsed.error });
      return;
    }

    // The orchestrator owns the destructive-action confirmation and reports the
    // outcome back here (the confirm modal closes the moment it is accepted).
    openers?.importData?.(parsed, (applied) => {
      setDataMessage(
        applied
          ? {
              tone: 'ok',
              text: 'Import complete. Your data has been replaced.',
            }
          : {
              tone: 'error',
              text: 'Import failed. Your current data was left as it is.',
            }
      );
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <SettingLabel>{healthSourceName}</SettingLabel>
        {stepsReachable || hrReachable ? (
          <>
            <div className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-surface-highlight/40">
              {stepsReachable && (
                <IntegrationRow
                  icon={Footprints}
                  title="Steps"
                  status={stepsStatusText}
                  tone={stepSync?.error ? 'error' : 'muted'}
                >
                  {stepsConnected ? (
                    <span className="shrink-0 rounded-full border border-accent-emerald/40 bg-accent-emerald/15 px-2.5 py-1 text-xs font-semibold text-accent-emerald">
                      Connected
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => stepSync?.connect?.()}
                      disabled={stepStatus === HealthConnectStatus.CONNECTING}
                      aria-label={`Connect steps to ${healthSourceName}`}
                      className={INTEGRATION_PRIMARY_ACTION_CLASS}
                    >
                      {stepStatus === HealthConnectStatus.ERROR
                        ? 'Retry'
                        : 'Connect'}
                    </button>
                  )}
                </IntegrationRow>
              )}

              {hrReachable && (
                <IntegrationRow
                  icon={HeartPulse}
                  title="Heart rate & workouts"
                  status={hrStatusText}
                  tone={hrSync.error ? 'error' : 'muted'}
                >
                  <BinarySwitch
                    checked={hrOn}
                    disabled={hrSync.status === HealthConnectStatus.CONNECTING}
                    ariaLabel={`Sync heart rate from ${healthSourceName}`}
                    onClick={() =>
                      hrOn ? disconnectHeartRateSync() : connectHeartRateSync()
                    }
                  />
                </IntegrationRow>
              )}

              <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                <button
                  type="button"
                  onClick={handleSyncNow}
                  disabled={!canSyncNow}
                  className={INTEGRATION_SECONDARY_ACTION_CLASS}
                >
                  <RefreshCw
                    size={15}
                    aria-hidden="true"
                    className={isSyncing ? 'animate-spin' : ''}
                  />
                  Sync now
                </button>
                {android &&
                  stepsConnected &&
                  (stepSync?.hasDistanceAccess === false ||
                    stepSync?.hasFlightsAccess === false) && (
                    <button
                      type="button"
                      onClick={() => stepSync?.connect?.()}
                      disabled={
                        (stepStatus as string) ===
                        HealthConnectStatus.CONNECTING
                      }
                      className={INTEGRATION_SECONDARY_ACTION_CLASS}
                    >
                      Allow distance &amp; floors
                    </button>
                  )}
                {android && (
                  <button
                    type="button"
                    onClick={() => stepSync?.openSettings?.()}
                    className={INTEGRATION_SECONDARY_ACTION_CLASS}
                  >
                    Manage permissions
                  </button>
                )}
                {lastSyncedLabel && (
                  <span className="ml-auto text-xs text-muted">
                    Last synced {lastSyncedLabel}
                  </span>
                )}
              </div>
            </div>
            <p className="mt-2 text-xs text-muted">
              Energy Map only reads this data to fill in your{' '}
              {heartRateTracked
                ? 'steps, distance, floors and heart rate'
                : 'steps, distance and floors'}
              ; it never changes anything in {healthSourceName}.{' '}
              {android
                ? 'Revoke access any time from Manage permissions.'
                : 'Manage access in the Health app under Profile → Privacy → Apps.'}
            </p>
          </>
        ) : (
          <p className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-sm text-muted">
            {notInstalled
              ? `${healthSourceName} isn't installed. Install it from Google Play, then come back to connect.`
              : `${healthSourceName} isn't available on this device.`}
          </p>
        )}
      </div>

      {heartRateTracked && (
        <div>
          <SettingLabel>Devices</SettingLabel>
          <PickerButton
            onClick={() => openers?.heartRateSensor?.()}
            ariaLabel="Pair a Bluetooth heart-rate sensor"
          >
            {userData.heartRateSensor?.name ?? 'Pair a chest strap or arm band'}
          </PickerButton>
          <p className="mt-2 text-xs text-muted">
            Any Bluetooth heart-rate sensor that uses the standard heart-rate
            profile.
          </p>
        </div>
      )}

      <div>
        <SettingLabel>Your data</SettingLabel>
        <div className="divide-y divide-border/60 overflow-hidden rounded-lg border border-border bg-surface-highlight/40">
          <div className="flex items-center justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-foreground text-sm font-medium leading-tight">
                Export all data
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {savesToDocuments
                  ? 'Saves one JSON file to your Documents folder'
                  : "Everything you've logged, as one JSON file"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {savesToDocuments && (
                <button
                  type="button"
                  onClick={() => handleExport({ share: true })}
                  disabled={busy !== null}
                  aria-label="Share export"
                  className={INTEGRATION_SECONDARY_ACTION_CLASS}
                >
                  <Share2 size={15} aria-hidden="true" />
                  {busy === 'share' ? 'Sharing…' : 'Share'}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleExport()}
                disabled={busy !== null}
                aria-label="Export all data"
                className={INTEGRATION_SECONDARY_ACTION_CLASS}
              >
                <Download size={15} aria-hidden="true" />
                {busy === 'export' ? 'Exporting…' : 'Export'}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-foreground text-sm font-medium leading-tight">
                Import from file
              </p>
              <p className="mt-0.5 text-xs text-muted">
                Replace the data on this device with an export file
              </p>
            </div>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              disabled={busy !== null}
              aria-label="Import data from file"
              className={INTEGRATION_SECONDARY_ACTION_CLASS}
            >
              <Upload size={15} aria-hidden="true" />
              {busy === 'import' ? 'Reading…' : 'Import'}
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json,text/plain"
              onChange={handleImportFile}
              className="hidden"
              data-testid="import-file-input"
              tabIndex={-1}
              aria-hidden="true"
            />
          </div>
        </div>
        {dataMessage && (
          <p
            role="status"
            className={`mt-2 text-xs ${
              dataMessage.tone === 'error' ? 'text-accent-red' : 'text-muted'
            }`}
          >
            {dataMessage.text}
          </p>
        )}
      </div>
    </div>
  );
};

const AppearanceSection = ({
  userData,
  onFieldChange,
}: SettingsSectionProps) => {
  const backdropStyleKey = normalizeBackdropStyleKey(userData.backdropStyle);
  const homeHeroStyleKey = normalizeHomeHeroStyleKey(userData.homeHeroStyle);
  const fontScaleKey = normalizeFontScaleKey(userData.fontScale);
  const densityKey = normalizeUiDensityKey(userData.uiDensity);
  const motionKey = normalizeMotionPreferenceKey(userData.motionPreference);

  // One block per setting (the page staggers its blocks in); text size and
  // density apply live to the whole app, including this page, so there is no
  // separate preview to maintain.
  return (
    <div className="space-y-6">
      <div>
        <SettingLabel>Color theme</SettingLabel>
        <div
          role="group"
          aria-label="Color theme"
          className="grid grid-cols-2 gap-2 md:grid-cols-4"
        >
          {THEME_OPTIONS.map(({ value, label, swatchClass }) => (
            <SegmentedButton
              key={value}
              active={userData.theme === value}
              activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
              aria-pressed={userData.theme === value}
              onClick={() => onFieldChange?.('theme', value)}
            >
              {/* Stacked + centered so every swatch shares one x-position per
                  column regardless of label width. */}
              <span className="flex flex-col items-center gap-1.5">
                <ThemeSwatch swatchClass={swatchClass} />
                <span className="text-sm">{label}</span>
              </span>
            </SegmentedButton>
          ))}
        </div>
      </div>

      <div>
        <SettingLabel>Background</SettingLabel>
        <div
          role="group"
          aria-label="Background"
          className="grid grid-cols-3 gap-2"
        >
          {BACKDROP_STYLE_OPTIONS.map(({ key, label }) => (
            <SegmentedButton
              key={key}
              active={backdropStyleKey === key}
              activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
              aria-pressed={backdropStyleKey === key}
              onClick={() => onFieldChange?.('backdropStyle', key)}
            >
              <span className="flex flex-col items-center gap-1.5">
                <BackdropSwatch styleKey={key} />
                <span className="text-sm">{label}</span>
              </span>
            </SegmentedButton>
          ))}
        </div>
      </div>

      <div>
        <SettingLabel>Home card</SettingLabel>
        <div
          role="group"
          aria-label="Home card"
          className="grid grid-cols-3 gap-2"
        >
          {HOME_HERO_STYLE_OPTIONS.map(({ key, label }) => (
            <SegmentedButton
              key={key}
              active={homeHeroStyleKey === key}
              activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
              aria-pressed={homeHeroStyleKey === key}
              onClick={() => onFieldChange?.('homeHeroStyle', key)}
            >
              <span className="flex flex-col items-center gap-1.5">
                <HomeHeroStyleSwatch styleKey={key} />
                <span className="text-sm">{label}</span>
              </span>
            </SegmentedButton>
          ))}
        </div>
      </div>

      <div>
        <SettingLabel>Text size</SettingLabel>
        <div
          role="group"
          aria-label="Text size"
          className="grid grid-cols-4 gap-2"
        >
          {FONT_SCALE_OPTIONS.map(({ key, label, scale }) => (
            <SegmentedButton
              key={key}
              active={fontScaleKey === key}
              activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
              aria-pressed={fontScaleKey === key}
              onClick={() => onFieldChange?.('fontScale', key)}
            >
              {/* Stacked like the theme buttons. The glyph grows with the size, and
                  each label is drawn at the size it stands for (absolute units, so
                  neither moves with the setting they describe) - the row reads as
                  a preview. Fixed-height icon slot keeps the labels on one line. */}
              <span className="flex flex-col items-center gap-1">
                <span className="flex h-6 items-end">
                  <Type
                    size={FONT_SCALE_ICON_PX[key]}
                    aria-hidden="true"
                    className="shrink-0"
                  />
                </span>
                <span style={{ fontSize: `${0.875 * scale}rem` }}>{label}</span>
              </span>
            </SegmentedButton>
          ))}
        </div>
      </div>

      <div>
        <SettingLabel>Density</SettingLabel>
        <div
          role="group"
          aria-label="Density"
          className="grid grid-cols-3 gap-2"
        >
          {DENSITY_OPTIONS.map(({ key, label }) => {
            const DensityIcon = DENSITY_ICONS[key];
            return (
              <SegmentedButton
                key={key}
                active={densityKey === key}
                activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
                aria-pressed={densityKey === key}
                onClick={() => onFieldChange?.('uiDensity', key)}
              >
                <span className="flex flex-col items-center gap-1">
                  <DensityIcon
                    size={20}
                    aria-hidden="true"
                    className="shrink-0"
                  />
                  <span className="text-sm">{label}</span>
                </span>
              </SegmentedButton>
            );
          })}
        </div>
      </div>

      <div>
        <SettingLabel>Animations</SettingLabel>
        <div
          role="group"
          aria-label="Animations"
          className="grid grid-cols-4 gap-2"
        >
          {MOTION_PREFERENCE_OPTIONS.map(({ key, label }) => {
            const MotionIcon = MOTION_ICONS[key];
            return (
              <SegmentedButton
                key={key}
                active={motionKey === key}
                activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
                aria-pressed={motionKey === key}
                onClick={() => onFieldChange?.('motionPreference', key)}
              >
                <span className="flex flex-col items-center gap-1">
                  <MotionIcon
                    size={20}
                    aria-hidden="true"
                    className="shrink-0"
                  />
                  <span className="text-sm">{label}</span>
                </span>
              </SegmentedButton>
            );
          })}
        </div>
      </div>
    </div>
  );
};

const EpocSection = ({
  epocEnabled,
  epocCarryoverHours,
  onOpenInfo,
  onOpenWindowPicker,
  onFieldChange,
}: EpocSettings & {
  onOpenInfo?: Opener;
  onOpenWindowPicker?: Opener;
  onFieldChange?: SettingsFieldChange;
}) => (
  <div>
    <InfoHeaderWithToggle
      title="EPOC (Post-Exercise Burn)"
      onInfoClick={onOpenInfo}
      checked={epocEnabled}
      onToggle={() => onFieldChange?.('epocEnabled', !epocEnabled)}
      ariaLabel="Toggle EPOC"
    />

    <p className="text-muted text-xs mb-2">
      Adds post-exercise oxygen consumption to TDEE and carries part of it into
      following days based on session time.
    </p>

    {/* The whole card is the tap target (not just the value chip); the chip is
        a visual affordance only. Spans, not <p>/<div>: button content must be
        phrasing content. */}
    <SettingsReveal open={epocEnabled}>
      <button
        type="button"
        onClick={() => onOpenWindowPicker?.()}
        aria-label="Open carryover window picker"
        className="group mt-3 flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-left transition-all pressable-card focus-ring md:hover:border-muted/50 md:hover:bg-surface-highlight/70"
      >
        <span className="block">
          <span className="block text-foreground text-sm font-medium leading-tight">
            Carryover window
          </span>
          <span className="mt-0.5 block text-muted text-xs">
            Higher values extend how long EPOC can spill into the next day.
          </span>
        </span>
        <span className="flex shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-surface-highlight px-3 py-1 text-sm font-medium text-foreground transition-colors md:group-hover:border-muted/50">
          <span>{epocCarryoverHours}h</span>
          <ChevronsUpDown size={14} className="text-muted shrink-0" />
        </span>
      </button>
    </SettingsReveal>
  </div>
);

const SmartTefSection = ({
  userData,
  useTargetQuickEstimates,
  showFoodModalTefBurn,
  useTargetLiveCard,
  onOpenInfo,
  onFieldChange,
}: SettingsSectionProps & SmartTefSettings & { onOpenInfo?: Opener }) => {
  const smartTefToggles = [
    {
      key: 'food-modal-tef',
      title: 'Show TEF burn in food modals',
      description: 'Displays TEF burn in manual food entry and portion modals.',
      checked: showFoodModalTefBurn,
      onToggle: () =>
        onFieldChange?.('smartTefFoodTefBurnEnabled', !showFoodModalTefBurn),
      ariaLabel: 'Toggle TEF burn in food modals',
    },
    {
      key: 'quick-estimates-target-mode',
      title: 'Use target mode for quick estimates',
      description:
        "Step-range estimates use macro targets instead of today's logged macros.",
      checked: useTargetQuickEstimates,
      onToggle: () => {
        const nextUseTargetQuickEstimates = !useTargetQuickEstimates;
        onFieldChange?.(
          'smartTefQuickEstimatesTargetMode',
          nextUseTargetQuickEstimates
        );

        if (!nextUseTargetQuickEstimates) {
          onFieldChange?.('smartTefLiveCardTargetMode', false);
        }
      },
      ariaLabel: 'Toggle target mode for quick estimates',
    },
  ];

  return (
    <div>
      <InfoHeaderWithToggle
        title="Smart TEF"
        onInfoClick={onOpenInfo}
        checked={userData.smartTefEnabled}
        onToggle={() =>
          onFieldChange?.('smartTefEnabled', !userData.smartTefEnabled)
        }
        ariaLabel="Toggle Smart TEF"
      />

      <p className="text-muted text-xs mb-2">
        TEF (Thermic Effect of Food) is the energy cost of digesting and
        processing food. Smart TEF swaps a one-size-fits-all estimate for a
        macro-based version.
      </p>

      <SettingsReveal open={userData.smartTefEnabled}>
        <div className="mt-3 space-y-2">
          {smartTefToggles.map((toggle) => (
            <SettingToggleCard
              key={toggle.key}
              {...(toggle as SettingToggleCardProps)}
            />
          ))}

          {useTargetQuickEstimates && (
            <SettingToggleCard
              title="Also use target mode for hero/live card"
              description="Live step card uses macro targets instead of today's logged macros."
              checked={useTargetLiveCard}
              onToggle={() =>
                onFieldChange?.(
                  'smartTefLiveCardTargetMode',
                  !useTargetLiveCard
                )
              }
              ariaLabel="Toggle target mode for hero/live card"
            />
          )}
        </div>
      </SettingsReveal>
    </div>
  );
};

const AdaptiveThermogenesisSection = ({
  adaptiveThermogenesisEnabled,
  adaptiveThermogenesisSmartMode,
  adaptiveThermogenesisSmartModeAvailable,
  adaptiveThermogenesisSmartModeDataStatus,
  adaptiveThermogenesisSmoothingEnabled,
  adaptiveThermogenesisSmoothingMethod,
  adaptiveThermogenesisSmoothingWindowDays,
  onOpenInfo,
  onFieldChange,
}: AdaptiveThermogenesisSettings & {
  onOpenInfo?: Opener;
  onFieldChange?: SettingsFieldChange;
}) => {
  const resolvedSmartModeEnabled =
    adaptiveThermogenesisSmartMode && adaptiveThermogenesisSmartModeAvailable;
  const lockMessage = adaptiveThermogenesisSmartModeAvailable
    ? null
    : `Requires ${adaptiveThermogenesisSmartModeDataStatus.minValidDays} intake days and ${adaptiveThermogenesisSmartModeDataStatus.minWeightEntries} weight entries in the last ${adaptiveThermogenesisSmartModeDataStatus.windowDays} days.`;

  // The smoothing-window slider stages its drag value locally and commits to
  // the store on release (pointer up / key up / blur). Writing the store per
  // drag frame re-ran deriveState + the full orchestrator tree at ~60fps.
  // This is the only continuous store-bound control in Settings; every other
  // control still applies immediately through onFieldChange.
  const [dragWindowDays, setDragWindowDays] = useState<number | null>(null);
  const resolvedWindowDays =
    dragWindowDays ?? adaptiveThermogenesisSmoothingWindowDays;
  const commitWindowDays = () => {
    if (dragWindowDays == null) {
      return;
    }

    const valueToCommit = dragWindowDays;
    setDragWindowDays(null);
    if (valueToCommit !== adaptiveThermogenesisSmoothingWindowDays) {
      onFieldChange?.(
        'adaptiveThermogenesisSmoothingWindowDays',
        valueToCommit
      );
    }
  };

  return (
    <div>
      <InfoHeaderWithToggle
        title="Adaptive Thermogenesis"
        onInfoClick={onOpenInfo}
        checked={adaptiveThermogenesisEnabled}
        onToggle={() =>
          onFieldChange?.(
            'adaptiveThermogenesisEnabled',
            !adaptiveThermogenesisEnabled
          )
        }
        ariaLabel="Toggle Adaptive Thermogenesis"
      />

      <p className="text-muted text-xs">
        Adds a metabolic adaptation correction to TDEE. Staged mode uses
        time-in-goal stages, smart mode uses weight/intake trend signal.
      </p>

      <SettingsReveal open={adaptiveThermogenesisEnabled}>
        <div
          className={`mt-3 rounded-lg border px-3 py-2.5 ${
            adaptiveThermogenesisSmartModeAvailable
              ? 'border-border bg-surface-highlight/40'
              : 'border-border/70 bg-surface-highlight/20'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <p
                className={`text-sm font-medium leading-tight ${
                  adaptiveThermogenesisSmartModeAvailable
                    ? 'text-foreground'
                    : 'text-muted'
                }`}
              >
                Use Smart mode
              </p>
              <p className="text-muted text-xs mt-0.5">
                {adaptiveThermogenesisSmartModeAvailable
                  ? 'When off, Adaptive Thermogenesis uses Staged mode.'
                  : lockMessage}
              </p>
            </div>
            <BinarySwitch
              checked={resolvedSmartModeEnabled}
              ariaLabel="Toggle Adaptive Thermogenesis smart mode"
              disabled={!adaptiveThermogenesisSmartModeAvailable}
              onClick={() =>
                onFieldChange?.(
                  'adaptiveThermogenesisSmartMode',
                  !resolvedSmartModeEnabled
                )
              }
            />
          </div>
        </div>
      </SettingsReveal>

      <SettingsReveal
        open={adaptiveThermogenesisEnabled && resolvedSmartModeEnabled}
      >
        <div className="mt-2 space-y-2">
          <SettingToggleCard
            title="Smooth weight signal"
            description="Reduces day-to-day noise before trend slope is calculated."
            checked={adaptiveThermogenesisSmoothingEnabled}
            onToggle={() =>
              onFieldChange?.(
                'adaptiveThermogenesisSmoothingEnabled',
                !adaptiveThermogenesisSmoothingEnabled
              )
            }
            ariaLabel="Toggle adaptive thermogenesis smoothing"
          />

          <SettingsReveal open={adaptiveThermogenesisSmoothingEnabled}>
            <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <SegmentedButton
                  active={adaptiveThermogenesisSmoothingMethod === 'ema'}
                  activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
                  onClick={() =>
                    onFieldChange?.(
                      'adaptiveThermogenesisSmoothingMethod',
                      'ema'
                    )
                  }
                >
                  <span>EMA</span>
                  <span className="text-xs opacity-80 font-normal">
                    Exponential
                  </span>
                </SegmentedButton>
                <SegmentedButton
                  active={adaptiveThermogenesisSmoothingMethod === 'sma'}
                  activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
                  onClick={() =>
                    onFieldChange?.(
                      'adaptiveThermogenesisSmoothingMethod',
                      'sma'
                    )
                  }
                >
                  <span>SMA</span>
                  <span className="text-xs opacity-80 font-normal">Simple</span>
                </SegmentedButton>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-muted">
                  <span>Window</span>
                  <span>{resolvedWindowDays} days</span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={14}
                  step={1}
                  value={resolvedWindowDays}
                  onChange={(event) =>
                    setDragWindowDays(Number(event.target.value))
                  }
                  onPointerUp={commitWindowDays}
                  onKeyUp={commitWindowDays}
                  onBlur={commitWindowDays}
                  style={
                    {
                      '--value': `${((resolvedWindowDays - 3) / 11) * 100}%`,
                    } as CSSProperties
                  }
                  className="w-full cursor-pointer transition-all"
                  aria-label="Adaptive thermogenesis smoothing window"
                />
              </div>
            </div>
          </SettingsReveal>
        </div>
      </SettingsReveal>
    </div>
  );
};

const CustomTdeeModifierSection = ({
  customTdeeModifierEnabled,
  customTdeeModifierPercent,
  onOpenInfo,
  onOpenPicker,
  onFieldChange,
}: CustomTdeeModifierSettings & {
  onOpenInfo?: Opener;
  onOpenPicker?: Opener;
  onFieldChange?: SettingsFieldChange;
}) => (
  <div>
    <InfoHeaderWithToggle
      title="Custom TDEE Modifier"
      onInfoClick={onOpenInfo}
      checked={customTdeeModifierEnabled}
      onToggle={() =>
        onFieldChange?.('customTdeeModifierEnabled', !customTdeeModifierEnabled)
      }
      ariaLabel="Toggle Custom TDEE Modifier"
    />

    <p className="text-muted text-xs mb-2">
      Applies a personal percentage adjustment to your baseline TDEE before
      Adaptive Thermogenesis. Only affects today and future days.
    </p>

    <SettingsReveal open={customTdeeModifierEnabled}>
      <button
        type="button"
        onClick={() => onOpenPicker?.()}
        aria-label="Open custom TDEE modifier picker"
        className="group mt-3 flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-left transition-all pressable-card focus-ring md:hover:border-muted/50 md:hover:bg-surface-highlight/70"
      >
        <span className="block">
          <span className="block text-foreground text-sm font-medium leading-tight">
            Modifier
          </span>
          <span className="mt-0.5 block text-muted text-xs">
            Scales baseline TDEE from -25% to +25%.
          </span>
        </span>
        <span className="flex shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-surface-highlight px-3 py-1 text-sm font-medium text-foreground tabular-nums transition-colors md:group-hover:border-muted/50">
          <span>
            {formatCustomTdeeModifierPercent(customTdeeModifierPercent)}
          </span>
          <ChevronsUpDown size={14} className="text-muted shrink-0" />
        </span>
      </button>
    </SettingsReveal>
  </div>
);
const formatMultiplier = (value: number) => {
  if (!Number.isFinite(value)) {
    return '—';
  }

  const percent = value * 100;
  const rounded = Math.round(percent * 10) / 10;
  return Number.isInteger(rounded)
    ? `${rounded.toFixed(0)}%`
    : `${rounded.toFixed(1)}%`;
};

const NEAT_DAY_CARDS: {
  day: DayType;
  title: string;
  icon: LucideIcon;
  className: string;
}[] = [
  {
    day: 'training',
    title: 'Training Day',
    icon: Dumbbell,
    className: 'border-primary bg-primary',
  },
  {
    day: 'rest',
    title: 'Rest Day',
    icon: BedDouble,
    className: 'border-accent-indigo bg-accent-indigo',
  },
];

// One tappable summary per day type. Tapping opens that day's preset editor
// directly (no intermediate "pick a day" sheet). The card knows whether it is
// today's day type, shows the baseline it produces, and surfaces a one-off
// override for today so the global number is never silently outranked.
const NeatDayCard = ({
  title,
  icon: Icon,
  className,
  presetLabel,
  multiplier,
  baseline,
  isToday,
  todayOverride,
  onClick,
  energy,
}: NeatDayCardProps) => (
  <button
    onClick={onClick}
    type="button"
    aria-label={`Edit ${title} NEAT, ${presetLabel}, offset ${formatMultiplier(multiplier)}`}
    className={`w-full text-left p-3 md:p-4 rounded-lg border-2 text-primary-foreground transition-all press-feedback focus-ring md:hover:brightness-110 flex items-center gap-3 ${className}`}
  >
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-highlight/20">
      <Icon size={20} aria-hidden="true" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-2">
        <span className="font-semibold text-sm md:text-base">{title}</span>
        {isToday && (
          <span className="rounded-full bg-surface-highlight/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
            Today
          </span>
        )}
      </span>
      <span className="block text-xs md:text-sm opacity-90">
        {presetLabel} • NEAT offset: {formatMultiplier(multiplier)}
      </span>
      {baseline !== null && (
        <span className="block text-xs opacity-75">
          ~{energy.value(baseline)} {energy.shortUnit} baseline (BMR + NEAT)
        </span>
      )}
      {todayOverride && (
        <span className="mt-1 block text-xs font-medium">
          Today is overridden to {formatMultiplier(todayOverride.multiplier)}
          {todayOverride.label ? ` (${todayOverride.label})` : ''}
        </span>
      )}
    </span>
    <ChevronRight
      size={18}
      className="shrink-0 opacity-75"
      aria-hidden="true"
    />
  </button>
);

const ACTIVITY_HERO_ICONS: Record<ActivityHeroKey, LucideIcon> = {
  [ACTIVITY_HERO_KEYS.STEPS]: Footprints,
  [ACTIVITY_HERO_KEYS.WORKOUT]: Dumbbell,
  [ACTIVITY_HERO_KEYS.CARDIO]: Heart,
};

const ACTIVITY_HERO_KEY_STEPS: Record<string, number> = {
  ArrowUp: -1,
  ArrowDown: 1,
};

const ActivityHeroOrderRow = ({
  heroKey,
  index,
  count,
  onStep,
  onDragEnd,
}: ActivityHeroOrderRowProps) => {
  const dragControls = useDragControls();
  const [isDragging, setIsDragging] = useState(false);
  const { label, description } = ACTIVITY_HERO_DEFINITIONS[heroKey];
  const Icon = ACTIVITY_HERO_ICONS[heroKey] ?? Activity;

  return (
    <Reorder.Item
      value={heroKey}
      dragListener={false}
      dragControls={dragControls}
      onDragStart={() => setIsDragging(true)}
      onDragEnd={() => {
        setIsDragging(false);
        onDragEnd();
      }}
      className={`relative flex min-h-14 items-center gap-3 rounded-xl border py-1.5 pl-3 pr-1 ${
        isDragging
          ? 'border-accent-blue/60 bg-surface-highlight shadow-xl'
          : 'border-border bg-surface-highlight/40 shadow-sm'
      }`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-blue/10 text-accent-blue ring-1 ring-accent-blue/20">
        <Icon size={18} aria-hidden="true" className="shrink-0" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium leading-tight text-foreground">
          {label}
        </span>
        <span className="mt-0.5 block text-xs text-muted">{description}</span>
      </span>
      <span className="shrink-0 text-xs font-semibold text-accent-blue">
        Slot {index + 1}
      </span>
      <button
        type="button"
        aria-label={`Move ${label}, slot ${index + 1} of ${count}. Drag, or use the up and down arrow keys.`}
        onPointerDown={(event) => dragControls.start(event)}
        onKeyDown={(event) => {
          const step = ACTIVITY_HERO_KEY_STEPS[event.key];
          if (!step) return;
          event.preventDefault();
          onStep(heroKey, index + step);
        }}
        className="flex h-11 w-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted focus-ring active:cursor-grabbing md:hover:text-foreground"
      >
        <GripVertical size={18} aria-hidden="true" className="shrink-0" />
      </button>
    </Reorder.Item>
  );
};

const ActivityHeroOrderSection = ({
  activityHeroOrder,
  onFieldChange,
}: {
  activityHeroOrder: ActivityHeroKey[];
  onFieldChange?: SettingsFieldChange;
}) => {
  const storedOrder = normalizeActivityHeroOrder(activityHeroOrder);
  const [draftOrder, setDraftOrder] = useState<ActivityHeroKey[] | null>(null);
  const draftOrderRef = useRef<ActivityHeroKey[] | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const order = draftOrder ?? storedOrder;
  const isDefaultOrder = isSameActivityHeroOrder(
    order,
    DEFAULT_ACTIVITY_HERO_ORDER
  );

  const saveOrder = (next: ActivityHeroKey[]) => {
    if (!isSameActivityHeroOrder(next, storedOrder)) {
      onFieldChange?.('activityHeroOrder', next);
    }
  };

  const handleStep = (key: ActivityHeroKey, toIndex: number) => {
    const next = moveActivityHero(order, key, toIndex);
    if (next === order) return;
    saveOrder(next);
    setAnnouncement(
      `${ACTIVITY_HERO_DEFINITIONS[key].label} moved to slot ${next.indexOf(key) + 1} of ${next.length}.`
    );
  };

  const handleReorder = (next: ActivityHeroKey[]) => {
    draftOrderRef.current = next;
    setDraftOrder(next);
  };

  const commitDraft = () => {
    const next = draftOrderRef.current;
    draftOrderRef.current = null;
    if (next) saveOrder(next);
    setDraftOrder(null);
  };

  return (
    <div className="border-t border-border/70 pt-6 space-y-3">
      <div>
        <SettingLabel>Activity screen order</SettingLabel>
        <Reorder.Group
          as="ol"
          axis="y"
          values={order}
          onReorder={handleReorder}
          aria-label="Activity hero order"
          className="space-y-2"
        >
          {order.map((heroKey, index) => (
            <ActivityHeroOrderRow
              key={heroKey}
              heroKey={heroKey}
              index={index}
              count={order.length}
              onStep={handleStep}
              onDragEnd={commitDraft}
            />
          ))}
        </Reorder.Group>
        <p className="mt-2 text-xs text-muted">
          Drag a handle to reorder Live Steps, Workouts and Cardio on the
          Activity tab.
        </p>
        <p className="sr-only" role="status">
          {announcement}
        </p>
      </div>

      <button
        type="button"
        disabled={isDefaultOrder}
        onClick={() => {
          saveOrder([...DEFAULT_ACTIVITY_HERO_ORDER]);
          setAnnouncement('Default Activity order restored.');
        }}
        aria-label="Reset activity hero order"
        className={`flex min-h-12 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left shadow-sm transition-all focus-ring ${
          isDefaultOrder
            ? 'cursor-not-allowed border-border/60 bg-surface-highlight/25'
            : 'border-border bg-surface-highlight/40 pressable-card md:hover:border-muted/50 md:hover:bg-surface-highlight/70'
        }`}
      >
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${
            isDefaultOrder
              ? 'bg-surface-highlight/60 text-muted ring-border'
              : 'bg-accent-blue/10 text-accent-blue ring-accent-blue/20'
          }`}
        >
          <RotateCcw size={16} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-tight text-foreground">
            Default order
          </span>
          <span className="mt-0.5 block text-xs text-muted">
            {DEFAULT_ACTIVITY_HERO_ORDER.map(
              (key) => ACTIVITY_HERO_DEFINITIONS[key].label
            ).join(', ')}
          </span>
        </span>
      </button>
    </div>
  );
};

const DailyActivitySection = ({
  userData,
  bmr,
  onFieldChange,
  onDailyActivityClick,
  onOpenNeatInfo,
  onOpenStepGoalPicker,
  onOpenStepLengthPicker,
  onOpenStepRanges,
}: DailyActivitySectionProps) => {
  const { energy, distance, stepLength } = useUnits();
  const stepGoal = Number(userData.stepGoal);
  const stepRanges = Array.isArray(userData.stepRanges)
    ? userData.stepRanges
    : [];
  const stepPace = normalizeStepPace(userData.stepPace);
  const selectedPace = getStepPaceOption(stepPace);
  const customStepLengthCm = normalizeCustomStepLengthCm(
    userData.customStepLengthCm
  );
  const hasCustomStepLength = customStepLengthCm != null;
  const autoStepLengthCm = estimateAutoStepLengthCm({
    height: userData.height,
    gender: userData.gender,
    stepPace,
  });
  const effectiveStepLengthCm = customStepLengthCm ?? autoStepLengthCm;
  const burnPer1k = Math.round(
    getStepCaloriesDetails(1000, {
      weight: userData.weight,
      height: userData.height,
      gender: userData.gender,
      stepPace,
      customStepLengthCm,
    }).calories
  );

  const presets = userData.activityPresets ?? defaultPresetKeys;
  const multipliers =
    userData.activityMultipliers ?? DEFAULT_ACTIVITY_MULTIPLIERS;

  const todayKey = getTodayDateKey();
  const targetStepInfo = resolveCalorieTargetSteps(userData, todayKey);
  const isLiveStepsTarget = targetStepInfo.isLiveTarget;
  const injectTargetStepsEnabled = Boolean(
    userData.injectCalorieTargetStepsToTdee
  );
  const todayDay = (userData.trainingSessions ?? []).some(
    (session) => normalizeDateKey(session?.date) === todayKey
  )
    ? 'training'
    : 'rest';
  const todayOverride = userData.dailyNeatOverrides?.[todayKey] ?? null;

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2">
          <button
            type="button"
            onClick={() => onOpenNeatInfo?.()}
            className="inline-flex items-center gap-1.5 text-foreground/80 text-sm md:hover:text-foreground transition-colors focus-ring rounded-md px-1 pressable-inline"
            aria-label="About Daily NEAT"
          >
            <span>Daily NEAT (Non-Exercise Activity)</span>
            <Info size={14} aria-hidden="true" />
          </button>
        </div>
        <p className="text-muted text-xs mb-2">
          Everyday movement excluding steps (standing, posture, fidgeting,
          chores). Steps are counted separately below.
        </p>
        <div className="space-y-2">
          {NEAT_DAY_CARDS.map(({ day, title, icon, className }) => {
            const preset = getActivityPresetByKey(
              day,
              presets[day] ?? 'default'
            );
            const multiplier =
              multipliers[day] ?? DEFAULT_ACTIVITY_MULTIPLIERS[day];
            const isToday = day === todayDay;

            return (
              <NeatDayCard
                key={day}
                energy={energy}
                title={title}
                icon={icon}
                className={className}
                presetLabel={preset ? preset.label : 'Custom'}
                multiplier={multiplier}
                baseline={
                  Number.isFinite(bmr)
                    ? Math.round(bmr + bmr * multiplier)
                    : null
                }
                isToday={isToday}
                todayOverride={isToday ? todayOverride : null}
                onClick={() => onDailyActivityClick?.(day)}
              />
            );
          })}
        </div>
      </div>

      <div>
        <SettingLabel>Daily step goal</SettingLabel>
        <PickerButton
          onClick={() => onOpenStepGoalPicker?.()}
          ariaLabel="Open step goal picker"
        >
          {Number.isFinite(stepGoal) && stepGoal > 0
            ? `${stepGoal.toLocaleString()} steps`
            : 'Not set'}
        </PickerButton>
      </div>

      <div>
        <SettingLabel>Step ranges</SettingLabel>
        <PickerButton
          onClick={() => onOpenStepRanges?.()}
          ariaLabel="Open step ranges"
        >
          {stepRanges.length} {stepRanges.length === 1 ? 'range' : 'ranges'}
          {stepRanges.length > 0 && (
            <span className="block truncate text-xs font-normal text-muted">
              {stepRanges.join(' · ')}
            </span>
          )}
        </PickerButton>
      </div>

      <SettingToggleCard
        title="Use target steps for today's TDEE"
        descriptionClassName="text-[11px]"
        description={
          isLiveStepsTarget
            ? "Unavailable with Today's Steps (Live)."
            : injectTargetStepsEnabled && targetStepInfo.available
              ? `Uses ${targetStepInfo.steps!.toLocaleString()} est. steps (${targetStepInfo.sourceLabel}).`
              : "Injects active target steps into today's TDEE."
        }
        checked={injectTargetStepsEnabled && !isLiveStepsTarget}
        disabled={isLiveStepsTarget}
        ariaLabel="Use target steps for today's TDEE"
        onToggle={() =>
          onFieldChange?.(
            'injectCalorieTargetStepsToTdee',
            !injectTargetStepsEnabled
          )
        }
      />

      <div className="border-t border-border/70 pt-6 space-y-5">
        <div>
          <SettingLabel>Walking pace</SettingLabel>
          <div
            role="group"
            aria-label="Walking pace"
            className="grid grid-cols-3 gap-2"
          >
            {STEP_PACE_PRESETS.map((preset) => (
              <SegmentedButton
                key={preset.id}
                active={stepPace === preset.id}
                activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
                aria-pressed={stepPace === preset.id}
                onClick={() => onFieldChange?.('stepPace', preset.id)}
              >
                <span className="text-sm">{preset.label}</span>
                <span className="text-xs opacity-80 font-normal">
                  {distance.formatSpeed(preset.speedKmh)}
                </span>
              </SegmentedButton>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">
            {selectedPace.description} About {energy.format(burnPer1k)} per
            1,000 steps net (above BMR).
          </p>
        </div>

        <div>
          <SettingLabel>Step length</SettingLabel>
          <PickerButton
            onClick={() => onOpenStepLengthPicker?.()}
            ariaLabel="Set step length"
          >
            {stepLength.format(effectiveStepLengthCm)} ·{' '}
            {hasCustomStepLength ? 'custom' : 'auto'}
          </PickerButton>
          {hasCustomStepLength && (
            <button
              type="button"
              onClick={() => onFieldChange?.('customStepLengthCm', null)}
              className="mt-1.5 text-xs font-medium text-accent-blue focus-ring rounded px-1 pressable-inline"
            >
              Use automatic estimate
            </button>
          )}
          <p className="mt-1.5 text-xs text-muted">
            Synced walking distance from your health app is used automatically
            when available; step length is used when no distance is synced.
          </p>
        </div>
      </div>

      <ActivityHeroOrderSection
        activityHeroOrder={userData.activityHeroOrder}
        onFieldChange={onFieldChange}
      />
    </div>
  );
};

const GOAL_BORDER_CLASS_BY_BG: Record<string, string> = {
  'bg-accent-purple': 'border-accent-purple',
  'bg-accent-green': 'border-accent-green',
  'bg-accent-blue': 'border-accent-blue',
  'bg-accent-yellow': 'border-accent-yellow',
  'bg-accent-orange': 'border-accent-orange',
};

const FoodNutritionSection = ({
  userData,
  calorieTargetCalories,
  calorieTargetLabel,
  isGoalLocked = false,
  goalDailyBalanceTarget = null,
  goalDurationDays = null,
  onFieldChange,
  onOpenGoalPicker,
  onOpenGoalInfo,
  onOpenCalorieTargetPicker,
  onOpenMacroPicker,
  onClearCachedFoods,
}: FoodNutritionSectionProps) => {
  const units = useUnits();
  const { energy } = units;
  const resolvedGoalKey =
    userData.selectedGoal && GOAL_DEFINITIONS[userData.selectedGoal]
      ? userData.selectedGoal
      : 'maintenance';
  const selectedGoalMeta =
    GOAL_DEFINITIONS[resolvedGoalKey] ?? GOAL_DEFINITIONS.maintenance;
  const GoalIcon = selectedGoalMeta.icon;
  const goalBorderClass =
    GOAL_BORDER_CLASS_BY_BG[selectedGoalMeta.color] ??
    'border-primary-foreground';
  const goalDescription = describeActiveGoalTarget(
    resolvedGoalKey,
    selectedGoalMeta,
    units,
    goalDailyBalanceTarget
  );
  const dayInGoal =
    !isGoalLocked &&
    goalDurationDays != null &&
    Number.isFinite(Number(goalDurationDays)) &&
    Number(goalDurationDays) >= 0
      ? Math.floor(Number(goalDurationDays)) + 1
      : null;

  const resolvedCalorieTarget = Number(calorieTargetCalories);
  const hasCalorieTarget =
    Number.isFinite(resolvedCalorieTarget) && resolvedCalorieTarget > 0;

  const defaultEntry = normalizeFoodSearchDefaultEntry(
    userData.foodSearchDefaultEntry
  );
  const defaultEntryOption =
    FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS.find(
      (option) => option.id === defaultEntry
    ) ?? FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS[0];

  const split = normalizeMacroRecommendationSplit(
    userData.macroRecommendationSplit
  );
  const lockedMacroCount = Object.values(
    normalizeMacroLocks(userData.macroLocks)
  ).filter((grams) => grams !== null && grams !== undefined).length;

  const cachedFoodCount = Array.isArray(userData.cachedFoods)
    ? userData.cachedFoods.length
    : 0;

  const onTargetTolerance = normalizeOnTargetTolerance(
    userData.onTargetToleranceKcal
  );
  const onTargetOption =
    ON_TARGET_TOLERANCE_OPTIONS.find(
      (option) => option.value === onTargetTolerance
    ) ?? ON_TARGET_TOLERANCE_OPTIONS[0];

  const { range: calorieTargetRange } = judgeIntakeAgainstTarget({
    targetCalories: hasCalorieTarget ? Math.round(resolvedCalorieTarget) : 0,
    tolerance: onTargetTolerance,
  });
  const calorieTargetRangeText = hasCalorieTarget
    ? calorieTargetRange
      ? formatIntakeRange(calorieTargetRange, units)
      : energy.value(Math.round(resolvedCalorieTarget))
    : null;

  const toPercent = (ratio: number) =>
    `${Math.round((Number(ratio) || 0) * 100)}%`;

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2">
          <button
            type="button"
            onClick={() => onOpenGoalInfo?.()}
            className="inline-flex items-center gap-1.5 text-foreground/80 text-sm md:hover:text-foreground transition-colors focus-ring rounded-md px-1 pressable-inline"
            aria-label="About goals"
          >
            <span>Goal</span>
            <Info size={14} aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          onClick={isGoalLocked ? undefined : () => onOpenGoalPicker?.()}
          disabled={isGoalLocked}
          aria-label="Open goal picker"
          className={`w-full rounded-xl border-2 px-4 py-3 text-left text-primary-foreground shadow-md transition-all flex items-center justify-between gap-3 ${selectedGoalMeta.color} ${goalBorderClass} ${
            isGoalLocked
              ? 'cursor-default opacity-90'
              : 'pressable-card focus-ring md:hover:brightness-105 active:scale-[0.99]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <GoalIcon size={26} className="shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <p className="font-bold text-base leading-tight truncate">
                  {selectedGoalMeta.label}
                </p>
                {dayInGoal != null && (
                  <span className="shrink-0 rounded-full bg-background/25 px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                    Day {dayInGoal}
                  </span>
                )}
              </div>
              {goalDescription && (
                <p className="text-xs opacity-90 mt-0.5 truncate">
                  {goalDescription}
                </p>
              )}
            </div>
          </div>
          {isGoalLocked ? (
            <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-background/25 px-2.5 py-1 text-[11px] font-semibold">
              <Lock size={12} aria-hidden="true" />
              Phase
            </span>
          ) : (
            <span className="shrink-0 inline-flex items-center gap-0.5 text-xs font-medium opacity-85">
              <span>Tap to change</span>
              <ChevronRight size={14} aria-hidden="true" />
            </span>
          )}
        </button>
        {isGoalLocked && (
          <p className="mt-1.5 text-xs text-muted">
            Locked by your active phase. End or edit the phase in Logbook to
            change your goal.
          </p>
        )}
      </div>

      <div>
        <SettingLabel>Calorie target</SettingLabel>
        <button
          type="button"
          onClick={() => onOpenCalorieTargetPicker?.()}
          aria-label="Open calorie target picker"
          className="w-full bg-surface-highlight/50 border border-border/50 rounded-lg px-3 py-2 text-left flex items-center justify-between gap-2 shadow-xs md:hover:bg-surface-highlight transition-all pressable-card focus-ring"
        >
          <div className="flex-1 min-w-0">
            <p className="text-muted text-xs mb-0.5">Active target</p>
            <p className="text-foreground text-sm font-semibold truncate tabular-nums">
              {calorieTargetRangeText ? (
                <>
                  {calorieTargetRangeText} {energy.unit}
                  {calorieTargetLabel && (
                    <span className="text-muted font-normal ml-2">
                      ({calorieTargetLabel})
                    </span>
                  )}
                </>
              ) : (
                'Choose target'
              )}
            </p>
          </div>
          <Settings2
            size={20}
            className="text-muted shrink-0"
            aria-hidden="true"
          />
        </button>
      </div>

      <div>
        <SettingLabel>Macro targets</SettingLabel>
        <PickerButton
          onClick={() => onOpenMacroPicker?.()}
          ariaLabel="Open macro split picker"
        >
          <span className="inline-flex items-center gap-2">
            <ChartPie
              size={18}
              aria-hidden="true"
              className="shrink-0 text-accent-blue"
            />
            <span>
              P {toPercent(split.protein)} · C {toPercent(split.carbs)} · F{' '}
              {toPercent(split.fats)}
            </span>
          </span>
          {lockedMacroCount > 0 && (
            <span className="block text-xs font-normal text-muted">
              {lockedMacroCount} {lockedMacroCount === 1 ? 'macro' : 'macros'}{' '}
              locked to grams
            </span>
          )}
        </PickerButton>
      </div>

      <div>
        <SettingLabel>On-target range</SettingLabel>
        <div
          role="group"
          aria-label="On-target range"
          className="grid grid-cols-4 gap-2"
        >
          {ON_TARGET_TOLERANCE_OPTIONS.map(({ value }) => (
            <SegmentedButton
              key={value}
              active={onTargetTolerance === value}
              activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
              aria-pressed={onTargetTolerance === value}
              onClick={() => onFieldChange?.('onTargetToleranceKcal', value)}
            >
              <span className="text-sm">±{energy.value(value)}</span>
            </SegmentedButton>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          {onTargetOption.label}: a day counts as on target when its balance
          lands within {energy.format(onTargetOption.value)} of your goal&apos;s
          daily target. Used by the Daily Ledger and the Tracker&apos;s calorie
          target range.
        </p>
      </div>

      <div>
        <SettingLabel>Food search opens in</SettingLabel>
        <div
          role="group"
          aria-label="Food search default view"
          className="grid grid-cols-2 gap-2"
        >
          {FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS.map(({ id, label }) => (
            <SegmentedButton
              key={id}
              active={defaultEntry === id}
              activeClassName={BUTTON_ACTIVE_PRIMARY_CLASS}
              aria-pressed={defaultEntry === id}
              onClick={() => onFieldChange?.('foodSearchDefaultEntry', id)}
            >
              <span className="text-sm">{label}</span>
            </SegmentedButton>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          {defaultEntryOption.description}
        </p>
      </div>

      <div>
        <SettingLabel>Cached foods</SettingLabel>
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium leading-tight text-foreground">
              {cachedFoodCount.toLocaleString()}{' '}
              {cachedFoodCount === 1 ? 'food' : 'foods'} saved
            </p>
            <p className="mt-0.5 text-xs text-muted">
              From online search and barcode scans
            </p>
          </div>
          <button
            type="button"
            disabled={cachedFoodCount === 0}
            onClick={() => onClearCachedFoods?.()}
            aria-label="Clear cached foods"
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition-all focus-ring ${
              cachedFoodCount === 0
                ? 'cursor-not-allowed border-border/60 text-muted opacity-60'
                : 'border-accent-red/40 bg-accent-red/15 text-accent-red pressable-inline md:hover:bg-accent-red/25'
            }`}
          >
            <Trash2 size={15} aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </div>
    </div>
  );
};
