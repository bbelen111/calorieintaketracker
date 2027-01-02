import { useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PhaseDetailScreen } from './screens/PhaseDetailScreen.tsx';
import { PhaseCards } from './common/PhaseCards.tsx';
import { PhaseModalsLayer } from './modals/layers/PhaseModalsLayer.tsx';
import { usePhaseSheets } from '../../hooks/usePhaseSheets.ts';
import { useEnergyMapStore } from '../../store/useEnergyMapStore.ts';
import { getDefaultEnergyMapData } from '../../utils/data/storage.ts';
import { addDays } from '../../utils/phases/phasePlanning.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../../utils/visuals/motionPreference.ts';
import {
  key,
  makeData,
  makePhase,
  START,
} from '../../../tests/helpers/phasePlanFixtures.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';

const TODAY = key('2026-12-30');
const get = () => useEnergyMapStore.getState();
const onOpenDay = vi.fn();

/** The Logbook's cards, or one phase, with every sheet a tap can open. */
const Harness = () => {
  const [phaseId, setPhaseId] = useState<string | null>(null);
  const sheets = usePhaseSheets();
  const phase = useEnergyMapStore(
    (state) => state.phasePlans.find(({ id }) => id === phaseId) ?? null
  );
  return (
    <>
      {phase ? (
        <PhaseDetailScreen
          phase={phase}
          onOpenSheet={sheets.open}
          onOpenDay={onOpenDay}
        />
      ) : (
        <PhaseCards
          onCreatePhase={() => sheets.open('create')}
          onOpenPhase={setPhaseId}
        />
      )}
      <PhaseModalsLayer
        sheets={sheets}
        onCreated={setPhaseId}
        onDeleted={() => setPhaseId(null)}
        onOpenDay={onOpenDay}
      />
    </>
  );
};

const seed = (
  phasePlans: PhasePlan[],
  { days = 34, kgPerWeek = -0.61, gap = 0, start = START } = {}
) => {
  const { weightEntries, dailySnapshots } = makeData({
    days,
    kgPerWeek,
    start,
    day: { gap },
  });
  act(() => {
    get().handleUserDataChange('phasePlans', phasePlans);
    useEnergyMapStore.setState((state) => ({
      phasePlans,
      weightEntries: [...weightEntries],
      bodyFatEntries: [],
      userData: {
        ...state.userData,
        phasePlans,
        weightEntries: [...weightEntries],
        dailySnapshots,
      },
    }));
  });
};

const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
const findDialog = async (title: string) =>
  (await screen.findByRole('heading', { name: title })).closest<HTMLElement>(
    '[role="dialog"]'
  )!;
const waitForClose = (title: string) =>
  waitFor(() =>
    expect(screen.queryByRole('heading', { name: title })).toBeNull()
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T12:00:00'));
  onOpenDay.mockClear();
  act(() =>
    useEnergyMapStore.setState({ userData: getDefaultEnergyMapData() })
  );
});
afterEach(() => {
  vi.useRealTimers();
  resetMotionMode();
  act(() =>
    useEnergyMapStore.setState({
      phasePlans: [],
      weightEntries: [],
      userData: getDefaultEnergyMapData(),
    })
  );
});

describe('phases in the Logbook', () => {
  it('draws the chart once it is seen, and not again after Back', () => {
    let show: (entries: { isIntersecting: boolean }[]) => void = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof show) {
          show = callback;
        }
        observe() {}
        disconnect() {}
      }
    );
    try {
      seed([makePhase({ id: 'drawn-once' })]);
      const drawing = () =>
        screen.getByTestId('phase-chart').querySelector('[data-revealed]');
      const { unmount } = render(<PhaseCards onOpenPhase={vi.fn()} />);
      expect(drawing()).toHaveAttribute('data-revealed', 'false');
      act(() => show([{ isIntersecting: true }]));
      expect(drawing()).toHaveAttribute('data-revealed', 'true');

      unmount();
      render(<PhaseCards onOpenPhase={vi.fn()} />);
      expect(drawing()).toHaveAttribute('data-revealed', 'true');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('drops the tap hint for a chevron after the first tap on the card', async () => {
    seed([makePhase()]);
    const onOpenPhase = vi.fn();
    render(<PhaseCards onOpenPhase={onOpenPhase} />);
    const card = screen.getByRole('button', { name: /, Day .*\. Open$/ });
    const footer = () =>
      card.querySelector('[data-card-hint-footer="logbookPhase"]');
    const anchor = () =>
      card.querySelector('[data-card-hint-anchor="logbookPhase"]');
    expect(footer()).toHaveTextContent('Tap to open phase');
    expect(anchor()).toBeNull();

    fireEvent.click(card);

    expect(onOpenPhase).toHaveBeenCalledTimes(1);
    expect(get().cardHintsSeen.logbookPhase).toBe(true);
    expect(anchor()?.parentElement).toContainElement(
      screen.getByTestId('phase-days-to-go')
    );
    await waitFor(() => expect(footer()).toBeNull());
  });

  it('shows the running phase, the next one and the past ones', () => {
    const past = makePhase(
      {
        id: 'past',
        name: 'Bulk · Jun 2026',
        startDate: key('2026-06-01'),
        closing: {
          lastDay: key('2026-06-28'),
          reason: 'endedEarly',
          nextGoal: 'maintenance',
        },
      },
      {
        direction: 'bulk',
        from: key('2026-06-01'),
        weight: 78,
        pacePercent: 0.25,
        finish: { by: 'weight', targetWeight: 80 },
      }
    );
    const next = makePhase(
      { id: 'next', name: 'Maintain', startDate: null, finishBy: 'date' },
      {
        direction: 'maintain',
        weight: 76,
        finish: { by: 'date', endDate: addDays(START, 27) },
      }
    );
    seed([past, makePhase(), next], { gap: 160, kgPerWeek: -0.45 });
    render(<Harness />);

    const card = screen.getByRole('button', {
      name: /^Cut · Nov 2026, Day 35/,
    });
    expect(card).toHaveTextContent(/\d+ days behind/);
    expect(card).toHaveTextContent('of 6.0 kg');
    expect(
      screen.getByRole('button', { name: /^Next: Maintain/ })
    ).toHaveTextContent('4 weeks');
    expect(
      screen.getByRole('button', { name: /Bulk · Jun 2026/ })
    ).toHaveTextContent('ended early');
  });

  it('opens a phase, explains it, and opens a day', () => {
    seed([makePhase()], { gap: 160, kgPerWeek: -0.45 });
    render(<Harness />);
    click(/^Cut · Nov 2026/);

    expect(screen.getByTestId('phase-verdict')).toHaveTextContent('behind');
    expect(screen.getByText(/This accounts for the delay/)).toBeInTheDocument();
    click('Tuesday, Dec 29, above target');
    expect(onOpenDay).toHaveBeenCalledWith('2026-12-29');
    expect(
      screen.getByRole('button', { name: 'Wednesday, Dec 30, today' })
    ).toBeDisabled();
  });

  it('explains phases from the phase itself', async () => {
    seed([makePhase()]);
    render(<Harness />);
    click(/^Cut · Nov 2026/);
    click('About phases');
    expect(await findDialog('Phases')).toBeInTheDocument();
    click('Got it');
    await waitForClose('Phases');
  });

  it('lists every week behind All weeks', async () => {
    seed([makePhase()]);
    render(<Harness />);
    click(/^Cut · Nov 2026/);
    click('All weeks');
    const dialog = await findDialog('All weeks');

    fireEvent.click(within(dialog).getByRole('button', { name: /^Week 1/ }));
    fireEvent.click(
      within(dialog).getByRole('button', { name: /Nov 26, on target/ })
    );
    expect(onOpenDay).toHaveBeenCalledWith('2026-11-26');
    expect(within(dialog).getByText('Week 5 of 10')).toBeInTheDocument();
    expect(within(dialog).getByText('Week 6')).toBeInTheDocument();
    expect(within(dialog).getByText('Week 10')).toBeInTheDocument();
  });
});

describe('planning a phase', () => {
  it('creates a cut in three steps', async () => {
    seed([]);
    render(<Harness />);
    click('Plan a phase');
    const dialog = await findDialog('New phase');
    const step = (name: string) =>
      fireEvent.click(within(dialog).getByRole('button', { name }));

    const filledSteps = () =>
      within(dialog)
        .getByTestId('phase-step-bar')
        .querySelectorAll('[data-filled="true"]').length;

    expect(within(dialog).getByText('Step 1 of 3')).toBeInTheDocument();
    expect(filledSteps()).toBe(1);
    step('Next');
    expect(filledSteps()).toBe(2);
    fireEvent.click(within(dialog).getByRole('radio', { name: /^Slow/ }));
    step('Next');
    expect(
      within(dialog).getByText('Step 3 of 3 · Cut · slow pace')
    ).toBeInTheDocument();
    step('Start phase');

    await waitForClose('New phase');
    const [phase] = get().phasePlans;
    expect(phase).toMatchObject({
      name: 'Cut · Dec 2026',
      direction: 'cut',
      finishBy: 'weight',
      startDate: TODAY,
    });
    expect(get().isGoalSetByPhase).toBe(true);
    expect(screen.getByText(/^Day 1 of \d+$/)).toBeInTheDocument();
    expect(screen.getByTestId('phase-verdict')).toHaveTextContent(
      'Too early to judge'
    );
  });

  it('moves the steps in the direction taken and keeps the results in place', async () => {
    seed([]);
    render(<Harness />);
    click('Plan a phase');
    const dialog = await findDialog('New phase');
    const results = dialog.querySelector('[aria-live="polite"]');

    expect(dialog.querySelector('[class*="phase-step-"]')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(dialog.querySelector('.phase-step-forward')).not.toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
    expect(dialog.querySelector('.phase-step-back')).not.toBeNull();
    expect(dialog.querySelector('[aria-live="polite"]')).toBe(results);
  });

  it('explains phases from the info button and returns to the same step', async () => {
    seed([]);
    render(<Harness />);
    click('Plan a phase');
    const dialog = await findDialog('New phase');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'About phases' })
    );

    const info = await findDialog('Phases');
    const row = within(info).getByRole('rowheader', { name: 'Cut' });
    expect(row.closest('tr')).toHaveTextContent('Cut0.5%0.75%1%');
    expect(within(info).getByText(/from day 15/)).toBeInTheDocument();
    fireEvent.click(within(info).getByRole('button', { name: 'Got it' }));

    await waitForClose('Phases');
    expect(within(dialog).getByText('Step 2 of 3 · Cut')).toBeInTheDocument();
  });

  it('sets the finish line with the buttons beside it', async () => {
    seed([]);
    render(<Harness />);
    click('Plan a phase');
    const dialog = await findDialog('New phase');
    const button = (name: string | RegExp) =>
      within(dialog).getByRole('button', { name });

    expect(
      within(dialog).getByRole('heading', { name: 'Direction' })
    ).toBeInTheDocument();
    fireEvent.click(button('Next'));
    expect(
      within(dialog).getByRole('heading', { name: 'Pace' })
    ).toBeInTheDocument();
    fireEvent.click(button('Next'));
    expect(
      within(dialog).getByRole('heading', { name: 'Finish line' })
    ).toBeInTheDocument();

    const targetKg = () =>
      Number(
        /Target weight, ([\d.]+)/.exec(
          button(/^Target weight, /).getAttribute('aria-label') ?? ''
        )?.[1]
      );
    const first = targetKg();
    fireEvent.click(button('Lower target'));
    expect(targetKg()).toBe(first - 0.5);
    fireEvent.click(button('Raise target'));
    expect(targetKg()).toBe(first);

    fireEvent.click(button('End date'));
    const endDate = () =>
      button(/^End date, /).getAttribute('aria-label') ?? '';
    const before = endDate();
    fireEvent.click(button('One week later'));
    expect(endDate()).not.toBe(before);
    fireEvent.click(button('One week earlier'));
    expect(endDate()).toBe(before);
  });

  it('swaps a warning at once under reduced motion', async () => {
    setMotionMode('reduced');
    seed([]);
    // The fast pace lands below it, the slow one does not.
    act(() => useEnergyMapStore.setState({ bmr: 1950 }));
    render(<Harness />);
    click('Plan a phase');
    const dialog = await findDialog('New phase');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: /^Fast/ }));
    expect(within(dialog).getByText(/below your BMR/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('radio', { name: /^Slow/ }));
    expect(within(dialog).queryByText(/below your BMR/)).toBeNull();
  });

  it('queues a new phase behind the running one', async () => {
    seed([makePhase()]);
    const Page = () => {
      const sheets = usePhaseSheets();
      return (
        <>
          <button type="button" onClick={() => sheets.open('create')}>
            open
          </button>
          <PhaseModalsLayer
            sheets={sheets}
            onCreated={vi.fn()}
            onDeleted={vi.fn()}
            onOpenDay={vi.fn()}
          />
        </>
      );
    };
    render(<Page />);
    click('open');
    const dialog = await findDialog('New phase');
    fireEvent.click(within(dialog).getByRole('radio', { name: /^Maintain/ }));
    for (const name of ['Next', 'Next', 'Add to queue']) {
      fireEvent.click(within(dialog).getByRole('button', { name }));
    }
    expect(get().phasePlans).toHaveLength(2);
    expect(get().phasePlans[1]).toMatchObject({
      direction: 'maintain',
      startDate: null,
    });
    expect(get().phasePlans[1].revisions[0].weight).toBe(76);
  });

  it('renames a phase without touching its plan', async () => {
    const phase = makePhase();
    seed([phase]);
    render(<Harness />);
    click(/^Cut · Nov 2026/);
    click('Edit plan');
    const dialog = await findDialog('Edit plan');
    const save = within(dialog).getByRole('button', { name: 'Save changes' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Holiday cut' },
    });
    fireEvent.click(save);
    expect(get().phasePlans[0].name).toBe('Holiday cut');
    expect(get().phasePlans[0].revisions).toEqual(phase.revisions);
    await waitForClose('Edit plan');

    // A running phase is ended, not deleted.
    click('Edit plan');
    const again = await findDialog('Edit plan');
    expect(
      within(again).queryByRole('button', { name: 'Delete phase' })
    ).toBeNull();
  });

  it.each([
    ['a past phase, from its edit sheet', 'past'],
    ['a phase to come, from its screen', 'queued'],
  ])('deletes %s, after asking', async (_, kind) => {
    const phase =
      kind === 'past'
        ? makePhase({
            closing: {
              lastDay: addDays(TODAY, -3),
              reason: 'endedEarly',
              nextGoal: 'maintenance',
            },
          })
        : makePhase({ startDate: null });
    seed([phase]);
    render(<Harness />);
    click(/Cut · Nov 2026/);
    if (kind === 'past') {
      click('Edit phase');
      await findDialog('Edit phase');
    }
    click('Delete phase');
    const confirm = await findDialog('Delete phase');
    expect(get().phasePlans).toHaveLength(1);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    expect(get().phasePlans).toEqual([]);
    expect(screen.getByText('No phases yet')).toBeInTheDocument();
    await waitForClose('Delete phase');
  });
});

describe('during a phase', () => {
  it('opens the weight tracker from the chart, once the phase has begun', () => {
    const onOpenTracker = vi.fn();
    const phase = makePhase();
    seed([phase]);
    const props = { onOpenSheet: vi.fn(), onOpenDay, onOpenTracker };
    const { rerender } = render(<PhaseDetailScreen phase={phase} {...props} />);
    fireEvent.click(
      screen.getByRole('button', { name: /Open in the weight tracker/ })
    );
    expect(onOpenTracker).toHaveBeenCalledWith(phase.id);

    rerender(
      <PhaseDetailScreen
        key="queued"
        phase={{ ...phase, startDate: null }}
        {...props}
      />
    );
    expect(
      screen.queryByRole('button', { name: /Open in the weight tracker/ })
    ).toBeNull();
  });

  it('takes a break at TDEE and resumes early', async () => {
    seed([makePhase()]);
    render(<Harness />);
    click(/^Cut · Nov 2026/);
    click('Take a break');
    const dialog = await findDialog('Take a break');
    fireEvent.click(within(dialog).getByRole('radio', { name: /^3 days/ }));
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Start break' })
    );

    expect(get().phasePlans[0].breaks).toEqual([
      { startDate: TODAY, endDate: key('2027-01-01') },
    ]);
    expect(get().selectedGoal).toBe('maintenance');
    expect(screen.getByTestId('phase-verdict')).toHaveTextContent('On a break');
    await waitForClose('Take a break');
    click('Resume today');
    expect(get().phasePlans[0].breaks).toEqual([]);
  });

  it('offers a change when intake does not explain the delay', async () => {
    vi.setSystemTime(new Date('2026-12-31T12:00:00'));
    seed([makePhase()], { days: 35, kgPerWeek: -0.42 });
    render(<Harness />);
    expect(screen.getByText('Check-in ready · Week 5')).toBeInTheDocument();
    click(/^Cut · Nov 2026/);
    click('Check in on week 5');
    const dialog = await findDialog('Check-in');
    expect(within(dialog).getByText('Plan needs a change')).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole('radio', { name: /^Move the finish date/ })
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));

    const [phase] = get().phasePlans;
    expect(phase.checkIns).toEqual([{ date: '2026-12-31', choice: 'date' }]);
    expect(phase.revisions).toHaveLength(2);
    expect(phase.revisions[1].dailyDelta).toBe(phase.revisions[0].dailyDelta);
    // The sheet keeps what it showed while it closes.
    expect(within(dialog).getByText('Plan needs a change')).toBeInTheDocument();
    await waitForClose('Check-in');
    expect(screen.queryByRole('button', { name: /^Check in/ })).toBeNull();
  });

  it('draws the days of a week like the week strip of the Tracker', () => {
    seed([makePhase()], { gap: 210 });
    render(<Harness />);
    click(/^Cut · Nov 2026/);
    const day = screen.getByRole('button', {
      name: 'Tuesday, Dec 29, above target',
    });
    expect(day).toHaveTextContent('Tue29');
    expect(within(day).getByTestId('week-day-target-dot')).toHaveClass(
      'bg-accent-red'
    );
    expect(day.querySelector('[data-part="progress"]')).toHaveAttribute(
      'stroke-dasharray',
      '100 100'
    );
    const today = screen.getByRole('button', { name: /Dec 30, today$/ });
    expect(today).toHaveClass('bg-primary');
    expect(within(today).queryByTestId('week-day-target-dot')).toBeNull();
  });

  it('says once that it is too early to judge', async () => {
    vi.setSystemTime(new Date('2026-12-31T12:00:00'));
    seed([makePhase()], { days: 35 });
    // Enough weigh-ins for a check-in, too few days for a pace.
    act(() =>
      useEnergyMapStore.setState((state) => {
        const weightEntries = state.weightEntries.slice(-4);
        return {
          weightEntries,
          userData: { ...state.userData, weightEntries },
        };
      })
    );
    render(<Harness />);
    click(/^Cut · Nov 2026/);
    click('Check in on week 5');
    const dialog = await findDialog('Check-in');
    expect(within(dialog).getAllByText(/too early to judge/i)).toHaveLength(1);
  });

  it('keeps the target when intake explains the delay', async () => {
    vi.setSystemTime(new Date('2026-12-31T12:00:00'));
    seed([makePhase()], { days: 35, kgPerWeek: -0.42, gap: 210 });
    render(<Harness />);
    click(/^Cut · Nov 2026/);
    click('Check in on week 5');
    const dialog = await findDialog('Check-in');
    expect(within(dialog).getByText('Intake above target')).toBeInTheDocument();
    expect(within(dialog).queryByRole('radio')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep going' }));
    expect(get().phasePlans[0].checkIns).toEqual([
      { date: '2026-12-31', choice: 'keep' },
    ]);
  });
});

describe('ending a phase', () => {
  it('names the length of a queued phase once', () => {
    seed([makePhase({ startDate: null })]);
    render(<Harness />);
    click(/Cut · Nov 2026/);
    expect(screen.getAllByText('10 weeks')).toHaveLength(1);
  });

  it('ends early and goes on with a chosen goal', async () => {
    seed([makePhase()]);
    render(<Harness />);
    click(/^Cut · Nov 2026/);
    click('End phase');
    const dialog = await findDialog('End phase');
    fireEvent.click(within(dialog).getByRole('radio', { name: /^Lean Bulk/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'End phase' }));

    expect(get().phasePlans[0].closing).toEqual({
      lastDay: '2026-12-29',
      reason: 'endedEarly',
      nextGoal: 'bulking',
    });
    expect(get().selectedGoal).toBe('bulking');
    expect(screen.getByText('Results')).toBeInTheDocument();
  });

  it('reviews a finished phase and maintains after it', async () => {
    seed([
      makePhase(
        { finishBy: 'weight' },
        { finish: { by: 'weight', targetWeight: 79.2 } }
      ),
    ]);
    render(<Harness />);
    expect(screen.getByText('Review ready')).toBeInTheDocument();
    click(/^Cut · Nov 2026/);
    click('Review phase');
    const dialog = await findDialog('Phase complete');
    expect(within(dialog).getByText(/^Target reached on/)).toBeInTheDocument();
    expect(
      within(dialog).getByRole('radio', { name: /^Maintain for 4 weeks/ })
    ).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));

    const [done, next] = get().phasePlans;
    expect(done.closing?.reason).toBe('finished');
    expect(next).toMatchObject({ direction: 'maintain', closing: null });
    expect(next.startDate).not.toBeNull();
    expect(next.revisions[0].span).toBe(27);
  });

  it.each([true, false])(
    'shows body fat in the review only while it is tracked (%s)',
    async (bodyFatTrackingEnabled) => {
      seed([
        makePhase(
          { finishBy: 'weight' },
          { finish: { by: 'weight', targetWeight: 79.2 } }
        ),
      ]);
      act(() => {
        useEnergyMapStore.setState((state) => ({
          bodyFatEntries: [
            { date: START, bodyFat: 22 },
            { date: key('2026-12-20'), bodyFat: 20.5 },
          ],
          userData: { ...state.userData, bodyFatTrackingEnabled },
        }));
      });
      render(<Harness />);
      click(/^Cut · Nov 2026/);
      click('Review phase');
      const dialog = await findDialog('Phase complete');
      expect(
        within(dialog).queryAllByText(/Body fat went from 22\.0% to 20\.5%/)
      ).toHaveLength(bodyFatTrackingEnabled ? 1 : 0);
    }
  );

  it('discards a phase ended on its first day', async () => {
    seed([makePhase({ startDate: TODAY }, { from: TODAY })], {
      days: 0,
      start: TODAY,
    });
    render(<Harness />);
    click(/^Cut · Nov 2026/);
    click('End phase');
    const dialog = await findDialog('End phase');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Discard phase' })
    );
    expect(get().phasePlans).toHaveLength(1);
    const confirm = await findDialog('Discard phase');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Discard' }));
    expect(get().phasePlans).toEqual([]);
    expect(get().isGoalSetByPhase).toBe(false);
  });
});
