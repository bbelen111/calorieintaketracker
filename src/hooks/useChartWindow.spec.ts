import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CHART_REST_DELAY_MS, useChartWindow } from './useChartWindow.ts';

const VIEWPORT_PX = 350;
const at = (scrollLeft: number, clientWidth = VIEWPORT_PX) =>
  ({ scrollLeft, clientWidth }) as HTMLElement;

const renderWindow = (slotCount = 371) => {
  let renders = 0;
  const view = renderHook(
    (props: { resetKey: string; slotCount: number }) => {
      renders += 1;
      return useChartWindow({ windowSize: 7, ...props });
    },
    { initialProps: { resetKey: '7d', slotCount } }
  );
  return { ...view, renderCount: () => renders };
};

const rest = () => act(() => vi.advanceTimersByTime(CHART_REST_DELAY_MS));

describe('useChartWindow', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('opens on the latest slots, with room to scroll back', () => {
    const { result } = renderWindow();
    expect(result.current.chartWindow).toEqual({ first: 350, last: 371 });
  });

  it.each([
    { state: 'while it moves', margin: 7, atRest: false },
    { state: 'at rest', margin: 14, atRest: true },
  ])(
    'covers the screen and $margin slots each side $state',
    ({ margin, atRest }) => {
      const { result } = renderWindow();
      const slotPx = VIEWPORT_PX / 7;

      for (let left = 0; left <= 371 * slotPx - VIEWPORT_PX; left += 37) {
        act(() => result.current.syncToScroll(at(left)));
        if (atRest) rest();
        const { first, last } = result.current.chartWindow;
        // The window moves up to 1px early, for boundaries that land short.
        const firstVisible = Math.floor((left + 1) / slotPx);
        const lastVisible = Math.min(
          370,
          Math.ceil((left + VIEWPORT_PX) / slotPx)
        );
        expect(first).toBeLessThanOrEqual(Math.max(0, firstVisible - margin));
        expect(last).toBeGreaterThanOrEqual(
          Math.min(371, lastVisible + margin)
        );
        expect(last - first).toBeLessThanOrEqual(42);
      }
    }
  );

  it('renders nothing during a swipe, and once when it rests on a new page', () => {
    const { result, renderCount } = renderWindow();
    act(() => result.current.syncToScroll(at(10 * VIEWPORT_PX)));
    const before = renderCount();

    for (let px = 0; px <= VIEWPORT_PX; px += 10) {
      act(() => result.current.syncToScroll(at(10 * VIEWPORT_PX + px)));
    }
    expect(renderCount()).toBe(before);

    rest();
    expect(renderCount()).toBe(before + 1);
    rest();
    expect(renderCount()).toBe(before + 1);
  });

  it('stays put when a swipe ends where it began', () => {
    const { result, renderCount } = renderWindow();
    act(() => result.current.syncToScroll(at(10 * VIEWPORT_PX)));
    const before = renderCount();
    act(() => result.current.syncToScroll(at(11 * VIEWPORT_PX)));
    act(() => result.current.syncToScroll(at(10 * VIEWPORT_PX)));
    rest();
    expect(renderCount()).toBe(before);
  });

  it('returns to the latest slots when the view mode changes', () => {
    const { result, rerender } = renderWindow();
    act(() => result.current.syncToScroll(at(0)));
    expect(result.current.chartWindow.first).toBe(0);

    rerender({ resetKey: '30d', slotCount: 371 });
    expect(result.current.chartWindow.last).toBe(371);
  });

  it('forgets how far an earlier view mode was scrolled', () => {
    const { result, rerender } = renderWindow();
    act(() => result.current.syncToScroll(at(0)));
    rerender({ resetKey: '30d', slotCount: 371 });
    rerender({ resetKey: '7d', slotCount: 371 });
    expect(result.current.chartWindow.last).toBe(371);

    // Including for the scroll events that follow.
    act(() => result.current.syncToScroll(at(0)));
    expect(result.current.chartWindow.first).toBe(0);
  });

  it('opens on the slot it is given', () => {
    const { result } = renderHook(() =>
      useChartWindow({
        slotCount: 371,
        windowSize: 7,
        resetKey: 'range',
        lastSlotInView: 100,
      })
    );
    const { first, last } = result.current.chartWindow;
    expect(first).toBeLessThanOrEqual(94 - 7);
    expect(last).toBeGreaterThan(100 + 7);
    expect(last).toBeLessThan(371);
  });

  it('ignores an unmeasured container and renders a short timeline whole', () => {
    const { result } = renderWindow(9);
    act(() => result.current.syncToScroll(at(0, 0)));
    act(() => result.current.syncToScroll(null));
    expect(result.current.chartWindow).toEqual({ first: 0, last: 9 });
  });
});
