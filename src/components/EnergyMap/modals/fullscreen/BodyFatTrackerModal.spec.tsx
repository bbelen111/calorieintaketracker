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

import { BodyFatTrackerModal } from './BodyFatTrackerModal';
import { closeTopmostStackedModal } from '../../../../utils/visuals/modalStack';
import type { FakeResizeObserver } from '../../../../tests/types.ts';
import type { BodyFatEntry } from '../../../../types/measurements.ts';
import type { DateKey } from '../../../../types/primitives.ts';

const ENTRIES: BodyFatEntry[] = [
  { date: '2026-01-01' as DateKey, bodyFat: 18 },
  { date: '2026-01-02' as DateKey, bodyFat: 17.6 },
];

const renderModal = (props = {}) =>
  render(
    <BodyFatTrackerModal
      isOpen
      isClosing={false}
      entries={ENTRIES}
      latestBodyFat={17.6}
      selectedGoal="maintenance"
      onClose={vi.fn()}
      onAddEntry={vi.fn()}
      onEditEntry={vi.fn()}
      {...props}
    />
  );

/**
 * The card's positioned wrapper — found through the card body, since the card
 * has no close button (dismissal is a tap on the plot).
 */
const CARD_BODY_SELECTOR =
  'button[aria-label="Edit body fat entry"], button[aria-label="Add body fat entry"]';

const getCardWrapper = (baseElement: HTMLElement) =>
  baseElement
    .querySelector(CARD_BODY_SELECTOR)!
    .closest<HTMLElement>('[aria-hidden]')!;

/** The chart carousel — the modal's one horizontally scrollable container. */
const getCarousel = (baseElement: HTMLElement) =>
  baseElement.querySelector('.overflow-x-auto')!;

/**
 * Same selection-card contract as `WeightTrackerModal` (see that spec for the
 * full round trip): the shared card is always mounted in a fixed slot inside the
 * graph container, no measured `z-1200` tooltip exists, and the plot's own
 * handler dismisses it.
 */
describe('BodyFatTrackerModal selection card', () => {
  it('mounts the shared card and no measured tooltip', () => {
    const { baseElement } = renderModal();

    const wrapper = getCardWrapper(baseElement);
    expect(wrapper).toHaveAttribute('aria-hidden', 'true');
    // Constant plot-top, never measured geometry.
    expect(wrapper.style.top).toBe('8px');
    expect(wrapper.style.left).toBe('');
    expect(baseElement.querySelector('[class*="z-1200"]')).toBeNull();
  });

  it('shows the tapped day and ties it to the card with a guide line', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const points = baseElement.querySelectorAll('svg g.cursor-pointer');
    expect(points.length).toBeGreaterThan(0);
    await user.click(points[points.length - 1]);

    const card = screen.getByRole('button', { name: 'Edit body fat entry' });
    expect(within(card).getByText('17.6%')).toBeInTheDocument();

    const guide = baseElement.querySelector('svg line[stroke-dasharray="3 4"]');
    expect(guide).not.toBeNull();
    expect(guide!.getAttribute('x1')).toBe(guide!.getAttribute('x2'));
  });

  it('dismisses when the plot is tapped', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const points = baseElement.querySelectorAll('svg g.cursor-pointer');
    await user.click(points[points.length - 1]);
    expect(getCardWrapper(baseElement)).toHaveAttribute('aria-hidden', 'false');

    await user.click(getCardWrapper(baseElement).parentElement!);

    const card = getCardWrapper(baseElement);
    expect(card).toHaveAttribute('aria-hidden', 'true');
    expect(within(card).getByText('17.6%')).toBeInTheDocument();
  });

  it('keeps an 8px gutter from the screen edges, y-axis still covered', () => {
    const { baseElement } = renderModal();

    const card = getCardWrapper(baseElement);
    expect(card.className).toContain('inset-x-2');
    expect(card.className).not.toContain('right-14');
  });

  it('adds signed deltas to the selected day', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const points = baseElement.querySelectorAll('svg g.cursor-pointer');
    await user.click(points[points.length - 1]);

    const card = screen.getByRole('button', { name: 'Edit body fat entry' });
    // Change since the previous measurement (18 -> 17.6 the next day)...
    expect(within(card).getByText('vs prev')).toBeInTheDocument();
    expect(within(card).getByText('-0.4%')).toBeInTheDocument();
    // ...and how far the reading sits from its own 7-day trend (17.9% avg).
    expect(within(card).getByText('vs 7d avg')).toBeInTheDocument();
    expect(within(card).getByText('-0.3%')).toBeInTheDocument();
  });

  it('omits the deltas when there is nothing honest to compare', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    // The 7d timeline pads empty days before the first entry; they are selectable
    // through their axis label and carry no reading to compare against.
    const labels = baseElement.querySelectorAll('div.absolute.cursor-pointer');
    await user.click(labels[0]);

    const card = screen.getByRole('button', { name: 'Add body fat entry' });
    expect(within(card).getByText('No entry')).toBeInTheDocument();
    expect(within(card).queryByText('vs prev')).toBeNull();
    expect(within(card).queryByText('vs 7d avg')).toBeNull();
  });

  it('dismisses the card when the plot is panned', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const points = baseElement.querySelectorAll('svg g.cursor-pointer');
    await user.click(points[points.length - 1]);
    expect(getCardWrapper(baseElement)).toHaveAttribute('aria-hidden', 'false');

    fireEvent.scroll(getCarousel(baseElement));

    const card = getCardWrapper(baseElement);
    expect(card).toHaveAttribute('aria-hidden', 'true');
    expect(within(card).getByText('17.6%')).toBeInTheDocument();
  });

  it('does not claim goal alignment before a trend exists', () => {
    renderModal({
      entries: [{ date: '2026-01-01', bodyFat: 18 }],
      latestBodyFat: 18,
      selectedGoal: 'cutting',
    });

    expect(screen.queryByText(/Not reducing as expected/)).toBeNull();
    expect(screen.queryByText(/On track/)).toBeNull();
  });

  it('replaces the stats and chart with a guided empty state', async () => {
    const user = userEvent.setup();
    const onAddEntry = vi.fn();
    renderModal({ entries: [], latestBodyFat: null, onAddEntry });

    expect(screen.getByText('No body fat readings yet')).toBeInTheDocument();
    expect(
      screen.getByText(/Log your body fat percentage to see your 7-day trend/)
    ).toBeInTheDocument();
    expect(screen.queryByText('Current Body Fat')).toBeNull();
    expect(screen.queryByText('7-Day Trend')).toBeNull();
    expect(screen.queryByText('Add Entry')).toBeNull();
    expect(screen.queryByText('No body fat data yet.')).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Log your first reading' })
    );
    expect(onAddEntry).toHaveBeenCalledTimes(1);
  });

  it('closes only the trend info modal on stacked back or Escape, keeping the tracker open', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal({ onClose });

    await user.click(
      screen.getByRole('button', { name: 'Body fat trend info' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Body Fat Trends' })
    ).toBeInTheDocument();

    let handled;
    act(() => {
      handled = closeTopmostStackedModal();
    });
    expect(handled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();

    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Body Fat Trends' })
      ).toBeNull()
    );
    expect(
      screen.getByRole('heading', { name: 'Body Fat Tracker' })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Body fat trend info' })
    );
    expect(
      await screen.findByRole('heading', { name: 'Body Fat Trends' })
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Body Fat Trends' })
      ).toBeNull()
    );

    act(() => {
      handled = closeTopmostStackedModal();
    });
    expect(handled).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('measures the full chart viewport when adding the first entry from 0 while open', () => {
    const observers: FakeResizeObserver[] = [];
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
    ).mockReturnValue(380);
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientHeight',
      'get'
    ).mockReturnValue(500);

    try {
      const { baseElement, rerender } = renderModal({
        entries: [],
        latestBodyFat: null,
      });
      expect(screen.getByText('No body fat readings yet')).toBeInTheDocument();
      expect(observers).toHaveLength(0);

      rerender(
        <BodyFatTrackerModal
          isOpen
          isClosing={false}
          entries={[{ date: '2026-12-01' as DateKey, bodyFat: 18 }]}
          latestBodyFat={18}
          selectedGoal="maintenance"
          onClose={vi.fn()}
          onAddEntry={vi.fn()}
          onEditEntry={vi.fn()}
        />
      );

      const carousel = getCarousel(baseElement);
      const svg = carousel.querySelector('svg')!;
      expect(Number(svg.getAttribute('width'))).toBe(380);
      expect(Number(svg.getAttribute('height'))).toBe(440);
      expect(observers).toHaveLength(1);
      expect(observers[0].observed).toEqual([carousel]);

      act(() => {
        observers[0].callback([{ contentRect: { width: 420, height: 580 } }]);
      });
      expect(Number(svg.getAttribute('width'))).toBe(420);
      expect(Number(svg.getAttribute('height'))).toBe(520);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('appends % only to the current y-axis highlight pill and hides it in 12 Months', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const yAxisColumn = baseElement.querySelector('.rounded-r-lg');
    expect(yAxisColumn).toBeInTheDocument();
    const pill = yAxisColumn!.querySelector('.text-primary-foreground');
    expect(pill).toHaveTextContent('17.6%');

    const regularTicks = [...yAxisColumn!.querySelectorAll('.text-right')];
    expect(regularTicks.length).toBeGreaterThan(0);
    regularTicks.forEach((tick) => {
      expect(tick.textContent).toMatch(/^\d+(\.\d)?$/);
    });

    await user.click(screen.getByRole('button', { name: '12 Months' }));
    expect(yAxisColumn!.querySelector('.text-primary-foreground')).toBeNull();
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
    expect(
      screen.queryByRole('heading', { name: 'Body Fat Trends' })
    ).toBeNull();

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
    expect(
      screen.queryByRole('heading', { name: 'Body Fat Trends' })
    ).toBeNull();
  });

  it('renders a segmented header pill with Weight text visible and Body fat trend info button', async () => {
    const user = userEvent.setup();
    const onSwitchToWeight = vi.fn();
    renderModal({ onSwitchToWeight });

    const group = screen.getByRole('group', {
      name: 'Body fat tracker actions',
    });
    const switchBtn = within(group).getByRole('button', {
      name: 'Switch to weight tracker',
    });
    const infoBtn = within(group).getByRole('button', {
      name: 'Body fat trend info',
    });
    expect(switchBtn).toHaveClass('rounded-l-xl');
    expect(infoBtn).toHaveClass('rounded-r-xl');

    const switchLabel = within(switchBtn).getByText('Weight');
    expect(switchLabel).toHaveClass('inline');
    expect(switchLabel).not.toHaveClass('hidden');

    const infoLabel = within(infoBtn).getByText('Info');
    expect(infoLabel).toHaveClass('hidden', 'md:inline');

    await user.click(switchBtn);
    expect(onSwitchToWeight).toHaveBeenCalledTimes(1);

    await user.click(infoBtn);
    expect(
      await screen.findByRole('heading', { name: 'Body Fat Trends' })
    ).toBeInTheDocument();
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
      <BodyFatTrackerModal
        isOpen
        isClosing={false}
        entries={[]}
        latestBodyFat={null as unknown as undefined}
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
