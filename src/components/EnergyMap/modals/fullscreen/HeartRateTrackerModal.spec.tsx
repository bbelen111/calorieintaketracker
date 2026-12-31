import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HeartRateTrackerModal } from './HeartRateTrackerModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import type { FakeResizeObserver } from '../../../../tests/types.ts';
import type { DateKey } from '../../../../types/primitives.ts';

const INITIAL_STORE = useEnergyMapStore.getState();

const daysAgo = (count: number) => {
  const date = new Date(`${getTodayDateKey()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - count);
  return date.toISOString().slice(0, 10) as DateKey;
};

const seedReadings = () => {
  useEnergyMapStore.setState(INITIAL_STORE);
  const store = useEnergyMapStore.getState();
  [
    [3, 60],
    [2, 58],
    [1, 57],
    [0, 55],
  ].forEach(([offset, bpm]) =>
    store.setManualRestingHeartRate(daysAgo(offset), bpm)
  );
};

const renderModal = (props = {}) =>
  render(
    <HeartRateTrackerModal
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      onAddReading={vi.fn()}
      onEditReading={vi.fn()}
      onOpenZonesInfo={vi.fn()}
      {...props}
    />
  );

describe('HeartRateTrackerModal', () => {
  beforeEach(() => {
    useEnergyMapStore.setState(INITIAL_STORE);
  });

  it('shows a guided empty state without readings', async () => {
    const user = userEvent.setup();
    const onAddReading = vi.fn();
    renderModal({ onAddReading });

    expect(screen.getByText('No resting heart rate yet')).toBeInTheDocument();
    expect(
      screen.getByText(/Three readings unlock personal heart-rate zones/)
    ).toBeInTheDocument();
    // No all-dash stat strip, window toggle or log bar — the empty state owns
    // the surface and the action.
    expect(screen.queryByText('Resting')).toBeNull();
    expect(screen.queryByText('Latest')).toBeNull();
    expect(screen.queryByText('28-day change')).toBeNull();
    expect(screen.queryByRole('button', { name: '30 days' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Log resting' })).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Log a resting reading' })
    );
    expect(onAddReading).toHaveBeenCalledWith(getTodayDateKey());
  });

  it('offers the import with and without readings', async () => {
    const user = userEvent.setup();
    const onImport = vi.fn();
    const { unmount } = renderModal({ onImport });
    await user.click(
      screen.getByRole('button', { name: 'Import past readings' })
    );
    unmount();

    seedReadings();
    renderModal({ onImport });
    await user.click(
      screen.getByRole('button', { name: 'Import past readings' })
    );
    expect(onImport).toHaveBeenCalledTimes(2);
  });

  it('charts readings, shows personal zones and the 7-day baseline', () => {
    seedReadings();
    const { baseElement } = renderModal();
    // Scoped to the chart: lucide icons elsewhere in the modal draw circles too
    expect(
      baseElement.querySelectorAll(
        'svg[aria-label="Resting heart rate chart"] circle'
      ).length
    ).toBe(4);
    expect(screen.getByText('Your zones')).toBeInTheDocument();
    // 4 readings within two weeks -> heart-rate reserve zones
    expect(screen.getByText(/^Reserve \d+ → \d+ bpm$/)).toBeInTheDocument();
  });

  it('stretches a lone reading into a flat line across the whole plot', () => {
    useEnergyMapStore.setState(INITIAL_STORE);
    useEnergyMapStore.getState().setManualRestingHeartRate(daysAgo(0), 58);
    const { baseElement } = renderModal();
    const svg = baseElement.querySelector(
      'svg[aria-label="Resting heart rate chart"]'
    );
    const width = Number(svg!.getAttribute('width'));
    const linePath = [...svg!.querySelectorAll('path')].find(
      (path) => path.getAttribute('fill') === 'none'
    );
    expect(linePath!.getAttribute('d')).toMatch(
      new RegExp(`^M 0 [\\d.]+ L ${width} [\\d.]+$`)
    );
  });

  it('gives each day room to tap: 30d and 90d plots scroll instead of cramming', async () => {
    const user = userEvent.setup();
    seedReadings();
    const { baseElement } = renderModal();
    const plotWidth = () =>
      Number(
        baseElement
          .querySelector('svg[aria-label="Resting heart rate chart"]')!
          .getAttribute('width')
      );
    // 30 slots x 24px, 90 slots x 20px — both wider than the viewport.
    expect(plotWidth()).toBe(720);
    await user.click(screen.getByRole('button', { name: '90 days' }));
    expect(plotWidth()).toBe(1800);
  });

  it('keeps the zones list collapsed until the row is tapped', async () => {
    const user = userEvent.setup();
    seedReadings();
    renderModal();
    const toggle = screen.getByRole('button', { name: /your zones/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Zone 3')).toBeVisible();
  });

  it('tapping a day opens the card with an uncoloured vs-prev delta; re-tap edits its manual reading', async () => {
    const user = userEvent.setup();
    const onAddReading = vi.fn();
    const onEditReading = vi.fn();
    seedReadings();
    const { baseElement } = renderModal({ onAddReading, onEditReading });

    const hitTargets = baseElement.querySelectorAll(
      'svg[aria-label="Resting heart rate chart"] rect.cursor-pointer'
    );
    const last = hitTargets[hitTargets.length - 1];
    await user.click(last);

    const card = baseElement
      .querySelector('button[aria-label="Selected resting heart rate"]')!
      .closest('[aria-hidden]');
    expect(card).toHaveAttribute('aria-hidden', 'false');
    expect(card).toHaveTextContent('vs prev');
    expect(card).toHaveTextContent('-2 bpm');

    await user.click(last);
    expect(onEditReading).toHaveBeenCalledWith(getTodayDateKey());
    expect(onAddReading).not.toHaveBeenCalled();
  });

  it('switches to months while a day is selected', async () => {
    const user = userEvent.setup();
    seedReadings();
    const { baseElement } = renderModal();
    const hitTargets = baseElement.querySelectorAll(
      'svg[aria-label="Resting heart rate chart"] rect.cursor-pointer'
    );
    await user.click(hitTargets[hitTargets.length - 1]);

    // The card is still there, fading out with the day it showed.
    await user.click(screen.getByRole('button', { name: '12 months' }));
    expect(screen.getByRole('button', { name: '12 months' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('re-tapping a day that only has a watch reading adds a manual one instead', async () => {
    const user = userEvent.setup();
    const onAddReading = vi.fn();
    const onEditReading = vi.fn();
    seedReadings();
    // Today now holds only a watch reading (no manual one to edit)
    useEnergyMapStore
      .getState()
      .setManualRestingHeartRate(getTodayDateKey(), null);
    useEnergyMapStore
      .getState()
      .saveHeartRateEntries([
        { date: getTodayDateKey(), restingHr: 54, restingHrMethod: 'device' },
      ]);
    const { baseElement } = renderModal({ onAddReading, onEditReading });

    const hitTargets = baseElement.querySelectorAll(
      'svg[aria-label="Resting heart rate chart"] rect.cursor-pointer'
    );
    const last = hitTargets[hitTargets.length - 1];
    await user.click(last);
    await user.click(last);
    expect(onAddReading).toHaveBeenCalledWith(getTodayDateKey());
    expect(onEditReading).not.toHaveBeenCalled();
  });

  it('the log-resting bar always adds, even when today already has a manual reading', async () => {
    const user = userEvent.setup();
    const onAddReading = vi.fn();
    const onEditReading = vi.fn();
    seedReadings(); // includes a manual reading for today
    renderModal({ onAddReading, onEditReading });
    await user.click(screen.getByRole('button', { name: 'Log resting' }));
    expect(onAddReading).toHaveBeenCalledWith(getTodayDateKey());
    expect(onEditReading).not.toHaveBeenCalled();
  });

  it('fades the right edge of the chart and appends bpm only to the current y-axis highlight', async () => {
    const user = userEvent.setup();
    seedReadings();
    const { baseElement } = renderModal();

    // Right-edge fade matches the other tracker modals
    const fadeOverlay = baseElement.querySelector(
      '.pointer-events-none.bg-linear-to-l'
    );
    expect(fadeOverlay).toBeInTheDocument();

    // Current y-axis highlight pill includes bpm; regular y-axis ticks do not
    const yAxisColumn = baseElement.querySelector('.rounded-r-lg');
    expect(yAxisColumn).toBeInTheDocument();
    const pill = yAxisColumn!.querySelector('[data-testid=axis-value-tag]');
    expect(pill).toHaveTextContent('55 bpm');

    const regularTicks = [...yAxisColumn!.querySelectorAll('.text-right')];
    expect(regularTicks.length).toBeGreaterThan(0);
    regularTicks.forEach((tick) => {
      expect(tick.textContent).toMatch(/^\d+$/);
    });

    // 12 months view omits the current highlight pill
    await user.click(screen.getByRole('button', { name: '12 months' }));
    expect(
      yAxisColumn!.querySelector('[data-testid=axis-value-tag]')
    ).toBeNull();
  });

  it('measures the full viewport and scrolls to latest when adding the first reading from 0 while open', () => {
    const observers: FakeResizeObserver[] = [];
    let currentWidth = 360;
    let currentHeight = 520;

    vi.stubGlobal(
      'ResizeObserver',
      class {
        declare callback: FakeResizeObserver['callback'];
        declare observed: Element[];

        constructor(callback: FakeResizeObserver['callback']) {
          this.callback = callback;
          this.observed = [];
          observers.push(this);
        }
        observe(node: Element) {
          this.observed.push(node);
        }
        disconnect() {}
      }
    );
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientWidth',
      'get'
    ).mockImplementation(() => currentWidth);
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientHeight',
      'get'
    ).mockImplementation(() => currentHeight);
    vi.spyOn(
      window.HTMLElement.prototype,
      'scrollWidth',
      'get'
    ).mockReturnValue(720);

    try {
      const { baseElement } = renderModal();
      expect(screen.getByText('No resting heart rate yet')).toBeInTheDocument();
      expect(observers).toHaveLength(0);

      // Transition 0 -> 1 while the modal stays open.
      act(() => {
        useEnergyMapStore.getState().setManualRestingHeartRate(daysAgo(0), 58);
      });

      const svg = baseElement.querySelector(
        'svg[aria-label="Resting heart rate chart"]'
      );
      expect(Number(svg!.getAttribute('height'))).toBe(460);
      expect(observers).toHaveLength(1);
      const scroller = baseElement.querySelector('.overflow-x-auto');
      expect(scroller!.scrollLeft).toBe(720 - 360);

      // Resize updates height and keeps the latest reading pinned on the right.
      currentWidth = 400;
      currentHeight = 600;
      act(() => {
        observers[0].callback([{ contentRect: { width: 400, height: 600 } }]);
      });
      expect(Number(svg!.getAttribute('height'))).toBe(540);
      expect(scroller!.scrollLeft).toBe(720 - 400);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('shows History button with count in action bar and keeps it accessible in 12 months while hiding it when empty', async () => {
    const user = userEvent.setup();
    const onOpenHistory = vi.fn();
    const { unmount } = renderModal({ onOpenHistory });
    expect(screen.queryByRole('button', { name: /History/ })).toBeNull();
    unmount();

    seedReadings();
    renderModal({ onOpenHistory });
    const historyBtn = screen.getByRole('button', { name: 'History (4)' });
    expect(
      screen.getByRole('button', { name: 'Log resting' })
    ).toBeInTheDocument();
    await user.click(historyBtn);
    expect(onOpenHistory).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '12 months' }));
    expect(screen.queryByRole('button', { name: 'Log resting' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'History (4)' })
    ).toBeInTheDocument();
  });
});
