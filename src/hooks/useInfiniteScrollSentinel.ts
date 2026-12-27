import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

interface InfiniteScrollOptions {
  scrollContainerRef: RefObject<HTMLElement> | null | undefined;
  sentinelRef: RefObject<HTMLElement> | null | undefined;
  onLoadMore: () => void;
  enabled?: boolean;
  resetKey?: string | number;
  rootMargin?: string;
  thresholdPx?: number;
}

const DEFAULT_ROOT_MARGIN = '280px 0px';
const DEFAULT_SCROLL_THRESHOLD_PX = 280;

/**
 * Triggers `onLoadMore` when `sentinelRef` approaches the bottom of
 * `scrollContainerRef`. Uses `IntersectionObserver` when available and falls
 * back to a passive scroll proximity listener otherwise (older WebViews / jsdom).
 *
 * Pass a changing `resetKey` (for example the current visible/loaded row count)
 * so the observer re-arms after in-memory batch reveals that do not toggle
 * `enabled` off and back on.
 */
export const useInfiniteScrollSentinel = ({
  scrollContainerRef,
  sentinelRef,
  onLoadMore,
  enabled = true,
  resetKey = 0,
  rootMargin = DEFAULT_ROOT_MARGIN,
  thresholdPx = DEFAULT_SCROLL_THRESHOLD_PX,
}: InfiniteScrollOptions) => {
  const onLoadMoreRef = useRef(onLoadMore);
  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  }, [onLoadMore]);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const sentinel = sentinelRef?.current;
    const root = scrollContainerRef?.current ?? null;
    if (!sentinel) {
      return undefined;
    }

    let triggered = false;
    const triggerOnce = () => {
      if (triggered) return;
      triggered = true;
      onLoadMoreRef.current?.();
    };

    if (typeof window.IntersectionObserver !== 'undefined') {
      const observer = new window.IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            triggerOnce();
          }
        },
        {
          root,
          rootMargin,
          threshold: 0,
        }
      );

      observer.observe(sentinel);
      return () => observer.disconnect();
    }

    if (!root) {
      return undefined;
    }

    let rafId: number | null = null;
    const checkProximity = () => {
      rafId = null;
      const remaining = root.scrollHeight - root.scrollTop - root.clientHeight;
      if (remaining <= thresholdPx) {
        triggerOnce();
      }
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(checkProximity);
    };

    root.addEventListener('scroll', handleScroll, { passive: true });
    checkProximity();

    return () => {
      root.removeEventListener('scroll', handleScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    enabled,
    resetKey,
    rootMargin,
    scrollContainerRef,
    sentinelRef,
    thresholdPx,
  ]);
};
