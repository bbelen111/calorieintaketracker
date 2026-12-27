import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppHeader } from './AppHeader';
import {
  publishCarouselDragVars,
  resetCarouselDragVars,
} from '../../../utils/visuals/carouselDragVars';
import {
  SCREEN_DRAG_DURATION_VAR,
  SCREEN_DRAG_PROGRESS_VAR,
} from '../../../utils/visuals/carouselLoop';
import type { DateKey } from '../../../types/primitives.ts';

const SCREEN_COUNT = 5;

const baseProps = {
  activeScreen: 0,
  activeScreenKey: 'logbook' as const,
  screenCount: SCREEN_COUNT,
  nutritionData: {},
  trackerSelectedDate: '2026-09-13' as DateKey,
  calorieTargetCalories: 2000,
  phases: [],
  weightEntries: [],
  todaySnapshot: null,
  showSwipeHint: false,
  onDismissSwipeHint: vi.fn(),
  onOpenNotifications: vi.fn(),
  onOpenSettings: vi.fn(),
  onOpenLiveHeartRate: vi.fn(),
};

const renderHeader = (props = {}) =>
  render(<AppHeader {...baseProps} {...props} />);

/**
 * AppHeader is the per-screen glanceable stat line + coach mark + swipe dots.
 * It is a thin display component: every string it shows must come from the
 * canonical helpers, and each screen index must map to its own stat.
 */
describe('AppHeader', () => {
  afterEach(() => {
    resetCarouselDragVars();
    vi.useRealTimers();
  });

  describe('greeting and date', () => {
    const freezeAt = (hour: number) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 8, 13, hour, 0, 0));
    };

    it('greets the morning', () => {
      freezeAt(9);
      renderHeader();
      expect(screen.getByText('Good morning')).toBeInTheDocument();
    });

    it('greets the afternoon', () => {
      freezeAt(14);
      renderHeader();
      expect(screen.getByText('Good afternoon')).toBeInTheDocument();
    });

    it('greets the evening', () => {
      freezeAt(21);
      renderHeader();
      expect(screen.getByText('Good evening')).toBeInTheDocument();
    });

    it('renders the long date', () => {
      freezeAt(9);
      renderHeader();
      expect(screen.getByText(/September 13/)).toBeInTheDocument();
    });
  });

  describe('per-screen stat line', () => {
    it('summarises phase progress on the Logbook', () => {
      renderHeader({
        activeScreenKey: 'logbook',
        phases: [
          { status: 'active' },
          { status: 'completed' },
          { status: 'completed' },
        ],
      });

      expect(
        screen.getByText('1 active · 2 completed phases')
      ).toBeInTheDocument();
    });

    it('uses the singular phase label for a single phase', () => {
      renderHeader({
        activeScreenKey: 'logbook',
        phases: [{ status: 'active' }],
      });

      expect(
        screen.getByText('1 active · 0 completed phase')
      ).toBeInTheDocument();
    });

    it('shows intake against the target range on the Tracker', () => {
      renderHeader({
        activeScreenKey: 'tracker',
        nutritionData: {
          '2026-09-13': {
            breakfast: [{ calories: 500, protein: 30, carbs: 40, fats: 20 }],
            lunch: [{ calories: 700, protein: 40, carbs: 60, fats: 25 }],
          },
        },
      });

      expect(
        screen.getByText('1,200 / 1,900 – 2,100 kcal')
      ).toBeInTheDocument();
    });

    it('widens the Tracker range with the on-target setting', () => {
      renderHeader({
        activeScreenKey: 'tracker',
        onTargetToleranceKcal: 250,
      });

      expect(screen.getByText('0 / 1,750 – 2,250 kcal')).toBeInTheDocument();
    });

    it('shows the day type and TDEE on Home', () => {
      renderHeader({
        activeScreenKey: 'home',
        todaySnapshot: { isTrainingDay: true, tdee: 2400 },
      });

      expect(
        screen.getByText('Training day · ≈2,400 kcal TDEE')
      ).toBeInTheDocument();
    });

    it('shows a rest day on Home when not a training day', () => {
      renderHeader({
        activeScreenKey: 'home',
        todaySnapshot: { isTrainingDay: false, tdee: 2100 },
      });

      expect(
        screen.getByText('Rest day · ≈2,100 kcal TDEE')
      ).toBeInTheDocument();
    });

    it('appends the Custom TDEE Modifier to the Home header stat when non-zero', () => {
      renderHeader({
        activeScreenKey: 'home',
        todaySnapshot: {
          isTrainingDay: true,
          tdee: 2640,
          customTdeeModifierPercent: 10,
        },
      });

      expect(
        screen.getByText('Training day · ≈2,640 kcal TDEE (+10%)')
      ).toBeInTheDocument();
    });

    it('shows today’s steps on Activity when no exercise burn is logged', () => {
      renderHeader({
        activeScreenKey: 'activity',
        todaySnapshot: { stepCount: 8500, trainingBurn: 0, cardioBurn: 0 },
      });

      expect(screen.getByText('8,500 steps today')).toBeInTheDocument();
    });

    it('shows today’s steps and active exercise burn on Activity', () => {
      renderHeader({
        activeScreenKey: 'activity',
        todaySnapshot: { stepCount: 8500, trainingBurn: 210, cardioBurn: 140 },
      });

      expect(
        screen.getByText('8,500 steps · 350 kcal active')
      ).toBeInTheDocument();
    });

    it('keeps injected Calorie Target steps out of the Activity header stat', () => {
      renderHeader({
        activeScreenKey: 'activity',
        todaySnapshot: {
          stepCount: 12000,
          stepSource: 'calorie_target',
          stepSourceLabel: '12k steps',
          trainingBurn: 0,
          cardioBurn: 0,
        },
        todayTrackedSteps: 0,
      });

      expect(screen.getByText('0 steps today')).toBeInTheDocument();
      expect(screen.queryByText(/12,000/)).not.toBeInTheDocument();
    });

    it('stays data-honest about an absent weight trend on Insights', () => {
      renderHeader({ activeScreenKey: 'insights', weightEntries: [] });

      expect(screen.getByText('No data yet')).toBeInTheDocument();
    });

    it('shows the weekly rate on Insights when a trend exists', () => {
      renderHeader({
        activeScreenKey: 'insights',
        weightEntries: [
          { date: '2026-09-07', weight: 80 },
          { date: '2026-09-13', weight: 79 },
        ],
      });

      // Reuses calculateWeightTrend — the header must never invent its own rate.
      expect(screen.getByText(/kg\/wk/)).toBeInTheDocument();
      expect(screen.queryByText('No data yet')).not.toBeInTheDocument();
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

    it('shows the notification bell beside the settings gear once the hint is dismissed', async () => {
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
      // Initial mount with existing unread count does not ring the bell.
      expect(container.querySelector('.notif-bell-ring')).toBeNull();

      // Increasing unread count triggers the chime swing and caps badge at 99+.
      rerender(<AppHeader {...baseProps} unreadNotificationCount={120} />);
      expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent(
        '99+'
      );
      expect(container.querySelector('.notif-bell-ring')).toBeTruthy();
    });
  });

  describe('swipe dots', () => {
    it('sizes the dot row from px geometry for the screen count', () => {
      const { container } = renderHeader({ screenCount: SCREEN_COUNT });

      // The dots row is the aria-hidden container sized in px (other aria-hidden
      // nodes in the header are icons/trackers), so locate it by its height.
      const dots = Array.from(
        container.querySelectorAll('div[aria-hidden="true"]')
      ).find((node) => (node as HTMLElement).style.height === '6px');

      expect(dots).toBeTruthy();
      // (count - 1) * 12px step + 6px dot — px-only so the app's rem-based root
      // font can never shift the dots out of alignment.
      expect(dots).toHaveStyle({ width: '54px', height: '6px' });
      // Static dots + the ring copies that track the live drag position.
      expect(dots!.children).toHaveLength(SCREEN_COUNT + 3);
      // Ring copies stay exempt from `data-motion="off"` so they track slides.
      const ringCopies = Array.from(dots!.children).slice(SCREEN_COUNT);
      ringCopies.forEach((copy) => {
        expect(copy).toHaveClass('carousel-drag-sync');
      });
    });

    it('receives the live drag variables on the dots row, not :root', () => {
      const { container } = renderHeader({ screenCount: SCREEN_COUNT });

      const dots = Array.from(
        container.querySelectorAll('div[aria-hidden="true"]')
      ).find((node) => (node as HTMLElement).style.height === '6px');
      expect(dots).toBeTruthy();

      act(() => {
        publishCarouselDragVars(3.25, '350ms');
      });

      expect(
        (dots! as HTMLElement).style.getPropertyValue(SCREEN_DRAG_PROGRESS_VAR)
      ).toBe('3.2500');
      expect(
        (dots! as HTMLElement).style.getPropertyValue(SCREEN_DRAG_DURATION_VAR)
      ).toBe('350ms');
      expect(
        document.documentElement.style.getPropertyValue(
          SCREEN_DRAG_PROGRESS_VAR
        )
      ).toBe('');
    });
  });
});
