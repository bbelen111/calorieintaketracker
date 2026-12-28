import { ChevronRight } from 'lucide-react';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';

interface CalendarListRowProps {
  date: string;
  /** Short verdict beside the date: `step goal`, `today`. */
  tag?: string | null;
  detail: string;
  figure: string;
  figureClass?: string;
  figureSub: string;
}

/** One day in the list view of the Ledger, Activity and food calendars. */
export const CalendarListRow = ({
  date,
  tag,
  detail,
  figure,
  figureClass = 'text-foreground',
  figureSub,
}: CalendarListRowProps) => (
  <div className="flex items-center justify-between gap-2 tabular-nums">
    <div className="min-w-0">
      <p className="truncate text-xs font-semibold text-foreground">
        {formatDateLabel(date, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        })}
        {tag && (
          <span className="text-[11px] font-semibold text-accent-green">
            {' '}
            {tag}
          </span>
        )}
      </p>
      <p className="mt-0.5 text-[11px] text-muted">{detail}</p>
    </div>
    <div className="flex shrink-0 items-center gap-2">
      <div className="text-right">
        <p className={`text-sm font-bold ${figureClass}`}>{figure}</p>
        <p className="text-[11px] text-muted">{figureSub}</p>
      </div>
      <ChevronRight size={15} aria-hidden="true" className="text-muted" />
    </div>
  </div>
);
