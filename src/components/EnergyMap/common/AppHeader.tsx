import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CalendarDays,
  Check,
  ChevronRight,
  ChevronsLeftRight,
  Moon,
  RotateCcw,
  Scale,
  Settings,
  Sun,
  Sunrise,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  BurnIcon,
  CaloriesIcon,
} from '../../../constants/appearance/appIcons.ts';
import { getNutritionTotalsForDate } from '../../../utils/food/nutritionTotals.ts';
import { useCarouselDragVarSink } from '../../../hooks/useCarouselDragVarSink.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { formatDateLabel } from '../../../utils/measurements/weight.ts';
import {
  formatDateKeyLocal,
  normalizeDateKey,
} from '../../../utils/data/dateKeys.ts';
import { LiveHeartRatePill } from './LiveHeartRatePill.tsx';
import { NotificationBellButton } from './NotificationBellButton.tsx';
import { GLASS_PILL_CLASS } from './glassStyles.ts';
import {
  SCREEN_DRAG_DURATION_VAR,
  SCREEN_DRAG_PROGRESS_VAR,
  getRingCopyOffsets,
} from '../../../utils/visuals/carouselLoop.ts';
import { SCREEN_KEYS } from '../../../constants/navigation/screens.ts';
import { normalizeOnTargetTolerance } from '../../../constants/goals/onTarget.ts';
import {
  INTAKE_TARGET_STATUS,
  buildDayLedgerCardSummary,
  formatSignedBalance,
  judgeIntakeAgainstTarget,
} from '../../../utils/calculations/dayLedgerPresentation.ts';
import { calculateRollingEnergyBalance } from '../../../utils/calculations/rollingEnergyBalance.ts';
import {
  computeAdaptiveThermogenesis,
  resolveAdaptiveThermogenesisMode,
} from '../../../utils/calculations/adaptiveThermogenesis.ts';
import {
  clampCustomTdeeModifierPercent,
  formatCustomTdeeModifierPercent,
} from '../../../utils/calculations/customTdeeModifier.ts';
import type { ScreenKey } from '../../../constants/navigation/screens.ts';
import type { NutritionData } from '../../../types/food.ts';
import type { WeightEntry } from '../../../types/measurements.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type {
  DailySnapshot,
  DailySnapshots,
} from '../../../types/snapshots.ts';
import type { SmoothingMethod } from '../../../types/userData.ts';
import type { SessionKind } from '../../../utils/notifications/notificationPlanner.ts';

interface SwipeBarProps {
  count: number;
  activeScreen: number;
  loop: boolean;
}

interface CompanionPill {
  key: string;
  icon: LucideIcon;
  iconClass: string;
  accentVar: string;
  text: string;
  onClick?: () => void;
}

interface AppHeaderProps {
  activeScreen: number;
  activeScreenKey: ScreenKey;
  screenCount: number;
  loopScreens?: boolean;
  nutritionData?: NutritionData | null;
  trackerSelectedDate: string;
  calorieTargetCalories?: number;
  todayCalorieTargetCalories?: number | null;
  onTargetToleranceKcal?: number;
  weightEntries?: WeightEntry[] | null;
  todaySnapshot?: DailySnapshot | null;
  todayTrackedSteps?: number | null;
  dailySnapshots?: DailySnapshots | null;
  selectedGoal?: string | null;
  goalChangedAt?: number | null;
  adaptiveThermogenesisEnabled?: boolean;
  adaptiveThermogenesisSmartMode?: boolean;
  adaptiveThermogenesisSmoothingEnabled?: boolean;
  adaptiveThermogenesisSmoothingMethod?: SmoothingMethod;
  adaptiveThermogenesisSmoothingWindowDays?: number;
  showSwipeHint: boolean;
  onDismissSwipeHint: () => void;
  onOpenNotifications: () => void;
  unreadNotificationCount?: number;
  onOpenSettings: () => void;
  onOpenLiveHeartRate: (kind: SessionKind) => void;
  onJumpTrackerToToday?: () => void;
  onOpenYesterdayLedger?: (dateKey: DateKey) => void;
  onOpenDayLedgerCalendar?: () => void;
  onOpenTodayBreakdown?: () => void;
  onOpenCalorieMap?: () => void;
  onOpenRollingEnergyBalance?: () => void;
}

const MINUTE_MS = 60_000;

const SHORT_PAST_DATE: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
};

const getTimeOfDayInfo = (hour: number) => {
  if (hour < 12) {
    return { label: 'Morning', icon: Sunrise, iconClass: 'text-accent-amber' };
  }
  if (hour < 18) {
    return { label: 'Afternoon', icon: Sun, iconClass: 'text-accent-amber' };
  }
  return { label: 'Evening', icon: Moon, iconClass: 'text-accent-indigo' };
};

// Track geometry is px-only on purpose: the app's root font-size scales by
// breakpoint (13.5px mobile / 17px desktop), which would drift rem-based
// spacing away from the px-based gliding thumb.
// Track width = count * BAR_STEP_PX so loop ring copies (±count) sit strictly
// outside the clipped track at rest.
const BAR_HEIGHT_PX = 5;
const BAR_THUMB_WIDTH_PX = 12;
const BAR_STEP_PX = 12;

const SwipeBar = ({ count, activeScreen, loop }: SwipeBarProps) => {
  // The indicator track (and its ring copies) reads the live drag variables;
  // they are written onto this element instead of `:root` so a drag frame only
  // invalidates this tiny subtree — see utils/visuals/carouselDragVars.ts.
  const dragVarSinkRef = useCarouselDragVarSink();

  return (
    <div
      ref={dragVarSinkRef}
      data-testid="header-swipe-indicator"
      className="relative shrink-0 overflow-hidden rounded-full bg-muted/25"
      style={{
        width: count * BAR_STEP_PX,
        height: BAR_HEIGHT_PX,
      }}
      aria-hidden="true"
    >
      {/* Same ring trick as the tab-bar circle: three copies one track apart, so a
          loop-seam crossing glides the thumb off one end and the next copy in
          at the other (clipped by this track) instead of snapping back. */}
      {getRingCopyOffsets(loop).map((copy) => (
        <span
          key={copy}
          className="carousel-drag-sync absolute left-0 top-0 rounded-full bg-primary"
          style={{
            width: BAR_THUMB_WIDTH_PX,
            height: BAR_HEIGHT_PX,
            boxShadow: '0 0 8px rgb(var(--primary) / 0.65)',
            transform: `translateX(calc((var(${SCREEN_DRAG_PROGRESS_VAR}, ${activeScreen + 1}) - 1 + ${copy * count}) * ${BAR_STEP_PX}px))`,
            transition: `transform var(${SCREEN_DRAG_DURATION_VAR}, 0.35s) cubic-bezier(0.22, 1, 0.36, 1)`,
          }}
        />
      ))}
    </div>
  );
};

const PILL_CROSSFADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.2, ease: 'linear' },
} as const;

/**
 * Top header zone: compact uppercase time-of-day eyebrow + fused Bell|Settings
 * capsule above a tappable Cross-Screen Companion glass shortcut pill paired
 * with the live drag-linked swipe indicator.
 *
 * Thin display component — all numbers come from canonical helpers
 * (`getNutritionTotalsForDate`, `buildDayLedgerCardSummary`,
 * `calculateRollingEnergyBalance`, `computeAdaptiveThermogenesis`,
 * `judgeIntakeAgainstTarget`, `formatSignedBalance`); no math is duplicated.
 */
export const AppHeader = ({
  activeScreen,
  activeScreenKey,
  screenCount,
  loopScreens = true,
  nutritionData,
  trackerSelectedDate,
  calorieTargetCalories,
  todayCalorieTargetCalories,
  onTargetToleranceKcal,
  weightEntries,
  todaySnapshot,
  dailySnapshots,
  selectedGoal = null,
  goalChangedAt,
  adaptiveThermogenesisEnabled,
  adaptiveThermogenesisSmartMode,
  adaptiveThermogenesisSmoothingEnabled,
  adaptiveThermogenesisSmoothingMethod,
  adaptiveThermogenesisSmoothingWindowDays,
  showSwipeHint,
  onDismissSwipeHint,
  onOpenNotifications,
  unreadNotificationCount,
  onOpenSettings,
  onOpenLiveHeartRate,
  onJumpTrackerToToday,
  onOpenYesterdayLedger,
  onOpenDayLedgerCalendar,
  onOpenTodayBreakdown,
  onOpenCalorieMap,
  onOpenRollingEnergyBalance,
}: AppHeaderProps) => {
  const [now, setNow] = useState(() => new Date());
  const units = useUnits();

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(new Date()), MINUTE_MS);
    return () => window.clearInterval(intervalId);
  }, []);

  const todayKey = formatDateKeyLocal(now);
  const timeOfDay = getTimeOfDayInfo(now.getHours());
  const TimeIcon = timeOfDay.icon;
  const weekdayLabel = now.toLocaleDateString(undefined, { weekday: 'short' });
  const dayMonthLabel = `${now.getDate()} ${now.toLocaleDateString(undefined, { month: 'short' })}`;
  const tolerance = normalizeOnTargetTolerance(onTargetToleranceKcal);

  const todayIntake = useMemo(
    () => getNutritionTotalsForDate(nutritionData ?? {}, todayKey).calories,
    [nutritionData, todayKey]
  );

  const ledgerSummary = useMemo(
    () =>
      buildDayLedgerCardSummary({
        snapshots: dailySnapshots,
        todayKey,
        tolerance,
        currentGoal: selectedGoal ?? null,
      }),
    [dailySnapshots, todayKey, tolerance, selectedGoal]
  );

  const rollingBalance = useMemo(
    () =>
      calculateRollingEnergyBalance({
        snapshots: dailySnapshots,
        windowDays: 7,
        asOfDate: todayKey,
      }),
    [dailySnapshots, todayKey]
  );

  const adaptiveThermogenesis = useMemo(() => {
    const mode = resolveAdaptiveThermogenesisMode({
      userData: {
        adaptiveThermogenesisEnabled,
        adaptiveThermogenesisSmartMode,
      },
    });
    const result = computeAdaptiveThermogenesis({
      selectedGoal: selectedGoal ?? 'maintenance',
      goalChangedAt,
      dateKey: todayKey,
      dailySnapshots,
      weightEntries: weightEntries ?? [],
      adaptiveSmoothingEnabled: adaptiveThermogenesisSmoothingEnabled,
      adaptiveSmoothingMethod: adaptiveThermogenesisSmoothingMethod,
      adaptiveSmoothingWindowDays: adaptiveThermogenesisSmoothingWindowDays,
      mode,
    });
    return { mode, result };
  }, [
    adaptiveThermogenesisEnabled,
    adaptiveThermogenesisSmartMode,
    adaptiveThermogenesisSmoothingEnabled,
    adaptiveThermogenesisSmoothingMethod,
    adaptiveThermogenesisSmoothingWindowDays,
    dailySnapshots,
    goalChangedAt,
    selectedGoal,
    todayKey,
    weightEntries,
  ]);

  const pill: CompanionPill | null = useMemo(() => {
    // Keyed on the screen, not its slot: the user can re-order the screens.
    switch (activeScreenKey) {
      case SCREEN_KEYS.TRACKER: {
        const normalizedSelected = normalizeDateKey(trackerSelectedDate);
        if (normalizedSelected && normalizedSelected !== todayKey) {
          const shortDate = formatDateLabel(
            normalizedSelected,
            SHORT_PAST_DATE
          );
          return {
            key: `tracker-past-${normalizedSelected}`,
            icon: RotateCcw,
            iconClass: 'text-accent-blue',
            accentVar: '--accent-blue',
            text: `${shortDate} · Jump to Today`,
            onClick: onJumpTrackerToToday,
          };
        }

        const tdee = Math.round(Number(todaySnapshot?.tdee) || 0);
        const modifierPercent = clampCustomTdeeModifierPercent(
          todaySnapshot?.customTdeeModifierPercent,
          0
        );
        const modifierSuffix =
          modifierPercent !== 0
            ? ` (${formatCustomTdeeModifierPercent(modifierPercent)})`
            : '';
        let text = 'Burned · View breakdown';
        if (tdee > 0 && todayIntake > 0) {
          const netText = formatSignedBalance(tdee - todayIntake, units);
          text = `Burned · ≈${units.energy.value(tdee)} ${units.energy.unit}${modifierSuffix} (${netText} net)`;
        } else if (tdee > 0) {
          text = `Burned · ≈${units.energy.value(tdee)} ${units.energy.unit}${modifierSuffix} today`;
        }
        return {
          key: 'tracker-today',
          icon: BurnIcon,
          iconClass: 'text-accent-teal',
          accentVar: '--accent-teal',
          text,
          onClick: onOpenTodayBreakdown,
        };
      }
      case SCREEN_KEYS.HOME: {
        const yesterday = ledgerSummary.yesterday;
        if (yesterday && yesterday.balance !== null) {
          const signed = formatSignedBalance(yesterday.balance, units);
          const yesterdayKey = ledgerSummary.yesterdayKey;
          const onClick =
            yesterdayKey && onOpenYesterdayLedger
              ? () => onOpenYesterdayLedger(yesterdayKey)
              : onOpenDayLedgerCalendar;
          if (yesterday.onTarget) {
            return {
              key: 'home-yesterday-on-target',
              icon: Check,
              iconClass: 'text-accent-green',
              accentVar: '--accent-green',
              text: `Yesterday · On target ${signed} ${units.energy.unit}`,
              onClick,
            };
          }
          return {
            key: 'home-yesterday',
            icon: Scale,
            iconClass: 'text-accent-blue',
            accentVar: '--accent-blue',
            text: `Yesterday · ${signed} ${units.energy.unit}`,
            onClick,
          };
        }
        return {
          key: 'home-ledger-empty',
          icon: CalendarDays,
          iconClass: 'text-accent-blue',
          accentVar: '--accent-blue',
          text: 'Daily Ledger · Browse history',
          onClick: onOpenDayLedgerCalendar,
        };
      }
      case SCREEN_KEYS.ACTIVITY: {
        const resolvedTarget = Math.round(
          Number(todayCalorieTargetCalories ?? calorieTargetCalories) || 0
        );
        if (resolvedTarget > 0 && todayIntake > 0) {
          const { status, range } = judgeIntakeAgainstTarget({
            intake: todayIntake,
            targetCalories: resolvedTarget,
            tolerance,
          });
          if (status === INTAKE_TARGET_STATUS.OVER && range) {
            return {
              key: 'activity-budget-over',
              icon: CaloriesIcon,
              iconClass: 'text-accent-red',
              accentVar: '--accent-red',
              text: `Budget · ${units.energy.value(Math.round(todayIntake) - range.high)} ${units.energy.unit} over today`,
              onClick: onOpenCalorieMap,
            };
          }
          if (status === INTAKE_TARGET_STATUS.ON_TARGET) {
            return {
              key: 'activity-budget-on-target',
              icon: CaloriesIcon,
              iconClass: 'text-accent-green',
              accentVar: '--accent-green',
              text: 'Budget · On target today',
              onClick: onOpenCalorieMap,
            };
          }
          const remaining = Math.max(
            0,
            Math.round(resolvedTarget - todayIntake)
          );
          return {
            key: 'activity-budget-left',
            icon: CaloriesIcon,
            iconClass: 'text-accent-amber',
            accentVar: '--accent-amber',
            text: `Budget · ${units.energy.value(remaining)} ${units.energy.unit} left today`,
            onClick: onOpenCalorieMap,
          };
        }
        if (resolvedTarget > 0) {
          return {
            key: 'activity-target',
            icon: CaloriesIcon,
            iconClass: 'text-accent-amber',
            accentVar: '--accent-amber',
            text: `Target · ${units.energy.value(resolvedTarget)} ${units.energy.unit} today`,
            onClick: onOpenCalorieMap,
          };
        }
        return {
          key: 'activity-calorie-map',
          icon: CaloriesIcon,
          iconClass: 'text-accent-blue',
          accentVar: '--accent-blue',
          text: 'Calorie Map · View target',
          onClick: onOpenCalorieMap,
        };
      }
      case SCREEN_KEYS.LOGBOOK: {
        if (ledgerSummary.avgBalance7 !== null) {
          const signedAvg = formatSignedBalance(
            ledgerSummary.avgBalance7,
            units
          );
          return {
            key: 'logbook-7d-avg',
            icon: Scale,
            iconClass: 'text-accent-blue',
            accentVar: '--accent-blue',
            text: `7d avg · ${signedAvg} ${units.energy.unit}/d · Ledger`,
            onClick: onOpenDayLedgerCalendar,
          };
        }
        return {
          key: 'logbook-ledger-empty',
          icon: CalendarDays,
          iconClass: 'text-accent-blue',
          accentVar: '--accent-blue',
          text: 'Daily Ledger · Browse history',
          onClick: onOpenDayLedgerCalendar,
        };
      }
      case SCREEN_KEYS.INSIGHTS: {
        const atCorrection = Number(
          adaptiveThermogenesis.result?.correction ?? 0
        );
        const hasActiveAt =
          adaptiveThermogenesis.mode !== 'off' &&
          !adaptiveThermogenesis.result?.insufficientData &&
          Boolean(adaptiveThermogenesis.result?.active) &&
          atCorrection !== 0;
        const atFormatted = hasActiveAt
          ? units.energy.value(atCorrection, { signed: true, grouping: false })
          : '';
        if (rollingBalance.hasData) {
          const signedBalance = formatSignedBalance(
            rollingBalance.rollingBalance,
            units
          );
          const atSuffix = hasActiveAt
            ? ` · AT ${atFormatted} ${units.energy.unit}`
            : '';
          return {
            key: 'insights-rolling',
            icon: BurnIcon,
            iconClass: 'text-accent-teal',
            accentVar: '--accent-teal',
            text: `7d balance · ${signedBalance} ${units.energy.unit}${atSuffix}`,
            onClick: onOpenRollingEnergyBalance,
          };
        }
        if (hasActiveAt) {
          return {
            key: 'insights-at-only',
            icon: BurnIcon,
            iconClass: 'text-accent-teal',
            accentVar: '--accent-teal',
            text: `Adaptive thermogenesis · ${atFormatted} ${units.energy.unit}/d`,
            onClick: onOpenRollingEnergyBalance,
          };
        }
        return {
          key: 'insights-empty',
          icon: BurnIcon,
          iconClass: 'text-accent-teal',
          accentVar: '--accent-teal',
          text: 'Rolling balance · View 7d history',
          onClick: onOpenRollingEnergyBalance,
        };
      }
      default:
        return null;
    }
  }, [
    activeScreenKey,
    adaptiveThermogenesis,
    calorieTargetCalories,
    ledgerSummary,
    onJumpTrackerToToday,
    onOpenCalorieMap,
    onOpenDayLedgerCalendar,
    onOpenRollingEnergyBalance,
    onOpenTodayBreakdown,
    onOpenYesterdayLedger,
    rollingBalance,
    todayCalorieTargetCalories,
    todayIntake,
    todayKey,
    todaySnapshot,
    tolerance,
    trackerSelectedDate,
    units,
  ]);

  const StatIcon = pill?.icon;

  return (
    <header className="flex flex-col gap-2.5 pb-0.5">
      <div className="flex min-h-[42px] items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <TimeIcon
            size={18}
            className={`shrink-0 ${timeOfDay.iconClass}`}
            aria-hidden="true"
          />
          <p className="truncate text-[14px] font-semibold uppercase tracking-[0.1em] text-muted">
            {timeOfDay.label}
            <span aria-hidden="true" className="mx-1.5 opacity-45">
              ·
            </span>
            {weekdayLabel}{' '}
            <span className="text-foreground">{dayMonthLabel}</span>
          </p>
        </div>

        {/* Row-1 right slot: live-recording pill (only while recording), then
            the swipe coach mark first, fused notification bell | settings gear afterwards */}
        <div className="flex shrink-0 items-center gap-2">
          <LiveHeartRatePill onOpen={onOpenLiveHeartRate} />
          <AnimatePresence mode="wait" initial={false}>
            {showSwipeHint ? (
              <motion.button
                key="swipe-hint"
                type="button"
                onClick={onDismissSwipeHint}
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
                className="flex min-h-[42px] items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary pressable-inline focus-ring"
              >
                <ChevronsLeftRight size={14} className="shrink-0" />
                Swipe between screens
              </motion.button>
            ) : (
              <motion.div
                key="header-actions"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
                className="inline-flex items-center rounded-full border border-border/60 bg-surface/70 shadow-sm inset-shadow-[0_1px_0_rgb(255_255_255/0.07)]"
              >
                <NotificationBellButton
                  variant="capsule"
                  onOpen={onOpenNotifications}
                  unreadCountOverride={unreadNotificationCount}
                />
                <span aria-hidden="true" className="h-5 w-px bg-border/80" />
                <button
                  type="button"
                  onClick={onOpenSettings}
                  aria-label="Open settings"
                  className="inline-flex h-[40px] w-[44px] items-center justify-center rounded-r-full text-muted transition-colors duration-200 md:hover:bg-surface-highlight/60 md:hover:text-foreground pressable-inline focus-ring"
                >
                  <Settings size={20} className="shrink-0" aria-hidden="true" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Row 2: 38px glass shortcut pill (bare icon tucked left + ›) + gliding swipe bar */}
      <div
        className={`relative flex min-h-[38px] w-full items-center justify-between gap-2 overflow-hidden pl-3 pr-2.5 ${GLASS_PILL_CLASS}`}
      >
        {/* The old line and its tint fade out under the new ones: the pill is in
            view when a swipe is released, so it must never go empty. */}
        <AnimatePresence initial={false}>
          {pill ? (
            <motion.span
              key={pill.accentVar}
              aria-hidden="true"
              {...PILL_CROSSFADE}
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage: `linear-gradient(90deg, rgb(var(${pill.accentVar}) / 0.16) 0%, transparent 46%)`,
              }}
            />
          ) : null}
        </AnimatePresence>
        <div className="relative grid min-w-0 flex-1">
          <AnimatePresence initial={false}>
            {pill ? (
              <motion.button
                key={pill.key}
                {...PILL_CROSSFADE}
                type="button"
                data-testid="header-companion-pill"
                onClick={pill.onClick}
                disabled={!pill.onClick}
                className={`col-start-1 row-start-1 flex min-w-0 items-center gap-1.5 rounded-full py-2 text-left focus-ring focus-visible:-outline-offset-2 ${
                  pill.onClick
                    ? 'pressable-inline md:hover:brightness-110'
                    : 'cursor-default'
                }`}
              >
                {StatIcon ? (
                  <StatIcon
                    size={15}
                    className={`shrink-0 ${pill.iconClass}`}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="truncate text-[11.5px] font-semibold tabular-nums text-foreground">
                  {pill.text}
                </span>
                {pill.onClick ? (
                  <ChevronRight
                    size={13}
                    className="shrink-0 -ml-0.5 text-muted/60"
                    aria-hidden="true"
                  />
                ) : null}
              </motion.button>
            ) : null}
          </AnimatePresence>
        </div>

        <SwipeBar
          count={screenCount}
          activeScreen={activeScreen}
          loop={loopScreens}
        />
      </div>
    </header>
  );
};
