import { useCallback, useEffect, useRef, useState } from 'react';

// Last measured size per `cacheKey`, so that a chart which mounts again starts at
// the size it will have instead of being built twice: once at a fallback size and
// once measured.
const lastSizes = new Map<string, { width: number; height: number }>();

/**
 * Tracks a conditionally-mounted element's rounded `clientWidth` and
 * `clientHeight` through a callback ref.
 *
 * Measuring from a `useLayoutEffect(..., [isOpen])` misses containers that
 * mount *after* the modal is already open — notably when a tracker transitions
 * from its zero-entry empty state to its first logged reading (0 → 1), or
 * unmounts and remounts after deleting the last entry (1 → 0 → 1). A callback
 * ref runs whenever the DOM node attaches, detaches, or swaps: it measures
 * synchronously before paint, subscribes to `ResizeObserver` (falling back to
 * `window` resize when unavailable), and increments `mountCount` on each attach
 * so layout effects such as scroll-to-latest re-run on every mount.
 *
 * With a `cacheKey`, the size starts at the last one measured under that key.
 */
export const useElementSize = (cacheKey?: string) => {
  const [size, setSize] = useState(
    () =>
      (cacheKey ? lastSizes.get(cacheKey) : undefined) ?? {
        width: 0,
        height: 0,
      }
  );
  const [mountCount, setMountCount] = useState(0);
  const cleanupRef = useRef<(() => void) | null>(null);

  const measure = useCallback((rawWidth: number, rawHeight: number) => {
    const width = Math.round(rawWidth);
    const height = Math.round(rawHeight);
    if (width <= 0 && height <= 0) return;

    setSize((prev) => {
      const nextWidth = width > 0 ? width : prev.width;
      const nextHeight = height > 0 ? height : prev.height;
      if (prev.width === nextWidth && prev.height === nextHeight) {
        return prev;
      }
      return { width: nextWidth, height: nextHeight };
    });
  }, []);

  const ref = useCallback(
    (el: HTMLElement | null) => {
      cleanupRef.current?.();
      cleanupRef.current = null;

      if (!el) return;

      setMountCount((count) => count + 1);

      const updateFromNode = () => {
        measure(el.clientWidth, el.clientHeight);
      };
      updateFromNode();

      if (typeof ResizeObserver === 'undefined') {
        if (typeof window !== 'undefined') {
          window.addEventListener('resize', updateFromNode);
          cleanupRef.current = () => {
            window.removeEventListener('resize', updateFromNode);
          };
        }
        return;
      }

      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (entry) {
          measure(entry.contentRect.width, entry.contentRect.height);
        }
      });
      observer.observe(el);
      cleanupRef.current = () => observer.disconnect();
    },
    [measure]
  );

  useEffect(() => {
    if (cacheKey && size.width > 0) {
      lastSizes.set(cacheKey, size);
    }
  }, [cacheKey, size]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  return {
    ref,
    width: size.width,
    height: size.height,
    mountCount,
  };
};
