import { CalendarDayCell } from './CalendarDayCell.tsx';
import { CalendarDayPanel } from './CalendarDayPanel.tsx';
import { CalendarListRow } from './CalendarListRow.tsx';
import { CalendarMonthPanel } from './CalendarMonthPanel.tsx';
import {
  CalendarLegendItem,
  CalendarPill,
  InProgressPill,
} from './CalendarPanelParts.tsx';
import { NearestMonthButtons } from './NearestMonthButtons.tsx';
import { getGoalMeta } from '../../../../constants/goals/goals.ts';
import { formatBodyFat } from '../../../../utils/measurements/bodyFat.ts';
import {
  DAY_LEDGER_BALANCE_META,
  INTAKE_TARGET_STATUS,
  buildDaySnapshotPreview,
  describeIntakeRemaining,
  formatIntakeRange,
  formatSignedBalance,
  getDayBalanceMeta,
  isDayOnTarget,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import { getDailyBalanceKind } from '../../../../utils/calculations/rollingEnergyBalance.ts';
import { formatCustomTdeeModifierPercent } from '../../../../utils/calculations/customTdeeModifier.ts';
import type {
  DaySnapshotPreview,
  LedgerListDay,
  MonthSummary,
  getDayIntakeAgainstTarget,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type { DailySnapshots } from '../../../../types/snapshots.ts';
import type { CalendarStat } from './CalendarPanelParts.tsx';
import type {
  CalendarBaseCell,
  CalendarCellProps,
  CalendarMonthProps,
  MonthNavigationProps,
} from './calendarTypes.ts';

export type LedgerCell = ReturnType<typeof enrichLedgerCalendarCells>[number];

interface LedgerCellsInput {
  dailySnapshots?: DailySnapshots;
  todayStr: DateKey;
  onTargetTolerance: number;
}

interface LedgerDayPreviewContentProps {
  dayPanelPreview: DaySnapshotPreview | null;
  todayStr: string;
  intakeTarget: ReturnType<typeof getDayIntakeAgainstTarget>;
  /** The month's balance up to this day (positive = deficit). */
  monthBalance: number | null;
  showBodyFat: boolean;
  previewMeasurements: { weight: number | null; bodyFat: number | null };
  onTargetTolerance: number;
  units: UnitFormatter;
}

interface LedgerMonthSummaryContentProps
  extends Pick<CalendarMonthProps, 'monthNames'>, MonthNavigationProps {
  monthSummary: MonthSummary;
  /** Rows the list shows for this month; unlike the totals, today is one. */
  listedDays: number;
  showBodyFat: boolean;
  isCovered: boolean;
  onOpenRollingBalance?: () => void;
  units: UnitFormatter;
}

interface LedgerListRowContentProps {
  day: LedgerListDay;
  units: UnitFormatter;
  todayStr: string;
}

const DASH = '—';

const INTAKE_BAR_TONE = {
  [INTAKE_TARGET_STATUS.UNDER]: {
    fillClass: 'bg-accent-emerald',
    percentClass: 'text-accent-emerald',
  },
  [INTAKE_TARGET_STATUS.ON_TARGET]: {
    fillClass: 'bg-accent-green',
    percentClass: 'text-accent-green',
  },
  [INTAKE_TARGET_STATUS.OVER]: {
    fillClass: 'bg-accent-red',
    percentClass: 'text-accent-red',
  },
};

export const enrichLedgerCalendarCells = (
  baseCells: CalendarBaseCell[],
  { dailySnapshots = {}, todayStr, onTargetTolerance }: LedgerCellsInput
) =>
  baseCells.map((cell) => {
    const preview =
      cell.isGhost || cell.isFuture
        ? null
        : buildDaySnapshotPreview(dailySnapshots[cell.date]);
    // Today's balance is still moving, so its cell stays neutral.
    const isFinished = cell.date < todayStr;
    return {
      ...cell,
      kind: 'ledger' as const,
      isSelectable: preview !== null,
      balanceKind: isFinished ? (preview?.balanceKind ?? null) : null,
      isNoFood: isFinished && preview?.hasLoggedFood === false,
      isOnTarget:
        isFinished &&
        isDayOnTarget(preview?.targetDeviation, onTargetTolerance),
    };
  });

export const LedgerCalendarCell = ({
  day,
  ...cellProps
}: CalendarCellProps<LedgerCell> & { todayStr: string }) => (
  <CalendarDayCell
    {...cellProps}
    day={day}
    description={
      day.isNoFood
        ? 'no food logged'
        : day.balanceKind
          ? `${DAY_LEDGER_BALANCE_META[day.balanceKind].label.toLowerCase()}${
              day.isOnTarget ? ', on target' : ''
            }`
          : undefined
    }
    surfaceClass={
      day.isNoFood
        ? 'bg-surface-highlight/40 border-dashed border-border'
        : getDayBalanceMeta(day.balanceKind).cellClass
    }
    isMuted={day.isNoFood}
    dot={day.isOnTarget ? 'green' : null}
  />
);

export const LedgerCalendarLegend = () => (
  <>
    <CalendarLegendItem
      swatchClass={`rounded-xs ${DAY_LEDGER_BALANCE_META.deficit.dotClass}`}
    >
      Deficit
    </CalendarLegendItem>
    <CalendarLegendItem
      swatchClass={`rounded-xs ${DAY_LEDGER_BALANCE_META.surplus.dotClass}`}
    >
      Surplus
    </CalendarLegendItem>
    <CalendarLegendItem swatchClass="rounded-full bg-accent-green">
      On target
    </CalendarLegendItem>
    <CalendarLegendItem swatchClass="rounded-xs bg-surface-highlight/40 border border-dashed border-border">
      No food
    </CalendarLegendItem>
  </>
);

const describeDayBalance = (
  day: DaySnapshotPreview,
  {
    intakeTarget,
    isToday,
    onTargetTolerance,
    units,
  }: {
    intakeTarget: LedgerDayPreviewContentProps['intakeTarget'];
    isToday: boolean;
    onTargetTolerance: number;
    units: UnitFormatter;
  }
): { figure: string; figureClass: string; note: string } => {
  const noFigure = { figure: DASH, figureClass: 'text-muted' };
  if (isToday) {
    const remaining = describeIntakeRemaining(
      { intake: day.intake, range: intakeTarget?.range ?? null },
      units
    );
    return {
      ...noFigure,
      note: remaining
        ? [
            remaining.prefix,
            remaining.amount,
            units.energy.unit,
            remaining.caption,
          ]
            .filter(Boolean)
            .join(' ')
        : 'Day still in progress',
    };
  }
  if (!day.hasLoggedFood) {
    return { ...noFigure, note: 'No food logged' };
  }
  const { label, textClass } = getDayBalanceMeta(day.balanceKind);
  const verdict =
    day.targetDeviation === null
      ? null
      : isDayOnTarget(day.targetDeviation, onTargetTolerance)
        ? 'on target'
        : `${formatSignedBalance(day.targetDeviation, units)} vs target`;
  return {
    figure: `${formatSignedBalance(day.deficit, units)} ${units.energy.unit}`,
    figureClass: textClass,
    note: [label.toLowerCase(), verdict].filter(Boolean).join(' · '),
  };
};

const buildWeightStat = (
  weight: number | null,
  bodyFat: number | null,
  units: UnitFormatter
): CalendarStat => {
  const parts = units.bodyWeight.parts(weight);
  const value = parts?.value ?? DASH;
  const valueClass = parts ? 'text-foreground' : 'text-muted';
  if (bodyFat === null) {
    return { label: 'Weight', value, valueClass, sub: parts?.unit };
  }
  return {
    label: 'Weight',
    // Stone already names its unit, and the pounds after it would not fit.
    value:
      parts && !units.bodyWeight.isStone ? `${value} ${parts.unit}` : value,
    valueClass,
    sub: `${formatBodyFat(bodyFat)}% BF`,
    subClass: 'text-accent-pink',
  };
};

export const LedgerDayPreviewContent = ({
  dayPanelPreview: day,
  todayStr,
  intakeTarget,
  monthBalance,
  showBodyFat,
  previewMeasurements,
  onTargetTolerance,
  units,
}: LedgerDayPreviewContentProps) => {
  const isToday = day?.date === todayStr;
  const goalMeta = getGoalMeta(day?.goalAtSnapshot);
  const headline = day
    ? describeDayBalance(day, {
        intakeTarget,
        isToday,
        onTargetTolerance,
        units,
      })
    : { figure: DASH, figureClass: 'text-muted', note: '' };

  return (
    <CalendarDayPanel
      date={day?.date ?? null}
      tags={
        day && (
          <>
            {day.customTdeeModifierPercent !== 0 && (
              <CalendarPill tone="amber">
                {formatCustomTdeeModifierPercent(day.customTdeeModifierPercent)}
              </CalendarPill>
            )}
            {isToday ? (
              <InProgressPill />
            ) : (
              goalMeta && (
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold leading-tight whitespace-nowrap ${goalMeta.color} text-primary-foreground`}
                >
                  {goalMeta.label}
                </span>
              )
            )}
          </>
        )
      }
      {...headline}
      bar={{
        label: 'Eaten',
        value: units.energy.value(day?.intake ?? 0),
        goal: intakeTarget
          ? `of ${formatIntakeRange(intakeTarget.range, units)}`
          : '',
        percent: intakeTarget?.percent ?? null,
        ...INTAKE_BAR_TONE[intakeTarget?.status ?? INTAKE_TARGET_STATUS.UNDER],
      }}
      stats={[
        {
          label: 'Burned',
          value: day ? units.energy.value(day.tdee) : DASH,
          sub: units.energy.unit,
        },
        {
          label: 'Month so far',
          value:
            monthBalance === null
              ? DASH
              : formatSignedBalance(monthBalance, units),
          valueClass: monthBalance === null ? 'text-muted' : undefined,
          sub: units.energy.unit,
        },
        buildWeightStat(
          previewMeasurements.weight,
          showBodyFat ? previewMeasurements.bodyFat : null,
          units
        ),
      ]}
      action="View full ledger"
    />
  );
};

const buildWeightChangeStat = (
  summary: MonthSummary,
  showBodyFat: boolean,
  units: UnitFormatter
): CalendarStat => {
  const { weightChangeKg, avgWeightKg, bodyFatChangePercent } = summary;
  const average =
    avgWeightKg === null
      ? 'No weigh-ins'
      : `${units.bodyWeight.format(avgWeightKg)} average`;
  if (weightChangeKg === null) {
    return {
      label: 'Weight change',
      value: DASH,
      valueClass: 'text-muted',
      sub: average,
    };
  }
  const bodyFat = Number(bodyFatChangePercent);
  return {
    label: 'Weight change',
    value: units.bodyWeight.formatDelta(weightChangeKg),
    aside:
      showBodyFat && bodyFatChangePercent !== null
        ? `${bodyFat > 0 ? '+' : ''}${bodyFat.toFixed(1)}% BF`
        : undefined,
    sub: summary.isWeightChangeComparable
      ? `${units.bodyWeight.formatDelta(-summary.estimatedWeightChangeKg)} expected`
      : average,
  };
};

export const LedgerMonthSummaryContent = ({
  monthNames,
  monthSummary,
  listedDays,
  nearestMonths,
  showBodyFat,
  isCovered,
  onJumpToMonth,
  onOpenMonthList,
  onOpenRollingBalance,
  units,
}: LedgerMonthSummaryContentProps) => {
  const { totalBalance, avgBalance, avgIntake, avgTdee } = monthSummary;
  const {
    judgedDays,
    onTargetDays,
    finishedDays,
    foodLoggedDays,
    daysTracked,
  } = monthSummary;

  return (
    <CalendarMonthPanel
      title="Month balance"
      badges={
        <>
          {judgedDays > 0 && (
            <CalendarPill tone={onTargetDays > 0 ? 'green' : 'muted'}>
              {onTargetDays} on target
            </CalendarPill>
          )}
          {finishedDays > 0 && (
            <CalendarPill tone="blue">
              {foodLoggedDays}/{finishedDays} logged
            </CalendarPill>
          )}
        </>
      }
      isEmpty={daysTracked === 0}
      emptyMessage={
        finishedDays > 0
          ? 'No recorded days this month yet. Tap a highlighted day to preview its ledger.'
          : 'Totals start once the first day of the month is over. Tap a highlighted day to preview its ledger.'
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
          label: 'Balance',
          value:
            totalBalance === null
              ? DASH
              : `${formatSignedBalance(totalBalance, units)} ${units.energy.unit}`,
          valueClass:
            avgBalance === null
              ? 'text-muted'
              : DAY_LEDGER_BALANCE_META[getDailyBalanceKind(avgBalance)]
                  .textClass,
          sub:
            avgBalance === null
              ? 'No food logged'
              : `${formatSignedBalance(avgBalance, units)} a day`,
        },
        buildWeightChangeStat(monthSummary, showBodyFat, units),
        {
          label: 'Eaten, daily avg',
          value: avgIntake === null ? DASH : units.energy.value(avgIntake),
          valueClass: avgIntake === null ? 'text-muted' : undefined,
        },
        { label: 'Burned, daily avg', value: units.energy.value(avgTdee) },
      ]}
      links={[
        { label: 'Rolling balance', onClick: onOpenRollingBalance },
        {
          label: `View ${listedDays} in List`,
          onClick: listedDays > 0 ? onOpenMonthList : undefined,
        },
      ]}
      isCovered={isCovered}
    />
  );
};

export const LedgerListRowContent = ({
  day,
  units,
  todayStr,
}: LedgerListRowContentProps) => (
  <CalendarListRow
    date={day.date}
    tag={day.date === todayStr ? 'today' : day.isOnTarget ? 'on target' : null}
    detail={
      day.hasLoggedFood
        ? `${units.energy.value(day.intake)} eaten · ${units.energy.value(day.tdee)} burned`
        : 'No food logged'
    }
    figure={
      day.balance === null
        ? DASH
        : `${formatSignedBalance(day.balance, units)} ${units.energy.unit}`
    }
    figureClass={
      day.balance === null
        ? 'text-muted'
        : getDayBalanceMeta(day.kind).textClass
    }
    figureSub={
      day.monthBalance === null
        ? 'no total yet'
        : `${formatSignedBalance(day.monthBalance, units)} so far`
    }
  />
);
