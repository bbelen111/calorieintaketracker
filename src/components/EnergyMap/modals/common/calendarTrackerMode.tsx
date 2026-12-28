import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Beef,
  CalendarCheck,
  CalendarX,
  ChartColumnBig,
  ChevronRight,
  Cookie,
  Droplet,
  Flame,
  Target,
  Utensils,
} from 'lucide-react';
import { HeroProgressOutline } from '../../common/HeroProgressOutline.tsx';
import { CalendarSummaryTile } from './CalendarSummaryTile.tsx';
import { toDateKeyUtc } from '../../../../utils/data/dateKeys.ts';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import {
  INTAKE_TARGET_STATUS,
  formatIntakeRange,
  getDayIntakeProgress,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import type { LucideIcon } from 'lucide-react';
import type {
  MonthSummary,
  buildCalendarDayTargetVerdict,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type { NutritionData } from '../../../../types/food.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type { DailySnapshots } from '../../../../types/snapshots.ts';
import type {
  CalendarBaseCell,
  CalendarCellProps,
  CalendarMonthProps,
} from './calendarTypes.ts';

export type TrackerCell = ReturnType<typeof enrichTrackerCalendarCells>[number];

interface TrackerCellsInput {
  nutritionData?: NutritionData;
  dailySnapshots?: DailySnapshots;
  liveTargetCalories?: number;
  todayStr: DateKey;
}

interface TrackerCellState {
  isSelected: boolean;
  isFocused: boolean;
  isGhost: boolean;
  isFuture: boolean;
  hasEntries: boolean;
  hasProgress: boolean;
}

interface TrackerDayPreviewContentProps {
  dayPanelDate: string | null;
  todayStr: string;
  hasDayData: boolean;
  dayEntryCount: number;
  dayMacros: ReturnType<typeof getMacrosForDate>;
  dayTargetVerdict: ReturnType<typeof buildCalendarDayTargetVerdict>;
  units: UnitFormatter;
}

interface TrackerMonthSummaryContentProps extends CalendarMonthProps {
  monthTargetSummary: MonthSummary;
  monthlyInsights: ReturnType<typeof computeTrackerMonthInsights>;
  units: UnitFormatter;
}

const CALENDAR_RIM_STROKE_PX = 2;
const CALENDAR_RIM_RADIUS_PX = 5.75; // concentric inside `rounded-lg` (6.75px at 13.5px root) with border-0

const DAY_INTAKE_TONE = {
  [INTAKE_TARGET_STATUS.UNDER]: 'text-accent-emerald',
  [INTAKE_TARGET_STATUS.ON_TARGET]: 'text-accent-green',
  [INTAKE_TARGET_STATUS.OVER]: 'text-accent-red',
};

// Count-up number for tile values. Module-scope so the RAF tween survives
// parent re-renders and plays smoothly across date switches.
function AnimatedNumber({
  value,
  duration = 500,
}: {
  value: number;
  duration?: number;
}) {
  const [displayValue, setDisplayValue] = useState(value);
  const currentValueRef = useRef(value);
  const startValueRef = useRef(value);

  useEffect(() => {
    if (value === currentValueRef.current) return undefined;
    startValueRef.current = currentValueRef.current;
    const startTime = window.performance.now();
    let frame = 0;

    const animate = (now: number) => {
      const elapsed = now - startTime;
      if (elapsed >= duration) {
        currentValueRef.current = value;
        setDisplayValue(value);
        return;
      }
      const progress = Math.min(elapsed / duration, 1);
      const newValue = Math.round(
        startValueRef.current + (value - startValueRef.current) * progress
      );
      currentValueRef.current = newValue;
      setDisplayValue(newValue);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return <span>{displayValue}</span>;
}

export const getMacrosForDate = (
  date: DateKey,
  nutritionData: NutritionData
) => {
  const dateData = nutritionData[date] || {};
  const allEntries = Object.values(dateData).flat();
  if (allEntries.length === 0) {
    return { calories: 0, protein: 0, carbs: 0, fats: 0 };
  }

  return allEntries.reduce(
    (acc, entry) => ({
      calories: acc.calories + (entry.calories || 0),
      protein: acc.protein + (entry.protein || 0),
      carbs: acc.carbs + (entry.carbs || 0),
      fats: acc.fats + (entry.fats || 0),
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 }
  );
};

export const enrichTrackerCalendarCells = (
  baseCells: CalendarBaseCell[],
  {
    nutritionData = {},
    dailySnapshots = {},
    liveTargetCalories,
    todayStr,
  }: TrackerCellsInput
) =>
  baseCells.map((cell) => {
    if (cell.isGhost) {
      return {
        ...cell,
        kind: 'tracker' as const,
        hasEntries: false,
        progress: null,
        isSelectable: false,
      };
    }

    const dateData = nutritionData[cell.date] || {};
    const hasEntries = Object.values(dateData).some(
      (entries) => Array.isArray(entries) && entries.length > 0
    );
    const progress = cell.isFuture
      ? null
      : getDayIntakeProgress({
          dateKey: cell.date,
          todayKey: todayStr,
          intake: getMacrosForDate(cell.date, nutritionData).calories,
          snapshot: dailySnapshots[cell.date],
          liveTargetCalories,
        });

    return {
      ...cell,
      kind: 'tracker' as const,
      hasEntries,
      progress,
      isSelectable: !cell.isFuture,
    };
  });

/**
 * A month's average food, over its finished days with food. Today is still
 * being eaten, so it joins once it is over; `hasFoodToday` only tells an empty
 * month apart from one whose first logged day is today.
 */
export const computeTrackerMonthInsights = (
  currentYear: number,
  currentMonth: number,
  nutritionData: NutritionData,
  todayStr: DateKey
) => {
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();

  let totalCalories = 0;
  let totalProtein = 0;
  let totalCarbs = 0;
  let totalFats = 0;
  let daysWithData = 0;
  let hasFoodToday = false;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(Date.UTC(currentYear, currentMonth, day));
    const dateStr = toDateKeyUtc(date);
    const dateData = nutritionData[dateStr] || {};
    const allEntries = Object.values(dateData).flat();

    if (dateStr === todayStr) {
      hasFoodToday = allEntries.length > 0;
    }
    if (dateStr < todayStr && allEntries.length > 0) {
      daysWithData += 1;
      const dayMacros = allEntries.reduce(
        (acc, entry) => ({
          calories: acc.calories + (entry.calories || 0),
          protein: acc.protein + (entry.protein || 0),
          carbs: acc.carbs + (entry.carbs || 0),
          fats: acc.fats + (entry.fats || 0),
        }),
        { calories: 0, protein: 0, carbs: 0, fats: 0 }
      );
      totalCalories += dayMacros.calories;
      totalProtein += dayMacros.protein;
      totalCarbs += dayMacros.carbs;
      totalFats += dayMacros.fats;
    }
  }

  if (daysWithData === 0) {
    return {
      avgCalories: 0,
      avgProtein: 0,
      avgCarbs: 0,
      avgFats: 0,
      daysWithData: 0,
      daysInMonth,
      hasFoodToday,
    };
  }

  return {
    avgCalories: Math.round(totalCalories / daysWithData),
    avgProtein: Math.round(totalProtein / daysWithData),
    avgCarbs: Math.round(totalCarbs / daysWithData),
    avgFats: Math.round(totalFats / daysWithData),
    daysWithData,
    daysInMonth,
    hasFoodToday,
  };
};

export const TrackerHeaderActions = ({
  onOpenStats,
  icon: Icon = ChartColumnBig,
}: {
  onOpenStats?: () => void;
  icon?: LucideIcon;
}) => (
  <motion.button
    type="button"
    onClick={() => onOpenStats?.()}
    whileHover={{ scale: 1.02 }}
    whileTap={{ scale: 0.98 }}
    className="px-3 py-2 bg-surface-highlight md:hover:bg-surface-highlight/80 text-foreground rounded-xl font-semibold transition-colors flex items-center justify-center gap-1.5 text-sm border border-border/60 focus-ring"
  >
    <Icon size={16} className="text-accent-blue" aria-hidden="true" />
    Stats
  </motion.button>
);

const getTrackerCellClass = ({
  isSelected,
  isFocused,
  isGhost,
  isFuture,
  hasEntries,
  hasProgress,
}: TrackerCellState) => {
  if (isGhost) {
    return 'border-2 bg-surface/30 border-border/25 cursor-default';
  }
  if (isFuture) {
    return 'border-2 bg-surface-highlight/30 border-border/55 cursor-default';
  }
  if (isSelected) {
    return hasProgress
      ? 'border-0 bg-accent-blue shadow-lg'
      : 'border-2 bg-accent-blue border-accent-blue/70 ring-2 ring-accent-blue/40 shadow-lg';
  }
  if (isFocused) {
    return hasProgress
      ? 'border-0 bg-surface-highlight ring-2 ring-border md:hover:bg-surface'
      : 'border-2 bg-surface-highlight border-accent-blue ring-2 ring-border md:hover:bg-surface';
  }
  if (hasProgress) {
    return 'border-0 bg-surface-highlight md:hover:bg-surface';
  }
  if (hasEntries) {
    return 'border-2 bg-surface-highlight border-border md:hover:bg-surface';
  }
  return 'border-2 bg-surface-highlight/80 border-border md:hover:bg-surface-highlight';
};

export const TrackerCalendarCell = ({
  day,
  monthNames,
  todayStr,
  isSelected,
  isFocused,
  onSelectCell,
  onFocusCell,
}: CalendarCellProps<TrackerCell> & { todayStr: string }) => {
  const hasData = Boolean(day.hasEntries);
  const isGhost = day.isGhost;
  const isFuture = Boolean(day.isFuture);
  const isDisabled = !day.isSelectable;
  const isToday = day.date === todayStr;
  const hasProgress = !isGhost && !isFuture && day.progress != null;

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
      data-date={!isGhost ? day.date : undefined}
      className={`aspect-square rounded-lg flex flex-col items-center justify-center text-xs font-bold transition-colors relative ${getTrackerCellClass(
        {
          isSelected,
          isFocused,
          isGhost,
          isFuture,
          hasEntries: hasData,
          hasProgress,
        }
      )}`}
      aria-label={
        isGhost
          ? `${dateLabel} (outside current month)`
          : isFuture
            ? `${dateLabel} (future date, unavailable)`
            : `Preview ${dateLabel}${hasData ? ' (has entries)' : ''}`
      }
      aria-pressed={isSelected}
      aria-disabled={isDisabled}
    >
      {hasProgress && (
        <HeroProgressOutline
          progress={day.progress}
          radius={CALENDAR_RIM_RADIUS_PX}
          strokeWidth={CALENDAR_RIM_STROKE_PX}
          colorVar={isSelected ? '--accent-blue-light' : '--accent-blue'}
        />
      )}
      {hasData && !isGhost && !isFuture && (
        <span
          className={`absolute ${
            hasProgress ? 'top-1.5 right-1.5' : 'top-1 right-1'
          } w-1.5 h-1.5 rounded-full ${
            isSelected ? 'bg-primary-foreground' : 'bg-accent-blue'
          }`}
        />
      )}
      <span
        className={`text-sm font-bold ${
          isGhost
            ? 'text-muted/45'
            : isFuture
              ? 'text-muted/75'
              : isSelected
                ? 'text-primary-foreground'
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

export const TrackerCalendarLegend = () => (
  <>
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-full bg-accent-blue" />
      Has entries
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-xs bg-accent-slate" />
      No entries
    </span>
    <span className="inline-flex items-center gap-1">
      <span className="w-2 h-2 rounded-xs bg-accent-blue" />
      Selected
    </span>
  </>
);

export const TrackerDayPreviewContent = ({
  dayPanelDate,
  todayStr,
  hasDayData,
  dayEntryCount,
  dayMacros,
  dayTargetVerdict,
  units,
}: TrackerDayPreviewContentProps) => (
  <>
    {/* Header row: date + pill chips */}
    <div className="flex items-start justify-between gap-2 mb-2">
      <p className="text-foreground font-bold text-sm min-w-0 truncate">
        {dayPanelDate
          ? formatDateLabel(dayPanelDate, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : '\u00A0'}
      </p>
      <div className="flex items-center gap-1.5 flex-nowrap justify-end shrink-0">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap border ${
            hasDayData
              ? 'text-accent-blue border-accent-blue/20 bg-accent-blue/10'
              : 'text-muted border-border bg-surface'
          }`}
        >
          <Utensils size={11} />
          {hasDayData
            ? `${dayEntryCount} ${dayEntryCount === 1 ? 'entry' : 'entries'}`
            : 'No entries'}
        </span>
        {dayPanelDate === todayStr && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap text-accent-green border border-accent-green/20 bg-accent-green/10">
            <span className="w-1.5 h-1.5 rounded-full bg-accent-green animate-pulse" />
            In progress
          </span>
        )}
      </div>
    </div>

    {/* Filled vs empty day branch, stacked so surface height stays constant */}
    <div className="grid flex-1 mb-2">
      <motion.div
        initial={false}
        animate={{
          opacity: hasDayData ? 0 : 1,
          y: hasDayData ? -6 : 0,
        }}
        transition={{ duration: 0.16 }}
        aria-hidden={hasDayData}
        className={`row-start-1 col-start-1 min-h-[calc(88px*var(--density))] flex flex-col items-center justify-center text-center py-3 ${
          hasDayData ? 'pointer-events-none' : ''
        }`}
      >
        <Utensils className="text-muted/50" size={28} />
        <p className="text-muted text-xs mt-2 max-w-[220px]">
          No food logged for this day yet.
        </p>
      </motion.div>

      <motion.div
        initial={false}
        animate={{
          opacity: hasDayData ? 1 : 0,
          y: hasDayData ? 0 : 6,
        }}
        transition={{ duration: 0.16 }}
        aria-hidden={!hasDayData}
        className={`row-start-1 col-start-1 ${
          hasDayData ? '' : 'pointer-events-none'
        }`}
      >
        {/* Target range + intake verdict. Always occupies one line so
            switching between judged and unjudged days never shifts height. */}
        <p
          aria-hidden={!dayTargetVerdict}
          className={`flex items-center gap-1 text-[11px] mb-2 truncate ${
            dayTargetVerdict ? '' : 'invisible'
          }`}
        >
          {dayTargetVerdict ? (
            <>
              <Target size={12} className="shrink-0 text-muted" />
              <span className="text-muted truncate">
                Target {formatIntakeRange(dayTargetVerdict.range, units)}{' '}
                {units.energy.unit}
              </span>
              <span
                className={`font-semibold whitespace-nowrap shrink-0 ${
                  DAY_INTAKE_TONE[dayTargetVerdict.status]
                }`}
              >
                {' · '}
                {dayTargetVerdict.status === INTAKE_TARGET_STATUS.ON_TARGET
                  ? 'on target'
                  : `${units.energy.value(
                      dayTargetVerdict.distanceFromRange
                    )} ${
                      dayTargetVerdict.status === INTAKE_TARGET_STATUS.OVER
                        ? 'over'
                        : 'under'
                    }`}
              </span>
            </>
          ) : (
            '\u00A0'
          )}
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          <CalendarSummaryTile icon={Flame} label={units.energy.noun}>
            <p
              className={`${
                dayTargetVerdict
                  ? DAY_INTAKE_TONE[dayTargetVerdict.status]
                  : 'text-accent-emerald'
              } font-bold text-sm leading-tight whitespace-nowrap truncate`}
            >
              <AnimatedNumber
                value={Math.round(
                  units.energy.toNumber(dayMacros.calories) ?? 0
                )}
              />
              <span className="text-muted text-[10px] font-medium">
                {' '}
                {units.energy.unit}
              </span>
            </p>
          </CalendarSummaryTile>
          <CalendarSummaryTile icon={Beef} label="Protein">
            <p className="text-accent-red font-bold text-sm leading-tight whitespace-nowrap truncate">
              <AnimatedNumber value={Math.round(dayMacros.protein)} />
              <span className="text-muted text-[10px] font-medium"> g</span>
            </p>
          </CalendarSummaryTile>
          <CalendarSummaryTile icon={Cookie} label="Carbs">
            <p className="text-accent-teal font-bold text-sm leading-tight whitespace-nowrap truncate">
              <AnimatedNumber value={Math.round(dayMacros.carbs)} />
              <span className="text-muted text-[10px] font-medium"> g</span>
            </p>
          </CalendarSummaryTile>
          <CalendarSummaryTile icon={Droplet} label="Fats">
            <p className="text-accent-yellow font-bold text-sm leading-tight whitespace-nowrap truncate">
              <AnimatedNumber value={Math.round(dayMacros.fats)} />
              <span className="text-muted text-[10px] font-medium"> g</span>
            </p>
          </CalendarSummaryTile>
        </div>
      </motion.div>
    </div>

    {/* Whole-card tap-target footer */}
    <div className="flex items-center justify-end gap-0.5 mt-auto pt-1.5 border-t border-border text-accent-blue">
      <span className="text-xs font-semibold">Tap to select this day</span>
      <ChevronRight size={14} />
    </div>
  </>
);

export const TrackerMonthSummaryContent = ({
  monthNames,
  currentMonth,
  currentYear,
  monthTargetSummary,
  monthlyInsights,
  units,
}: TrackerMonthSummaryContentProps) => (
  <>
    {/* Header row: title + target & days-tracked pills */}
    <div className="flex items-center justify-between gap-2 mb-2">
      <div className="min-w-0">
        <p className="text-foreground font-bold text-sm truncate">
          Monthly Averages
        </p>
        <p className="text-muted text-xs mt-0.5 truncate">
          {monthNames[currentMonth]} {currentYear}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {monthTargetSummary.judgedDays > 0 && (
          <span
            className={`inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap border ${
              monthTargetSummary.onTargetDays > 0
                ? 'text-accent-green border-accent-green/20 bg-accent-green/10'
                : 'text-muted border-border bg-surface-highlight'
            }`}
          >
            <Target size={11} />
            {monthTargetSummary.onTargetDays} on target
          </span>
        )}
        <span className="inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap text-accent-blue border border-accent-blue/20 bg-accent-blue/10">
          <CalendarCheck size={11} />
          <motion.span
            key={monthlyInsights.daysWithData}
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="inline-flex items-center"
          >
            {monthlyInsights.daysWithData}/{monthlyInsights.daysInMonth} days
          </motion.span>
        </span>
      </div>
    </div>

    {/* Empty vs filled month branch */}
    <div className="grid flex-1">
      <motion.div
        initial={false}
        animate={{
          opacity: monthlyInsights.daysWithData === 0 ? 1 : 0,
          y: monthlyInsights.daysWithData === 0 ? 0 : 6,
        }}
        transition={{ duration: 0.16 }}
        aria-hidden={monthlyInsights.daysWithData !== 0}
        className={`row-start-1 col-start-1 min-h-[calc(110px*var(--density))] flex flex-col items-center justify-center text-center py-2 ${
          monthlyInsights.daysWithData === 0 ? '' : 'pointer-events-none'
        }`}
      >
        <CalendarX className="text-muted/50" size={36} />
        <p className="text-muted text-xs mt-2 max-w-[240px]">
          {monthlyInsights.hasFoodToday
            ? 'Averages start once today is over. Tap a highlighted day to preview it.'
            : 'No logged food this month yet. Tap a highlighted day to preview it.'}
        </p>
      </motion.div>

      <motion.div
        initial={false}
        animate={{
          opacity: monthlyInsights.daysWithData > 0 ? 1 : 0,
          y: monthlyInsights.daysWithData > 0 ? 0 : -6,
        }}
        transition={{ duration: 0.16 }}
        aria-hidden={monthlyInsights.daysWithData === 0}
        className={`row-start-1 col-start-1 flex flex-col h-full ${
          monthlyInsights.daysWithData > 0 ? '' : 'pointer-events-none'
        }`}
      >
        <div className="h-2 w-full rounded-full overflow-hidden bg-surface-highlight">
          <motion.div
            className="h-full rounded-full bg-accent-blue"
            initial={{ width: 0 }}
            animate={{
              width: `${
                (monthlyInsights.daysWithData / monthlyInsights.daysInMonth) *
                100
              }%`,
            }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5 mt-2 flex-1">
          <CalendarSummaryTile icon={Flame} label="Avg Energy">
            <p className="text-accent-emerald font-bold text-sm leading-tight whitespace-nowrap truncate">
              <AnimatedNumber
                value={Math.round(
                  units.energy.toNumber(monthlyInsights.avgCalories) ?? 0
                )}
              />
              <span className="text-muted text-[10px] font-medium">
                {' '}
                {units.energy.unit}
              </span>
            </p>
          </CalendarSummaryTile>
          <CalendarSummaryTile icon={Beef} label="Avg Protein">
            <p className="text-accent-red font-bold text-sm leading-tight whitespace-nowrap truncate">
              <AnimatedNumber value={monthlyInsights.avgProtein} />
              <span className="text-muted text-[10px] font-medium"> g</span>
            </p>
          </CalendarSummaryTile>
          <CalendarSummaryTile icon={Cookie} label="Avg Carbs">
            <p className="text-accent-teal font-bold text-sm leading-tight whitespace-nowrap truncate">
              <AnimatedNumber value={monthlyInsights.avgCarbs} />
              <span className="text-muted text-[10px] font-medium"> g</span>
            </p>
          </CalendarSummaryTile>
          <CalendarSummaryTile icon={Droplet} label="Avg Fats">
            <p className="text-accent-yellow font-bold text-sm leading-tight whitespace-nowrap truncate">
              <AnimatedNumber value={monthlyInsights.avgFats} />
              <span className="text-muted text-[10px] font-medium"> g</span>
            </p>
          </CalendarSummaryTile>
        </div>
      </motion.div>
    </div>
  </>
);
