import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RestingHeartRateCard } from './RestingHeartRateCard';
import { resetHeartRateSyncState } from '../../../services/heartRateSync';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { getTodayDateKey } from '../../../utils/data/dateKeys';

const INITIAL_STORE = useEnergyMapStore.getState();

const daysAgo = (count: number) => {
  const date = new Date(`${getTodayDateKey()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - count);
  return date.toISOString().slice(0, 10);
};

/**
 * The card follows the Adaptive Thermogenesis / Rolling Balance grammar: blue
 * icon + title + subtitle, the baseline as the headline, two stat tiles and a
 * blue "tap for details" footer. Default profile (age 21): Tanaka max HR 193,
 * Zone 2 = 60-70 % of max = 116-135 bpm.
 */
describe('RestingHeartRateCard', () => {
  beforeEach(() => {
    useEnergyMapStore.setState(INITIAL_STORE);
    resetHeartRateSyncState();
  });

  it('shows the baseline, how today was measured, max HR and Zone 2', () => {
    useEnergyMapStore
      .getState()
      .setManualRestingHeartRate(getTodayDateKey(), 61);
    render(<RestingHeartRateCard onOpen={vi.fn()} />);

    expect(
      screen.getByRole('heading', { name: 'Resting Heart Rate' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('7-day average · today 61 (manual)')
    ).toBeInTheDocument();
    expect(screen.getByText('61')).toBeInTheDocument();
    // The big number is the shared Insights headline (same as the Adaptive
    // Thermogenesis card), with a small muted unit.
    const headline = screen.getByTestId('resting-hr-headline');
    expect(headline).toHaveClass('block', 'text-3xl', 'font-bold');
    expect(headline).toHaveTextContent('61bpm');
    expect(screen.getByText('Max HR')).toBeInTheDocument();
    expect(screen.getByText('193').closest('p')).toHaveTextContent('193 bpm');
    expect(screen.getByText('Zone 2')).toBeInTheDocument();
    expect(screen.getByText('116–135').closest('p')).toHaveTextContent(
      '116–135 bpm'
    );
    const statSplit = screen.getByText('Max HR').closest('.grid-cols-2');
    expect(statSplit).not.toBeNull();
    expect(
      statSplit!.querySelector('.border-l.border-border\\/50')
    ).not.toBeNull();
    expect(statSplit!.querySelector('.bg-surface-highlight\\/50')).toBeNull();
    expect(
      screen.getByText('Trend after 7 readings — tap for details')
    ).toBeInTheDocument();
  });

  it('puts the uncoloured 28-day change in the footer once there are 7 readings', () => {
    const store = useEnergyMapStore.getState();
    // 9 daily readings falling 1 bpm per day (70 -> 62)
    for (let offset = 8; offset >= 0; offset -= 1) {
      store.setManualRestingHeartRate(daysAgo(offset), 62 + offset);
    }
    const { container } = render(<RestingHeartRateCard onOpen={vi.fn()} />);

    const footer = screen.getByText(/over 28 days — tap for details/);
    expect(footer).toHaveTextContent(/^-\d+(\.\d)? bpm over 28 days/);
    // Deltas are never traffic-light coloured
    expect(footer.className).toContain('text-accent-blue/80');
    expect(screen.queryByText(/Trend after 7 readings/)).toBeNull();
    // The mockup has no sparkline: the chart lives in the tracker
    expect(container.querySelector('svg polyline')).toBeNull();
  });

  it('is one tap target that opens the tracker', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    useEnergyMapStore
      .getState()
      .setManualRestingHeartRate(getTodayDateKey(), 58);
    render(<RestingHeartRateCard onOpen={onOpen} />);

    await user.click(screen.getByRole('button'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('opens the tracker from the empty state, with the same footer as the populated card', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<RestingHeartRateCard onOpen={onOpen} />);

    expect(
      screen.getByRole('heading', { name: 'Resting Heart Rate' })
    ).toBeInTheDocument();
    expect(screen.getByText('Not tracked yet')).toBeInTheDocument();
    expect(screen.queryByText('Max HR')).toBeNull();
    expect(screen.queryByText(/log a reading/i)).toBeNull();
    expect(screen.getByText('Tap to open the tracker')).toBeInTheDocument();

    await user.click(screen.getByText('Tap to open the tracker'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('moves its chevron beside the bpm headline after the first tap and removes the footer', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    useEnergyMapStore
      .getState()
      .setManualRestingHeartRate(getTodayDateKey(), 58);
    const { container } = render(<RestingHeartRateCard onOpen={onOpen} />);

    expect(
      container.querySelector('[data-card-hint-footer="insightsRestingHr"]')
    ).toHaveTextContent('Trend after 7 readings — tap for details');
    expect(
      container.querySelector('[data-card-hint-anchor="insightsRestingHr"]')
    ).toBeNull();

    await user.click(screen.getByRole('button'));

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(
      useEnergyMapStore.getState().userData.cardHintsSeen.insightsRestingHr
    ).toBe(true);
    const anchor = container.querySelector(
      '[data-card-hint-anchor="insightsRestingHr"]'
    );
    expect(anchor).toBeInTheDocument();
    expect(
      anchor!.parentElement!.querySelector(
        '[data-testid="resting-hr-headline"]'
      )
    ).toHaveTextContent('58bpm');
    await waitFor(() =>
      expect(
        container.querySelector('[data-card-hint-footer="insightsRestingHr"]')
      ).toBeNull()
    );
  });

  it('moves the empty-state chevron into the header after the first tap', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const { container } = render(<RestingHeartRateCard onOpen={onOpen} />);

    await user.click(screen.getByText('Tap to open the tracker'));

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(
      container.querySelector('[data-card-hint-anchor="insightsRestingHr"]')
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        container.querySelector('[data-card-hint-footer="insightsRestingHr"]')
      ).toBeNull()
    );
  });
});
