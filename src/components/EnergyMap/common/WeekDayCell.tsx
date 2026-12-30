import type { ComponentPropsWithoutRef } from 'react';

import { NO_FOOD_CELL_CLASS } from '../../../utils/calculations/dayLedgerPresentation.ts';
import { HeroProgressOutline } from './HeroProgressOutline.tsx';

const RIM_STROKE_PX = 2;
const RIM_RADIUS_PX = 8.125; // concentric inside `rounded-xl` (10.125px at 13.5px root) and its 1px border

export type WeekDayLook = 'default' | 'solid' | 'noFood' | 'break' | 'future';

const LOOK_CLASS: Record<WeekDayLook, string> = {
  default:
    'bg-surface-highlight/60 border-border/50 text-foreground/80 md:hover:bg-surface-highlight/70 enabled:active:scale-95 shadow-xs',
  solid:
    'bg-primary border-accent-blue text-primary-foreground enabled:active:scale-95 shadow-xs',
  noFood: `${NO_FOOD_CELL_CLASS} text-muted md:hover:bg-surface-highlight/70 enabled:active:scale-95`,
  break:
    'bg-accent-blue/15 border-accent-blue/30 text-accent-blue enabled:active:scale-95',
  future:
    'bg-surface-highlight/20 border-border/30 text-muted/70 cursor-default',
};

interface WeekDayCellProps extends ComponentPropsWithoutRef<'button'> {
  /** Short weekday, `Sun` in red. */
  weekday: string;
  day: string | number;
  look: WeekDayLook;
  /** Intake as a share of the day's target (0-100); `null` draws no rim. */
  progress: number | null;
  /** The dot in the corner: green on target, red over it. */
  verdict: 'on' | 'over' | null;
}

/** One day of a week row, in the Tracker's strip and a phase's weeks. */
export const WeekDayCell = ({
  weekday,
  day,
  look,
  progress,
  verdict,
  className = '',
  children,
  ...buttonProps
}: WeekDayCellProps) => {
  const isSolid = look === 'solid';
  return (
    <button
      type="button"
      {...buttonProps}
      className={`relative flex min-w-0 flex-col items-center justify-center rounded-xl border py-2 text-[15px] font-semibold transition-all focus-ring ${LOOK_CLASS[look]} ${className}`}
    >
      {look !== 'future' && progress != null && (
        <HeroProgressOutline
          progress={progress}
          radius={RIM_RADIUS_PX}
          strokeWidth={RIM_STROKE_PX}
          colorVar={isSolid ? '--accent-blue-light' : '--accent-blue'}
        />
      )}
      {verdict && (
        <span
          aria-hidden="true"
          data-testid="week-day-target-dot"
          className={`absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full ${
            verdict === 'over' ? 'bg-accent-red' : 'bg-accent-green'
          } ${isSolid ? 'ring-1 ring-primary-foreground' : ''}`}
        />
      )}
      <span
        className={`text-[10px] ${weekday === 'Sun' && !isSolid && look !== 'future' ? 'text-accent-red' : ''}`}
      >
        {weekday}
      </span>
      <span className="text-[13px] font-semibold">{day}</span>
      {children}
    </button>
  );
};
