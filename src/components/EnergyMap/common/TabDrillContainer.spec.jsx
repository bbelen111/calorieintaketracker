import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TabDrillContainer, TabHeaderAction } from './TabDrillContainer';
import { MOTION_MODES } from '../../../constants/appearance/motion';
import {
  resetMotionMode,
  setMotionMode,
} from '../../../utils/visuals/motionPreference';

afterEach(() => {
  vi.useRealTimers();
  resetMotionMode();
});

describe('TabDrillContainer', () => {
  it('crossfades forward/back while keeping the outgoing DOM node mounted until exit finishes', () => {
    vi.useFakeTimers();

    const { container, rerender } = render(
      <TabDrillContainer isDetail={false} viewKey="root">
        <div>Root view</div>
      </TabDrillContainer>
    );

    let active = container.querySelector('[data-drill-direction]');
    expect(active).toHaveAttribute('data-drill-direction', 'none');
    expect(active).not.toHaveClass('tab-drill-forward');
    expect(active).not.toHaveClass('tab-drill-back');
    expect(container.querySelector('[data-drill-exiting]')).toBeNull();

    const rootNode = screen.getByText('Root view');

    // Root -> Detail: outgoing root node stays mounted without remounting alongside entering detail
    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-1">
        <div>Detail view 1</div>
      </TabDrillContainer>
    );

    const exiting = container.querySelector('[data-drill-exiting="true"]');
    expect(exiting).toBeInTheDocument();
    expect(exiting).toHaveAttribute('aria-hidden', 'true');
    expect(exiting).toHaveAttribute('inert');
    expect(exiting).toHaveClass('tab-drill-exit-forward');
    expect(exiting.contains(rootNode)).toBe(true);

    active = container.querySelector('[data-drill-direction]');
    expect(active).toHaveAttribute('data-drill-direction', 'forward');
    expect(active).toHaveClass('tab-drill-forward');
    expect(screen.getByText('Detail view 1')).toBeInTheDocument();

    // Same viewKey update preserves active DOM node and cleans exiting layer after fallback timer
    const detailNode = screen.getByText('Detail view 1');
    act(() => {
      vi.advanceTimersByTime(175);
    });
    expect(container.querySelector('[data-drill-exiting]')).toBeNull();

    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-1">
        <div>Detail view 1</div>
      </TabDrillContainer>
    );
    expect(screen.getByText('Detail view 1')).toBe(detailNode);

    // Detail A -> Detail B -> Root rapidly: never leaves more than 1 exiting layer
    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-2">
        <div>Detail view 2</div>
      </TabDrillContainer>
    );
    rerender(
      <TabDrillContainer isDetail={false} viewKey="root">
        <div>Root view</div>
      </TabDrillContainer>
    );

    expect(
      container.querySelectorAll('[data-drill-exiting="true"]')
    ).toHaveLength(1);
    const backExit = container.querySelector('[data-drill-exiting="true"]');
    expect(backExit).toHaveClass('tab-drill-exit-back');
    active = container.querySelector('[data-drill-direction]');
    expect(active).toHaveAttribute('data-drill-direction', 'back');
    expect(active).toHaveClass('tab-drill-back');

    // Exiting layer cleans up automatically after the fallback timer
    act(() => {
      vi.advanceTimersByTime(175);
    });
    expect(container.querySelector('[data-drill-exiting]')).toBeNull();
  });

  it('swaps immediately with no exiting layer when motion mode is off', () => {
    setMotionMode(MOTION_MODES.OFF);

    const { container, rerender } = render(
      <TabDrillContainer isDetail={false} viewKey="root">
        <div>Root view</div>
      </TabDrillContainer>
    );

    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-1">
        <div>Detail view 1</div>
      </TabDrillContainer>
    );

    expect(container.querySelector('[data-drill-exiting]')).toBeNull();
    expect(screen.queryByText('Root view')).toBeNull();
    expect(screen.getByText('Detail view 1')).toBeInTheDocument();
  });
});

describe('TabHeaderAction', () => {
  it('cross-transitions forward/back only on root <-> detail toggles and cleans up exiting layer', () => {
    vi.useFakeTimers();

    const { container, rerender } = render(
      <TabHeaderAction isDetail={false}>
        <button type="button">Root action</button>
      </TabHeaderAction>
    );

    expect(container.firstElementChild).toHaveClass('shrink-0');
    let active = container.querySelector('[data-header-action-direction]');
    expect(active).toHaveAttribute('data-header-action-direction', 'none');
    expect(active).not.toHaveClass('tab-header-action-forward');
    expect(active).not.toHaveClass('tab-header-action-back');
    expect(container.querySelector('[data-header-action-exiting]')).toBeNull();

    const rootButton = screen.getByRole('button', { name: 'Root action' });

    // false -> true: outgoing button stays mounted under exiting layer while Back enters
    rerender(
      <TabHeaderAction isDetail={true}>
        <button type="button">Back</button>
      </TabHeaderAction>
    );

    const exiting = container.querySelector(
      '[data-header-action-exiting="true"]'
    );
    expect(exiting).toBeInTheDocument();
    expect(exiting).toHaveAttribute('aria-hidden', 'true');
    expect(exiting).toHaveAttribute('inert');
    expect(exiting).toHaveClass('tab-header-action-exit-forward');
    expect(exiting.contains(rootButton)).toBe(true);

    active = container.querySelector('[data-header-action-direction]');
    expect(active).toHaveAttribute('data-header-action-direction', 'forward');
    expect(active).toHaveClass('tab-header-action-forward');

    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(container.querySelector('[data-header-action-exiting]')).toBeNull();

    // true -> true: preserves active wrapper without remounting
    const prevActive = active;
    rerender(
      <TabHeaderAction isDetail={true}>
        <button type="button">Back</button>
      </TabHeaderAction>
    );
    expect(container.querySelector('[data-header-action-direction]')).toBe(
      prevActive
    );
    expect(container.querySelector('[data-header-action-exiting]')).toBeNull();

    // true -> false: back exit + enter
    rerender(
      <TabHeaderAction isDetail={false}>
        <button type="button">Root action</button>
      </TabHeaderAction>
    );
    const backExit = container.querySelector(
      '[data-header-action-exiting="true"]'
    );
    expect(backExit).toHaveClass('tab-header-action-exit-back');
    active = container.querySelector('[data-header-action-direction]');
    expect(active).toHaveAttribute('data-header-action-direction', 'back');
    expect(active).toHaveClass('tab-header-action-back');

    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(container.querySelector('[data-header-action-exiting]')).toBeNull();

    // Falsy children returns null once no exiting layer remains
    rerender(<TabHeaderAction isDetail={false}>{null}</TabHeaderAction>);
    expect(container.firstElementChild).toBeNull();

    // Falsy root -> detail Back skips empty exiting layer and animates Back forward
    rerender(
      <TabHeaderAction isDetail={true}>
        <button type="button">Back</button>
      </TabHeaderAction>
    );
    expect(container.querySelector('[data-header-action-exiting]')).toBeNull();
    active = container.querySelector('[data-header-action-direction]');
    expect(active).toHaveAttribute('data-header-action-direction', 'forward');
    expect(active).toHaveClass('tab-header-action-forward');
  });

  it('skips exiting header button layer when motion mode is off', () => {
    setMotionMode(MOTION_MODES.OFF);

    const { container, rerender } = render(
      <TabHeaderAction isDetail={false}>
        <button type="button">Root action</button>
      </TabHeaderAction>
    );

    rerender(
      <TabHeaderAction isDetail={true}>
        <button type="button">Back</button>
      </TabHeaderAction>
    );

    expect(container.querySelector('[data-header-action-exiting]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Root action' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });
});
