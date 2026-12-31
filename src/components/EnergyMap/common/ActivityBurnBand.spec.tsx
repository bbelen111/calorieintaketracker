import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ActivityBurnBand } from './ActivityBurnBand.tsx';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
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

const renderBand = (props = {}) => {
  const handlers = {
    onOpenDailyActivityOverride: vi.fn(),
    onOpenActivityHub: vi.fn(),
    onOpenTodayBreakdown: vi.fn(),
  };
  const utils = render(
    <ActivityBurnBand
      userData={{
        ...initialStoreState.userData,
        stepEntries: [{ date: getTodayDateKey(), steps: 6000 }] as StepEntry[],
      }}
      selectedGoal="maintenance"
      trainingSessions={[]}
      trainingCalories={440}
      cardioSessions={[]}
      calculateCardioCalories={() => 0}
      totalCardioBurn={508}
      {...handlers}
      {...props}
    />
  );
  return { ...utils, handlers };
};

describe('ActivityBurnBand', () => {
  it('formats total and segment calorie numbers with commas and uses a coloured dot instead of the segment icon', () => {
    stubWidths(340, [300, 180]);
    const today = getTodayDateKey();
    renderBand({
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
    expect(svgs[0]).toHaveAttribute('width', '12');
    expect(svgs[0]).toHaveAttribute('height', '12');
  });

  it('shows full labels and values when everything fits on one line', () => {
    stubWidths(320, [300, 180]);
    renderBand();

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

  it('stacks names over values, with the same click handlers, when one line overflows', async () => {
    const user = userEvent.setup();
    stubWidths(240, [300, 210]);
    const { handlers } = renderBand();

    const container = screen.getByTestId('activity-burn-segments');
    expect(container).toHaveAttribute('data-layout', 'stacked');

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

    expect(stepsBtn).toHaveTextContent(/^Steps \d+$/);
    expect(workoutBtn).toHaveTextContent('Training 440');
    expect(cardioBtn).toHaveTextContent('Cardio 508');
    expect(neatBtn).toHaveTextContent(/^NEAT \d+$/);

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

  it('leaves only icon and chevron when the stacked layout also overflows', async () => {
    const user = userEvent.setup();
    stubWidths(150, [300, 210]);
    const { handlers } = renderBand();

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
      trainingSessions: [],
      cardioSessions: [],
      calculateCardioCalories: () => 0,
      totalCardioBurn: 508,
      onOpenDailyActivityOverride: vi.fn(),
      onOpenActivityHub: vi.fn(),
      onOpenTodayBreakdown: vi.fn(),
    };

    const { rerender } = render(
      <ActivityBurnBand {...sharedProps} trainingCalories={440} />
    );
    expect(screen.getByTestId('activity-burn-segments')).toHaveAttribute(
      'data-layout',
      'full'
    );

    // Simulate larger numbers pushing full-mode probe past container width
    candidates = [340, 220];
    rerender(<ActivityBurnBand {...sharedProps} trainingCalories={1440} />);
    expect(screen.getByTestId('activity-burn-segments')).toHaveAttribute(
      'data-layout',
      'stacked'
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
      },
    });

    const targetDetails = useEnergyMapStore
      .getState()
      .calculateTargetForGoal('12k', false, 'maintenance', {
        stepMetrics: null,
        tefContext: { mode: 'off', enabled: false },
        dateKey: today,
      });

    renderBand({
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

    // The part of the bar that stands on planned steps is drawn faded.
    const bar = screen.getByTestId('activity-burn-bar');
    expect(bar.querySelector('[data-burn-segment="steps"]')).toHaveClass(
      'opacity-45'
    );
    expect(bar.querySelector('[data-burn-segment="neat"]')).not.toHaveClass(
      'opacity-45'
    );
  });

  it('merges Custom TDEE Modifier into the single breakdown pill when enabled and non-zero', () => {
    const today = getTodayDateKey();
    const { rerender } = render(
      <ActivityBurnBand
        userData={{
          ...initialStoreState.userData,
          stepEntries: [{ date: today, steps: 6000 }] as StepEntry[],
          customTdeeModifierEnabled: true,
          customTdeeModifierPercent: 10,
        }}
        selectedGoal="maintenance"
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
      <ActivityBurnBand
        userData={{
          ...initialStoreState.userData,
          stepEntries: [{ date: today, steps: 6000 }] as StepEntry[],
          customTdeeModifierEnabled: false,
          customTdeeModifierPercent: 10,
        }}
        selectedGoal="maintenance"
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
    const { rerender } = renderBand({
      userData,
      cardioSessions: userData.cardioSessions,
      calculateCardioCalories: calcCardio,
      totalCardioBurn: 508,
    });

    const header = screen.getByTestId('activity-burn-header');
    const epocEl = screen.getByTestId('activity-burn-epoc');
    expect(header).toHaveAttribute('data-layout', 'full');
    expect(epocEl.textContent).toMatch(/^\+\d[\d,]* EPOC$/);
    expect(epocEl).toHaveAttribute(
      'aria-label',
      expect.stringMatching(/^\+\d[\d,]* kcal EPOC$/)
    );

    stubWidths(260, [300, 240]);
    rerender(
      <ActivityBurnBand
        userData={userData}
        cardioSessions={userData.cardioSessions}
        calculateCardioCalories={calcCardio}
        totalCardioBurn={508}
        selectedGoal="maintenance"
        onOpenTodayBreakdown={vi.fn()}
      />
    );

    expect(screen.getByTestId('activity-burn-header')).toHaveAttribute(
      'data-layout',
      'short'
    );
    expect(screen.getByTestId('activity-burn-epoc').textContent).toMatch(
      /^\+\d[\d,]*$/
    );
  });

  it('shortens the pill last, so the total is never crowded', () => {
    stubWidths(200, [300, 240, 180]);
    renderBand();
    expect(screen.getByTestId('activity-burn-header')).toHaveAttribute(
      'data-layout',
      'tight'
    );
    expect(
      screen.getByRole('button', { name: "Open today's calorie breakdown" })
    ).toHaveTextContent(/^~\d+%$/);
  });

  it("recomputes today's Activity Burn TDEE when store bmr changes", () => {
    const today = getTodayDateKey();
    const userData = {
      ...initialStoreState.userData,
      stepEntries: [{ date: today, steps: 6000 }],
    };

    renderBand({ userData });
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

  it('keeps every colour mounted so a newly logged one grows into the bar', () => {
    const { rerender } = renderBand({ trainingCalories: 0 });
    const training = screen
      .getByTestId('activity-burn-bar')
      .querySelector('[data-burn-segment="training"]');
    expect(training).toHaveStyle({ flexGrow: '0' });
    expect(
      screen.queryByRole('button', { name: 'Open Workout hub' })
    ).not.toBeInTheDocument();

    rerender(
      <ActivityBurnBand
        userData={initialStoreState.userData}
        selectedGoal="maintenance"
        trainingCalories={440}
        totalCardioBurn={508}
        onOpenActivityHub={vi.fn()}
      />
    );
    expect(training).toBeInTheDocument();
    expect(training).toHaveStyle({ flexGrow: '440' });
    expect(
      screen.getByRole('button', { name: 'Open Workout hub' })
    ).toBeInTheDocument();
  });
});
