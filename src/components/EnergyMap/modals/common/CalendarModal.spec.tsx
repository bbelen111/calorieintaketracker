import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CalendarModal } from './CalendarModal.tsx';
import type { StepEntry, WeightEntry } from '../../../../types/measurements.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type { DailySnapshot } from '../../../../types/snapshots.ts';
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

const renderLedgerModal = (props = {}) => render(ledgerModal(props));

const ledgerModal = (props = {}) => (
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

const getStatTile = (label: string) =>
  screen.getByText(label, { selector: 'p' }).closest('div') as HTMLElement;

const getDayPanel = (action: string) =>
  screen.getByText(action).closest('button') as HTMLButtonElement;

const getDayCell = (dateKey: string) =>
  document.body.querySelector(
    `button[data-date="${dateKey}"]`
  ) as HTMLButtonElement;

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

describe('CalendarModal (tracker mode) food panels', () => {
  const getDot = (dateKey: string) =>
    getDayCell(dateKey).querySelector('[data-dot]')?.getAttribute('data-dot') ??
    null;

  it('sums up the month against the saved targets', () => {
    renderTrackerModal();

    expect(screen.getByRole('heading', { name: 'Food' })).toBeInTheDocument();
    expect(screen.getByText('Month intake')).toBeInTheDocument();
    expect(screen.getByText('2 on target')).toBeInTheDocument();
    expect(screen.getByText('5/31 logged')).toBeInTheDocument();
    // Days 1, 2, 3 and 5 are judged: 2,122.5 eaten on average of 2,200.
    expect(getStatTile('Eaten, daily avg')).toHaveTextContent('2,138 kcal');
    expect(getStatTile('Eaten, daily avg')).toHaveTextContent('-78 vs target');
    expect(getStatTile('Protein, daily avg')).toHaveTextContent(
      '150 g28% of kcal'
    );
    expect(getStatTile('Carbs, daily avg')).toHaveTextContent('200 g · 37%');
    expect(getStatTile('Fats, daily avg')).toHaveTextContent('60 g · 25%');
  });

  it('leaves the target out of a month that was never judged', () => {
    renderTrackerModal({ dailySnapshots: {} });

    expect(screen.queryByText(/\d on target/)).toBeNull();
    expect(getStatTile('Eaten, daily avg')).not.toHaveTextContent('vs target');
  });

  it('dots days on target in green and over it in red, and dashes days without food', () => {
    const { unmount } = renderTrackerModal();

    expect(getDot('2026-03-01')).toBe('green');
    expect(getDot('2026-03-02')).toBe('red');
    expect(getDayCell('2026-03-02')).toHaveAccessibleName(/\(over target\)$/);
    expect(getDot('2026-03-03')).toBe('green');
    expect(getDot('2026-03-05')).toBeNull();
    expect(getDot('2026-03-06')).toBeNull();
    expect(getDayCell('2026-03-07')).toHaveClass('border-dashed');
    expect(getDayCell('2026-03-07')).toHaveAccessibleName(/no food logged/);
    expect(getDayCell('2026-03-06')).not.toHaveClass('border-dashed');
    unmount();

    renderTrackerModal({ onTargetTolerance: 50 });
    expect(getDot('2026-03-01')).toBe('green');
    expect(getDot('2026-03-03')).toBeNull();
  });

  it('draws the rim in blue whatever the verdict, and only on days with a target', () => {
    renderTrackerModal();
    const getRim = (dateKey: string) =>
      getDayCell(dateKey).querySelector('rect[data-part="progress"]');

    for (const dateKey of ['2026-03-01', '2026-03-02', '2026-03-05']) {
      expect(getRim(dateKey)).toHaveAttribute(
        'stroke',
        'rgb(var(--accent-blue) / 1)'
      );
      expect(getDayCell(dateKey)).toHaveClass('border-0');
    }
    expect(getRim('2026-03-02')).toHaveAttribute('stroke-dasharray', '100 100');
    // Food without a saved target, then no food at all.
    expect(getRim('2026-03-06')).toBeNull();
    expect(getRim('2026-03-07')).toBeNull();
  });

  it('shows a day with its distance from the target range and its macros', () => {
    renderTrackerModal();
    const panel = getDayPanel('Open in Tracker');

    clickCalendarDay(1);
    expect(panel).toHaveTextContent('2,180 kcalon target');
    expect(panel).toHaveTextContent('Target 2,100 – 2,300 kcal99%');
    expect(panel).toHaveTextContent('1 entry');
    expect(panel).toHaveTextContent('Protein150 g28% of kcal');
    expect(within(panel).getByText('99%')).toHaveClass('text-accent-green');

    clickCalendarDay(2);
    expect(panel).toHaveTextContent('140 over target');
    expect(within(panel).getByText('111%')).toHaveClass('text-accent-red');
    expect(panel.querySelector('[data-part="day-bar"]')).toHaveStyle({
      width: '100%',
    });

    clickCalendarDay(5);
    expect(panel).toHaveTextContent('350 under target');
    expect(within(panel).getByText('80%')).toHaveClass('text-accent-emerald');

    // Food, but no target of its own: never judged against the live one.
    clickCalendarDay(6);
    expect(panel).toHaveTextContent('No target saved');
    expect(panel).not.toHaveTextContent('2,100');
  });

  it('offers to log food on an empty day', () => {
    const onSelectDate = vi.fn();
    renderTrackerModal({ onSelectDate });

    clickCalendarDay(7);
    const panel = getDayPanel('Log food for this day');
    expect(panel).toHaveTextContent('No entries');
    expect(panel).toHaveTextContent('No food logged');
    fireEvent.click(panel);
    expect(onSelectDate).toHaveBeenCalledExactlyOnceWith('2026-03-07');
  });

  it('shows what is left to eat today and disables future dates', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 15, 12));
    try {
      const onSelectDate = vi.fn();
      renderTrackerModal({
        currentYear: 2026,
        currentMonth: 10,
        selectedDate: '2026-11-15',
        onSelectDate,
        dailySnapshots: {},
        nutritionData: {
          '2026-11-15': mealEntry(600),
          '2026-11-16': mealEntry(2200),
        },
      });

      clickCalendarDay(15);
      const panel = getDayPanel('Open in Tracker');
      expect(panel).toHaveTextContent('1,500 – 1,700 left to eat');
      expect(panel).toHaveTextContent('Target 2,100 – 2,300 kcal27%');
      expect(panel).toHaveTextContent('In progress');

      const futureCell = getDayCell('2026-11-16');
      expect(futureCell).toBeDisabled();
      expect(futureCell).toHaveClass(
        'bg-surface-highlight/30',
        'border-border/55'
      );
      expect(futureCell.querySelector('rect, [data-dot]')).toBeNull();
      fireEvent.click(futureCell);
      expect(panel).toHaveTextContent('In progress');
      expect(onSelectDate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('highlights the day being looked at, not the day open in the Tracker', () => {
    renderTrackerModal();

    expect(getDayCell('2026-03-01')).toHaveAttribute('aria-pressed', 'false');
    clickCalendarDay(2);
    expect(getDayCell('2026-03-01')).toHaveAttribute('aria-pressed', 'false');
    expect(getDayCell('2026-03-02')).toHaveAttribute('aria-pressed', 'true');
    expect(getDayCell('2026-03-02')).toHaveClass('ring-accent-blue');
  });

  it('opens Calorie Stats from the footer, also with a day or the list open', () => {
    const onOpenStats = vi.fn();
    renderTrackerModal({ onOpenStats });

    const openStats = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Calorie Stats' }));
    openStats();
    clickCalendarDay(1);
    openStats();
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    openStats();
    expect(onOpenStats).toHaveBeenCalledTimes(3);
  });

  it('keeps the day panel mounted but out of reach before the first tap', () => {
    renderTrackerModal();

    const panel = getDayPanel('Open in Tracker');
    expect(panel).toHaveAttribute('aria-hidden', 'true');
    expect(panel).toHaveAttribute('tabindex', '-1');
  });
});

describe('CalendarModal (tracker mode) list view', () => {
  const openList = () =>
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));

  it('lists the days with food and opens one in the Tracker', () => {
    const onSelectDate = vi.fn();
    const onClose = vi.fn();
    renderTrackerModal({ onSelectDate, onClose });
    openList();

    const rows = screen.getAllByRole('button', {
      name: /^Open .* in Tracker$/,
    });
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(
      ['06', '05', '03', '02', '01'].map(
        (day) => `Open 2026-03-${day} in Tracker`
      )
    );
    expect(rows[0]).toHaveTextContent('2,200 kcal');
    expect(rows[0]).toHaveTextContent('no target saved');
    expect(rows[1]).toHaveTextContent('1,750 kcal');
    expect(rows[1]).toHaveTextContent('350 under');
    expect(rows[2]).toHaveTextContent('2,120 kcal');
    expect(rows[2]).toHaveTextContent('on target');
    expect(rows[3]).toHaveTextContent(
      '150 g protein · 200 g carbs · 60 g fats'
    );
    expect(rows[3]).toHaveTextContent('2,440 kcal');
    expect(rows[3]).toHaveTextContent('140 over');

    fireEvent.click(rows[3]);
    expect(onSelectDate).toHaveBeenCalledExactlyOnceWith('2026-03-02');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the energy unit on a today row too', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 2, 2, 12));
    try {
      renderTrackerModal();
      openList();
      const [today] = screen.getAllByRole('button', {
        name: /^Open .* in Tracker$/,
      });
      expect(today).toHaveTextContent('today');
      expect(today).toHaveTextContent('2,440 kcal');
      expect(today).toHaveTextContent('so far');
    } finally {
      vi.useRealTimers();
    }
  });

  it('always starts on the calendar and leaves the shared view alone', () => {
    const onViewTabChange = vi.fn();
    renderTrackerModal({ activeViewTab: 'list', onViewTabChange });

    expect(
      screen.getByRole('button', { name: 'Calendar view' })
    ).toHaveAttribute('aria-pressed', 'true');
    openList();
    expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(onViewTabChange).not.toHaveBeenCalled();
  });

  it('opens the month in the list from the month panel', () => {
    renderTrackerModal();
    fireEvent.click(screen.getByRole('button', { name: 'View 5 in List' }));
    expect(screen.getByRole('button', { name: 'Mar (5)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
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
    // The first Enter looks at the day, the second opens it.
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onSelectDate).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Enter' });

    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith('2026-11-15');
  });

  it('writes the current day number in blue until the day is selected', () => {
    renderTrackerModal({
      currentYear: 2026,
      currentMonth: 10,
      nutritionData: {},
      dailySnapshots: {},
    });
    const todayNumber = getDayCell('2026-11-15').querySelector('span.text-sm');

    expect(todayNumber).toHaveClass('text-accent-blue');
    fireEvent.click(getDayCell('2026-11-15'));
    expect(todayNumber).toHaveClass('text-foreground');
  });

  it('jumps to today and shows it, without leaving the calendar', () => {
    const onMonthChange = vi.fn();
    const onSelectDate = vi.fn();
    const onClose = vi.fn();
    renderTrackerModal({ onMonthChange, onSelectDate, onClose });

    fireEvent.click(
      screen.getByRole('button', { name: 'Jump to current month' })
    );
    expect(onMonthChange).toHaveBeenCalledWith(10, 2026);
    expect(
      screen.getByRole('button', { name: /^Log food for .*15/ })
    ).toHaveAttribute('aria-hidden', 'false');
    expect(onSelectDate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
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

    const octBtn = screen.getByRole('button', { name: 'Oct 0' });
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
      expect(screen.queryByRole('button', { name: 'Oct 0' })).toBeNull()
    );
  });
});

describe('CalendarModal (ledger mode) header actions', () => {
  it('links to Rolling Energy Balance from the month panel instead of a header button', () => {
    const onOpenRollingBalance = vi.fn();
    const { rerender } = renderLedgerModal({ onOpenRollingBalance });

    expect(
      screen.getByRole('heading', { name: 'Daily Balance' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stats' })).toBeNull();
    const link = screen.getByRole('button', { name: 'Rolling balance' });
    fireEvent.click(link);
    expect(onOpenRollingBalance).toHaveBeenCalledTimes(1);

    // Behind a selected day the link leaves the tab order.
    rerender(ledgerModal({ onOpenRollingBalance, selectedDate: '2026-03-01' }));
    expect(link).toHaveAttribute('tabindex', '-1');
  });

  it('opens Rolling Energy Balance from the footer, also with a day or the list open', () => {
    const onOpenRollingBalance = vi.fn();
    renderLedgerModal({ onOpenRollingBalance });

    const openRolling = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Rolling Balance' }));
    openRolling();
    clickCalendarDay(1);
    openRolling();
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    openRolling();
    expect(onOpenRollingBalance).toHaveBeenCalledTimes(3);
  });

  it('keeps the Rolling Balance footer shortcut out of other modes', () => {
    const onOpenRollingBalance = vi.fn();
    renderTrackerModal({ onOpenRollingBalance });
    expect(
      screen.queryByRole('button', { name: 'Rolling Balance' })
    ).toBeNull();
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

  it('keeps the day panel mounted and hidden, with every line in place, before a selection', () => {
    renderLedgerModal();

    const panel = getDayPanel('View day summary');
    expect(panel).toHaveAttribute('aria-hidden', 'true');
    expect(panel).toHaveAttribute('tabindex', '-1');
    const lines = () => panel.querySelectorAll('p').length;
    const before = lines();

    // A selected day fills the same lines, so the panel cannot change height.
    cleanup();
    renderLedgerModal({ selectedDate: '2026-03-02' });
    expect(getDayPanel('View day summary').querySelectorAll('p')).toHaveLength(
      before
    );
  });

  it('displays deficits as negative and surpluses as positive in both panels', () => {
    const { rerender } = renderLedgerModal({
      selectedDate: '2026-03-02',
      dailySnapshots: {
        '2026-03-01': snapshotDay('2026-03-01', 300),
        '2026-03-02': snapshotDay('2026-03-02', 500), // -200 against -300
      },
    });

    expect(getStatTile('Balance')).toHaveTextContent('-800 kcal');
    expect(getStatTile('Balance')).toHaveTextContent('-400 a day');
    expect(getDayPanel('View day summary')).toHaveTextContent('-500 kcal');
    expect(getDayPanel('View day summary')).toHaveTextContent(
      'deficit · -200 vs target'
    );
    expect(getStatTile('Month so far')).toHaveTextContent('-800');

    rerender(
      ledgerModal({
        selectedDate: '2026-03-01',
        dailySnapshots: {
          '2026-03-01': snapshotDay('2026-03-01', -450, {
            goalAtSnapshot: 'bulking',
            goalTarget: -300,
          }),
        },
      })
    );
    expect(getStatTile('Balance')).toHaveTextContent('+450 kcal');
    expect(getDayPanel('View day summary')).toHaveTextContent(
      'surplus · +150 vs target'
    );
  });

  it('fills the day bar to the calorie target, in the Tracker colours', () => {
    const at = (selectedDate: string) => {
      cleanup();
      renderLedgerModal({ selectedDate, dailySnapshots: MARCH_SNAPSHOTS });
      const panel = getDayPanel('View day summary');
      return {
        panel,
        bar: panel.querySelector<HTMLElement>('[data-part="day-bar"]')!,
      };
    };

    const hit = at('2026-03-01');
    expect(hit.panel).toHaveTextContent('Eaten 2,180 of 2,100 – 2,300');
    expect(hit.panel).toHaveTextContent('99%');
    expect(hit.bar).toHaveClass('bg-accent-green');

    const over = at('2026-03-02');
    expect(over.panel).toHaveTextContent('111%');
    expect(over.bar).toHaveClass('bg-accent-red');
    expect(over.bar).toHaveStyle({ width: '100%' });

    const under = at('2026-03-05');
    expect(under.panel).toHaveTextContent('80%');
    expect(under.bar).toHaveClass('bg-accent-emerald');
  });

  it('colours cells by balance, dots the ones on target, and dashes days without food', () => {
    renderLedgerModal();

    const hit = getDayCell('2026-03-01');
    expect(hit).toHaveClass('bg-accent-red/10');
    expect(hit.querySelector('[data-dot="green"]')).toBeInTheDocument();
    expect(hit).toHaveAccessibleName(/\(deficit, on target\)$/);
    expect(hit).toHaveTextContent(/^1$/); // the date is the cell's only figure

    const miss = getDayCell('2026-03-02');
    expect(miss).toHaveClass('bg-accent-red/10');
    expect(miss.querySelector('[data-dot]')).toBeNull();

    const noFood = getDayCell('2026-03-04');
    expect(noFood).toBeEnabled();
    expect(noFood).toHaveClass('border-dashed');
    expect(noFood).not.toHaveClass('bg-accent-red/10');

    expect(getDayCell('2026-03-05')).toBeDisabled();
    // Days outside the month keep their small month name.
    expect(
      screen.getAllByRole('button', { name: /outside current month/ })[0]
    ).toHaveTextContent(/Apr|Feb/);
  });

  it('previews a day without food without a fake deficit', () => {
    renderLedgerModal({ selectedDate: '2026-03-04' });

    const panel = getDayPanel('View day summary');
    const note = within(panel).getByText('No food logged');
    expect(note.previousElementSibling).toHaveTextContent('—');
    expect(note.previousElementSibling).toHaveClass('text-muted');
    expect(panel).toHaveTextContent('Eaten 0 of 2,100 – 2,300');
    expect(getStatTile('Burned')).toHaveTextContent('2,500');
    expect(panel).not.toHaveTextContent('-2,500');
  });

  it('shows dashes for intake and balance when a month has only intake: 0 snapshots', () => {
    renderLedgerModal({
      dailySnapshots: {
        '2026-03-04': snapshotDay('2026-03-04', 2500, { intake: 0 }),
      },
    });

    expect(getStatTile('Balance')).toHaveTextContent('—');
    expect(getStatTile('Eaten, daily avg')).toHaveTextContent('—');
    expect(getStatTile('Burned, daily avg')).toHaveTextContent('2,500');
    expect(screen.queryByText(/-2,500/)).toBeNull();
  });

  it('shows the Custom TDEE Modifier chip when recorded', () => {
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

    expect(getDayPanel('View day summary')).toHaveTextContent('+10%');
  });

  it('compares the weight change with the expected one only in a well-logged month', () => {
    const month = (loggedDays: number) =>
      Object.fromEntries(
        Array.from({ length: loggedDays }, (_, index) => {
          const date = `2026-03-${String(index + 1).padStart(2, '0')}`;
          return [date, snapshotDay(date, 300)];
        })
      );
    const readings = {
      weightEntries: [
        { date: '2026-03-01', weight: 82.9 },
        { date: '2026-03-30', weight: 82 },
      ],
      bodyFatEntries: [
        { date: '2026-03-01', bodyFat: 18.6 },
        { date: '2026-03-30', bodyFat: 17.8 },
      ],
    };
    const { rerender } = renderLedgerModal({
      ...readings,
      dailySnapshots: month(31),
      selectedDate: '2026-03-30',
    });

    const tile = getStatTile('Weight change');
    expect(tile).toHaveTextContent('-0.9 kg -0.8% BF');
    expect(tile).toHaveTextContent('-1.2 kg expected');
    expect(getStatTile('Weight')).toHaveTextContent('82 kg17.8% BF');

    rerender(
      ledgerModal({
        ...readings,
        dailySnapshots: month(20),
        bodyFatTrackingEnabled: false,
      })
    );
    expect(tile).toHaveTextContent('-0.9 kg');
    expect(tile).toHaveTextContent('82.5 kg average');
    expect(tile).not.toHaveTextContent('BF');

    rerender(
      ledgerModal({
        dailySnapshots: month(31),
        weightEntries: [readings.weightEntries[0]],
      })
    );
    expect(tile).toHaveTextContent('—82.9 kg average');
  });
});

describe('CalendarModal (ledger mode) list view', () => {
  const getRows = () =>
    screen.getAllByRole('button', { name: /^Day summary for / });

  it('lists each day with its balance and the running month total', () => {
    renderLedgerModal({ activeViewTab: 'list' });

    const rows = getRows();
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Day summary for 2026-03-04',
      'Day summary for 2026-03-03',
      'Day summary for 2026-03-02',
      'Day summary for 2026-03-01',
    ]);
    expect(rows[0]).toHaveTextContent('No food logged');
    expect(rows[0]).toHaveTextContent('—-850 so far');
    expect(rows[0]).not.toHaveTextContent('on target');
    expect(rows[1]).toHaveTextContent('on target');
    expect(rows[1]).toHaveTextContent('-380 kcal-850 so far');
    expect(rows[2]).not.toHaveTextContent('on target');
    expect(rows[3]).toHaveTextContent('eaten ·');
    expect(rows[3]).toHaveTextContent('-320 kcal-320 so far');
  });

  it('gives today no balance until it is over', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-03T12:00:00'));
    try {
      renderLedgerModal({ activeViewTab: 'list' });
      const [today] = getRows();
      expect(today).toHaveTextContent('today');
      expect(today).toHaveTextContent('—-470 so far');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the day from its row, and leaves the keyboard to the rows', () => {
    const onOpenDayDetail = vi.fn();
    const onSelectDay = vi.fn();
    renderLedgerModal({
      activeViewTab: 'list',
      selectedDate: '2026-03-01',
      onOpenDayDetail,
      onSelectDay,
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Day summary for 2026-03-02' })
    );
    expect(onOpenDayDetail).toHaveBeenCalledExactlyOnceWith('2026-03-02');

    // The hidden grid must not swallow the row's own Enter.
    const isUnhandled = fireEvent.keyDown(getRows()[0], { key: 'Enter' });
    expect(isUnhandled).toBe(true);
    expect(onOpenDayDetail).toHaveBeenCalledTimes(1);
    expect(onSelectDay).not.toHaveBeenCalled();
  });

  it('keeps Today in the header, which returns to the calendar', () => {
    const onViewTabChange = vi.fn();
    const onMonthChange = vi.fn();
    renderLedgerModal({
      activeViewTab: 'list',
      onViewTabChange,
      onMonthChange,
    });

    expect(screen.queryByText('Add')).toBeNull();
    const today = screen.getByRole('button', { name: 'Jump to current month' });
    expect(today).toHaveAttribute('tabindex', '0');
    fireEvent.click(today);
    expect(onViewTabChange).toHaveBeenCalledExactlyOnceWith('calendar');
    expect(onMonthChange).toHaveBeenCalledTimes(1);
  });

  it('opens on the month from the month panel, with the same count', () => {
    renderLedgerModal({
      dailySnapshots: {
        ...LEDGER_SNAPSHOTS,
        '2026-02-10': snapshotDay('2026-02-10', 300),
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'View 4 in List' }));
    expect(getRows()).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Mar (4)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: 'All (5)' }));
    expect(getRows()).toHaveLength(5);
  });

  it('shows the month, not a day selected in another month', () => {
    const { rerender } = renderLedgerModal({ selectedDate: '2026-03-01' });
    const panel = getDayPanel('View day summary');
    expect(panel).toHaveAttribute('aria-hidden', 'false');

    rerender(ledgerModal({ selectedDate: '2026-03-01', currentMonth: 1 }));
    expect(panel).toHaveAttribute('aria-hidden', 'true');
  });

  it('jumps from an empty month to the nearest one with days', () => {
    const onMonthChange = vi.fn();
    const onSelectDay = vi.fn();
    renderLedgerModal({ currentMonth: 4, onMonthChange, onSelectDay });

    fireEvent.click(screen.getByRole('button', { name: '← Mar (4)' }));
    expect(onMonthChange).toHaveBeenCalledExactlyOnceWith(2, 2026);
    expect(onSelectDay).toHaveBeenCalledExactlyOnceWith(null);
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
    expect(getStatTile('Balance')).toHaveTextContent('-850 kcal');
    // Today's cell stays neutral until its balance is final.
    expect(getDayCell('2026-03-05').className).not.toMatch(/accent-red|dashed/);
  });

  it('shows what is left to eat today, against the live target', () => {
    vi.setSystemTime(new Date(2026, 2, 5, 12));
    renderLedgerModal({
      selectedDate: '2026-03-05',
      liveTargetCalories: 2000,
      dailySnapshots: {
        ...LEDGER_SNAPSHOTS,
        '2026-03-05': snapshotDay('2026-03-05', 2200), // 300 eaten
      },
    });

    const panel = getDayPanel('View day summary');
    expect(panel).toHaveTextContent('In progress');
    expect(panel).toHaveTextContent('1,600 – 1,800 kcal remaining');
    expect(panel).toHaveTextContent('Eaten 300 of 1,900 – 2,100');
    expect(getStatTile('Month so far')).toHaveTextContent('-850');
  });

  it('averages the food calendar over finished days only', () => {
    vi.setSystemTime(new Date(2026, 2, 3, 12));
    const nutritionData = {
      '2026-03-01': mealEntry(2000),
      '2026-03-02': mealEntry(2200),
      '2026-03-03': mealEntry(300),
    };
    const { unmount } = renderTrackerModal({ nutritionData });
    expect(getStatTile('Eaten, daily avg')).toHaveTextContent('2,100 kcal');
    expect(screen.getByText('2/2 logged')).toBeInTheDocument();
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
    expect(screen.queryByText(/\/\d+ logged$/)).toBeNull();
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

    expect(
      screen.getByRole('button', { name: 'View 1 in List' })
    ).toBeInTheDocument();
    expect(getStatTile('Workouts')).toHaveTextContent('1 · 1h');
    expect(getStatTile('Steps, daily avg')).toHaveTextContent('—');
    expect(getStatTile('Active burn')).toHaveTextContent('—');
    expect(screen.queryByText(/\d active$/)).toBeNull();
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
    const janBtn = screen.getByRole('button', { name: 'Jan 0' });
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

  it('leaves the keys to a sheet stacked on top of it', () => {
    const onOpenDayDetail = vi.fn();
    render(
      <>
        {ledgerModal({ selectedDate: '2026-03-01', onOpenDayDetail })}
        <div role="dialog">
          <button type="button">In the sheet</button>
        </div>
      </>
    );
    const isUnhandled = fireEvent.keyDown(screen.getByText('In the sheet'), {
      key: 'Enter',
    });
    expect(isUnhandled).toBe(true);
    expect(onOpenDayDetail).not.toHaveBeenCalled();
  });

  it('applies unified p-5 modal padding and mt-5 Close button spacing in both modes', () => {
    const { unmount } = renderTrackerModal();
    const trackerClose = screen.getByRole('button', { name: 'Close' });
    expect(trackerClose.parentElement).toHaveClass('mt-5');
    expect(trackerClose.parentElement!.parentElement).toHaveClass('p-5');
    unmount();

    renderLedgerModal();
    const ledgerClose = screen.getByRole('button', { name: 'Close' });
    expect(ledgerClose.parentElement).toHaveClass('mt-5');
    expect(ledgerClose.parentElement!.parentElement).toHaveClass('p-5');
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

  it('rims steps blue below the goal and green at it, with session dots', () => {
    renderActivityModal();

    expect(screen.getByRole('heading', { name: 'Activity' })).toBeVisible();
    const rim = (dateKey: string) =>
      getDayCell(dateKey).querySelector('svg rect[data-part="progress"]');
    const dot = (dateKey: string) =>
      getDayCell(dateKey).querySelector('[data-dot]')?.getAttribute('data-dot');

    expect(rim('2026-03-01')).toHaveAttribute(
      'stroke',
      'rgb(var(--accent-green) / 1)'
    );
    expect(rim('2026-03-02')).toHaveAttribute(
      'stroke',
      'rgb(var(--accent-blue) / 1)'
    );
    expect(rim('2026-03-03')).toBeNull();
    expect(
      ['01', '02', '03', '04'].map((day) => dot(`2026-03-${day}`))
    ).toEqual(['split', undefined, 'blue', 'red']);
  });

  it('sums the month in four tiles and links to the Step Tracker and the list', () => {
    const onOpenStepTracker = vi.fn();
    renderActivityModal({ onOpenStepTracker });

    expect(screen.getByText('Month activity')).toBeInTheDocument();
    expect(getStatTile('Active burn')).toHaveTextContent(/kcal.* a day/);
    expect(getStatTile('Steps, daily avg')).toHaveTextContent('7,750');
    expect(getStatTile('Workouts')).toHaveTextContent('2 · 1h 45m');

    fireEvent.click(screen.getByRole('button', { name: 'Step tracker' }));
    expect(onOpenStepTracker).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'View 4 in List' }));
    expect(
      screen.getByRole('group', { name: 'List date scope' })
    ).toBeInTheDocument();
  });

  it('previews active and rest days in the same panel and opens the day', () => {
    const onOpenActivityDay = vi.fn();
    renderActivityModal({ onOpenActivityDay });

    fireEvent.click(getDayCell('2026-03-01'));
    const panel = screen.getByRole('button', { name: /Manage activity for/i });
    expect(panel).toHaveTextContent('active · 1h 30m of sessions');
    expect(panel).toHaveTextContent('Steps 10,500 of 10,000');
    expect(panel).toHaveTextContent('105%');
    expect(panel).toHaveTextContent('Workout + Cardio');
    expect(getStatTile('Workout')).toHaveTextContent('Strength Training1h');
    expect(getStatTile('Distance')).toHaveTextContent(/km$/);
    const lines = panel.querySelectorAll('p').length;

    fireEvent.click(panel);
    expect(onOpenActivityDay).toHaveBeenCalledWith('2026-03-01');

    fireEvent.click(getDayCell('2026-03-05'));
    expect(panel).toHaveTextContent('No activity logged');
    expect(panel).toHaveTextContent('Steps 0 of 10,000');
    expect(panel.querySelectorAll('p')).toHaveLength(lines);
  });

  it('counts several sessions of a kind and shows floors under the distance', () => {
    const run = (id: number) => ({
      id,
      date: '2026-03-02' as DateKey,
      type: 'running',
      activeDurationSeconds: 1800,
      intensity: 'light',
    });
    renderActivityModal({
      stepEntries: [
        { date: '2026-03-02' as DateKey, steps: 5000, flightsClimbed: 12 },
      ],
      trainingSessions: [],
      cardioSessions: [run(1), run(2)],
    });

    fireEvent.click(getDayCell('2026-03-02'));
    const panel = screen.getByRole('button', { name: /Manage activity for/i });
    expect(panel).toHaveTextContent('2 sessions1h');
    expect(getStatTile('Distance')).toHaveTextContent(/km12 floors$/);

    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(
      screen.getByRole('button', { name: 'Activity on 2026-03-02' })
    ).toHaveTextContent('5,000 steps · 2 cardio');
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

describe('CalendarModal unselecting a day by tapping outside the panel', () => {
  const getPanel = (name: RegExp) =>
    screen.getByRole('button', { name, hidden: true });
  // Measurement cells carry their date in an attribute of their own.
  const getCell = (dateKey: string) =>
    document.body.querySelector(
      `[data-date="${dateKey}"], [data-measurement-date="${dateKey}"]`
    ) as HTMLButtonElement;
  const tapOutside = () => fireEvent.click(screen.getByText('W'));

  it.each([
    [
      'tracker',
      () => renderTrackerModal(),
      /^(Open .* in Tracker|Log food for )/,
    ],
    ['measurement', () => renderMeasurementModal(), /^(Edit|Log) .* for /],
    [
      'activity',
      () =>
        render(
          <CalendarModal
            mode="activity"
            isOpen
            isClosing={false}
            onClose={vi.fn()}
            currentMonth={2}
            currentYear={2026}
            onMonthChange={vi.fn()}
          />
        ),
      /^Manage activity for /,
    ],
  ])(
    'puts the month panel back in %s mode',
    (_mode, renderModal, panelName) => {
      renderModal();
      const cell = getCell('2026-03-02');
      fireEvent.click(cell);
      const panel = getPanel(panelName);
      expect(panel).toHaveAttribute('aria-hidden', 'false');

      tapOutside();
      expect(panel).toHaveAttribute('aria-hidden', 'true');
      // The focus ring must not make the day look selected still.
      expect(cell).not.toHaveClass('ring-2');

      // Arrow keys go on from the day that was unselected.
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      expect(getCell('2026-03-03')).toHaveClass('ring-2');
    }
  );

  it('clears the Ledger day, but not from its panel, a control or the list', () => {
    const onSelectDay = vi.fn();
    const props = { onSelectDay, selectedDate: '2026-03-02' as DateKey };
    const { rerender } = render(ledgerModal(props));

    fireEvent.click(getPanel(/^Open day summary for /));
    fireEvent.click(screen.getByRole('button', { name: 'March' }));
    const monthPopup = screen.getByRole('button', { name: /^Jan/ })
      .parentElement as HTMLElement;
    fireEvent.click(monthPopup);
    fireEvent.click(screen.getByTestId('calendar-subpicker-backdrop'));
    expect(onSelectDay).not.toHaveBeenCalled();

    rerender(ledgerModal({ ...props, activeViewTab: 'list' }));
    fireEvent.click(screen.getByRole('heading', { name: 'Daily Balance' }));
    expect(onSelectDay).not.toHaveBeenCalled();

    rerender(ledgerModal({ ...props, activeViewTab: 'calendar' }));
    tapOutside();
    expect(onSelectDay).toHaveBeenCalledExactlyOnceWith(null);
  });
});
