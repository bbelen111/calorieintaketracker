import { motion } from 'framer-motion';
import { CalendarX, ChevronRight } from 'lucide-react';
import { CalendarStatTile } from './CalendarPanelParts.tsx';
import type { ReactNode } from 'react';
import type { CalendarStat } from './CalendarPanelParts.tsx';

interface CalendarMonthPanelProps {
  title: string;
  badges: ReactNode;
  isEmpty: boolean;
  emptyMessage: string;
  /** Under the empty message, e.g. jumps to months with data. */
  emptyActions?: ReactNode;
  /** The first two are the month's headline figures and carry a second line. */
  stats: [CalendarStat, CalendarStat, CalendarStat, CalendarStat];
  /** Links without a handler are left out. */
  links: { label: string; onClick?: () => void }[];
  /** A day is shown over the panel, so its links leave the tab order. */
  isCovered: boolean;
}

/** The month under the grid in the Ledger, Activity and food calendars. */
export const CalendarMonthPanel = ({
  title,
  badges,
  isEmpty,
  emptyMessage,
  emptyActions,
  stats,
  links,
  isCovered,
}: CalendarMonthPanelProps) => (
  <>
    <div className="mb-2 flex items-center justify-between gap-2 min-h-6">
      <p className="min-w-0 truncate text-sm font-bold text-foreground">
        {title}
      </p>
      <div className="flex shrink-0 items-center gap-1.5">{badges}</div>
    </div>

    <div className="grid flex-1">
      <motion.div
        initial={false}
        animate={{ opacity: isEmpty ? 1 : 0, y: isEmpty ? 0 : 6 }}
        transition={{ duration: 0.16 }}
        aria-hidden={!isEmpty}
        className={`row-start-1 col-start-1 flex flex-col items-center justify-center text-center ${
          isEmpty ? '' : 'pointer-events-none'
        }`}
      >
        <CalendarX className="text-muted/50" size={30} />
        <p className="mt-1.5 max-w-[250px] text-xs text-muted">
          {emptyMessage}
        </p>
        {emptyActions}
      </motion.div>

      <motion.div
        initial={false}
        animate={{ opacity: isEmpty ? 0 : 1, y: isEmpty ? -6 : 0 }}
        transition={{ duration: 0.16 }}
        aria-hidden={isEmpty}
        className={`row-start-1 col-start-1 grid grid-cols-2 content-start gap-1.5 ${
          isEmpty ? 'pointer-events-none' : ''
        }`}
      >
        {stats.map((stat, index) => (
          <CalendarStatTile
            key={stat.label}
            stat={stat}
            hasSub={index < 2}
            isLarge={index < 2}
          />
        ))}
      </motion.div>
    </div>

    <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-1.5">
      {links.map(
        ({ label, onClick }) =>
          onClick && (
            <button
              key={label}
              type="button"
              onClick={onClick}
              tabIndex={isCovered ? -1 : 0}
              className="inline-flex items-center gap-0.5 rounded-xs text-xs font-semibold text-accent-blue md:hover:underline focus-ring pressable-inline"
            >
              {label}
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          )
      )}
    </div>
  </>
);
