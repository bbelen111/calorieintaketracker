import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GoalPlanCard } from './GoalPlanCard.tsx';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { goals } from '../../../constants/goals/goals.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../../../utils/visuals/motionPreference.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { PhaseView } from '../../../types/phases.ts';

const TODAY = '2026-11-26';

const snapshot = (date: string, deficit: number, goalTarget = 300) => ({
  date,
  tdee: 2400,
  intake: 2400 - deficit,
  deficit,
  goalAtSnapshot: 'cutting',
  goalTarget,
});

const renderCard = (props = {}) => {
  const handlers = {
    onGoalClick: vi.fn(),
    onOpenBreakdown: vi.fn(),
    onOpenActivePhase: vi.fn(),
    onStartPhase: vi.fn(),
    onDismissPhasePrompt: vi.fn(),
    onDismissGoalNudge: vi.fn(),
  };
  render(
    <GoalPlanCard
      selectedGoal="cutting"
      goalConfig={goals.cutting}
      goalDurationDays={22}
      isGoalLocked={false}
      activePhase={null}
      weightEntries={[]}
      dailySnapshots={{}}
      onTargetTolerance={100}
      {...handlers}
      {...props}
    />
  );
  return handlers;
};

describe('GoalPlanCard', () => {
  const resetGoalHint = () => {
    useEnergyMapStore.setState((state) => ({
      userData: { ...state.userData, cardHintsSeen: {} },
    }));
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
    resetGoalHint();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('goal state: the goal tile opens the breakdown, header changes goal, and footer starts a phase', async () => {
    const user = userEvent.setup();
    const handlers = renderCard();

    const card = screen.getByTestId('goal-plan-card');
    expect(card).toHaveAttribute('data-state', 'goal');
    expect(card).toHaveAttribute('data-hero-style', 'wash');
    expect(card).toHaveTextContent('Moderate Cut');
    expect(screen.getByTestId('goal-plan-day-badge')).toHaveTextContent(
      'Day 23'
    );
    expect(card).toHaveTextContent('-300 kcal deficit');
    expect(card).toHaveTextContent('Tap for breakdown');
    expect(card).not.toHaveTextContent('Tap to change');

    await user.click(
      screen.getByRole('button', {
        name: /Goal: Moderate Cut.*Tap for breakdown/,
      })
    );
    expect(handlers.onOpenBreakdown).toHaveBeenCalledTimes(1);
    expect(handlers.onGoalClick).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Change goal' }));
    expect(handlers.onGoalClick).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenBreakdown).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Start a phase/ }));
    expect(handlers.onStartPhase).toHaveBeenCalledTimes(1);
  });

  it('goal state: fresh install always renders Goal Progress with onboarding copy and target footer', () => {
    const onOpenDayLedger = vi.fn();
    renderCard({ onOpenDayLedger });
    const progressCard = screen.getByTestId('goal-plan-progress-card');
    expect(progressCard).toBeInTheDocument();
    expect(progressCard).toHaveTextContent('Goal Progress');
    expect(progressCard).toHaveTextContent('Day 23 · Moderate Cut');
    expect(screen.getByTestId('goal-plan-empty')).toHaveTextContent(
      'Weigh in and log meals to track your weekly pace and 7-day target adherence.'
    );
    expect(screen.queryByTestId('goal-plan-details')).not.toBeInTheDocument();
    expect(screen.queryByTestId('goal-plan-adherence')).not.toBeInTheDocument();
    expect(screen.queryByTestId('goal-plan-strip')).not.toBeInTheDocument();
    expect(screen.queryByTestId('goal-plan-trend')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('goal-plan-projection')
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('goal-plan-nudge')).not.toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-footer-stat')).toHaveTextContent(
      'On target ±100 kcal'
    );
    // The way forward stays.
    expect(
      screen.getByRole('button', { name: /Start a phase/ })
    ).toBeInTheDocument();
  });

  it('goal state: the phase prompt can be turned off while keeping Goal Progress and View ledger', async () => {
    const user = userEvent.setup();
    const onOpenDayLedger = vi.fn();
    renderCard({ showPhasePrompt: false, onOpenDayLedger });
    expect(screen.getByTestId('goal-plan-progress-card')).toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-footer-stat')).toHaveTextContent(
      'On target ±100 kcal'
    );
    expect(
      screen.queryByRole('button', { name: /Start a phase/ })
    ).not.toBeInTheDocument();
    const viewLedger = screen.getByRole('button', {
      name: /View daily balance/,
    });
    await user.click(viewLedger);
    expect(onOpenDayLedger).toHaveBeenCalledTimes(1);
    // The goal controls stay.
    expect(
      screen.getByRole('button', { name: 'Change goal' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Tap for breakdown/ })
    ).toBeInTheDocument();
  });

  it('goal state: a single weigh-in shows no trend row yet', () => {
    renderCard({ weightEntries: [{ date: TODAY, weight: 80 }] });
    expect(screen.queryByTestId('goal-plan-trend')).not.toBeInTheDocument();
  });

  it('goal state: logged days, a trend and a projection', () => {
    renderCard({
      dailySnapshots: {
        '2026-11-24': snapshot('2026-11-24', 320),
        '2026-11-25': snapshot('2026-11-25', 280),
      },
      weightEntries: [
        { date: '2026-11-12', weight: 80 },
        { date: '2026-11-19', weight: 79.6 },
        { date: '2026-11-26', weight: 79.2 },
      ],
    });
    expect(screen.getByTestId('goal-plan-strip')).toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-adherence')).toHaveTextContent(
      '7d calories'
    );
    expect(screen.getByTestId('goal-plan-adherence')).toHaveTextContent('2/2');
    expect(screen.getByTestId('goal-plan-adherence')).toHaveTextContent('2d');
    expect(screen.getByTestId('goal-plan-adherence-caption')).toHaveTextContent(
      '2 on target · 2/7 logged'
    );
    expect(screen.getByTestId('goal-plan-trend')).toHaveTextContent('-0.40');
    expect(screen.getByTestId('goal-plan-trend')).toHaveTextContent('On track');
    expect(screen.getByTestId('goal-plan-trend')).toContainElement(
      screen.getByTestId('goal-plan-target-rate')
    );
    expect(screen.getByTestId('goal-plan-target-rate')).toHaveTextContent(
      'Lose 0.25–0.45 kg/wk'
    );
    expect(screen.getByTestId('goal-plan-footer-stat')).toHaveTextContent(
      '7d avg -300 kcal/d'
    );
    expect(screen.getByTestId('goal-plan-projection')).toHaveTextContent(
      /^~.+ in 4 wk$/
    );
    // Goal Progress lives in its own sibling card outside the Today hero card.
    const progressCard = screen.getByTestId('goal-plan-progress-card');
    expect(screen.getByTestId('goal-plan-card').contains(progressCard)).toBe(
      false
    );
    expect(progressCard).toContainElement(
      screen.getByTestId('goal-plan-details')
    );
    expect(
      screen.getByTestId('goal-plan-projection').querySelector('svg')
    ).toBeNull();
  });

  it('goal state: adherence strip colors on-target green, off-target orange, unjudged slate, and unlogged grey', () => {
    renderCard({
      dailySnapshots: {
        // On-target deficit day (default goal is cutting: target 300)
        '2026-11-25': snapshot('2026-11-25', 320),
        // Off-target surplus day
        '2026-11-24': snapshot('2026-11-24', -200),
        // Logged day with no recorded target or goal
        '2026-11-23': {
          ...snapshot('2026-11-23', 100),
          goalAtSnapshot: undefined,
          goalTarget: undefined,
        },
        // 2026-11-22 left unlogged
      },
    });

    const strip = screen.getByTestId('goal-plan-strip');
    const onTargetBars = strip.querySelectorAll('[data-adherence="on-target"]');
    const offTargetBars = strip.querySelectorAll(
      '[data-adherence="off-target"]'
    );
    const unjudgedBars = strip.querySelectorAll('[data-adherence="unjudged"]');
    const unloggedBars = strip.querySelectorAll('[data-logged="false"]');

    expect(onTargetBars).toHaveLength(1);
    expect(onTargetBars[0]).toHaveClass('bg-accent-green');
    expect(onTargetBars[0]).not.toHaveClass('opacity-50');

    expect(offTargetBars).toHaveLength(1);
    expect(offTargetBars[0]).toHaveClass('bg-accent-orange');
    expect(offTargetBars[0]).not.toHaveClass('bg-accent-green');
    expect(offTargetBars[0]).not.toHaveClass('opacity-50');

    expect(unjudgedBars).toHaveLength(1);
    expect(unjudgedBars[0]).toHaveClass('bg-accent-slate');
    expect(unjudgedBars[0]).not.toHaveClass('opacity-50');

    expect(unloggedBars).toHaveLength(4);
    expect(unloggedBars[0]).toHaveClass('bg-border/60');
  });

  it('goal state: a long verdict is shortened to keep the line short', () => {
    renderCard({
      weightEntries: [
        { date: '2026-11-12', weight: 80 },
        { date: '2026-11-19', weight: 79.85 },
        { date: '2026-11-26', weight: 79.7 },
      ],
    });
    const trend = screen.getByTestId('goal-plan-trend');
    expect(trend).toHaveTextContent('Slow pace');
    expect(trend).not.toHaveTextContent('Slower than goal target');
  });

  it('goal state: a stale weigh-in is called out', () => {
    renderCard({
      weightEntries: [
        { date: '2026-11-01', weight: 80 },
        { date: '2026-11-10', weight: 79.4 },
      ],
    });
    const nudge = screen.getByTestId('goal-plan-nudge');
    expect(nudge).toHaveTextContent('No weigh-in for 16 days');
    expect(nudge).toHaveClass(
      'justify-center',
      'text-center',
      'border-accent-amber/20',
      'bg-accent-amber/5'
    );
    expect(
      screen.queryByTestId('goal-plan-projection')
    ).not.toBeInTheDocument();
  });

  it('goal state: a long-cut nudge can be dismissed from its inline X button', async () => {
    const user = userEvent.setup();
    const handlers = renderCard({ goalDurationDays: 175 });

    const nudge = screen.getByTestId('goal-plan-nudge');
    expect(nudge).toHaveTextContent(
      '25 weeks cutting. A maintenance week can help reset.'
    );
    const dismissButton = screen.getByRole('button', {
      name: 'Dismiss warning',
    });
    expect(nudge).toContainElement(dismissButton);

    await user.click(dismissButton);
    expect(handlers.onDismissGoalNudge).toHaveBeenCalledTimes(1);
    expect(handlers.onDismissGoalNudge).toHaveBeenCalledWith('longCut');
  });

  it('goal state: a dismissed nudge is hidden and drops an otherwise empty detail stack', () => {
    renderCard({
      goalDurationDays: 175,
      dismissedGoalNudge: 'longCut',
      showPhasePrompt: false,
    });
    expect(screen.queryByTestId('goal-plan-nudge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('goal-plan-details')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Dismiss warning' })
    ).not.toBeInTheDocument();
  });

  it('goal state: a dismissed nudge collapses out like the phase prompt and unmounts on transitionend', () => {
    const baseProps = {
      selectedGoal: 'cutting',
      goalConfig: goals.cutting,
      goalDurationDays: 175,
      isGoalLocked: false,
      activePhase: null,
      weightEntries: [],
      dailySnapshots: {},
      onTargetTolerance: 100,
      onGoalClick: vi.fn(),
      onOpenBreakdown: vi.fn(),
      onOpenActivePhase: vi.fn(),
      onStartPhase: vi.fn(),
      onDismissPhasePrompt: vi.fn(),
      onDismissGoalNudge: vi.fn(),
      showPhasePrompt: false,
    };
    const { rerender } = render(
      <GoalPlanCard {...baseProps} dismissedGoalNudge={null} />
    );

    const collapseEl = screen.getByTestId('goal-plan-nudge-collapse');
    expect(collapseEl).toHaveAttribute('data-exiting', 'false');
    expect(screen.getByTestId('goal-plan-nudge')).toHaveTextContent(
      '25 weeks cutting'
    );

    rerender(<GoalPlanCard {...baseProps} dismissedGoalNudge="longCut" />);

    expect(collapseEl).toHaveAttribute('data-exiting', 'true');
    expect(collapseEl).toHaveAttribute('aria-hidden', 'true');
    // Content stays rendered while it collapses so the exit is smooth.
    expect(screen.getByTestId('goal-plan-nudge')).toHaveTextContent(
      '25 weeks cutting'
    );
    expect(
      screen.getByRole('button', { name: 'Dismiss warning', hidden: true })
    ).toBeDisabled();

    const evt = createEvent.transitionEnd(collapseEl);
    Object.defineProperty(evt, 'propertyName', {
      value: 'grid-template-rows',
    });
    fireEvent(collapseEl, evt);

    expect(
      screen.queryByTestId('goal-plan-nudge-collapse')
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('goal-plan-nudge')).not.toBeInTheDocument();
  });

  it('goal state: an exiting nudge unmounts via fallback timer when transitionend does not fire', () => {
    vi.useFakeTimers();
    const baseProps = {
      selectedGoal: 'cutting',
      goalConfig: goals.cutting,
      goalDurationDays: 175,
      isGoalLocked: false,
      activePhase: null,
      weightEntries: [],
      dailySnapshots: {},
      onTargetTolerance: 100,
      onGoalClick: vi.fn(),
      onOpenBreakdown: vi.fn(),
      onOpenActivePhase: vi.fn(),
      onStartPhase: vi.fn(),
      onDismissPhasePrompt: vi.fn(),
      onDismissGoalNudge: vi.fn(),
      showPhasePrompt: false,
    };
    const { rerender } = render(
      <GoalPlanCard {...baseProps} dismissedGoalNudge={null} />
    );
    rerender(<GoalPlanCard {...baseProps} dismissedGoalNudge="longCut" />);

    expect(screen.getByTestId('goal-plan-nudge-collapse')).toHaveAttribute(
      'data-exiting',
      'true'
    );

    act(() => {
      vi.advanceTimersByTime(240);
    });

    expect(
      screen.queryByTestId('goal-plan-nudge-collapse')
    ).not.toBeInTheDocument();
  });

  it('goal state: an exiting nudge unmounts immediately when motion mode is off', () => {
    setMotionMode('off');
    try {
      const baseProps = {
        selectedGoal: 'cutting',
        goalConfig: goals.cutting,
        goalDurationDays: 175,
        isGoalLocked: false,
        activePhase: null,
        weightEntries: [],
        dailySnapshots: {},
        onTargetTolerance: 100,
        onGoalClick: vi.fn(),
        onOpenBreakdown: vi.fn(),
        onOpenActivePhase: vi.fn(),
        onStartPhase: vi.fn(),
        onDismissPhasePrompt: vi.fn(),
        onDismissGoalNudge: vi.fn(),
        showPhasePrompt: false,
      };
      const { rerender } = render(
        <GoalPlanCard {...baseProps} dismissedGoalNudge={null} />
      );
      rerender(<GoalPlanCard {...baseProps} dismissedGoalNudge="longCut" />);

      expect(
        screen.queryByTestId('goal-plan-nudge-collapse')
      ).not.toBeInTheDocument();
      expect(screen.queryByTestId('goal-plan-nudge')).not.toBeInTheDocument();
    } finally {
      resetMotionMode();
    }
  });

  it('goal state: a dismissal for another nudge clears instead of hiding the active one', () => {
    const handlers = renderCard({
      goalDurationDays: 175,
      dismissedGoalNudge: 'longCut',
      weightEntries: [
        { date: '2026-11-01', weight: 80 },
        { date: '2026-11-10', weight: 79.4 },
      ],
    });
    expect(screen.getByTestId('goal-plan-nudge')).toHaveTextContent(
      'No weigh-in for 16 days'
    );
    expect(handlers.onDismissGoalNudge).toHaveBeenCalledWith(null);
  });

  it('phase state: phase warnings stay non-dismissable and clear a goal-nudge dismissal', () => {
    const handlers = renderCard({
      isGoalLocked: true,
      dismissedGoalNudge: 'longCut',
      activePhase: {
        name: 'Autumn Cut',
        startDate: '2026-10-01',
        endDate: '2026-11-20',
        startingWeight: 80,
      },
    });
    expect(screen.getByTestId('goal-plan-nudge')).toHaveTextContent(
      'mark it complete'
    );
    expect(
      screen.queryByRole('button', { name: 'Dismiss warning' })
    ).not.toBeInTheDocument();
    expect(handlers.onDismissGoalNudge).toHaveBeenCalledWith(null);
  });

  it('phase state: the tile opens the breakdown and the header and phase card open the phase', async () => {
    const user = userEvent.setup();
    const handlers = renderCard({
      isGoalLocked: true,
      balanceTarget: 550,
      activePhase: {
        name: 'Summer Cut',
        startDate: '2026-11-09',
        endDate: '2027-01-03',
        targetWeight: null,
        startingWeight: 80,
      },
    });

    const card = screen.getByTestId('goal-plan-card');
    const progressCard = screen.getByTestId('goal-plan-progress-card');
    expect(card).toHaveAttribute('data-state', 'phase');
    expect(card).toHaveTextContent('Moderate Cut');
    // The phase's own smart delta, not the goal's nominal -300.
    expect(card).toHaveTextContent('-550 kcal deficit');
    expect(card).not.toHaveTextContent('Tap to change');
    expect(card).toHaveTextContent('Tap for breakdown');
    expect(screen.queryByTestId('goal-plan-day-badge')).not.toBeInTheDocument();
    // Phase details sit in Card 2, outside the Today hero card.
    expect(card.contains(progressCard)).toBe(false);
    expect(card).not.toHaveTextContent('Summer Cut');
    expect(progressCard).toHaveAttribute('data-state', 'phase');
    expect(progressCard).toHaveTextContent('Summer Cut');
    expect(progressCard).toHaveTextContent('Day 18 of 56 · ends Jan 3');
    expect(screen.getByTestId('goal-plan-progress')).toHaveAttribute(
      'aria-valuenow',
      '32'
    );
    // No weigh-in or logged day in the phase yet: only the stored start.
    const startRow = screen.getByTestId('goal-plan-phase-start');
    expect(startRow).toHaveTextContent(/Start 80(\.0)? ?kg/);
    expect(startRow).not.toHaveTextContent('Now');
    expect(screen.getByTestId('goal-plan-phase-target')).toHaveTextContent(
      'Since Nov 9'
    );
    expect(screen.getByTestId('goal-plan-phase-pace')).toHaveTextContent(
      'No weigh-in yet'
    );
    expect(screen.getByTestId('goal-plan-adherence')).toHaveTextContent(
      'No logs yet'
    );
    expect(screen.queryByTestId('goal-plan-strip')).not.toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-lock-badge')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Change goal' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Start a phase/ })
    ).not.toBeInTheDocument();

    // Header Open phase + big breakdown tile + standalone phase card.
    expect(screen.getAllByRole('button')).toHaveLength(3);
    const phaseButton = screen.getByRole('button', {
      name: 'Set by your phase. Open phase',
    });
    expect(phaseButton).toBeEnabled();
    await user.click(phaseButton);
    expect(handlers.onOpenActivePhase).toHaveBeenCalledTimes(1);
    expect(handlers.onGoalClick).not.toHaveBeenCalled();
    expect(handlers.onOpenBreakdown).not.toHaveBeenCalled();

    await user.click(progressCard);
    expect(handlers.onOpenActivePhase).toHaveBeenCalledTimes(2);
    expect(handlers.onGoalClick).not.toHaveBeenCalled();
    expect(handlers.onOpenBreakdown).not.toHaveBeenCalled();

    const tile = screen.getByRole('button', {
      name: /Goal: Moderate Cut.*Tap for breakdown/,
    });
    expect(tile).toBeEnabled();
    await user.click(tile);
    expect(handlers.onOpenBreakdown).toHaveBeenCalledTimes(1);
    expect(handlers.onGoalClick).not.toHaveBeenCalled();
  });

  it('phase state: weight against the target, and only the phase days', () => {
    renderCard({
      isGoalLocked: true,
      activePhase: {
        name: 'Summer Cut',
        startDate: '2026-11-24',
        endDate: '2027-01-03',
        targetWeight: 76,
        startingWeight: 80,
      },
      weightEntries: [{ date: '2026-11-25', weight: 79 }],
      dailySnapshots: {
        // Before the phase: not part of its adherence.
        '2026-11-23': snapshot('2026-11-23', 300),
        '2026-11-24': snapshot('2026-11-24', 320),
        '2026-11-25': snapshot('2026-11-25', 900),
      },
    });
    const startRow = screen.getByTestId('goal-plan-phase-start');
    expect(startRow).toHaveTextContent(/Start 80(\.0)? ?kg/);
    expect(startRow).toHaveTextContent(/Now 79(\.0)? ?kg \(-1\.0 ?kg\)/);
    const targetRow = screen.getByTestId('goal-plan-phase-target');
    expect(targetRow).toHaveTextContent(/^Target 76(\.0)? ?kg$/);
    // One day of weigh-ins is a change, not yet a rate.
    const paceCell = screen.getByTestId('goal-plan-phase-pace');
    expect(paceCell).toHaveTextContent('Pending');
    expect(paceCell).toHaveTextContent('Rate after 7 days');
    expect(paceCell).toContainElement(
      screen.getByTestId('goal-plan-phase-target-rate')
    );
    expect(screen.getByTestId('goal-plan-phase-target-rate')).toHaveTextContent(
      'Target -0.70 kg/wk'
    );
    expect(screen.getByTestId('goal-plan-adherence')).toHaveTextContent('1/2');
    expect(screen.getByTestId('goal-plan-strip')).toBeInTheDocument();
  });

  it('phase state: the current rate is judged against the phase plan', () => {
    renderCard({
      // The selected goal does not decide a phase's verdict.
      selectedGoal: 'maintenance',
      goalConfig: goals.maintenance,
      isGoalLocked: true,
      activePhase: {
        name: 'Summer Cut',
        goalType: 'cutting',
        startDate: '2026-11-09',
        endDate: '2027-01-03',
        targetWeight: 76,
        startingWeight: 80,
      },
      weightEntries: [
        { date: '2026-11-12', weight: 80 },
        { date: '2026-11-19', weight: 79.5 },
        { date: '2026-11-26', weight: 79 },
      ],
    });
    expect(screen.getByTestId('goal-plan-phase-pace')).toHaveTextContent(
      '-0.50 kg/wkOn track'
    );
  });

  it('phase state: without a target weight the goal band is the target', () => {
    renderCard({
      isGoalLocked: true,
      activePhase: {
        name: 'Lean Bulk',
        goalType: 'bulking',
        startDate: '2026-11-05',
        endDate: null,
        targetBodyFat: 14.5,
        startingWeight: 74,
      },
      weightEntries: [
        { date: '2026-11-12', weight: 74 },
        { date: '2026-11-26', weight: 74.1 },
      ],
    });
    const targetRow = screen.getByTestId('goal-plan-phase-target');
    expect(targetRow).toHaveTextContent(/^Target 14\.5% BF$/);
    expect(screen.getByTestId('goal-plan-phase-target-rate')).toHaveTextContent(
      'Gain 0.25–0.45 kg/wk'
    );
    expect(screen.getByTestId('goal-plan-phase-pace')).toHaveTextContent(
      '+0.05 kg/wkOff track'
    );
  });

  describe('phase split card states', () => {
    it('shows planned target weight and rate in the footer with no start date noise', () => {
      renderCard({
        isGoalLocked: true,
        activePhase: {
          name: 'Summer Cut',
          goalType: 'cutting',
          startDate: '2026-11-09',
          endDate: '2027-01-03',
          targetWeight: 76,
          startingWeight: 80,
        },
        weightEntries: [
          { date: '2026-11-12', weight: 80 },
          { date: '2026-11-26', weight: 79 },
        ],
      });
      expect(screen.getByTestId('goal-plan-phase-split')).toBeInTheDocument();
      expect(screen.getByTestId('goal-plan-phase-split')).not.toHaveClass(
        'border-t'
      );
      expect(screen.getByTestId('goal-plan-phase-facts')).toBeInTheDocument();
      expect(screen.getByTestId('goal-plan-phase-facts')).toHaveClass(
        'border-t',
        'border-border/50',
        'pt-3'
      );
      expect(screen.getByTestId('goal-plan-phase-start')).toHaveTextContent(
        /Start 80(\.0)? ?kg · Now 79(\.0)? ?kg \(-1\.0 ?kg\)/
      );
      expect(screen.getByTestId('goal-plan-phase-target')).toHaveTextContent(
        /^Target 76(\.0)? ?kg$/
      );
      expect(screen.getByTestId('goal-plan-phase-pace')).toHaveTextContent(
        '-0.50 kg/wk'
      );
      expect(
        screen.getByTestId('goal-plan-phase-target-rate')
      ).toHaveTextContent('Target -0.51 kg/wk');
    });

    it('shows Upcoming with the start date before a phase begins', () => {
      renderCard({
        isGoalLocked: true,
        activePhase: {
          name: 'Winter Bulk',
          goalType: 'bulking',
          startDate: '2026-11-30',
          endDate: '2027-02-01',
          targetWeight: 82,
          startingWeight: 76,
        },
      });
      const paceCell = screen.getByTestId('goal-plan-phase-pace');
      expect(paceCell).toHaveTextContent('Upcoming');
      expect(paceCell).toHaveTextContent('Starts Nov 30');
      expect(screen.getByTestId('goal-plan-progress-card')).toHaveTextContent(
        'Starts in 4 days'
      );
      expect(
        screen.queryByTestId('goal-plan-progress')
      ).not.toBeInTheDocument();
    });

    it('falls back to a static card container when onOpenActivePhase is omitted', () => {
      renderCard({
        isGoalLocked: true,
        onOpenActivePhase: undefined,
        activePhase: {
          name: 'Summer Cut',
          startDate: '2026-11-09',
          endDate: '2027-01-03',
          startingWeight: 80,
        },
      });
      expect(screen.getByTestId('goal-plan-progress-card').tagName).toBe('DIV');
    });

    it('renders segmented week blocks for <= 12 week time-based phases and 10 blocks beyond 12 weeks', () => {
      const { rerender } = render(
        <GoalPlanCard
          selectedGoal="cutting"
          goalConfig={goals.cutting}
          goalDurationDays={10}
          isGoalLocked={true}
          activePhase={
            {
              name: '8 Week Cut',
              startDate: '2026-11-09' as DateKey,
              endDate: '2027-01-03' as DateKey,
              startingWeight: 80,
            } as PhaseView
          }
          weightEntries={[]}
          dailySnapshots={{}}
        />
      );
      const shortProgress = screen.getByTestId('goal-plan-progress');
      expect(shortProgress).toHaveTextContent('Week 3 of 8');
      expect(shortProgress).toHaveTextContent('32%');
      expect(
        shortProgress.querySelectorAll('[data-progress-segment]')
      ).toHaveLength(8);

      rerender(
        <GoalPlanCard
          selectedGoal="bulking"
          goalConfig={goals.bulking}
          goalDurationDays={1}
          isGoalLocked={true}
          activePhase={
            {
              name: '90 Day Bulk',
              startDate: '2026-11-26' as DateKey,
              endDate: '2027-02-23' as DateKey,
              startingWeight: 72,
            } as PhaseView
          }
          weightEntries={[]}
          dailySnapshots={{}}
        />
      );
      const longProgress = screen.getByTestId('goal-plan-progress');
      expect(longProgress).toHaveTextContent('Week 1 of 13');
      expect(
        longProgress.querySelectorAll('[data-progress-segment]')
      ).toHaveLength(10);
    });

    it('renders 8 labeled blocks for weight-based phases', () => {
      renderCard({
        isGoalLocked: true,
        activePhase: {
          name: 'Winter Mass',
          goalType: 'bulking',
          startDate: '2026-11-01',
          endDate: '2027-01-30',
          startingWeight: 74,
          targetWeight: 82,
        },
        weightEntries: [
          { date: '2026-11-05', weight: 74 },
          { date: '2026-11-26', weight: 76 },
        ],
      });
      const progress = screen.getByTestId('goal-plan-progress');
      expect(progress).toHaveTextContent(/74(\.0)? ?kg → 82(\.0)? ?kg/);
      expect(progress).toHaveTextContent('25%');
      expect(progress.querySelectorAll('[data-progress-segment]')).toHaveLength(
        8
      );
    });
  });

  it('goal locked with no phase to open: the header says so and the tile still opens breakdown', async () => {
    const user = userEvent.setup();
    const handlers = renderCard({ isGoalLocked: true });
    expect(
      screen.getByRole('button', { name: /Set by your phase/ })
    ).toBeDisabled();

    const tile = screen.getByRole('button', { name: /Tap for breakdown/ });
    expect(tile).toBeEnabled();
    await user.click(tile);
    expect(handlers.onOpenBreakdown).toHaveBeenCalledTimes(1);
    expect(handlers.onGoalClick).not.toHaveBeenCalled();
  });

  it('phase state: an open-ended phase shows the day and no bar', () => {
    renderCard({
      isGoalLocked: true,
      activePhase: {
        name: 'Lean Bulk',
        startDate: '2026-11-20',
        endDate: null,
        startingWeight: 74,
      },
    });
    const progressCard = screen.getByTestId('goal-plan-progress-card');
    expect(progressCard).toHaveTextContent('Lean Bulk');
    expect(progressCard).toHaveTextContent('Day 7');
    expect(progressCard).not.toHaveTextContent('ends');
    expect(screen.queryByTestId('goal-plan-progress')).not.toBeInTheDocument();
  });

  it('phase overdue: asks to mark the phase complete', () => {
    renderCard({
      isGoalLocked: true,
      activePhase: {
        name: 'Autumn Cut',
        startDate: '2026-10-01',
        endDate: '2026-11-20',
        startingWeight: 80,
      },
    });
    expect(screen.getByTestId('goal-plan-card')).toHaveAttribute(
      'data-state',
      'phaseOverdue'
    );
    expect(screen.getByTestId('goal-plan-nudge')).toHaveTextContent(
      'mark it complete'
    );
  });

  it('opens GoalInfoModal from the top-right info icon on the Your Goal card', async () => {
    const user = userEvent.setup();
    const onOpenGoalInfo = vi.fn();
    renderCard({ onOpenGoalInfo });

    const infoButton = screen.getByRole('button', { name: 'About goals' });
    await user.click(infoButton);
    expect(onOpenGoalInfo).toHaveBeenCalledTimes(1);
  });

  it('goal state: shows hero daily calories and source-aware subtitle when target is provided', () => {
    renderCard({
      selectedGoal: 'aggressive_cut',
      goalConfig: goals.aggressive_cut,
      goalDurationDays: 5,
      calorieTarget: { type: 'live_steps', targetCalories: 2080, tdee: 2580 },
      todayTdee: 2580,
    });

    expect(screen.getByTestId('goal-plan-calories')).toHaveTextContent(
      '2,080kcal'
    );
    expect(screen.getByText("Today's goal")).toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-subtitle')).toHaveTextContent(
      '-500 from 2,580 TDEE'
    );
    expect(screen.getByTestId('goal-plan-day-badge')).toHaveTextContent(
      'Day 6'
    );
    expect(
      screen.getByRole('button', {
        name: /Goal: Aggressive Cut, 2,080 kcal, -500 from 2,580 TDEE\. Tap for breakdown/,
      })
    ).toBeInTheDocument();
  });

  it('goal state: formats step_goal, average_steps, step_range, and maintenance subtitles', () => {
    const { unmount } = render(
      <GoalPlanCard
        selectedGoal="aggressive_cut"
        goalConfig={goals.aggressive_cut}
        goalDurationDays={5}
        isGoalLocked={false}
        activePhase={null}
        calorieTarget={{
          type: 'step_goal',
          steps: 10000,
          targetCalories: 2230,
          tdee: 2730,
        }}
        weightEntries={[]}
        dailySnapshots={{}}
        onGoalClick={vi.fn()}
      />
    );
    expect(screen.getByTestId('goal-plan-calories')).toHaveTextContent(
      '2,230kcal'
    );
    expect(screen.getByTestId('goal-plan-subtitle')).toHaveTextContent(
      '-500 · 10,000 step goal'
    );
    unmount();

    const avgRender = render(
      <GoalPlanCard
        selectedGoal="aggressive_cut"
        goalConfig={goals.aggressive_cut}
        goalDurationDays={5}
        isGoalLocked={false}
        activePhase={null}
        calorieTarget={{
          type: 'average_steps',
          windowKey: '7d',
          steps: 8500,
          targetCalories: 2150,
        }}
        weightEntries={[]}
        dailySnapshots={{}}
        onGoalClick={vi.fn()}
      />
    );
    expect(screen.getByTestId('goal-plan-subtitle')).toHaveTextContent(
      '-500 · 7d avg steps'
    );
    avgRender.unmount();

    const rangeRender = render(
      <GoalPlanCard
        selectedGoal="aggressive_cut"
        goalConfig={goals.aggressive_cut}
        goalDurationDays={5}
        isGoalLocked={false}
        activePhase={null}
        calorieTarget={{
          type: 'step_range',
          steps: '10k',
          targetCalories: 2190,
        }}
        weightEntries={[]}
        dailySnapshots={{}}
        onGoalClick={vi.fn()}
      />
    );
    expect(screen.getByTestId('goal-plan-subtitle')).toHaveTextContent(
      '-500 · 10k steps (est.)'
    );
    rangeRender.unmount();

    const maintRange = render(
      <GoalPlanCard
        selectedGoal="maintenance"
        goalConfig={goals.maintenance}
        goalDurationDays={11}
        isGoalLocked={false}
        activePhase={null}
        calorieTarget={{
          type: 'step_range',
          steps: '12k',
          targetCalories: 2390,
        }}
        weightEntries={[]}
        dailySnapshots={{}}
        onGoalClick={vi.fn()}
      />
    );
    expect(screen.getByTestId('goal-plan-subtitle')).toHaveTextContent(
      'TDEE at 12k steps (est.)'
    );
    maintRange.unmount();

    renderCard({
      selectedGoal: 'maintenance',
      goalConfig: goals.maintenance,
      goalDurationDays: 11,
      calorieTarget: { type: 'live_steps', targetCalories: 2580, tdee: 2580 },
    });
    expect(screen.getByTestId('goal-plan-calories')).toHaveTextContent(
      '2,580kcal'
    );
    expect(screen.getByTestId('goal-plan-subtitle')).toHaveTextContent(
      "At today's TDEE"
    );
  });

  it('phase state: shows hero daily calories with smart delta, omits day badge, opens breakdown from tile and phase from header', async () => {
    const user = userEvent.setup();
    const handlers = renderCard({
      isGoalLocked: true,
      balanceTarget: 550,
      calorieTarget: { type: 'live_steps', targetCalories: 2030, tdee: 2580 },
      activePhase: {
        name: 'Summer Cut',
        startDate: '2026-11-09',
        endDate: '2027-01-03',
        targetWeight: null,
        startingWeight: 80,
      },
    });

    expect(screen.getByTestId('goal-plan-calories')).toHaveTextContent(
      '2,030kcal'
    );
    expect(screen.getByTestId('goal-plan-subtitle')).toHaveTextContent(
      '-550 from 2,580 TDEE'
    );
    expect(screen.queryByTestId('goal-plan-day-badge')).not.toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-lock-badge')).toHaveTextContent(
      'Open phase'
    );

    await user.click(
      screen.getByRole('button', { name: 'Set by your phase. Open phase' })
    );
    expect(handlers.onOpenActivePhase).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Tap for breakdown/ }));
    expect(handlers.onOpenBreakdown).toHaveBeenCalledTimes(1);
  });

  it('moves the goal chevron beside the small kcal unit after the first tile tap without moving the centred calories', async () => {
    const user = userEvent.setup();
    const handlers = renderCard({
      calorieTarget: { type: 'live_steps', targetCalories: 2080, tdee: 2580 },
      todayTdee: 2580,
    });

    const tile = screen.getByRole('button', { name: /Goal: Moderate Cut/ });
    expect(
      tile.querySelector('[data-card-hint-footer="homeGoal"]')
    ).toHaveTextContent('Tap for breakdown');
    expect(tile.querySelector('[data-card-hint-anchor="homeGoal"]')).toBeNull();

    // Header actions are not the goal tile and must leave its hint pending.
    await user.click(screen.getByRole('button', { name: 'Change goal' }));
    expect(handlers.onGoalClick).toHaveBeenCalledTimes(1);
    expect(
      useEnergyMapStore.getState().userData.cardHintsSeen.homeGoal
    ).toBeUndefined();
    expect(
      tile.querySelector('[data-card-hint-footer="homeGoal"]')
    ).toBeInTheDocument();

    await user.click(tile);

    expect(handlers.onOpenBreakdown).toHaveBeenCalledTimes(1);
    expect(useEnergyMapStore.getState().userData.cardHintsSeen.homeGoal).toBe(
      true
    );
    const anchor = tile.querySelector('[data-card-hint-anchor="homeGoal"]');
    expect(anchor).toBeInTheDocument();
    // The chevron lives beside the small kcal unit, absolutely positioned so
    // the big number + unit stay centred exactly as they were before the tap.
    const caloriesRow = screen.getByTestId('goal-plan-calories');
    expect(caloriesRow).toHaveTextContent('2,080kcal');
    expect(caloriesRow.children).toHaveLength(2);
    expect(anchor!.parentElement).toBe(caloriesRow.children[1]);
    expect(anchor!.parentElement).toHaveTextContent('kcal');
    expect(anchor).toHaveClass('absolute', 'left-full');
    const icon = anchor!.querySelector('svg');
    expect(icon).toHaveAttribute('width', '12');
    expect(icon).toHaveAttribute('height', '12');
    await waitFor(() =>
      expect(
        tile.querySelector('[data-card-hint-footer="homeGoal"]')
      ).toBeNull()
    );
  });

  it('reopens with the goal chevron already beside the kcal unit when the hint was seen', () => {
    useEnergyMapStore.setState((state) => ({
      userData: {
        ...state.userData,
        cardHintsSeen: { homeGoal: true },
      },
    }));
    renderCard({
      calorieTarget: { type: 'live_steps', targetCalories: 2080, tdee: 2580 },
    });

    const tile = screen.getByRole('button', { name: /Goal: Moderate Cut/ });
    expect(tile.querySelector('[data-card-hint-footer="homeGoal"]')).toBeNull();
    const anchor = tile.querySelector('[data-card-hint-anchor="homeGoal"]');
    expect(anchor).toBeInTheDocument();
    expect(anchor!.parentElement).toBe(
      screen.getByTestId('goal-plan-calories').children[1]
    );
    expect(anchor!.parentElement).toHaveTextContent('kcal');
  });

  it('anchors the goal chevron beside the fallback title when there is no calorie target', async () => {
    const user = userEvent.setup();
    renderCard();

    const tile = screen.getByRole('button', { name: /Goal: Moderate Cut/ });
    await user.click(tile);

    const anchor = tile.querySelector('[data-card-hint-anchor="homeGoal"]');
    expect(anchor).toBeInTheDocument();
    expect(anchor!.parentElement).toHaveTextContent('Moderate Cut');
    await waitFor(() =>
      expect(
        tile.querySelector('[data-card-hint-footer="homeGoal"]')
      ).toBeNull()
    );
  });

  it('goal state: renders always-present Goal Progress as a standalone sibling card with tappable stat halves', async () => {
    const user = userEvent.setup();
    const onOpenWeightTracker = vi.fn();
    const onOpenDayLedger = vi.fn();
    renderCard({
      dailySnapshots: {
        '2026-11-24': snapshot('2026-11-24', 320),
        '2026-11-25': snapshot('2026-11-25', 280),
      },
      weightEntries: [
        { date: '2026-11-01', weight: 80 },
        { date: '2026-11-10', weight: 79.4 },
      ],
      onOpenWeightTracker,
      onOpenDayLedger,
      activityBurnSection: <div>Burn body</div>,
    });

    const todayCard = screen.getByTestId('goal-plan-card');
    const band = screen.getByTestId('goal-plan-band');
    const progressCard = screen.getByTestId('goal-plan-progress-card');
    const details = screen.getByTestId('goal-plan-details');
    const burnBand = screen.getByTestId('goal-plan-burn-band');

    expect(todayCard).toContainElement(burnBand);
    expect(todayCard.contains(band)).toBe(false);
    expect(todayCard.contains(progressCard)).toBe(false);
    expect(progressCard).toHaveAttribute('data-state', 'goal');
    expect(progressCard).toHaveTextContent('Goal Progress');
    expect(progressCard).toHaveTextContent('Day 23 · Moderate Cut');
    expect(
      burnBand.compareDocumentPosition(band) &
        window.Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    const adherence = screen.getByTestId('goal-plan-adherence');
    const trend = screen.getByTestId('goal-plan-trend');
    const nudgeCollapse = screen.getByTestId('goal-plan-nudge-collapse');
    const nudge = screen.getByTestId('goal-plan-nudge');
    const footer = screen.getByTestId('goal-plan-footer');
    const phasePrompt = screen.getByTestId('goal-plan-phase-prompt');

    expect(details).toContainElement(trend);
    expect(details).toContainElement(adherence);
    expect(progressCard).toContainElement(details);
    expect(progressCard).toContainElement(nudgeCollapse);
    expect(progressCard).toContainElement(footer);
    expect(footer).toContainElement(phasePrompt);
    expect(nudgeCollapse).toHaveClass('goal-card-collapse');
    expect(nudgeCollapse).toHaveAttribute('data-exiting', 'false');
    expect(nudge.parentElement).toHaveClass('goal-card-collapse-inner', 'pt-4');
    expect(details).not.toHaveClass('border-t');
    expect(footer).toHaveClass('border-t', 'border-border/50', 'pt-3');

    // G3 tappable halves open their owning sheets
    await user.click(
      screen.getByRole('button', { name: 'Weekly pace. Open weight tracker' })
    );
    expect(onOpenWeightTracker).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: '7d calories. Open daily balance' })
    );
    expect(onOpenDayLedger).toHaveBeenCalledTimes(1);
  });

  it('goal state: shows full-week adherence caption and Hold steady for maintenance', () => {
    renderCard({
      selectedGoal: 'maintenance',
      goalConfig: goals.maintenance,
      dailySnapshots: {
        '2026-11-19': snapshot('2026-11-19', -250, 0),
        '2026-11-20': snapshot('2026-11-20', -250, 0),
        '2026-11-21': snapshot('2026-11-21', -250, 0),
        '2026-11-22': snapshot('2026-11-22', -250, 0),
        '2026-11-23': snapshot('2026-11-23', -250, 0),
        '2026-11-24': snapshot('2026-11-24', -250, 0),
        '2026-11-25': snapshot('2026-11-25', -250, 0),
      },
      weightEntries: [
        { date: '2026-11-12', weight: 80 },
        { date: '2026-11-26', weight: 80 },
      ],
    });

    expect(screen.getByTestId('goal-plan-adherence')).toHaveTextContent('0/7');
    expect(screen.getByTestId('goal-plan-adherence-caption')).toHaveTextContent(
      '0 on target · 7 logged'
    );
    expect(screen.getByTestId('goal-plan-target-rate')).toHaveTextContent(
      'Hold steady'
    );
    expect(screen.getByTestId('goal-plan-footer-stat')).toHaveTextContent(
      '7d avg +250 kcal/d'
    );
  });

  it('goal state: renders the dismiss button beside Start a phase and calls onDismissPhasePrompt without starting a phase', async () => {
    const user = userEvent.setup();
    const handlers = renderCard();

    const promptRow = screen.getByTestId('goal-plan-phase-prompt');
    const dismissButton = screen.getByRole('button', {
      name: 'Hide phase prompt',
    });
    const startButton = screen.getByRole('button', { name: /Start a phase/ });

    expect(promptRow).toContainElement(startButton);
    expect(promptRow).toContainElement(dismissButton);

    await user.click(dismissButton);
    expect(handlers.onDismissPhasePrompt).toHaveBeenCalledTimes(1);
    expect(handlers.onStartPhase).not.toHaveBeenCalled();

    const { unmount } = render(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={22}
        isGoalLocked={false}
        activePhase={null}
        weightEntries={[]}
        dailySnapshots={{}}
        onTargetTolerance={100}
        onGoalClick={vi.fn()}
        onOpenBreakdown={vi.fn()}
        onOpenActivePhase={vi.fn()}
        onStartPhase={vi.fn()}
      />
    );
    expect(
      screen.getAllByRole('button', { name: 'Hide phase prompt' })
    ).toHaveLength(1);
    unmount();
  });

  it('goal state: keeps the empty onboarding card rendered when there is no data, nudge, or phase prompt', () => {
    renderCard({ showPhasePrompt: false });
    expect(screen.getByTestId('goal-plan-progress-card')).toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-empty')).toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-footer-stat')).toHaveTextContent(
      'On target ±100 kcal'
    );
    expect(screen.queryByTestId('goal-plan-details')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('goal-plan-phase-prompt')
    ).not.toBeInTheDocument();
  });

  it('goal state: animates Start a phase out on opacity transitionend and slides View ledger in when showPhasePrompt turns false', () => {
    const baseProps = {
      selectedGoal: 'cutting',
      goalConfig: goals.cutting,
      goalDurationDays: 22,
      isGoalLocked: false,
      activePhase: null,
      weightEntries: [],
      dailySnapshots: {},
      onTargetTolerance: 100,
      onGoalClick: vi.fn(),
      onOpenBreakdown: vi.fn(),
      onOpenActivePhase: vi.fn(),
      onStartPhase: vi.fn(),
      onDismissPhasePrompt: vi.fn(),
      onOpenDayLedger: vi.fn(),
    };

    const { rerender } = render(
      <GoalPlanCard {...baseProps} showPhasePrompt={true} />
    );

    const promptEl = screen.getByTestId('goal-plan-phase-prompt');
    expect(promptEl).toHaveAttribute('data-exiting', 'false');

    rerender(<GoalPlanCard {...baseProps} showPhasePrompt={false} />);

    expect(promptEl).toHaveAttribute('data-exiting', 'true');
    expect(promptEl).toHaveAttribute('aria-hidden', 'true');
    expect(
      screen.getByRole('button', { name: 'Hide phase prompt', hidden: true })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /Start a phase/, hidden: true })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /View daily balance/ })
    ).toHaveClass('goal-footer-enter');

    const evt = createEvent.transitionEnd(promptEl);
    Object.defineProperty(evt, 'propertyName', { value: 'opacity' });
    fireEvent(promptEl, evt);

    expect(
      screen.queryByTestId('goal-plan-phase-prompt')
    ).not.toBeInTheDocument();
  });

  it('goal state: unmounts exiting footer phase prompt via fallback timer if transitionend does not fire', () => {
    vi.useFakeTimers();
    const baseProps = {
      selectedGoal: 'cutting',
      goalConfig: goals.cutting,
      goalDurationDays: 22,
      isGoalLocked: false,
      activePhase: null,
      weightEntries: [],
      dailySnapshots: {},
      onTargetTolerance: 100,
      onGoalClick: vi.fn(),
      onOpenBreakdown: vi.fn(),
      onOpenActivePhase: vi.fn(),
      onStartPhase: vi.fn(),
      onDismissPhasePrompt: vi.fn(),
    };

    const { rerender } = render(
      <GoalPlanCard {...baseProps} showPhasePrompt={true} />
    );
    rerender(<GoalPlanCard {...baseProps} showPhasePrompt={false} />);

    expect(screen.getByTestId('goal-plan-phase-prompt')).toHaveAttribute(
      'data-exiting',
      'true'
    );

    act(() => {
      vi.advanceTimersByTime(240);
    });

    expect(
      screen.queryByTestId('goal-plan-phase-prompt')
    ).not.toBeInTheDocument();
  });

  it('goal state: unmounts footer phase prompt immediately without animating when motion mode is off', () => {
    setMotionMode('off');
    try {
      const baseProps = {
        selectedGoal: 'cutting',
        goalConfig: goals.cutting,
        goalDurationDays: 22,
        isGoalLocked: false,
        activePhase: null,
        weightEntries: [],
        dailySnapshots: {},
        onTargetTolerance: 100,
        onGoalClick: vi.fn(),
        onOpenBreakdown: vi.fn(),
        onOpenActivePhase: vi.fn(),
        onStartPhase: vi.fn(),
        onDismissPhasePrompt: vi.fn(),
        onOpenDayLedger: vi.fn(),
      };

      const { rerender } = render(
        <GoalPlanCard {...baseProps} showPhasePrompt={true} />
      );
      rerender(<GoalPlanCard {...baseProps} showPhasePrompt={false} />);

      expect(
        screen.queryByTestId('goal-plan-phase-prompt')
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /View daily balance/ })
      ).not.toHaveClass('goal-footer-enter');
    } finally {
      resetMotionMode();
    }
  });

  it('phase overdue: keeps the phase nudge inside the standalone phase card stack', () => {
    renderCard({
      isGoalLocked: true,
      activePhase: {
        name: 'Autumn Cut',
        startDate: '2026-10-01',
        endDate: '2026-11-20',
        startingWeight: 80,
      },
    });

    const phase = screen.getByTestId('goal-plan-phase');
    const nudge = screen.getByTestId('goal-plan-nudge');
    expect(phase).toHaveClass('flex', 'flex-col', 'gap-4');
    expect(nudge.parentElement).toBe(phase);
    expect(nudge).not.toHaveClass('mt-3');
  });

  it('supports all three hero cap appearance styles and full-bleed activity burn divider', () => {
    const { container, rerender } = render(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={10}
        isGoalLocked={false}
        activePhase={null}
        weightEntries={[]}
        dailySnapshots={{}}
        heroStyle="dissolve"
        activityBurnSection={<div>Burn body</div>}
      />
    );

    const card = screen.getByTestId('goal-plan-card');
    expect(card).toHaveAttribute('data-hero-style', 'dissolve');
    expect(
      container.querySelector('[data-hero-backdrop="dissolve"]')
    ).toBeInTheDocument();
    expect(screen.getByTestId('goal-plan-burn-band')).toHaveClass(
      'border-t',
      'border-border/50'
    );

    rerender(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={10}
        isGoalLocked={false}
        activePhase={null}
        weightEntries={[]}
        dailySnapshots={{}}
        heroStyle="arch"
      />
    );
    expect(card).toHaveAttribute('data-hero-style', 'arch');
    expect(
      container.querySelector('[data-hero-backdrop="arch"] svg')
    ).toBeInTheDocument();

    rerender(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={10}
        isGoalLocked={false}
        activePhase={null}
        weightEntries={[]}
        dailySnapshots={{}}
        heroStyle="wash"
        onGoalClick={vi.fn()}
      />
    );
    expect(card).toHaveAttribute('data-hero-style', 'wash');
    expect(
      container.querySelector('[data-hero-backdrop="wash"]')
    ).toBeInTheDocument();
    const changeGoalBtn = screen.getByRole('button', { name: 'Change goal' });
    expect(changeGoalBtn).toHaveClass(
      'border-foreground/20',
      'bg-surface/75',
      'text-foreground'
    );
    expect(changeGoalBtn).not.toHaveClass('text-accent-blue');

    rerender(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={10}
        isGoalLocked={false}
        activePhase={null}
        weightEntries={[]}
        dailySnapshots={{}}
        heroStyle="invalid-style"
      />
    );
    expect(card).toHaveAttribute('data-hero-style', 'wash');
  });

  it('omits the top divider on Today’s Activity Burn directly under straddling tiles regardless of Card 2', () => {
    const { rerender } = render(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={10}
        isGoalLocked={false}
        activePhase={null}
        weightEntries={[]}
        dailySnapshots={{}}
        showPhasePrompt={false}
        straddlingTiles={<div>Tiles</div>}
        activityBurnSection={<div>Burn body</div>}
      />
    );

    const burnBand = screen.getByTestId('goal-plan-burn-band');
    expect(burnBand).toHaveClass(
      'border-t',
      'border-border/50',
      'pt-2.5',
      'pb-4'
    );

    rerender(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={10}
        isGoalLocked={false}
        activePhase={null}
        weightEntries={[]}
        dailySnapshots={{}}
        showPhasePrompt={true}
        straddlingTiles={<div>Tiles</div>}
        activityBurnSection={<div>Burn body</div>}
      />
    );

    const todayCard = screen.getByTestId('goal-plan-card');
    const band = screen.getByTestId('goal-plan-band');
    const updatedBurnBand = screen.getByTestId('goal-plan-burn-band');
    expect(todayCard).toContainElement(updatedBurnBand);
    expect(todayCard.contains(band)).toBe(false);
    expect(
      updatedBurnBand.compareDocumentPosition(band) &
        window.Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(updatedBurnBand).toHaveClass('border-t', 'border-border/50');
  });

  it('uses a 2-column grid for the top readout row when a top tile is rendered', () => {
    const { rerender } = render(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={10}
        isGoalLocked={false}
        activePhase={null}
        weightEntries={[]}
        dailySnapshots={{}}
        heroActionPill={<div>Top tile</div>}
        straddlingTiles={<div>Tiles</div>}
      />
    );

    expect(screen.getByTestId('goal-plan-top-row')).toHaveClass(
      'grid',
      'grid-cols-2',
      'gap-3'
    );

    rerender(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={10}
        isGoalLocked={false}
        activePhase={null}
        weightEntries={[]}
        dailySnapshots={{}}
      />
    );

    expect(screen.getByTestId('goal-plan-top-row')).toHaveClass(
      'flex',
      'justify-between'
    );
  });

  it('renders custom Option A subtitleOverride on the hero goal readout', () => {
    render(
      <GoalPlanCard
        selectedGoal="cutting"
        goalConfig={goals.cutting}
        goalDurationDays={10}
        isGoalLocked={false}
        activePhase={null}
        calorieTarget={{
          type: 'step_goal',
          steps: 10000,
          targetCalories: 2300,
          tdee: 2800,
        }}
        subtitleOverride="13,200 live steps · above 10k plan"
        weightEntries={[]}
        dailySnapshots={{}}
      />
    );

    expect(screen.getByTestId('goal-plan-subtitle')).toHaveTextContent(
      '13,200 live steps · above 10k plan'
    );
  });
});
