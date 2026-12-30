import { formatDateLabel } from '../../../utils/measurements/weight.ts';
import { countOf } from '../../../utils/phases/phasePresentation.ts';
import { readIntakeProgress } from '../../../utils/phases/phaseProgress.ts';
import { WeekDayCell } from './WeekDayCell.tsx';
import type { WeekDayLook } from './WeekDayCell.tsx';
import type {
  PhaseDay,
  PhaseDayStatus,
  PhaseWeek,
} from '../../../utils/phases/phaseProgress.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { DailySnapshots } from '../../../types/snapshots.ts';

interface PhaseDayRowProps {
  days: readonly PhaseDay[];
  snapshots: Readonly<DailySnapshots>;
  /** Days outside the phase and days without a record cannot be opened. */
  canOpen: (date: DateKey) => boolean;
  onOpenDay: (date: DateKey) => void;
}

const STATUS_META: Record<
  PhaseDayStatus,
  { label: string; look: WeekDayLook }
> = {
  on: { label: 'on target', look: 'default' },
  over: { label: 'above target', look: 'default' },
  under: { label: 'below target', look: 'default' },
  unlogged: { label: 'not logged', look: 'noFood' },
  today: { label: 'today', look: 'solid' },
  break: { label: 'break', look: 'break' },
  future: { label: 'to come', look: 'future' },
};

/** Seven days of a phase, drawn like the Tracker's week strip. */
export const PhaseDayRow = ({
  days,
  snapshots,
  canOpen,
  onOpenDay,
}: PhaseDayRowProps) => (
  <div className="grid grid-cols-7 gap-1.5">
    {days.map(({ date, status }) => {
      const { label, look } = STATUS_META[status];
      return (
        <WeekDayCell
          key={date}
          weekday={formatDateLabel(date, { weekday: 'short' })}
          day={Number(date.slice(8))}
          look={look}
          progress={readIntakeProgress(snapshots[date])}
          verdict={status === 'on' || status === 'over' ? status : null}
          disabled={!canOpen(date)}
          onClick={() => onOpenDay(date)}
          aria-label={`${formatDateLabel(date, { weekday: 'long' })}, ${formatDateLabel(date, { month: 'short', day: 'numeric' })}, ${label}`}
        />
      );
    })}
  </div>
);

export const describeWeekTotals = ({ totals }: PhaseWeek): string =>
  totals.loggedDays > 0
    ? `${totals.onTargetDays} of ${countOf(totals.loggedDays, 'day')} on target`
    : 'No days logged yet';
