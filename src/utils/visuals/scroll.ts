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

export const alignScrollContainerToElement = (
  container: HTMLElement | null | undefined,
  element: HTMLElement | null | undefined,
  behavior: ScrollBehavior = 'smooth'
): void => {
  if (!container || !element) return;

  const targetScrollTop =
    element.offsetTop - container.clientHeight / 2 + element.offsetHeight / 2;
  container.scrollTo({
    top: targetScrollTop,
    behavior: resolveScrollBehavior(behavior),
  });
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
    const closestItem = findClosestScrollItem(container);

    if (closestItem) {
      const parsedValue = parseFn(closestItem.dataset.value!);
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
