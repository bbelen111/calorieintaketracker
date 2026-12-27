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
import type { Mock } from 'vitest';

import { TrackerScreen } from './TrackerScreen.tsx';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { getDefaultEnergyMapData } from '../../../utils/data/storage.ts';
import { DEFAULT_UNIT_PREFERENCES } from '../../../constants/units/units.ts';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import { DAY_SWAP_OUT_MS } from '../../../hooks/useDaySwapAnimation.ts';
import type { CalorieTargetOption } from '../../../hooks/useCalorieTargetAndBreakdown.ts';
import type { DateKey } from '../../../types/primitives.ts';

const HINT_TEXT = 'Tap your macros to edit the split';

const renderScreen = (props = {}) =>
  render(
    <TrackerScreen
      nutritionData={{}}
      calorieTargetCalories={2500}
      calorieTargetLabel="Maintenance"
      onOpenMacroPicker={vi.fn()}
      {...props}
    />
  );

const seedStore = (overrides = {}) =>
  act(() => {
    useEnergyMapStore.setState({
      userData: { ...getDefaultEnergyMapData(), ...overrides },
    });
  });

const eatenToday = (calories: number) => ({
  [getTodayDateKey()]: {
    lunch: [
      { id: 1, name: 'Test meal', calories, protein: 0, carbs: 0, fats: 0 },
    ],
  },
});

const totalLine = () => screen.getByTestId('tracker-calorie-total');
const rangeLine = () => screen.getByTestId('tracker-calorie-range');
const remainingLine = () => screen.getByTestId('tracker-calorie-remaining');
const calorieBar = () => screen.getByTestId('tracker-calorie-bar');
const targetRow = () => screen.getByRole('button', { name: /Maintenance/ });

describe('TrackerScreen target range', () => {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
    seedStore();
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
    seedStore();
  });

  it('writes the target as the on-target range in both places', () => {
    renderScreen({ nutritionData: eatenToday(1950) });

    expect(totalLine()).toHaveTextContent('1,950 kcal');
    expect(rangeLine()).toHaveTextContent('of 2,400 – 2,600');
    expect(targetRow()).toHaveTextContent('2,400 – 2,600 kcal(Maintenance)');
  });

  it('gives a meal a clock time only when an entry has one', () => {
    const day = getTodayDateKey();
    const entry = eatenToday(500)[day].lunch[0];
    const mealHeader = () =>
      screen.getByRole('heading', { name: 'Lunch' }).parentElement;

    const { unmount } = renderScreen({ nutritionData: eatenToday(500) });
    expect(mealHeader()).toHaveTextContent('1 item');
    expect(mealHeader()).not.toHaveTextContent(/\d:\d\d/);
    unmount();

    renderScreen({
      nutritionData: {
        [day]: { lunch: [{ ...entry, timestamp: `${day}T12:34:00` }] },
      },
    });
    expect(mealHeader()).toHaveTextContent('12:34 PM');
  });

  it('follows the On-target range setting as it changes', async () => {
    seedStore({ onTargetToleranceKcal: 250 });
    renderScreen();
    expect(rangeLine()).toHaveTextContent('of 2,250 – 2,750');

    seedStore({ onTargetToleranceKcal: 50 });

    await waitFor(() =>
      expect(rangeLine()).toHaveTextContent('of 2,450 – 2,550')
    );
    await waitFor(() =>
      expect(targetRow()).toHaveTextContent('2,450 – 2,550 kcal')
    );
  });

  it('prefers the tolerance prop over the stored setting', () => {
    seedStore({ onTargetToleranceKcal: 50 });
    renderScreen({ onTargetToleranceKcal: 150 });

    expect(rangeLine()).toHaveTextContent('of 2,350 – 2,650');
  });

  it('writes the range in kilojoules for kJ users', () => {
    seedStore({
      unitPreferences: { ...DEFAULT_UNIT_PREFERENCES, energy: 'kJ' },
    });
    renderScreen({ nutritionData: eatenToday(2000) });

    expect(totalLine()).toHaveTextContent('8,368 kJ');
    expect(rangeLine()).toHaveTextContent('of 10,042 – 10,878');
    expect(targetRow()).toHaveTextContent('10,042 – 10,878 kJ');
    expect(remainingLine()).toHaveTextContent('1,674 – 2,510 remaining');
  });

  it('reads as remaining, in emerald, below the range', () => {
    renderScreen({ nutritionData: eatenToday(2000) });

    expect(remainingLine()).toHaveTextContent(/^400 – 600 remaining$/);
    expect(screen.getByText('80%')).toHaveClass('text-accent-emerald');
    expect(calorieBar()).toHaveClass('bg-accent-emerald');
  });

  it('turns green inside the range while still under the target', () => {
    renderScreen({ nutritionData: eatenToday(2440) });

    expect(remainingLine()).toHaveTextContent(/^up to 160 remaining$/);
    expect(screen.getByText('98%')).toHaveClass('text-accent-green');
    expect(calorieBar()).toHaveClass('bg-accent-green');
  });

  it('stays green, with room left, just over the single target', () => {
    renderScreen({ nutritionData: eatenToday(2560) });

    expect(remainingLine()).toHaveTextContent(/^up to 40 remaining$/);
    expect(screen.getByText('102%')).toHaveClass('text-accent-green');
    expect(calorieBar()).toHaveClass('bg-accent-green');
  });

  it('turns red and says over target above the range', () => {
    renderScreen({ nutritionData: eatenToday(2700) });

    expect(remainingLine()).toHaveTextContent(/^100 over target$/);
    expect(screen.getByText('108%')).toHaveClass('text-accent-red');
    expect(calorieBar()).toHaveClass('bg-accent-red');
  });

  it('gives a day with nothing logged no verdict', () => {
    renderScreen();

    expect(remainingLine()).toHaveTextContent(/^2,400 – 2,600 remaining$/);
    expect(calorieBar()).toHaveClass('bg-accent-emerald');
    expect(calorieBar()).not.toHaveClass('bg-accent-green');
  });
});

describe('TrackerScreen card header day', () => {
  const subtitle = () => screen.getByTestId('tracker-intake-day');
  const todayDot = () => screen.queryByTestId('tracker-today-dot');
  const dayProps = (selectedDate: string) =>
    ({
      selectedDate,
      onSelectedDateChange: vi.fn(),
    }) as { selectedDate: DateKey; onSelectedDateChange: Mock };

  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 27, 12));
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
    vi.useRealTimers();
  });

  it("reads Today's intake in a blue badge with a pulsating dot on today", () => {
    renderScreen(dayProps('2026-11-27'));

    expect(subtitle()).toHaveTextContent('Today’s intake');
    expect(subtitle()).toHaveClass(
      'rounded-full',
      'border-accent-blue/20',
      'bg-accent-blue/10',
      'text-accent-blue'
    );
    expect(todayDot()).toBeInTheDocument();
    expect(todayDot()).toHaveClass('bg-accent-blue', 'animate-pulse');
  });

  it('names the date in a muted badge, without the dot, on any other day', () => {
    renderScreen(dayProps('2026-11-24'));

    expect(subtitle()).toHaveTextContent(/^Tue, Nov 24$/);
    expect(subtitle()).toHaveClass(
      'rounded-full',
      'border-border/60',
      'bg-surface-highlight/60',
      'text-muted'
    );
    expect(subtitle()).not.toHaveClass('text-accent-blue');
    expect(todayDot()).toBeNull();
  });

  it('adds the year for a date in another year', () => {
    renderScreen(dayProps('2025-11-24'));

    expect(subtitle()).toHaveTextContent(/^Mon, Nov 24, 2025$/);
  });

  it('offers an underlined blue Today return badge beside the date on another day', () => {
    const props = dayProps('2026-11-24');
    renderScreen(props);

    const jump = screen.getByTestId('tracker-jump-to-today');
    expect(jump.tagName).toBe('BUTTON');
    expect(jump).toHaveTextContent('↩ Today');
    expect(jump).toHaveClass('text-accent-blue', 'underline');
    expect(within(jump).queryByTestId('tracker-today-dot')).toBeNull();

    fireEvent.click(jump);
    expect(props.onSelectedDateChange).toHaveBeenCalledWith('2026-11-27');
  });

  it('hides the Today return badge while today is shown', () => {
    renderScreen(dayProps('2026-11-27'));

    expect(screen.queryByTestId('tracker-jump-to-today')).toBeNull();
  });

  it('swaps the badge text and tone when the selected day changes', async () => {
    const view = renderScreen(dayProps('2026-11-27'));

    view.rerender(
      <TrackerScreen nutritionData={{}} {...dayProps('2026-11-28')} />
    );

    await waitFor(() => expect(subtitle()).toHaveTextContent(/^Sat, Nov 28$/));
    expect(subtitle()).toHaveClass('text-muted');
    expect(subtitle()).not.toHaveClass('text-accent-blue');
    expect(todayDot()).toBeNull();
  });
});

describe('TrackerScreen week strip', () => {
  const dateButton = (weekday: string) =>
    screen.getByText(weekday).closest('button');

  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 27, 12));
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
    vi.useRealTimers();
  });

  it('places the entry indicator dot in the top right only on days with entries', () => {
    renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange: vi.fn(),
      nutritionData: {
        '2026-11-24': {
          lunch: [
            {
              id: 1,
              name: 'Test meal',
              calories: 600,
              protein: 0,
              carbs: 0,
              fats: 0,
            },
          ],
        },
        '2026-11-27': {
          lunch: [
            {
              id: 2,
              name: 'Today meal',
              calories: 500,
              protein: 0,
              carbs: 0,
              fats: 0,
            },
          ],
        },
      },
    });

    const tueBtn = dateButton('Tue');
    const wedBtn = dateButton('Wed');
    const friBtn = dateButton('Fri');
    const tueDot = tueBtn!.querySelector(
      '[data-testid="tracker-week-entry-dot"]'
    );
    const friDot = friBtn!.querySelector(
      '[data-testid="tracker-week-entry-dot"]'
    );

    expect(tueBtn).toHaveClass('py-2');
    expect(tueDot).not.toBeNull();
    expect(tueDot).toHaveClass('top-1.5', 'right-1.5', 'bg-accent-blue');
    expect(friDot).not.toBeNull();
    expect(friDot).toHaveClass('top-1.5', 'right-1.5', 'bg-primary-foreground');
    expect(
      wedBtn!.querySelector('[data-testid="tracker-week-entry-dot"]')
    ).toBeNull();
  });

  it('greys out future dates, omits their dots, and blocks clicking them', () => {
    const onSelectedDateChange = vi.fn();
    renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange,
      nutritionData: {
        '2026-11-28': {
          lunch: [
            {
              id: 3,
              name: 'Future meal',
              calories: 400,
              protein: 0,
              carbs: 0,
              fats: 0,
            },
          ],
        },
      },
    });

    const satBtn = dateButton('Sat');
    expect(satBtn).toBeDisabled();
    expect(satBtn).toHaveAttribute('aria-disabled', 'true');
    expect(satBtn).toHaveClass(
      'bg-surface-highlight/20',
      'border-border/30',
      'text-muted/70',
      'cursor-default'
    );
    expect(satBtn).not.toHaveClass('opacity-50');
    expect(
      satBtn!.querySelector('[data-testid="tracker-week-entry-dot"]')
    ).toBeNull();

    fireEvent.click(satBtn!);
    expect(onSelectedDateChange).not.toHaveBeenCalled();

    fireEvent.click(dateButton('Thu')!);
    expect(onSelectedDateChange).toHaveBeenCalledWith('2026-11-26');
  });

  it('ignores future date clicks in uncontrolled mode', () => {
    renderScreen();

    const satBtn = dateButton('Sat');
    expect(satBtn).toBeDisabled();
    fireEvent.click(satBtn!);

    expect(screen.getByTestId('tracker-intake-day')).toHaveTextContent(
      'Today’s intake'
    );
  });

  it('disables the Next week button on the current week and clamps week jumps to today', () => {
    const onSelectedDateChange = vi.fn();
    const view = renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange,
    });

    const nextWeekBtn = screen.getByRole('button', { name: 'Next week' });
    expect(nextWeekBtn).toBeDisabled();
    expect(nextWeekBtn).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(nextWeekBtn);
    expect(onSelectedDateChange).not.toHaveBeenCalled();

    view.rerender(
      <TrackerScreen
        nutritionData={{}}
        calorieTargetCalories={2500}
        calorieTargetLabel="Maintenance"
        onOpenMacroPicker={vi.fn()}
        selectedDate={'2026-11-21' as DateKey}
        onSelectedDateChange={onSelectedDateChange}
      />
    );

    const enabledNextWeekBtn = screen.getByRole('button', {
      name: 'Next week',
    });
    expect(enabledNextWeekBtn).not.toBeDisabled();
    fireEvent.click(enabledNextWeekBtn);
    expect(onSelectedDateChange).toHaveBeenCalledWith('2026-11-27');
  });
});

describe('TrackerScreen saved day targets', () => {
  // Today is Fri 27; the strip runs Sun 22 to Sat 28.
  const meal = (calories: number) => ({
    lunch: [
      { id: 1, name: 'Test meal', calories, protein: 0, carbs: 0, fats: 0 },
    ],
  });
  const nutritionData = {
    '2026-11-24': meal(2200),
    '2026-11-25': meal(2200),
    '2026-11-27': meal(1000),
    '2026-11-28': meal(1000),
  };
  const renderDay = (selectedDate: string) =>
    renderScreen({
      nutritionData,
      selectedDate,
      onSelectedDateChange: vi.fn(),
    });
  const target = () => screen.getByTestId('tracker-calorie-target');
  const dateButton = (weekday: string) =>
    screen.getByText(weekday).closest('button');
  const rim = (weekday: string) => {
    const rect = dateButton(weekday)!.querySelector(
      'rect[data-part="progress"]'
    );
    return (
      rect && [
        rect.getAttribute('stroke-dasharray'),
        rect.getAttribute('stroke'),
      ]
    );
  };

  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 27, 12));
    // Saved targets of 2,200 (TDEE 2,500, 300 deficit).
    const saved = { tdee: 2500, goalTarget: 300, goalAtSnapshot: 'cutting' };
    seedStore({
      dailySnapshots: {
        '2026-11-24': saved,
        '2026-11-27': saved,
        '2026-11-28': saved,
      },
    });
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
    vi.useRealTimers();
    seedStore();
  });

  it('judges a past day against its saved target, read-only', () => {
    renderDay('2026-11-24');

    expect(rangeLine()).toHaveTextContent('of 2,100 – 2,300');
    expect(calorieBar()).toHaveClass('bg-accent-green');
    expect(target()).toHaveTextContent(/^Target/);
    expect(target()).toHaveTextContent('(Saved that day)');
    expect(target().tagName).toBe('DIV');
  });

  it.each([
    ['today, whatever its snapshot says', '2026-11-27'],
    ['a past day with no saved target', '2026-11-25'],
    ['a future day', '2026-11-28'],
  ])('keeps the picked target for %s', (_label, selectedDate) => {
    renderDay(selectedDate);

    expect(rangeLine()).toHaveTextContent('of 2,400 – 2,600');
    expect(target()).toHaveTextContent(/^Active target/);
    expect(target()).toHaveTextContent('(Maintenance)');
    expect(target().tagName).toBe('BUTTON');
  });

  it('outlines each date in blue, filled against its own target', () => {
    renderDay('2026-11-27');

    // 2,200 of the saved 2,200; unselected on the neutral surface.
    expect(rim('Tue')).toEqual(['100 100', 'rgb(var(--accent-blue) / 1)']);
    // 1,000 of the live 2,500; selected on the solid primary fill.
    expect(rim('Fri')).toEqual(['40 100', 'rgb(var(--accent-blue-light) / 1)']);
    expect(
      dateButton('Fri')!
        .querySelector('rect[data-part="progress"]')!
        .getAttribute('rx')
    ).toBe('8.125');
    // Eaten but no saved target, nothing eaten, and a future day.
    expect(rim('Wed')).toBeNull();
    expect(rim('Thu')).toBeNull();
    expect(rim('Sat')).toBeNull();
  });
});

describe('TrackerScreen calendar openers', () => {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 27, 12));
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
    vi.useRealTimers();
  });

  it('opens the full calendar from the header button', () => {
    const open = vi.fn();
    renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange: vi.fn(),
      calendarModal: { open },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens the quick date picker from the month pill, selects a day in one tap, and toggles closed', async () => {
    const openCalendar = vi.fn();
    const onSelectedDateChange = vi.fn();
    renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange,
      calendarModal: { open: openCalendar },
      isScreenActive: true,
    });

    const monthBtn = screen.getByRole('button', {
      name: 'November 2026, quick date picker',
    });
    expect(monthBtn).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(monthBtn);

    expect(openCalendar).not.toHaveBeenCalled();
    expect(monthBtn).toHaveAttribute('aria-expanded', 'true');
    const dialog = screen.getByRole('dialog', { name: 'Quick date picker' });

    fireEvent.click(
      within(dialog).getByRole('button', { name: /November 25, 2026/ })
    );

    expect(onSelectedDateChange).toHaveBeenCalledWith('2026-11-25');
    expect(monthBtn).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Quick date picker' })
      ).toBeNull()
    );

    // Tapping the month pill twice toggles open then closed.
    fireEvent.click(monthBtn);
    expect(
      screen.getByRole('dialog', { name: 'Quick date picker' })
    ).toBeInTheDocument();
    fireEvent.click(monthBtn);
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Quick date picker' })
      ).toBeNull()
    );
  });

  it('closes an open quick date picker when leaving the Tracker screen', async () => {
    const { rerender } = render(
      <TrackerScreen
        nutritionData={{}}
        calorieTargetCalories={2500}
        calorieTargetLabel="Maintenance"
        onOpenMacroPicker={vi.fn()}
        selectedDate={'2026-11-27' as DateKey}
        onSelectedDateChange={vi.fn()}
        isScreenActive={true}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'November 2026, quick date picker' })
    );
    expect(
      screen.getByRole('dialog', { name: 'Quick date picker' })
    ).toBeInTheDocument();

    rerender(
      <TrackerScreen
        nutritionData={{}}
        calorieTargetCalories={2500}
        calorieTargetLabel="Maintenance"
        onOpenMacroPicker={vi.fn()}
        selectedDate={'2026-11-27' as DateKey}
        onSelectedDateChange={vi.fn()}
        isScreenActive={false}
      />
    );

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Quick date picker' })
      ).toBeNull()
    );
  });

  it('opens calorie stats from the left half of the header action pill', () => {
    const onOpenCalorieStats = vi.fn();
    const openCalendar = vi.fn();
    renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange: vi.fn(),
      calendarModal: { open: openCalendar },
      onOpenCalorieStats,
    });

    const statsButton = screen.getByRole('button', { name: 'Stats' });
    const calendarButton = screen.getByRole('button', { name: 'Calendar' });
    expect([...statsButton.parentElement!.querySelectorAll('button')]).toEqual([
      statsButton,
      calendarButton,
    ]);

    fireEvent.click(statsButton);

    expect(onOpenCalorieStats).toHaveBeenCalledTimes(1);
    expect(openCalendar).not.toHaveBeenCalled();
  });

  it('opens the full calendar from the quick date popover footer button and closes the popover', async () => {
    const openCalendar = vi.fn();
    renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange: vi.fn(),
      calendarModal: { open: openCalendar },
      isScreenActive: true,
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'November 2026, quick date picker' })
    );
    const dialog = screen.getByRole('dialog', { name: 'Quick date picker' });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Open full calendar' })
    );

    expect(openCalendar).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Quick date picker' })
      ).toBeNull()
    );
  });

  it('opens calorie stats from the quick date popover footer button and closes the popover', async () => {
    const onOpenCalorieStats = vi.fn();
    const openCalendar = vi.fn();
    renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange: vi.fn(),
      calendarModal: { open: openCalendar },
      onOpenCalorieStats,
      isScreenActive: true,
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'November 2026, quick date picker' })
    );
    const dialog = screen.getByRole('dialog', { name: 'Quick date picker' });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Open calorie stats' })
    );

    expect(onOpenCalorieStats).toHaveBeenCalledTimes(1);
    expect(openCalendar).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Quick date picker' })
      ).toBeNull()
    );
  });
});

describe('TrackerScreen day change', () => {
  const day = (name: string, calories: number) => ({
    lunch: [{ id: 1, name, calories, protein: 10, carbs: 0, fats: 0 }],
  });
  const nutritionData = {
    '2026-11-24': day('Oats', 500),
    '2026-11-25': day('Rice', 900),
  };
  const screenFor = (selectedDate: string) => (
    <TrackerScreen
      nutritionData={nutritionData}
      calorieTargetCalories={2500}
      calorieTargetLabel="Maintenance"
      selectedDate={selectedDate as DateKey}
      onSelectedDateChange={vi.fn()}
    />
  );

  // jsdom has no Web Animations API, so the day swaps at once here.
  it('keeps the bar and rings, so they glide to the new values', () => {
    const view = render(screenFor('2026-11-24'));
    const bar = calorieBar();
    // The rings' arcs; icons draw circles too.
    const arcs = () => [
      ...view.container.querySelectorAll('circle[stroke-dasharray]'),
    ];
    const rings = arcs();

    view.rerender(screenFor('2026-11-25'));

    expect(totalLine()).toHaveTextContent('900 kcal');
    expect(remainingLine()).toHaveTextContent('1,500 – 1,700 remaining');
    expect(calorieBar()).toBe(bar);
    expect(rings).toHaveLength(3);
    arcs().forEach((ring, index) => expect(ring).toBe(rings[index]));
  });

  it('moves the card’s contents and the meal list, not the frames', () => {
    const view = render(screenFor('2026-11-24'));
    const blocks = [...view.container.querySelectorAll('[data-day-swap]')];

    expect(blocks).toHaveLength(6);
    // The icon and title go with the totals.
    expect(blocks[0]).toHaveTextContent('Total Calories');
    expect(blocks[0].querySelector('svg')).not.toBeNull();
    // The meals header goes with its list.
    expect(blocks.at(-1)).toHaveTextContent(/Meals.*Log.*Lunch/);
    // Only the list is resized; the header animates its own height.
    const areas = view.container.querySelectorAll('[data-day-swap-resize]');
    expect(areas).toHaveLength(1);
    expect(areas[0]).toHaveTextContent('Lunch');
    expect(areas[0]).not.toHaveTextContent('Meals');
    blocks.forEach((block) => {
      expect(block).not.toHaveTextContent('Calorie Tracker');
      expect(block).not.toHaveClass('rounded-2xl');
    });
  });

  // The meal list's wrapper starts see-through while its entrance plays.
  const mealList = () =>
    screen.getByText('Lunch').closest('.space-y-3')!.parentElement;

  it('plays the meal list’s entrance on a new day, not on first view', () => {
    const view = render(screenFor('2026-11-24'));
    expect(mealList()!.style.opacity).not.toBe('0');

    view.rerender(screenFor('2026-11-25'));

    expect(mealList()!.style.opacity).toBe('0');
    expect(mealList()!.style.transform).toContain('scale(0.96)');
  });

  it('lets the meals header collapse on the way to an empty day', () => {
    const view = render(screenFor('2026-11-24'));
    view.rerender(screenFor('2026-11-26'));

    // Still there, animating out, beside the empty state.
    expect(screen.getByText('Meals')).toBeInTheDocument();
    expect(screen.getByText('Add Food Entry')).toBeInTheDocument();
  });

  it('holds the old day on the card until it has faded out', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    window.Element.prototype.animate = vi.fn(() => ({
      cancel: vi.fn(),
    })) as unknown as Element['animate'];
    try {
      const view = render(screenFor('2026-11-24'));
      view.rerender(screenFor('2026-11-25'));

      // The date strip has moved on already.
      expect(screen.getByText('Wed').closest('button')).toHaveClass(
        'bg-primary'
      );
      expect(totalLine()).toHaveTextContent('500 kcal');

      act(() => vi.advanceTimersByTime(DAY_SWAP_OUT_MS));

      expect(totalLine()).toHaveTextContent('900 kcal');
    } finally {
      delete (window.Element.prototype as Partial<Element>).animate;
      vi.useRealTimers();
    }
  });

  it('closes an open meal on the new day', () => {
    const view = render(screenFor('2026-11-24'));
    fireEvent.click(screen.getByText('Lunch'));
    expect(screen.getByText('Oats')).toBeInTheDocument();

    view.rerender(screenFor('2026-11-25'));

    expect(screen.queryByText('Oats')).toBeNull();
    expect(screen.queryByText('Rice')).toBeNull();
  });

  it('matches header button sizing on the Meals Log button', () => {
    render(screenFor('2026-11-24'));

    const logButton = screen.getByRole('button', { name: 'Log' });
    expect(logButton).toHaveClass(
      'rounded-xl',
      'px-3.5',
      'py-2.5',
      'shrink-0',
      'font-semibold',
      'gap-2'
    );
    const icon = logButton.querySelector('svg');
    expect(icon).toHaveAttribute('width', '20');
    expect(icon).toHaveAttribute('height', '20');
    const label = within(logButton).getByText('Log');
    expect(label).toHaveClass('leading-none', 'md:leading-normal');
  });
});

describe('TrackerScreen dates behind UTC', () => {
  beforeEach(() => {
    // Node honours a runtime TZ change.
    vi.stubEnv('TZ', 'America/New_York');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('gives each week strip day its own weekday and month', () => {
    // Guard: UTC midnight must really be the evening before in this zone.
    expect(new Date('2026-11-01T00:00:00Z').getDate()).toBe(31);

    // 2026-11-01 is a Sunday and the first of its month.
    renderScreen({
      selectedDate: '2026-11-01',
      onSelectedDateChange: vi.fn(),
    });

    expect(screen.getByText('Sun').closest('button')).toHaveTextContent(
      /^Sun1$/
    );
    expect(screen.getByText('Sat').closest('button')).toHaveTextContent(
      /^Sat7$/
    );
    expect(screen.getByText('November 2026')).toBeInTheDocument();
  });
});

describe('TrackerScreen macro helper', () => {
  beforeEach(() => {
    // Same switch the app flips for the "Animations: off" preference, so the
    // bubble's exit resolves immediately instead of depending on jsdom frames.
    MotionGlobalConfig.skipAnimations = true;
    // Only the hint's own timer is faked: Framer's frame loop needs the real
    // requestAnimationFrame to finish the exit.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
    vi.useRealTimers();
  });

  it('opens the macro picker when the macro rings are tapped', () => {
    const onOpenMacroPicker = vi.fn();
    renderScreen({ onOpenMacroPicker });

    fireEvent.click(screen.getByRole('button', { name: 'Edit macro split' }));

    expect(onOpenMacroPicker).toHaveBeenCalledTimes(1);
  });

  it('shows no helper while the screen is not the visible one', () => {
    const onMacroHintSeen = vi.fn();
    renderScreen({
      isScreenActive: false,
      macroHintSeen: false,
      onMacroHintSeen,
    });

    expect(screen.queryByText(HINT_TEXT)).toBeNull();
    expect(onMacroHintSeen).not.toHaveBeenCalled();
  });

  it('shows the helper on first view, records it as seen, then removes it', async () => {
    const onMacroHintSeen = vi.fn();
    renderScreen({
      isScreenActive: true,
      macroHintSeen: false,
      onMacroHintSeen,
    });

    expect(screen.getByText(HINT_TEXT)).toBeTruthy();
    expect(onMacroHintSeen).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    // The exit animation unmounts it on the real clock.
    vi.useRealTimers();

    await waitFor(() => expect(screen.queryByText(HINT_TEXT)).toBeNull());
  });

  it('never shows the helper once it has been seen', () => {
    const onMacroHintSeen = vi.fn();
    renderScreen({
      isScreenActive: true,
      macroHintSeen: true,
      onMacroHintSeen,
    });

    expect(screen.queryByText(HINT_TEXT)).toBeNull();
    expect(onMacroHintSeen).not.toHaveBeenCalled();
  });

  it('dismisses the helper when the rings are tapped', async () => {
    renderScreen({ isScreenActive: true, macroHintSeen: false });
    expect(screen.getByText(HINT_TEXT)).toBeTruthy();
    vi.useRealTimers();

    fireEvent.click(screen.getByRole('button', { name: 'Edit macro split' }));

    await waitFor(() => expect(screen.queryByText(HINT_TEXT)).toBeNull());
  });
});

describe('TrackerScreen calorie header and target dropdown', () => {
  const SAMPLE_OPTIONS = [
    {
      id: 'step_range:10k',
      key: 'step_range:10k',
      type: 'step_range',
      label: 'Step Range',
      steps: '10k',
      targetCalories: 2400,
      tdee: 2400,
      difference: 0,
    },
    {
      id: 'step_range:12k',
      key: 'step_range:12k',
      type: 'step_range',
      label: 'Step Range',
      steps: '12k',
      targetCalories: 2500,
      tdee: 2500,
      difference: 0,
    },
  ];

  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 27, 12));
    seedStore();
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
    vi.useRealTimers();
    seedStore();
  });

  it('renders the Total Calories header readout one typography step larger', () => {
    renderScreen({ nutritionData: eatenToday(1950) });

    const total = totalLine();
    expect(total).toHaveClass('text-2xl');
    expect(total).not.toHaveClass('text-xl');
    const unitSpan = within(total).getByText('kcal');
    expect(unitSpan).toHaveClass('text-lg', 'leading-none');
  });

  it('opens the animated target dropdown from Active target, selects in one tap, and rotates chevron', async () => {
    const onSelectCalorieTarget = vi.fn();
    const onOpenCalorieTargetModal = vi.fn();

    renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange: vi.fn(),
      calorieTargetKey: 'step_range:12k',
      calorieTargetLabel: '12k steps',
      calorieTargetCalories: 2500,
      calorieTargetOptions: SAMPLE_OPTIONS,
      onSelectCalorieTarget,
      onOpenCalorieTargetModal,
      isScreenActive: true,
    });

    const trigger = screen.getByTestId('tracker-calorie-target');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger.querySelector('svg')).not.toHaveClass('rotate-180');

    fireEvent.click(trigger);

    expect(onOpenCalorieTargetModal).not.toHaveBeenCalled();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger.querySelector('svg')).toHaveClass('rotate-180');

    const dialog = screen.getByRole('dialog', {
      name: 'Calorie target selector',
    });
    fireEvent.click(within(dialog).getByRole('option', { name: /10k steps/i }));

    expect(onSelectCalorieTarget).toHaveBeenCalledTimes(1);
    expect(onSelectCalorieTarget).toHaveBeenCalledWith(SAMPLE_OPTIONS[0]);
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Calorie target selector' })
      ).toBeNull()
    );
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes the target dropdown when leaving the screen or switching to a saved past day', async () => {
    seedStore({
      dailySnapshots: {
        '2026-11-24': {
          tdee: 2500,
          goalTarget: 300,
          goalAtSnapshot: 'cutting',
        },
      },
    });

    const { rerender } = render(
      <TrackerScreen
        nutritionData={{}}
        calorieTargetKey="step_range:12k"
        calorieTargetLabel="12k steps"
        calorieTargetCalories={2500}
        calorieTargetOptions={SAMPLE_OPTIONS as CalorieTargetOption[]}
        onSelectCalorieTarget={vi.fn()}
        selectedDate={'2026-11-27' as DateKey}
        onSelectedDateChange={vi.fn()}
        isScreenActive={true}
      />
    );

    fireEvent.click(screen.getByTestId('tracker-calorie-target'));
    expect(
      screen.getByRole('dialog', { name: 'Calorie target selector' })
    ).toBeInTheDocument();

    rerender(
      <TrackerScreen
        nutritionData={{}}
        calorieTargetKey="step_range:12k"
        calorieTargetLabel="12k steps"
        calorieTargetCalories={2500}
        calorieTargetOptions={SAMPLE_OPTIONS as CalorieTargetOption[]}
        onSelectCalorieTarget={vi.fn()}
        selectedDate={'2026-11-27' as DateKey}
        onSelectedDateChange={vi.fn()}
        isScreenActive={false}
      />
    );

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Calorie target selector' })
      ).toBeNull()
    );

    rerender(
      <TrackerScreen
        nutritionData={{}}
        calorieTargetKey="step_range:12k"
        calorieTargetLabel="12k steps"
        calorieTargetCalories={2500}
        calorieTargetOptions={SAMPLE_OPTIONS as CalorieTargetOption[]}
        onSelectCalorieTarget={vi.fn()}
        selectedDate={'2026-11-27' as DateKey}
        onSelectedDateChange={vi.fn()}
        isScreenActive={true}
      />
    );

    fireEvent.click(screen.getByTestId('tracker-calorie-target'));
    expect(
      screen.getByRole('dialog', { name: 'Calorie target selector' })
    ).toBeInTheDocument();

    // Switching to a saved past day closes the dropdown and switches row to read-only.
    rerender(
      <TrackerScreen
        nutritionData={{}}
        calorieTargetKey="step_range:12k"
        calorieTargetLabel="12k steps"
        calorieTargetCalories={2500}
        calorieTargetOptions={SAMPLE_OPTIONS as CalorieTargetOption[]}
        onSelectCalorieTarget={vi.fn()}
        selectedDate={'2026-11-24' as DateKey}
        onSelectedDateChange={vi.fn()}
        isScreenActive={true}
      />
    );

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Calorie target selector' })
      ).toBeNull()
    );
    expect(screen.getByTestId('tracker-calorie-target').tagName).toBe('DIV');
  });

  it('keeps quick date popover and target dropdown mutually exclusive and routes Options/Ranges footer actions', async () => {
    const onOpenCalorieTargetModal = vi.fn();
    const onManageStepRanges = vi.fn();

    renderScreen({
      selectedDate: '2026-11-27',
      onSelectedDateChange: vi.fn(),
      calorieTargetKey: 'step_range:12k',
      calorieTargetLabel: '12k steps',
      calorieTargetCalories: 2500,
      calorieTargetOptions: SAMPLE_OPTIONS,
      onSelectCalorieTarget: vi.fn(),
      onOpenCalorieTargetModal,
      onManageStepRanges,
      isScreenActive: true,
    });

    fireEvent.click(screen.getByTestId('tracker-calorie-target'));
    expect(
      screen.getByRole('dialog', { name: 'Calorie target selector' })
    ).toBeInTheDocument();

    // Opening quick date closes target dropdown.
    fireEvent.click(
      screen.getByRole('button', { name: 'November 2026, quick date picker' })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Calorie target selector' })
      ).toBeNull()
    );
    expect(
      screen.getByRole('dialog', { name: 'Quick date picker' })
    ).toBeInTheDocument();

    // Opening target dropdown closes quick date.
    fireEvent.click(screen.getByTestId('tracker-calorie-target'));
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Quick date picker' })
      ).toBeNull()
    );
    const dropdown = screen.getByRole('dialog', {
      name: 'Calorie target selector',
    });

    fireEvent.click(
      within(dropdown).getByRole('button', { name: 'Manage step ranges' })
    );
    expect(onManageStepRanges).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Calorie target selector' })
      ).toBeNull()
    );

    fireEvent.click(screen.getByTestId('tracker-calorie-target'));
    const reopened = screen.getByRole('dialog', {
      name: 'Calorie target selector',
    });
    fireEvent.click(
      within(reopened).getByRole('button', {
        name: 'Open calorie target options',
      })
    );
    expect(onOpenCalorieTargetModal).toHaveBeenCalledTimes(1);
  });
});
