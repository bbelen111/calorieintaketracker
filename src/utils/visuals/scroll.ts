import { resolveScrollBehavior } from './motionPreference.ts';
import type { RefObject, UIEvent } from 'react';

export type ScrollTimer = ReturnType<typeof setTimeout>;
/** What `createPickerScrollHandler` returns. */
export type PickerScrollHandler = (event: UIEvent<HTMLElement>) => void;

export const SCROLL_SETTLE_DELAY = 140;

// Per-container cache of the `[data-value]` item list. The wheels render a
// fixed value list, so re-querying per scroll event (~60/s during a flick,
// ~191 items for the weight wheel) allocated a fresh NodeList every frame
// for a list that only changes when the picker re-renders its rows. The
// child-count stamp invalidates the cache whenever the row set changes;
// POSITIONS are still read live (offsetTop/offsetHeight) so density/text
// scale changes are picked up immediately.
const scrollItemsCache = new WeakMap<
  Element,
  { stamp: number; items: HTMLElement[] }
>();

const getScrollItems = (container: Element): HTMLElement[] => {
  const stamp = container.childElementCount;
  const cached = scrollItemsCache.get(container);

  if (cached && cached.stamp === stamp) {
    return cached.items;
  }

  const items = Array.from(
    container.querySelectorAll<HTMLElement>('[data-value]')
  );
  scrollItemsCache.set(container, { stamp, items });
  return items;
};

export const findClosestScrollItem = (
  container: HTMLElement | null | undefined
): HTMLElement | null => {
  if (!container) return null;

  const containerCenter = container.scrollTop + container.clientHeight / 2;
  let closestItem: HTMLElement | null = null;
  let closestDistance = Infinity;

  getScrollItems(container).forEach((item) => {
    const itemCenter = item.offsetTop + item.offsetHeight / 2;
    const distance = Math.abs(containerCenter - itemCenter);

    if (distance < closestDistance) {
      closestDistance = distance;
      closestItem = item;
    }
  });

  return closestItem;
};

// Where the last instant alignment put each container. The browser reports that
// jump as a scroll event like any other, but nobody scrolled: handling it told the
// owner about a "new" value and started a settle animation, both while the picker
// was still fading in.
const ownScrollPositions = new WeakMap<Element, number>();

/** True for the one scroll event caused by our own instant alignment. */
const consumeOwnScroll = (container: Element): boolean => {
  const position = ownScrollPositions.get(container);
  ownScrollPositions.delete(container);
  return position !== undefined && container.scrollTop === position;
};

/**
 * Centres `element` in `container`. An `instant` alignment is silent: the caller
 * already knows the value, so `createPickerScrollHandler` does not report it.
 */
export const alignScrollContainerToElement = (
  container: HTMLElement | null | undefined,
  element: HTMLElement | null | undefined,
  behavior: ScrollBehavior = 'smooth'
): void => {
  if (!container || !element) return;

  const targetScrollTop =
    element.offsetTop - container.clientHeight / 2 + element.offsetHeight / 2;
  const resolvedBehavior = resolveScrollBehavior(behavior);
  const previousScrollTop = container.scrollTop;
  container.scrollTo({ top: targetScrollTop, behavior: resolvedBehavior });

  // No event follows when the container did not move.
  if (
    resolvedBehavior === 'instant' &&
    container.scrollTop !== previousScrollTop
  ) {
    ownScrollPositions.set(container, container.scrollTop);
  }
};

export const alignScrollContainerToValue = (
  container: HTMLElement | null | undefined,
  value: string | number | null | undefined,
  behavior: ScrollBehavior = 'smooth'
): void => {
  if (!container || value === undefined || value === null) return;

  const selector = `[data-value="${value}"]`;
  const target = container.querySelector<HTMLElement>(selector);
  if (target) {
    alignScrollContainerToElement(container, target, behavior);
  }
};

export const createPickerScrollHandler =
  <Value>(
    containerRef: RefObject<HTMLElement | null>,
    timeoutRef: { current: ScrollTimer | null },
    parseFn: (value: string) => Value,
    setter: (value: Value) => void
  ) =>
  (event: UIEvent<HTMLElement>) => {
    const container = event.currentTarget;
    if (consumeOwnScroll(container)) {
      return;
    }

    const value = findClosestScrollItem(container)?.dataset.value;

    if (value !== undefined) {
      const parsedValue = parseFn(value);
      if (!Number.isNaN(parsedValue)) {
        setter(parsedValue);
      }
    }

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    timeoutRef.current = setTimeout(() => {
      const containerEl = containerRef.current || container;
      if (!containerEl) return;

      const target = findClosestScrollItem(containerEl);
      if (target) {
        alignScrollContainerToElement(containerEl, target, 'smooth');
      }
    }, SCROLL_SETTLE_DELAY);
  };
