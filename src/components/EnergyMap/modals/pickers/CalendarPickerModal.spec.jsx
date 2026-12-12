import React from 'react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getTodayDateKey } from '../../../../utils/data/dateKeys';
import { CalendarPickerModal } from './CalendarPickerModal';

const snapshotDay = (date, deficit, overrides = {}) => ({
  date,
  tdee: 2500,
  intake: 2500 - deficit,
  deficit,
  goalAtSnapshot: 'cutting',
  goalTarget: 300, // saved calorie target = 2200
  ...overrides,
});

const mealEntry = (calories) => ({
  breakfast: [
    {
      id: `entry-${calories}`,
      name: 'Meal',
      calories,
      protein: 150,
      carbs: 200,
      fats: 60,
    },
  ],
});

// March 2026 is in the past, so every day is finished.
const MARCH_SNAPSHOTS = {
  '2026-03-01': snapshotDay('2026-03-01', 320), // intake 2180 -> on target at 100
  '2026-03-02': snapshotDay('2026-03-02', 60), // intake 2440 -> 140 over [2100, 2300]
  '2026-03-03': snapshotDay('2026-03-03', 380), // intake 2120 -> on target at 100, 30 under at 50
  '2026-03-04': snapshotDay('2026-03-04', 2500, { intake: 0 }), // seeded, unlogged
  '2026-03-05': snapshotDay('2026-03-05', 750), // intake 1750 -> 350 under [2100, 2300]
};

const MARCH_NUTRITION = {
  '2026-03-01': mealEntry(2180),
  '2026-03-02': mealEntry(2440),
  '2026-03-03': mealEntry(2120),
  '2026-03-05': mealEntry(1750),
  // Food logged with no snapshot at all: never judged against live target.
  '2026-03-06': mealEntry(2200),
};

const renderModal = (props = {}) =>
  render(
    <CalendarPickerModal
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      onSelectDate={vi.fn()}
      nutritionData={MARCH_NUTRITION}
      dailySnapshots={MARCH_SNAPSHOTS}
      selectedDate="2026-03-01"
      currentMonth={2}
      currentYear={2026}
      onMonthChange={vi.fn()}
      liveTargetCalories={2200}
      {...props}
    />
  );

const clickCalendarDay = (dayNum) => {
  const buttons = screen
    .getAllByRole('button')
    .filter(
      (btn) =>
        !btn.disabled &&
        btn.getAttribute('aria-label')?.startsWith('Preview ') &&
        btn.textContent.trim() === String(dayNum)
    );
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0]);
};

describe('CalendarPickerModal on-target indicators', () => {
  it('shows the finished-day on-target pill in the Monthly Averages header and respects tolerance', () => {
    const { rerender } = renderModal();

    expect(screen.getByText(/2 on target/)).toBeInTheDocument();

    rerender(
      <CalendarPickerModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelectDate={vi.fn()}
        nutritionData={MARCH_NUTRITION}
        dailySnapshots={MARCH_SNAPSHOTS}
        onTargetTolerance={50}
        selectedDate="2026-03-01"
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        liveTargetCalories={2200}
      />
    );

    expect(screen.getByText(/1 on target/)).toBeInTheDocument();
  });

  it('hides the month on-target pill when no days can be judged', () => {
    renderModal({
      dailySnapshots: {
        '2026-03-04': snapshotDay('2026-03-04', 2500, { intake: 0 }),
      },
    });

    expect(screen.queryByText(/on target/)).not.toBeInTheDocument();
  });

  it('shows intake target range and under / on-target / over verdicts in the day preview', () => {
    renderModal();

    // Day 1: 2,180 kcal inside [2,100, 2,300] -> on target (green)
    clickCalendarDay(1);
    expect(screen.getByText(/Target 2,100 – 2,300 kcal/)).toBeInTheDocument();
    const onTargetVerdict = screen.getByText(/· on target/);
    expect(onTargetVerdict).toHaveClass('text-accent-green');

    // Day 2: 2,440 kcal -> 140 over (red)
    clickCalendarDay(2);
    const overVerdict = screen.getByText(/· 140 over/);
    expect(overVerdict).toHaveClass('text-accent-red');

    // Day 5: 1,750 kcal -> 350 under (emerald)
    clickCalendarDay(5);
    const underVerdict = screen.getByText(/· 350 under/);
    expect(underVerdict).toHaveClass('text-accent-emerald');
  });

  it('omits the target verdict for past days without a saved snapshot and empty days', () => {
    renderModal();

    // Day 6: food logged, no snapshot
    clickCalendarDay(6);
    expect(screen.queryByText(/Target /)).not.toBeInTheDocument();

    // Day 7: empty day
    clickCalendarDay(7);
    expect(screen.queryByText(/Target /)).not.toBeInTheDocument();
    expect(
      screen.getByText('No food logged for this day yet.')
    ).toBeInTheDocument();
  });

  it('judges today against liveTargetCalories and disables future dates', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 15, 12));
    try {
      const todayKey = getTodayDateKey();
      const [yearStr, monthStr, dayStr] = todayKey.split('-');
      const year = Number(yearStr);
      const monthIndex = Number(monthStr) - 1;
      const todayDay = Number(dayStr);
      const futureDay = todayDay + 1;
      const futureKey = `${yearStr}-${monthStr}-${String(futureDay).padStart(2, '0')}`;
      const onSelectDate = vi.fn();

      renderModal({
        currentYear: year,
        currentMonth: monthIndex,
        selectedDate: todayKey,
        onSelectDate,
        dailySnapshots: {},
        liveTargetCalories: 2200,
        nutritionData: {
          [todayKey]: mealEntry(600),
          [futureKey]: mealEntry(2200),
        },
      });

      clickCalendarDay(todayDay);
      expect(screen.getByText(/Target 2,100 – 2,300 kcal/)).toBeInTheDocument();
      expect(screen.getByText(/· 1,500 under/)).toHaveClass(
        'text-accent-emerald'
      );
      expect(screen.getByText('In progress')).toBeInTheDocument();

      const futureCell = screen
        .getAllByRole('button')
        .find(
          (btn) =>
            btn
              .getAttribute('aria-label')
              ?.includes('future date, unavailable') &&
            btn.textContent.trim() === String(futureDay)
        );
      expect(futureCell).toBeDefined();
      expect(futureCell).toBeDisabled();
      expect(futureCell).toHaveAttribute('aria-disabled', 'true');
      expect(futureCell).toHaveClass(
        'bg-surface-highlight/30',
        'border-border/55',
        'cursor-default'
      );
      expect(futureCell).not.toHaveClass('opacity-50');
      expect(futureCell.querySelector('span.text-sm')).toHaveClass(
        'text-muted/75'
      );
      expect(futureCell.querySelector('span.bg-accent-blue')).toBeNull();

      const ghostCell = screen
        .getAllByRole('button')
        .find((btn) =>
          btn.getAttribute('aria-label')?.includes('outside current month')
        );
      expect(ghostCell).toBeDefined();
      expect(ghostCell).toHaveClass(
        'bg-surface/30',
        'border-border/25',
        'cursor-default'
      );
      expect(ghostCell.querySelector('span.text-sm')).toHaveClass(
        'text-muted/45'
      );

      fireEvent.click(futureCell);
      expect(screen.getByText('In progress')).toBeInTheDocument();
      expect(onSelectDate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps calendar cells neutral rather than balance-coloured', () => {
    renderModal();

    const day1Cell = screen
      .getAllByRole('button')
      .find(
        (btn) =>
          !btn.disabled &&
          btn.getAttribute('aria-label')?.startsWith('Preview ') &&
          btn.textContent.trim() === '2'
      );
    expect(day1Cell).toBeDefined();
    expect(day1Cell.className).not.toContain('bg-accent-red');
    expect(day1Cell.className).not.toContain('bg-accent-green');
  });

  it('renders the Stats button left of Today and triggers onOpenStats', () => {
    const onOpenStats = vi.fn();
    renderModal({ onOpenStats });

    const statsButton = screen.getByRole('button', { name: 'Stats' });
    const todayButton = screen.getByRole('button', { name: 'Select today' });
    expect([...statsButton.parentElement.querySelectorAll('button')]).toEqual([
      statsButton,
      todayButton,
    ]);

    fireEvent.click(statsButton);

    expect(onOpenStats).toHaveBeenCalledTimes(1);
  });

  it('keeps Day Preview mounted hidden before selection with non-wrapping header badges', () => {
    renderModal();

    const tapToSelect = screen.getByText('Tap to select this day');
    const previewButton = tapToSelect.closest('button');
    expect(previewButton).toHaveAttribute('aria-hidden', 'true');
    expect(previewButton).toHaveAttribute('tabindex', '-1');

    const noEntriesBadge = within(previewButton).getByText('No entries');
    const badgeRow = noEntriesBadge.closest('div');
    expect(badgeRow).toHaveClass('flex-nowrap');
    expect(badgeRow).not.toHaveClass('flex-wrap');
  });

  it('renders HeroProgressOutline as the tile outline on days with intake targets and omits it elsewhere', () => {
    renderModal();

    const progressRect = (dateKey) =>
      document
        .querySelector(`button[data-date="${dateKey}"]`)
        ?.querySelector('rect[data-part="progress"]');

    // 2026-03-01 is selected with saved target 2200 and intake 2180 (~99.09%).
    const mar1Btn = document.querySelector('button[data-date="2026-03-01"]');
    const mar1Rect = progressRect('2026-03-01');
    expect(mar1Btn).toHaveClass('border-0');
    expect(mar1Btn).not.toHaveClass('border-2');
    expect(mar1Rect).not.toBeNull();
    expect(mar1Rect.getAttribute('rx')).toBe('5.75');
    expect(mar1Rect.getAttribute('stroke')).toBe(
      'rgb(var(--accent-blue-light) / 1)'
    );

    // 2026-03-02 is unselected with intake 2440 of 2200 (clamped 100%).
    const mar2Btn = document.querySelector('button[data-date="2026-03-02"]');
    const mar2Rect = progressRect('2026-03-02');
    expect(mar2Btn).toHaveClass('border-0');
    expect(mar2Rect.getAttribute('stroke-dasharray')).toBe('100 100');
    expect(mar2Rect.getAttribute('stroke')).toBe('rgb(var(--accent-blue) / 1)');

    // 2026-03-06 (food without saved snapshot) and 2026-03-07 (empty) keep border-2 without a rim.
    expect(
      document.querySelector('button[data-date="2026-03-06"]')
    ).toHaveClass('border-2');
    expect(progressRect('2026-03-06')).toBeNull();
    expect(
      document.querySelector('button[data-date="2026-03-07"]')
    ).toHaveClass('border-2');
    expect(progressRect('2026-03-07')).toBeNull();
  });
});

describe('CalendarPickerModal future-date & navigation guards', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 15, 12));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('prevents keyboard navigation onto or selecting a future date', () => {
    const onSelectDate = vi.fn();
    renderModal({
      currentYear: 2026,
      currentMonth: 10,
      selectedDate: '2026-11-15',
      onSelectDate,
      nutritionData: {},
      dailySnapshots: {},
    });

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith('2026-11-15');
  });

  it('highlights the current day number in blue when unselected and white when selected', () => {
    const { rerender } = renderModal({
      currentYear: 2026,
      currentMonth: 10,
      selectedDate: '2026-11-10',
      nutritionData: {},
      dailySnapshots: {},
    });

    const todayNumber = () =>
      document.querySelector('button[data-date="2026-11-15"] span.text-sm');

    expect(todayNumber()).toHaveClass('text-accent-blue');
    expect(todayNumber()).not.toHaveClass('text-primary-foreground');

    rerender(
      <CalendarPickerModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelectDate={vi.fn()}
        onOpenStats={vi.fn()}
        nutritionData={{}}
        dailySnapshots={{}}
        liveTargetCalories={2200}
        selectedDate="2026-11-15"
        currentMonth={10}
        currentYear={2026}
        onMonthChange={vi.fn()}
      />
    );

    expect(todayNumber()).toHaveClass('text-primary-foreground');
    expect(todayNumber()).not.toHaveClass('text-accent-blue');
  });

  it('disables Next month on the current month while keeping Previous month active', () => {
    const onMonthChange = vi.fn();
    renderModal({
      currentYear: 2026,
      currentMonth: 10,
      selectedDate: '2026-11-15',
      onMonthChange,
      nutritionData: {},
      dailySnapshots: {},
    });

    const nextBtn = screen.getByRole('button', { name: 'Next month' });
    const prevBtn = screen.getByRole('button', { name: 'Previous month' });

    expect(nextBtn).toBeDisabled();
    expect(nextBtn).toHaveAttribute('aria-disabled', 'true');
    expect(nextBtn).toHaveClass(
      'bg-surface-highlight/40',
      'text-muted/60',
      'opacity-40',
      'cursor-default'
    );

    fireEvent.click(nextBtn);
    expect(onMonthChange).not.toHaveBeenCalled();

    fireEvent.click(prevBtn);
    expect(onMonthChange).toHaveBeenCalledWith(9, 2026);
  });

  it('disables and greys out future months and years in the pickers', () => {
    const onMonthChange = vi.fn();
    renderModal({
      currentYear: 2026,
      currentMonth: 10,
      selectedDate: '2026-11-15',
      onMonthChange,
      nutritionData: {},
      dailySnapshots: {},
    });

    fireEvent.click(screen.getByRole('button', { name: 'November' }));
    const decBtn = screen.getByRole('button', { name: 'Dec' });
    expect(decBtn).toBeDisabled();
    expect(decBtn).toHaveClass('text-muted/45', 'cursor-default');
    fireEvent.click(decBtn);
    expect(onMonthChange).not.toHaveBeenCalled();

    const octBtn = screen.getByRole('button', { name: 'Oct' });
    expect(octBtn).not.toBeDisabled();
    expect(octBtn).toHaveClass('rounded-lg');
    fireEvent.click(octBtn);
    expect(onMonthChange).toHaveBeenCalledWith(9, 2026);

    onMonthChange.mockClear();

    fireEvent.click(screen.getByRole('button', { name: '2026' }));
    const year2027Btn = screen.getByRole('button', { name: '2027' });
    expect(year2027Btn).toBeDisabled();
    expect(year2027Btn).toHaveClass('text-muted/45', 'cursor-default');
    fireEvent.click(year2027Btn);
    expect(onMonthChange).not.toHaveBeenCalled();

    const year2025Btn = screen.getByRole('button', { name: '2025' });
    expect(year2025Btn).not.toBeDisabled();
    expect(year2025Btn).toHaveClass('rounded-lg');
    fireEvent.click(year2025Btn);
    expect(onMonthChange).toHaveBeenCalledWith(10, 2025);
  });

  it('dismisses the month/year popup when tapping or swiping outside', async () => {
    renderModal({
      currentYear: 2026,
      currentMonth: 10,
      selectedDate: '2026-11-15',
      nutritionData: {},
      dailySnapshots: {},
    });

    const monthBtn = screen.getByRole('button', { name: 'November' });
    fireEvent.click(monthBtn);
    expect(monthBtn).toHaveAttribute('aria-expanded', 'true');

    const backdrop = screen.getByTestId('calendar-subpicker-backdrop');
    fireEvent.touchStart(backdrop, {
      touches: [{ clientX: 100, clientY: 100 }],
      targetTouches: [{ clientX: 100, clientY: 100 }],
    });
    fireEvent.touchMove(backdrop, {
      touches: [{ clientX: 120, clientY: 100 }],
      targetTouches: [{ clientX: 120, clientY: 100 }],
    });
    fireEvent.touchEnd(backdrop);

    expect(monthBtn).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Oct' })).toBeNull()
    );
  });
});
