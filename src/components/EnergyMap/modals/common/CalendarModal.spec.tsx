import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import { CalendarModal } from './CalendarModal.tsx';
import type { StepEntry, WeightEntry } from '../../../../types/measurements.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type {
  DailySnapshot,
  DailySnapshots,
} from '../../../../types/snapshots.ts';
import type { UserDataInput } from '../../../../types/userData.ts';
import type { Loose } from '../../../../tests/types.ts';
import type {
  CardioSession,
  TrainingSession,
} from '../../../../types/sessions.ts';

const snapshotDay = (
  date: string,
  deficit: number,
  overrides: Loose<DailySnapshot> = {}
) =>
  ({
    date,
    tdee: 2500,
    intake: 2500 - deficit,
    deficit,
    goalAtSnapshot: 'cutting',
    goalTarget: 300, // saved calorie target = 2200
    ...overrides,
  }) as DailySnapshot;

const mealEntry = (calories: number) => ({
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

const LEDGER_SNAPSHOTS = {
  '2026-03-01': snapshotDay('2026-03-01', 320), // on target
  '2026-03-02': snapshotDay('2026-03-02', 150), // off
  '2026-03-03': snapshotDay('2026-03-03', 380), // +80: on target at 100, off at 50
  '2026-03-04': snapshotDay('2026-03-04', 2500, { intake: 0 }), // seeded, never judged
};

const renderTrackerModal = (props = {}) =>
  render(
    <CalendarModal
      mode="tracker"
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      onSelectDate={vi.fn()}
      nutritionData={MARCH_NUTRITION}
      dailySnapshots={MARCH_SNAPSHOTS}
      selectedDate={'2026-03-01' as DateKey}
      currentMonth={2}
      currentYear={2026}
      onMonthChange={vi.fn()}
      liveTargetCalories={2200}
      {...props}
    />
  );

const renderLedgerModal = (props = {}) =>
  render(
    <CalendarModal
      mode="ledger"
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      dailySnapshots={LEDGER_SNAPSHOTS}
      currentMonth={2}
      currentYear={2026}
      onMonthChange={vi.fn()}
      onSelectDay={vi.fn()}
      onOpenDayDetail={vi.fn()}
      {...props}
    />
  );

const clickCalendarDay = (dayNum: number) => {
  const buttons = screen
    .getAllByRole<HTMLButtonElement>('button')
    .filter(
      (btn) =>
        !btn.disabled &&
        btn.getAttribute('aria-label')?.startsWith('Preview ') &&
        btn.textContent.trim() === String(dayNum)
    );
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0]);
};

describe('CalendarModal (tracker mode) on-target indicators', () => {
  it('shows the finished-day on-target pill in the Monthly Averages header and respects tolerance', () => {
    const { rerender } = renderTrackerModal();

    expect(screen.getByText(/2 on target/)).toBeInTheDocument();

    rerender(
      <CalendarModal
        mode="tracker"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelectDate={vi.fn()}
        nutritionData={MARCH_NUTRITION}
        dailySnapshots={MARCH_SNAPSHOTS}
        onTargetTolerance={50}
        selectedDate={'2026-03-01' as DateKey}
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        liveTargetCalories={2200}
      />
    );

    expect(screen.getByText(/1 on target/)).toBeInTheDocument();
  });

  it('hides the month on-target pill when no days can be judged', () => {
    renderTrackerModal({
      dailySnapshots: {
        '2026-03-04': snapshotDay('2026-03-04', 2500, { intake: 0 }),
      },
    });

    expect(screen.queryByText(/on target/)).not.toBeInTheDocument();
  });

  it('shows intake target range and under / on-target / over verdicts in the day preview', () => {
    renderTrackerModal();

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
    renderTrackerModal();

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

      renderTrackerModal({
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
      expect(futureCell!.querySelector('span.text-sm')).toHaveClass(
        'text-muted/75'
      );
      expect(futureCell!.querySelector('span.bg-accent-blue')).toBeNull();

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
      expect(ghostCell!.querySelector('span.text-sm')).toHaveClass(
        'text-muted/45'
      );

      fireEvent.click(futureCell!);
      expect(screen.getByText('In progress')).toBeInTheDocument();
      expect(onSelectDate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps calendar cells neutral rather than balance-coloured', () => {
    renderTrackerModal();

    const day1Cell = screen
      .getAllByRole<HTMLButtonElement>('button')
      .find(
        (btn) =>
          !btn.disabled &&
          btn.getAttribute('aria-label')?.startsWith('Preview ') &&
          btn.textContent.trim() === '2'
      );
    expect(day1Cell).toBeDefined();
    expect(day1Cell!.className).not.toContain('bg-accent-red');
    expect(day1Cell!.className).not.toContain('bg-accent-green');
  });

  it('renders the Stats button left of Today and triggers onOpenStats', () => {
    const onOpenStats = vi.fn();
    renderTrackerModal({ onOpenStats });

    const statsButton = screen.getByRole('button', { name: 'Stats' });
    const todayButton = screen.getByRole('button', { name: 'Select today' });
    expect([...statsButton.parentElement!.querySelectorAll('button')]).toEqual([
      statsButton,
      todayButton,
    ]);

    fireEvent.click(statsButton);

    expect(onOpenStats).toHaveBeenCalledTimes(1);
  });

  it('keeps Day Preview mounted hidden before selection with non-wrapping header badges', () => {
    renderTrackerModal();

    const tapToSelect = screen.getByText('Tap to select this day');
    const previewButton = tapToSelect.closest('button');
    expect(previewButton).toHaveAttribute('aria-hidden', 'true');
    expect(previewButton).toHaveAttribute('tabindex', '-1');

    const noEntriesBadge = within(previewButton!).getByText('No entries');
    const badgeRow = noEntriesBadge.closest('div');
    expect(badgeRow).toHaveClass('flex-nowrap');
    expect(badgeRow).not.toHaveClass('flex-wrap');
  });

  it('renders HeroProgressOutline as the tile outline on days with intake targets and omits it elsewhere', () => {
    renderTrackerModal();

    const progressRect = (dateKey: string) =>
      document
        .querySelector(`button[data-date="${dateKey}"]`)
        ?.querySelector('rect[data-part="progress"]');

    // 2026-03-01 is selected with saved target 2200 and intake 2180 (~99.09%).
    const mar1Btn = document.querySelector('button[data-date="2026-03-01"]');
    const mar1Rect = progressRect('2026-03-01');
    expect(mar1Btn).toHaveClass('border-0');
    expect(mar1Btn).not.toHaveClass('border-2');
    expect(mar1Rect).not.toBeNull();
    expect(mar1Rect!.getAttribute('rx')).toBe('5.75');
    expect(mar1Rect!.getAttribute('stroke')).toBe(
      'rgb(var(--accent-blue-light) / 1)'
    );

    // 2026-03-02 is unselected with intake 2440 of 2200 (clamped 100%).
    const mar2Btn = document.querySelector('button[data-date="2026-03-02"]');
    const mar2Rect = progressRect('2026-03-02');
    expect(mar2Btn).toHaveClass('border-0');
    expect(mar2Rect!.getAttribute('stroke-dasharray')).toBe('100 100');
    expect(mar2Rect!.getAttribute('stroke')).toBe(
      'rgb(var(--accent-blue) / 1)'
    );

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

describe('CalendarModal (tracker mode) future-date & navigation guards', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 15, 12));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('prevents keyboard navigation onto or selecting a future date', () => {
    const onSelectDate = vi.fn();
    renderTrackerModal({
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
    const { rerender } = renderTrackerModal({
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
      <CalendarModal
        mode="tracker"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onSelectDate={vi.fn()}
        onOpenStats={vi.fn()}
        nutritionData={{}}
        dailySnapshots={{}}
        liveTargetCalories={2200}
        selectedDate={'2026-11-15' as DateKey}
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
    renderTrackerModal({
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
    renderTrackerModal({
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
    renderTrackerModal({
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

describe('CalendarModal (ledger mode) header actions', () => {
  it('renders the Stats button left of Today and opens Rolling Energy Balance', () => {
    const onOpenRollingBalance = vi.fn();
    const onOpenStats = vi.fn();
    renderLedgerModal({ onOpenRollingBalance, onOpenStats });

    const statsButton = screen.getByRole('button', { name: 'Stats' });
    const todayButton = screen.getByRole('button', {
      name: 'Jump to current month',
    });
    expect([...statsButton.parentElement!.querySelectorAll('button')]).toEqual([
      statsButton,
      todayButton,
    ]);

    fireEvent.click(statsButton);

    expect(onOpenRollingBalance).toHaveBeenCalledTimes(1);
    expect(onOpenStats).not.toHaveBeenCalled();
  });

  it('keeps the Stats button out of measurement mode', () => {
    render(
      <CalendarModal
        mode="measurement"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: 'Stats' })).toBeNull();
  });
});

describe('CalendarModal (ledger mode) month summary target count', () => {
  it('counts the logged days that hit their target', () => {
    renderLedgerModal();

    expect(screen.getByText(/2 on target/)).toBeInTheDocument();
  });

  it('follows the on-target range from Settings', () => {
    renderLedgerModal({ onTargetTolerance: 50 });

    expect(screen.getByText(/1 on target/)).toBeInTheDocument();
  });

  it('shows nothing when no day can be judged', () => {
    renderLedgerModal({
      dailySnapshots: {
        '2026-03-04': snapshotDay('2026-03-04', 2500, { intake: 0 }),
      },
    });

    expect(screen.queryByText(/on target/)).not.toBeInTheDocument();
  });

  it('keeps Day Preview mounted hidden and locks Month Summary row counts across months', () => {
    const { container, rerender } = renderLedgerModal();

    // Day Preview card is mounted hidden before any day is selected
    const viewFullLedger = screen.getByText('View full ledger');
    const previewButton = viewFullLedger.closest('button');
    expect(previewButton).toHaveAttribute('aria-hidden', 'true');
    expect(previewButton).toHaveAttribute('tabindex', '-1');

    // Month Summary heading truncates and balance footer never wraps
    const monthSummaryHeading = screen.getByText('Month Summary');
    expect(monthSummaryHeading).toHaveClass('truncate');

    const deficitLabel = screen.getByText(/deficit/);
    const balanceRow = deficitLabel.closest('div');
    expect(balanceRow).toHaveClass('whitespace-nowrap');
    expect(balanceRow!.parentElement).not.toHaveClass('flex-wrap');

    // Avg Weight retains an invisible BF placeholder line when avgBodyFatPercent is null
    const avgWeightTitle = screen.getByText('Avg Weight');
    const avgWeightTile = avgWeightTitle.closest('div');
    const bfPlaceholder = avgWeightTile!.querySelector('p.text-accent-pink');
    expect(bfPlaceholder).not.toBeNull();
    expect(bfPlaceholder).toHaveClass('invisible');

    // When bodyFatTrackingEnabled is false, BF line is omitted consistently
    rerender(
      <CalendarModal
        mode="ledger"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        dailySnapshots={LEDGER_SNAPSHOTS}
        bodyFatTrackingEnabled={false}
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        onSelectDay={vi.fn()}
        onOpenDayDetail={vi.fn()}
      />
    );
    expect(container.querySelector('p.text-accent-pink')).toBeNull();
  });

  it('displays deficit balances as negative and surplus balances as positive in summary and preview', () => {
    const { rerender } = renderLedgerModal({
      selectedDate: '2026-03-01',
      dailySnapshots: {
        '2026-03-01': snapshotDay('2026-03-01', 500), // -500 deficit vs -300 target -> -200 vs target
        '2026-03-02': snapshotDay('2026-03-02', 300),
      },
    });

    const balanceTile = screen
      .getByText('Balance')
      .closest('div')!.parentElement;
    expect(within(balanceTile!).getByText('-400')).toBeInTheDocument();
    expect(within(balanceTile!).getByText('-800')).toBeInTheDocument();

    const previewBtn = screen.getByText('View full ledger').closest('button');
    expect(within(previewBtn!).getByText('-500')).toBeInTheDocument();
    expect(within(previewBtn!).getByText(/-200 vs target/)).toBeInTheDocument();

    rerender(
      <CalendarModal
        mode="ledger"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        dailySnapshots={
          {
            '2026-03-01': snapshotDay('2026-03-01', -450, {
              goalAtSnapshot: 'bulking',
              goalTarget: -300,
            }),
          } as DailySnapshots
        }
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        selectedDate={'2026-03-01' as DateKey}
        onSelectDay={vi.fn()}
        onOpenDayDetail={vi.fn()}
      />
    );

    const surplusBalanceTile = screen
      .getByText('Balance')
      .closest('div')!.parentElement;
    expect(within(surplusBalanceTile!).getAllByText('+450')).toHaveLength(2);
    const surplusPreviewBtn = screen
      .getByText('View full ledger')
      .closest('button');
    expect(within(surplusPreviewBtn!).getByText('+450')).toBeInTheDocument();
    expect(
      within(surplusPreviewBtn!).getByText(/\+150 vs target/)
    ).toBeInTheDocument();
  });

  it('styles unlogged-food days with a dashed neutral cell, shows No food legend, and previews No food logged without fake deficit', () => {
    const { rerender } = renderLedgerModal();

    expect(screen.getByText('No food')).toBeInTheDocument();

    const unloggedCell = screen.getByRole('button', {
      name: '2026-03-04 (tracked)',
    });
    expect(unloggedCell).not.toBeDisabled();
    expect(unloggedCell).toHaveClass('border-dashed');
    expect(unloggedCell).not.toHaveClass('bg-accent-red/10');

    rerender(
      <CalendarModal
        mode="ledger"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        dailySnapshots={LEDGER_SNAPSHOTS}
        selectedDate={'2026-03-04' as DateKey}
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        onSelectDay={vi.fn()}
        onOpenDayDetail={vi.fn()}
      />
    );

    const previewBtn = screen.getByText('View full ledger').closest('button');
    expect(within(previewBtn!).getByText('2,500')).toBeInTheDocument();
    expect(within(previewBtn!).getByText('0')).toBeInTheDocument();
    const noFoodSub = within(previewBtn!).getByText('No food logged');
    expect(noFoodSub).toHaveClass('text-muted');
    expect(noFoodSub.previousElementSibling).toHaveTextContent('—');
    expect(noFoodSub.previousElementSibling).toHaveClass('text-muted');
    expect(within(previewBtn!).queryByText('-2,500')).toBeNull();
    expect(within(previewBtn!).queryByText(/^Deficit/)).toBeNull();
  });

  it('shows dashes for intake and balance averages when a month has only intake: 0 snapshots', () => {
    renderLedgerModal({
      dailySnapshots: {
        '2026-03-04': snapshotDay('2026-03-04', 2500, { intake: 0 }),
      },
    });

    const avgEnergyTile = screen
      .getByText('Avg Energy')
      .closest('div')!.parentElement;
    expect(within(avgEnergyTile!).getByText('2,500')).toBeInTheDocument();
    const avgInRow = within(avgEnergyTile!).getByText('in').closest('p');
    expect(avgInRow).toHaveTextContent('— in');
    expect(avgInRow).toHaveClass('text-muted');

    const balanceTile = screen
      .getByText('Balance')
      .closest('div')!.parentElement;
    const avgBalRow = within(balanceTile!).getByText('avg').closest('p');
    const totalBalRow = within(balanceTile!).getByText('total').closest('p');
    expect(avgBalRow).toHaveTextContent('— avg');
    expect(avgBalRow).toHaveClass('text-muted');
    expect(totalBalRow).toHaveTextContent('— total');
    expect(totalBalRow).toHaveClass('text-muted');
    expect(screen.queryByText('-2,500')).toBeNull();
  });

  it('shows Custom TDEE Modifier chip and composition segment in ledger preview when recorded', () => {
    renderLedgerModal({
      selectedDate: '2026-03-01',
      dailySnapshots: {
        '2026-03-01': snapshotDay('2026-03-01', 500, {
          baselineTdee: 2750,
          tdee: 2750,
          customTdeeModifierPercent: 10,
          customTdeeModifierCalories: 250,
        }),
      },
    });

    const previewBtn = screen.getByText('View full ledger').closest('button');
    expect(within(previewBtn!).getByText('+10%')).toBeInTheDocument();
    expect(previewBtn!.querySelector('.bg-accent-amber')).toBeInTheDocument();
  });
});

describe('CalendarModal month totals while today is in progress', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts food-logged days out of the finished ones and keeps today out of the balance', () => {
    vi.setSystemTime(new Date(2026, 2, 5, 12));
    renderLedgerModal({
      dailySnapshots: {
        ...LEDGER_SNAPSHOTS,
        '2026-03-05': snapshotDay('2026-03-05', 2200),
      },
    });

    // 1st to 3rd have food, the 4th was only seeded, the 5th is today.
    expect(screen.getByText('3/4 logged')).toBeInTheDocument();
    const balanceTile = screen
      .getByText('Balance')
      .closest('div')!.parentElement;
    expect(within(balanceTile!).getByText('-850')).toBeInTheDocument();
  });

  it('averages the food calendar over finished days only', () => {
    vi.setSystemTime(new Date(2026, 2, 3, 12));
    const nutritionData = {
      '2026-03-01': mealEntry(2000),
      '2026-03-02': mealEntry(2200),
      '2026-03-03': mealEntry(300),
    };
    const { unmount } = renderTrackerModal({ nutritionData });
    const averages = screen
      .getByText('Avg Energy')
      .closest<HTMLElement>('[aria-hidden="false"]')!;
    expect(within(averages).getByText('2100')).toBeInTheDocument();
    expect(screen.getByText('2/31 days')).toBeInTheDocument();
    unmount();

    // Only today has food: the month is not empty, its averages just wait.
    renderTrackerModal({ nutritionData: { '2026-03-03': mealEntry(300) } });
    expect(
      screen.getByText(/Averages start once today is over/).parentElement
    ).toHaveAttribute('aria-hidden', 'false');
  });

  it('explains the empty ledger summary on the first of the month', () => {
    vi.setSystemTime(new Date(2026, 2, 1, 12));
    renderLedgerModal();

    expect(
      screen.getByText(/Totals start once the first day of the month is over/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/logged$/)).toBeNull();
  });

  it('shows a workout logged on the first of the month without averaging the unfinished day', () => {
    vi.setSystemTime(new Date(2026, 2, 1, 12));
    render(
      <CalendarModal
        mode="activity"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        stepEntries={
          [{ date: '2026-03-01' as DateKey, steps: 4000 }] as StepEntry[]
        }
        trainingSessions={
          [
            {
              id: 1,
              date: '2026-03-01' as DateKey,
              type: 'strength',
              activeDurationSeconds: 3600,
            },
          ] as TrainingSession[]
        }
        trainingTypes={{
          strength: { label: 'Strength Training', caloriesPerHour: 400 },
        }}
      />
    );

    const summary = screen
      .getByText('View 1 in List →')
      .closest<HTMLElement>('[aria-hidden="false"]')!;
    const tile = (label: string) =>
      within(summary).getByText(label).closest('div')!;
    expect(tile('Workouts')).toHaveTextContent('1 session');
    expect(tile('Avg Steps')).toHaveTextContent('—');
    expect(tile('Active Burn')).toHaveTextContent('—');
    expect(screen.queryByText(/ active$/)).toBeNull();
  });
});

describe('CalendarModal (ledger mode) month and year header popups', () => {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
  });

  it('opens rounded-lg month and year popups, updates the month, and dismisses on swipe outside', async () => {
    const onMonthChange = vi.fn();
    renderLedgerModal({ onMonthChange });

    const monthBtn = screen.getByRole('button', { name: 'March' });
    const yearBtn = screen.getByRole('button', { name: '2026' });

    fireEvent.click(monthBtn);
    expect(monthBtn).toHaveAttribute('aria-expanded', 'true');
    const janBtn = screen.getByRole('button', { name: 'Jan' });
    expect(janBtn).toHaveClass('rounded-lg');
    fireEvent.click(janBtn);
    expect(onMonthChange).toHaveBeenCalledWith(0, 2026);
    expect(monthBtn).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(yearBtn);
    expect(yearBtn).toHaveAttribute('aria-expanded', 'true');
    const year2025Btn = screen.getByRole('button', { name: '2025' });
    expect(year2025Btn).toHaveClass('rounded-lg');

    // Swiping outside dismisses the popup without selecting a year.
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

    expect(yearBtn).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '2025' })).toBeNull()
    );
  });
});

describe('CalendarModal unified Option 1 behavior', () => {
  it('clamps Next month and future months/years in ledger mode on the current month', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 15, 12));
    try {
      const onMonthChange = vi.fn();
      renderLedgerModal({
        currentYear: 2026,
        currentMonth: 10,
        onMonthChange,
        dailySnapshots: {},
      });

      const nextBtn = screen.getByRole('button', { name: 'Next month' });
      expect(nextBtn).toBeDisabled();
      fireEvent.click(nextBtn);
      expect(onMonthChange).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'November' }));
      expect(screen.getByRole('button', { name: 'Dec' })).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: '2026' }));
      expect(screen.getByRole('button', { name: '2027' })).toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports Arrow-key navigation and two-step Enter selection/detail in ledger mode while ignoring days without snapshots', () => {
    const onSelectDay = vi.fn();
    const onOpenDayDetail = vi.fn();
    const { rerender } = renderLedgerModal({
      selectedDate: '2026-03-01',
      onSelectDay,
      onOpenDayDetail,
    });

    // Move right from Mar 1 -> Mar 2 (has snapshot) and press Enter -> selects day
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onSelectDay).toHaveBeenCalledTimes(1);
    expect(onSelectDay).toHaveBeenCalledWith('2026-03-02');
    expect(onOpenDayDetail).not.toHaveBeenCalled();

    // Once Mar 2 is selected, pressing Enter again opens detail
    rerender(
      <CalendarModal
        mode="ledger"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        dailySnapshots={LEDGER_SNAPSHOTS}
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        selectedDate={'2026-03-02' as DateKey}
        onSelectDay={onSelectDay}
        onOpenDayDetail={onOpenDayDetail}
      />
    );
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onOpenDayDetail).toHaveBeenCalledTimes(1);
    expect(onOpenDayDetail).toHaveBeenCalledWith('2026-03-02');

    // Moving to Mar 5 (no snapshot) and pressing Enter does nothing
    onSelectDay.mockClear();
    onOpenDayDetail.mockClear();
    fireEvent.keyDown(window, { key: 'ArrowRight' }); // Mar 3
    fireEvent.keyDown(window, { key: 'ArrowRight' }); // Mar 4
    fireEvent.keyDown(window, { key: 'ArrowRight' }); // Mar 5 (no snapshot)
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onSelectDay).not.toHaveBeenCalled();
    expect(onOpenDayDetail).not.toHaveBeenCalled();
  });

  it('applies unified p-5 modal padding and mt-5 Close button spacing in both modes', () => {
    const { unmount } = renderTrackerModal();
    const trackerClose = screen.getByRole('button', { name: 'Close' });
    expect(trackerClose).toHaveClass('mt-5');
    expect(trackerClose.parentElement).toHaveClass('p-5');
    unmount();

    renderLedgerModal();
    const ledgerClose = screen.getByRole('button', { name: 'Close' });
    expect(ledgerClose).toHaveClass('mt-5');
    expect(ledgerClose.parentElement).toHaveClass('p-5');
  });
});

const WEIGHT_ENTRIES = [
  { date: '2026-01-10', weight: 76.0 },
  { date: '2026-03-01', weight: 74.8 },
  { date: '2026-03-05', weight: 74.3 },
] as WeightEntry[];

const HEART_RATE_ENTRIES = [
  { date: '2026-03-01', restingHr: 56, restingHrMethod: 'manual', avgHr: 70 },
  {
    date: '2026-03-02',
    restingHr: 55,
    restingHrMethod: 'device',
    avgHr: 68,
    maxHr: 145,
  },
  {
    date: '2026-03-03',
    restingHr: null,
    restingHrMethod: null,
    avgHr: 72,
    maxHr: 158,
  },
];

const renderMeasurementModal = (props = {}) =>
  render(
    <CalendarModal
      mode="measurement"
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      currentMonth={2}
      currentYear={2026}
      onMonthChange={vi.fn()}
      measurementMetric="weight"
      measurementEntries={WEIGHT_ENTRIES}
      onEditMeasurement={vi.fn()}
      onAddMeasurement={vi.fn()}
      {...props}
    />
  );

describe('CalendarModal - measurement mode & Cal/List system', () => {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
  });

  it('defaults to Calendar view, remembers/notifies Cal <-> List switches, and respects activeViewTab', () => {
    const onViewTabChange = vi.fn();
    const { rerender } = renderMeasurementModal({ onViewTabChange });

    expect(screen.getByText('Weight')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Calendar view' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );

    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(onViewTabChange).toHaveBeenCalledWith('list');

    rerender(
      <CalendarModal
        mode="measurement"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        measurementMetric="weight"
        measurementEntries={WEIGHT_ENTRIES}
        activeViewTab="list"
        onViewTabChange={onViewTabChange}
        onEditMeasurement={vi.fn()}
        onAddMeasurement={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'All (3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mar (2)' })).toBeInTheDocument();
  });

  it('renders complete legends including Selected and Empty for Weight and Heart Rate', () => {
    const { unmount } = renderMeasurementModal({ measurementMetric: 'weight' });
    expect(screen.getAllByText('Logged').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Selected')).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();
    unmount();

    renderMeasurementModal({
      measurementMetric: 'heartRate',
      measurementEntries: HEART_RATE_ENTRIES,
    });
    expect(screen.getByText('Manual')).toBeInTheDocument();
    expect(screen.getByText('Watch')).toBeInTheDocument();
    expect(screen.getByText('Estimated')).toBeInTheDocument();
    expect(screen.getByText('Selected')).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();
  });

  it('displays per-month entry counts in the month dropdown and quick-jumps from empty months', () => {
    const onMonthChange = vi.fn();
    // February 2026 (month 1) is empty between Jan (1) and Mar (2)
    renderMeasurementModal({
      currentMonth: 1,
      currentYear: 2026,
      onMonthChange,
    });

    expect(screen.getByText('No entries in February 2026')).toBeInTheDocument();
    const prevJump = screen.getByRole('button', { name: '← Jan (1)' });
    const nextJump = screen.getByRole('button', { name: 'Mar (2) →' });

    fireEvent.click(prevJump);
    expect(onMonthChange).toHaveBeenCalledWith(0, 2026);
    fireEvent.click(nextJump);
    expect(onMonthChange).toHaveBeenCalledWith(2, 2026);

    // Month dropdown displays counts
    fireEvent.click(screen.getByRole('button', { name: 'February' }));
    const janBtn = screen.getByRole('button', { name: /^Jan \d+$/ });
    const febBtn = screen.getByRole('button', { name: /^Feb \d+$/ });
    const marBtn = screen.getByRole('button', { name: /^Mar \d+$/ });
    expect(within(janBtn).getByText('1')).toBeInTheDocument();
    expect(within(febBtn).getByText('0')).toBeInTheDocument();
    expect(within(marBtn).getByText('2')).toBeInTheDocument();
  });

  it('previews logged and empty Weight days and routes edits and adds accurately', () => {
    const onEditMeasurement = vi.fn();
    const onAddMeasurement = vi.fn();
    renderMeasurementModal({ onEditMeasurement, onAddMeasurement });

    // Logged day: 2026-03-05 (74.3 kg, -0.5 kg vs prev)
    const loggedCell = screen
      .getAllByRole('button')
      .find((b) => b.getAttribute('data-measurement-date') === '2026-03-05');
    fireEvent.click(loggedCell!);

    expect(screen.getByText('74.3 kg')).toBeInTheDocument();
    expect(screen.getByText('-0.5 kg vs prev')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Edit weight entry for/ })
    );
    expect(onEditMeasurement).toHaveBeenCalledWith({
      date: '2026-03-05',
      weight: 74.3,
    });

    // Empty day: 2026-03-04
    const emptyCell = screen
      .getAllByRole('button')
      .find((b) => b.getAttribute('data-measurement-date') === '2026-03-04');
    fireEvent.click(emptyCell!);

    expect(screen.getByText('No weight entry logged')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Log weight entry for/ })
    );
    expect(onAddMeasurement).toHaveBeenCalledWith('2026-03-04');
  });

  it('handles Heart Rate manual edit vs watch/daily-only override and All/Manual list filter', () => {
    const onEditMeasurement = vi.fn();
    const onAddMeasurement = vi.fn();
    renderMeasurementModal({
      measurementMetric: 'heartRate',
      measurementEntries: HEART_RATE_ENTRIES,
      activeViewTab: 'list',
      onEditMeasurement,
      onAddMeasurement,
    });

    // All 3 rows visible initially
    expect(
      screen.getByRole('button', { name: 'resting reading on 2026-03-01' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'resting reading on 2026-03-02' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'resting reading on 2026-03-03' })
    ).toBeInTheDocument();

    // Tapping manual row -> onEditMeasurement(dateKey)
    fireEvent.click(
      screen.getByRole('button', { name: 'resting reading on 2026-03-01' })
    );
    expect(onEditMeasurement).toHaveBeenCalledWith('2026-03-01');

    // Tapping device row -> onAddMeasurement(dateKey) (override)
    fireEvent.click(
      screen.getByRole('button', { name: 'resting reading on 2026-03-02' })
    );
    expect(onAddMeasurement).toHaveBeenCalledWith('2026-03-02');

    // Tapping daily-only row (restingHr: null) -> onAddMeasurement(dateKey)
    fireEvent.click(
      screen.getByRole('button', { name: 'resting reading on 2026-03-03' })
    );
    expect(onAddMeasurement).toHaveBeenCalledWith('2026-03-03');

    // Filter to Manual only
    fireEvent.click(screen.getByRole('button', { name: 'Manual' }));
    expect(
      screen.getByRole('button', { name: 'resting reading on 2026-03-01' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'resting reading on 2026-03-02' })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'resting reading on 2026-03-03' })
    ).toBeNull();
  });

  it('switches list scope between All and current month', () => {
    renderMeasurementModal({ activeViewTab: 'list' });

    expect(
      screen.getByRole('button', { name: 'weight entry on 2026-01-10' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'weight entry on 2026-03-05' })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mar (2)' }));
    expect(
      screen.queryByRole('button', { name: 'weight entry on 2026-01-10' })
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'weight entry on 2026-03-05' })
    ).toBeInTheDocument();
  });

  it('locks layout dimensions across Cal/List switches with stacked header action and fixed-height bottom panel', () => {
    const { rerender } = renderMeasurementModal({
      activeViewTab: 'calendar',
    });

    const todayBtn = screen.getByRole('button', {
      name: 'Jump to current month',
    });
    const addBtnHidden = document.body.querySelector(
      'button[aria-label="Add weight entry"]'
    );
    expect(todayBtn).toHaveAttribute('aria-hidden', 'false');
    expect(todayBtn).toHaveAttribute('tabindex', '0');
    expect(addBtnHidden).toHaveAttribute('aria-hidden', 'true');
    expect(addBtnHidden).toHaveAttribute('tabindex', '-1');
    expect(todayBtn.parentElement).toHaveClass('grid');
    expect(document.body.querySelector('.h-\\[104px\\]')).toBeInTheDocument();

    const loggedCell = document.body.querySelector(
      '[data-measurement-date="2026-03-05"]'
    );
    const loggedDot = loggedCell?.querySelector('span[aria-hidden="true"]');
    expect(loggedDot).toHaveClass('absolute', 'top-1', 'right-1');

    rerender(
      <CalendarModal
        mode="measurement"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        measurementMetric="weight"
        measurementEntries={WEIGHT_ENTRIES}
        activeViewTab="list"
        onViewTabChange={vi.fn()}
        onEditMeasurement={vi.fn()}
        onAddMeasurement={vi.fn()}
      />
    );

    const addBtnVisible = screen.getByRole('button', {
      name: 'Add weight entry',
    });
    const todayBtnHidden = document.body.querySelector(
      'button[aria-label="Jump to current month"]'
    );
    expect(addBtnVisible).toHaveAttribute('aria-hidden', 'false');
    expect(addBtnVisible).toHaveAttribute('tabindex', '0');
    expect(todayBtnHidden).toHaveAttribute('aria-hidden', 'true');
    expect(todayBtnHidden).toHaveAttribute('tabindex', '-1');

    // Calendar pane stays mounted in flow with aria-hidden to hold exact modal height
    const hiddenCalendarPane = document.body.querySelector(
      'div[aria-hidden="true"]'
    );
    expect(hiddenCalendarPane).toBeInTheDocument();
    expect(
      screen.getByRole('group', { name: 'List date scope' })
    ).toBeInTheDocument();
  });
});

describe('CalendarModal (activity mode)', () => {
  const ACTIVITY_TRAINING_TYPES = {
    strength: { label: 'Strength Training', caloriesPerHour: 400 },
  };
  const ACTIVITY_CARDIO_TYPES = {
    running: {
      label: 'Running',
      met: { light: 7, moderate: 9.8, vigorous: 11.5 },
      ambulatory: true,
    },
  };
  const ACTIVITY_USER_DATA = {
    weight: 75,
    height: 175,
    age: 30,
    gender: 'male',
    stepGoal: 10000,
    epocEnabled: true,
  } as UserDataInput;

  const renderActivityModal = (props = {}) =>
    render(
      <CalendarModal
        mode="activity"
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        currentMonth={2}
        currentYear={2026}
        onMonthChange={vi.fn()}
        stepEntries={
          [
            { date: '2026-03-01' as DateKey, steps: 10500 },
            { date: '2026-03-02' as DateKey, steps: 5000 },
          ] as StepEntry[]
        }
        stepGoal={10000}
        trainingSessions={
          [
            {
              id: 1,
              date: '2026-03-01' as DateKey,
              type: 'strength',
              activeDurationSeconds: 3600,
              intensity: 'moderate',
            },
            {
              id: 2,
              date: '2026-03-03' as DateKey,
              type: 'strength',
              activeDurationSeconds: 2700,
              intensity: 'vigorous',
            },
          ] as TrainingSession[]
        }
        cardioSessions={
          [
            {
              id: 3,
              date: '2026-03-01' as DateKey,
              type: 'running',
              activeDurationSeconds: 1800,
              intensity: 'moderate',
            },
            {
              id: 4,
              date: '2026-03-04' as DateKey,
              type: 'running',
              activeDurationSeconds: 2400,
              intensity: 'light',
            },
          ] as CardioSession[]
        }
        trainingTypes={ACTIVITY_TRAINING_TYPES}
        cardioTypes={ACTIVITY_CARDIO_TYPES}
        userData={ACTIVITY_USER_DATA}
        onOpenActivityDay={vi.fn()}
        {...props}
      />
    );

  it('renders green step progress rim and blue/red/split session dots', () => {
    renderActivityModal();

    expect(screen.getByText('Activity')).toBeInTheDocument();
    expect(screen.getByText('Activity Summary')).toBeInTheDocument();

    const day1 = document.body.querySelector(
      '[data-activity-date="2026-03-01"]'
    );
    expect(
      day1!.querySelector('svg rect[data-part="progress"]')
    ).toHaveAttribute('stroke', 'rgb(var(--accent-green) / 1)');
    expect(
      day1!.querySelector('[data-session-dot="both"]')
    ).toBeInTheDocument();

    const day2 = document.body.querySelector(
      '[data-activity-date="2026-03-02"]'
    );
    expect(day2!.querySelector('svg rect[data-part="progress"]')).toBeTruthy();
    expect(day2!.querySelector('[data-session-dot]')).toBeNull();

    const day3 = document.body.querySelector(
      '[data-activity-date="2026-03-03"]'
    );
    expect(day3!.querySelector('svg')).toBeNull();
    expect(
      day3!.querySelector('[data-session-dot="training"]')
    ).toBeInTheDocument();

    const day4 = document.body.querySelector(
      '[data-activity-date="2026-03-04"]'
    );
    expect(day4!.querySelector('svg')).toBeNull();
    expect(
      day4!.querySelector('[data-session-dot="cardio"]')
    ).toBeInTheDocument();
  });

  it('renders unified all-pillar Activity Summary with no filter toggle', () => {
    renderActivityModal();

    expect(
      screen.queryByRole('group', { name: 'Activity calendar filter' })
    ).toBeNull();

    const grids = document.body.querySelectorAll('.grid-cols-2.grid-rows-2');
    const visibleGrid = Array.from(grids).find(
      (grid) => !grid.closest('[aria-hidden="true"]')
    );
    expect(visibleGrid).toBeTruthy();
    expect(visibleGrid!.children).toHaveLength(4);
    for (const tile of Array.from(visibleGrid!.children)) {
      expect(tile.querySelectorAll('p')).toHaveLength(3);
    }

    expect(
      within(visibleGrid as HTMLElement).getByText('Workouts')
    ).toBeInTheDocument();
    expect(
      within(visibleGrid as HTMLElement).getByText('Cardio')
    ).toBeInTheDocument();
    expect(
      within(visibleGrid as HTMLElement).getByText('Avg Steps')
    ).toBeInTheDocument();
    expect(
      within(visibleGrid as HTMLElement).getByText('Active Burn')
    ).toBeInTheDocument();
  });

  it('previews active and rest days with composition tiles and calls onOpenActivityDay', () => {
    const onOpenActivityDay = vi.fn();
    renderActivityModal({ onOpenActivityDay });

    fireEvent.click(
      document.body.querySelector('[data-activity-date="2026-03-01"]')!
    );

    const previewButton = screen.getByRole('button', {
      name: /Manage activity for/i,
    });
    expect(previewButton).toHaveTextContent('10,500');
    expect(previewButton).toHaveTextContent('105%');
    expect(previewButton).toHaveTextContent('Strength Training');
    expect(previewButton).toHaveTextContent('Running');
    expect(previewButton).toHaveTextContent('Burn Split');

    fireEvent.click(previewButton);
    expect(onOpenActivityDay).toHaveBeenCalledWith('2026-03-01');

    // Empty rest day shows rest state copy
    fireEvent.click(
      document.body.querySelector('[data-activity-date="2026-03-05"]')!
    );
    expect(
      within(previewButton).getByText('Rest day — no activity logged')
    ).toBeInTheDocument();
  });

  it('supports Cal | List toggle and opens ActivityDayModal when tapping a list row', () => {
    const onOpenActivityDay = vi.fn();
    renderActivityModal({ onOpenActivityDay });

    const viewToggle = screen.getByRole('group', {
      name: 'History view mode',
    });
    fireEvent.click(
      within(viewToggle).getByRole('button', { name: 'List view' })
    );

    expect(
      screen.getByRole('group', { name: 'List date scope' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Activity on 2026-03-04' })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Activity on 2026-03-01' })
    );
    expect(onOpenActivityDay).toHaveBeenCalledWith('2026-03-01');
  });
});
