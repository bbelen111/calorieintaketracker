import React from 'react';
import { motion } from 'framer-motion';
import {
  CalendarCheck,
  ChevronRight,
  HeartPulse,
  Percent,
  Scale,
  TrendingUp,
} from 'lucide-react';
import { CalendarSummaryTile } from './CalendarSummaryTile';
import {
  formatDateLabel,
  formatSignedDelta,
} from '../../../../utils/measurements/weight';
import { formatBodyFat } from '../../../../utils/measurements/bodyFat';
import {
  describeRestingHrMethod,
  formatSignedBpm,
} from '../../../../utils/formatting/heartRate';
import { getTodayDateKey } from '../../../../utils/data/dateKeys';
import { METRIC_UNITS } from '../../../../utils/units/unitFormatter';
import type { getPreviousEntryDelta } from '../../../../utils/measurements/weight.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type {
  CalendarBaseCell,
  CalendarCellProps,
  CalendarMonthProps,
  MeasurementEntry,
  MeasurementMetric,
  MonthNavigationProps,
} from './calendarTypes.ts';

interface MeasurementMeta {
  title: string;
  singular: string;
  emptyLabel: string;
  emptyListMessage: string;
  valueField: 'weight' | 'bodyFat' | 'restingHr';
}

type DotTone = 'logged' | 'manual' | 'device' | 'estimated' | 'daily';
type PreviousDelta = ReturnType<typeof getPreviousEntryDelta>;

export type MeasurementCell = ReturnType<
  typeof enrichMeasurementCalendarCells
>[number];

interface MeasurementMonthSummaryContentProps
  extends CalendarMonthProps, MonthNavigationProps {
  metric?: MeasurementMetric;
  monthStats: ReturnType<typeof computeMeasurementMonthStats>;
  units?: UnitFormatter;
}

interface MeasurementDayPreviewContentProps {
  metric?: MeasurementMetric;
  dateKey: string | null;
  entry: MeasurementEntry | null;
  previousDelta: PreviousDelta;
  units?: UnitFormatter;
}

interface MeasurementListRowContentProps {
  metric?: MeasurementMetric;
  entry: MeasurementEntry;
  previousDelta: PreviousDelta;
  units?: UnitFormatter;
}

const MEASUREMENT_META: Record<MeasurementMetric, MeasurementMeta> = {
  weight: {
    title: 'Weight',
    singular: 'weight entry',
    emptyLabel: 'No weight entry logged',
    emptyListMessage: 'No weight entries yet.',
    valueField: 'weight',
  },
  bodyFat: {
    title: 'Body Fat',
    singular: 'body fat entry',
    emptyLabel: 'No body fat entry logged',
    emptyListMessage: 'No body fat readings yet.',
    valueField: 'bodyFat',
  },
  heartRate: {
    title: 'Heart Rate',
    singular: 'resting reading',
    emptyLabel: 'No heart-rate reading logged',
    emptyListMessage: 'No heart-rate readings yet.',
    valueField: 'restingHr',
  },
};

export const getMeasurementMeta = (metric: MeasurementMetric) =>
  MEASUREMENT_META[metric] ?? MEASUREMENT_META.weight;

export const resolveHrDotTone = (
  entry: MeasurementEntry | null | undefined
): DotTone | null => {
  if (!entry) return null;
  if (entry.restingHrMethod === 'manual') return 'manual';
  if (entry.restingHrMethod === 'device') return 'device';
  if (entry.restingHrMethod === 'estimated') return 'estimated';
  return 'daily';
};

const DOT_TONE_CLASSES: Record<DotTone, string> = {
  logged: 'bg-accent-blue',
  manual: 'bg-accent-blue',
  device: 'bg-accent-green',
  estimated: 'bg-accent-yellow',
  daily: 'bg-muted',
};

const HR_BADGE_CLASSES: Partial<Record<DotTone, string>> = {
  manual: 'bg-accent-blue/15 text-accent-blue',
  device: 'bg-accent-green/15 text-accent-green',
  estimated: 'bg-accent-yellow/15 text-accent-yellow',
  daily: 'bg-surface-highlight text-muted',
};

export const computeMeasurementMonthStats = (
  entries: MeasurementEntry[] = [],
  {
    metric = 'weight',
    year,
    month,
    todayStr = getTodayDateKey(),
  }: {
    metric?: MeasurementMetric;
    year: number;
    month: number;
    todayStr?: string;
  }
) => {
  const ym = `${year}-${String(month + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const todayYm = typeof todayStr === 'string' ? todayStr.slice(0, 7) : '';
  const elapsedDays =
    ym === todayYm
      ? Math.min(Number(todayStr.slice(8, 10)), daysInMonth)
      : daysInMonth;

  const valueField = getMeasurementMeta(metric).valueField;
  const monthEntries = Array.isArray(entries)
    ? entries.filter((entry) => entry?.date?.startsWith(ym))
    : [];
  const values = monthEntries
    .map((entry) => Number(entry?.[valueField]))
    .filter((value) => Number.isFinite(value));

  const avg = values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null;

  return {
    count: monthEntries.length,
    elapsedDays,
    avg,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
  };
};

export const formatMeasurementValue = (
  metric: MeasurementMetric,
  value: unknown,
  units?: UnitFormatter
) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '—';
  const resolvedUnits = units ?? METRIC_UNITS;
  if (metric === 'weight') {
    return resolvedUnits.bodyWeight.format(numeric);
  }
  if (metric === 'bodyFat') {
    return `${formatBodyFat(numeric)}%`;
  }
  return `${Math.round(numeric)} bpm`;
};

const formatMeasurementCompact = (
  metric: MeasurementMetric,
  value: unknown,
  units?: UnitFormatter
) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '—';
  const resolvedUnits = units ?? METRIC_UNITS;
  if (metric === 'weight') {
    return resolvedUnits.bodyWeight.formatTick(numeric);
  }
  if (metric === 'bodyFat') {
    return formatBodyFat(numeric);
  }
  return `${Math.round(numeric)}`;
};

const formatMeasurementDelta = (
  metric: MeasurementMetric,
  delta: number,
  units?: UnitFormatter
) => {
  if (!Number.isFinite(Number(delta))) return '';
  const resolvedUnits = units ?? METRIC_UNITS;
  if (metric === 'weight') {
    return resolvedUnits.bodyWeight.formatDelta(delta);
  }
  if (metric === 'bodyFat') {
    return formatSignedDelta(delta, '%', '');
  }
  return formatSignedBpm(delta);
};

export const enrichMeasurementCalendarCells = (
  baseCells: CalendarBaseCell[],
  {
    metric = 'weight',
    entryMap = new Map(),
  }: { metric?: MeasurementMetric; entryMap?: Map<string, MeasurementEntry> }
) =>
  baseCells.map((cell) => {
    const entry =
      !cell.isGhost && !cell.isFuture
        ? (entryMap.get(cell.date) ?? null)
        : null;
    const dotTone = entry
      ? metric === 'heartRate'
        ? resolveHrDotTone(entry)
        : 'logged'
      : null;

    return {
      ...cell,
      entry,
      hasEntry: Boolean(entry),
      dotTone,
      isSelectable: !cell.isGhost && !cell.isFuture,
    };
  });

const getMeasurementCellClass = (
  day: MeasurementCell,
  { isSelected, isToday }: { isSelected: boolean; isToday: boolean }
) => {
  if (day.isGhost) {
    return 'bg-surface/30 border-border/30 cursor-default';
  }
  if (day.isFuture) {
    return 'bg-surface-highlight/40 border-border/40 cursor-default';
  }
  if (isSelected) {
    return 'bg-accent-blue border-accent-blue/70 ring-2 ring-accent-blue/40 shadow-lg cursor-pointer';
  }
  if (isToday) {
    return `${day.hasEntry ? 'bg-accent-blue/10' : 'bg-surface-highlight/80'} border-accent-blue cursor-pointer`;
  }
  if (day.hasEntry) {
    return 'bg-accent-blue/10 border-accent-blue/35 md:hover:border-accent-blue/70 cursor-pointer';
  }
  return 'bg-surface-highlight/80 border-border md:hover:border-accent-blue/50 cursor-pointer';
};

export const MeasurementCalendarCell = ({
  day,
  monthNames,
  todayStr,
  isSelected,
  isFocused,
  onSelectCell,
  onFocusCell,
}: CalendarCellProps<MeasurementCell> & { todayStr: string }) => {
  const isDisabled = !day.isSelectable;
  const isToday = !day.isGhost && day.date === todayStr;
  const ghostMonthAbbr = day.isGhost
    ? monthNames[new Date(`${day.date}T00:00:00Z`).getUTCMonth()].slice(0, 3)
    : '';
  const dotClass = day.dotTone
    ? (DOT_TONE_CLASSES[day.dotTone] ?? DOT_TONE_CLASSES.logged)
    : '';

  return (
    <motion.button
      type="button"
      onClick={() => !isDisabled && onSelectCell(day.date)}
      onMouseEnter={() => !isDisabled && onFocusCell(day.date)}
      whileHover={!isDisabled ? { scale: 1.05 } : {}}
      whileTap={!isDisabled ? { scale: 0.98 } : {}}
      transition={{ duration: 0.15 }}
      disabled={isDisabled}
      data-measurement-date={day.date}
      aria-label={`${day.date}${day.hasEntry ? ' (logged)' : ''}`}
      aria-pressed={isSelected}
      aria-disabled={isDisabled}
      className={`aspect-square rounded-lg border-2 flex flex-col items-center justify-center relative text-xs font-bold transition-colors focus-ring ${getMeasurementCellClass(
        day,
        { isSelected, isToday }
      )} ${isFocused && !isSelected && !isDisabled ? 'ring-2 ring-border' : ''}`}
    >
      {day.hasEntry && !day.isGhost && !day.isFuture && (
        <span
          aria-hidden="true"
          className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
            isSelected ? 'bg-primary-foreground' : dotClass
          }`}
        />
      )}
      <span
        className={`text-sm font-bold leading-none ${
          day.isGhost
            ? 'text-muted'
            : day.isFuture
              ? 'text-muted/40'
              : isSelected
                ? 'text-primary-foreground'
                : isToday
                  ? 'text-accent-blue'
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

export const MeasurementCalendarLegend = ({
  metric = 'weight',
}: {
  metric?: MeasurementMetric;
}) => (
  <>
    {metric === 'heartRate' ? (
      <>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-accent-blue" />
          Manual
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-accent-green" />
          Watch
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-accent-yellow" />
          Estimated
        </span>
      </>
    ) : (
      <span className="inline-flex items-center gap-1">
        <span className="w-2 h-2 rounded-full bg-accent-blue" />
        Logged
      </span>
    )}
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-xs bg-accent-blue ring-1 ring-accent-blue/60" />
      Selected
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-xs bg-surface-highlight/80 border border-border" />
      Empty
    </span>
  </>
);

export const MeasurementMonthSummaryContent = ({
  metric = 'weight',
  monthNames,
  currentMonth,
  currentYear,
  monthStats,
  nearestMonths,
  units,
  onJumpToMonth,
  onOpenMonthList,
}: MeasurementMonthSummaryContentProps) => {
  const MetricIcon =
    metric === 'bodyFat'
      ? Percent
      : metric === 'heartRate'
        ? HeartPulse
        : Scale;
  const currentMonthName = monthNames[currentMonth] ?? '';

  if (monthStats.count === 0) {
    return (
      <div className="h-full min-h-0 flex flex-col justify-between gap-1.5">
        <div className="min-w-0">
          <p className="text-xs font-bold text-foreground truncate">
            No entries in {currentMonthName} {currentYear}
          </p>
          <p className="text-xs text-muted mt-0.5 line-clamp-2">
            Jump to a populated month or tap any day above to log one.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {nearestMonths?.prev && (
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
          {nearestMonths?.next && (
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
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 flex flex-col justify-between gap-1.5">
      <div className="grid grid-cols-3 gap-2">
        <CalendarSummaryTile icon={CalendarCheck} label="Logged">
          <p className="text-foreground font-bold text-sm tabular">
            {monthStats.count}/{monthStats.elapsedDays} d
          </p>
        </CalendarSummaryTile>
        <CalendarSummaryTile icon={MetricIcon} label="Avg">
          <p className="text-foreground font-bold text-sm tabular truncate">
            {monthStats.avg != null
              ? formatMeasurementValue(metric, monthStats.avg, units)
              : '—'}
          </p>
        </CalendarSummaryTile>
        <CalendarSummaryTile icon={TrendingUp} label="Range">
          <p className="text-foreground font-bold text-sm tabular truncate">
            {monthStats.min != null && monthStats.max != null
              ? `${formatMeasurementCompact(metric, monthStats.min, units)}–${formatMeasurementCompact(metric, monthStats.max, units)}`
              : '—'}
          </p>
        </CalendarSummaryTile>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted">Tap any day to preview</span>
        {typeof onOpenMonthList === 'function' && (
          <button
            type="button"
            onClick={onOpenMonthList}
            className="font-semibold text-accent-blue md:hover:underline focus-ring rounded-xs"
          >
            View {monthStats.count} in List →
          </button>
        )}
      </div>
    </div>
  );
};

export const MeasurementDayPreviewContent = ({
  metric = 'weight',
  dateKey,
  entry,
  previousDelta,
  units,
}: MeasurementDayPreviewContentProps) => {
  const meta = getMeasurementMeta(metric);
  const valueField = meta.valueField;
  const rawValue = entry?.[valueField];
  const hasPrimaryValue = Number.isFinite(Number(rawValue));
  const isManualHr =
    metric !== 'heartRate' || entry?.restingHrMethod === 'manual';
  const hrMethodLabel =
    metric === 'heartRate'
      ? (describeRestingHrMethod(entry?.restingHrMethod) ?? 'daily HR')
      : null;
  const hrTone = metric === 'heartRate' ? resolveHrDotTone(entry) : null;

  const actionText = entry
    ? isManualHr
      ? 'Tap to edit entry'
      : 'Tap to override reading'
    : 'Tap to log entry';

  return (
    <div className="h-full min-h-0 flex flex-col justify-between gap-1.5">
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <p className="text-foreground font-bold text-sm truncate">
            {dateKey
              ? formatDateLabel(dateKey, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })
              : '\u00A0'}
          </p>
          {entry ? (
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className="text-foreground text-lg font-bold leading-none tabular">
                {hasPrimaryValue
                  ? formatMeasurementValue(metric, rawValue, units)
                  : 'Daily HR only'}
              </span>
              {metric === 'heartRate' ? (
                <>
                  {hrMethodLabel && (
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold capitalize ${
                        HR_BADGE_CLASSES[hrTone!] ?? HR_BADGE_CLASSES.daily
                      }`}
                    >
                      {hrMethodLabel}
                    </span>
                  )}
                  {(entry.avgHr != null || entry.maxHr != null) && (
                    <span className="text-xs text-muted tabular">
                      {entry.avgHr != null ? `Avg ${entry.avgHr}` : ''}
                      {entry.avgHr != null && entry.maxHr != null ? ' · ' : ''}
                      {entry.maxHr != null ? `Max ${entry.maxHr}` : ''}
                    </span>
                  )}
                </>
              ) : previousDelta ? (
                <span className="text-xs text-muted tabular truncate">
                  {formatMeasurementDelta(metric, previousDelta.delta, units)}{' '}
                  vs prev
                </span>
              ) : (
                <span className="text-xs text-muted">First logged</span>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted mt-1 truncate">
              {meta.emptyLabel}
            </p>
          )}
        </div>
        <ChevronRight
          size={16}
          aria-hidden="true"
          className="text-muted shrink-0 mt-0.5"
        />
      </div>

      <div className="flex items-center justify-between pt-1.5 border-t border-border/50 text-xs text-muted shrink-0">
        <span className="truncate">{actionText}</span>
      </div>
    </div>
  );
};

export const MeasurementListRowContent = ({
  metric = 'weight',
  entry,
  previousDelta,
  units,
}: MeasurementListRowContentProps) => {
  const valueField = getMeasurementMeta(metric).valueField;
  const rawValue = entry?.[valueField];
  const hasPrimaryValue = Number.isFinite(Number(rawValue));
  const isManualHr =
    metric !== 'heartRate' || entry?.restingHrMethod === 'manual';
  const hrMethodLabel =
    metric === 'heartRate'
      ? (describeRestingHrMethod(entry?.restingHrMethod) ?? 'daily HR')
      : null;
  const hrTone = metric === 'heartRate' ? resolveHrDotTone(entry) : null;

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-foreground truncate">
          {formatDateLabel(entry.date, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          })}
        </p>
        <div className="mt-0.5 flex items-center flex-wrap gap-1.5">
          {metric === 'heartRate' ? (
            <>
              {hrMethodLabel && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[11px] font-semibold capitalize ${
                    HR_BADGE_CLASSES[hrTone!] ?? HR_BADGE_CLASSES.daily
                  }`}
                >
                  {hrMethodLabel}
                </span>
              )}
              {(entry.avgHr != null || entry.maxHr != null) && (
                <span className="text-xs text-muted tabular">
                  {entry.avgHr != null ? `Avg ${entry.avgHr}` : ''}
                  {entry.avgHr != null && entry.maxHr != null ? ' · ' : ''}
                  {entry.maxHr != null ? `Max ${entry.maxHr}` : ''}
                </span>
              )}
            </>
          ) : previousDelta ? (
            <span className="text-xs text-muted tabular">
              {formatMeasurementDelta(metric, previousDelta.delta, units)} vs
              prev
            </span>
          ) : (
            <span className="text-xs text-muted">First logged</span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div className="text-right">
          <p className="text-sm font-bold text-foreground tabular">
            {hasPrimaryValue
              ? formatMeasurementValue(metric, rawValue, units)
              : 'Daily HR'}
          </p>
          {metric === 'heartRate' && !isManualHr && (
            <p className="text-[11px] text-accent-blue font-medium">Override</p>
          )}
        </div>
        <ChevronRight size={15} aria-hidden="true" className="text-muted" />
      </div>
    </div>
  );
};
