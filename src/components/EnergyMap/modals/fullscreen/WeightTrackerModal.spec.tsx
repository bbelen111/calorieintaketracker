import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { WeightTrackerModal } from './WeightTrackerModal';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import { closeTopmostStackedModal } from '../../../../utils/visuals/modalStack';
import type { FakeResizeObserver } from '../../../../tests/types.ts';
import type { WeightEntry } from '../../../../types/measurements.ts';
import type { DateKey } from '../../../../types/primitives.ts';

const ENTRIES = [
  { date: '2026-01-01', weight: 74 },
  { date: '2026-01-02', weight: 74.4 },
] as WeightEntry[];

const renderModal = (props = {}) =>
  render(
    <WeightTrackerModal
      isOpen
      isClosing={false}
      entries={ENTRIES}
      latestWeight={74.4}
      selectedGoal="maintenance"
      onClose={vi.fn()}
      onAddEntry={vi.fn()}
      onEditEntry={vi.fn()}
      {...props}
    />
  );

/** Real chart points (one `<g>` tap target per entry). */
const getChartPoints = (baseElement: HTMLElement) =>
  baseElement.querySelectorAll('svg g.cursor-pointer');

/** Axis label wrappers — the bigger tap target, and the only route to empty days. */
const getSlotLabels = (baseElement: HTMLElement) =>
  baseElement.querySelectorAll('div.absolute.cursor-pointer');

/** The chart carousel — the modal's one horizontally scrollable container. */
const getCarousel = (baseElement: HTMLElement) =>
  baseElement.querySelector('.overflow-x-auto')!;

/**
 * The card's positioned wrapper (ModalShell portals its content to body). Found
 * through the card body rather than a close button — the card has none:
 * dismissal is a tap on the plot.
 */
const CARD_BODY_SELECTOR =
  'button[aria-label="Edit weight entry"], button[aria-label="Add weight entry"]';

const getCardWrapper = (baseElement: HTMLElement) =>
  baseElement
    .querySelector(CARD_BODY_SELECTOR)!
    .closest<HTMLElement>('[aria-hidden]')!;

/**
 * The tracker detail surface is a single card pinned to the top centre of the
 * plot, tied to the tapped slot by a guide line drawn inside the chart. The old
 * floating tooltip (measured onto the point, `fixed` + `z-1200`, dismissed by
 * an outside pointerdown listener) must not come back: it drifted on scroll,
 * escaped the modal z-lanes and rendered outside `ModalShell`.
 */
describe('WeightTrackerModal 30d tap spacing', () => {
  it('keeps adjacent days at least 24px apart (the plot scrolls instead of cramming 30 days on screen)', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();
    await user.click(screen.getByRole('button', { name: '30 Days' }));

    const xs = [...getChartPoints(baseElement)].map((point) =>
      Number(point.querySelector('circle')!.getAttribute('cx'))
    );
    expect(xs).toHaveLength(2);
    expect(xs[1] - xs[0]).toBeGreaterThanOrEqual(24);
    // Hit areas of neighbouring days may touch but must not overlap.
    const hitRadius = Number(
      getChartPoints(baseElement)[0].querySelector('circle')!.getAttribute('r')
    );
    expect(xs[1] - xs[0]).toBeGreaterThanOrEqual(hitRadius * 2);
  });
});

describe('WeightTrackerModal selection card', () => {
  it('mounts one hidden card in a fixed slot and no measured tooltip', () => {
    const { baseElement } = renderModal();

    const card = getCardWrapper(baseElement);
    expect(card).toHaveAttribute('aria-hidden', 'true');

    // No floating tooltip: no node escapes the ModalShell z-lanes...
    expect(baseElement.querySelector('[class*="z-1200"]')).toBeNull();
    // ...and the card is pinned to the plot's top edge by a constant, never
    // measured from the tapped point (and never given a `left`).
    expect(card.style.top).toBe('8px');
    expect(card.style.left).toBe('');
  });

  it('shows the tapped day in the card, tied to it by a vertical guide line', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const points = getChartPoints(baseElement);
    expect(points.length).toBeGreaterThan(0);
    await user.click(points[points.length - 1]);

    const card = screen.getByRole('button', { name: 'Edit weight entry' });
    expect(within(card).getByText('74.4 kg')).toBeInTheDocument();
    expect(within(card).getByText('Tap to edit entry')).toBeInTheDocument();
    expect(getCardWrapper(baseElement)).toHaveAttribute('aria-hidden', 'false');

    const guide = baseElement.querySelector('svg line[stroke-dasharray="3 4"]');
    expect(guide).not.toBeNull();
    expect(guide!.getAttribute('x1')).toBe(guide!.getAttribute('x2'));
  });

  it('commits the edit from the card body', async () => {
    const user = userEvent.setup();
    const onEditEntry = vi.fn();
    const { baseElement } = renderModal({ onEditEntry });

    const points = getChartPoints(baseElement);
    await user.click(points[points.length - 1]);
    await user.click(screen.getByRole('button', { name: 'Edit weight entry' }));

    expect(onEditEntry).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-01-02', weight: 74.4 })
    );
  });

  it('keeps the re-tap-to-edit gesture on the tapped point', async () => {
    const user = userEvent.setup();
    const onEditEntry = vi.fn();
    const { baseElement } = renderModal({ onEditEntry });

    const point = getChartPoints(baseElement)[1];
    await user.click(point);
    expect(onEditEntry).not.toHaveBeenCalled();

    await user.click(point);
    expect(onEditEntry).toHaveBeenCalledTimes(1);
  });

  it('offers the add flow for a day with no entry', async () => {
    const user = userEvent.setup();
    const onAddEntry = vi.fn();
    const { baseElement } = renderModal({ onAddEntry });

    // The 7d timeline pads empty days before the first entry; those slots are
    // selectable through their axis label (there is no data point to tap).
    const labels = getSlotLabels(baseElement);
    expect(labels.length).toBeGreaterThan(ENTRIES.length);
    await user.click(labels[0]);

    const card = screen.getByRole('button', { name: 'Add weight entry' });
    expect(within(card).getByText('No entry')).toBeInTheDocument();

    await user.click(card);
    expect(onAddEntry).toHaveBeenCalledWith(
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)
    );
  });

  it('re-targets instead of dismissing when another point is tapped', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const points = getChartPoints(baseElement);
    await user.click(points[0]);
    expect(
      within(getCardWrapper(baseElement)).getByText(/74(\.0)? kg/)
    ).toBeInTheDocument();

    await user.click(points[1]);

    const card = getCardWrapper(baseElement);
    expect(card).toHaveAttribute('aria-hidden', 'false');
    expect(within(card).getByText('74.4 kg')).toBeInTheDocument();
  });

  it('dismisses when the plot is tapped, keeping the last content mounted', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const points = getChartPoints(baseElement);
    await user.click(points[points.length - 1]);
    expect(getCardWrapper(baseElement)).toHaveAttribute('aria-hidden', 'false');

    // Dismissal is the graph container's own handler — there is no close button.
    expect(
      screen.queryByRole('button', { name: 'Dismiss selection' })
    ).toBeNull();
    await user.click(getCardWrapper(baseElement).parentElement!);

    const card = getCardWrapper(baseElement);
    expect(card).toHaveAttribute('aria-hidden', 'true');
    expect(within(card).getByText('74.4 kg')).toBeInTheDocument();
  });

  it('spans the full graph region, y-axis column included', () => {
    const { baseElement } = renderModal();

    // The card's default inset: an 8px gutter from the screen edges, so the strip
    // never touches them (the axis column is still fully covered — its own right
    // gutter is that same 8px).
    const card = getCardWrapper(baseElement);
    expect(card.className).toContain('inset-x-2');
    expect(card.className).not.toContain('right-14');
  });

  it('adds signed deltas to the selected day', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const points = getChartPoints(baseElement);
    await user.click(points[points.length - 1]);

    const card = screen.getByRole('button', { name: 'Edit weight entry' });
    // Change since the previous weigh-in (74 -> 74.4 the next day)...
    expect(within(card).getByText('vs prev')).toBeInTheDocument();
    expect(within(card).getByText('+0.4 kg')).toBeInTheDocument();
    // ...and how far the reading sits from its own 7-day trend (74.1 kg avg).
    expect(within(card).getByText('vs 7d avg')).toBeInTheDocument();
    expect(within(card).getByText('+0.3 kg')).toBeInTheDocument();
  });

  it('discloses an irregular sampling span in the delta label', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal({
      entries: [
        { date: '2026-01-01', weight: 74 },
        { date: '2026-01-07', weight: 73.4 },
      ],
    });

    const points = getChartPoints(baseElement);
    await user.click(points[points.length - 1]);

    const card = screen.getByRole('button', { name: 'Edit weight entry' });
    // Six days between weigh-ins: the chip says so instead of implying "yesterday".
    expect(within(card).getByText('vs prev (6d)')).toBeInTheDocument();
    expect(within(card).getByText('-0.6 kg')).toBeInTheDocument();
  });

  it('omits the deltas when there is nothing honest to compare', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    // The 7d timeline pads empty days before the first entry; they are selectable
    // through their axis label and carry no reading to compare against.
    const labels = getSlotLabels(baseElement);
    await user.click(labels[0]);

    const card = screen.getByRole('button', { name: 'Add weight entry' });
    expect(within(card).getByText('No entry')).toBeInTheDocument();
    expect(within(card).queryByText('vs prev')).toBeNull();
    expect(within(card).queryByText('vs 7d avg')).toBeNull();
  });

  it('dismisses the card when the plot is panned', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const points = getChartPoints(baseElement);
    await user.click(points[points.length - 1]);
    expect(getCardWrapper(baseElement)).toHaveAttribute('aria-hidden', 'false');

    // A swipe means "let me read the plot", so the card closes — and the retained
    // content keeps it from blanking while it fades out.
    fireEvent.scroll(getCarousel(baseElement));

    const card = getCardWrapper(baseElement);
    expect(card).toHaveAttribute('aria-hidden', 'true');
    expect(within(card).getByText('74.4 kg')).toBeInTheDocument();
  });

  it('does not claim goal alignment before a trend exists', () => {
    renderModal({
      entries: [{ date: '2026-01-01', weight: 74 }],
      latestWeight: 74,
      selectedGoal: 'cutting',
    });

    // A single entry reports `weeklyRate: 0`, which used to read as a real
    // (and wrong) "Not losing as expected" verdict.
    expect(screen.queryByText(/Not losing as expected/)).toBeNull();
    expect(screen.queryByText(/On track/)).toBeNull();
  });

  it('replaces the stats and chart with a guided empty state', async () => {
    const user = userEvent.setup();
    const onAddEntry = vi.fn();
    renderModal({ entries: [], latestWeight: null, onAddEntry });

    expect(screen.getByText('No weigh-ins yet')).toBeInTheDocument();
    expect(
      screen.getByText(/Log your weight to see your 7-day trend/)
    ).toBeInTheDocument();
    // No all-dash stat strip, no "No data yet" chart placeholder, no duplicate
    // Add Entry bar — the empty state owns the action.
    expect(screen.queryByText('Current Weight')).toBeNull();
    expect(screen.queryByText('7-Day Trend')).toBeNull();
    expect(screen.queryByText('Add Entry')).toBeNull();
    expect(screen.queryByText('No weight data yet.')).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Log your first weigh-in' })
    );
    expect(onAddEntry).toHaveBeenCalledTimes(1);
  });

  it('closes only the trend info modal on stacked back or Escape, keeping the tracker open', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal({ onClose });

    await user.click(screen.getByRole('button', { name: 'Weight trend info' }));
    expect(
      await screen.findByRole('heading', { name: 'Weight Trends' })
    ).toBeInTheDocument();

    // Hardware back consumes the topmost info modal without touching the tracker.
    let handled;
    act(() => {
      handled = closeTopmostStackedModal();
    });
    expect(handled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();

    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Weight Trends' })
      ).toBeNull()
    );
    expect(
      screen.getByRole('heading', { name: 'Weight Tracker' })
    ).toBeInTheDocument();

    // Escape also dismisses only the info modal when re-opened.
    await user.click(screen.getByRole('button', { name: 'Weight trend info' }));
    expect(
      await screen.findByRole('heading', { name: 'Weight Trends' })
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Weight Trends' })
      ).toBeNull()
    );

    // Only once the info modal is gone does back reach the tracker itself.
    act(() => {
      handled = closeTopmostStackedModal();
    });
    expect(handled).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('measures the full chart viewport when adding the first entry from 0 while open', () => {
    const observers: (FakeResizeObserver & { disconnected: boolean })[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        declare callback: FakeResizeObserver['callback'];
        declare observed: Element[];
        declare disconnected: boolean;

        constructor(callback: FakeResizeObserver['callback']) {
          this.callback = callback;
          this.observed = [];
          this.disconnected = false;
          observers.push(this);
        }
        observe(node: Element) {
          this.observed.push(node);
        }
        disconnect() {
          this.disconnected = true;
        }
      }
    );
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientWidth',
      'get'
    ).mockReturnValue(390);
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientHeight',
      'get'
    ).mockReturnValue(520);

    try {
      const { baseElement, rerender } = renderModal({
        entries: [],
        latestWeight: null,
      });
      expect(screen.getByText('No weigh-ins yet')).toBeInTheDocument();
      expect(observers).toHaveLength(0);

      // Transition 0 -> 1 while the modal stays open.
      rerender(
        <WeightTrackerModal
          isOpen
          isClosing={false}
          entries={[{ date: '2026-12-01' as DateKey, weight: 74 }]}
          latestWeight={74}
          selectedGoal="maintenance"
          onClose={vi.fn()}
          onAddEntry={vi.fn()}
          onEditEntry={vi.fn()}
        />
      );

      // SVG fills the real viewport (390px wide, 520 - 36 - 24 = 460px tall)
      // rather than remaining stuck on the 300x200 fallback.
      const carousel = getCarousel(baseElement);
      const svg = carousel.querySelector('svg')!;
      expect(Number(svg.getAttribute('width'))).toBe(390);
      expect(Number(svg.getAttribute('height'))).toBe(460);
      expect(observers).toHaveLength(1);
      expect(observers[0].observed).toEqual([carousel]);

      // Subsequent viewport resizes update the chart.
      act(() => {
        observers[0].callback([{ contentRect: { width: 430, height: 600 } }]);
      });
      expect(Number(svg.getAttribute('width'))).toBe(430);
      expect(Number(svg.getAttribute('height'))).toBe(540);

      // Deleting the last entry (1 -> 0) disconnects the old observer; adding
      // another entry (0 -> 1) observes the newly mounted carousel.
      rerender(
        <WeightTrackerModal
          isOpen
          isClosing={false}
          entries={[]}
          latestWeight={null as unknown as undefined}
          selectedGoal="maintenance"
          onClose={vi.fn()}
          onAddEntry={vi.fn()}
          onEditEntry={vi.fn()}
        />
      );
      expect(observers[0].disconnected).toBe(true);

      rerender(
        <WeightTrackerModal
          isOpen
          isClosing={false}
          entries={[{ date: '2026-12-02' as DateKey, weight: 73.8 }]}
          latestWeight={73.8}
          selectedGoal="maintenance"
          onClose={vi.fn()}
          onAddEntry={vi.fn()}
          onEditEntry={vi.fn()}
        />
      );
      expect(observers).toHaveLength(2);
      expect(observers[1].observed).toEqual([getCarousel(baseElement)]);
      const remountedSvg = getCarousel(baseElement).querySelector('svg')!;
      expect(Number(remountedSvg.getAttribute('width'))).toBe(390);
      expect(Number(remountedSvg.getAttribute('height'))).toBe(460);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('shows the active weight unit only on the current y-axis highlight pill', async () => {
    const user = userEvent.setup();
    const initialStore = useEnergyMapStore.getState();

    try {
      const { baseElement, rerender } = renderModal();
      const getYAxisColumn = () => baseElement.querySelector('.rounded-r-lg');
      const getCurrentPill = () =>
        getYAxisColumn()!.querySelector('.text-primary-foreground');

      // Metric default: current pill includes kg; regular ticks stay numeric.
      expect(getCurrentPill()).toHaveTextContent('74.4 kg');
      const regularTicks = [
        ...getYAxisColumn()!.querySelectorAll('.text-right'),
      ];
      expect(regularTicks.length).toBeGreaterThan(0);
      regularTicks.forEach((tick) => {
        expect(tick.textContent).toMatch(/^\d+(\.\d)?$/);
      });

      // Pounds preference switches the pill unit to lb.
      act(() => {
        useEnergyMapStore.setState((state) => ({
          ...state,
          userData: {
            ...state.userData,
            unitPreferences: {
              ...state.userData.unitPreferences,
              bodyWeight: 'lb',
            },
          },
        }));
      });
      rerender(
        <WeightTrackerModal
          isOpen
          isClosing={false}
          entries={ENTRIES}
          latestWeight={74.4}
          selectedGoal="maintenance"
          onClose={vi.fn()}
          onAddEntry={vi.fn()}
          onEditEntry={vi.fn()}
        />
      );
      expect(getCurrentPill()).toHaveTextContent('164 lb');

      // Stone preference appends lb beside the compact stone tick and widens the axis.
      act(() => {
        useEnergyMapStore.setState((state) => ({
          ...state,
          userData: {
            ...state.userData,
            unitPreferences: {
              ...state.userData.unitPreferences,
              bodyWeight: 'st',
            },
          },
        }));
      });
      rerender(
        <WeightTrackerModal
          isOpen
          isClosing={false}
          entries={ENTRIES}
          latestWeight={74.4}
          selectedGoal="maintenance"
          onClose={vi.fn()}
          onAddEntry={vi.fn()}
          onEditEntry={vi.fn()}
        />
      );
      expect(getYAxisColumn()!.className).toContain('w-18');
      expect(getCurrentPill()).toHaveTextContent('11st 10 lb');

      // 12 Months view omits the current highlight pill.
      await user.click(screen.getByRole('button', { name: '12 Months' }));
      expect(getCurrentPill()).toBeNull();
    } finally {
      useEnergyMapStore.setState(initialStore);
    }
  });

  it('keeps 7-day and 30-day trend/rate tiles static without info icons', async () => {
    const user = userEvent.setup();
    renderModal();

    expect(
      screen.queryByRole('button', { name: /trend details|rate details/i })
    ).toBeNull();

    for (const headingText of ['7-Day Trend', '7-Day Rate']) {
      const heading = screen.getByText(headingText);
      expect(heading.querySelector('svg')).toBeNull();
      expect(heading.closest('[role="button"]')).toBeNull();
      await user.click(heading);
    }
    expect(screen.queryByRole('heading', { name: 'Weight Trends' })).toBeNull();

    await user.click(screen.getByRole('button', { name: '30 Days' }));
    expect(
      screen.queryByRole('button', { name: /trend details|rate details/i })
    ).toBeNull();

    for (const headingText of ['30-Day Trend', '30-Day Rate']) {
      const heading = screen.getByText(headingText);
      expect(heading.querySelector('svg')).toBeNull();
      expect(heading.closest('[role="button"]')).toBeNull();
      await user.click(heading);
    }
    expect(screen.queryByRole('heading', { name: 'Weight Trends' })).toBeNull();
  });

  it('renders a segmented header pill when Body Fat switching is enabled and standalone Info otherwise', async () => {
    const user = userEvent.setup();
    const onSwitchToBodyFat = vi.fn();
    const { rerender } = renderModal({
      canSwitchToBodyFat: true,
      onSwitchToBodyFat,
    });

    const group = screen.getByRole('group', { name: 'Weight tracker actions' });
    const switchBtn = within(group).getByRole('button', {
      name: 'Switch to body fat tracker',
    });
    const infoBtn = within(group).getByRole('button', {
      name: 'Weight trend info',
    });
    expect(switchBtn).toHaveClass('rounded-l-xl');
    expect(infoBtn).toHaveClass('rounded-r-xl');

    const switchLabel = within(switchBtn).getByText('Body Fat');
    expect(switchLabel).toHaveClass('inline');
    expect(switchLabel).not.toHaveClass('hidden');

    const infoLabel = within(infoBtn).getByText('Info');
    expect(infoLabel).toHaveClass('hidden', 'md:inline');

    await user.click(switchBtn);
    expect(onSwitchToBodyFat).toHaveBeenCalledTimes(1);

    await user.click(infoBtn);
    expect(
      await screen.findByRole('heading', { name: 'Weight Trends' })
    ).toBeInTheDocument();

    rerender(
      <WeightTrackerModal
        isOpen
        isClosing={false}
        entries={ENTRIES}
        latestWeight={74.4}
        selectedGoal="maintenance"
        canSwitchToBodyFat={false}
        onClose={vi.fn()}
        onAddEntry={vi.fn()}
        onEditEntry={vi.fn()}
      />
    );

    expect(
      screen.queryByRole('group', { name: 'Weight tracker actions' })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Switch to body fat tracker' })
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Weight trend info' })
    ).toHaveClass('rounded-xl');
  });

  it('shows History button with count in action bar and keeps it accessible in 12 Months while hiding it when empty', async () => {
    const user = userEvent.setup();
    const onOpenHistory = vi.fn();
    const { rerender } = renderModal({ onOpenHistory });

    const historyBtn = screen.getByRole('button', {
      name: `History (${ENTRIES.length})`,
    });
    expect(screen.getByText('Add Entry')).toBeInTheDocument();
    await user.click(historyBtn);
    expect(onOpenHistory).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '12 Months' }));
    expect(screen.queryByText('Add Entry')).toBeNull();
    expect(
      screen.getByRole('button', { name: `History (${ENTRIES.length})` })
    ).toBeInTheDocument();

    rerender(
      <WeightTrackerModal
        isOpen
        isClosing={false}
        entries={[]}
        latestWeight={null as unknown as undefined}
        selectedGoal="maintenance"
        onClose={vi.fn()}
        onAddEntry={vi.fn()}
        onEditEntry={vi.fn()}
        onOpenHistory={onOpenHistory}
      />
    );
    expect(screen.queryByRole('button', { name: /History/ })).toBeNull();
  });
});
