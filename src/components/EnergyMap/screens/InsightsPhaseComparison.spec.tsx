import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InsightsScreen } from './InsightsScreen.tsx';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import { buildPhaseComparison } from '../../../utils/phases/phaseComparison.ts';
import { addDays } from '../../../utils/phases/phasePlanning.ts';
import {
  makeData,
  makePhase,
} from '../../../../tests/helpers/phasePlanFixtures.ts';
import type { PhasePlan } from '../../../types/phasePlan.ts';

const INITIAL_STORE = useEnergyMapStore.getState();
const TODAY = getTodayDateKey();
const START = addDays(TODAY, -35);
const CUT = makePhase({ startDate: START }, { from: START });
const DATA = makeData({ days: 35, kgPerWeek: -0.45, start: START });
const BODY_FAT = [
  { date: START, bodyFat: 21 },
  { date: addDays(TODAY, -5), bodyFat: 19.7 },
  { date: TODAY, bodyFat: 19.4 },
];

afterEach(() => {
  useEnergyMapStore.setState(INITIAL_STORE, true);
});

const renderScreen = (phasePlans: PhasePlan[] = [CUT]) => {
  const onOpenWeightTracker = vi.fn();
  useEnergyMapStore.setState((state) => ({
    phasePlans,
    weightEntries: [...DATA.weightEntries],
    bodyFatEntries: BODY_FAT,
    userData: {
      ...state.userData,
      phasePlans,
      weightEntries: [...DATA.weightEntries],
      bodyFatEntries: BODY_FAT,
      bodyFatTrackingEnabled: true,
      dailySnapshots: { ...DATA.dailySnapshots },
    },
  }));
  render(
    <InsightsScreen
      selectedGoal="aggressive_cut"
      onOpenWeightTracker={onOpenWeightTracker}
    />
  );
  return { onOpenWeightTracker };
};

const openPopover = () =>
  fireEvent.click(screen.getByRole('button', { name: /^\d+-day/ }));

describe('InsightsScreen compared with a phase', () => {
  it('starts compared: the phase verdict, its pace and its plan line', () => {
    renderScreen();
    const { verdict } = buildPhaseComparison(CUT, DATA, TODAY);

    expect(verdict.label).toMatch(/behind$/);
    expect(screen.getByText(verdict.label)).toBeInTheDocument();
    expect(screen.getByText(/, plan -0\.6/)).toBeInTheDocument();
    expect(screen.getByTestId('sparkline-plan')).toBeInTheDocument();
    // Phases do not plan body fat, so its row keeps the goal's verdict.
    expect(screen.getByText(/, phase -1\.6%/)).toBeInTheDocument();
    expect(screen.getByText('Faster than goal target')).toBeInTheDocument();
  });

  it('judges neither row while it is too early in the phase', () => {
    const start = addDays(TODAY, -3);
    renderScreen([makePhase({ startDate: start }, { from: start })]);
    expect(screen.getAllByText('Too early to judge')).toHaveLength(2);
    expect(screen.queryByText('Faster than goal target')).toBeNull();
  });

  it('turns the comparison off for this phase only', async () => {
    renderScreen();
    openPopover();
    expect(screen.getByText(/^Your plan: -0\.6\d kg\/wk$/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: 'Compare with phase' }));
    expect(screen.getByText(/^Goal range: lose /)).toBeInTheDocument();
    expect(screen.queryByTestId('sparkline-plan')).toBeNull();
    expect(
      screen.getAllByText('over last 7 days', { exact: false })
    ).toHaveLength(2);
    expect(useEnergyMapStore.getState().userData.phaseCompareOffFor).toBe(
      CUT.id
    );

    fireEvent.click(screen.getByTestId('trend-period-backdrop'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Trend options' })).toBeNull()
    );
  });

  it('compares a new phase again after the last one was turned off', () => {
    useEnergyMapStore.setState((state) => ({
      userData: { ...state.userData, phaseCompareOffFor: 'an-older-phase' },
    }));
    renderScreen();
    expect(screen.getByText(/, plan -0\.6/)).toBeInTheDocument();
  });

  it('measures over 14 days and opens the tracker on what it compares with', () => {
    const { onOpenWeightTracker } = renderScreen();
    openPopover();
    fireEvent.click(screen.getByRole('button', { name: '14 days' }));
    expect(
      screen.getByRole('button', { name: '14-day · Phase' })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText('Weight'));
    expect(onOpenWeightTracker).toHaveBeenLastCalledWith({ view: 'phase' });

    fireEvent.click(screen.getByRole('switch', { name: 'Compare with phase' }));
    fireEvent.click(screen.getByText('Weight'));
    expect(onOpenWeightTracker).toHaveBeenLastCalledWith({ view: '30d' });
  });

  it('has no phase switch and no plan without a running phase', () => {
    renderScreen([]);
    expect(
      screen.getByRole('button', { name: '7-day trends' })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('sparkline-plan')).toBeNull();
    openPopover();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
