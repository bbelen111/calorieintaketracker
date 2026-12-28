import { HeartPulse } from 'lucide-react';
import { CalendarDayCell, SPLIT_DOT_STYLE } from './CalendarDayCell.tsx';
import { CalendarDayPanel } from './CalendarDayPanel.tsx';
import { CalendarListRow } from './CalendarListRow.tsx';
import { CalendarMonthPanel } from './CalendarMonthPanel.tsx';
import {
  CalendarLegendItem,
  CalendarPill,
  InProgressPill,
} from './CalendarPanelParts.tsx';
import { NearestMonthButtons } from './NearestMonthButtons.tsx';
import { formatDurationLabel } from '../../../../utils/formatting/time.ts';
import type {
  ActivityDayIndex,
  ActivityDayRecord,
  ActivityItem,
  ActivityMonthSummary,
} from '../../../../utils/calculations/activityCalendar.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type { DailyNeatOverride } from '../../../../types/userData.ts';
import type { CalendarDotTone } from './CalendarDayCell.tsx';
import type { CalendarStat } from './CalendarPanelParts.tsx';
import type {
  CalendarBaseCell,
  CalendarCellProps,
  CalendarMonthProps,
  MonthNavigationProps,
} from './calendarTypes.ts';

export type ActivityCell = ReturnType<
  typeof enrichActivityCalendarCells
>[number];

interface ActivityMonthSummaryContentProps
  extends Pick<CalendarMonthProps, 'monthNames'>, MonthNavigationProps {
  monthSummary: ActivityMonthSummary;
  stepGoal: number;
  isCovered: boolean;
  onOpenStepTracker?: () => void;
  units: UnitFormatter;
}

interface ActivityDayPreviewContentProps {
  dayDetail: ActivityDayRecord | null;
  todayStr: string;
  neatOverride?: DailyNeatOverride | null;
  units: UnitFormatter;
}

interface ActivityListRowContentProps {
  record: ActivityDayRecord;
  units: UnitFormatter;
  todayStr: string;
}

const DASH = '—';

const SESSION_DOT_TONE = {
  training: 'blue',
  cardio: 'red',
  both: 'split',
} satisfies Record<
  NonNullable<ActivityDayRecord['sessionDotKind']>,
  CalendarDotTone
>;

const formatMinutes = (minutes: number) => formatDurationLabel(minutes / 60);

const pluralize = (count: number, singular: string, plural = `${singular}s`) =>
  `${count.toLocaleString()} ${count === 1 ? singular : plural}`;

export const enrichActivityCalendarCells = (
  baseCells: CalendarBaseCell[],
  { dayIndex = new Map() }: { dayIndex?: ActivityDayIndex } = {}
) =>
  baseCells.map((cell) => {
    const isOpenDay = !cell.isGhost && !cell.isFuture;
    return {
      ...cell,
      kind: 'activity' as const,
      record: isOpenDay ? (dayIndex.get(cell.date) ?? null) : null,
      isSelectable: isOpenDay,
    };
  });

const describeDay = (record: ActivityDayRecord | null) =>
  record
    ? [
        record.stepGoalMet ? 'step goal met' : record.hasSteps && 'steps',
        record.hasTraining && 'workout',
        record.hasCardio && 'cardio',
      ]
        .filter(Boolean)
        .join(', ')
    : '';

export const ActivityCalendarCell = ({
  day,
  ...cellProps
}: CalendarCellProps<ActivityCell> & { todayStr: string }) => {
  const { record } = day;
  return (
    <CalendarDayCell
      {...cellProps}
      day={day}
      description={describeDay(record)}
      surfaceClass={
        record
          ? 'bg-surface-highlight border-border'
          : 'bg-surface-highlight/80 border-border'
      }
      rim={
        record?.stepProgress != null
          ? {
              progress: record.stepProgress,
              colorVar: record.stepGoalMet ? '--accent-green' : '--accent-blue',
            }
          : null
      }
      dot={
        record?.sessionDotKind ? SESSION_DOT_TONE[record.sessionDotKind] : null
      }
    />
  );
};

export const ActivityCalendarLegend = () => (
  <>
    <CalendarLegendItem swatchClass="rounded-xs border-2 border-accent-blue">
      Steps
    </CalendarLegendItem>
    <CalendarLegendItem swatchClass="rounded-xs border-2 border-accent-green">
      Step goal
    </CalendarLegendItem>
    <CalendarLegendItem swatchClass="rounded-full bg-accent-blue">
      Workout
    </CalendarLegendItem>
    <CalendarLegendItem swatchClass="rounded-full bg-accent-red">
      Cardio
    </CalendarLegendItem>
    <CalendarLegendItem swatchClass="rounded-full" style={SPLIT_DOT_STYLE}>
      Both
    </CalendarLegendItem>
  </>
);

export const ActivityMonthSummaryContent = ({
  monthNames,
  monthSummary,
  stepGoal,
  nearestMonths,
  isCovered,
  units,
  onJumpToMonth,
  onOpenMonthList,
  onOpenStepTracker,
}: ActivityMonthSummaryContentProps) => {
  const {
    activeDays,
    finishedDays,
    recordedDays,
    stepGoalMetDays,
    avgSteps,
    workoutSessions,
    workoutMinutes,
    cardioSessions,
    cardioMinutes,
  } = monthSummary;
  const describeSessions = (count: number, minutes: number) =>
    count > 0 ? `${count} · ${formatMinutes(minutes)}` : DASH;

  return (
    <CalendarMonthPanel
      title="Month activity"
      badges={
        <>
          {stepGoalMetDays > 0 && (
            <CalendarPill tone="green">
              {pluralize(stepGoalMetDays, 'step goal')}
            </CalendarPill>
          )}
          {finishedDays > 0 && (
            <CalendarPill tone="blue">
              {activeDays}/{finishedDays} active
            </CalendarPill>
          )}
        </>
      }
      isEmpty={recordedDays === 0}
      emptyMessage="No activity recorded this month yet. Tap any day to inspect or log sessions."
      emptyActions={
        (nearestMonths?.prev || nearestMonths?.next) && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <NearestMonthButtons
              nearestMonths={nearestMonths}
              monthNames={monthNames}
              onJumpToMonth={onJumpToMonth}
            />
          </div>
        )
      }
      stats={[
        {
          label: 'Active burn',
          value:
            activeDays > 0
              ? units.energy.format(monthSummary.totalActiveBurn)
              : DASH,
          sub:
            activeDays > 0
              ? `${units.energy.value(monthSummary.avgActiveBurn)} a day`
              : 'Counts from tomorrow',
        },
        {
          label: 'Steps, daily avg',
          value: avgSteps > 0 ? avgSteps.toLocaleString() : DASH,
          sub: `goal ${stepGoal.toLocaleString()}`,
        },
        {
          label: 'Workouts',
          value: describeSessions(workoutSessions, workoutMinutes),
        },
        {
          label: 'Cardio',
          value: describeSessions(cardioSessions, cardioMinutes),
        },
      ]}
      links={[
        { label: 'Step tracker', onClick: onOpenStepTracker },
        {
          label: `View ${recordedDays} in List`,
          onClick: recordedDays > 0 ? onOpenMonthList : undefined,
        },
      ]}
      isCovered={isCovered}
    />
  );
};

const buildSessionStat = (
  singular: string,
  plural: string,
  items: ActivityItem[],
  minutes: number
): CalendarStat => {
  if (items.length === 0) {
    return {
      label: singular,
      value: DASH,
      valueClass: 'text-muted',
      sub: 'None',
    };
  }
  return items.length === 1
    ? { label: singular, value: items[0].label, sub: formatMinutes(minutes) }
    : {
        label: plural,
        value: `${items.length} sessions`,
        sub: formatMinutes(minutes),
      };
};

const buildDistanceStat = (
  day: ActivityDayRecord | null,
  units: UnitFormatter
): CalendarStat => {
  const label = 'Distance';
  if (!day?.hasSteps) {
    return { label, value: DASH, valueClass: 'text-muted', sub: 'None' };
  }
  const floors = Math.round(
    Number(day.stepDetails?.originalFlightsClimbed) || 0
  );
  if (floors > 0) {
    return {
      label,
      value: units.distance.format(day.stepDistanceKm),
      sub: pluralize(floors, 'floor'),
    };
  }
  return {
    label,
    value: (units.distance.toNumber(day.stepDistanceKm) ?? 0).toFixed(1),
    sub: units.distance.unit,
  };
};

const ActivityTag = ({
  day,
  isToday,
}: {
  day: ActivityDayRecord;
  isToday: boolean;
}) => {
  if (isToday) return <InProgressPill />;
  if (day.hasTraining) {
    return (
      <CalendarPill tone="blue">
        {day.hasCardio ? 'Workout + Cardio' : 'Workout'}
      </CalendarPill>
    );
  }
  if (day.hasCardio) return <CalendarPill tone="red">Cardio</CalendarPill>;
  return (
    <CalendarPill tone="muted">
      {day.hasSteps ? 'Steps only' : 'Rest'}
    </CalendarPill>
  );
};

export const ActivityDayPreviewContent = ({
  dayDetail: day,
  todayStr,
  neatOverride,
  units,
}: ActivityDayPreviewContentProps) => {
  const sessionMinutes = day?.totalSessionMinutes ?? 0;
  const note = !day
    ? ''
    : !day.hasAnyActivity
      ? 'No activity logged'
      : sessionMinutes > 0
        ? `active · ${formatMinutes(sessionMinutes)} of sessions`
        : 'active';

  return (
    <CalendarDayPanel
      date={day?.date ?? null}
      tags={
        day && (
          <>
            {neatOverride && (
              <CalendarPill tone="green">
                <HeartPulse size={10} />
                {neatOverride.label ?? 'NEAT'}
              </CalendarPill>
            )}
            <ActivityTag day={day} isToday={day.date === todayStr} />
          </>
        )
      }
      figure={
        day?.hasAnyActivity ? units.energy.format(day.totalActiveBurn) : DASH
      }
      figureClass={day?.hasAnyActivity ? 'text-foreground' : 'text-muted'}
      note={note}
      bar={{
        label: 'Steps',
        value: (day?.steps ?? 0).toLocaleString(),
        goal: day ? `of ${day.stepGoal.toLocaleString()}` : '',
        percent: day ? Math.round((day.steps / day.stepGoal) * 100) : null,
        fillClass: day?.stepGoalMet ? 'bg-accent-green' : 'bg-accent-blue',
        percentClass: day?.stepGoalMet
          ? 'text-accent-green'
          : 'text-accent-blue',
      }}
      stats={[
        buildSessionStat(
          'Workout',
          'Workouts',
          day?.trainingSessions ?? [],
          day?.trainingMinutes ?? 0
        ),
        buildSessionStat(
          'Cardio',
          'Cardio',
          day?.cardioSessions ?? [],
          day?.cardioMinutes ?? 0
        ),
        buildDistanceStat(day, units),
      ]}
      action="Manage day & log sessions"
    />
  );
};

export const ActivityListRowContent = ({
  record,
  units,
  todayStr,
}: ActivityListRowContentProps) => {
  const describeSessions = (items: ActivityItem[], plural: string) =>
    items.length === 0
      ? null
      : items.length === 1
        ? items[0].label
        : `${items.length} ${plural}`;

  return (
    <CalendarListRow
      date={record.date}
      tag={
        record.date === todayStr
          ? 'today'
          : record.stepGoalMet
            ? 'step goal'
            : null
      }
      detail={[
        record.hasSteps && `${record.steps.toLocaleString()} steps`,
        describeSessions(record.trainingSessions, 'workouts'),
        describeSessions(record.cardioSessions, 'cardio'),
      ]
        .filter(Boolean)
        .join(' · ')}
      figure={units.energy.format(record.totalActiveBurn)}
      figureSub={
        record.totalSessionMinutes > 0
          ? `${formatMinutes(record.totalSessionMinutes)} of sessions`
          : 'steps only'
      }
    />
  );
};
