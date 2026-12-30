import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HomeScreen } from './HomeScreen.tsx';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { StepEntry } from '../../../types/measurements.ts';
import type {
  CalorieTargetSelection,
  UserData,
} from '../../../types/userData.ts';

let initialStoreState: ReturnType<typeof useEnergyMapStore.getState>;

const stubWidths = (frame: number, candidates: number[]) => {
  Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => frame,
  });
  Object.defineProperty(window.HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get(this: HTMLElement) {
      const probe = this.parentElement;
      return probe?.getAttribute('aria-hidden') === 'true'
        ? candidates[[...probe.children].indexOf(this)]
        : 0;
    },
  });
};

beforeEach(() => {
  initialStoreState = useEnergyMapStore.getState();
});

afterEach(() => {
  delete (window.HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  delete (window.HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
  useEnergyMapStore.setState(initialStoreState, true);
});

const renderHomeScreen = (props = {}) => {
  const today = getTodayDateKey();
  const handlers = {
    onOpenDailyActivityOverride: vi.fn(),
    onOpenActivityHub: vi.fn(),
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
      isGoalLocked={false}
      trainingSessions={[]}
      trainingCalories={440}
      cardioSessions={[]}
      calculateCardioCalories={() => 0}
      totalCardioBurn={508}
      heroActionOpeners={{}}
      {...handlers}
      {...props}
    />
  );

  return { ...utils, handlers, today };
};

describe("HomeScreen Today's Activity Burn", () => {
  it('formats total and segment calorie numbers with commas and uses a coloured dot instead of the segment icon', () => {
    stubWidths(340, [300, 180]);
    const today = getTodayDateKey();
    renderHomeScreen({
      userData: {
        ...initialStoreState.userData,
        stepEntries: [{ date: today, steps: 6000 }],
      },
      trainingCalories: 1250,
      totalCardioBurn: 508,
    });

    const totalEl = screen.getByTestId('activity-burn-total');
    expect(totalEl.textContent).toMatch(/^\d{1,3},\d{3}\s*kcal$/);

    const workoutBtn = screen.getByRole('button', { name: 'Open Workout hub' });
    expect(workoutBtn).toHaveTextContent('Training 1,250');

    const row = screen.getByTestId('activity-burn-segments-row');
    expect(row).toHaveClass('flex-nowrap');
    expect(row).not.toHaveClass('flex-wrap');

    expect(
      within(workoutBtn).getByTestId('activity-burn-segment-dot')
    ).toHaveClass('bg-accent-blue');
    const svgs = [...workoutBtn.querySelectorAll('svg')];
    expect(svgs).toHaveLength(1);
    expect(svgs[0]).toHaveAttribute('width', '11');
    expect(svgs[0]).toHaveAttribute('height', '11');
  });

  it('shows full labels and values when everything fits on one line', () => {
    stubWidths(320, [300, 180]);
    renderHomeScreen();

    const container = screen.getByTestId('activity-burn-segments');
    expect(container).toHaveAttribute('data-layout', 'full');

    const row = screen.getByTestId('activity-burn-segments-row');
    expect(
      within(row).getByRole('button', { name: 'Open Steps hub' })
    ).toHaveTextContent(/Steps\s+\d+/);
    expect(
      within(row).getByRole('button', { name: 'Open Workout hub' })
    ).toHaveTextContent('Training 440');
    expect(
      within(row).getByRole('button', { name: 'Open Cardio hub' })
    ).toHaveTextContent('Cardio 508');
    expect(
      within(row).getByRole('button', {
        name: "Adjust today's NEAT activity level",
      })
    ).toHaveTextContent(/NEAT\s+\d+/);
  });

  it('sheds segment names first while keeping values and click handlers when full layout overflows', async () => {
    const user = userEvent.setup();
    stubWidths(240, [300, 210]);
    const { handlers } = renderHomeScreen();

    const container = screen.getByTestId('activity-burn-segments');
    expect(container).toHaveAttribute('data-layout', 'values');

    const row = screen.getByTestId('activity-burn-segments-row');
    const stepsBtn = within(row).getByRole('button', {
      name: 'Open Steps hub',
    });
    const workoutBtn = within(row).getByRole('button', {
      name: 'Open Workout hub',
    });
    const cardioBtn = within(row).getByRole('button', {
      name: 'Open Cardio hub',
    });
    const neatBtn = within(row).getByRole('button', {
      name: "Adjust today's NEAT activity level",
    });

    expect(stepsBtn).not.toHaveTextContent('Steps');
    expect(stepsBtn.textContent.trim()).toMatch(/^\d+$/);
    expect(workoutBtn).not.toHaveTextContent('Training');
    expect(workoutBtn).toHaveTextContent('440');
    expect(cardioBtn).not.toHaveTextContent('Cardio');
    expect(cardioBtn).toHaveTextContent('508');
    expect(neatBtn).not.toHaveTextContent('NEAT');
    expect(neatBtn.textContent.trim()).toMatch(/^\d+$/);

    for (const btn of [stepsBtn, workoutBtn, cardioBtn, neatBtn]) {
      expect(
        within(btn).getByTestId('activity-burn-segment-dot')
      ).toBeInTheDocument();
      expect(btn.querySelectorAll('svg')).toHaveLength(1);
    }

    await user.click(workoutBtn);
    expect(handlers.onOpenActivityHub).toHaveBeenCalledWith('workout');

    await user.click(neatBtn);
    expect(handlers.onOpenDailyActivityOverride).toHaveBeenCalledTimes(1);
  });

  it('sheds calorie values second leaving only icon and chevron when values layout also overflows', async () => {
    const user = userEvent.setup();
    stubWidths(150, [300, 210]);
    const { handlers } = renderHomeScreen();

    const container = screen.getByTestId('activity-burn-segments');
    expect(container).toHaveAttribute('data-layout', 'icons');

    const row = screen.getByTestId('activity-burn-segments-row');
    const buttons = within(row).getAllByRole('button');
    expect(buttons).toHaveLength(4);

    for (const btn of buttons) {
      expect(btn.textContent.trim()).toBe('');
      expect(within(btn).queryByTestId('activity-burn-segment-dot')).toBeNull();
      expect(btn.querySelectorAll('svg')).toHaveLength(2);
    }

    await user.click(
      within(row).getByRole('button', { name: 'Open Steps hub' })
    );
    expect(handlers.onOpenActivityHub).toHaveBeenCalledWith('steps');

    await user.click(
      within(row).getByRole('button', { name: 'Open Cardio hub' })
    );
    expect(handlers.onOpenActivityHub).toHaveBeenCalledWith('cardio');

    await user.click(
      within(row).getByRole('button', {
        name: "Adjust today's NEAT activity level",
      })
    );
    expect(handlers.onOpenDailyActivityOverride).toHaveBeenCalledTimes(1);
  });

  it('re-evaluates layout dynamically when burn values update', () => {
    let candidates = [300, 180];
    Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 310,
    });
    Object.defineProperty(window.HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get() {
        const probe = this.parentElement;
        return probe?.getAttribute('aria-hidden') === 'true'
          ? candidates[[...probe.children].indexOf(this)]
          : 0;
      },
    });

    const today = getTodayDateKey();
    const sharedProps = {
      userData: {
        ...initialStoreState.userData,
        stepEntries: [{ date: today, steps: 6000 }] as StepEntry[],
      },
      selectedGoal: 'maintenance' as const,
      isGoalLocked: false,
      trainingSessions: [],
      cardioSessions: [],
      calculateCardioCalories: () => 0,
      totalCardioBurn: 508,
      heroActionOpeners: {},
      onOpenDailyActivityOverride: vi.fn(),
      onOpenActivityHub: vi.fn(),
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

    const { rerender } = render(
      <HomeScreen {...sharedProps} trainingCalories={440} />
    );
    expect(screen.getByTestId('activity-burn-segments')).toHaveAttribute(
      'data-layout',
      'full'
    );

    // Simulate larger numbers pushing full-mode probe past container width
    candidates = [340, 220];
    rerender(<HomeScreen {...sharedProps} trainingCalories={1440} />);
    expect(screen.getByTestId('activity-burn-segments')).toHaveAttribute(
      'data-layout',
      'values'
    );
    expect(
      screen.getByRole('button', { name: 'Open Workout hub' })
    ).toHaveTextContent('1,440');
  });

  it('labels Steps as estimated and matches active Calorie Target TDEE when disconnected with zero tracked steps', () => {
    stubWidths(340, [300, 180]);
    const today = getTodayDateKey();
    useEnergyMapStore.setState({
      userData: {
        ...initialStoreState.userData,
        stepRanges: ['10k', '12k'],
        calorieTargetSelection: {
          type: 'step_range',
          stepRange: '12k',
        } as CalorieTargetSelection,
        stepEntries: [],
        heroTileLeftMetric: 'steps',
      },
    });

    const targetDetails = useEnergyMapStore
      .getState()
      .calculateTargetForGoal('12k', false, 'maintenance', {
        stepMetrics: null,
        tefContext: { mode: 'off', enabled: false },
        dateKey: today,
      });

    renderHomeScreen({
      userData: useEnergyMapStore.getState().userData,
      healthSyncConnected: false,
      trainingCalories: 0,
      totalCardioBurn: 0,
    });

    const row = screen.getByTestId('activity-burn-segments-row');
    expect(
      within(row).getByRole('button', { name: 'Open Steps hub' })
    ).toHaveTextContent(
      `Steps (Est.) ${Math.round(targetDetails.breakdown.stepCalories)}`
    );

    const expectedPct = Math.round(
      ((Math.round(targetDetails.breakdown.stepCalories) +
        Math.round(targetDetails.breakdown.baseActivity)) /
        Math.round(targetDetails.breakdown.total)) *
        100
    );
    const breakdownBtn = screen.getByRole('button', {
      name: "Open today's calorie breakdown",
    });
    expect(breakdownBtn).toHaveTextContent(`~${expectedPct}% TDEE`);
    expect(breakdownBtn).toHaveAttribute(
      'title',
      expect.stringContaining(
        `${targetDetails.breakdown.total.toLocaleString()} kcal`
      )
    );

    // The Steps hero tile continues to show real tracked steps (0), never injected 12k.
    expect(screen.queryByText('12,000')).not.toBeInTheDocument();
  });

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

  it('merges Custom TDEE Modifier into the single breakdown pill when enabled and non-zero', () => {
    const today = getTodayDateKey();
    const { rerender } = render(
      <HomeScreen
        userData={{
          ...initialStoreState.userData,
          stepEntries: [{ date: today, steps: 6000 }] as StepEntry[],
          customTdeeModifierEnabled: true,
          customTdeeModifierPercent: 10,
        }}
        selectedGoal="maintenance"
        isGoalLocked={false}
        calculateCardioCalories={() => 0}
        onOpenTodayBreakdown={vi.fn()}
      />
    );

    const breakdownBtn = screen.getByRole('button', {
      name: "Open today's calorie breakdown",
    });
    expect(breakdownBtn).toHaveTextContent(/~\d+% TDEE/);
    expect(breakdownBtn).toHaveTextContent('+10%');
    expect(screen.queryByText('+10% TDEE')).not.toBeInTheDocument();

    rerender(
      <HomeScreen
        userData={{
          ...initialStoreState.userData,
          stepEntries: [{ date: today, steps: 6000 }] as StepEntry[],
          customTdeeModifierEnabled: false,
          customTdeeModifierPercent: 10,
        }}
        selectedGoal="maintenance"
        isGoalLocked={false}
        calculateCardioCalories={() => 0}
        onOpenTodayBreakdown={vi.fn()}
      />
    );

    expect(
      screen.getByRole('button', {
        name: "Open today's calorie breakdown",
      })
    ).not.toHaveTextContent('+10%');
  });

  it('adapts the inline EPOC readout from full label to compact number when header space narrows', () => {
    const today = getTodayDateKey();
    const userData = {
      ...initialStoreState.userData,
      epocEnabled: true,
      stepEntries: [{ date: today, steps: 6000 }],
      cardioSessions: [
        {
          id: 'c1',
          date: today,
          type: 'running',
          activeDurationSeconds: 2700,
          intensity: 'high',
        },
      ],
    } as unknown as UserData;

    stubWidths(360, [300, 180]);
    const calcCardio = () => 508;
    const { rerender } = renderHomeScreen({
      userData,
      cardioSessions: userData.cardioSessions,
      calculateCardioCalories: calcCardio,
      totalCardioBurn: 508,
    });

    const header = screen.getByTestId('activity-burn-header');
    const epocEl = screen.getByTestId('activity-burn-epoc');
    expect(header).toHaveAttribute('data-epoc-layout', 'full');
    expect(epocEl.textContent).toMatch(/^\+\d[\d,]* EPOC$/);
    expect(epocEl).toHaveAttribute(
      'aria-label',
      expect.stringMatching(/^\+\d[\d,]* kcal EPOC$/)
    );

    stubWidths(260, [300, 180]);
    rerender(
      <HomeScreen
        userData={userData}
        cardioSessions={userData.cardioSessions}
        calculateCardioCalories={calcCardio}
        totalCardioBurn={508}
        selectedGoal="maintenance"
        isGoalLocked={false}
        onOpenTodayBreakdown={vi.fn()}
      />
    );

    expect(screen.getByTestId('activity-burn-header')).toHaveAttribute(
      'data-epoc-layout',
      'short'
    );
    expect(screen.getByTestId('activity-burn-epoc').textContent).toMatch(
      /^\+\d[\d,]*$/
    );
  });

  it("recomputes today's Activity Burn TDEE when store bmr changes", () => {
    const today = getTodayDateKey();
    const userData = {
      ...initialStoreState.userData,
      stepEntries: [{ date: today, steps: 6000 }],
    };

    renderHomeScreen({ userData });
    const tdeeBtn = screen.getByRole('button', {
      name: "Open today's calorie breakdown",
    });
    const initialText = tdeeBtn.textContent;

    const nextBmr = initialStoreState.bmr + 400;
    useEnergyMapStore.setState({ bmr: nextBmr });

    return waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: "Open today's calorie breakdown",
        }).textContent
      ).not.toBe(initialText);
    });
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
      phases: [
        {
          id: 1,
          name: 'Spring Cut',
          startDate: '2026-10-01' as DateKey,
          endDate: null,
          goalType: 'cutting',
          targetWeight: null,
          targetBodyFat: null,
          startingWeight: 80,
          status: 'active',
          color: 'bg-accent-blue',
          createdAt: 1700000000000,
          dailyLogs: {},
          metrics: {},
        },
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
  it('shows planned clarification note when connected and target steps differ from tracked steps', () => {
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
      activeTargetResolution: {
        mode: 'planned',
        steps: 10000,
        plannedSteps: 10000,
        targetType: 'step_goal',
        sourceLabel: 'Daily Step Target',
        shortLabel: '10k',
        isImplicitRangeFallback: false,
      },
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
    expect(
      screen.getByText(/Activity Burn tracks your real/i)
    ).toBeInTheDocument();
    expect(screen.getByTestId('home-calorie-map')).toHaveTextContent(
      'Choose & compare daily targets'
    );
    expect(screen.getByTestId('home-calorie-map')).not.toHaveTextContent(
      'Planned · 10k'
    );
  });

  it('shows Steps (Est.) when disconnected with zero tracked steps', () => {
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

    expect(
      within(screen.getByTestId('activity-burn-segments-row')).getByText(
        'Steps (Est.)'
      )
    ).toBeInTheDocument();
    expect(screen.getByTestId('home-calorie-map')).toHaveTextContent(
      'Choose & compare daily targets'
    );
    expect(screen.getByTestId('home-calorie-map')).not.toHaveTextContent(
      'Est. · 10k'
    );
  });
});
