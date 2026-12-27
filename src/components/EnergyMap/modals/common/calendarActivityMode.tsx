import React from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  CalendarCheck,
  CalendarX,
  ChevronRight,
  Dumbbell,
  Flame,
  Footprints,
  Heart,
  HeartPulse,
  Target,
} from 'lucide-react';
import { HeroProgressOutline } from '../../common/HeroProgressOutline';
import { CalendarSummaryTile } from './CalendarSummaryTile';
import { buildActivityBurnSegments } from '../../../../utils/calculations/activityCalendar';
import { formatDateLabel } from '../../../../utils/measurements/weight';
import type {
  ActivityDayIndex,
  ActivityDayRecord,
  ActivityMonthSummary,
} from '../../../../utils/calculations/activityCalendar.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type { DailyNeatOverride } from '../../../../types/userData.ts';
import type {
  CalendarBaseCell,
  CalendarCellProps,
  CalendarMonthProps,
  MonthNavigationProps,
} from './calendarTypes.ts';

export type ActivityCell = ReturnType<
  typeof enrichActivityCalendarCells
>[number];

interface ActivityCellState {
  isSelected: boolean;
  isFocused: boolean;
  isGhost: boolean;
  isFuture: boolean;
  hasProgress: boolean;
  hasActivity: boolean;
}

interface ActivityMonthSummaryContentProps
  extends CalendarMonthProps, MonthNavigationProps {
  monthSummary: ActivityMonthSummary;
  units: UnitFormatter;
}

interface ActivityDayPreviewContentProps {
  dayDetail: ActivityDayRecord | null;
  todayStr: string;
  neatOverride?: DailyNeatOverride | null;
  epocEnabled?: boolean;
  units: UnitFormatter;
}

interface ActivityListRowContentProps {
  record: ActivityDayRecord;
  epocEnabled?: boolean;
  units: UnitFormatter;
  todayStr: string;
}

const CALENDAR_RIM_STROKE_PX = 2;
const CALENDAR_RIM_RADIUS_PX = 5.75;

const SPLIT_DOT_STYLE = {
  background:
    'linear-gradient(135deg, rgb(var(--accent-blue)) 50%, rgb(var(--accent-red)) 50%)',
};

const formatDurationCompact = (totalMinutes: number) => {
  const safe = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (safe < 60) {
    return `${safe}m`;
  }
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
};

export const enrichActivityCalendarCells = (
  baseCells: CalendarBaseCell[],
  { dayIndex = new Map() }: { dayIndex?: ActivityDayIndex } = {}
) =>
  baseCells.map((cell) => {
    if (cell.isGhost || cell.isFuture) {
      return {
        ...cell,
        record: null,
        stepProgress: null,
        stepGoalMet: false,
        hasTraining: false,
        hasCardio: false,
        sessionDotKind: null,
        hasActivity: false,
        isSelectable: false,
      };
    }

    const record = dayIndex.get(cell.date) ?? null;
    const stepProgress = record?.stepProgress ?? null;
    const stepGoalMet = Boolean(record?.stepGoalMet);
    const hasTraining = Boolean(record?.hasTraining);
    const hasCardio = Boolean(record?.hasCardio);
    const sessionDotKind =
      hasTraining && hasCardio
        ? 'both'
        : hasTraining
          ? 'training'
          : hasCardio
            ? 'cardio'
            : null;

    return {
      ...cell,
      record,
      stepProgress,
      stepGoalMet,
      hasTraining,
      hasCardio,
      sessionDotKind,
      hasActivity: stepProgress != null || hasTraining || hasCardio,
      isSelectable: true,
    };
  });

const getActivityCellClass = ({
  isSelected,
  isFocused,
  isGhost,
  isFuture,
  hasProgress,
  hasActivity,
}: ActivityCellState) => {
  if (isGhost) {
    return 'border-2 bg-surface/30 border-border/25 cursor-default';
  }
  if (isFuture) {
    return 'border-2 bg-surface-highlight/30 border-border/55 cursor-default';
  }
  if (isSelected) {
    return hasProgress
      ? 'border-0 bg-accent-blue/20 ring-2 ring-accent-blue shadow-md cursor-pointer'
      : 'border-2 bg-accent-blue/20 border-accent-blue ring-2 ring-accent-blue/60 shadow-md cursor-pointer';
  }
  if (isFocused) {
    return hasProgress
      ? 'border-0 bg-surface-highlight ring-2 ring-border md:hover:bg-surface cursor-pointer'
      : 'border-2 bg-surface-highlight border-accent-blue ring-2 ring-border md:hover:bg-surface cursor-pointer';
  }
  if (hasProgress) {
    return 'border-0 bg-surface-highlight md:hover:bg-surface cursor-pointer';
  }
  if (hasActivity) {
    return 'border-2 bg-surface-highlight border-border md:hover:bg-surface cursor-pointer';
  }
  return 'border-2 bg-surface-highlight/80 border-border md:hover:bg-surface-highlight cursor-pointer';
};

export const ActivityCalendarCell = ({
  day,
  monthNames,
  todayStr,
  isSelected,
  isFocused,
  onSelectCell,
  onFocusCell,
}: CalendarCellProps<ActivityCell> & { todayStr: string }) => {
  const isGhost = day.isGhost;
  const isFuture = Boolean(day.isFuture);
  const isDisabled = !day.isSelectable;
  const isToday = !isGhost && day.date === todayStr;
  const hasProgress = !isGhost && !isFuture && day.stepProgress != null;

  const ghostMonthAbbr = isGhost
    ? monthNames[new Date(`${day.date}T00:00:00Z`).getUTCMonth()].slice(0, 3)
    : '';
  const dateLabel = new Date(`${day.date}T00:00:00Z`).toLocaleDateString(
    undefined,
    {
      timeZone: 'UTC',
    }
  );

  return (
    <motion.button
      type="button"
      onClick={() => !isDisabled && onSelectCell(day.date)}
      onMouseEnter={() => !isDisabled && onFocusCell(day.date)}
      whileHover={!isDisabled ? { scale: 1.05 } : {}}
      whileTap={!isDisabled ? { scale: 0.98 } : {}}
      transition={{ duration: 0.15 }}
      disabled={isDisabled}
      data-activity-date={!isGhost ? day.date : undefined}
      className={`aspect-square rounded-lg flex flex-col items-center justify-center text-xs font-bold transition-colors relative focus-ring ${getActivityCellClass(
        {
          isSelected,
          isFocused,
          isGhost,
          isFuture,
          hasProgress,
          hasActivity: Boolean(day.hasActivity),
        }
      )}`}
      aria-label={
        isGhost
          ? `${dateLabel} (outside current month)`
          : isFuture
            ? `${dateLabel} (future date, unavailable)`
            : `Preview ${dateLabel}${day.hasActivity ? ' (has activity)' : ''}`
      }
      aria-pressed={isSelected}
      aria-disabled={isDisabled}
    >
      {hasProgress && (
        <HeroProgressOutline
          progress={day.stepProgress}
          radius={CALENDAR_RIM_RADIUS_PX}
          strokeWidth={CALENDAR_RIM_STROKE_PX}
          colorVar="--accent-green"
        />
      )}

      {day.sessionDotKind && !isGhost && !isFuture && (
        <span
          aria-hidden="true"
          data-session-dot={day.sessionDotKind}
          className={`absolute ${
            hasProgress ? 'top-1.5 right-1.5' : 'top-1 right-1'
          } w-2 h-2 rounded-full ring-1 ring-surface ${
            day.sessionDotKind === 'training'
              ? 'bg-accent-blue'
              : day.sessionDotKind === 'cardio'
                ? 'bg-accent-red'
                : ''
          }`}
          style={day.sessionDotKind === 'both' ? SPLIT_DOT_STYLE : undefined}
        />
      )}

      <span
        className={`text-sm font-bold ${
          isGhost
            ? 'text-muted/45'
            : isFuture
              ? 'text-muted/75'
              : isSelected
                ? 'text-foreground'
                : isToday
                  ? 'text-accent-blue'
                  : 'text-foreground'
        }`}
      >
        {day.dayNum}
      </span>

      {isGhost && (
        <span className="text-muted/45 text-[8px] font-medium absolute bottom-1">
          {ghostMonthAbbr}
        </span>
      )}
    </motion.button>
  );
};

export const ActivityCalendarLegend = () => (
  <>
    <span className="inline-flex items-center gap-1">
      <span className="w-2.5 h-2.5 rounded-xs border-2 border-accent-green" />
      Steps
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-full bg-accent-blue" />
      Workout
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-full bg-accent-red" />
      Cardio
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-full" style={SPLIT_DOT_STYLE} />
      Both
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-xs bg-accent-blue/25 border border-accent-blue" />
      Selected
    </span>
  </>
);

export const ActivityMonthSummaryContent = ({
  monthNames,
  currentMonth,
  currentYear,
  monthSummary,
  nearestMonths,
  units,
  onJumpToMonth,
  onOpenMonthList,
}: ActivityMonthSummaryContentProps) => {
  const hasData = monthSummary.activeDays > 0;
  const elapsedSafe = Math.max(monthSummary.elapsedDays, 1);

  return (
    <>
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="min-w-0">
          <p className="text-foreground font-bold text-sm truncate">
            Activity Summary
          </p>
          <p className="text-muted text-xs mt-0.5 truncate">
            {monthNames[currentMonth]} {currentYear}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {monthSummary.stepGoalMetDays > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap border text-accent-green border-accent-green/20 bg-accent-green/10">
              <Target size={11} />
              {monthSummary.stepGoalMetDays}{' '}
              {monthSummary.stepGoalMetDays === 1 ? 'step goal' : 'step goals'}
            </span>
          )}
          <span className="inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap text-accent-blue border border-accent-blue/20 bg-accent-blue/10">
            <CalendarCheck size={11} />
            {monthSummary.activeDays}/{monthSummary.elapsedDays} active
          </span>
        </div>
      </div>

      <div className="grid flex-1">
        <motion.div
          initial={false}
          animate={{
            opacity: hasData ? 0 : 1,
            y: hasData ? 6 : 0,
          }}
          transition={{ duration: 0.16 }}
          aria-hidden={hasData}
          className={`row-start-1 col-start-1 min-h-[calc(110px*var(--density))] flex flex-col items-center justify-center text-center py-2 ${
            hasData ? 'pointer-events-none' : ''
          }`}
        >
          <CalendarX className="text-muted/50" size={34} />
          <p className="text-muted text-xs mt-2 max-w-[250px]">
            No activity recorded this month yet. Tap any day to inspect or log
            sessions.
          </p>
          {(nearestMonths?.prev || nearestMonths?.next) && (
            <div className="flex flex-wrap items-center justify-center gap-2 mt-2.5">
              {nearestMonths.prev && (
                <button
                  type="button"
                  onClick={() =>
                    onJumpToMonth?.(
                      nearestMonths.prev!.month,
                      nearestMonths.prev!.year
                    )
                  }
                  className="px-2.5 py-1 rounded-lg border border-border bg-surface text-foreground text-xs font-semibold tabular md:hover:border-accent-blue/60 transition-colors focus-ring pressable-inline"
                >
                  ← {(monthNames[nearestMonths.prev.month] ?? '').slice(0, 3)} (
                  {nearestMonths.prev.count})
                </button>
              )}
              {nearestMonths.next && (
                <button
                  type="button"
                  onClick={() =>
                    onJumpToMonth?.(
                      nearestMonths.next!.month,
                      nearestMonths.next!.year
                    )
                  }
                  className="px-2.5 py-1 rounded-lg border border-border bg-surface text-foreground text-xs font-semibold tabular md:hover:border-accent-blue/60 transition-colors focus-ring pressable-inline"
                >
                  {(monthNames[nearestMonths.next.month] ?? '').slice(0, 3)} (
                  {nearestMonths.next.count}) →
                </button>
              )}
            </div>
          )}
        </motion.div>

        <motion.div
          initial={false}
          animate={{
            opacity: hasData ? 1 : 0,
            y: hasData ? 0 : -6,
          }}
          transition={{ duration: 0.16 }}
          aria-hidden={!hasData}
          className={`row-start-1 col-start-1 flex flex-col h-full ${
            hasData ? '' : 'pointer-events-none'
          }`}
        >
          <div className="grid grid-cols-2 grid-rows-2 gap-1.5 flex-1">
            <CalendarSummaryTile icon={Dumbbell} label="Workouts">
              <p className="text-foreground font-bold text-sm leading-tight whitespace-nowrap truncate tabular-nums">
                {monthSummary.workoutSessions}{' '}
                <span className="text-muted text-[10px] font-medium">
                  {monthSummary.workoutSessions === 1 ? 'session' : 'sessions'}
                </span>
              </p>
              <p className="text-accent-blue font-semibold text-[11px] leading-tight truncate tabular-nums">
                {formatDurationCompact(monthSummary.workoutMinutes)}
              </p>
            </CalendarSummaryTile>

            <CalendarSummaryTile icon={Heart} label="Cardio">
              <p className="text-foreground font-bold text-sm leading-tight whitespace-nowrap truncate tabular-nums">
                {monthSummary.cardioSessions}{' '}
                <span className="text-muted text-[10px] font-medium">
                  {monthSummary.cardioSessions === 1 ? 'session' : 'sessions'}
                </span>
              </p>
              <p className="text-accent-red font-semibold text-[11px] leading-tight truncate tabular-nums">
                {formatDurationCompact(monthSummary.cardioMinutes)}
              </p>
            </CalendarSummaryTile>

            <CalendarSummaryTile icon={Footprints} label="Avg Steps">
              <p className="text-foreground font-bold text-sm leading-tight whitespace-nowrap truncate tabular-nums">
                {monthSummary.avgSteps > 0
                  ? monthSummary.avgSteps.toLocaleString()
                  : '—'}
              </p>
              <p className="text-accent-green font-semibold text-[11px] leading-tight truncate tabular-nums">
                {monthSummary.stepGoalMetDays}/{elapsedSafe} goals
              </p>
            </CalendarSummaryTile>

            <CalendarSummaryTile icon={Flame} label="Active Burn">
              <p className="text-foreground font-bold text-sm leading-tight whitespace-nowrap truncate tabular-nums">
                {units.energy.value(monthSummary.avgActiveBurn)}{' '}
                <span className="text-muted text-[10px] font-medium">
                  {units.energy.unit}/d
                </span>
              </p>
              <p className="text-muted text-[11px] font-medium leading-tight truncate tabular-nums">
                {units.energy.value(monthSummary.totalActiveBurn)}{' '}
                {units.energy.unit} total
              </p>
            </CalendarSummaryTile>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs mt-2 pt-1.5 border-t border-border/60">
            <span className="text-muted">Tap any day to preview</span>
            {typeof onOpenMonthList === 'function' && (
              <button
                type="button"
                onClick={onOpenMonthList}
                className="font-semibold text-accent-blue md:hover:underline focus-ring rounded-xs"
              >
                View {monthSummary.activeDays} in List →
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </>
  );
};

export const ActivityDayPreviewContent = ({
  dayDetail,
  todayStr,
  neatOverride,
  epocEnabled = true,
  units,
}: ActivityDayPreviewContentProps) => {
  const isActive = Boolean(dayDetail?.hasAnyActivity);
  const isToday = dayDetail?.date === todayStr;
  const hasSteps = Boolean(dayDetail?.hasSteps);
  const hasTraining = Boolean(dayDetail?.hasTraining);
  const hasCardio = Boolean(dayDetail?.hasCardio);

  const stepPercent =
    dayDetail && dayDetail.stepGoal > 0
      ? Math.round((dayDetail.steps / dayDetail.stepGoal) * 100)
      : 0;

  const segments = dayDetail
    ? buildActivityBurnSegments(dayDetail, { epocEnabled })
    : [];
  const segmentsTotal = segments.reduce((sum, seg) => sum + seg.value, 0);

  const firstWorkout = dayDetail?.trainingSessions?.[0] ?? null;
  const firstCardio = dayDetail?.cardioSessions?.[0] ?? null;
  const firstCardioZone = firstCardio?.heartRateZone
    ? ` · Z${firstCardio.heartRateZone.index}`
    : '';
  const exerciseBurn =
    (dayDetail?.trainingCalories ?? 0) + (dayDetail?.cardioCalories ?? 0);

  return (
    <>
      <div className="flex items-start justify-between gap-2 mb-2 min-h-[calc(28px*var(--density))]">
        <p className="text-foreground font-bold text-sm min-w-0 truncate">
          {dayDetail?.date
            ? formatDateLabel(dayDetail.date, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })
            : '\u00A0'}
        </p>
        <div className="flex items-center gap-1 flex-wrap justify-end shrink-0">
          {dayDetail && (
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                isActive
                  ? 'text-accent-blue border-accent-blue/20 bg-accent-blue/10'
                  : 'text-muted border-border bg-surface'
              }`}
            >
              {isActive ? 'Active' : 'Rest'}
            </span>
          )}
          {neatOverride && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold text-accent-green border border-accent-green/20 bg-accent-green/10">
              <HeartPulse size={10} />
              {neatOverride.label ?? 'NEAT'}
            </span>
          )}
          {isToday && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold text-accent-green border border-accent-green/20 bg-accent-green/10">
              <span className="w-1.5 h-1.5 rounded-full bg-accent-green animate-pulse" />
              In progress
            </span>
          )}
        </div>
      </div>

      <div className="grid flex-1 mb-2">
        <motion.div
          initial={false}
          animate={{
            opacity: isActive ? 0 : 1,
            y: isActive ? -6 : 0,
          }}
          transition={{ duration: 0.16 }}
          aria-hidden={isActive}
          className={`row-start-1 col-start-1 min-h-[calc(118px*var(--density))] flex flex-col items-center justify-center text-center py-3 ${
            isActive ? 'pointer-events-none' : ''
          }`}
        >
          <Activity className="text-muted/50" size={28} />
          <p className="text-foreground text-xs font-semibold mt-2">
            Rest day — no activity logged
          </p>
          <p className="text-muted text-[11px] mt-0.5 max-w-[230px]">
            Tap to log a workout or cardio session
          </p>
        </motion.div>

        <motion.div
          initial={false}
          animate={{
            opacity: isActive ? 1 : 0,
            y: isActive ? 0 : 6,
          }}
          transition={{ duration: 0.16 }}
          aria-hidden={!isActive}
          className={`row-start-1 col-start-1 flex flex-col ${
            isActive ? '' : 'pointer-events-none'
          }`}
        >
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <p className="text-foreground font-bold truncate tabular-nums">
              {dayDetail
                ? `${units.energy.value(dayDetail.totalActiveBurn)} ${units.energy.unit} active`
                : '\u00A0'}
              {epocEnabled && dayDetail && dayDetail.totalEpoc > 0 && (
                <span className="text-muted font-medium text-[11px]">
                  {' '}
                  · +
                  {units.energy.value(dayDetail.totalEpoc, {
                    grouping: false,
                  })}{' '}
                  EPOC
                </span>
              )}
            </p>
            <span className="text-muted text-[11px] font-medium shrink-0 tabular-nums">
              {dayDetail && dayDetail.totalSessionMinutes > 0
                ? `${formatDurationCompact(dayDetail.totalSessionMinutes)} sessions`
                : `${stepPercent}% step goal`}
            </span>
          </div>

          <div className="flex h-2 rounded-full overflow-hidden bg-surface mt-1 mb-2">
            {segmentsTotal > 0 &&
              segments.map((segment) => (
                <div
                  key={segment.key}
                  className={segment.colorClass}
                  style={{
                    width: `${Math.max(2, (segment.value / segmentsTotal) * 100)}%`,
                  }}
                />
              ))}
          </div>

          <div className="grid grid-cols-2 grid-rows-2 gap-1.5 flex-1">
            <CalendarSummaryTile icon={Footprints} label="Steps">
              <p
                className={`font-bold text-sm leading-tight whitespace-nowrap truncate tabular-nums ${
                  dayDetail?.stepGoalMet
                    ? 'text-accent-green'
                    : hasSteps
                      ? 'text-foreground'
                      : 'text-muted'
                }`}
              >
                {hasSteps ? dayDetail!.steps.toLocaleString() : '—'}
              </p>
              <p className="text-muted text-[11px] font-medium leading-tight truncate tabular-nums">
                {hasSteps
                  ? `${stepPercent}% · ${units.distance.format(dayDetail!.stepDistanceKm)}`
                  : 'No steps tracked'}
              </p>
            </CalendarSummaryTile>

            <CalendarSummaryTile icon={Dumbbell} label="Workouts">
              <p
                className={`font-bold text-sm leading-tight whitespace-nowrap truncate ${
                  hasTraining ? 'text-foreground' : 'text-muted'
                }`}
              >
                {hasTraining
                  ? dayDetail!.trainingCount === 1
                    ? firstWorkout!.label
                    : `${dayDetail!.trainingCount} sessions`
                  : '—'}
              </p>
              <p className="text-muted text-[11px] font-medium leading-tight truncate tabular-nums">
                {hasTraining
                  ? `${formatDurationCompact(dayDetail!.trainingMinutes)} · ~${units.energy.value(dayDetail!.trainingCalories, { grouping: false })} ${units.energy.unit}`
                  : 'Rest'}
              </p>
            </CalendarSummaryTile>

            <CalendarSummaryTile icon={Heart} label="Cardio">
              <p
                className={`font-bold text-sm leading-tight whitespace-nowrap truncate ${
                  hasCardio ? 'text-foreground' : 'text-muted'
                }`}
              >
                {hasCardio
                  ? dayDetail!.cardioCount === 1
                    ? firstCardio!.label
                    : `${dayDetail!.cardioCount} sessions`
                  : '—'}
              </p>
              <p className="text-muted text-[11px] font-medium leading-tight truncate tabular-nums">
                {hasCardio
                  ? `${formatDurationCompact(dayDetail!.cardioMinutes)}${firstCardioZone} · ~${units.energy.value(dayDetail!.cardioCalories, { grouping: false })} ${units.energy.unit}`
                  : 'Rest'}
              </p>
            </CalendarSummaryTile>

            <CalendarSummaryTile icon={Flame} label="Burn Split">
              <p className="text-foreground font-bold text-sm leading-tight whitespace-nowrap truncate tabular-nums">
                {dayDetail
                  ? `${units.energy.value(dayDetail.totalActiveBurn)} ${units.energy.unit}`
                  : '—'}
              </p>
              <p className="text-muted text-[11px] font-medium leading-tight truncate tabular-nums">
                {epocEnabled && dayDetail && dayDetail.totalEpoc > 0
                  ? `+${units.energy.value(dayDetail.totalEpoc, { grouping: false })} EPOC`
                  : dayDetail
                    ? `Steps ${units.energy.value(dayDetail.stepCalories, { grouping: false })} · Ex ${units.energy.value(exerciseBurn, { grouping: false })}`
                    : '—'}
              </p>
            </CalendarSummaryTile>
          </div>
        </motion.div>
      </div>

      <div className="flex items-center justify-end gap-0.5 mt-auto pt-1.5 border-t border-border text-accent-blue">
        <span className="text-xs font-semibold">
          Manage day &amp; log sessions
        </span>
        <ChevronRight size={14} />
      </div>
    </>
  );
};

export const ActivityListRowContent = ({
  record,
  epocEnabled = true,
  units,
  todayStr,
}: ActivityListRowContentProps) => {
  const isToday = record.date === todayStr;
  const dateLabel = formatDateLabel(record.date, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <p className="text-xs font-semibold text-foreground truncate">
            {dateLabel}
          </p>
          {isToday && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-accent-green/15 text-accent-green">
              Today
            </span>
          )}
        </div>
        <div className="mt-1 flex items-center flex-wrap gap-1.5">
          {record.hasSteps && (
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums ${
                record.stepGoalMet
                  ? 'bg-accent-green/15 text-accent-green'
                  : 'bg-surface text-muted border border-border/60'
              }`}
            >
              {record.steps.toLocaleString()} steps
              {record.stepGoalMet ? ' ✓' : ''}
            </span>
          )}
          {record.hasTraining && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-accent-blue/15 text-accent-blue tabular-nums">
              {record.trainingCount === 1
                ? record.trainingSessions[0].label
                : `${record.trainingCount} workouts`}{' '}
              · {formatDurationCompact(record.trainingMinutes)}
            </span>
          )}
          {record.hasCardio && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-accent-red/15 text-accent-red tabular-nums">
              {record.cardioCount === 1
                ? record.cardioSessions[0].label
                : `${record.cardioCount} cardio`}{' '}
              · {formatDurationCompact(record.cardioMinutes)}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div className="text-right tabular-nums">
          <p className="text-sm font-bold text-foreground">
            {units.energy.value(record.totalActiveBurn)} {units.energy.unit}
          </p>
          <p className="text-[11px] text-muted">
            {record.totalSessionMinutes > 0
              ? `${formatDurationCompact(record.totalSessionMinutes)} sessions`
              : epocEnabled && record.totalEpoc > 0
                ? `+${units.energy.value(record.totalEpoc, { grouping: false })} EPOC`
                : 'Steps only'}
          </p>
        </div>
        <ChevronRight size={15} aria-hidden="true" className="text-muted" />
      </div>
    </div>
  );
};
