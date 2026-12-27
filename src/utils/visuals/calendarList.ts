export interface DatedItem {
  date: string;
}

export interface MonthOfItems<Item> {
  key: string;
  year: number;
  /** 0-based. */
  month: number;
  items: Item[];
}

export interface PopulatedMonth {
  key: string;
  year: number;
  month: number;
  count: number;
}

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_CALENDAR_VIEW_TAB = 'calendar';
export const CALENDAR_VIEW_TABS: string[] = ['calendar', 'list'];

/**
 * Normalizes a persisted or incoming CalendarModal view tab to 'calendar' | 'list'.
 */
export const normalizeCalendarViewTab = (value: unknown): string =>
  value === 'list' ? 'list' : DEFAULT_CALENDAR_VIEW_TAB;

const parseValidDateKey = (dateKey: unknown) => {
  if (typeof dateKey !== 'string' || !DATE_KEY_PATTERN.test(dateKey)) {
    return null;
  }
  const year = Number(dateKey.slice(0, 4));
  const monthOneBased = Number(dateKey.slice(5, 7));
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(monthOneBased) ||
    monthOneBased < 1 ||
    monthOneBased > 12
  ) {
    return null;
  }
  return {
    ym: dateKey.slice(0, 7),
    year,
    month: monthOneBased - 1,
  };
};

/**
 * Groups dated items into descending month buckets (`YYYY-MM`), newest first.
 * Ignores entries without valid `YYYY-MM-DD` date keys and never mutates input.
 */
export const groupDatedItemsByMonth = <Item extends DatedItem>(
  items: Item[] | null | undefined,
  {
    scope = 'all',
    year = null,
    month = null,
  }: { scope?: string; year?: number | null; month?: number | null } = {}
): MonthOfItems<Item>[] => {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }

  const filterYm =
    scope === 'month' &&
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    month >= 0 &&
    month <= 11
      ? `${year}-${String(month + 1).padStart(2, '0')}`
      : null;

  const valid: {
    item: Item;
    parsed: NonNullable<ReturnType<typeof parseValidDateKey>>;
  }[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const parsed = parseValidDateKey(item.date);
    if (!parsed) continue;
    if (filterYm && parsed.ym !== filterYm) continue;
    valid.push({ item, parsed });
  }

  valid.sort((a, b) => b.item.date.localeCompare(a.item.date));

  const groups: MonthOfItems<Item>[] = [];
  const byYm = new Map<string, MonthOfItems<Item>>();
  for (const { item, parsed } of valid) {
    let group = byYm.get(parsed.ym);
    if (!group) {
      group = {
        key: parsed.ym,
        year: parsed.year,
        month: parsed.month,
        items: [],
      };
      byYm.set(parsed.ym, group);
      groups.push(group);
    }
    group.items.push(item);
  }

  return groups;
};

/**
 * Counts valid dated items per 0-indexed month (0..11) for a target year.
 */
export const countItemsByMonthForYear = (
  items: DatedItem[] | null | undefined,
  year: number
): Record<number, number> => {
  const counts: Record<number, number> = {};
  for (let m = 0; m < 12; m += 1) {
    counts[m] = 0;
  }
  if (!Array.isArray(items) || !Number.isInteger(year)) {
    return counts;
  }

  for (const item of items) {
    const parsed = parseValidDateKey(item?.date);
    if (!parsed || parsed.year !== year) continue;
    counts[parsed.month] += 1;
  }

  return counts;
};

/**
 * Finds the closest strictly earlier and strictly later populated months
 * relative to the given 0-indexed `(year, month)`.
 */
export const findNearestPopulatedMonths = (
  items: DatedItem[] | null | undefined,
  year: number,
  month: number
): { prev: PopulatedMonth | null; next: PopulatedMonth | null } => {
  if (
    !Array.isArray(items) ||
    !Number.isInteger(year) ||
    !Number.isInteger(month)
  ) {
    return { prev: null, next: null };
  }

  const targetYm = `${year}-${String(month + 1).padStart(2, '0')}`;
  const buckets = new Map<string, PopulatedMonth>();

  for (const item of items) {
    const parsed = parseValidDateKey(item?.date);
    if (!parsed) continue;
    const existing = buckets.get(parsed.ym);
    if (existing) {
      existing.count += 1;
    } else {
      buckets.set(parsed.ym, {
        key: parsed.ym,
        year: parsed.year,
        month: parsed.month,
        count: 1,
      });
    }
  }

  const sortedKeys = Array.from(buckets.keys()).sort();
  let prevKey: string | null = null;
  let nextKey: string | null = null;
  for (const key of sortedKeys) {
    if (key < targetYm) {
      prevKey = key;
    } else if (key > targetYm) {
      nextKey = key;
      break;
    }
  }

  return {
    prev: prevKey ? (buckets.get(prevKey) ?? null) : null,
    next: nextKey ? (buckets.get(nextKey) ?? null) : null,
  };
};
