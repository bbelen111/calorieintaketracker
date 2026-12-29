import { CalendarDayCell } from './CalendarDayCell.tsx';
import { CalendarDayPanel } from './CalendarDayPanel.tsx';
import { CalendarListRow } from './CalendarListRow.tsx';
import { CalendarMonthPanel } from './CalendarMonthPanel.tsx';
import {
  CalendarLegendItem,
  CalendarPill,
  InProgressPill,
  NoFoodLegendItem,
} from './CalendarPanelParts.tsx';
import { NearestMonthButtons } from './NearestMonthButtons.tsx';
import {
  INTAKE_BAR_TONE,
  INTAKE_TARGET_STATUS,
  NO_FOOD_CELL_CLASS,
  describeIntakeRemaining,
  formatIntakeRange,
  formatSignedBalance,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import {
  getFoodDay,
  getMacroEnergyShare,
} from '../../../../utils/calculations/foodCalendar.ts';
import type { MonthSummary } from '../../../../utils/calculations/dayLedgerPresentation.ts';
import type {
  FoodCalendarInput,
  FoodDay,
  FoodMonthSummary,
} from '../../../../utils/calculations/foodCalendar.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type { MacroKey } from '../../../../types/food.ts';
import type { CalendarStat } from './CalendarPanelParts.tsx';
import type {
  CalendarBaseCell,
  CalendarCellProps,
  CalendarMonthProps,
  MonthNavigationProps,
} from './calendarTypes.ts';

export type TrackerCell = ReturnType<typeof enrichTrackerCalendarCells>[number];

interface TrackerDayPreviewContentProps {
  /** `null` before the first tap. */
  day: FoodDay | null;
  todayStr: string;
  units: UnitFormatter;
}

interface TrackerMonthSummaryContentProps
  extends Pick<CalendarMonthProps, 'monthNames'>, MonthNavigationProps {
  foodSummary: FoodMonthSummary;
  /** The month's targets, from the saved snapshots. */
  targetSummary: MonthSummary;
  /** Rows the list shows for this month; unlike the averages, today is one. */
  listedDays: number;
  isCovered: boolean;
  units: UnitFormatter;
}

interface TrackerListRowContentProps {
  day: FoodDay;
  todayStr: string;
  units: UnitFormatter;
}

const DASH = '—';
const NBSP = '\u00A0';

const MACROS: { key: MacroKey; label: string }[] = [
  { key: 'protein', label: 'Protein' },
  { key: 'carbs', label: 'Carbs' },
  { key: 'fats', label: 'Fats' },
];

export const enrichTrackerCalendarCells = (
  baseCells: CalendarBaseCell[],
  input: FoodCalendarInput
) =>
  baseCells.map((cell) => ({
    ...cell,
    kind: 'tracker' as const,
    isSelectable: !cell.isGhost && !cell.isFuture,
    food: cell.isGhost || cell.isFuture ? null : getFoodDay(cell.date, input),
  }));

const describeFoodCell = (food: FoodDay | null): string | undefined => {
  if (!food) return undefined;
  if (food.isNoFood) return 'no food logged';
  if (food.isOnTarget) return 'on target';
  if (food.isOverTarget) return 'over target';
  return food.entryCount > 0 ? 'has entries' : undefined;
};

export const TrackerCalendarCell = ({
  day,
  ...cellProps
}: CalendarCellProps<TrackerCell> & { todayStr: string }) => {
  const { food } = day;
  return (
    <CalendarDayCell
      {...cellProps}
      day={day}
      description={describeFoodCell(food)}
      surfaceClass={food?.isNoFood ? NO_FOOD_CELL_CLASS : undefined}
      isMuted={food?.isNoFood}
      rim={
        food?.progress != null
          ? { progress: food.progress, colorVar: '--accent-blue' }
          : null
      }
      dot={food?.isOnTarget ? 'green' : food?.isOverTarget ? 'red' : null}
    />
  );
};

export const TrackerCalendarLegend = () => (
  <>
    <CalendarLegendItem swatchClass="rounded-xs border-2 border-accent-blue">
      Eaten
    </CalendarLegendItem>
    <CalendarLegendItem swatchClass="rounded-full bg-accent-green">
      On target
    </CalendarLegendItem>
    <CalendarLegendItem swatchClass="rounded-full bg-accent-red">
      Over target
    </CalendarLegendItem>
    <NoFoodLegendItem />
  </>
);

const describeFoodDay = (
  day: FoodDay,
  isToday: boolean,
  units: UnitFormatter
): string => {
  const { target } = day;
  if (isToday) {
    const remaining = describeIntakeRemaining(
      { intake: day.calories, range: target?.range ?? null },
      units
    );
    return remaining
      ? [
          remaining.prefix,
          remaining.amount,
          remaining.caption === 'remaining' ? 'left to eat' : remaining.caption,
        ]
          .filter(Boolean)
          .join(' ')
      : 'Day still in progress';
  }
  if (day.entryCount === 0) return 'No food logged';
  if (!target) return 'No target saved';
  const distance = units.energy.value(target.distanceFromRange);
  switch (target.status) {
    case INTAKE_TARGET_STATUS.ON_TARGET:
      return 'on target';
    case INTAKE_TARGET_STATUS.OVER:
      return `${distance} over target`;
    case INTAKE_TARGET_STATUS.UNDER:
      return `${distance} under target`;
    default:
      return '';
  }
};

const buildMacroStat = (
  { key, label }: (typeof MACROS)[number],
  day: FoodDay | null,
  units: UnitFormatter
): CalendarStat => {
  if (!day || day.entryCount === 0) {
    return { label, value: DASH, valueClass: 'text-muted' };
  }
  const share = getMacroEnergyShare(key, day);
  return {
    label,
    value: `${Math.round(day[key])} g`,
    sub: share === null ? undefined : `${share}% of ${units.energy.unit}`,
  };
};

export const TrackerDayPreviewContent = ({
  day,
  todayStr,
  units,
}: TrackerDayPreviewContentProps) => {
  const isToday = day?.date === todayStr;
  const hasFood = Boolean(day && day.entryCount > 0);
  const target = day?.target ?? null;
  const [protein, carbs, fats] = MACROS;

  return (
    <CalendarDayPanel
      date={day?.date ?? null}
      tags={
        isToday ? (
          <InProgressPill />
        ) : (
          day && (
            <CalendarPill tone={hasFood ? 'blue' : 'muted'}>
              {hasFood
                ? `${day.entryCount} ${day.entryCount === 1 ? 'entry' : 'entries'}`
                : 'No entries'}
            </CalendarPill>
          )
        )
      }
      figure={
        day && hasFood
          ? `${units.energy.value(day.calories)} ${units.energy.unit}`
          : DASH
      }
      figureClass={hasFood ? undefined : 'text-muted'}
      note={day ? describeFoodDay(day, isToday, units) : ''}
      bar={{
        label: 'Target',
        value: target ? formatIntakeRange(target.range, units) : DASH,
        goal: target ? units.energy.unit : '',
        percent: target?.percent ?? null,
        ...INTAKE_BAR_TONE[target?.status ?? INTAKE_TARGET_STATUS.UNDER],
      }}
      stats={[
        buildMacroStat(protein, day, units),
        buildMacroStat(carbs, day, units),
        buildMacroStat(fats, day, units),
      ]}
      action={!day || hasFood ? 'Open in Tracker' : 'Log food for this day'}
    />
  );
};

export const TrackerMonthSummaryContent = ({
  monthNames,
  foodSummary,
  targetSummary,
  listedDays,
  nearestMonths,
  isCovered,
  onJumpToMonth,
  onOpenMonthList,
  units,
}: TrackerMonthSummaryContentProps) => {
  const { loggedDays } = foodSummary;
  const { judgedDays, onTargetDays, finishedDays, avgTargetDeviation } =
    targetSummary;
  const grams = (key: MacroKey) => `${Math.round(foodSummary[key])} g`;
  const share = (key: MacroKey) =>
    `${getMacroEnergyShare(key, foodSummary) ?? 0}%`;

  return (
    <CalendarMonthPanel
      title="Month intake"
      badges={
        <>
          {judgedDays > 0 && (
            <CalendarPill tone={onTargetDays > 0 ? 'green' : 'muted'}>
              {onTargetDays} on target
            </CalendarPill>
          )}
          {finishedDays > 0 && (
            <CalendarPill tone="blue">
              {loggedDays}/{finishedDays} logged
            </CalendarPill>
          )}
        </>
      }
      isEmpty={loggedDays === 0}
      emptyMessage={
        listedDays > 0
          ? 'Averages start once today is over. Tap a day to see its food.'
          : 'No food logged this month. Tap a day to add some.'
      }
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
          label: 'Eaten, daily avg',
          value: `${units.energy.value(foodSummary.calories)} ${units.energy.unit}`,
          sub:
            avgTargetDeviation === null
              ? undefined
              : `${formatSignedBalance(avgTargetDeviation, units)} vs target`,
        },
        {
          label: 'Protein, daily avg',
          value: grams('protein'),
          sub: `${share('protein')} of ${units.energy.unit}`,
        },
        {
          label: 'Carbs, daily avg',
          value: `${grams('carbs')} · ${share('carbs')}`,
        },
        {
          label: 'Fats, daily avg',
          value: `${grams('fats')} · ${share('fats')}`,
        },
      ]}
      links={[
        {
          label: `View ${listedDays} in List`,
          onClick: listedDays > 0 ? onOpenMonthList : undefined,
        },
      ]}
      isCovered={isCovered}
    />
  );
};

const describeRowVerdict = (
  { target }: FoodDay,
  isToday: boolean,
  units: UnitFormatter
): string => {
  if (isToday) return 'so far';
  if (!target) return 'no target saved';
  const distance = units.energy.value(target.distanceFromRange);
  switch (target.status) {
    case INTAKE_TARGET_STATUS.OVER:
      return `${distance} over`;
    case INTAKE_TARGET_STATUS.UNDER:
      return `${distance} under`;
    case INTAKE_TARGET_STATUS.ON_TARGET:
      return 'on target';
    default:
      return '';
  }
};

export const TrackerListRowContent = ({
  day,
  todayStr,
  units,
}: TrackerListRowContentProps) => {
  const isToday = day.date === todayStr;
  return (
    <CalendarListRow
      date={day.date}
      tag={isToday ? 'today' : day.isOnTarget ? 'on target' : null}
      detail={MACROS.map(
        ({ key, label }) =>
          `${Math.round(day[key])}${NBSP}g${NBSP}${label.toLowerCase()}`
      ).join(' · ')}
      figure={units.energy.format(day.calories)}
      figureSub={describeRowVerdict(day, isToday, units)}
    />
  );
};
