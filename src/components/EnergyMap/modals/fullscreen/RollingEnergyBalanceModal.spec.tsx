import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { RollingEnergyBalanceModal } from './RollingEnergyBalanceModal';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import { getTodayDateKey } from '../../../../utils/data/dateKeys';
import type { FakeResizeObserver } from '../../../../tests/types.ts';
import type { EnergyMapState } from '../../../../store/useEnergyMapStore';

const todayKey = getTodayDateKey();

/** The card only renders over an existing ledger, so seed one snapshot. */
const seedLedger = () => {
  useEnergyMapStore.setState(
    (state) =>
      ({
        ...state,
        goalDailyBalanceTarget: 500,
        userData: {
          ...state.userData,
          dailySnapshots: {
            [todayKey]: {
              date: todayKey,
              tdee: 2600,
              intake: 2100,
              deficit: 500,
              stepCount: 9000,
              isTrainingDay: false,
              goalAtSnapshot: 'maintenance',
            },
          },
        },
      }) as unknown as Partial<EnergyMapState>
  );
};

const renderModal = (props = {}) =>
  render(
    <RollingEnergyBalanceModal
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      onOpenInfo={vi.fn()}
      {...props}
    />
  );

/** The card's wrapper — found through the read-only body (the card has no X). */
const getCardWrapper = (baseElement: HTMLElement) =>
  baseElement
    .querySelector('[role="status"][aria-label="Selected day energy balance"]')!
    .closest<HTMLElement>('[aria-hidden]')!;

/**
 * The rolling balance surface is read-only analytics, so its shared card has no
 * action footer, only *tracked* days are selectable, and a tap on an untracked
 * day closes the card rather than opening one with nothing honest to show.
 */
describe('RollingEnergyBalanceModal selection card', () => {
  it('mounts a read-only card in the plot top slot, and no measured tooltip', () => {
    seedLedger();
    const { baseElement } = renderModal();
    const card = getCardWrapper(baseElement);

    expect(card).toHaveAttribute('aria-hidden', 'true');
    expect(card.style.top).toBe('8px');
    expect(card.style.left).toBe('');
    // The 8px gutter from the screen edges, like the other three tracker cards: the
    // strip never touches the edges, and the y-axis column is still behind it while
    // it is open.
    expect(card.className).toContain('inset-x-2');
    expect(baseElement.querySelector('[class*="z-1200"]')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Dismiss selection' })
    ).toBeNull();
  });

  it('shows the tapped day balance, tied to it by a guide line', async () => {
    seedLedger();
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const bars = baseElement.querySelectorAll('svg g.cursor-pointer');
    expect(bars.length).toBeGreaterThan(0);
    await user.click(bars[bars.length - 1]);

    const card = screen.getByRole('status', {
      name: 'Selected day energy balance',
    });
    expect(within(card).getByText('2,600 kcal')).toBeInTheDocument();
    expect(within(card).getByText('2,100 kcal')).toBeInTheDocument();

    const guide = baseElement.querySelector('svg line[stroke-dasharray="3 4"]');
    expect(guide).not.toBeNull();
    expect(guide!.getAttribute('x1')).toBe(guide!.getAttribute('x2'));
  });

  it('dismisses when an untracked day is tapped', async () => {
    seedLedger();
    const user = userEvent.setup();
    const { baseElement } = renderModal();

    const bars = baseElement.querySelectorAll('svg g.cursor-pointer');
    // Slot order is oldest → newest, so the last bar is today's snapshot.
    await user.click(bars[bars.length - 1]);
    expect(getCardWrapper(baseElement)).toHaveAttribute('aria-hidden', 'false');

    await user.click(bars[0]);

    const card = getCardWrapper(baseElement);
    expect(card).toHaveAttribute('aria-hidden', 'true');
    // The retained day keeps the content mounted through the fade.
    expect(within(card).getByText('2,600 kcal')).toBeInTheDocument();
  });

  it('measures the full chart viewport when snapshots arrive after opening empty', () => {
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
    ).mockReturnValue(390);
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientHeight',
      'get'
    ).mockReturnValue(520);

    try {
      useEnergyMapStore.setState((state) => ({
        ...state,
        userData: {
          ...state.userData,
          dailySnapshots: {},
        },
      }));

      const { baseElement } = renderModal();
      expect(observers).toHaveLength(0);

      act(() => {
        seedLedger();
      });

      const carousel = baseElement.querySelector('.overflow-x-auto');
      const svg = carousel!.querySelector('svg');
      expect(Number(svg!.getAttribute('height'))).toBe(460);
      expect(observers).toHaveLength(1);
      expect(observers[0].observed).toEqual([carousel]);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('excludes unlogged-food (intake: 0) snapshots from bars and rolling summary', async () => {
    const yesterdayDate = new Date(`${todayKey}T00:00:00Z`);
    yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
    const yesterdayKey = yesterdayDate.toISOString().slice(0, 10);

    useEnergyMapStore.setState(
      (state) =>
        ({
          ...state,
          goalDailyBalanceTarget: 500,
          userData: {
            ...state.userData,
            dailySnapshots: {
              [yesterdayKey]: {
                date: yesterdayKey,
                tdee: 2500,
                intake: 0,
                deficit: 2500,
                stepCount: 8000,
                isTrainingDay: false,
                goalAtSnapshot: 'cutting',
              },
              [todayKey]: {
                date: todayKey,
                tdee: 2600,
                intake: 2100,
                deficit: 500,
                stepCount: 9000,
                isTrainingDay: false,
                goalAtSnapshot: 'cutting',
              },
            },
          },
        }) as unknown as Partial<EnergyMapState>
    );

    const user = userEvent.setup();
    const { baseElement } = renderModal();

    expect(
      baseElement.querySelectorAll('rect.tracker-bar-animated')
    ).toHaveLength(1);
    expect(screen.getByText('-500 kcal')).toBeInTheDocument();
    expect(screen.queryByText('-3,000 kcal')).toBeNull();

    const slots = baseElement.querySelectorAll('svg g.cursor-pointer');
    await user.click(slots[slots.length - 2]);
    expect(getCardWrapper(baseElement)).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders a segmented header pill with AT text visible when onOpenThermogenesis is provided, and standalone Info otherwise', async () => {
    seedLedger();
    const user = userEvent.setup();
    const onOpenThermogenesis = vi.fn();
    const onOpenInfo = vi.fn();
    const { rerender } = renderModal({ onOpenThermogenesis, onOpenInfo });

    const group = screen.getByRole('group', {
      name: 'Rolling Energy Balance actions',
    });
    const switchBtn = within(group).getByRole('button', {
      name: 'View in Adaptive Thermogenesis',
    });
    const infoBtn = within(group).getByRole('button', {
      name: 'Rolling Energy Balance info',
    });
    expect(switchBtn).toHaveClass('rounded-l-xl');
    expect(infoBtn).toHaveClass('rounded-r-xl');

    const switchLabel = within(switchBtn).getByText('AT');
    expect(switchLabel).toHaveClass('inline');
    expect(switchLabel).not.toHaveClass('hidden');

    const infoLabel = within(infoBtn).getByText('Info');
    expect(infoLabel).toHaveClass('hidden', 'md:inline');

    await user.click(switchBtn);
    expect(onOpenThermogenesis).toHaveBeenCalledTimes(1);

    await user.click(infoBtn);
    expect(onOpenInfo).toHaveBeenCalledTimes(1);

    rerender(
      <RollingEnergyBalanceModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        onOpenInfo={onOpenInfo}
      />
    );

    expect(
      screen.queryByRole('group', { name: 'Rolling Energy Balance actions' })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'View in Adaptive Thermogenesis' })
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Rolling Energy Balance info' })
    ).toHaveClass('rounded-xl');
  });
});
