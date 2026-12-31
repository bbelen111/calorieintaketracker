import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WeightTrackerModal } from './WeightTrackerModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import { buildPhaseComparison } from '../../../../utils/phases/phaseComparison.ts';
import { addDays } from '../../../../utils/phases/phasePlanning.ts';
import {
  makeData,
  makePhase,
} from '../../../../../tests/helpers/phasePlanFixtures.ts';
import type { WeightTrackerRequest } from './trackerTypes.ts';

const INITIAL_STORE = useEnergyMapStore.getState();
const TODAY = getTodayDateKey();
const START = addDays(TODAY, -35);
const PAST_START = addDays(TODAY, -120);
const CUT = makePhase({ startDate: START }, { from: START });
const PAST = makePhase(
  {
    id: 'past',
    name: 'Bulk · Aug 2026',
    startDate: PAST_START,
    closing: {
      lastDay: addDays(TODAY, -60),
      reason: 'finished',
      nextGoal: 'maintenance',
    },
  },
  {
    direction: 'bulk',
    from: PAST_START,
    weight: 80,
    pacePercent: 0.25,
    finish: { by: 'weight', targetWeight: 82 },
  }
);
const DATA = makeData({ days: 35, kgPerWeek: -0.45, start: START });
const PAST_DATA = makeData({
  days: 60,
  kgPerWeek: 0.2,
  start: PAST_START,
  startWeight: 80,
});
const { verdict } = buildPhaseComparison(CUT, DATA, TODAY);

afterEach(() => {
  useEnergyMapStore.setState(INITIAL_STORE, true);
});

const renderTracker = ({
  phasePlans = [CUT, PAST],
  openOn = null,
  offFor = null,
}: {
  phasePlans?: (typeof CUT)[];
  openOn?: WeightTrackerRequest | null;
  offFor?: string | null;
} = {}) => {
  const handlers = {
    onClose: vi.fn(),
    onAddEntry: vi.fn(),
    onEditEntry: vi.fn(),
    onOpenPhase: vi.fn(),
  };
  const weightEntries = [...PAST_DATA.weightEntries, ...DATA.weightEntries];
  useEnergyMapStore.setState((state) => ({
    phasePlans,
    weightEntries,
    userData: {
      ...state.userData,
      phasePlans,
      weightEntries,
      phaseCompareOffFor: offFor,
      dailySnapshots: { ...DATA.dailySnapshots },
    },
  }));
  render(
    <WeightTrackerModal
      isOpen
      isClosing={false}
      selectedGoal="aggressive_cut"
      openOn={openOn}
      {...handlers}
    />
  );
  return handlers;
};

const tab = (name: string) => screen.getByRole('button', { name });
const tapPlot = (clientX: number) => {
  const plot = screen.getByTestId('phase-tab-plot');
  fireEvent.pointerDown(plot, { clientX });
  fireEvent.pointerUp(plot, { clientX });
};

describe('WeightTrackerModal with a running phase', () => {
  it('draws the plan and speaks the phase verdict in 7 and 30 days', () => {
    renderTracker();
    for (const name of ['7 Days', '30 Days']) {
      act(() => tab(name).click());
      expect(screen.getByTestId('tracker-plan-line')).toBeInTheDocument();
      expect(screen.getByTestId('tracker-plan-tag')).toHaveTextContent('Plan');
      expect(screen.getByText(verdict.label)).toBeInTheDocument();
      expect(screen.getByText(/^Plan: -0\.6\d kg\/wk$/)).toBeInTheDocument();
      expect(screen.queryByText(/^Goal:/)).toBeNull();
    }
  });

  it('opens on the Phase tab, which comes first', () => {
    renderTracker();
    expect(tab('Phase')).toHaveAttribute('aria-pressed', 'true');
    expect(
      tab('Phase').compareDocumentPosition(tab('7 Days')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('goes back to the goal while the comparison is off, and keeps the Phase tab', () => {
    renderTracker({ offFor: CUT.id, openOn: { view: '7d' } });
    expect(screen.queryByTestId('tracker-plan-line')).toBeNull();
    expect(screen.getByText(/^Goal: Lose/)).toBeInTheDocument();

    fireEvent.click(tab('Phase'));
    expect(screen.getByText(verdict.label)).toBeInTheDocument();
  });

  it('shows the whole phase and links back to it', () => {
    const { onOpenPhase } = renderTracker({
      openOn: { view: 'phase', phaseId: CUT.id },
    });
    expect(tab('Phase')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Day 36 of 69')).toBeInTheDocument();
    expect(screen.getByText('Forecast')).toBeInTheDocument();
    expect(screen.getByText('Target 76.0 kg')).toBeInTheDocument();
    // Page text, not SVG text, so the names follow the Text size setting.
    for (const name of screen.getAllByTestId('chart-name')) {
      expect(name).toBeInstanceOf(HTMLElement);
      expect(name).toHaveClass('text-[12px]');
    }

    fireEvent.click(screen.getByRole('button', { name: /Open phase/ }));
    expect(onOpenPhase).toHaveBeenCalledWith(CUT.id);
  });

  it('reads a tapped day in the selection card and opens its entry', () => {
    const { onEditEntry } = renderTracker({ openOn: { view: 'phase' } });
    // The plot falls back to 300px; the first day is 12px in.
    tapPlot(12);
    const card = screen.getByRole('button', { name: 'Edit weight entry' });
    expect(within(card).getByText('Trend')).toBeInTheDocument();
    expect(within(card).getByText('vs plan')).toBeInTheDocument();

    // The same day again puts the card away; a day to come has none.
    tapPlot(12);
    expect(card.closest('[aria-hidden]')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    tapPlot(280);
    expect(card.closest('[aria-hidden]')).toHaveAttribute(
      'aria-hidden',
      'true'
    );

    tapPlot(12);
    fireEvent.click(card);
    expect(onEditEntry).toHaveBeenCalledWith(DATA.weightEntries[0]);
  });

  it('opens a past phase from its band in 12 Months', async () => {
    renderTracker({ openOn: { view: '12m' } });
    expect(
      screen.getByRole('button', {
        name: 'Open Cut · Nov 2026 in the Phase tab',
      })
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Open Bulk · Aug 2026 in the Phase tab',
      })
    );
    expect(await screen.findByText('Complete')).toBeInTheDocument();
    expect(tab('Phase')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('WeightTrackerModal without a phase', () => {
  it('has no Phase tab, plan or bands', () => {
    renderTracker({ phasePlans: [] });
    expect(screen.queryByRole('button', { name: 'Phase' })).toBeNull();
    expect(screen.queryByTestId('tracker-plan-line')).toBeNull();
    expect(screen.getByText(/^Goal: Lose/)).toBeInTheDocument();
    act(() => tab('12 Months').click());
    expect(
      screen.queryByRole('button', { name: /in the Phase tab/ })
    ).toBeNull();
  });

  it('opens on 7 Days when the phase it was asked for is gone', () => {
    renderTracker({
      phasePlans: [],
      openOn: { view: 'phase', phaseId: 'deleted' },
    });
    expect(tab('7 Days')).toHaveAttribute('aria-pressed', 'true');
  });
});
