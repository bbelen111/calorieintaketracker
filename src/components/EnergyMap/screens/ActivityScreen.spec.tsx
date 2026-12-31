import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ActivityScreen } from './ActivityScreen.tsx';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { HealthConnectStatus } from '../../../constants/health/healthSources.ts';
import {
  getTodayDateKey,
  getWindowDateKeys,
  shiftDateKey,
} from '../../../utils/data/dateKeys.ts';
import type { CardioSession } from '../../../types/sessions.ts';
import type { CardioType } from '../../../types/sessions.ts';

let initialStoreState: ReturnType<typeof useEnergyMapStore.getState>;

beforeEach(() => {
  initialStoreState = useEnergyMapStore.getState();
});

afterEach(() => {
  useEnergyMapStore.setState(initialStoreState, true);
});

const renderActivityScreen = (props = {}) =>
  render(
    <ActivityScreen
      healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
      onOpenStepTracker={vi.fn()}
      onOpenStepsHub={vi.fn()}
      onOpenWorkoutHub={vi.fn()}
      onOpenCardioHub={vi.fn()}
      onAddTrainingSession={vi.fn()}
      onAddCardioSession={vi.fn()}
      onOpenActivitySettings={vi.fn()}
      calculateCardioCalories={() => 180}
      {...props}
    />
  );

describe('ActivityScreen', () => {
  it('renders a clean Activity top bar without subtitle and shows all three hero cards in default order', () => {
    const today = getTodayDateKey();
    renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        stepEntries: [{ date: today, steps: 6420 }],
        stepGoal: 10000,
      },
      trainingSessions: [],
      trainingCalories: 0,
      cardioSessions: [],
      totalCardioBurn: 0,
    });

    expect(
      screen.getByRole('heading', { name: 'Activity', level: 1 })
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Steps, workouts and cardio')
    ).not.toBeInTheDocument();
    const orderButton = screen.getByRole('button', {
      name: 'Customize Activity order',
    });
    expect(orderButton).toBeInTheDocument();
    expect(orderButton).toHaveClass('rounded-xl', 'px-3.5', 'py-2.5');

    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      'Activity Burn',
      "Today's Steps",
      'Workouts',
      'Cardio',
    ]);
    expect(screen.getByText('6,420')).toBeInTheDocument();
  });

  it('matches Activity header button sizing on all three card quick-action buttons', () => {
    renderActivityScreen();

    const stepTrackerBtn = screen.getByRole('button', {
      name: 'Open step tracker',
    });
    const logWorkoutBtn = screen.getByRole('button', { name: 'Log workout' });
    const logCardioBtn = screen.getByRole('button', { name: 'Log cardio' });

    for (const button of [stepTrackerBtn, logWorkoutBtn, logCardioBtn]) {
      expect(button).toHaveClass(
        'rounded-xl',
        'px-3.5',
        'py-2.5',
        'shrink-0',
        'font-semibold',
        'gap-2'
      );
      const icon = button.querySelector('svg');
      expect(icon).toHaveAttribute('width', '20');
      expect(icon).toHaveAttribute('height', '20');
    }

    for (const button of [logWorkoutBtn, logCardioBtn]) {
      const label = within(button).getByText('Log');
      expect(label).toHaveClass('leading-none', 'md:leading-normal');
    }
  });

  it('respects user-configured activityHeroOrder', () => {
    renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        activityHeroOrder: ['cardio', 'workout', 'steps'],
      },
    });

    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      'Activity Burn',
      'Cardio',
      'Workouts',
      "Today's Steps",
    ]);
  });

  it('opens Steps hub from the Steps hero and Step Tracker from its shortcut without opening the hub', async () => {
    const user = userEvent.setup();
    const onOpenStepsHub = vi.fn();
    const onOpenStepTracker = vi.fn();

    renderActivityScreen({
      onOpenStepsHub,
      onOpenStepTracker,
    });

    await user.click(screen.getByRole('button', { name: 'Open step tracker' }));
    expect(onOpenStepTracker).toHaveBeenCalledTimes(1);
    expect(onOpenStepsHub).not.toHaveBeenCalled();

    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest('[role="button"]');
    await user.click(stepsCard!);
    expect(onOpenStepsHub).toHaveBeenCalledTimes(1);
    expect(onOpenStepTracker).toHaveBeenCalledTimes(1);
  });

  it('fires quick Log buttons without opening the hubs and opens hubs on hero tap', async () => {
    const user = userEvent.setup();
    const onOpenWorkoutHub = vi.fn();
    const onOpenCardioHub = vi.fn();
    const onAddTrainingSession = vi.fn();
    const onAddCardioSession = vi.fn();

    renderActivityScreen({
      onOpenWorkoutHub,
      onOpenCardioHub,
      onAddTrainingSession,
      onAddCardioSession,
    });

    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    expect(onAddTrainingSession).toHaveBeenCalledTimes(1);
    expect(onOpenWorkoutHub).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Log cardio' }));
    expect(onAddCardioSession).toHaveBeenCalledTimes(1);
    expect(onOpenCardioHub).not.toHaveBeenCalled();

    const workoutCard = screen
      .getByRole('heading', { name: 'Workouts' })
      .closest('[role="button"]');
    await user.click(workoutCard!);
    expect(onOpenWorkoutHub).toHaveBeenCalledTimes(1);

    const cardioCard = screen
      .getByRole('heading', { name: 'Cardio' })
      .closest('[role="button"]');
    await user.click(cardioCard!);
    expect(onOpenCardioHub).toHaveBeenCalledTimes(1);
  });

  it('keeps the persistent Activity header and swaps the Order button for Back when a hub is active', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();

    renderActivityScreen({
      activeHub: 'workout',
      onBack,
      hubContent: <div>Mock Hub Content</div>,
    });

    expect(
      screen.getByRole('heading', { name: 'Activity / Workouts', level: 1 })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Customize Activity order' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Mock Hub Content')).toBeInTheDocument();

    const backButton = screen.getByRole('button', { name: 'Back to Activity' });
    await user.click(backButton);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('renders fresh days as a header and one week row, with concise hub links', () => {
    renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        stepEntries: [],
        stepGoal: 10000,
      },
      trainingSessions: [],
      trainingCalories: 0,
      cardioSessions: [],
      totalCardioBurn: 0,
    });

    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]');
    expect(stepsCard).toHaveClass(
      'activity-hero-card',
      'activity-hero-card-steps'
    );
    expect(within(stepsCard!).getByText('/ 10,000 steps')).toBeInTheDocument();
    const zeroPercent = within(stepsCard!).getByText('0%');
    expect(zeroPercent).toHaveClass('text-muted');
    expect(
      within(stepsCard!).getByText('No steps recorded today')
    ).toBeInTheDocument();
    expect(
      within(stepsCard!).getByText('View step history')
    ).toBeInTheDocument();
    expect(within(stepsCard!).getByText('Steps hub')).toBeInTheDocument();
    expect(within(stepsCard!).queryByText(/Goal:/i)).not.toBeInTheDocument();

    const workoutCard = screen
      .getByRole('heading', { name: 'Workouts' })
      .closest<HTMLElement>('[role="button"]');
    expect(workoutCard).toHaveClass(
      'activity-hero-card',
      'activity-hero-card-workout'
    );
    expect(
      within(workoutCard!).getByText('No workouts logged today')
    ).toBeInTheDocument();
    expect(within(workoutCard!).getByText('Workout hub')).toBeInTheDocument();
    // A rest day is one row for the week: no zeros for today.
    expect(
      within(workoutCard!).queryByText('Duration today')
    ).not.toBeInTheDocument();
    expect(within(workoutCard!).getByText('Last 7d')).toBeInTheDocument();

    const cardioCard = screen
      .getByRole('heading', { name: 'Cardio' })
      .closest<HTMLElement>('[role="button"]');
    expect(cardioCard).toHaveClass(
      'activity-hero-card',
      'activity-hero-card-cardio'
    );
    expect(
      within(cardioCard!).getByText('No cardio logged today')
    ).toBeInTheDocument();
    expect(within(cardioCard!).getByText('Cardio hub')).toBeInTheDocument();
    // A rest day is one row for the week: no zeros for today.
    expect(
      within(cardioCard!).queryByText('Duration today')
    ).not.toBeInTheDocument();
    expect(within(cardioCard!).getByText('Last 7d')).toBeInTheDocument();
  });

  it('renders logged day metrics, step distance/burn, goal-based progress tone, and keeps burn and EPOC in the bar', () => {
    const today = getTodayDateKey();
    renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        weight: 75,
        height: 178,
        gender: 'male',
        epocEnabled: true,
        stepEntries: [{ date: today, steps: 6482 }],
        stepGoal: 10000,
      },
      cardioSessions: [
        {
          id: 'cardio-1',
          date: today,
          type: 'running',
          activeDurationSeconds: 2700,
          intensity: 'vigorous',
        },
      ],
      trainingSessions: [
        {
          id: 'train-1',
          date: today,
          type: 'bodybuilding',
          activeDurationSeconds: 7200,
          intensity: 'moderate',
        },
      ],
      trainingTypes: {
        bodybuilding: {
          label: 'Bodybuilding',
          caloriesPerHour: 220,
          epocMultiplier: 0.08,
        },
      },
      trainingCalories: 440,
      cardioTypes: {
        running: {
          label: 'Running',
          met: { moderate: 8, vigorous: 10 },
          epocMultiplier: 0.1,
        },
      },
      calculateCardioCalories: () => 508,
      totalCardioBurn: 508,
    });

    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]');
    expect(
      within(stepsCard!).getByText(/≈ .* km · \d+ kcal/)
    ).toBeInTheDocument();
    const percentEl = within(stepsCard!).getByText('65%');
    expect(percentEl).toHaveClass('text-accent-blue');
    const progressFill = stepsCard!.querySelector('[style*="width: 64.82%"]');
    expect(progressFill).toHaveClass('bg-accent-blue');
    expect(
      within(stepsCard!).getByText('View step history')
    ).toBeInTheDocument();

    const workoutCard = screen
      .getByRole('heading', { name: 'Workouts' })
      .closest<HTMLElement>('[role="button"]');
    expect(
      within(workoutCard!).getByText('1 session · Bodybuilding')
    ).toBeInTheDocument();
    expect(within(workoutCard!).getByText('120').closest('p')).toHaveClass(
      'text-foreground'
    );
    expect(within(workoutCard!).queryByText('440')).not.toBeInTheDocument();
    expect(
      within(workoutCard!).getByText('1 this week · 120 min')
    ).toBeInTheDocument();

    const cardioCard = screen
      .getByRole('heading', { name: 'Cardio' })
      .closest<HTMLElement>('[role="button"]');
    expect(
      within(cardioCard!).getByText('1 session · Running')
    ).toBeInTheDocument();
    expect(within(cardioCard!).getByText('45').closest('p')).toHaveClass(
      'text-foreground'
    );
    expect(within(cardioCard!).queryByText('508')).not.toBeInTheDocument();
    expect(
      within(cardioCard!).getByText('1 this week · 45 min')
    ).toBeInTheDocument();

    // The bar above carries the burn and the EPOC for both.
    const band = screen.getByTestId('activity-burn-band');
    expect(band).toHaveTextContent('440');
    expect(band).toHaveTextContent('508');
    expect(within(band).getByTestId('activity-burn-epoc')).toBeInTheDocument();
  });

  it('renders connected Health Steps card with live dot, Floors, and Step Tracker shortcut', async () => {
    const user = userEvent.setup();
    const onOpenStepsHub = vi.fn();
    const onOpenStepTracker = vi.fn();
    const liveStepData = {
      stepCount: 6482,
      flightsClimbed: 8,
      distanceMeters: 4720,
      targetCalories: 2350,
      breakdown: { total: 2650 },
      difference: -300,
      lastSynced: new Date(),
      tefContext: { mode: 'target' },
    };

    renderActivityScreen({
      healthConnectStatus: HealthConnectStatus.CONNECTED,
      liveStepData,
      onOpenStepsHub,
      onOpenStepTracker,
    });

    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]');
    expect(stepsCard).toHaveClass('border-border');
    expect(within(stepsCard!).queryByText('Active')).not.toBeInTheDocument();
    expect(within(stepsCard!).queryByText(/Synced/i)).not.toBeInTheDocument();
    expect(within(stepsCard!).getByLabelText(/Synced/i)).toBeInTheDocument();
    expect(within(stepsCard!).getByText(/4\.7 km/)).toBeInTheDocument();
    expect(within(stepsCard!).getByText(/8 floors/i)).toBeInTheDocument();
    expect(within(stepsCard!).getByText('6,482')).toBeInTheDocument();
    expect(within(stepsCard!).getByText('65%')).toHaveClass('text-accent-blue');
    expect(stepsCard!.querySelector('[style*="width: 64.82%"]')).toHaveClass(
      'bg-accent-blue'
    );
    expect(within(stepsCard!).queryByText(/TDEE/i)).not.toBeInTheDocument();
    expect(within(stepsCard!).getByText('Steps hub')).toBeInTheDocument();
    expect(
      within(stepsCard!).queryByRole('button', { name: 'Open Calorie Map' })
    ).not.toBeInTheDocument();
    expect(
      within(stepsCard!).queryByRole('button', { name: 'Refresh steps' })
    ).not.toBeInTheDocument();

    await user.click(
      within(stepsCard!).getByRole('button', { name: 'Open step tracker' })
    );
    expect(onOpenStepTracker).toHaveBeenCalledTimes(1);
    expect(onOpenStepsHub).not.toHaveBeenCalled();
  });

  it('renders connected Health Steps zero state with synced copy and hub footer', () => {
    renderActivityScreen({
      healthConnectStatus: HealthConnectStatus.CONNECTED,
      liveStepData: {
        stepCount: 0,
        flightsClimbed: 0,
        distanceMeters: 0,
        targetCalories: 2350,
        breakdown: { total: 2650 },
        difference: -300,
        lastSynced: new Date(),
        tefContext: { mode: 'target' },
      },
    });

    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]');
    expect(
      within(stepsCard!).getByText('No steps synced yet')
    ).toBeInTheDocument();
    expect(
      within(stepsCard!).getByText('View step history')
    ).toBeInTheDocument();
  });

  it('switches the Steps hero progress tone to green once today reaches the step goal', () => {
    const today = getTodayDateKey();
    const { unmount } = renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        stepEntries: [{ date: today, steps: 10500 }],
        stepGoal: 10000,
      },
    });

    let stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]');
    expect(within(stepsCard!).getByText('105%')).toHaveClass(
      'text-accent-green'
    );
    expect(stepsCard!.querySelector('[style*="width: 100%"]')).toHaveClass(
      'bg-accent-green'
    );
    unmount();

    renderActivityScreen({
      healthConnectStatus: HealthConnectStatus.CONNECTED,
      liveStepData: {
        stepCount: 11200,
        flightsClimbed: 0,
        distanceMeters: 0,
        targetCalories: 2350,
        breakdown: { total: 2650 },
        difference: 0,
        lastSynced: new Date(),
        tefContext: { mode: 'target' },
      },
      stepGoal: 10000,
    });

    stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]');
    expect(within(stepsCard!).getByText('112%')).toHaveClass(
      'text-accent-green'
    );
    expect(stepsCard!.querySelector('[style*="width: 100%"]')).toHaveClass(
      'bg-accent-green'
    );
  });

  it('renders minimal 7d telemetry rows for steps, workouts, and cardio', () => {
    const today = getTodayDateKey();
    const weekKeys = getWindowDateKeys(today, 7);
    const twoDaysAgo = weekKeys[4];
    const yesterday = weekKeys[5];
    const tenDaysAgo = getWindowDateKeys(today, 11)[0];

    const { rerender } = renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        weight: 75,
        height: 178,
        gender: 'male',
        stepEntries: [
          { date: twoDaysAgo, steps: 11200 },
          { date: yesterday, steps: 8800 },
          { date: today, steps: 6482 },
        ],
        stepGoal: 10000,
      },
      trainingSessions: [
        {
          id: 'train-past',
          date: twoDaysAgo,
          type: 'bodybuilding',
          activeDurationSeconds: 5400,
          intensity: 'moderate',
        },
        {
          id: 'train-today',
          date: today,
          type: 'bodybuilding',
          activeDurationSeconds: 7200,
          intensity: 'vigorous',
        },
      ],
      trainingTypes: {
        bodybuilding: {
          label: 'Bodybuilding',
          caloriesPerHour: 220,
          epocMultiplier: 0.08,
        },
      },
      trainingCalories: 440,
      cardioSessions: [
        {
          id: 'cardio-past',
          date: yesterday,
          type: 'running',
          activeDurationSeconds: 2700,
          effortType: 'heartRate',
          averageHeartRate: 152,
        },
      ],
      cardioTypes: {
        running: {
          label: 'Running',
          met: { moderate: 8, vigorous: 10 },
          epocMultiplier: 0.1,
        },
      },
      calculateCardioCalories: () => 508,
      totalCardioBurn: 0,
    });

    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]');
    expect(within(stepsCard!).getByText('Last 7d')).toBeInTheDocument();
    expect(
      within(stepsCard!).getByText('Avg 8,827/d · 1/7 goal')
    ).toBeInTheDocument();
    const goalMetBar = stepsCard!.querySelector(
      `[title="${twoDaysAgo}: 11,200 steps"] > div`
    );
    const belowGoalBar = stepsCard!.querySelector(
      `[title="${yesterday}: 8,800 steps"] > div`
    );
    expect(goalMetBar).toHaveClass('bg-accent-green');
    expect(belowGoalBar).toHaveClass('bg-accent-blue');

    const workoutCard = screen
      .getByRole('heading', { name: 'Workouts' })
      .closest<HTMLElement>('[role="button"]');
    // Logged today, so the week sits beside today's minutes without its label.
    expect(within(workoutCard!).queryByText('Last 7d')).not.toBeInTheDocument();
    expect(
      within(workoutCard!).getByText('2 this week · 210 min')
    ).toBeInTheDocument();

    const cardioCard = screen
      .getByRole('heading', { name: 'Cardio' })
      .closest<HTMLElement>('[role="button"]');
    expect(within(cardioCard!).getByText('Last 7d')).toBeInTheDocument();
    expect(
      within(cardioCard!).getByText('1 this week · 45 min')
    ).toBeInTheDocument();

    rerender(
      <ActivityScreen
        healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
        userData={{
          ...initialStoreState.userData,
          stepEntries: [],
          stepGoal: 10000,
        }}
        trainingSessions={[]}
        trainingCalories={0}
        cardioSessions={[
          {
            id: 'cardio-old',
            date: tenDaysAgo,
            type: 'running',
            activeDurationSeconds: 1800,
          } as CardioSession,
        ]}
        cardioTypes={{
          running: { label: 'Running', met: { moderate: 8 } } as CardioType,
        }}
        totalCardioBurn={0}
      />
    );

    expect(
      within(
        screen
          .getByRole('heading', { name: "Today's Steps" })
          .closest('[role="button"]')!
      ).getByText('No steps this week')
    ).toBeInTheDocument();
    expect(
      within(
        screen
          .getByRole('heading', { name: 'Workouts' })
          .closest('[role="button"]')!
      ).getByText('0 this week')
    ).toBeInTheDocument();
    expect(
      within(
        screen
          .getByRole('heading', { name: 'Cardio' })
          .closest('[role="button"]')!
      ).getByText('Last: Running · 10d ago')
    ).toBeInTheDocument();
  });

  it('opens each hub from the burn legend, and shuts the band away inside one', async () => {
    const user = userEvent.setup();
    const onOpenWorkoutHub = vi.fn();
    const props = {
      trainingCalories: 440,
      onOpenWorkoutHub,
      onOpenDailyActivityOverride: vi.fn(),
    };
    const { container, rerender } = renderActivityScreen(props);
    const bar = container.querySelector('.drill-bar');
    const band = screen.getByTestId('activity-burn-band');
    expect(bar).toHaveAttribute('data-collapsed', 'false');

    await user.click(screen.getByRole('button', { name: 'Open Workout hub' }));
    expect(onOpenWorkoutHub).toHaveBeenCalledTimes(1);

    rerender(
      <ActivityScreen
        healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
        {...props}
        activeHub="workout"
        hubContent={<div>Workout Hub</div>}
      />
    );
    expect(bar).toHaveAttribute('data-collapsed', 'true');
    expect(band).toBeInTheDocument();
    expect(band.closest('[inert]')).not.toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Open Workout hub' })
    ).not.toBeInTheDocument();
  });

  it('says the steps are planned until a sync, and never once some are real', () => {
    const userData = {
      ...initialStoreState.userData,
      stepGoal: 12000,
      stepEntries: [],
      calorieTargetSelection: { type: 'step_goal' },
    };
    const note = 'Using 12,000 planned steps until you sync';
    const { unmount } = renderActivityScreen({
      userData,
      healthSyncConnected: false,
    });
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.getByTestId('activity-burn-band')).toHaveTextContent(
      'Steps (Est.)'
    );
    unmount();

    renderActivityScreen({
      userData: {
        ...userData,
        stepEntries: [{ date: getTodayDateKey(), steps: 500 }],
      },
      healthSyncConnected: false,
    });
    expect(screen.queryByText(note)).not.toBeInTheDocument();
  });

  it('uses directional drill animations when entering and exiting an Activity hub', async () => {
    const { container, rerender } = renderActivityScreen();

    let drillWrapper = container.querySelector('[data-drill-direction]');
    expect(drillWrapper).toHaveAttribute('data-drill-direction', 'none');
    expect(drillWrapper).not.toHaveClass('tab-drill-forward');
    expect(drillWrapper).not.toHaveClass('tab-drill-back');

    const pill = container.querySelector('.header-pill');
    const title = screen.getByRole('heading', { name: 'Activity', level: 1 });
    expect(pill).toHaveAttribute('data-open', 'false');

    rerender(
      <ActivityScreen
        healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
        activeHub="workout"
        hubContent={<div>Workout Hub</div>}
        onBack={vi.fn()}
        onOpenActivitySettings={vi.fn()}
      />
    );

    expect(await screen.findByText('Workout Hub')).toBeInTheDocument();
    drillWrapper = container.querySelector('[data-drill-direction]');
    expect(drillWrapper).toHaveAttribute('data-drill-direction', 'forward');
    expect(drillWrapper).toHaveClass('tab-drill-forward');

    // The bar's title and pill stay mounted and animate from their flags.
    expect(pill).toHaveAttribute('data-open', 'true');
    expect(title).toHaveAttribute('data-open', 'true');

    rerender(
      <ActivityScreen
        healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
        activeHub={null}
        hubContent={null}
        onBack={vi.fn()}
        onOpenActivitySettings={vi.fn()}
      />
    );

    await waitFor(() =>
      expect(
        container.querySelector('[data-drill-direction="back"]')
      ).not.toBeNull()
    );
    drillWrapper = container.querySelector('[data-drill-direction]');
    expect(drillWrapper).toHaveClass('tab-drill-back');

    expect(pill).toBeInTheDocument();
    expect(pill).toHaveAttribute('data-open', 'false');
    expect(title).toHaveAttribute('data-open', 'false');
  });

  it('renders top-bar Calendar button and pinned ActivityCalendarCard below reordered heroes', async () => {
    const user = userEvent.setup();
    const today = getTodayDateKey();
    const onOpenActivityCalendar = vi.fn();

    renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        activityHeroOrder: ['cardio', 'workout', 'steps'],
        stepEntries: [{ date: today, steps: 10500 }],
        stepGoal: 10000,
      },
      trainingSessions: [
        {
          id: 1,
          date: today,
          type: 'trainingtype_1',
          activeDurationSeconds: 2700,
        },
      ],
      cardioSessions: [],
      onOpenActivityCalendar,
    });

    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      'Activity Burn',
      'Cardio',
      'Workouts',
      "Today's Steps",
      'Activity Calendar',
    ]);

    expect(screen.getByTestId('activity-calendar-headline')).toHaveTextContent(
      '1active'
    );

    const activityActions = screen.getByRole('group', {
      name: 'Activity actions',
    });
    const settingsButton = within(activityActions).getByRole('button', {
      name: 'Customize Activity order',
    });
    const calendarButton = within(activityActions).getByRole('button', {
      name: 'Open Activity Calendar',
    });
    expect(Array.from(activityActions.querySelectorAll('button'))).toEqual([
      settingsButton,
      calendarButton,
    ]);
    expect(settingsButton).toHaveClass('rounded-l-xl');
    expect(calendarButton).toHaveClass('rounded-r-xl');

    await user.click(calendarButton);
    expect(onOpenActivityCalendar).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: /Activity Calendar.*Open/i })
    );
    expect(onOpenActivityCalendar).toHaveBeenCalledTimes(2);
  });

  it('colours the calendar card strip like the calendar: blue below the step goal, green at it', () => {
    const today = getTodayDateKey();
    const yesterday = shiftDateKey(today, -1);

    renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        stepEntries: [
          { date: yesterday, steps: 6000 },
          { date: today, steps: 10500 },
        ],
        stepGoal: 10000,
      },
      trainingSessions: [],
      cardioSessions: [],
      onOpenActivityCalendar: vi.fn(),
    });

    const bars = Array.from(
      screen.getByTestId('activity-calendar-strip').children
    ).map((day) => day.lastElementChild);
    expect(bars.at(-1)).toHaveClass('bg-accent-green');
    expect(bars.at(-2)).toHaveClass('bg-accent-blue');
    expect(bars.at(-3)).toHaveClass('bg-border/60');
  });

  it('moves each activity hero chevron beside its title after the first tap and collapses the footer', async () => {
    const user = userEvent.setup();
    const onOpenWorkoutHub = vi.fn();
    const onOpenCardioHub = vi.fn();
    const onOpenStepsHub = vi.fn();
    const onOpenStepTracker = vi.fn();
    const onAddTrainingSession = vi.fn();

    renderActivityScreen({
      onOpenWorkoutHub,
      onOpenCardioHub,
      onOpenStepsHub,
      onOpenStepTracker,
      onAddTrainingSession,
    });

    const workoutCard = screen
      .getByRole('heading', { name: 'Workouts' })
      .closest<HTMLElement>('[role="button"]');
    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]');
    const cardioCard = screen
      .getByRole('heading', { name: 'Cardio' })
      .closest<HTMLElement>('[role="button"]');

    for (const key of ['activitySteps', 'activityWorkout', 'activityCardio']) {
      expect(
        document.querySelector(`[data-card-hint-footer="${key}"]`)
      ).toBeInTheDocument();
      expect(
        document.querySelector(`[data-card-hint-anchor="${key}"]`)
      ).toBeNull();
    }

    // A nested Log button is not the card: it must not dismiss the hint.
    await user.click(
      within(workoutCard!).getByRole('button', { name: 'Log workout' })
    );
    expect(onAddTrainingSession).toHaveBeenCalledTimes(1);
    expect(onOpenWorkoutHub).not.toHaveBeenCalled();
    expect(
      useEnergyMapStore.getState().userData.cardHintsSeen.activityWorkout
    ).toBeUndefined();
    expect(
      workoutCard!.querySelector('[data-card-hint-anchor="activityWorkout"]')
    ).toBeNull();

    await user.click(within(workoutCard!).getByText('Workouts'));

    expect(onOpenWorkoutHub).toHaveBeenCalledTimes(1);
    expect(
      useEnergyMapStore.getState().userData.cardHintsSeen.activityWorkout
    ).toBe(true);
    const workoutAnchor = workoutCard!.querySelector(
      '[data-card-hint-anchor="activityWorkout"]'
    );
    expect(workoutAnchor).toBeInTheDocument();
    expect(workoutAnchor!.parentElement).toHaveTextContent('Workouts');
    await waitFor(() =>
      expect(
        workoutCard!.querySelector('[data-card-hint-footer="activityWorkout"]')
      ).toBeNull()
    );

    await user.click(within(stepsCard!).getByText("Today's Steps"));

    expect(onOpenStepsHub).toHaveBeenCalledTimes(1);
    const stepsAnchor = stepsCard!.querySelector(
      '[data-card-hint-anchor="activitySteps"]'
    );
    expect(stepsAnchor).toBeInTheDocument();
    expect(stepsAnchor!.previousElementSibling).toHaveTextContent(
      "Today's Steps"
    );
    await waitFor(() =>
      expect(
        stepsCard!.querySelector('[data-card-hint-footer="activitySteps"]')
      ).toBeNull()
    );

    await user.click(within(cardioCard!).getByText('Cardio'));

    expect(onOpenCardioHub).toHaveBeenCalledTimes(1);
    const cardioAnchor = cardioCard!.querySelector(
      '[data-card-hint-anchor="activityCardio"]'
    );
    expect(cardioAnchor).toBeInTheDocument();
    expect(cardioAnchor!.parentElement).toHaveTextContent('Cardio');
    await waitFor(() =>
      expect(
        cardioCard!.querySelector('[data-card-hint-footer="activityCardio"]')
      ).toBeNull()
    );
  });

  it('marks a hero hint seen from keyboard activation', () => {
    const onOpenWorkoutHub = vi.fn();
    renderActivityScreen({ onOpenWorkoutHub });

    const workoutCard = screen
      .getByRole('heading', { name: 'Workouts' })
      .closest('[role="button"]');
    fireEvent.keyDown(workoutCard!, { key: 'Enter' });

    expect(onOpenWorkoutHub).toHaveBeenCalledTimes(1);
    expect(
      useEnergyMapStore.getState().userData.cardHintsSeen.activityWorkout
    ).toBe(true);
    expect(
      workoutCard!.querySelector('[data-card-hint-anchor="activityWorkout"]')
    ).toBeInTheDocument();
  });

  it('dismisses the steps hint on the connected activity card too', async () => {
    const user = userEvent.setup();
    const onOpenStepsHub = vi.fn();
    renderActivityScreen({
      healthConnectStatus: HealthConnectStatus.CONNECTED,
      liveStepData: {
        stepCount: 6482,
        flightsClimbed: 8,
        distanceMeters: 4720,
        targetCalories: 2350,
        breakdown: { total: 2650 },
        difference: -300,
        lastSynced: new Date(),
        tefContext: { mode: 'target' },
      },
      onOpenStepsHub,
    });

    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]');

    await user.click(within(stepsCard!).getByText('65%'));

    expect(onOpenStepsHub).toHaveBeenCalledTimes(1);
    const anchor = stepsCard!.querySelector(
      '[data-card-hint-anchor="activitySteps"]'
    );
    expect(anchor).toBeInTheDocument();
    expect(anchor!.previousElementSibling).toHaveTextContent("Today's Steps");
    await waitFor(() =>
      expect(
        stepsCard!.querySelector('[data-card-hint-footer="activitySteps"]')
      ).toBeNull()
    );
  });

  it('dismisses the activity calendar hint and anchors its chevron beside the active-days headline', async () => {
    const user = userEvent.setup();
    const today = getTodayDateKey();
    const onOpenActivityCalendar = vi.fn();

    renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        stepEntries: [{ date: today, steps: 10500 }],
        stepGoal: 10000,
      },
      trainingSessions: [],
      cardioSessions: [],
      onOpenActivityCalendar,
    });

    const calendarCard = screen
      .getByRole('heading', { name: 'Activity Calendar' })
      .closest('.bg-surface');
    expect(
      calendarCard!.querySelector('[data-card-hint-footer="activityCalendar"]')
    ).toHaveTextContent('Tap to browse every day');

    await user.click(
      screen.getByRole('button', { name: /Activity Calendar.*Open/i })
    );

    expect(onOpenActivityCalendar).toHaveBeenCalledTimes(1);
    expect(
      useEnergyMapStore.getState().userData.cardHintsSeen.activityCalendar
    ).toBe(true);
    const anchor = calendarCard!.querySelector(
      '[data-card-hint-anchor="activityCalendar"]'
    );
    expect(anchor).toBeInTheDocument();
    expect(
      anchor!.parentElement!.querySelector(
        '[data-testid="activity-calendar-headline"]'
      )
    ).not.toBeNull();
    await waitFor(() =>
      expect(
        calendarCard!.querySelector(
          '[data-card-hint-footer="activityCalendar"]'
        )
      ).toBeNull()
    );
  });

  it('aligns Steps hero vertical rhythm with Workouts and Cardio across goal and zero-goal states', () => {
    const today = getTodayDateKey();
    const { rerender } = renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        stepEntries: [{ date: today, steps: 7588 }],
        stepGoal: 10000,
      },
      trainingSessions: [],
      cardioSessions: [],
    });

    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]')!;
    const workoutCard = screen
      .getByRole('heading', { name: 'Workouts' })
      .closest<HTMLElement>('[role="button"]')!;
    const cardioCard = screen
      .getByRole('heading', { name: 'Cardio' })
      .closest<HTMLElement>('[role="button"]')!;

    expect(within(stepsCard).getByText('76%')).toHaveClass('leading-none');
    const progressTrack = stepsCard.querySelector(
      '.min-h-\\[calc\\(1rem\\*var\\(--font-scale\\)\\)\\]'
    );
    expect(progressTrack).not.toBeNull();
    expect(progressTrack).toHaveClass('mt-1.5', 'flex', 'items-center');

    for (const card of [stepsCard, workoutCard, cardioCard]) {
      const stripRow = within(card)
        .getByText('Last 7d')
        .closest('.flex.items-center.justify-between');
      expect(stripRow).toHaveClass('mt-4');
    }

    for (const card of [workoutCard, cardioCard]) {
      const stripRow = within(card)
        .getByText('Last 7d')
        .closest('.flex.items-center.justify-between');
      expect(stripRow).toHaveClass('min-h-4');
    }

    rerender(
      <ActivityScreen
        healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
        userData={{
          ...initialStoreState.userData,
          stepEntries: [{ date: today, steps: 7588, source: 'health_connect' }],
          stepGoal: 0,
        }}
        stepGoal={0}
        trainingSessions={[]}
        cardioSessions={[]}
        onOpenStepTracker={vi.fn()}
        onOpenStepsHub={vi.fn()}
        onOpenWorkoutHub={vi.fn()}
        onOpenCardioHub={vi.fn()}
        onAddTrainingSession={vi.fn()}
        onAddCardioSession={vi.fn()}
        onOpenActivitySettings={vi.fn()}
        calculateCardioCalories={() => 180}
      />
    );

    const zeroGoalStepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest<HTMLElement>('[role="button"]')!;
    expect(within(zeroGoalStepsCard).getByText('Steps today')).toHaveClass(
      'text-xs',
      'mt-1.5'
    );
  });
});
