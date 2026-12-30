import { formatDateLabel } from '../../../utils/measurements/weight.ts';
import { countOf } from '../../../utils/phases/phasePresentation.ts';
import type {
  PhaseDay,
  PhaseDayStatus,
  PhaseWeek,
} from '../../../utils/phases/phaseProgress.ts';
import type { DateKey } from '../../../types/primitives.ts';

interface PhaseDayRowProps {
  days: readonly PhaseDay[];
  /** Days outside the phase and days without a record cannot be opened. */
  canOpen: (date: DateKey) => boolean;
  onOpenDay: (date: DateKey) => void;
}

const STATUS_META: Record<PhaseDayStatus, { label: string; cell: string }> = {
  on: { label: 'on target', cell: 'bg-accent-green/20 text-accent-green' },
  over: {
    label: 'above target',
    cell: 'bg-accent-orange/20 text-accent-orange',
  },
  under: {
    label: 'below target',
    cell: 'bg-accent-yellow/20 text-accent-yellow',
  },
  unlogged: { label: 'not logged', cell: 'bg-surface-highlight text-muted' },
  today: {
    label: 'today',
    cell: 'bg-surface-highlight text-foreground ring-1 ring-inset ring-accent-blue',
  },
  break: { label: 'break', cell: 'bg-accent-blue/15 text-accent-blue' },
  future: { label: 'to come', cell: 'text-muted/60' },
};

/** Seven days of a phase, coloured by whether the target was met. */
export const PhaseDayRow = ({ days, canOpen, onOpenDay }: PhaseDayRowProps) => (
  <div className="grid grid-cols-7 gap-1.5">
    {days.map(({ date, status }) => {
      const { label, cell } = STATUS_META[status];
      const weekday = formatDateLabel(date, { weekday: 'long' });
      return (
        <button
          key={date}
          type="button"
          disabled={!canOpen(date)}
          onClick={() => onOpenDay(date)}
          aria-label={`${weekday}, ${formatDateLabel(date, { month: 'short', day: 'numeric' })}, ${label}`}
          className="group/day flex min-w-0 flex-col items-center gap-1 rounded-lg focus-ring press-feedback"
        >
          <span aria-hidden="true" className="text-[10px] text-muted">
            {weekday.charAt(0)}
          </span>
          <span
            aria-hidden="true"
            className={`flex h-9 w-full items-center justify-center rounded-lg text-[13px] font-semibold tabular-nums transition-colors ${cell}`}
          >
            {Number(date.slice(8))}
          </span>
        </button>
      );
    })}
  </div>
);

export const describeWeekTotals = ({ totals }: PhaseWeek): string =>
  totals.loggedDays > 0
    ? `${totals.onTargetDays} of ${countOf(totals.loggedDays, 'day')} on target`
    : 'No days logged yet';
