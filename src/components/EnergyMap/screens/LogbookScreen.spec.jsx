import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LogbookScreen } from './LogbookScreen';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { getDefaultEnergyMapData } from '../../../utils/data/storage';
import { getTodayDateKey } from '../../../utils/data/dateKeys';
import { formatDateLabel } from '../../../utils/measurements/weight';

const addDays = (dateKey, days) => {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

// A logged day on a Moderate Cut (target +300 deficit).
const makeSnapshot = (date, deficit, overrides = {}) => ({
  date,
  tdee: 2500,
  intake: 2500 - deficit,
  deficit,
  bmr: 1650,
  stepCalories: 400,
  trainingBurn: 450,
  goalAtSnapshot: 'cutting',
  goalTarget: 300,
  ...overrides,
});

const seed = (dailySnapshots, userDataOverrides = {}) =>
  act(() => {
    useEnergyMapStore.setState({
      selectedGoal: 'cutting',
      goalDailyBalanceTarget: 300,
      userData: {
        ...getDefaultEnergyMapData(),
        selectedGoal: 'cutting',
        dailySnapshots,
        ...userDataOverrides,
      },
    });
  });

const renderScreen = (props = {}) =>
  render(
    <LogbookScreen
      phases={[]}
      weightEntries={[]}
      nutritionData={{}}
      onCreatePhase={vi.fn()}
      onPhaseClick={vi.fn()}
      onOpenDayLedger={vi.fn()}
      onOpenDayDetail={vi.fn()}
      {...props}
    />
  );

const yesterdayKey = () => addDays(getTodayDateKey(), -1);

describe('LogbookScreen Daily Ledger card', () => {
  afterEach(() =>
    act(() => {
      useEnergyMapStore.setState({
        selectedGoal: 'maintenance',
        goalDailyBalanceTarget: 0,
        userData: { ...getDefaultEnergyMapData(), dailySnapshots: {} },
      });
    })
  );

  it('invites the first entry when nothing is logged', () => {
    seed({});
    renderScreen();

    expect(screen.getByText('Daily Ledger')).toBeInTheDocument();
    expect(screen.getByText('No days yet')).toBeInTheDocument();
    expect(screen.queryByTestId('day-ledger-strip')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New Phase' })).toHaveClass(
      'rounded-xl',
      'px-3.5',
      'py-2.5',
      'shrink-0'
    );
  });

  it('explains the empty ledger in the subtitle', () => {
    seed({});
    renderScreen();

    expect(
      screen.getByText('Browse your day-by-day energy history')
    ).toBeInTheDocument();
  });

  it('anchors the headline with the first day logged', () => {
    const y = yesterdayKey();
    const first = addDays(y, -9);
    seed({
      [first]: makeSnapshot(first, 300),
      [y]: makeSnapshot(y, 300),
    });
    renderScreen();

    const expected = new Date(`${first}T00:00:00Z`).toLocaleDateString(
      'en-US',
      { month: 'short', day: 'numeric', timeZone: 'UTC' }
    );
    expect(screen.getByText(`Tracking since ${expected}`)).toBeInTheDocument();
  });

  it('stacks the unit beside the count and reads singular for one day', () => {
    const y = yesterdayKey();
    seed({ [y]: makeSnapshot(y, 300) });
    renderScreen();

    const headline = screen.getByTestId('day-ledger-headline');
    expect(headline).toHaveTextContent(/^1\s*day\s*logged$/);
    // Two separate lines, not one run-on "days logged" string.
    expect(within(headline).getByText('day')).toBeInTheDocument();
    expect(within(headline).getByText('logged')).toBeInTheDocument();
  });

  it('previews the strip, the 7/14-day average balance split, and the docked Yesterday section', () => {
    const y = yesterdayKey();
    seed({
      [y]: makeSnapshot(y, 340), // +40 vs target: on target
      [addDays(y, -1)]: makeSnapshot(addDays(y, -1), 290),
      [addDays(y, -2)]: makeSnapshot(addDays(y, -2), 310),
    });
    renderScreen();

    expect(screen.getByTestId('day-ledger-headline')).toHaveTextContent(
      /^3\s*days\s*logged$/
    );
    const strip = screen.getByTestId('day-ledger-strip');
    expect(strip).toHaveAttribute('aria-label', '3 of 14 recent days logged');
    // Matches the Home goal card's flat day bars (same height and equal blocks).
    expect(strip).toHaveClass('h-2.5', 'gap-1.5');
    expect(strip.querySelectorAll('[data-on-target]')[0]).toHaveStyle({
      height: '100%',
    });
    const breakdown = screen.getByTestId('day-ledger-balance-breakdown');
    expect(breakdown).toHaveTextContent('3 deficit');
    expect(breakdown).not.toHaveTextContent('surplus');
    expect(breakdown).not.toHaveTextContent('maint');
    const balanceStreak = screen.getByTestId('day-ledger-balance-streak');
    expect(balanceStreak).toHaveTextContent('3-day deficit');
    expect(balanceStreak).toHaveClass('text-accent-red');

    // Average balance split: symmetric 7-day / 14-day CardStatMetric columns.
    expect(screen.getByText('7-day avg balance')).toBeInTheDocument();
    expect(screen.getByText('14-day avg balance')).toBeInTheDocument();
    expect(screen.getAllByText('-313')).toHaveLength(2);

    const statSplit = screen
      .getByText('7-day avg balance')
      .closest('.grid-cols-2');
    expect(statSplit).not.toBeNull();
    expect(statSplit).toHaveClass('mt-3');
    expect(statSplit).not.toHaveClass('border-t');
    expect(
      statSplit.querySelector('.border-l.border-border\\/50')
    ).not.toBeNull();
    expect(statSplit.querySelector('.bg-surface-highlight\\/50')).toBeNull();

    // Docked Yesterday button: short date, On target verdict, burn bar, TDEE/Eaten/Balance.
    const expectedShortDate = formatDateLabel(y, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
    const yesterdayBtn = screen.getByRole('button', { name: /^Yesterday,/ });
    expect(within(yesterdayBtn).getByText('Yesterday')).toBeInTheDocument();
    expect(
      within(yesterdayBtn).getByText(new RegExp(expectedShortDate))
    ).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('On target')).toBeInTheDocument();
    expect(
      within(yesterdayBtn).getByTestId('day-ledger-yesterday-burn-bar')
    ).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('2,500')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('TDEE')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('2,160')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('Eaten')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('-340')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('Deficit')).toBeInTheDocument();
    expect(within(yesterdayBtn).queryByText(/target -300/)).toBeNull();
  });

  it('flags a day that missed its target in Yesterday while keeping its balance bar at full opacity', () => {
    const y = yesterdayKey();
    seed({ [y]: makeSnapshot(y, 700) }); // +400 vs target -> -400 display deviation
    renderScreen();

    expect(screen.getByText('-400 vs target')).toBeInTheDocument();
    expect(
      screen.queryByTestId('day-ledger-balance-streak')
    ).not.toBeInTheDocument();
    const bars = screen
      .getByTestId('day-ledger-strip')
      .querySelectorAll('[data-balance-kind]');
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveAttribute('data-balance-kind', 'deficit');
    expect(bars[0]).toHaveAttribute('data-on-target', 'false');
    expect(bars[0]).toHaveClass('bg-accent-red');
    expect(bars[0]).not.toHaveClass('opacity-50');
  });

  it('shows non-zero mixed balance counts and a surplus run pill', () => {
    const y = yesterdayKey();
    seed({
      [y]: makeSnapshot(y, -200), // surplus
      [addDays(y, -1)]: makeSnapshot(addDays(y, -1), -150), // surplus
      [addDays(y, -2)]: makeSnapshot(addDays(y, -2), 0), // maintenance
      [addDays(y, -3)]: makeSnapshot(addDays(y, -3), 350), // deficit
    });
    renderScreen();

    const breakdown = screen.getByTestId('day-ledger-balance-breakdown');
    expect(breakdown).toHaveTextContent('1 deficit');
    expect(breakdown).toHaveTextContent('2 surplus');
    expect(breakdown).toHaveTextContent('1 maint');
    const balanceStreak = screen.getByTestId('day-ledger-balance-streak');
    expect(balanceStreak).toHaveTextContent('2-day surplus');
    expect(balanceStreak).toHaveClass('text-accent-green');
  });

  it('shows positive balances and deviations for surplus days', () => {
    const y = yesterdayKey();
    seed({ [y]: makeSnapshot(y, -150) }); // 150 surplus vs 300 cut target -> +450 display deviation
    renderScreen();

    const yesterdayBtn = screen.getByRole('button', { name: /^Yesterday,/ });
    expect(within(yesterdayBtn).getByText('+150')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('Surplus')).toBeInTheDocument();
    expect(
      within(yesterdayBtn).getByText('+450 vs target')
    ).toBeInTheDocument();
    expect(within(yesterdayBtn).queryByText(/target -300/)).toBeNull();
  });

  it('judges days against the on-target range from Settings', () => {
    const y = yesterdayKey();
    // +100 vs target (-100 display): on target at +/-100 or wider, off at +/-50.
    seed({ [y]: makeSnapshot(y, 400) }, { onTargetToleranceKcal: 50 });
    const { unmount } = renderScreen();
    expect(screen.getByText('-100 vs target')).toBeInTheDocument();
    unmount();

    seed({ [y]: makeSnapshot(y, 400) }, { onTargetToleranceKcal: 100 });
    renderScreen();
    expect(screen.getByText('On target')).toBeInTheDocument();
  });

  it('does not count a launch-seeded day with nothing eaten and hides the Yesterday footer', () => {
    const y = yesterdayKey();
    seed({
      [y]: makeSnapshot(y, 2500, { intake: 0 }),
    });
    renderScreen();

    expect(screen.getByText('No days yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Yesterday,/ })).toBeNull();
    expect(screen.queryByTestId('day-ledger-yesterday-missing')).toBeNull();
  });

  it('opens the calendar from top overview and opens DayLedgerModal directly from Yesterday footer', () => {
    const y = yesterdayKey();
    seed({ [y]: makeSnapshot(y, 300) });
    const onOpenDayLedger = vi.fn();
    const onOpenDayDetail = vi.fn();
    renderScreen({ onOpenDayLedger, onOpenDayDetail });

    fireEvent.click(screen.getByRole('button', { name: /^Daily Ledger,/ }));
    expect(onOpenDayLedger).toHaveBeenCalledTimes(1);
    expect(onOpenDayDetail).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Yesterday,/ }));
    expect(onOpenDayDetail).toHaveBeenCalledTimes(1);
    expect(onOpenDayDetail).toHaveBeenCalledWith(y);
    expect(onOpenDayLedger).toHaveBeenCalledTimes(1);
  });

  it('shows Yesterday finalized TDEE and No food logged for an existing user when yesterday has intake: 0', () => {
    const y = yesterdayKey();
    const prev = addDays(y, -1);
    seed({
      [prev]: makeSnapshot(prev, 300),
      [y]: makeSnapshot(y, 2420, { tdee: 2420, intake: 0 }),
    });
    const onOpenDayDetail = vi.fn();
    renderScreen({ onOpenDayDetail });

    const yesterdayBtn = screen.getByRole('button', { name: /^Yesterday,/ });
    expect(
      within(yesterdayBtn).getByText('No food logged')
    ).toBeInTheDocument();
    expect(
      within(yesterdayBtn).getByTestId('day-ledger-yesterday-burn-bar')
    ).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('2,420')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('TDEE')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('Eaten')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('Balance')).toBeInTheDocument();
    expect(within(yesterdayBtn).getAllByText('—')).toHaveLength(2);
    expect(within(yesterdayBtn).queryByText('-2,420')).toBeNull();

    fireEvent.click(yesterdayBtn);
    expect(onOpenDayDetail).toHaveBeenCalledWith(y);
  });

  it('renders a non-interactive No snapshot recorded row when yesterday has no snapshot for an existing user', () => {
    const y = yesterdayKey();
    seed({
      [addDays(y, -2)]: makeSnapshot(addDays(y, -2), 300),
    });
    renderScreen();

    const missingRow = screen.getByTestId('day-ledger-yesterday-missing');
    expect(
      within(missingRow).getByText('No snapshot recorded')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Yesterday,/ })).toBeNull();
    expect(within(missingRow).queryByText(/0 kcal/)).toBeNull();
  });

  it('formats 7/14-day averages and docked Yesterday metrics in kJ mode', () => {
    const y = yesterdayKey();
    seed(
      {
        [y]: makeSnapshot(y, 700, { tdee: 2500, intake: 1800 }),
      },
      { unitPreferences: { energy: 'kJ' } }
    );
    renderScreen();

    expect(screen.getAllByText('-2,929')).toHaveLength(3); // 7d avg, 14d avg, Yesterday
    const yesterdayBtn = screen.getByRole('button', { name: /^Yesterday,/ });
    expect(within(yesterdayBtn).getByText('10,460')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('7,531')).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('-2,929')).toBeInTheDocument();
    expect(
      within(yesterdayBtn).getByText('-1,674 vs target')
    ).toBeInTheDocument();
    expect(within(yesterdayBtn).getByText('Deficit')).toBeInTheDocument();
    expect(
      within(yesterdayBtn).getAllByText('kJ').length
    ).toBeGreaterThanOrEqual(2);
  });

  it('keeps the persistent Logbook header, swaps New Phase for Back, and animates forward/back on detail drill', () => {
    seed({});
    const onBack = vi.fn();
    const { container, rerender } = render(
      <LogbookScreen
        phases={[]}
        weightEntries={[]}
        nutritionData={{}}
        onBack={onBack}
        onCreatePhase={vi.fn()}
        onPhaseClick={vi.fn()}
        onOpenDayLedger={vi.fn()}
      />
    );

    expect(
      screen.getByRole('heading', { name: 'Logbook', level: 1 })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'New Phase' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Back to Logbook' })
    ).toBeNull();

    let drillWrapper = container.querySelector('[data-drill-direction]');
    expect(drillWrapper).toHaveAttribute('data-drill-direction', 'none');
    expect(drillWrapper).not.toHaveClass('tab-drill-forward');
    expect(drillWrapper).not.toHaveClass('tab-drill-back');

    let headerAction = container.querySelector(
      '[data-header-action-direction]'
    );
    expect(headerAction).toHaveAttribute(
      'data-header-action-direction',
      'none'
    );
    expect(headerAction).not.toHaveClass('tab-header-action-forward');
    expect(headerAction).not.toHaveClass('tab-header-action-back');

    rerender(
      <LogbookScreen
        phases={[]}
        weightEntries={[]}
        nutritionData={{}}
        activePhaseId="phase-1"
        detailContent={<div>Mock Phase Detail</div>}
        onBack={onBack}
        onCreatePhase={vi.fn()}
        onPhaseClick={vi.fn()}
        onOpenDayLedger={vi.fn()}
      />
    );

    expect(
      screen.getByRole('heading', { name: 'Logbook', level: 1 })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Phase' })).toBeNull();
    expect(screen.getByText('Mock Phase Detail')).toBeInTheDocument();

    drillWrapper = container.querySelector('[data-drill-direction]');
    expect(drillWrapper).toHaveAttribute('data-drill-direction', 'forward');
    expect(drillWrapper).toHaveClass('tab-drill-forward');

    headerAction = container.querySelector('[data-header-action-direction]');
    expect(headerAction).toHaveAttribute(
      'data-header-action-direction',
      'forward'
    );
    expect(headerAction).toHaveClass('tab-header-action-forward');

    const backButton = screen.getByRole('button', { name: 'Back to Logbook' });
    expect(backButton).toHaveClass(
      'rounded-xl',
      'px-3.5',
      'py-2.5',
      'shrink-0'
    );
    fireEvent.click(backButton);
    expect(onBack).toHaveBeenCalledTimes(1);

    rerender(
      <LogbookScreen
        phases={[]}
        weightEntries={[]}
        nutritionData={{}}
        activePhaseId={null}
        detailContent={null}
        onBack={onBack}
        onCreatePhase={vi.fn()}
        onPhaseClick={vi.fn()}
        onOpenDayLedger={vi.fn()}
      />
    );

    drillWrapper = container.querySelector('[data-drill-direction]');
    expect(drillWrapper).toHaveAttribute('data-drill-direction', 'back');
    expect(drillWrapper).toHaveClass('tab-drill-back');

    headerAction = container.querySelector('[data-header-action-direction]');
    expect(headerAction).toHaveAttribute(
      'data-header-action-direction',
      'back'
    );
    expect(headerAction).toHaveClass('tab-header-action-back');
    expect(
      screen.getByRole('button', { name: 'New Phase' })
    ).toBeInTheDocument();
  });

  it('shows Custom TDEE Modifier badge and amber bar segment on Yesterday card when recorded', () => {
    const y = yesterdayKey();
    seed({
      [y]: makeSnapshot(y, 500, {
        baselineTdee: 2750,
        tdee: 2750,
        customTdeeModifierPercent: 10,
        customTdeeModifierCalories: 250,
      }),
    });

    render(
      <LogbookScreen
        phases={[]}
        weightEntries={[]}
        nutritionData={{}}
        onCreatePhase={vi.fn()}
        onPhaseClick={vi.fn()}
        onOpenDayLedger={vi.fn()}
        onOpenDayDetail={vi.fn()}
      />
    );

    const yesterdayBtn = screen.getByRole('button', { name: /^Yesterday,/ });
    expect(within(yesterdayBtn).getByText('(+10%)')).toBeInTheDocument();
    const burnBar = screen.getByTestId('day-ledger-yesterday-burn-bar');
    expect(burnBar.querySelector('.bg-accent-amber')).toBeInTheDocument();
  });

  it('moves the Daily Ledger chevron beside the days-logged headline after the first tap and collapses the hint', async () => {
    const y = yesterdayKey();
    seed({ [y]: makeSnapshot(y, 300) });
    const onOpenDayLedger = vi.fn();
    renderScreen({ onOpenDayLedger });

    const ledgerCard = screen.getByRole('button', {
      name: /^Daily Ledger, 1 day logged\. Open/,
    });
    expect(
      ledgerCard.querySelector('[data-card-hint-footer="logbookDailyLedger"]')
    ).toHaveTextContent('Tap to browse every day');
    expect(
      ledgerCard.querySelector('[data-card-hint-anchor="logbookDailyLedger"]')
    ).toBeNull();

    fireEvent.click(ledgerCard);

    expect(onOpenDayLedger).toHaveBeenCalledTimes(1);
    expect(
      useEnergyMapStore.getState().userData.cardHintsSeen.logbookDailyLedger
    ).toBe(true);
    const anchor = ledgerCard.querySelector(
      '[data-card-hint-anchor="logbookDailyLedger"]'
    );
    expect(anchor).toBeInTheDocument();
    expect(
      anchor.parentElement.querySelector('[data-testid="day-ledger-headline"]')
    ).toHaveTextContent(/^1\s*day\s*logged$/);
    await waitFor(() =>
      expect(
        ledgerCard.querySelector('[data-card-hint-footer="logbookDailyLedger"]')
      ).toBeNull()
    );
  });

  it('anchors the Daily Ledger chevron beside the No days yet state after the first tap', async () => {
    seed({});
    const onOpenDayLedger = vi.fn();
    renderScreen({ onOpenDayLedger });

    const ledgerCard = screen.getByRole('button', {
      name: 'Daily Ledger. Open',
    });
    expect(
      ledgerCard.querySelector('[data-card-hint-footer="logbookDailyLedger"]')
    ).toHaveTextContent('Tap to open the ledger');

    fireEvent.click(ledgerCard);

    expect(onOpenDayLedger).toHaveBeenCalledTimes(1);
    const anchor = ledgerCard.querySelector(
      '[data-card-hint-anchor="logbookDailyLedger"]'
    );
    expect(anchor).toBeInTheDocument();
    expect(anchor.parentElement).toHaveTextContent('No days yet');
    await waitFor(() =>
      expect(
        ledgerCard.querySelector('[data-card-hint-footer="logbookDailyLedger"]')
      ).toBeNull()
    );
  });
});
