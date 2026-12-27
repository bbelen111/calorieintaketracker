import { useMemo } from 'react';
import { useContentRefresh } from '../../../../hooks/useContentRefresh.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import {
  countItemsByMonthForYear,
  groupDatedItemsByMonth,
} from '../../../../utils/visuals/calendarList.ts';
import type { Key, ReactNode } from 'react';
import type { DatedItem } from '../../../../utils/visuals/calendarList.ts';

export type CalendarListScope = 'all' | 'month';

interface CalendarListViewProps<Item extends DatedItem> {
  items?: Item[];
  totalCount?: number;
  monthCount?: number;
  currentYear: number;
  /** 0-based. */
  currentMonth: number;
  monthNames: readonly string[];
  scope?: CalendarListScope;
  onScopeChange?: (scope: CalendarListScope) => void;
  filterSlot?: ReactNode;
  renderRow: (item: Item) => ReactNode;
  onRowClick?: (item: Item) => void;
  getRowKey?: (item: Item, index: number) => Key;
  getRowAriaLabel?: (item: Item) => string;
  emptyMessage?: string;
  emptyMonthMessage?: string;
  heightClassName?: string;
}

const SLIDING_PILL_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

/**
 * Mode-agnostic, month-grouped scrollable list view for CalendarModal.
 * Designed so any CalendarModal mode (`measurement`, `tracker`, `ledger`)
 * can opt into a `Cal | List` experience by supplying `items` and `renderRow`.
 */
export const CalendarListView = <Item extends DatedItem>({
  items = [],
  totalCount,
  monthCount,
  currentYear,
  currentMonth,
  monthNames,
  scope = 'all',
  onScopeChange,
  filterSlot = null,
  renderRow,
  onRowClick,
  getRowKey = (item, idx) => item?.date ?? idx,
  getRowAriaLabel,
  emptyMessage = 'No entries logged yet.',
  emptyMonthMessage,
  heightClassName = 'h-full',
}: CalendarListViewProps<Item>) => {
  const reducedMotion = useReducedMotionPreference();
  const resolvedTotalCount = totalCount ?? items.length;
  const resolvedMonthCount = useMemo(() => {
    if (monthCount != null) {
      return monthCount;
    }
    return countItemsByMonthForYear(items, currentYear)[currentMonth] ?? 0;
  }, [currentMonth, currentYear, items, monthCount]);

  const groups = useMemo(
    () =>
      groupDatedItemsByMonth(items, {
        scope,
        year: currentYear,
        month: currentMonth,
      }),
    [currentMonth, currentYear, items, scope]
  );

  const monthLabel = monthNames?.[currentMonth] ?? '';
  const monthShort = monthLabel.slice(0, 3);
  const resolvedEmptyMonthMessage =
    emptyMonthMessage ?? `No entries in ${monthLabel} ${currentYear}.`;
  const listRefreshRef = useContentRefresh(
    `${scope}-${currentYear}-${currentMonth}-${items.length}`
  );

  return (
    <div className={`flex flex-col min-h-0 ${heightClassName}`}>
      {/* Scope & secondary filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-border shrink-0">
        <div
          role="group"
          aria-label="List date scope"
          className="relative grid grid-cols-2 rounded-xl p-0.5 bg-surface-highlight border border-border"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-lg bg-primary shadow-sm"
            style={{
              width: 'calc(50% - var(--spacing) * 0.5)',
              transform: `translate3d(${scope === 'month' ? '100%' : '0%'}, 0, 0)`,
              transition: reducedMotion
                ? 'none'
                : `transform 200ms ${SLIDING_PILL_EASE}`,
            }}
          />
          <button
            type="button"
            onClick={() => onScopeChange?.('all')}
            aria-pressed={scope === 'all'}
            className={`relative z-10 px-3 py-1.5 rounded-lg text-sm font-semibold text-center whitespace-nowrap tabular transition-colors focus-ring ${
              scope === 'all'
                ? 'text-primary-foreground'
                : 'text-muted md:hover:text-foreground'
            }`}
          >
            All ({resolvedTotalCount})
          </button>
          <button
            type="button"
            onClick={() => onScopeChange?.('month')}
            aria-pressed={scope === 'month'}
            className={`relative z-10 px-3 py-1.5 rounded-lg text-sm font-semibold text-center whitespace-nowrap tabular transition-colors focus-ring ${
              scope === 'month'
                ? 'text-primary-foreground'
                : 'text-muted md:hover:text-foreground'
            }`}
          >
            {monthShort} ({resolvedMonthCount})
          </button>
        </div>

        {filterSlot ?? <span className="text-xs text-muted">Newest first</span>}
      </div>

      {/* Scrollable grouped list */}
      <div
        ref={listRefreshRef}
        className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-0.5"
      >
        {groups.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2.5 py-8 px-4">
            <p className="text-sm text-muted">
              {scope === 'month' ? resolvedEmptyMonthMessage : emptyMessage}
            </p>
            {scope === 'month' && resolvedTotalCount > 0 && (
              <button
                type="button"
                onClick={() => onScopeChange?.('all')}
                className="px-3 py-1.5 rounded-lg border border-border bg-surface-highlight text-xs font-semibold text-foreground md:hover:border-accent-blue/60 transition-colors focus-ring pressable-inline"
              >
                Show all {resolvedTotalCount} entries
              </button>
            )}
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.key}>
              <div className="flex items-center justify-between px-1 pb-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                  {monthNames?.[group.month] ?? group.key} {group.year}
                </span>
                <span className="text-xs text-muted tabular">
                  {group.items.length}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-surface-highlight/40 divide-y divide-border overflow-hidden">
                {group.items.map((item, idx) => {
                  const key = getRowKey(item, idx);
                  const content = renderRow?.(item);
                  if (typeof onRowClick === 'function') {
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onRowClick(item)}
                        aria-label={getRowAriaLabel?.(item)}
                        className="w-full text-left px-3 py-2.5 md:hover:bg-surface-highlight transition-colors pressable-card focus-ring"
                      >
                        {content}
                      </button>
                    );
                  }
                  return (
                    <div key={key} className="px-3 py-2.5">
                      {content}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
