import React from 'react';
import { motion } from 'framer-motion';
import {
  CalendarCheck,
  CalendarX,
  ChevronRight,
  Dumbbell,
  Footprints,
  Percent,
  Scale,
  Target,
  TrendingUp,
  Utensils,
} from 'lucide-react';
import { CalendarSummaryTile } from './CalendarSummaryTile';
import { goals as baseGoals } from '../../../../constants/goals/goals';
import { formatDateLabel } from '../../../../utils/measurements/weight';
import { formatBodyFat } from '../../../../utils/measurements/bodyFat';
import {
  DAY_LEDGER_BALANCE_META,
  buildDaySnapshotPreview,
  formatSignedBalance,
  isDayOnTarget,
  isValidDaySnapshot,
} from '../../../../utils/calculations/dayLedgerPresentation';
import { getDailyBalanceKind } from '../../../../utils/calculations/rollingEnergyBalance';
import { formatCustomTdeeModifierPercent } from '../../../../utils/calculations/customTdeeModifier';
import type {
  DaySnapshotPreview,
  MonthSummary,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type { GoalKey } from '../../../../types/phases.ts';
import type { DailySnapshots } from '../../../../types/snapshots.ts';
import type {
  CalendarBaseCell,
  CalendarCellProps,
  CalendarMonthProps,
} from './calendarTypes.ts';

export type LedgerCell = ReturnType<typeof enrichLedgerCalendarCells>[number];

interface LedgerDayPreviewContentProps {
  dayPanelPreview: DaySnapshotPreview | null;
  todayStr: string;
  showBodyFat: boolean;
  pickedSessionBurn: number;
  previewMeasurements: { weight: number | null; bodyFat: number | null };
  onTargetTolerance: number;
  units: UnitFormatter;
}

interface LedgerMonthSummaryContentProps extends CalendarMonthProps {
  monthSummary: MonthSummary;
  showBodyFat: boolean;
  units: UnitFormatter;
}

// Mirrors DailyNeatOverrideModal's day-pill convention.
const DAY_PILL_CLASS = {
  training: 'text-accent-blue border-accent-blue/20 bg-accent-blue/10',
  rest: 'text-accent-indigo border-accent-indigo/20 bg-accent-indigo/10',
};

export const enrichLedgerCalendarCells = (
  baseCells: CalendarBaseCell[],
  { dailySnapshots = {} }: { dailySnapshots?: DailySnapshots }
) =>
  baseCells.map((cell) => {
    const hasSnapshot =
      !cell.isGhost &&
      !cell.isFuture &&
      isValidDaySnapshot(dailySnapshots[cell.date]);
    return {
      ...cell,
      hasSnapshot,
      isSelectable: hasSnapshot,
    };
  });

const getLedgerCellClass = (
  day: LedgerCell,
  {
    dailySnapshots,
    isSelected,
    isFocused,
  }: { dailySnapshots: DailySnapshots; isSelected: boolean; isFocused: boolean }
) => {
  if (day.isGhost) {
    return 'bg-surface/30 border-border/30 cursor-default';
  }
  if (day.hasSnapshot && isSelected) {
    return 'bg-accent-blue border-accent-blue/70 ring-2 ring-accent-blue/40 shadow-lg cursor-pointer';
  }
  if (!day.hasSnapshot) {
    return 'bg-surface-highlight/80 border-border cursor-default';
  }
  const preview = buildDaySnapshotPreview(dailySnapshots[day.date]);
  if (preview && !preview.hasLoggedFood) {
    return `bg-surface-highlight/40 border-dashed border-border${isFocused ? ' ring-2 ring-border' : ''} cursor-pointer`;
  }
  const meta =
    (preview && DAY_LEDGER_BALANCE_META[preview.balanceKind!]) ??
    DAY_LEDGER_BALANCE_META.maintenance;
  return `${meta.cellClass}${isFocused ? ' ring-2 ring-border' : ''} cursor-pointer`;
};

export const LedgerCalendarCell = ({
  day,
  monthNames,
  dailySnapshots,
  isSelected,
  isFocused,
  onSelectCell,
  onFocusCell,
}: CalendarCellProps<LedgerCell> & { dailySnapshots: DailySnapshots }) => {
  const isDisabled = !day.isSelectable;
  const ghostMonthAbbr = day.isGhost
    ? monthNames[new Date(`${day.date}T00:00:00Z`).getUTCMonth()].slice(0, 3)
    : '';

  const isNoFoodDay =
    day.hasSnapshot &&
    !isSelected &&
    !buildDaySnapshotPreview(dailySnapshots[day.date])?.hasLoggedFood;

  return (
    <motion.button
      type="button"
      onClick={() => !isDisabled && onSelectCell(day.date)}
      onMouseEnter={() => !isDisabled && onFocusCell(day.date)}
      whileHover={!isDisabled ? { scale: 1.05 } : {}}
      whileTap={!isDisabled ? { scale: 0.98 } : {}}
      transition={{ duration: 0.15 }}
      disabled={isDisabled}
      data-ledger-date={day.date}
      aria-label={`${day.date}${day.hasSnapshot ? ' (tracked)' : ''}`}
      aria-pressed={isSelected}
      aria-disabled={isDisabled}
      className={`aspect-square rounded-lg border-2 flex flex-col items-center justify-center relative text-xs font-bold transition-colors focus-ring ${getLedgerCellClass(
        day,
        { dailySnapshots, isSelected, isFocused }
      )}`}
    >
      <span
        className={`text-sm font-bold ${
          day.isGhost || !day.hasSnapshot || isNoFoodDay
            ? 'text-muted'
            : 'text-foreground'
        }`}
      >
        {day.dayNum}
      </span>
      {day.isGhost && (
        <span className="text-muted text-[8px] font-medium absolute bottom-1">
          {ghostMonthAbbr}
        </span>
      )}
    </motion.button>
  );
};

export const LedgerCalendarLegend = () => (
  <>
    {(['deficit', 'surplus', 'maintenance'] as const).map((kind) => (
      <span key={kind} className="inline-flex items-center gap-1">
        <span
          className={`w-2 h-2 rounded-xs ${DAY_LEDGER_BALANCE_META[kind].dotClass}`}
        />
        {DAY_LEDGER_BALANCE_META[kind].label}
      </span>
    ))}
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-xs bg-surface-highlight/40 border border-dashed border-border" />
      No food
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-xs bg-accent-blue" />
      Selected
    </span>
  </>
);

export const LedgerDayPreviewContent = ({
  dayPanelPreview,
  todayStr,
  showBodyFat,
  pickedSessionBurn,
  previewMeasurements,
  onTargetTolerance,
  units,
}: LedgerDayPreviewContentProps) => (
  <>
    <div className="flex items-start justify-between gap-2 mb-1.5 min-h-[calc(38px*var(--density))]">
      <div className="min-w-0">
        <p className="text-foreground font-bold text-sm truncate">
          {dayPanelPreview ? formatDateLabel(dayPanelPreview.date) : '\u00A0'}
        </p>
        <p className="text-muted text-xs mt-0.5 truncate">
          {dayPanelPreview ? (
            <>
              {dayPanelPreview.stepCount.toLocaleString()}{' '}
              {dayPanelPreview.stepSource === 'calorie_target'
                ? 'est. steps'
                : 'steps'}
              {showBodyFat && pickedSessionBurn > 0
                ? `\u00B7 ~${units.energy.value(pickedSessionBurn)} ${units.energy.unit} sessions`
                : ''}
            </>
          ) : (
            '\u00A0'
          )}
        </p>
      </div>
      <div className="flex items-center gap-1 flex-wrap justify-end shrink-0 max-w-[60%] leading-tight">
        {dayPanelPreview && (
          <>
            {(() => {
              const goalMeta =
                baseGoals[dayPanelPreview.goalAtSnapshot as GoalKey] ?? null;
              if (!goalMeta) return null;
              return (
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold leading-tight ${goalMeta.color} text-primary-foreground`}
                >
                  {goalMeta.label}
                </span>
              );
            })()}
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold leading-tight border ${
                dayPanelPreview.isTrainingDay
                  ? DAY_PILL_CLASS.training
                  : DAY_PILL_CLASS.rest
              }`}
            >
              {dayPanelPreview.isTrainingDay ? 'Training' : 'Rest'}
            </span>
            {dayPanelPreview.customTdeeModifierPercent !== 0 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold leading-tight border text-accent-amber border-accent-amber/20 bg-accent-amber/10 tabular-nums">
                {formatCustomTdeeModifierPercent(
                  dayPanelPreview.customTdeeModifierPercent
                )}
              </span>
            )}
            {dayPanelPreview.date === todayStr && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold leading-tight text-accent-green border border-accent-green/20 bg-accent-green/10">
                <span className="w-1.5 h-1.5 rounded-full bg-accent-green animate-pulse" />
                In progress
              </span>
            )}
          </>
        )}
      </div>
    </div>

    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-2">
      <div className="min-w-0">
        <p className="text-muted text-[11px]">Eaten</p>
        <p className="text-foreground font-bold text-base leading-tight whitespace-nowrap">
          {dayPanelPreview ? units.energy.value(dayPanelPreview.intake) : '0'}
        </p>
      </div>
      <div className="text-center min-w-0">
        {dayPanelPreview ? (
          dayPanelPreview.hasLoggedFood ? (
            <>
              <p
                className={`text-xl font-black leading-none whitespace-nowrap ${
                  (
                    DAY_LEDGER_BALANCE_META[dayPanelPreview.balanceKind!] ??
                    DAY_LEDGER_BALANCE_META.maintenance
                  ).textClass
                }`}
              >
                {formatSignedBalance(dayPanelPreview.deficit, units)}
              </p>
              <p
                className={`text-[10px] font-semibold mt-1 truncate ${
                  (
                    DAY_LEDGER_BALANCE_META[dayPanelPreview.balanceKind!] ??
                    DAY_LEDGER_BALANCE_META.maintenance
                  ).textClass
                }`}
              >
                {
                  (
                    DAY_LEDGER_BALANCE_META[dayPanelPreview.balanceKind!] ??
                    DAY_LEDGER_BALANCE_META.maintenance
                  ).label
                }
                {dayPanelPreview.targetDeviation !== null && (
                  <span
                    className={`whitespace-nowrap ${
                      isDayOnTarget(
                        dayPanelPreview.targetDeviation,
                        onTargetTolerance
                      )
                        ? 'text-accent-green'
                        : 'text-accent-orange'
                    }`}
                  >
                    {' · '}
                    {isDayOnTarget(
                      dayPanelPreview.targetDeviation,
                      onTargetTolerance
                    )
                      ? 'on target'
                      : `${formatSignedBalance(dayPanelPreview.targetDeviation, units)} vs target`}
                  </span>
                )}
              </p>
            </>
          ) : (
            <>
              <p className="text-xl font-black leading-none whitespace-nowrap text-muted">
                —
              </p>
              <p className="text-[10px] font-semibold mt-1 truncate text-muted">
                No food logged
              </p>
            </>
          )
        ) : (
          <>
            <p className="text-xl font-black leading-none whitespace-nowrap text-muted">
              {'\u00A0'}
            </p>
            <p className="text-[10px] font-semibold mt-1 truncate text-muted">
              {'\u00A0'}
            </p>
          </>
        )}
      </div>
      <div className="min-w-0 text-right">
        <p className="text-muted text-[11px]">Burned</p>
        <p className="text-foreground font-bold text-base leading-tight whitespace-nowrap">
          {dayPanelPreview ? units.energy.value(dayPanelPreview.tdee) : '0'}
        </p>
      </div>
    </div>

    {/* Mini composition bar (positive contributions only) */}
    <div className="flex h-2 rounded-full overflow-hidden bg-surface-highlight mt-1.5">
      {dayPanelPreview &&
        (() => {
          const total = dayPanelPreview.barSegments.reduce(
            (sum, segment) => sum + segment.value,
            0
          );
          if (total <= 0) return null;
          return dayPanelPreview.barSegments.map((segment) => (
            <div
              key={segment.key}
              className={segment.colorClass}
              style={{
                width: `${Math.max(2, (segment.value / total) * 100)}%`,
              }}
            />
          ));
        })()}
    </div>

    {/* Measurement / session cards */}
    <div className="grid grid-cols-2 gap-2 mt-1.5">
      <CalendarSummaryTile icon={Scale} label="Weight">
        <p className="text-foreground font-bold text-base leading-tight truncate">
          {dayPanelPreview && previewMeasurements.weight != null
            ? units.bodyWeight.format(previewMeasurements.weight)
            : '\u2014'}
        </p>
      </CalendarSummaryTile>
      {showBodyFat ? (
        <CalendarSummaryTile icon={Percent} label="Body Fat">
          <p className="text-foreground font-bold text-base leading-tight truncate">
            {dayPanelPreview && previewMeasurements.bodyFat != null
              ? `${formatBodyFat(previewMeasurements.bodyFat)} %`
              : '\u2014'}
          </p>
        </CalendarSummaryTile>
      ) : (
        <CalendarSummaryTile icon={Dumbbell} label="Sessions">
          <p className="text-foreground font-bold text-base leading-tight truncate">
            {dayPanelPreview && pickedSessionBurn > 0
              ? `${units.energy.value(pickedSessionBurn)} ${units.energy.unit}`
              : '\u2014'}
          </p>
          <p className="text-muted text-[10px] font-medium leading-tight truncate">
            Cardio{' '}
            {dayPanelPreview
              ? units.energy.value(dayPanelPreview.cardioBurn)
              : '0'}{' '}
            {'\u00B7'} Training{' '}
            {dayPanelPreview
              ? units.energy.value(dayPanelPreview.trainingBurn)
              : '0'}
          </p>
        </CalendarSummaryTile>
      )}
    </div>

    <p
      className={`text-[11px] mt-1 mb-2 truncate ${
        dayPanelPreview && dayPanelPreview.epocCarryInCalories > 0
          ? ''
          : 'invisible'
      }`}
    >
      {dayPanelPreview ? (
        <>
          <span className="text-foreground font-semibold">
            +
            {units.energy.value(dayPanelPreview.epocCarryInCalories, {
              grouping: false,
            })}{' '}
            {units.energy.unit} EPOC
          </span>
          <span className="text-muted"> carried in</span>
        </>
      ) : (
        '\u00A0'
      )}
    </p>

    <div className="flex items-center justify-end gap-0.5 mt-auto pt-1.5 border-t border-border text-accent-blue">
      <span className="text-xs font-semibold">View full ledger</span>
      <ChevronRight size={14} />
    </div>
  </>
);

export const LedgerMonthSummaryContent = ({
  monthNames,
  currentMonth,
  currentYear,
  monthSummary,
  showBodyFat,
  units,
}: LedgerMonthSummaryContentProps) => (
  <>
    <div className="flex items-center justify-between gap-2 mb-2">
      <div className="min-w-0">
        <p className="text-foreground font-bold text-sm truncate">
          Month Summary
        </p>
        <p className="text-muted text-xs truncate">
          {monthNames[currentMonth]} {currentYear}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {monthSummary.judgedDays > 0 && (
          <span
            className={`inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap border ${
              monthSummary.onTargetDays > 0
                ? 'text-accent-green border-accent-green/20 bg-accent-green/10'
                : 'text-muted border-border bg-surface-highlight'
            }`}
          >
            <Target size={11} />
            {monthSummary.onTargetDays} on target
          </span>
        )}
        <span className="inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap text-accent-blue border border-accent-blue/20 bg-accent-blue/10">
          <CalendarCheck size={11} />
          {monthSummary.daysTracked}/{monthSummary.daysInMonth} days
        </span>
      </div>
    </div>

    <div className="grid flex-1">
      <motion.div
        initial={false}
        animate={{
          opacity: monthSummary.daysTracked === 0 ? 1 : 0,
          y: monthSummary.daysTracked === 0 ? 0 : 6,
        }}
        transition={{ duration: 0.16 }}
        aria-hidden={monthSummary.daysTracked !== 0}
        className={`row-start-1 col-start-1 min-h-[calc(110px*var(--density))] flex flex-col items-center justify-center text-center py-2 ${
          monthSummary.daysTracked === 0 ? '' : 'pointer-events-none'
        }`}
      >
        <CalendarX className="text-muted/50" size={36} />
        <p className="text-muted text-xs mt-2 max-w-[240px]">
          No recorded days this month yet. Tap a highlighted day to preview its
          ledger.
        </p>
      </motion.div>

      <motion.div
        initial={false}
        animate={{
          opacity: monthSummary.daysTracked > 0 ? 1 : 0,
          y: monthSummary.daysTracked > 0 ? 0 : -6,
        }}
        transition={{ duration: 0.16 }}
        aria-hidden={monthSummary.daysTracked === 0}
        className={`row-start-1 col-start-1 flex flex-col h-full ${
          monthSummary.daysTracked > 0 ? '' : 'pointer-events-none'
        }`}
      >
        <div className="grid grid-cols-2 gap-1.5 mb-2">
          <CalendarSummaryTile icon={Utensils} label="Avg Energy">
            <p
              className={`font-bold text-sm leading-tight whitespace-nowrap truncate ${
                monthSummary.avgIntake != null
                  ? 'text-foreground'
                  : 'text-muted'
              }`}
            >
              {monthSummary.avgIntake != null
                ? units.energy.value(monthSummary.avgIntake)
                : '—'}
              <span className="text-muted text-[10px] font-medium"> in</span>
            </p>
            <p className="text-foreground font-bold text-sm leading-tight whitespace-nowrap truncate">
              {units.energy.value(monthSummary.avgTdee)}
              <span className="text-muted text-[10px] font-medium"> burn</span>
            </p>
          </CalendarSummaryTile>
          <CalendarSummaryTile icon={TrendingUp} label="Balance">
            <p
              className={`font-bold text-sm leading-tight whitespace-nowrap truncate ${
                monthSummary.avgBalance != null
                  ? DAY_LEDGER_BALANCE_META[
                      getDailyBalanceKind(monthSummary.avgBalance)
                    ].textClass
                  : 'text-muted'
              }`}
            >
              {monthSummary.avgBalance != null
                ? formatSignedBalance(monthSummary.avgBalance, units)
                : '—'}
              <span className="text-muted text-[10px] font-medium"> avg</span>
            </p>
            <p
              className={`font-bold text-sm leading-tight whitespace-nowrap truncate ${
                monthSummary.totalBalance != null
                  ? DAY_LEDGER_BALANCE_META[
                      getDailyBalanceKind(monthSummary.totalBalance)
                    ].textClass
                  : 'text-muted'
              }`}
            >
              {monthSummary.totalBalance != null
                ? formatSignedBalance(monthSummary.totalBalance, units)
                : '—'}
              <span className="text-muted text-[10px] font-medium"> total</span>
            </p>
          </CalendarSummaryTile>
          <CalendarSummaryTile icon={Scale} label="Avg Weight">
            <p className="text-foreground font-bold text-sm leading-tight truncate">
              {monthSummary.avgWeightKg != null
                ? units.bodyWeight.format(monthSummary.avgWeightKg)
                : '\u2014'}
            </p>
            {showBodyFat && (
              <p
                aria-hidden={monthSummary.avgBodyFatPercent == null}
                className={`text-accent-pink font-semibold text-[11px] leading-tight truncate ${
                  monthSummary.avgBodyFatPercent != null ? '' : 'invisible'
                }`}
              >
                {monthSummary.avgBodyFatPercent != null
                  ? `${monthSummary.avgBodyFatPercent}% BF`
                  : '\u00A0'}
              </p>
            )}
          </CalendarSummaryTile>
          <CalendarSummaryTile icon={Footprints} label="Avg Steps">
            <p className="text-foreground font-bold text-sm leading-tight truncate">
              {monthSummary.avgSteps.toLocaleString()}
            </p>
          </CalendarSummaryTile>
        </div>

        <div className="mt-auto pt-1.5 border-t border-border flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between text-[11px] text-muted">
          <div className="flex items-center gap-x-3 whitespace-nowrap">
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-accent-red" />
              {monthSummary.deficitDays} deficit
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-accent-green" />
              {monthSummary.surplusDays} surplus
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-accent-slate" />
              {monthSummary.maintenanceDays} maintenance
            </span>
          </div>
          <span className="font-medium text-foreground/80 whitespace-nowrap sm:ml-auto">
            Est. change {'\u2248'}{' '}
            {monthSummary.estimatedWeightChangeKg === 0
              ? `\u00B10 ${units.bodyWeight.linearUnit}`
              : `${monthSummary.estimatedWeightChangeKg > 0 ? '-' : '+'}${units.bodyWeight.formatAmount(monthSummary.estimatedWeightChangeKg, { digits: 2 })}`}
          </span>
        </div>
      </motion.div>
    </div>
  </>
);
