import { motion } from 'framer-motion';
import { HeroProgressOutline } from '../../common/HeroProgressOutline.tsx';
import type { CalendarBaseCell, CalendarCellProps } from './calendarTypes.ts';

export type CalendarDotTone = 'green' | 'blue' | 'red' | 'split';

interface CalendarDayCellProps extends CalendarCellProps<
  CalendarBaseCell & { isSelectable: boolean }
> {
  todayStr: string;
  /** What the day holds, for screen readers: `deficit, on target`. */
  description?: string;
  /** Background and border colour of a plain day. */
  surfaceClass?: string;
  /** Greys the date: nothing was logged. */
  isMuted?: boolean;
  /** Replaces the border with a progress rim. */
  rim?: { progress: number; colorVar: string } | null;
  dot?: CalendarDotTone | null;
}

const RIM_STROKE_PX = 2;
const RIM_RADIUS_PX = 5.75; // concentric inside `rounded-lg` with border-0

export const SPLIT_DOT_STYLE = {
  background:
    'linear-gradient(135deg, rgb(var(--accent-blue)) 50%, rgb(var(--accent-red)) 50%)',
};

const DOT_CLASS: Record<CalendarDotTone, string> = {
  green: 'bg-accent-green',
  blue: 'bg-accent-blue',
  red: 'bg-accent-red',
  split: '',
};

/**
 * One day in the Ledger, Activity and food calendars. A cell carries colour only:
 * its one number is the date (and the short month name outside this month).
 */
export const CalendarDayCell = ({
  day,
  monthNames,
  todayStr,
  isSelected,
  isFocused,
  onSelectCell,
  onFocusCell,
  description,
  surfaceClass = 'bg-surface-highlight border-border',
  isMuted = false,
  rim = null,
  dot = null,
}: CalendarDayCellProps) => {
  const { date, isGhost, isFuture, isSelectable } = day;
  const dateLabel = new Date(`${date}T00:00:00Z`).toLocaleDateString(
    undefined,
    { timeZone: 'UTC' }
  );
  const borderClass = rim ? 'border-0' : 'border-2';

  const cellClass = isGhost
    ? 'border-2 bg-surface/30 border-border/25'
    : isFuture
      ? 'border-2 bg-surface-highlight/30 border-border/55'
      : !isSelectable
        ? 'border-2 bg-surface-highlight/80 border-border'
        : isSelected
          ? `${borderClass} bg-accent-blue/20 border-accent-blue ring-2 ring-accent-blue shadow-md`
          : `${borderClass} ${surfaceClass}${isFocused ? ' ring-2 ring-border' : ''}`;

  const numberClass = isGhost
    ? 'text-muted/45'
    : isFuture
      ? 'text-muted/75'
      : date === todayStr && !isSelected
        ? 'text-accent-blue'
        : !isSelectable || isMuted
          ? 'text-muted'
          : 'text-foreground';

  const ariaLabel = isGhost
    ? `${dateLabel} (outside current month)`
    : isFuture
      ? `${dateLabel} (future date, unavailable)`
      : isSelectable
        ? `Preview ${dateLabel}${description ? ` (${description})` : ''}`
        : `${dateLabel} (nothing recorded)`;

  return (
    <motion.button
      type="button"
      onClick={() => isSelectable && onSelectCell(date)}
      onMouseEnter={() => isSelectable && onFocusCell(date)}
      whileHover={isSelectable ? { scale: 1.05 } : {}}
      whileTap={isSelectable ? { scale: 0.98 } : {}}
      transition={{ duration: 0.15 }}
      disabled={!isSelectable}
      data-date={isGhost ? undefined : date}
      aria-label={ariaLabel}
      aria-pressed={isSelected}
      aria-disabled={!isSelectable}
      className={`aspect-square rounded-lg flex flex-col items-center justify-center relative text-xs font-bold transition-colors focus-ring ${cellClass} ${
        isSelectable ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      {rim && (
        <HeroProgressOutline
          progress={rim.progress}
          radius={RIM_RADIUS_PX}
          strokeWidth={RIM_STROKE_PX}
          colorVar={rim.colorVar}
        />
      )}
      {dot && (
        <span
          aria-hidden="true"
          data-dot={dot}
          className={`absolute ${
            rim ? 'top-1.5 right-1.5' : 'top-1 right-1'
          } w-2 h-2 rounded-full ring-1 ring-surface ${DOT_CLASS[dot]}`}
          style={dot === 'split' ? SPLIT_DOT_STYLE : undefined}
        />
      )}
      <span className={`text-sm font-bold ${numberClass}`}>{day.dayNum}</span>
      {isGhost && (
        <span className="text-muted/45 text-[8px] font-medium absolute bottom-1">
          {monthNames[new Date(`${date}T00:00:00Z`).getUTCMonth()].slice(0, 3)}
        </span>
      )}
    </motion.button>
  );
};
