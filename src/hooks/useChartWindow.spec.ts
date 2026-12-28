import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useChartWindow } from './useChartWindow.ts';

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

describe('useChartWindow', () => {
  it('opens on the latest slots, with room to scroll back', () => {
    const { result } = renderWindow();
    expect(result.current.chartWindow).toEqual({ first: 350, last: 371 });
  });

  it('covers everything on screen, plus two viewports each side, wherever it is', () => {
    const { result } = renderWindow();
    const slotPx = VIEWPORT_PX / 7;

    for (let left = 0; left <= 371 * slotPx - VIEWPORT_PX; left += 37) {
      act(() => result.current.syncToScroll(at(left)));
      const { first, last } = result.current.chartWindow;
      // The window moves up to 1px early, for boundaries that land short.
      const firstVisible = Math.floor((left + 1) / slotPx);
      const lastVisible = Math.min(
        370,
        Math.ceil((left + VIEWPORT_PX) / slotPx)
      );
      expect(first).toBeLessThanOrEqual(Math.max(0, firstVisible - 14));
      expect(last).toBeGreaterThanOrEqual(Math.min(371, lastVisible + 14));
      expect(last - first).toBeLessThanOrEqual(42);
    }
  });

  it('renders only when a viewport boundary is crossed', () => {
    const { result, renderCount } = renderWindow();
    act(() => result.current.syncToScroll(at(10 * VIEWPORT_PX)));
    const before = renderCount();

    for (let px = 0; px < VIEWPORT_PX - 1; px += 10) {
      act(() => result.current.syncToScroll(at(10 * VIEWPORT_PX + px)));
    }
    expect(renderCount()).toBe(before);

    act(() => result.current.syncToScroll(at(11 * VIEWPORT_PX)));
    expect(renderCount()).toBe(before + 1);
  });

  it('returns to the latest slots when the view mode changes', () => {
    const { result, rerender } = renderWindow();
    act(() => result.current.syncToScroll(at(0)));
    expect(result.current.chartWindow.first).toBe(0);

    rerender({ resetKey: '30d', slotCount: 371 });
    expect(result.current.chartWindow.last).toBe(371);
  });

  it('ignores an unmeasured container and renders a short timeline whole', () => {
    const { result } = renderWindow(9);
    act(() => result.current.syncToScroll(at(0, 0)));
    act(() => result.current.syncToScroll(null));
    expect(result.current.chartWindow).toEqual({ first: 0, last: 9 });
  });
});
