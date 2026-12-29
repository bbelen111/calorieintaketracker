import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getToastState,
  resetToastState,
  showFoodLogToast,
  showToast,
} from '../../../services/toast.ts';
import { FOOD_LOG_TOAST_DURATION_MS } from '../../../utils/food/foodLogToast.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../../../utils/visuals/motionPreference.ts';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import { SCREEN_TABS_BOTTOM_CLEARANCE_PX } from './ScreenTabs.tsx';
import { ToastHost } from './ToastHost.tsx';

const mockUseKeyboardVisible = vi.fn(() => ({
  isKeyboardVisible: false,
  keyboardInset: 0,
}));

vi.mock('../../../hooks/useKeyboardVisible.ts', () => ({
  useKeyboardVisible: () => mockUseKeyboardVisible(),
}));

const TODAY = getTodayDateKey();

describe('ToastHost', () => {
  beforeEach(() => {
    resetToastState();
    resetMotionMode();
    mockUseKeyboardVisible.mockReturnValue({
      isKeyboardVisible: false,
      keyboardInset: 0,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    resetToastState();
    resetMotionMode();
  });

  it('renders a persistent accessible live region in a body portal with non-interactive toast', () => {
    render(
      <div id="app-root">
        <ToastHost />
      </div>
    );

    const status = screen.getByRole('status');
    expect(status.parentElement).toBe(document.body);
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-atomic', 'true');
    expect(status).toHaveClass('z-[2001]', 'pointer-events-none');
    expect(status.style.bottom).toBe(
      `calc(var(--sab, 0px) + ${SCREEN_TABS_BOTTOM_CLEARANCE_PX}px + var(--spacing) * 2)`
    );
    expect(screen.queryByTestId('food-log-toast')).toBeNull();

    act(() => {
      showFoodLogToast({
        action: 'logged',
        name: 'Chicken breast',
        mealType: 'lunch',
        grams: 170,
        calories: 287,
        dateKey: TODAY,
      });
    });

    const card = screen.getByTestId('food-log-toast');
    expect(card).toHaveClass(
      'notif-glass-banner',
      'backdrop-blur-2xl',
      'backdrop-saturate-150',
      'pointer-events-none'
    );
    expect(card).not.toHaveClass('overflow-hidden');
    expect(card.querySelectorAll('button')).toHaveLength(0);
    expect(screen.getByText('Logged Chicken breast')).toBeInTheDocument();
    expect(screen.getByText('Lunch · 170 g · 287 kcal')).toBeInTheDocument();
    expect(screen.getByTestId('food-log-toast-badge')).toHaveClass(
      'text-accent-green'
    );
  });

  it('uses a muted badge for removed food and meal toasts', () => {
    render(<ToastHost />);

    act(() => {
      showFoodLogToast({
        action: 'removed',
        name: 'Chicken breast',
        mealType: 'lunch',
        dateKey: TODAY,
      });
    });

    expect(screen.getByText('Removed Chicken breast')).toBeInTheDocument();
    expect(screen.getByText('Lunch')).toBeInTheDocument();
    expect(screen.getByTestId('food-log-toast-badge')).toHaveClass(
      'text-muted'
    );
  });

  it('lifts above the keyboard when keyboard is visible', () => {
    mockUseKeyboardVisible.mockReturnValue({
      isKeyboardVisible: true,
      keyboardInset: 300,
    });

    render(<ToastHost />);

    const status = screen.getByRole('status');
    expect(status.style.bottom).toBe(
      'calc(var(--keyboard-inset, 0px) + var(--spacing) * 3)'
    );
  });

  it('auto-dismisses after duration and resets timer while updating in place on coalesce', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
    render(<ToastHost />);

    act(() => {
      showFoodLogToast({
        action: 'logged',
        name: 'Egg',
        mealType: 'breakfast',
        grams: 50,
        calories: 78,
        dateKey: TODAY,
      });
    });

    const firstCard = screen.getByTestId('food-log-toast');
    expect(screen.getByText('Logged Egg')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(FOOD_LOG_TOAST_DURATION_MS - 500);
    });
    expect(screen.getByTestId('food-log-toast')).toBe(firstCard);

    act(() => {
      showFoodLogToast({
        action: 'logged',
        name: 'Toast',
        mealType: 'breakfast',
        grams: 40,
        calories: 122,
        dateKey: TODAY,
      });
    });

    // Coalescing updates the existing toast element in place and resets timer.
    expect(screen.getByTestId('food-log-toast')).toBe(firstCard);
    expect(screen.getByText('Logged 2 foods')).toBeInTheDocument();
    expect(screen.getByText('Breakfast · 200 kcal')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId('food-log-toast')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(FOOD_LOG_TOAST_DURATION_MS - 1000);
    });
    expect(getToastState()).toBeNull();

    vi.useRealTimers();
    await waitFor(() =>
      expect(screen.queryByTestId('food-log-toast')).toBeNull()
    );
  });

  it('respects full, reduced, and off motion modes', async () => {
    setMotionMode('full');
    const { rerender } = render(<ToastHost />);
    expect(screen.getByRole('status').style.transition).toContain('bottom');

    act(() => {
      showFoodLogToast({
        action: 'logged',
        name: 'Banana',
        mealType: 'morning_snack',
        calories: 105,
        dateKey: TODAY,
      });
    });
    expect(screen.getByText('Logged Banana')).toBeInTheDocument();

    setMotionMode('reduced');
    rerender(<ToastHost />);
    expect(screen.getByRole('status').style.transition).toBe('');

    setMotionMode('off');
    rerender(<ToastHost />);
    expect(screen.getByRole('status').style.transition).toBe('');
    expect(screen.getByText('Logged Banana')).toBeInTheDocument();

    act(() => {
      resetToastState();
    });
    expect(getToastState()).toBeNull();
    await waitFor(() =>
      expect(screen.queryByTestId('food-log-toast')).toBeNull()
    );
  });

  it('renders pure-info confirmation toasts via showToast and does not coalesce them with food log toasts', async () => {
    render(<ToastHost />);

    act(() => {
      showToast({
        title: 'Target set to Live Steps',
        detail: '2,292 kcal · 6,420 steps',
      });
    });

    expect(screen.getByTestId('app-toast')).toBeInTheDocument();
    expect(screen.getByTestId('app-toast-badge')).toHaveClass(
      'text-accent-green'
    );
    expect(screen.getByText('Target set to Live Steps')).toBeInTheDocument();
    expect(screen.getByText('2,292 kcal · 6,420 steps')).toBeInTheDocument();

    act(() => {
      showFoodLogToast({
        action: 'logged',
        name: 'Oats',
        mealType: 'breakfast',
        calories: 150,
        dateKey: TODAY,
      });
    });

    await waitFor(() => {
      expect(screen.queryByTestId('app-toast')).toBeNull();
      expect(screen.getByTestId('food-log-toast')).toBeInTheDocument();
    });
    expect(screen.getByText('Logged Oats')).toBeInTheDocument();
  });
});
