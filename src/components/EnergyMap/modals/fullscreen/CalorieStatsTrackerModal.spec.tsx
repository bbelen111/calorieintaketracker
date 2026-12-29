import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  getTodayDateKey,
  shiftDateKey,
} from '../../../../utils/data/dateKeys.ts';
import { formatPanelDate } from '../../../../utils/visuals/trackerHelpers.tsx';
import { CalorieStatsTrackerModal } from './CalorieStatsTrackerModal.tsx';
import type { ComponentProps } from 'react';
import type { FoodEntry, NutritionData } from '../../../../types/food.ts';
import type { DailySnapshots } from '../../../../types/snapshots.ts';

const TODAY = getTodayDateKey();
const daysAgo = (count: number) => shiftDateKey(TODAY, -count)!;

const entry = (name: string, calories: number, protein: number): FoodEntry => ({
  id: `${name}-${calories}`,
  name,
  calories,
  protein,
  carbs: 100,
  fats: 50,
  grams: 100,
});

// Saved calorie target 2200, so the range is 2100 – 2300.
const snapshot = { tdee: 2500, goalTarget: 300, goalAtSnapshot: 'cutting' };

const seed = (
  meals: Record<string, Record<string, FoodEntry[]>>,
  snapshots: Record<string, object> = {}
) => {
  const { userData } = useEnergyMapStore.getState();
  useEnergyMapStore.setState({
    nutritionData: meals as NutritionData,
    userData: {
      ...userData,
      onTargetToleranceKcal: 100,
      dailySnapshots: snapshots as DailySnapshots,
    },
  });
};

/** On target, over, no food, on target, today. */
const seedWeek = () =>
  seed(
    {
      [daysAgo(4)]: { breakfast: [entry('Oats', 2200, 100)] },
      [daysAgo(3)]: { dinner: [entry('Pizza', 2800, 130)] },
      [daysAgo(1)]: { lunch: [entry('Rice', 2200, 130)] },
      [TODAY]: { lunch: [entry('Rice', 1000, 40)] },
    },
    Object.fromEntries([4, 3, 2, 1].map((ago) => [daysAgo(ago), snapshot]))
  );

const renderModal = (
  props: Partial<ComponentProps<typeof CalorieStatsTrackerModal>> = {}
) =>
  render(
    <CalorieStatsTrackerModal
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      liveTargetCalories={2000}
      {...props}
    />
  );

const getDay = (ago: number) =>
  screen.getByRole('button', {
    name: new RegExp(`^${formatPanelDate(daysAgo(ago))},`),
  });

const getTile = (label: string) =>
  screen.getByRole('button', { name: new RegExp(`^${label}.*Target`) });

describe('CalorieStatsTrackerModal', () => {
  const initial = useEnergyMapStore.getState();
  beforeEach(() => seed({}));
  afterEach(() => useEnergyMapStore.setState(initial, true));

  it('renders nothing while closed', () => {
    renderModal({ isOpen: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('calls onClose from the back button and Escape key', () => {
    const onClose = vi.fn();
    renderModal({ onClose });

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('leads to the Tracker while nothing was ever logged', async () => {
    const onOpenDay = vi.fn();
    renderModal({ onOpenDay });
    expect(
      screen.getByRole('heading', { name: 'No intake data' })
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Log food' }));
    expect(onOpenDay).toHaveBeenCalledWith(TODAY);
  });

  it('averages the finished days with food', () => {
    seedWeek();
    renderModal();
    expect(screen.getByText('3 of 4 days logged')).toBeInTheDocument();
    expect(getTile('Calories')).toHaveTextContent('2,400Target 2,200');
    expect(getTile('Protein')).toHaveTextContent('120 g');
    expect(
      screen.getByRole('heading', { name: 'Avg deviation +200 kcal/day' })
    ).toBeInTheDocument();
    expect(screen.getByText('On target 2/3 days')).toBeInTheDocument();
  });

  it('colours a bar by its verdict, red above the range', () => {
    const under = daysAgo(2);
    seed(
      {
        [daysAgo(3)]: { dinner: [entry('Pizza', 2800, 130)] },
        [under]: { lunch: [entry('Soup', 1500, 40)] },
        [daysAgo(1)]: { lunch: [entry('Rice', 2200, 130)] },
        [TODAY]: { lunch: [entry('Cake', 2150, 40)] },
      },
      Object.fromEntries([3, 2, 1].map((ago) => [daysAgo(ago), snapshot]))
    );
    renderModal();
    const bar = (ago: number) => within(getDay(ago)).getByTestId('stats-bar');
    expect(bar(3)).toHaveClass('bg-accent-red');
    expect(bar(2)).toHaveClass('bg-accent-blue');
    expect(bar(1)).toHaveClass('bg-accent-green');
    // Today is judged live (2000), and only once it is above the range.
    expect(bar(0)).toHaveClass('border-dashed', 'border-accent-red');
    expect(screen.getByText('Above target')).toBeInTheDocument();
    expect(screen.getByText('Below target')).toBeInTheDocument();
  });

  it('keeps today blue until it is above the range', () => {
    seedWeek();
    renderModal();
    expect(within(getDay(0)).getByTestId('stats-bar')).toHaveClass(
      'border-dashed',
      'border-accent-blue'
    );
  });

  it('waits for three full days before stating a deviation', () => {
    seed({
      [daysAgo(1)]: { lunch: [entry('Rice', 2200, 130)] },
      [TODAY]: { lunch: [entry('Rice', 1000, 40)] },
    });
    renderModal();
    expect(
      screen.getByRole('heading', { name: 'Insufficient data (1 of 3 days)' })
    ).toBeInTheDocument();
    expect(screen.queryByText(/^On target \d/)).toBeNull();
  });

  it('turns the whole screen to a tapped day and back', async () => {
    seedWeek();
    const onOpenDay = vi.fn();
    renderModal({ onOpenDay });

    await userEvent.click(getDay(3));
    expect(getDay(3)).toHaveAttribute('aria-pressed', 'true');
    expect(getTile('Calories')).toHaveTextContent('2,800Target 2,200');
    expect(
      screen.getByRole('heading', { name: '500 kcal above range' })
    ).toBeInTheDocument();
    expect(screen.getByText('Pizza')).toBeInTheDocument();
    expect(screen.queryByText('Oats')).toBeNull();
    await userEvent.click(
      screen.getByRole('button', { name: 'Open in Tracker' })
    );
    expect(onOpenDay).toHaveBeenCalledWith(daysAgo(3));

    // A day without food shows dashes, never zeros.
    await userEvent.click(getDay(2));
    expect(getTile('Calories')).toHaveTextContent('—');
    expect(
      screen.getByText('Day excluded from all averages.')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Log food' })
    ).toBeInTheDocument();

    await userEvent.click(getDay(0));
    expect(
      screen.getByRole('heading', { name: '900 – 1,100 kcal remaining' })
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Clear selection' })
    );
    expect(screen.getByText('3 of 4 days logged')).toBeInTheDocument();
  });

  it('ends a selection on a swipe, but not when the chart changes width', async () => {
    let width = 350;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(
      () => width
    );
    seedWeek();
    renderModal();
    const chart = screen.getByRole('group', { name: 'Calories chart' });

    // A day without food shortens the page, which can hide its scrollbar.
    await userEvent.click(getDay(2));
    width = 365;
    fireEvent.scroll(chart);
    expect(getDay(2)).toHaveAttribute('aria-pressed', 'true');

    // The chart then moves itself back into place, in more than one event.
    width = 350;
    fireEvent.scroll(chart);
    fireEvent.scroll(chart);
    expect(getDay(2)).toHaveAttribute('aria-pressed', 'true');

    chart.scrollLeft -= 100;
    fireEvent.scroll(chart);
    expect(getDay(2)).toHaveAttribute('aria-pressed', 'false');
  });

  it('switches to a macro and says which target it is measured against', async () => {
    seedWeek();
    const onEditCalorieTarget = vi.fn();
    const onEditMacroTargets = vi.fn();
    renderModal({ onEditCalorieTarget, onEditMacroTargets });

    await userEvent.click(getTile('Protein'));
    expect(screen.getByText('vs current target')).toBeInTheDocument();
    expect(screen.getByText(/^Current target, \d+ g$/)).toBeInTheDocument();
    expect(screen.getByText('Protein by meal, avg/day')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Edit macro targets' })
    );
    expect(onEditMacroTargets).toHaveBeenCalledTimes(1);
    expect(onEditCalorieTarget).not.toHaveBeenCalled();
  });

  it('lets the bars in view glide to a new metric, but not on a tap', async () => {
    const animate = vi.fn(() => ({ cancel: vi.fn(), effect: null }));
    Object.defineProperty(window.Element.prototype, 'animate', {
      configurable: true,
      value: animate,
    });
    try {
      seedWeek();
      renderModal();
      const chart = screen.getByRole('group', { name: 'Calories chart' });
      await userEvent.click(getDay(3));
      expect(chart.firstElementChild).toHaveAttribute('data-selecting', 'true');
      await userEvent.click(getDay(3));
      expect(chart.firstElementChild).toHaveAttribute(
        'data-selecting',
        'false'
      );
      expect(animate).not.toHaveBeenCalled();
      await userEvent.click(getTile('Protein'));
      // The day without food keeps its stub.
      expect(animate).toHaveBeenCalledTimes(4);
    } finally {
      Reflect.deleteProperty(window.Element.prototype, 'animate');
    }
  });

  it('measures a day against the macro targets saved with it', async () => {
    seed(
      { [daysAgo(1)]: { lunch: [entry('Rice', 2200, 130)] } },
      {
        [daysAgo(1)]: {
          ...snapshot,
          macroTargets: { protein: 180, carbs: 200, fats: 70 },
        },
      }
    );
    renderModal();
    await userEvent.click(getDay(1));
    await userEvent.click(getTile('Protein'));
    expect(getTile('Protein')).toHaveTextContent('Target 180 g');
    expect(
      screen.getByRole('heading', { name: 'Deviation -50 g' })
    ).toBeInTheDocument();
  });

  it('shows a micronutrient like a macro, and how much of the food has it', async () => {
    const withFiber = (name: string, fiber: number | null) => ({
      ...entry(name, 1000, 50),
      fiber,
      sodium: name === 'Bread' ? 1240 : null,
    });
    seed({
      [daysAgo(3)]: { lunch: [entry('Soup', 1500, 40)] },
      [daysAgo(2)]: {
        lunch: [withFiber('Bread', 12.5), withFiber('Tea', null)],
      },
      [daysAgo(1)]: { dinner: [withFiber('Bread', 20)] },
    });
    renderModal();
    // The day without any fiber data is not counted as 0.
    const fiber = screen.getByRole('button', { name: /^Fiber/ });
    expect(fiber).toHaveTextContent('16.3 g');
    expect(screen.getByRole('button', { name: /^Sodium/ })).toHaveTextContent(
      '1,240 mg'
    );
    expect(screen.getByRole('button', { name: /^Sugars/ })).toHaveTextContent(
      '—'
    );

    await userEvent.click(fiber);
    expect(
      screen.getByRole('heading', { name: 'Recorded for 50% of entries' })
    ).toBeInTheDocument();
    expect(getDay(1)).toHaveAccessibleName(/, 20 g$/);
    expect(getDay(3)).toHaveAccessibleName(/, no data$/);
    expect(screen.queryByTestId('macro-target')).toBeNull();
    expect(screen.getByText('Fiber by meal, avg/day')).toBeInTheDocument();
    expect(screen.getByText('Top fiber sources, avg/day')).toBeInTheDocument();

    await userEvent.click(getDay(1));
    expect(
      screen.getByRole('heading', { name: 'Recorded for all entries' })
    ).toBeInTheDocument();
  });

  it('opens the food calendar on the month in view', async () => {
    seedWeek();
    const onOpenCalendar = vi.fn();
    renderModal({ onOpenCalendar });
    const button = screen.getByRole('button', { name: 'Open food calendar' });
    await userEvent.click(button);
    expect(onOpenCalendar).toHaveBeenLastCalledWith(TODAY);
    await userEvent.click(getDay(3));
    await userEvent.click(button);
    expect(onOpenCalendar).toHaveBeenLastCalledWith(daysAgo(3));
  });

  it('goes from a month to its days', async () => {
    seedWeek();
    renderModal();
    await userEvent.click(screen.getByRole('button', { name: '12 Months' }));
    expect(screen.getByText('Average by weekday')).toBeInTheDocument();

    const months = within(
      screen.getByRole('group', { name: 'Calories chart' })
    ).getAllByRole('button');
    await userEvent.click(months[months.length - 1]);
    expect(screen.getByText(/· daily average$/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'View days' }));
    expect(screen.getByRole('button', { name: '30 Days' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(getDay(0)).toBeInTheDocument();
  });

  it('explains how the numbers are counted', async () => {
    seedWeek();
    renderModal();
    await userEvent.click(
      screen.getByRole('button', { name: 'About calorie stats' })
    );
    expect(screen.getByText('How averages are calculated')).toBeInTheDocument();
    expect(screen.getByText(/within 100 kcal either side/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() =>
      expect(screen.queryByText('How averages are calculated')).toBeNull()
    );
    expect(
      screen.getByRole('heading', { name: 'Calorie Stats' })
    ).toBeInTheDocument();
  });
});
