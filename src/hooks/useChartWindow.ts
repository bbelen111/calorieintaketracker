import {
  startTransition,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

/** Viewports of chart kept rendered on each side of the visible one. */
export const CHART_WINDOW_OVERSCAN = 2;
/** Scroll events further apart than this mean the chart has come to rest. */
export const CHART_REST_DELAY_MS = 120;

interface ChartWindowOptions {
  /** Every slot (day or month) on the timeline. */
  slotCount: number;
  /** Slots that fill the viewport. */
  windowSize: number;
  /** Changing it returns the window to where the chart opens. */
  resetKey: string;
  /** Last slot in view when the chart opens; the latest one by default. */
  lastSlotInView?: number;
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
 * handler. The window follows once the chart rests, so that a swipe never pays for
 * the slots it brings in; a fling that uses up the overscan moves it at once.
 */
export const useChartWindow = ({
  slotCount,
  windowSize,
  resetKey,
  lastSlotInView = slotCount - 1,
}: ChartWindowOptions) => {
  // The page (in viewports from the left) at the viewport's left edge; `null`
  // until the first scroll, which means the page the chart opens on.
  const [scrolled, setScrolled] = useState<{
    resetKey: string;
    page: number | null;
  }>({ resetKey, page: null });
  // Coming back to an earlier range opens it afresh too.
  if (scrolled.resetKey !== resetKey) setScrolled({ resetKey, page: null });
  // Asked for but maybe not rendered yet: scroll events outrun the transition.
  const requestedPageRef = useRef<number | null>(null);
  const restTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useLayoutEffect(() => {
    requestedPageRef.current = null;
    return () => clearTimeout(restTimeoutRef.current);
  }, [resetKey]);
  const openingPage = Math.max(
    0,
    Math.floor((lastSlotInView + 1) / windowSize) - 1
  );
  const page =
    scrolled.resetKey === resetKey && scrolled.page !== null
      ? scrolled.page
      : openingPage;

  const syncToScroll = useCallback(
    (node: HTMLElement | null) => {
      clearTimeout(restTimeoutRef.current);
      if (!node || !node.clientWidth) return;
      // +1px: a page boundary can land a fraction of a pixel short.
      const next = Math.floor((node.scrollLeft + 1) / node.clientWidth);
      const moveWindow = () => {
        requestedPageRef.current = next;
        startTransition(() => setScrolled({ resetKey, page: next }));
      };
      const distance = Math.abs(next - (requestedPageRef.current ?? page));
      if (distance >= CHART_WINDOW_OVERSCAN) {
        moveWindow();
      } else if (distance > 0) {
        restTimeoutRef.current = setTimeout(moveWindow, CHART_REST_DELAY_MS);
      }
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
