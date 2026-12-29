import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrackerQuickDatePopover } from './TrackerQuickDatePopover.tsx';
import { closeTopmostStackedModal } from '../../../utils/visuals/modalStack.ts';
import type { DateKey } from '../../../types/primitives.ts';

const TODAY_KEY = '2026-12-12' as DateKey;

const meal = (calories: number) => ({
  lunch: [{ id: 1, name: 'Meal', calories, protein: 0, carbs: 0, fats: 0 }],
});

const renderPopover = (overrides = {}) => {
  const props = {
    isOpen: true,
    onClose: vi.fn(),
    anchorRef: { current: null },
    selectedDate: '2026-12-12' as DateKey,
    todayKey: TODAY_KEY,
    onSelectDate: vi.fn(),
    nutritionData: {},
    dailySnapshots: {},
    liveTargetCalories: 2500,
    reducedMotion: true,
    ...overrides,
  };
  return { ...render(<TrackerQuickDatePopover {...props} />), props };
};

describe('TrackerQuickDatePopover', () => {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
  });

  it('renders a 6-week (42-cell) grid with ghost labels and Sunday accent', () => {
    renderPopover();

    const dialog = screen.getByRole('dialog', { name: 'Quick date picker' });
    const dayButtons = dialog.querySelectorAll('button[data-date]');
    expect(dayButtons).toHaveLength(31);

    // Adjacent-month ghost cells complete the 42-cell grid (Nov + Jan for Dec 2026).
    const grid = dayButtons[0].parentElement;
    expect(grid!.children).toHaveLength(42);
    expect(within(grid!).getAllByText('Nov')).toHaveLength(2);
    expect(within(grid!).getAllByText('Jan')).toHaveLength(9);

    // Sunday weekday header uses red accent.
    const weekdayLabels = within(dialog).getAllByText(/^[SMTWF]$/);
    expect(weekdayLabels[0]).toHaveClass('text-accent-red');
    expect(weekdayLabels[1]).toHaveClass('text-muted');
  });

  it('selects a past day in one tap and ignores future days', () => {
    const { props } = renderPopover();

    const dec10 = screen.getByRole('button', { name: /December 10, 2026/ });
    fireEvent.click(dec10);

    expect(props.onSelectDate).toHaveBeenCalledWith('2026-12-10');
    expect(props.onClose).toHaveBeenCalledTimes(1);

    const dec20 = screen.getByRole('button', { name: /December 20, 2026/ });
    expect(dec20).toBeDisabled();
    fireEvent.click(dec20);
    expect(props.onSelectDate).toHaveBeenCalledTimes(1);
  });

  it('draws intake rims, target dots and dashed days like the food calendar', () => {
    const saved = { tdee: 2500, goalTarget: 300, goalAtSnapshot: 'cutting' };
    renderPopover({
      selectedDate: '2026-12-12',
      nutritionData: {
        '2026-12-07': meal(2600), // above 2100 - 2300
        '2026-12-08': meal(2150), // inside 2100 - 2300
        '2026-12-10': meal(1100), // 50% of saved 2200
        '2026-12-11': meal(1500), // no saved snapshot -> no rim
        '2026-12-12': meal(1000), // 40% of live 2500 (selected)
      },
      dailySnapshots: {
        '2026-12-07': saved,
        '2026-12-08': saved,
        '2026-12-10': saved,
      },
      liveTargetCalories: 2500,
      onTargetTolerance: 100,
    });

    const progressOf = (dateKey: string) => {
      const btn = document.querySelector(`button[data-date="${dateKey}"]`);
      const rect = btn?.querySelector('rect[data-part="progress"]');
      return rect
        ? [rect.getAttribute('stroke-dasharray'), rect.getAttribute('stroke')]
        : null;
    };

    expect(progressOf('2026-12-10')).toEqual([
      '50 100',
      'rgb(var(--accent-blue) / 1)',
    ]);
    expect(progressOf('2026-12-12')).toEqual([
      '40 100',
      'rgb(var(--accent-blue-light) / 1)',
    ]);
    expect(progressOf('2026-12-11')).toBeNull();
    expect(progressOf('2026-12-09')).toBeNull();
    expect(progressOf('2026-12-15')).toBeNull();

    // Progress-rimmed tiles use border-0 + concentric rx so the rim IS the outline;
    // unrimmed tiles keep border-2.
    const dec10Btn = document.querySelector('button[data-date="2026-12-10"]');
    const dec12Btn = document.querySelector('button[data-date="2026-12-12"]');
    const dec11Btn = document.querySelector('button[data-date="2026-12-11"]');
    const dec09Btn = document.querySelector('button[data-date="2026-12-09"]');
    expect(dec10Btn).toHaveClass('border-0');
    expect(dec10Btn).not.toHaveClass('border-2');
    expect(dec12Btn).toHaveClass('border-0');
    expect(dec12Btn).not.toHaveClass('border-2');
    expect(
      dec10Btn!.querySelector('rect[data-part="progress"]')!.getAttribute('rx')
    ).toBe('5.75');
    expect(dec11Btn).toHaveClass('border-2');
    expect(dec09Btn).toHaveClass('border-2');

    const dots = [
      ...document.querySelectorAll('[data-testid="quick-date-target-dot"]'),
    ];
    expect(
      dots.map((dot) => dot.closest('button')?.getAttribute('data-date'))
    ).toEqual(['2026-12-07', '2026-12-08']);
    expect(dots[0]).toHaveClass('bg-accent-red');
    expect(dots[0].closest('button')).toHaveAccessibleName(/\(over target\)$/);
    expect(dots[1]).toHaveClass('bg-accent-green');

    // Finished without food; food without a target is a plain day.
    expect(dec09Btn).toHaveClass('border-dashed');
    expect(dec09Btn).toHaveAccessibleName(/no food logged/);
    expect(dec11Btn).not.toHaveClass('border-dashed');
  });

  it('navigates months via arrows, month/year sub-pickers, and Today shortcut', async () => {
    const { props } = renderPopover({
      selectedDate: '2026-12-10',
      nutritionData: {
        '2026-12-10': meal(1500),
        '2026-11-15': meal(1800),
      },
    });

    const dialog = screen.getByRole('dialog', { name: 'Quick date picker' });
    expect(within(dialog).getByText('1 day logged')).toBeInTheDocument();

    const nextBtn = within(dialog).getByRole('button', { name: 'Next month' });
    expect(nextBtn).toBeDisabled();

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Previous month' })
    );
    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: 'Select month' })
      ).toHaveTextContent('November')
    );
    expect(nextBtn).not.toBeDisabled();

    // Open Month sub-picker and pick October; future months stay disabled.
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Select month' })
    );
    const octBtn = within(dialog).getByRole('button', { name: 'Oct' });
    expect(octBtn).not.toBeDisabled();
    fireEvent.click(octBtn);
    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: 'Select month' })
      ).toHaveTextContent('October')
    );

    // Open Year sub-picker and switch to 2025; Dec becomes selectable.
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Select year' })
    );
    fireEvent.click(within(dialog).getByRole('button', { name: '2025' }));
    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: 'Select year' })
      ).toHaveTextContent('2025')
    );

    // Today chip jumps straight to todayKey and closes.
    const todayBtn = within(dialog).getByRole('button', { name: 'Today' });
    fireEvent.click(todayBtn);
    expect(props.onSelectDate).toHaveBeenCalledWith(TODAY_KEY);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('shows On today when already viewing today in the current month', () => {
    renderPopover({ selectedDate: TODAY_KEY });

    const dialog = screen.getByRole('dialog', { name: 'Quick date picker' });
    expect(within(dialog).getByText('On today')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Today' })).toBeNull();
  });

  it('closes on backdrop click, Escape key, and hardware back stack dismissal', () => {
    const onClose = vi.fn();
    renderPopover({ onClose });

    fireEvent.click(screen.getByTestId('quick-date-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);

    let consumed = false;
    act(() => {
      consumed = closeTopmostStackedModal();
    });
    expect(consumed).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('closes once on horizontal swipe, vertical swipe, touch tap, pointer drag, or wheel outside the popover', () => {
    const onClose = vi.fn();
    renderPopover({ onClose });
    const backdrop = screen.getByTestId('quick-date-backdrop');

    // Horizontal swipe off the popover closes once; follow-up touchEnd/click does not double-close.
    fireEvent.touchStart(backdrop, {
      touches: [{ clientX: 200, clientY: 200 }],
      targetTouches: [{ clientX: 200, clientY: 200 }],
    });
    fireEvent.touchMove(backdrop, {
      touches: [{ clientX: 185, clientY: 200 }],
      targetTouches: [{ clientX: 185, clientY: 200 }],
    });
    fireEvent.touchEnd(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Vertical swipe downward closes once.
    fireEvent.touchStart(backdrop, {
      touches: [{ clientX: 200, clientY: 200 }],
      targetTouches: [{ clientX: 200, clientY: 200 }],
    });
    fireEvent.touchMove(backdrop, {
      touches: [{ clientX: 200, clientY: 215 }],
      targetTouches: [{ clientX: 200, clientY: 215 }],
    });
    fireEvent.touchEnd(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);

    // Quick touch tap (touchStart -> touchEnd without click) closes once.
    fireEvent.touchStart(backdrop, {
      touches: [{ clientX: 120, clientY: 120 }],
      targetTouches: [{ clientX: 120, clientY: 120 }],
    });
    fireEvent.touchEnd(backdrop);
    expect(onClose).toHaveBeenCalledTimes(3);

    // Mouse/pointer drag closes once.
    fireEvent.pointerDown(backdrop, {
      pointerType: 'mouse',
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(backdrop, {
      pointerType: 'mouse',
      clientX: 120,
      clientY: 100,
    });
    fireEvent.pointerUp(backdrop, { pointerType: 'mouse' });
    expect(onClose).toHaveBeenCalledTimes(4);

    // Wheel scroll outside closes once.
    fireEvent.wheel(backdrop, { deltaY: 40 });
    expect(onClose).toHaveBeenCalledTimes(5);
  });

  it('swipes months inside the grid without closing and transitions cleanly across Month, Year, and Days modes', async () => {
    const onClose = vi.fn();
    renderPopover({ onClose, selectedDate: '2026-12-10' });

    const dialog = screen.getByRole('dialog', { name: 'Quick date picker' });
    const monthBtn = within(dialog).getByRole('button', {
      name: 'Select month',
    });
    const yearBtn = within(dialog).getByRole('button', {
      name: 'Select year',
    });

    // Swipe right inside the day grid -> November without closing.
    const sunHeader = within(dialog).getAllByText('S')[0];
    fireEvent.touchStart(sunHeader, {
      targetTouches: [{ clientX: 100, clientY: 200 }],
    });
    fireEvent.touchMove(sunHeader, {
      targetTouches: [{ clientX: 160, clientY: 200 }],
    });
    fireEvent.touchEnd(sunHeader);

    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(monthBtn).toHaveTextContent('November'));

    // Month mode -> Year mode -> back to 6-week day grid.
    fireEvent.click(monthBtn);
    expect(monthBtn).toHaveAttribute('aria-expanded', 'true');
    expect(yearBtn).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(yearBtn);
    expect(yearBtn).toHaveAttribute('aria-expanded', 'true');
    expect(monthBtn).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(within(dialog).getByRole('button', { name: '2025' }));
    await waitFor(() => expect(yearBtn).toHaveTextContent('2025'));
    expect(yearBtn).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() =>
      expect(dialog.querySelectorAll('button[data-date]')).toHaveLength(30)
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows Stats and Calendar footer actions only when provided and triggers them on click', () => {
    const { rerender, props } = renderPopover();
    expect(
      screen.queryByRole('button', { name: 'Open calorie stats' })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Open full calendar' })
    ).toBeNull();

    const onOpenStats = vi.fn();
    const onOpenCalendar = vi.fn();
    rerender(
      <TrackerQuickDatePopover
        {...props}
        onOpenStats={onOpenStats}
        onOpenCalendar={onOpenCalendar}
      />
    );

    const statsBtn = screen.getByRole('button', { name: 'Open calorie stats' });
    const openCalBtn = screen.getByRole('button', {
      name: 'Open full calendar',
    });
    expect(statsBtn).toHaveTextContent('Stats');
    expect(openCalBtn).toHaveTextContent('Calendar');

    fireEvent.click(statsBtn);
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(onOpenStats).toHaveBeenCalledTimes(1);
    expect(onOpenCalendar).not.toHaveBeenCalled();

    fireEvent.click(openCalBtn);
    expect(props.onClose).toHaveBeenCalledTimes(2);
    expect(onOpenCalendar).toHaveBeenCalledTimes(1);
  });
});
