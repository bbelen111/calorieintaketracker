import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HomeScreen } from './HomeScreen.tsx';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import { makePhase } from '../../../../tests/helpers/phasePlanFixtures.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { StepEntry } from '../../../types/measurements.ts';

let initialStoreState: ReturnType<typeof useEnergyMapStore.getState>;

beforeEach(() => {
  initialStoreState = useEnergyMapStore.getState();
});

afterEach(() => {
  useEnergyMapStore.setState(initialStoreState, true);
});

const renderHomeScreen = (props = {}) => {
  const today = getTodayDateKey();
  const handlers = {
    onOpenTodayBreakdown: vi.fn(),
    onOpenGoalBreakdown: vi.fn(),
    onGoalClick: vi.fn(),
    onOpenGoalInfo: vi.fn(),
    onOpenActivePhase: vi.fn(),
    onStartPhase: vi.fn(),
    onTrainingDayClick: vi.fn(),
    onAddCardioClick: vi.fn(),
    onOpenCalorieMap: vi.fn(),
  };

  const utils = render(
    <HomeScreen
      userData={{
        ...initialStoreState.userData,
        stepEntries: [{ date: today, steps: 6000 }] as StepEntry[],
      }}
      selectedGoal="maintenance"
      trainingSessions={[]}
      trainingCalories={440}
      cardioSessions={[]}
      totalCardioBurn={508}
      heroActionOpeners={{}}
      {...handlers}
      {...props}
    />
  );

  return { ...utils, handlers, today };
};

describe('HomeScreen goal card', () => {
  it('opens the goal breakdown from the big goal tile and goal modal from the Change goal header button', async () => {
    const user = userEvent.setup();
    const { handlers } = renderHomeScreen();

    await user.click(screen.getByRole('button', { name: /Tap for breakdown/ }));
    expect(handlers.onOpenGoalBreakdown).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenTodayBreakdown).not.toHaveBeenCalled();
    expect(handlers.onGoalClick).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Change goal' }));
    expect(handlers.onGoalClick).toHaveBeenCalledTimes(1);
  });

  it('falls back to onOpenTodayBreakdown when onOpenGoalBreakdown is omitted', async () => {
    const user = userEvent.setup();
    const { handlers } = renderHomeScreen({ onOpenGoalBreakdown: undefined });

    await user.click(screen.getByRole('button', { name: /Tap for breakdown/ }));
    expect(handlers.onOpenTodayBreakdown).toHaveBeenCalledTimes(1);
  });

  it('dismisses the phase prompt from the inline X button, turns off homePhasePromptEnabled, and keeps Goal Progress with View ledger', async () => {
    const user = userEvent.setup();
    const openLedger = vi.fn();
    useEnergyMapStore.setState({
      userData: {
        ...initialStoreState.userData,
        homePhasePromptEnabled: true,
      },
    });

    renderHomeScreen({
      userData: undefined,
      heroActionOpeners: { streak: openLedger },
    });

    expect(screen.getByTestId('goal-plan-progress-card')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Start a phase/ })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide phase prompt' }));

    expect(useEnergyMapStore.getState().userData.homePhasePromptEnabled).toBe(
      false
    );
    expect(screen.getByTestId('goal-plan-phase-prompt')).toHaveAttribute(
      'data-exiting',
      'true'
    );
    await waitFor(() => {
      expect(
        screen.queryByTestId('goal-plan-phase-prompt')
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('goal-plan-progress-card')).toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-footer-stat')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Start a phase/ })
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /View daily balance/ })
    );
    expect(openLedger).toHaveBeenCalledTimes(1);
  });

  it('dismisses a goal-state nudge from its inline X button and stores the dismissed kind', async () => {
    const user = userEvent.setup();
    useEnergyMapStore.setState({
      userData: {
        ...initialStoreState.userData,
        selectedGoal: 'cutting',
        // 175 full days ago, plus a minute so a re-derive on the next store
        // write still floors to 175 (25 weeks).
        goalChangedAt: Date.now() - 175 * 24 * 60 * 60 * 1000 - 60 * 1000,
        dismissedGoalNudge: null,
      },
      goalDurationDays: 175,
    });

    renderHomeScreen({ userData: undefined, selectedGoal: 'cutting' });

    expect(screen.getByTestId('goal-plan-nudge')).toHaveTextContent(
      '25 weeks cutting'
    );

    await user.click(screen.getByRole('button', { name: 'Dismiss warning' }));

    expect(useEnergyMapStore.getState().userData.dismissedGoalNudge).toBe(
      'longCut'
    );
    await waitFor(() => {
      expect(screen.queryByTestId('goal-plan-nudge')).not.toBeInTheDocument();
    });
  });
});

describe('HomeScreen today card', () => {
  it("leaves today's burn to the Activity bar", () => {
    renderHomeScreen();
    expect(screen.queryByText('Activity Burn')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Open Steps hub' })
    ).not.toBeInTheDocument();
  });
});

describe('HomeScreen card order', () => {
  const getVisibleCardOrder = (container: HTMLElement) => {
    const stack = container.firstElementChild;
    if (!stack) return [];
    return [...stack.children].map((child) => {
      if (child.getAttribute('data-testid') === 'goal-plan-card') {
        return 'today';
      }
      if (
        child.getAttribute('data-testid') === 'goal-plan-band' ||
        child.querySelector('[data-testid="goal-plan-progress-card"]')
      ) {
        return 'progress';
      }
      if (child.getAttribute('data-testid') === 'home-quick-start') {
        return 'quickStart';
      }
      if (child.getAttribute('data-testid') === 'home-calorie-map') {
        return 'calorieMap';
      }
      return 'unknown';
    });
  };

  it('renders Today pinned at the top followed by Goal Progress, Quick Start and Calorie Map by default', () => {
    const { container } = renderHomeScreen();
    expect(getVisibleCardOrder(container)).toEqual([
      'today',
      'progress',
      'quickStart',
      'calorieMap',
    ]);
  });

  it('respects user-configured homeSectionOrder while keeping Today pinned first', () => {
    const { container } = renderHomeScreen({
      userData: {
        ...initialStoreState.userData,
        homeSectionOrder: ['calorieMap', 'quickStart', 'progress'],
      },
    });

    expect(getVisibleCardOrder(container)).toEqual([
      'today',
      'calorieMap',
      'quickStart',
      'progress',
    ]);
  });

  it('reorders the Active Phase card when a phase is active', () => {
    useEnergyMapStore.setState({
      phasePlans: [
        makePhase(
          { name: 'Spring Cut', startDate: '2026-10-01' as DateKey },
          { from: '2026-10-01' as DateKey }
        ),
      ],
    });

    const { container } = renderHomeScreen({
      userData: {
        ...initialStoreState.userData,
        homeSectionOrder: ['quickStart', 'progress', 'calorieMap'],
      },
    });

    expect(getVisibleCardOrder(container)).toEqual([
      'today',
      'quickStart',
      'progress',
      'calorieMap',
    ]);
    expect(screen.getByText('Spring Cut')).toBeInTheDocument();
  });

  it('normalizes partial or invalid homeSectionOrder back to a full permutation', () => {
    const { container } = renderHomeScreen({
      userData: {
        ...initialStoreState.userData,
        homeSectionOrder: ['quickStart', 'unknown-card' as never, 'quickStart'],
      },
    });

    expect(getVisibleCardOrder(container)).toEqual([
      'today',
      'quickStart',
      'progress',
      'calorieMap',
    ]);
  });
});

describe('HomeScreen Option A target clarity', () => {
  it('names the planned steps under the goal calories', () => {
    renderHomeScreen({
      userData: {
        ...initialStoreState.userData,
        stepGoal: 10000,
        stepEntries: [
          {
            date: getTodayDateKey(),
            steps: 6420,
            source: 'healthConnect',
          },
        ],
      },
      healthSyncConnected: true,
      activeTargetCue: {
        mode: 'planned',
        shortText: 'Planned · 10k',
        tone: 'planned',
        isLiveDot: false,
        isAutoBumped: false,
        isEstimated: false,
        homeSubtitle: 'planned for 10,000 steps',
      },
      calorieTarget: {
        type: 'step_goal',
        steps: 10000,
        targetCalories: 2300,
        tdee: 2800,
      },
    });

    expect(screen.getByTestId('goal-plan-subtitle')).toHaveTextContent(
      'planned for 10,000 steps'
    );
    expect(screen.getByTestId('home-calorie-map')).toHaveTextContent(
      'Choose & compare daily targets'
    );
    expect(screen.getByTestId('home-calorie-map')).not.toHaveTextContent(
      'Planned · 10k'
    );
  });

  it('keeps the Calorie Map subtitle static when steps are estimated', () => {
    renderHomeScreen({
      userData: {
        ...initialStoreState.userData,
        stepGoal: 10000,
        stepEntries: [],
      },
      healthSyncConnected: false,
      activeTargetCue: {
        mode: 'est_fallback',
        shortText: 'Est. · 10k',
        tone: 'estimate',
        isLiveDot: false,
        isAutoBumped: false,
        isEstimated: true,
        homeSubtitle: 'est. at 10,000 steps',
      },
    });

    expect(screen.getByTestId('home-calorie-map')).toHaveTextContent(
      'Choose & compare daily targets'
    );
    expect(screen.getByTestId('home-calorie-map')).not.toHaveTextContent(
      'Est. · 10k'
    );
  });
});
