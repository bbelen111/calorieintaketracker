import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CALENDAR_VIEW_TAB,
  CALENDAR_VIEW_TABS,
  normalizeCalendarViewTab,
  groupDatedItemsByMonth,
  countItemsByMonthForYear,
  findNearestPopulatedMonths,
} from '../../src/utils/visuals/calendarList.ts';
import type { DatedItem } from '../../src/utils/visuals/calendarList.ts';

describe('calendarList helpers', () => {
  it('normalizes calendar view tabs safely to calendar or list', () => {
    assert.equal(DEFAULT_CALENDAR_VIEW_TAB, 'calendar');
    assert.deepEqual(CALENDAR_VIEW_TABS, ['calendar', 'list']);
    assert.equal(normalizeCalendarViewTab('calendar'), 'calendar');
    assert.equal(normalizeCalendarViewTab('list'), 'list');
    assert.equal(normalizeCalendarViewTab(null), 'calendar');
    assert.equal(normalizeCalendarViewTab(undefined), 'calendar');
    assert.equal(normalizeCalendarViewTab('invalid'), 'calendar');
    assert.equal(normalizeCalendarViewTab(123), 'calendar');
  });

  it('groups dated items by month descending without mutating input', () => {
    const input = [
      { date: '2026-09-10', value: 1 },
      { date: '2026-12-01', value: 2 },
      { date: 'invalid-date', value: 99 },
      null,
      { date: '2026-12-15', value: 3 },
      { date: '2026-11-20', value: 4 },
    ] as unknown as DatedItem[];
    const snapshot = [...input];

    const groups = groupDatedItemsByMonth(input);

    assert.deepEqual(input, snapshot);
    assert.equal(groups.length, 3);
    assert.deepEqual(
      groups.map((g) => g.key),
      ['2026-12', '2026-11', '2026-09']
    );
    assert.deepEqual(groups[0], {
      key: '2026-12',
      year: 2026,
      month: 11,
      items: [
        { date: '2026-12-15', value: 3 },
        { date: '2026-12-01', value: 2 },
      ],
    });
    assert.deepEqual(groups[1], {
      key: '2026-11',
      year: 2026,
      month: 10,
      items: [{ date: '2026-11-20', value: 4 }],
    });
    assert.deepEqual(groups[2], {
      key: '2026-09',
      year: 2026,
      month: 8,
      items: [{ date: '2026-09-10', value: 1 }],
    });
  });

  it('filters to a specific month when scope is month', () => {
    const input = [
      { date: '2026-12-15', value: 1 },
      { date: '2026-11-20', value: 2 },
      { date: '2026-12-03', value: 3 },
    ];

    const decGroups = groupDatedItemsByMonth(input, {
      scope: 'month',
      year: 2026,
      month: 11,
    });
    assert.equal(decGroups.length, 1);
    assert.equal(decGroups[0].key, '2026-12');
    assert.deepEqual(
      decGroups[0].items.map((i) => i.date),
      ['2026-12-15', '2026-12-03']
    );

    const octGroups = groupDatedItemsByMonth(input, {
      scope: 'month',
      year: 2026,
      month: 9,
    });
    assert.deepEqual(octGroups, []);
  });

  it('counts items per month for a given year and ignores invalid or other-year dates', () => {
    const input = [
      { date: '2025-12-31' },
      { date: '2026-01-05' },
      { date: '2026-01-19' },
      { date: '2026-11-02' },
      { date: '2026-12-10' },
      { date: '2026-12-15' },
      { date: 'bad' },
    ];

    const counts = countItemsByMonthForYear(input, 2026);
    assert.equal(counts[0], 2);
    assert.equal(counts[1], 0);
    assert.equal(counts[10], 1);
    assert.equal(counts[11], 2);
    assert.equal(Object.keys(counts).length, 12);
  });

  it('finds nearest populated previous and next months across empty gaps', () => {
    const input = [
      { date: '2026-09-03' },
      { date: '2026-09-25' },
      { date: '2026-11-10' },
      { date: '2026-11-24' },
      { date: '2026-11-29' },
      { date: '2026-12-15' },
    ];

    // Gap month: October 2026 (month index 9)
    const oct = findNearestPopulatedMonths(input, 2026, 9);
    assert.deepEqual(oct.prev, {
      key: '2026-09',
      year: 2026,
      month: 8,
      count: 2,
    });
    assert.deepEqual(oct.next, {
      key: '2026-11',
      year: 2026,
      month: 10,
      count: 3,
    });

    // Earliest month: September 2026
    const sep = findNearestPopulatedMonths(input, 2026, 8);
    assert.equal(sep.prev, null);
    assert.deepEqual(sep.next, {
      key: '2026-11',
      year: 2026,
      month: 10,
      count: 3,
    });

    // Latest month: December 2026
    const dec = findNearestPopulatedMonths(input, 2026, 11);
    assert.deepEqual(dec.prev, {
      key: '2026-11',
      year: 2026,
      month: 10,
      count: 3,
    });
    assert.equal(dec.next, null);

    // Empty input
    assert.deepEqual(findNearestPopulatedMonths([], 2026, 9), {
      prev: null,
      next: null,
    });
  });
});
