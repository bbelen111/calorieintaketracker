import React from 'react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InsightsScreen } from './InsightsScreen';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { getDefaultEnergyMapData } from '../../../utils/data/storage';
import { getTodayDateKey } from '../../../utils/data/dateKeys';

const INITIAL_STORE = useEnergyMapStore.getState();

afterEach(() => {
  useEnergyMapStore.setState(INITIAL_STORE, true);
});

const addDays = (dateKey: string | null, days: number) => {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const renderScreen = (props = {}) =>
  render(
    <InsightsScreen
      userData={getDefaultEnergyMapData()}
      selectedGoal="maintenance"
      weightEntries={[]}
      bodyFatEntries={[]}
      bodyFatTrackingEnabled
      onOpenWeightTracker={vi.fn()}
      onOpenBodyFatTracker={vi.fn()}
      onOpenBmiInfo={vi.fn()}
      onOpenFfmiInfo={vi.fn()}
      onOpenAdaptiveThermogenesis={vi.fn()}
      onOpenRollingEnergyBalance={vi.fn()}
      onOpenHeartRateTracker={vi.fn()}
      {...props}
    />
  );

/**
 * The Body Composition snapshot cards must never present a verdict without a
 * measurement. `calculateWeightTrend` reports `weeklyRate: 0` for "no entries"
 * and "genuinely stable" alike, so these specs pin the empty / insufficient /
 * usable states apart from each other.
 */
describe('InsightsScreen body composition empty states', () => {
  it('shows guidance instead of a goal verdict when nothing is logged', () => {
    renderScreen();

    expect(screen.getByText('No weigh-ins yet')).toBeInTheDocument();
    expect(screen.getByText('No body fat readings yet')).toBeInTheDocument();
    expect(
      screen.getByText(/Log your weight to track a 7-day trend/)
    ).toBeInTheDocument();

    // No invented trend, no invented alignment.
    expect(screen.queryByText('On track')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Not losing as expected/)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.0 kg\/wk/)).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.0 %\/wk/)).not.toBeInTheDocument();
    // The profile weight is not a weigh-in and must not be shown as one.
    expect(screen.queryByTestId('weight-insight-headline')).toBeNull();
    expect(screen.queryByText(/^74\s*kg$/)).not.toBeInTheDocument();
  });

  it('asks for one more entry instead of printing a zero rate', () => {
    const today = getTodayDateKey();
    renderScreen({
      weightEntries: [{ date: today, weight: 74 }],
      bodyFatEntries: [{ date: today, bodyFat: 18 }],
    });

    expect(screen.getByTestId('weight-insight-headline')).toHaveTextContent(
      '74kg'
    );
    expect(screen.getByTestId('body-fat-insight-headline')).toHaveTextContent(
      '18%'
    );
    expect(
      screen.getByText('Add one more weigh-in to see your 7-day trend.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Add one more reading to see your 7-day trend.')
    ).toBeInTheDocument();
    expect(screen.queryByText('On track')).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.0 kg\/wk/)).not.toBeInTheDocument();
  });

  it('explains stale entries instead of extrapolating a trend', () => {
    const today = getTodayDateKey();
    renderScreen({
      weightEntries: [
        { date: addDays(today, -30), weight: 80 },
        { date: today, weight: 74 },
      ],
    });

    expect(
      screen.getByText(/Your last two weigh-ins are too far apart/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/kg\/wk/)).not.toBeInTheDocument();
  });

  it('shows the rate and a real alignment chip once the trend is usable', () => {
    const today = getTodayDateKey();
    renderScreen({
      weightEntries: [
        { date: addDays(today, -2), weight: 74 },
        { date: today, weight: 74 },
      ],
    });

    // A real stable rate is a measurement: 0.0 kg/wk is correct here, and a
    // maintenance goal is genuinely on track.
    expect(screen.getByText('0.0 kg/wk')).toBeInTheDocument();
    expect(screen.getByText('On track')).toBeInTheDocument();
    expect(screen.queryByText('On track with goal')).not.toBeInTheDocument();
  });

  it('renders BMI inside Body & Composition without Body Fat or FFMI when tracking is off', () => {
    const onOpenBmiInfo = vi.fn();
    renderScreen({ bodyFatTrackingEnabled: false, onOpenBmiInfo });

    const bodyCompHeading = screen.getByRole('heading', {
      name: 'Body & Composition',
    });
    const weightHeading = screen.getByRole('heading', { name: 'Weight' });
    expect(bodyCompHeading.closest('.bg-surface')).toBe(
      weightHeading.closest('.bg-surface')
    );

    expect(screen.getByText('BMI')).toBeInTheDocument();
    expect(screen.queryByText('FFMI')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Body Fat' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('No body fat readings yet')
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\bBMI\b/i }));
    expect(onOpenBmiInfo).toHaveBeenCalledTimes(1);
  });

  it('groups Weight, Body Fat, and BMI/FFMI into the Body & Composition card', () => {
    const onOpenWeightTracker = vi.fn();
    const onOpenBodyFatTracker = vi.fn();
    const onOpenBmiInfo = vi.fn();
    const onOpenFfmiInfo = vi.fn();
    renderScreen({
      onOpenWeightTracker,
      onOpenBodyFatTracker,
      onOpenBmiInfo,
      onOpenFfmiInfo,
    });

    const bodyCompHeading = screen.getByRole('heading', {
      name: 'Body & Composition',
    });
    const weightHeading = screen.getByRole('heading', { name: 'Weight' });
    const bodyFatHeading = screen.getByRole('heading', { name: 'Body Fat' });
    const split = screen.getByTestId('body-composition-split');

    const bodyCard = bodyCompHeading.closest('.bg-surface');
    expect(bodyCard).not.toBeNull();
    expect(weightHeading.closest('.bg-surface')).toBe(bodyCard);
    expect(bodyFatHeading.closest('.bg-surface')).toBe(bodyCard);
    expect(split.closest('.bg-surface')).toBe(bodyCard);
    expect(bodyCard!.querySelector('.bg-surface-highlight\\/50')).toBeNull();
    expect(
      bodyCard!.querySelectorAll('.border-t.border-border\\/50').length
    ).toBeGreaterThanOrEqual(2);
    expect(split.querySelector('.border-l.border-border\\/50')).not.toBeNull();

    expect(screen.getByText('Tap to open weight tracker')).toBeInTheDocument();
    expect(
      screen.getByText('Tap to open body fat tracker')
    ).toBeInTheDocument();

    fireEvent.click(weightHeading.closest('button')!);
    fireEvent.click(bodyFatHeading.closest('button')!);
    fireEvent.click(screen.getByRole('button', { name: /\bBMI\b/i }));
    fireEvent.click(screen.getByRole('button', { name: /\bFFMI\b/i }));
    expect(onOpenWeightTracker).toHaveBeenCalledTimes(1);
    expect(onOpenBodyFatTracker).toHaveBeenCalledTimes(1);
    expect(onOpenBmiInfo).toHaveBeenCalledTimes(1);
    expect(onOpenFfmiInfo).toHaveBeenCalledTimes(1);
  });

  it('pairs Adaptive Thermogenesis and Rolling Energy Balance in one headerless card with AT stat split and tap footers', () => {
    const onOpenAdaptiveThermogenesis = vi.fn();
    const onOpenRollingEnergyBalance = vi.fn();
    renderScreen({
      onOpenAdaptiveThermogenesis,
      onOpenRollingEnergyBalance,
    });

    const bodyCard = screen
      .getByRole('heading', { name: 'Body & Composition' })
      .closest('.bg-surface');
    const atHeading = screen.getByRole('heading', {
      name: 'Adaptive Thermogenesis',
    });
    const rebHeading = screen.getByRole('heading', {
      name: 'Rolling Energy Balance',
    });

    const energyCard = atHeading.closest('.bg-surface');
    expect(energyCard).not.toBeNull();
    expect(energyCard).not.toBe(bodyCard);
    expect(rebHeading.closest('.bg-surface')).toBe(energyCard);
    expect(energyCard!.firstElementChild!.contains(atHeading)).toBe(true);
    expect(
      energyCard!.querySelector('.border-t.border-border\\/50')
    ).not.toBeNull();

    expect(
      screen.getByText('Tap to view the full breakdown')
    ).toBeInTheDocument();
    expect(screen.getByText('Tap to learn more')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Adaptive Thermogenesis/i })
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Rolling Energy Balance/i })
    );
    expect(onOpenAdaptiveThermogenesis).toHaveBeenCalledTimes(1);
    expect(onOpenRollingEnergyBalance).toHaveBeenCalledTimes(1);
  });

  it('drops the resting heart rate card when heart rate tracking is off', () => {
    const { unmount } = renderScreen();
    expect(screen.getByText('Resting Heart Rate')).toBeInTheDocument();
    unmount();

    renderScreen({
      userData: {
        ...getDefaultEnergyMapData(),
        heartRateTrackingEnabled: false,
      },
    });
    expect(screen.queryByText('Resting Heart Rate')).toBeNull();
  });

  it('explains that crude adaptive thermogenesis has no adjustment on maintenance', () => {
    const today = getTodayDateKey();
    renderScreen({
      selectedGoal: 'maintenance',
      userData: {
        ...getDefaultEnergyMapData(),
        selectedGoal: 'maintenance',
        adaptiveThermogenesisEnabled: true,
        adaptiveThermogenesisSmartMode: false,
        dailySnapshots: {
          [today]: { date: today, goalAtSnapshot: 'maintenance' },
        },
      },
    });

    expect(
      screen.getByText('Staged mode · no adjustment at maintenance')
    ).toBeInTheDocument();
    expect(screen.getByText('None at maintenance')).toBeInTheDocument();
  });

  it('explains that smart adaptive thermogenesis is paused on maintenance', () => {
    renderScreen({
      selectedGoal: 'maintenance',
      userData: {
        ...getDefaultEnergyMapData(),
        selectedGoal: 'maintenance',
        adaptiveThermogenesisEnabled: true,
        adaptiveThermogenesisSmartMode: true,
      },
    });

    expect(
      screen.getByText('Smart mode · paused at maintenance')
    ).toBeInTheDocument();
    expect(screen.getByText('None at maintenance')).toBeInTheDocument();
    expect(screen.queryByText(/0 kg\/wk/)).not.toBeInTheDocument();
  });

  it('renders Adaptive Thermogenesis stats in the unboxed vertically divided layout', () => {
    renderScreen({
      selectedGoal: 'cutting',
      userData: {
        ...getDefaultEnergyMapData(),
        selectedGoal: 'cutting',
        adaptiveThermogenesisEnabled: true,
        adaptiveThermogenesisSmartMode: false,
      },
    });

    const statSplit = screen.getByText('Active stage').closest('.grid-cols-2');
    expect(statSplit).not.toBeNull();
    expect(
      statSplit!.querySelector('.border-l.border-border\\/50')
    ).not.toBeNull();
    expect(statSplit!.querySelector('.bg-surface-highlight\\/50')).toBeNull();
    expect(screen.getByText('Not reached yet')).toBeInTheDocument();
    expect(screen.getByText('Snapshot days')).toBeInTheDocument();
  });

  it('displays deficit negative and surplus positive with signed daily average in Rolling Energy Balance preview', () => {
    const today = getTodayDateKey();
    const { unmount } = renderScreen({
      userData: {
        ...getDefaultEnergyMapData(),
        dailySnapshots: {
          [today]: {
            date: today,
            tdee: 2500,
            intake: 2000,
            deficit: 500,
          },
        },
      },
    });

    expect(screen.getByText('-500 kcal')).toBeInTheDocument();
    expect(screen.getByText('avg -500 kcal/day')).toBeInTheDocument();
    unmount();

    renderScreen({
      userData: {
        ...getDefaultEnergyMapData(),
        dailySnapshots: {
          [today]: {
            date: today,
            tdee: 2500,
            intake: 2800,
            deficit: -300,
          },
        },
      },
    });

    expect(screen.getByText('+300 kcal')).toBeInTheDocument();
    expect(screen.getByText('avg +300 kcal/day')).toBeInTheDocument();
  });
});

describe('InsightsScreen card hints', () => {
  it('moves Weight and Body Fat chevrons beside their own value independently', async () => {
    const today = getTodayDateKey();
    const onOpenWeightTracker = vi.fn();
    const onOpenBodyFatTracker = vi.fn();
    renderScreen({
      weightEntries: [
        { date: addDays(today, -2), weight: 74 },
        { date: today, weight: 74 },
      ],
      bodyFatEntries: [{ date: today, bodyFat: 18 }],
      onOpenWeightTracker,
      onOpenBodyFatTracker,
    });

    const weightCard = screen
      .getByRole('heading', { name: 'Weight' })
      .closest('button');
    const bodyFatCard = screen
      .getByRole('heading', { name: 'Body Fat' })
      .closest('button');

    expect(
      weightCard!.querySelector('[data-card-hint-footer="insightsWeight"]')
    ).toHaveTextContent('Tap to open weight tracker');
    expect(
      bodyFatCard!.querySelector('[data-card-hint-footer="insightsBodyFat"]')
    ).toHaveTextContent('Tap to open body fat tracker');
    expect(
      weightCard!.querySelector('[data-card-hint-anchor="insightsWeight"]')
    ).toBeNull();

    fireEvent.click(within(weightCard!).getByText('Weight'));

    expect(onOpenWeightTracker).toHaveBeenCalledTimes(1);
    expect(onOpenBodyFatTracker).not.toHaveBeenCalled();
    expect(
      useEnergyMapStore.getState().userData.cardHintsSeen.insightsWeight
    ).toBe(true);
    const weightAnchor = weightCard!.querySelector(
      '[data-card-hint-anchor="insightsWeight"]'
    );
    expect(weightAnchor).toBeInTheDocument();
    expect(
      weightAnchor!.parentElement!.querySelector(
        '[data-testid="weight-insight-headline"]'
      )
    ).toHaveTextContent('74kg');
    await waitFor(() =>
      expect(
        weightCard!.querySelector('[data-card-hint-footer="insightsWeight"]')
      ).toBeNull()
    );

    // Body Fat keeps its footer until it is tapped itself.
    expect(
      bodyFatCard!.querySelector('[data-card-hint-footer="insightsBodyFat"]')
    ).toBeInTheDocument();
    expect(
      bodyFatCard!.querySelector('[data-card-hint-anchor="insightsBodyFat"]')
    ).toBeNull();

    fireEvent.click(within(bodyFatCard!).getByText('Body Fat'));

    expect(onOpenBodyFatTracker).toHaveBeenCalledTimes(1);
    const bodyFatAnchor = bodyFatCard!.querySelector(
      '[data-card-hint-anchor="insightsBodyFat"]'
    );
    expect(bodyFatAnchor).toBeInTheDocument();
    expect(
      bodyFatAnchor!.parentElement!.querySelector(
        '[data-testid="body-fat-insight-headline"]'
      )
    ).toHaveTextContent('18%');
    await waitFor(() =>
      expect(
        bodyFatCard!.querySelector('[data-card-hint-footer="insightsBodyFat"]')
      ).toBeNull()
    );
  });

  it('reopens an already-seen card with no footer and its chevron beside the value', () => {
    const today = getTodayDateKey();
    useEnergyMapStore.setState((state) => ({
      userData: {
        ...state.userData,
        cardHintsSeen: { insightsWeight: true },
      },
    }));

    renderScreen({
      weightEntries: [{ date: today, weight: 74 }],
    });

    const weightCard = screen
      .getByRole('heading', { name: 'Weight' })
      .closest('button');
    const bodyFatCard = screen
      .getByRole('heading', { name: 'Body Fat' })
      .closest('button');

    expect(
      weightCard!.querySelector('[data-card-hint-footer="insightsWeight"]')
    ).toBeNull();
    expect(
      weightCard!.querySelector('[data-card-hint-anchor="insightsWeight"]')
    ).toBeInTheDocument();
    expect(
      bodyFatCard!.querySelector('[data-card-hint-footer="insightsBodyFat"]')
    ).toBeInTheDocument();
  });

  it('moves the Resting Heart Rate chevron into the header after the first tap, including the empty state', async () => {
    const onOpenHeartRateTracker = vi.fn();
    renderScreen({ onOpenHeartRateTracker });

    const rhrCard = screen
      .getByRole('heading', { name: 'Resting Heart Rate' })
      .closest('button');
    expect(
      rhrCard!.querySelector('[data-card-hint-footer="insightsRestingHr"]')
    ).toHaveTextContent('Tap to open the tracker');
    expect(
      rhrCard!.querySelector('[data-card-hint-anchor="insightsRestingHr"]')
    ).toBeNull();

    fireEvent.click(
      within(rhrCard!).getByRole('heading', { name: 'Resting Heart Rate' })
    );

    expect(onOpenHeartRateTracker).toHaveBeenCalledTimes(1);
    expect(
      rhrCard!.querySelector('[data-card-hint-anchor="insightsRestingHr"]')
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        rhrCard!.querySelector('[data-card-hint-footer="insightsRestingHr"]')
      ).toBeNull()
    );
  });

  it('moves Adaptive Thermogenesis and Rolling Energy Balance chevrons beside their headline states', async () => {
    const onOpenAdaptiveThermogenesis = vi.fn();
    const onOpenRollingEnergyBalance = vi.fn();
    renderScreen({
      onOpenAdaptiveThermogenesis,
      onOpenRollingEnergyBalance,
    });

    const atCard = screen
      .getByRole('heading', { name: 'Adaptive Thermogenesis' })
      .closest('button');
    const rollingCard = screen
      .getByRole('heading', { name: 'Rolling Energy Balance' })
      .closest('button');

    fireEvent.click(within(atCard!).getByText('Adaptive Thermogenesis'));

    expect(onOpenAdaptiveThermogenesis).toHaveBeenCalledTimes(1);
    const atAnchor = atCard!.querySelector(
      '[data-card-hint-anchor="insightsAdaptiveThermogenesis"]'
    );
    expect(atAnchor).toBeInTheDocument();
    expect(atAnchor!.parentElement).toHaveTextContent('Off');
    await waitFor(() =>
      expect(
        atCard!.querySelector(
          '[data-card-hint-footer="insightsAdaptiveThermogenesis"]'
        )
      ).toBeNull()
    );

    // Rolling Energy Balance is independent and still pending.
    expect(
      rollingCard!.querySelector(
        '[data-card-hint-footer="insightsRollingBalance"]'
      )
    ).toHaveTextContent('Tap to learn more');
    expect(
      rollingCard!.querySelector(
        '[data-card-hint-anchor="insightsRollingBalance"]'
      )
    ).toBeNull();

    fireEvent.click(within(rollingCard!).getByText('Rolling Energy Balance'));

    expect(onOpenRollingEnergyBalance).toHaveBeenCalledTimes(1);
    const rollingAnchor = rollingCard!.querySelector(
      '[data-card-hint-anchor="insightsRollingBalance"]'
    );
    expect(rollingAnchor).toBeInTheDocument();
    expect(rollingAnchor!.parentElement).toHaveTextContent('No data');
    await waitFor(() =>
      expect(
        rollingCard!.querySelector(
          '[data-card-hint-footer="insightsRollingBalance"]'
        )
      ).toBeNull()
    );
  });

  it('anchors the Rolling Energy Balance chevron beside the signed kcal headline when there is data', async () => {
    const today = getTodayDateKey();
    const onOpenRollingEnergyBalance = vi.fn();
    renderScreen({
      userData: {
        ...getDefaultEnergyMapData(),
        dailySnapshots: {
          [today]: {
            date: today,
            tdee: 2500,
            intake: 2800,
            deficit: -300,
          },
        },
      },
      onOpenRollingEnergyBalance,
    });

    const rollingCard = screen
      .getByRole('heading', { name: 'Rolling Energy Balance' })
      .closest('button');
    fireEvent.click(within(rollingCard!).getByText('Rolling Energy Balance'));

    expect(onOpenRollingEnergyBalance).toHaveBeenCalledTimes(1);
    const rollingAnchor = rollingCard!.querySelector(
      '[data-card-hint-anchor="insightsRollingBalance"]'
    );
    expect(rollingAnchor).toBeInTheDocument();
    expect(rollingAnchor!.parentElement).toHaveTextContent('+300 kcal');
  });
});
