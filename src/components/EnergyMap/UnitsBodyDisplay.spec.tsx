import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LogbookScreen } from './screens/LogbookScreen.tsx';
import { PhaseDetailScreen } from './screens/PhaseDetailScreen.tsx';
import { WeightTrackerModal } from './modals/fullscreen/WeightTrackerModal.tsx';
import { CalorieBreakdownModal } from './modals/info/CalorieBreakdownModal.tsx';
import { BmiInfoModal } from './modals/info/BmiInfoModal.tsx';
import { useEnergyMapStore } from '../../store/useEnergyMapStore.ts';
import { getDefaultEnergyMapData } from '../../utils/data/storage.ts';
import { DEFAULT_UNIT_PREFERENCES } from '../../constants/units/units.ts';
import { calculateCalorieBreakdown } from '../../utils/calculations/calculations.ts';
import { buildHeroActionModel } from '../../utils/calculations/heroActionMetrics.ts';
import {
  makeData,
  makePhase,
} from '../../../tests/helpers/phasePlanFixtures.ts';
import type { WeightEntry } from '../../types/measurements.ts';
import type {
  UnitPreferences,
  UserData,
  UserDataInput,
} from '../../types/userData.ts';

const seed = (unitPreferences: Partial<UnitPreferences>) =>
  act(() => {
    useEnergyMapStore.setState({
      userData: {
        ...getDefaultEnergyMapData(),
        unitPreferences: {
          ...DEFAULT_UNIT_PREFERENCES,
          ...unitPreferences,
        },
      },
    });
  });

afterEach(() => seed({}));

describe('body units on screen', () => {
  it('writes a phase in pounds on the Logbook card and Phase Detail', () => {
    seed({ bodyWeight: 'lb' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-30T12:00:00'));
    const phase = makePhase();
    const { weightEntries, dailySnapshots } = makeData({
      days: 34,
      kgPerWeek: -0.6,
    });
    act(() =>
      useEnergyMapStore.setState((state) => ({
        phasePlans: [phase],
        weightEntries: [...weightEntries],
        userData: { ...state.userData, dailySnapshots },
      }))
    );

    const { unmount } = render(<LogbookScreen onOpenPhase={vi.fn()} />);
    const card = screen.getByRole('button', { name: /^Cut · Nov 2026/ });
    expect(card).toHaveTextContent('of 13.2 lb');
    expect(card).not.toHaveTextContent(/\bkg\b/);
    unmount();

    const { container } = render(
      <PhaseDetailScreen
        phase={phase}
        onOpenSheet={vi.fn()}
        onOpenDay={vi.fn()}
      />
    );
    expect(container).toHaveTextContent('167.6 lb');
    expect(container).not.toHaveTextContent(/\bkg\b/);
    vi.useRealTimers();
    act(() => useEnergyMapStore.setState({ phasePlans: [] }));
  });

  it('shows the weight tracker in stone with changes in pounds', async () => {
    seed({ bodyWeight: 'st' });
    const user = userEvent.setup();
    const { baseElement } = render(
      <WeightTrackerModal
        isOpen
        isClosing={false}
        entries={
          [
            { date: '2026-01-01', weight: 74 },
            { date: '2026-01-02', weight: 74.5 },
          ] as WeightEntry[]
        }
        latestWeight={74.5}
        selectedGoal="maintenance"
        onClose={vi.fn()}
        onAddEntry={vi.fn()}
        onEditEntry={vi.fn()}
      />
    );

    expect(screen.getAllByText('11 st 10.2 lb').length).toBeGreaterThan(0);
    expect(screen.queryByText(/\bkg\b/)).not.toBeInTheDocument();

    const points = baseElement.querySelectorAll('svg g.cursor-pointer');
    await user.click(points[points.length - 1]);
    expect(screen.getAllByText('+1.1 lb').length).toBeGreaterThan(0);
  });

  it('shows BMI inputs in pounds and feet while keeping the SI formula', () => {
    seed({ bodyWeight: 'lb', height: 'ft' });
    render(
      <BmiInfoModal
        isOpen
        isClosing={false}
        userData={{ weight: 74.5, height: 168 } as UserData}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('164.2 lb')).toBeInTheDocument();
    expect(screen.getByText('5′6″')).toBeInTheDocument();
    expect(screen.getByText(/weight \(kg\)/)).toBeInTheDocument();
  });

  it.each([
    ['km', /steps\/km/],
    ['mi', /steps\/mi/],
  ])('writes the step calculation per %s', (distance, perUnit) => {
    seed({ distance } as Partial<UnitPreferences>);
    const userData = getDefaultEnergyMapData();
    const breakdown = calculateCalorieBreakdown({
      steps: 10000,
      isTrainingDay: false,
      userData,
      bmr: 1700,
      cardioTypes: {},
      trainingTypes: userData.trainingType,
    });
    render(
      <CalorieBreakdownModal
        isOpen
        isClosing={false}
        stepRange={10000}
        selectedDay="rest"
        selectedGoal="maintenance"
        breakdown={breakdown}
        difference={null}
        targetCalories={breakdown.total}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText(perUnit)).toBeInTheDocument();
  });

  it('labels the Home weight tile in the chosen unit', () => {
    const model = buildHeroActionModel({
      metric: 'weight',
      userData: { unitPreferences: { bodyWeight: 'st' } } as UserDataInput,
      weight: { display: '11 st 10.2', dateLabel: 'Today' },
    });

    expect(model.primary).toBe('11 st 10.2 lb');
    expect(model.unit).toBe('lb');
  });
});
