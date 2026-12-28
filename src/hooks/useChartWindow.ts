import { useCallback, useMemo, useState } from 'react';

/** Viewports of chart kept rendered on each side of the visible one. */
export const CHART_WINDOW_OVERSCAN = 2;

interface ChartWindowOptions {
  /** Every slot (day or month) on the timeline. */
  slotCount: number;
  /** Slots that fill the viewport. */
  windowSize: number;
  /** Changing it returns the window to the latest slots, where charts open. */
  resetKey: string;
}

/** Slots `first` (inclusive) to `last` (exclusive). */
export interface ChartWindow {
  first: number;
  last: number;
}

/**
 * Which slots of a horizontally scrolling chart are near enough to the viewport to
 * render in full. A year of entries is thousands of elements, and building them
 * all is what made the trackers slow to open.
 *
 * The caller keeps an empty, full-width slot for every other day, so the scroll
 * width and the snap points do not change. `syncToScroll` belongs in the scroll
 * handler: it updates state only when a viewport boundary is crossed.
 */
export const useChartWindow = ({
  slotCount,
  windowSize,
  resetKey,
}: ChartWindowOptions) => {
  // The page (in viewports from the left) at the viewport's left edge; without an
  // entry for the current `resetKey`, the last one.
  const [scrolled, setScrolled] = useState({ resetKey, page: -1 });
  const lastPage = Math.max(0, Math.floor(slotCount / windowSize) - 1);
  const page =
    scrolled.resetKey === resetKey && scrolled.page >= 0
      ? scrolled.page
      : lastPage;

  const syncToScroll = useCallback(
    (node: HTMLElement | null) => {
      if (!node || !node.clientWidth) return;
      // +1px: a page boundary can land a fraction of a pixel short.
      const next = Math.floor((node.scrollLeft + 1) / node.clientWidth);
      if (next === page) return;
      setScrolled({ resetKey, page: next });
    },
    [page, resetKey]
  );

  const chartWindow = useMemo<ChartWindow>(
    () => ({
      first: Math.max(0, (page - CHART_WINDOW_OVERSCAN) * windowSize),
      // `page` and part of the page after it are on screen.
      last: Math.min(
        slotCount,
        (page + 2 + CHART_WINDOW_OVERSCAN) * windowSize
      ),
    }),
    [page, slotCount, windowSize]
  );

  return { chartWindow, syncToScroll };
};
