import { memo, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChartColumn,
  ChevronRight,
  Info,
  Link2,
  Map as MapIcon,
  RefreshCw,
} from 'lucide-react';
import {
  GoalTargetIcon,
  StepsIcon,
} from '../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { buildTrackedStepsByDateMap } from '../../../utils/calculations/activityCalendar.ts';
import {
  calculateStepAverages,
  estimateWalkForSteps,
  formatCompactStepCount,
  resolveStepDetailsForDay,
} from '../../../utils/calculations/steps.ts';
import {
  getTodayDateKey,
  getWindowDateKeys,
} from '../../../utils/data/dateKeys.ts';
import { formatRelativeTime } from '../../../utils/formatting/relativeTime.ts';
import { formatDurationLabel } from '../../../utils/formatting/time.ts';
import { formatPanelDate } from '../../../utils/visuals/trackerHelpers.tsx';
import {
  HealthConnectStatus,
  getHealthSourceName,
} from '../../../constants/health/healthSources.ts';
import { CardStatMetric, CardStatSplit } from '../common/CardStatSplit.tsx';
import { StepDeductionNote } from '../common/StepDeductionNote.tsx';
import type { ComponentProps } from 'react';
import type { LiveStepsCard } from '../common/LiveStepsCard.tsx';
import type { StepEntry } from '../../../types/measurements.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { UserData } from '../../../types/userData.ts';

/** One day of the week bars and the month strip; `null` = nothing recorded. */
interface StepDay {
  dateKey: DateKey;
  isToday: boolean;
  steps: number | null;
}

interface WeekBarsProps {
  days: StepDay[];
  stepGoal: number;
  selectedDate: DateKey;
  onSelect: (dateKey: DateKey) => void;
}

interface StepsHubScreenProps extends Pick<
  ComponentProps<typeof LiveStepsCard>,
  | 'liveStepData'
  | 'healthConnectStatus'
  | 'healthConnectLoading'
  | 'onConnectHealth'
  | 'onRefreshSteps'
> {
  userData?: UserData;
  stepEntries?: StepEntry[];
  stepGoal?: number;
  onOpenStepTracker?: () => void;
  onOpenCalorieMap?: () => void;
  onOpenStepsInfo?: () => void;
  onOpenStepGoalPicker?: () => void;
  onOpenActivityCalendar?: () => void;
  onOpenActivityDay?: (dateKey: DateKey) => void;
}

const WEEKDAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  timeZone: 'UTC',
});

// Only ever a day in the past week, so the year is left out.
const DAY_TITLE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const HEALTH_CONNECT_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata';

const SYNC_ACTION_CLASS =
  'mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-all press-feedback focus-ring md:hover:brightness-110';

const formatWeekday = (dateKey: DateKey) =>
  WEEKDAY_FORMATTER.format(new Date(`${dateKey}T00:00:00Z`));

const formatDayTitle = (dateKey: DateKey) =>
  DAY_TITLE_FORMATTER.format(new Date(`${dateKey}T00:00:00Z`));

const formatWalkTime = (minutes: number) =>
  minutes < 60
    ? `${Math.max(1, minutes)} min`
    : formatDurationLabel(minutes / 60);

const OFFLINE_SUBTITLES: Record<string, string> = {
  [HealthConnectStatus.CONNECTING]: 'Connecting...',
  [HealthConnectStatus.DISCONNECTED]: 'Step sync is off',
  [HealthConnectStatus.ERROR]: 'Step sync failed',
  [HealthConnectStatus.NOT_INSTALLED]: 'Step sync is off',
};

/** Step Tracker's bar colours: green once the goal is met, blue below it. */
const getStepFill = (steps: number | null, goal: number) => {
  if (steps == null) return 'bg-surface-highlight';
  return steps >= goal ? 'bg-accent-green' : 'bg-accent-blue';
};

const WeekBars = ({
  days,
  stepGoal,
  selectedDate,
  onSelect,
}: WeekBarsProps) => {
  const scaleMax =
    Math.max(stepGoal, ...days.map((day) => day.steps ?? 0)) * 1.08;
  const goalPercent = (stepGoal / scaleMax) * 100;

  return (
    <div className="relative mt-5 pr-8">
      <div className="grid grid-cols-7 gap-1">
        {days.map((day) => {
          const isSelected = day.dateKey === selectedDate;
          return (
            <button
              key={day.dateKey}
              type="button"
              aria-pressed={isSelected}
              aria-label={`${formatPanelDate(day.dateKey)}, ${
                day.steps == null
                  ? 'no steps recorded'
                  : `${day.steps.toLocaleString()} steps`
              }`}
              onClick={() => onSelect(day.dateKey)}
              className={`rounded-lg transition-colors pressable-inline focus-ring ${
                isSelected ? 'bg-surface-highlight/70' : ''
              }`}
            >
              <span className="flex h-28 items-end justify-center">
                <span
                  className={`w-3/5 rounded-t-md rounded-b-sm ${getStepFill(day.steps, stepGoal)}`}
                  style={{
                    height: `${Math.max(2, ((day.steps ?? 0) / scaleMax) * 100)}%`,
                  }}
                />
              </span>
              <span
                className={`block h-6 text-xs leading-6 ${
                  isSelected ? 'font-bold text-foreground' : 'text-muted'
                }`}
              >
                {day.isToday ? 'Today' : formatWeekday(day.dateKey)}
              </span>
            </button>
          );
        })}
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-28"
      >
        <div
          className="absolute left-0 right-7 border-t border-dashed border-accent-green/50"
          style={{ bottom: `${goalPercent}%` }}
        />
        <span
          className="absolute right-0 translate-y-1/2 text-[11px] font-bold leading-none text-accent-green"
          style={{ bottom: `${goalPercent}%` }}
        >
          {formatCompactStepCount(stepGoal)}
        </span>
      </div>
    </div>
  );
};

/**
 * In-tab Steps Hub rendered below the persistent `Activity / Steps` bar.
 * One day at a time: opens on today, and tapping a week bar swaps the reading.
 * Step counts are read-only here; they only ever come from the health store.
 */
export const StepsHubScreen = memo(function StepsHubScreen({
  userData,
  stepEntries,
  stepGoal,
  liveStepData,
  healthConnectStatus,
  healthConnectLoading,
  onConnectHealth,
  onRefreshSteps,
  onOpenStepTracker,
  onOpenCalorieMap,
  onOpenStepsInfo,
  onOpenStepGoalPicker,
  onOpenActivityCalendar,
  onOpenActivityDay,
}: StepsHubScreenProps) {
  const units = useUnits();
  const [pickedDate, setPickedDate] = useState<DateKey | null>(null);

  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      stepEntries: state.stepEntries ?? [],
      stepGoal: state.stepGoal ?? 10000,
      cardioTypes: state.cardioTypes ?? {},
    }),
    shallow
  );

  const resolvedUserData = userData ?? store.userData;
  const resolvedStepEntries = stepEntries ?? store.stepEntries;
  const resolvedStepGoal = Number(stepGoal ?? store.stepGoal) || 10000;
  const cardioTypes = store.cardioTypes;
  const todayDateKey = getTodayDateKey();
  const isConnected = healthConnectStatus === HealthConnectStatus.CONNECTED;
  const hasLiveSteps = isConnected && liveStepData?.stepCount != null;

  const { weekDays, monthDays, avg7d, avg30d } = useMemo(() => {
    const stepsByDate = buildTrackedStepsByDateMap({
      stepEntries: resolvedStepEntries,
      liveStepData,
      healthConnectStatus,
      todayDateKey,
    });
    const averages = calculateStepAverages(
      [...stepsByDate].map(([date, steps]) => ({ date, steps })),
      todayDateKey
    );
    const toDays = (count: number) =>
      getWindowDateKeys(todayDateKey, count).map((dateKey) => ({
        dateKey,
        isToday: dateKey === todayDateKey,
        // A live zero is a real reading; a missing day stays null.
        steps:
          stepsByDate.get(dateKey) ??
          (hasLiveSteps && dateKey === todayDateKey ? 0 : null),
      }));
    return {
      weekDays: toDays(7),
      monthDays: toDays(30),
      avg7d: averages.find((item) => item.windowKey === '7d') ?? null,
      avg30d: averages.find((item) => item.windowKey === '30d') ?? null,
    };
  }, [
    hasLiveSteps,
    healthConnectStatus,
    liveStepData,
    resolvedStepEntries,
    todayDateKey,
  ]);

  // A day that has left the week (the app stayed open overnight) falls back to today.
  const selectedDay = weekDays.find((day) => day.dateKey === pickedDate) ??
    weekDays.at(-1) ?? { dateKey: todayDateKey, isToday: true, steps: null };
  const { dateKey: selectedDate, steps, isToday } = selectedDay;
  const hasSteps = steps != null;
  const isGoalMet = hasSteps && steps >= resolvedStepGoal;
  const goalPercent = hasSteps
    ? Math.round((steps / resolvedStepGoal) * 100)
    : 0;

  const details = useMemo(
    () =>
      steps
        ? resolveStepDetailsForDay({
            steps,
            stepEntry:
              resolvedStepEntries.find(
                (entry) => entry?.date === selectedDate
              ) ?? null,
            stepMetrics:
              isToday && hasLiveSteps
                ? {
                    distanceMeters: liveStepData.distanceMeters,
                    flightsClimbed: liveStepData.flightsClimbed,
                  }
                : undefined,
            dateKey: selectedDate,
            userData: resolvedUserData,
            cardioTypes,
          })
        : null,
    [
      cardioTypes,
      hasLiveSteps,
      isToday,
      liveStepData,
      resolvedStepEntries,
      resolvedUserData,
      selectedDate,
      steps,
    ]
  );
  const floors = Math.round(Number(details?.originalFlightsClimbed) || 0);

  const loggedMonthDays = monthDays.filter((day) => day.steps);
  const monthGoalDays = loggedMonthDays.filter(
    (day) => (day.steps ?? 0) >= resolvedStepGoal
  ).length;

  let subtitle;
  if (!isToday) {
    subtitle = !hasSteps
      ? 'Nothing synced'
      : isGoalMet
        ? 'Goal reached'
        : 'Below goal';
  } else if (isConnected) {
    // "35m ago": the short form fits beside the goal pill at 360px.
    const syncedAgo = formatRelativeTime(liveStepData?.lastSynced)?.replace(
      /(\d+) ([mhd])(?:in)?/,
      '$1$2'
    );
    subtitle = steps
      ? syncedAgo
        ? `Synced ${syncedAgo}`
        : 'Synced'
      : 'Nothing synced';
  } else {
    subtitle =
      OFFLINE_SUBTITLES[healthConnectStatus ?? ''] ?? 'Sync unavailable';
  }

  const canConnect =
    isToday &&
    !hasSteps &&
    onConnectHealth &&
    (healthConnectStatus === HealthConnectStatus.DISCONNECTED ||
      healthConnectStatus === HealthConnectStatus.ERROR);
  const needsInstall =
    isToday &&
    !hasSteps &&
    healthConnectStatus === HealthConnectStatus.NOT_INSTALLED;

  // Every state fills this line, so the card keeps its height across days.
  let goalLine;
  if (hasSteps) {
    const gap = Math.abs(resolvedStepGoal - steps);
    if (gap === 0) {
      goalLine = 'Right on goal';
    } else if (isGoalMet) {
      goalLine = `${gap.toLocaleString()} over goal`;
    } else if (isToday) {
      const walk = estimateWalkForSteps(gap, resolvedUserData);
      goalLine = `${gap.toLocaleString()} to go, about ${formatWalkTime(walk.minutes)} of walking (+${units.energy.value(walk.calories, { grouping: false })} ${units.energy.unit})`;
    } else {
      goalLine = `${gap.toLocaleString()} short of goal`;
    }
  } else if (canConnect) {
    goalLine = `Turn on ${getHealthSourceName()} to bring in today`;
  } else if (needsInstall) {
    goalLine = 'Install Health Connect to bring in today';
  } else if (isToday) {
    const walk = estimateWalkForSteps(resolvedStepGoal, resolvedUserData);
    goalLine = `Your goal is about ${formatWalkTime(walk.minutes)} of walking (+${units.energy.value(walk.calories, { grouping: false })} ${units.energy.unit})`;
  } else {
    goalLine = 'This day is left out of your averages';
  }

  const toneText = isGoalMet ? 'text-accent-green' : 'text-accent-blue';

  return (
    <div className="space-y-5">
      {/* Selected day + week */}
      <div className="bg-surface rounded-2xl p-5 border border-border shadow-lg activity-hero-card activity-hero-card-steps">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <StepsIcon
              className="text-accent-green shrink-0"
              size={24}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-lg font-bold text-foreground leading-tight truncate">
                  {isToday ? "Today's Steps" : formatDayTitle(selectedDate)}
                </h2>
                {isToday && isConnected && (
                  <span
                    data-testid="steps-hub-live-dot"
                    className="w-2 h-2 bg-accent-green rounded-full animate-pulse shrink-0"
                    title={subtitle}
                    aria-hidden="true"
                  />
                )}
              </div>
              {isToday && isConnected && onRefreshSteps ? (
                <button
                  type="button"
                  onClick={onRefreshSteps}
                  disabled={healthConnectLoading}
                  aria-label={`${subtitle}. Refresh steps`}
                  className="flex max-w-full items-center gap-1 text-sm text-muted pressable-inline focus-ring disabled:opacity-60"
                >
                  <span className="truncate">{subtitle}</span>
                  <RefreshCw
                    size={12}
                    className={`shrink-0 ${healthConnectLoading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              ) : (
                <p className="text-sm text-muted">{subtitle}</p>
              )}
            </div>
          </div>

          {/* Same pill + bare info icon as Home's goal card. */}
          <div className="flex shrink-0 items-center gap-1.5">
            {onOpenStepGoalPicker && (
              <button
                type="button"
                onClick={onOpenStepGoalPicker}
                aria-label={`Set goal, now ${resolvedStepGoal.toLocaleString()} steps`}
                className="inline-flex items-center gap-1 rounded-full border border-foreground/20 bg-surface/75 px-3 py-1 text-sm font-semibold text-foreground shadow-sm transition-colors pressable-inline focus-ring md:hover:bg-surface"
              >
                <GoalTargetIcon size={14} aria-hidden="true" />
                <span>Set goal</span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            )}
            {onOpenStepsInfo && (
              <button
                type="button"
                onClick={onOpenStepsInfo}
                aria-label="About step calories"
                className="-m-1.5 p-2 rounded-full text-muted transition-opacity pressable-inline focus-ring md:hover:text-foreground"
              >
                <Info size={20} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex h-9 items-baseline justify-between gap-3">
          <p
            data-testid="steps-hub-count"
            className={
              hasSteps
                ? 'text-4xl font-extrabold leading-none tabular-nums text-foreground'
                : 'text-xl font-bold leading-9 text-muted'
            }
          >
            {hasSteps ? (
              <>
                {steps.toLocaleString()}
                <span className="ml-1.5 text-sm font-normal text-muted">
                  / {resolvedStepGoal.toLocaleString()} steps
                </span>
              </>
            ) : isToday ? (
              'No steps yet'
            ) : (
              'No steps recorded'
            )}
          </p>
          <p
            className={`shrink-0 tabular-nums ${
              hasSteps
                ? `text-base font-bold ${toneText}`
                : 'text-sm text-muted'
            }`}
          >
            {hasSteps
              ? `${goalPercent}%`
              : `Goal ${resolvedStepGoal.toLocaleString()}`}
          </p>
        </div>

        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-highlight/80">
          <div
            className={`h-full rounded-full transition-all duration-300 ${getStepFill(steps, resolvedStepGoal)}`}
            style={{ width: `${Math.min(100, goalPercent)}%` }}
          />
        </div>

        <p className="mt-2.5 text-sm text-muted tabular-nums">{goalLine}</p>

        {/* The connect action takes the stat row's place, at the same height. */}
        {canConnect ? (
          <button
            type="button"
            onClick={onConnectHealth}
            disabled={healthConnectLoading}
            className={`${SYNC_ACTION_CLASS} disabled:opacity-60`}
          >
            <Link2 size={18} aria-hidden="true" />
            {healthConnectLoading ? 'Connecting...' : 'Connect Health'}
          </button>
        ) : needsInstall ? (
          <a
            href={HEALTH_CONNECT_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={SYNC_ACTION_CLASS}
          >
            <Link2 size={18} aria-hidden="true" />
            Get Health Connect
          </a>
        ) : (
          <CardStatSplit
            testId="steps-hub-day-stats"
            className="mt-4 h-10"
            left={
              <CardStatMetric
                label="Step burn"
                value={
                  hasSteps
                    ? units.energy.value(details?.calories ?? 0, {
                        grouping: false,
                      })
                    : '—'
                }
                unit={hasSteps ? units.energy.unit : null}
                valueClass={hasSteps ? 'text-accent-green' : 'text-muted/70'}
              />
            }
            middle={
              <CardStatMetric
                label={
                  !details || details.distanceSource === 'synced'
                    ? 'Distance'
                    : 'Est. distance'
                }
                value={
                  hasSteps
                    ? (
                        units.distance.toNumber(details?.distanceKm) ?? 0
                      ).toFixed(1)
                    : '—'
                }
                unit={hasSteps ? units.distance.unit : null}
                valueClass={hasSteps ? 'text-foreground' : 'text-muted/70'}
              />
            }
            right={
              <CardStatMetric
                label="Floors"
                value={floors > 0 ? floors.toLocaleString() : '—'}
                valueClass={floors > 0 ? 'text-foreground' : 'text-muted/70'}
              />
            }
          />
        )}
        <StepDeductionNote details={details} className="mt-4" />

        <WeekBars
          days={weekDays}
          stepGoal={resolvedStepGoal}
          selectedDate={selectedDate}
          onSelect={setPickedDate}
        />

        <div className="mt-4 flex items-center justify-between gap-3 border-t border-border/60 pt-4">
          <p className="min-w-0 text-xs text-muted">
            7-day avg{' '}
            <span className="text-sm font-bold text-foreground tabular-nums">
              {avg7d ? avg7d.averageSteps.toLocaleString() : '—'}
            </span>
          </p>
          <div className="flex shrink-0 items-center gap-2">
            {onOpenActivityDay && (
              <button
                type="button"
                onClick={() => onOpenActivityDay(selectedDate)}
                className="rounded-lg border border-border bg-surface-highlight/50 px-3 py-2 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
              >
                Day details
              </button>
            )}
            <button
              type="button"
              onClick={onOpenStepTracker}
              aria-label="Open Step Tracker"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition-all press-feedback focus-ring md:hover:brightness-110"
            >
              <ChartColumn size={16} aria-hidden="true" />
              Tracker
            </button>
          </div>
        </div>
      </div>

      {/* Last 30 days */}
      <button
        type="button"
        onClick={() => onOpenActivityCalendar?.()}
        aria-label="Last 30 days. Open activity calendar"
        className="block w-full bg-surface rounded-2xl p-5 border border-border shadow-lg text-left pressable-card focus-ring"
      >
        <div className="flex items-center gap-3">
          <CalendarDays
            className="text-accent-blue shrink-0"
            size={24}
            aria-hidden="true"
          />
          <h2 className="flex-1 text-lg font-bold text-foreground">
            Last 30 days
          </h2>
          <ChevronRight
            size={16}
            className="text-muted shrink-0"
            aria-hidden="true"
          />
        </div>
        <div
          aria-hidden="true"
          data-testid="steps-hub-month"
          className="mt-4 grid grid-cols-10 gap-1.5"
        >
          {monthDays.map((day) => (
            <span
              key={day.dateKey}
              className={`h-3.5 rounded-sm ${getStepFill(
                day.steps || null,
                resolvedStepGoal
              )}`}
            />
          ))}
        </div>
        <CardStatSplit
          left={
            <CardStatMetric
              label="30-day avg"
              value={avg30d ? avg30d.averageSteps.toLocaleString() : '—'}
              unit={avg30d ? 'steps' : null}
              valueClass={avg30d ? 'text-foreground' : 'text-muted/70'}
            />
          }
          right={
            <CardStatMetric
              label="Days at goal"
              value={loggedMonthDays.length > 0 ? monthGoalDays : '—'}
              unit={
                loggedMonthDays.length > 0
                  ? `of ${loggedMonthDays.length}`
                  : null
              }
              valueClass={
                loggedMonthDays.length > 0 ? 'text-foreground' : 'text-muted/70'
              }
            />
          }
        />
      </button>

      {onOpenCalorieMap && (
        <button
          type="button"
          onClick={onOpenCalorieMap}
          className="flex w-full items-center gap-3 bg-surface rounded-2xl p-5 border border-border shadow-lg text-left pressable-card focus-ring"
        >
          <MapIcon
            className="text-accent-blue shrink-0"
            size={24}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold text-foreground leading-tight">
              Calorie Map
            </span>
            <span className="mt-0.5 block text-sm text-muted">
              See your calories at different step counts
            </span>
          </span>
          <ChevronRight
            size={16}
            className="text-muted shrink-0"
            aria-hidden="true"
          />
        </button>
      )}
    </div>
  );
});
