import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppHeader } from './AppHeader.tsx';
import {
  publishCarouselDragVars,
  resetCarouselDragVars,
} from '../../../utils/visuals/carouselDragVars.ts';
import {
  SCREEN_DRAG_DURATION_VAR,
  SCREEN_DRAG_PROGRESS_VAR,
} from '../../../utils/visuals/carouselLoop.ts';
import type { FoodEntry, NutritionData } from '../../../types/food.ts';
import type { DateKey, DeficitKcal } from '../../../types/primitives.ts';
import type { DailySnapshot } from '../../../types/snapshots.ts';

const SCREEN_COUNT = 5;
const TODAY = '2026-09-13' as DateKey;
const YESTERDAY = '2026-09-12' as DateKey;
const TWO_DAYS_AGO = '2026-09-11' as DateKey;

const baseProps = {
  activeScreen: 0,
  activeScreenKey: 'logbook' as const,
  screenCount: SCREEN_COUNT,
  nutritionData: {},
  trackerSelectedDate: TODAY,
  calorieTargetCalories: 2000,
  todayCalorieTargetCalories: 2000,
  todaySnapshot: null,
  dailySnapshots: {},
  selectedGoal: 'cutting',
  weightEntries: [],
  showSwipeHint: false,
  onDismissSwipeHint: vi.fn(),
  onOpenNotifications: vi.fn(),
  onOpenSettings: vi.fn(),
  onOpenLiveHeartRate: vi.fn(),
};

const renderHeader = (props = {}) =>
  render(<AppHeader {...baseProps} {...props} />);

const makeDayNutrition = (
  date: DateKey,
  meal: string,
  calories: number
): NutritionData => {
  const entry: FoodEntry = {
    id: `food-${date}-${meal}`,
    name: 'Test meal',
    grams: 100,
    calories,
    protein: 60,
    carbs: 100,
    fats: 30,
  };
  return { [date]: { [meal]: [entry] } } as NutritionData;
};

const makeSnapshot = (
  date: DateKey,
  tdee: number,
  intake: number,
  goalTarget = 300,
  extra: Partial<DailySnapshot> = {}
): DailySnapshot =>
  ({
    date,
    tdee,
    intake,
    deficit: (tdee - intake) as DeficitKcal,
    goalTarget: goalTarget as DeficitKcal,
    goalAtSnapshot: 'cutting',
    isTrainingDay: false,
    stepCount: 8000,
    bmr: 1700,
    baselineTdee: tdee,
    stepCalories: 200,
    trainingBurn: 0,
    cardioBurn: 0,
    tef: 100,
    ...extra,
  }) as DailySnapshot;

/**
 * AppHeader renders the compact uppercase time-of-day eyebrow + fused
 * Bell|Settings capsule above the tappable Cross-Screen Companion glass pill
 * and px-only gliding swipe bar.
 */
describe('AppHeader', () => {
  afterEach(() => {
    resetCarouselDragVars();
    vi.useRealTimers();
  });

  describe('time-of-day eyebrow and date', () => {
    const freezeAt = (hour: number) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 8, 13, hour, 0, 0));
    };

    it('shows Morning in the morning', () => {
      freezeAt(9);
      renderHeader();
      expect(screen.getByText(/Morning/i)).toBeInTheDocument();
    });

    it('shows Afternoon in the afternoon', () => {
      freezeAt(14);
      renderHeader();
      expect(screen.getByText(/Afternoon/i)).toBeInTheDocument();
    });

    it('shows Evening in the evening', () => {
      freezeAt(21);
      renderHeader();
      expect(screen.getByText(/Evening/i)).toBeInTheDocument();
    });

    it('highlights the short day and month', () => {
      freezeAt(9);
      renderHeader();
      expect(screen.getByText(/13 Sep/i)).toBeInTheDocument();
    });
  });

  describe('Cross-Screen Companion pill', () => {
    const freezeToday = () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 8, 13, 9, 0, 0));
    };

    it('shows Jump to Today when Tracker is browsing a past date and invokes callback on tap', async () => {
      freezeToday();
      const user = userEvent.setup();
      const onJumpTrackerToToday = vi.fn();

      renderHeader({
        activeScreenKey: 'tracker',
        trackerSelectedDate: '2026-09-10',
        onJumpTrackerToToday,
      });

      const pill = screen.getByTestId('header-companion-pill');
      expect(pill).toHaveTextContent(/Sep 10 · Jump to Today/);

      await user.click(pill);
      expect(onJumpTrackerToToday).toHaveBeenCalledTimes(1);
    });

    it('shows burned TDEE and net balance on Tracker today and opens breakdown', async () => {
      freezeToday();
      const user = userEvent.setup();
      const onOpenTodayBreakdown = vi.fn();

      renderHeader({
        activeScreenKey: 'tracker',
        trackerSelectedDate: TODAY,
        todaySnapshot: { isTrainingDay: true, tdee: 2400 },
        nutritionData: {
          [TODAY]: {
            lunch: [{ calories: 1200, protein: 80, carbs: 100, fats: 40 }],
          },
        },
        onOpenTodayBreakdown,
      });

      const pill = screen.getByTestId('header-companion-pill');
      expect(pill).toHaveTextContent('Burned · ≈2,400 kcal (-1,200 net)');

      await user.click(pill);
      expect(onOpenTodayBreakdown).toHaveBeenCalledTimes(1);
    });

    it('appends the Custom TDEE Modifier on Tracker today without hijacking other screens', () => {
      freezeToday();
      const snapshot = makeSnapshot(TODAY, 2640, 0, 300, {
        isTrainingDay: true,
        customTdeeModifierPercent: 10,
      });

      const { rerender } = renderHeader({
        activeScreenKey: 'tracker',
        trackerSelectedDate: TODAY,
        todaySnapshot: snapshot,
      });
      expect(screen.getByTestId('header-companion-pill')).toHaveTextContent(
        'Burned · ≈2,640 kcal (+10%) today'
      );

      rerender(
        <AppHeader
          {...baseProps}
          activeScreenKey="home"
          todaySnapshot={snapshot}
        />
      );
      expect(screen.getByTestId('header-companion-pill')).toHaveTextContent(
        'Daily Ledger · Browse history'
      );

      rerender(
        <AppHeader
          {...baseProps}
          activeScreenKey="activity"
          todaySnapshot={snapshot}
        />
      );
      expect(screen.getByTestId('header-companion-pill')).toHaveTextContent(
        'Target · 2,000 kcal today'
      );
    });

    it('shows yesterday’s on-target verdict on Home and opens yesterday’s ledger', async () => {
      freezeToday();
      const user = userEvent.setup();
      const onOpenYesterdayLedger = vi.fn();

      renderHeader({
        activeScreenKey: 'home',
        dailySnapshots: {
          [YESTERDAY]: makeSnapshot(YESTERDAY, 2400, 2100, 300),
        },
        onOpenYesterdayLedger,
      });

      const pill = screen.getByTestId('header-companion-pill');
      expect(pill).toHaveTextContent('Yesterday · On target -300 kcal');

      await user.click(pill);
      expect(onOpenYesterdayLedger).toHaveBeenCalledWith(YESTERDAY);
    });

    it('falls back honestly on Home when yesterday has no logged food', async () => {
      freezeToday();
      const user = userEvent.setup();
      const onOpenDayLedgerCalendar = vi.fn();

      renderHeader({
        activeScreenKey: 'home',
        dailySnapshots: {
          [YESTERDAY]: makeSnapshot(YESTERDAY, 2400, 0, 300),
        },
        onOpenDayLedgerCalendar,
      });

      const pill = screen.getByTestId('header-companion-pill');
      expect(pill).toHaveTextContent('Daily Ledger · Browse history');

      await user.click(pill);
      expect(onOpenDayLedgerCalendar).toHaveBeenCalledTimes(1);
    });

    it('shows remaining, on-target, and over-target budgets on Activity and opens Calorie Map', async () => {
      freezeToday();
      const user = userEvent.setup();
      const onOpenCalorieMap = vi.fn();

      const { rerender } = renderHeader({
        activeScreenKey: 'activity',
        todayCalorieTargetCalories: 2000,
        nutritionData: {
          [TODAY]: {
            breakfast: [{ calories: 1200, protein: 60, carbs: 100, fats: 30 }],
          },
        },
        onOpenCalorieMap,
      });

      expect(screen.getByTestId('header-companion-pill')).toHaveTextContent(
        'Budget · 800 kcal left today'
      );
      await user.click(screen.getByTestId('header-companion-pill'));
      expect(onOpenCalorieMap).toHaveBeenCalledTimes(1);

      rerender(
        <AppHeader
          {...baseProps}
          activeScreenKey="activity"
          todayCalorieTargetCalories={2000}
          nutritionData={makeDayNutrition(TODAY, 'lunch', 1980)}
          onOpenCalorieMap={onOpenCalorieMap}
        />
      );
      expect(screen.getByTestId('header-companion-pill')).toHaveTextContent(
        'Budget · On target today'
      );

      rerender(
        <AppHeader
          {...baseProps}
          activeScreenKey="activity"
          todayCalorieTargetCalories={2000}
          nutritionData={makeDayNutrition(TODAY, 'dinner', 2250)}
          onOpenCalorieMap={onOpenCalorieMap}
        />
      );
      expect(screen.getByTestId('header-companion-pill')).toHaveTextContent(
        'Budget · 150 kcal over today'
      );
    });

    it('shows 7d average balance on Logbook and opens Daily Ledger calendar', async () => {
      freezeToday();
      const user = userEvent.setup();
      const onOpenDayLedgerCalendar = vi.fn();

      renderHeader({
        activeScreenKey: 'logbook',
        dailySnapshots: {
          [TWO_DAYS_AGO]: makeSnapshot(TWO_DAYS_AGO, 2400, 2000, 300),
          [YESTERDAY]: makeSnapshot(YESTERDAY, 2400, 2200, 300),
        },
        onOpenDayLedgerCalendar,
      });

      const pill = screen.getByTestId('header-companion-pill');
      expect(pill).toHaveTextContent('7d avg · -300 kcal/d · Ledger');

      await user.click(pill);
      expect(onOpenDayLedgerCalendar).toHaveBeenCalledTimes(1);
    });

    it('shows 7d rolling balance on Insights (with honest fallback) and opens Rolling Balance', async () => {
      freezeToday();
      const user = userEvent.setup();
      const onOpenRollingEnergyBalance = vi.fn();

      const { rerender } = renderHeader({
        activeScreenKey: 'insights',
        dailySnapshots: {},
        onOpenRollingEnergyBalance,
      });
      expect(screen.getByTestId('header-companion-pill')).toHaveTextContent(
        'Rolling balance · View 7d history'
      );

      rerender(
        <AppHeader
          {...baseProps}
          activeScreenKey="insights"
          dailySnapshots={{
            [TWO_DAYS_AGO]: makeSnapshot(TWO_DAYS_AGO, 2400, 2000, 300),
            [YESTERDAY]: makeSnapshot(YESTERDAY, 2400, 2100, 300),
          }}
          onOpenRollingEnergyBalance={onOpenRollingEnergyBalance}
        />
      );
      expect(screen.getByTestId('header-companion-pill')).toHaveTextContent(
        '7d balance · -700 kcal'
      );

      await user.click(screen.getByTestId('header-companion-pill'));
      expect(onOpenRollingEnergyBalance).toHaveBeenCalledTimes(1);
    });
  });

  describe('right-hand slot', () => {
    it('shows the one-time swipe coach mark while unseen', async () => {
      const user = userEvent.setup();
      const onDismissSwipeHint = vi.fn();

      renderHeader({ showSwipeHint: true, onDismissSwipeHint });

      const chip = screen.getByRole('button', {
        name: /Swipe between screens/,
      });
      expect(
        screen.queryByRole('button', { name: 'Open settings' })
      ).toBeNull();
      expect(
        screen.queryByRole('button', { name: /Open notifications/ })
      ).toBeNull();

      await user.click(chip);
      expect(onDismissSwipeHint).toHaveBeenCalledTimes(1);
    });

    it('shows the fused notification bell and settings gear once the hint is dismissed', async () => {
      const user = userEvent.setup();
      const onOpenNotifications = vi.fn();
      const onOpenSettings = vi.fn();

      renderHeader({
        showSwipeHint: false,
        onOpenNotifications,
        onOpenSettings,
      });

      expect(
        screen.queryByRole('button', { name: /Swipe between screens/ })
      ).toBeNull();

      await user.click(
        screen.getByRole('button', { name: 'Open notifications' })
      );
      expect(onOpenNotifications).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('button', { name: 'Open settings' }));
      expect(onOpenSettings).toHaveBeenCalledTimes(1);
    });

    it('renders the unread notification badge on the bell button, rings on increase, and caps at 99+', () => {
      const { rerender, container } = renderHeader({
        showSwipeHint: false,
        unreadNotificationCount: 3,
      });

      expect(
        screen.getByRole('button', { name: 'Open notifications (3 unread)' })
      ).toBeInTheDocument();
      expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent(
        '3'
      );
      expect(container.querySelector('.notif-bell-ring')).toBeNull();

      rerender(<AppHeader {...baseProps} unreadNotificationCount={120} />);
      expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent(
        '99+'
      );
      expect(container.querySelector('.notif-bell-ring')).toBeTruthy();
    });

    it('rings the bell on tap without re-triggering the arrival badge halo', async () => {
      const user = userEvent.setup();
      const onOpenNotifications = vi.fn();
      const { container } = renderHeader({
        showSwipeHint: false,
        unreadNotificationCount: 2,
        onOpenNotifications,
      });

      expect(container.querySelector('.notif-bell-ring')).toBeNull();
      expect(container.querySelector('.notif-badge-halo')).toBeNull();

      await user.click(
        screen.getByRole('button', { name: 'Open notifications (2 unread)' })
      );
      expect(onOpenNotifications).toHaveBeenCalledTimes(1);
      expect(container.querySelector('.notif-bell-ring')).toBeTruthy();
      expect(container.querySelector('.notif-badge-halo')).toBeNull();
    });
  });

  describe('swipe indicator bar', () => {
    it('sizes the track from px geometry with loop ring copies', () => {
      renderHeader({ screenCount: SCREEN_COUNT, loopScreens: true });

      const track = screen.getByTestId('header-swipe-indicator');
      expect(track).toHaveStyle({ width: '60px', height: '5px' });
      expect(track.children).toHaveLength(3);
      Array.from(track.children).forEach((copy) => {
        expect(copy).toHaveClass('carousel-drag-sync');
      });
    });

    it('renders a single thumb copy when looping is disabled', () => {
      renderHeader({ screenCount: SCREEN_COUNT, loopScreens: false });

      const track = screen.getByTestId('header-swipe-indicator');
      expect(track.children).toHaveLength(1);
      expect(track.children[0]).toHaveClass('carousel-drag-sync');
    });

    it('receives the live drag variables on the indicator track, not :root', () => {
      renderHeader({ screenCount: SCREEN_COUNT });

      const track = screen.getByTestId('header-swipe-indicator');

      act(() => {
        publishCarouselDragVars(3.25, '350ms');
      });

      expect(track.style.getPropertyValue(SCREEN_DRAG_PROGRESS_VAR)).toBe(
        '3.2500'
      );
      expect(track.style.getPropertyValue(SCREEN_DRAG_DURATION_VAR)).toBe(
        '350ms'
      );
      expect(
        document.documentElement.style.getPropertyValue(
          SCREEN_DRAG_PROGRESS_VAR
        )
      ).toBe('');
    });
  });
});
