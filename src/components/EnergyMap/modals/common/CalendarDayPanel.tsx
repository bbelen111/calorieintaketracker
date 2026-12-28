import { ChevronRight } from 'lucide-react';
import { CalendarStatTile } from './CalendarPanelParts.tsx';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import type { ReactNode } from 'react';
import type { CalendarStat } from './CalendarPanelParts.tsx';

interface CalendarDayPanelProps {
  /** `null` before the first tap: the panel still holds its height. */
  date: string | null;
  tags: ReactNode;
  figure: string;
  figureClass?: string;
  note: string;
  bar: {
    label: string;
    value: string;
    /** `of 10,000`; empty when the day has no goal. */
    goal: string;
    /** Of the goal; `null` without one. The bar is full at 100. */
    percent: number | null;
    fillClass: string;
    percentClass: string;
  };
  stats: [CalendarStat, CalendarStat, CalendarStat];
  action: string;
}

const NBSP = '\u00A0';

/**
 * The selected day in the Ledger, Activity and food calendars. Every line always
 * renders, so the panel is one height for every day (it shares a grid cell with
 * the month panel).
 */
export const CalendarDayPanel = ({
  date,
  tags,
  figure,
  figureClass = 'text-foreground',
  note,
  bar,
  stats,
  action,
}: CalendarDayPanelProps) => (
  <>
    <div className="flex items-center justify-between gap-2 min-h-6">
      <p className="min-w-0 truncate text-sm font-bold text-foreground">
        {date
          ? formatDateLabel(date, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
            })
          : NBSP}
      </p>
      <div className="flex shrink-0 items-center gap-1">{tags}</div>
    </div>

    <div className="mt-1 flex items-baseline gap-2">
      <p
        className={`shrink-0 text-2xl font-black leading-none whitespace-nowrap tabular-nums ${figureClass}`}
      >
        {figure || NBSP}
      </p>
      <p className="min-w-0 truncate text-xs text-foreground/80 tabular-nums">
        {note || NBSP}
      </p>
    </div>

    <div className="mt-2.5 flex items-baseline justify-between gap-2 text-xs tabular-nums">
      <p className="min-w-0 truncate text-muted">
        {bar.label} <b className="font-bold text-foreground">{bar.value}</b>
        {bar.goal && ` ${bar.goal}`}
      </p>
      <span className={`shrink-0 font-bold ${bar.percentClass}`}>
        {bar.percent === null ? NBSP : `${bar.percent}%`}
      </span>
    </div>
    <div className="mt-1 h-2 rounded-full overflow-hidden bg-surface">
      <div
        data-part="day-bar"
        className={`h-full rounded-full transition-all duration-300 ${bar.fillClass}`}
        style={{ width: `${Math.min(100, Math.max(0, bar.percent ?? 0))}%` }}
      />
    </div>

    <div className="mt-2.5 mb-2 grid grid-cols-3 gap-1.5">
      {stats.map((stat, index) => (
        <CalendarStatTile key={index} stat={stat} hasSub />
      ))}
    </div>

    <div className="mt-auto flex items-center justify-end gap-0.5 border-t border-border pt-1.5 text-accent-blue">
      <span className="text-xs font-semibold">{action}</span>
      <ChevronRight size={14} aria-hidden="true" />
    </div>
  </>
);
