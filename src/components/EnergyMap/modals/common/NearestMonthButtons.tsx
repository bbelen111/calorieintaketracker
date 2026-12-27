import type {
  CalendarMonthProps,
  MonthNavigationProps,
} from './calendarTypes.ts';

const BUTTON_CLASS =
  'px-2.5 py-1 rounded-lg border border-border bg-surface text-foreground text-xs font-semibold tabular md:hover:border-accent-blue/60 transition-colors focus-ring pressable-inline';

/** Jumps from an empty month to the closest ones that hold entries. */
export const NearestMonthButtons = ({
  nearestMonths,
  monthNames,
  onJumpToMonth,
}: Pick<CalendarMonthProps, 'monthNames'> &
  Pick<MonthNavigationProps, 'nearestMonths' | 'onJumpToMonth'>) => {
  const { prev = null, next = null } = nearestMonths ?? {};
  const getShortName = (month: number) => (monthNames[month] ?? '').slice(0, 3);

  return (
    <>
      {prev && (
        <button
          type="button"
          onClick={() => onJumpToMonth?.(prev.month, prev.year)}
          className={BUTTON_CLASS}
        >
          ← {getShortName(prev.month)} ({prev.count})
        </button>
      )}
      {next && (
        <button
          type="button"
          onClick={() => onJumpToMonth?.(next.month, next.year)}
          className={BUTTON_CLASS}
        >
          {getShortName(next.month)} ({next.count}) →
        </button>
      )}
    </>
  );
};
