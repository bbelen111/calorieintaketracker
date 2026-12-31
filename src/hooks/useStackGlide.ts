import { useLayoutEffect, useRef } from 'react';
import { MOTION_MODES } from '../constants/appearance/motion.ts';
import { getMotionMode } from '../utils/visuals/motionPreference.ts';

const STACK_GLIDE_MS = 350;
const STACK_GLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

const readPlaces = (stack: HTMLElement) =>
  new Map(
    Array.from(stack.children, (child): [Element, number] => [
      child,
      child instanceof HTMLElement ? child.offsetTop : 0,
    ])
  );

/**
 * Lets the cards below one that just changed height glide to their new place.
 * The layout changes once and only `transform` runs. Nothing moves on mount, or
 * while motion is reduced or off.
 *
 * @param layoutKey changes when a card in the stack changes height
 */
export const useStackGlide = <Stack extends HTMLElement = HTMLDivElement>(
  layoutKey: string
) => {
  const ref = useRef<Stack>(null);
  const placesRef = useRef<Map<Element, number>>(new Map());

  useLayoutEffect(() => {
    const stack = ref.current;
    if (!stack) return undefined;

    const previous = placesRef.current;
    const places = readPlaces(stack);
    placesRef.current = places;
    if (getMotionMode() === MOTION_MODES.FULL) {
      places.forEach((top, child) => {
        const before = previous.get(child);
        if (before === undefined || before === top) return;
        child.animate?.(
          [
            { transform: `translateY(${before - top}px)` },
            { transform: 'translateY(0)' },
          ],
          { duration: STACK_GLIDE_MS, easing: STACK_GLIDE_EASING }
        );
      });
    }

    // Other things move cards too (a hint closing, a new text size); keep the
    // places current so the next glide starts from where they really are.
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      placesRef.current = readPlaces(stack);
    });
    places.forEach((_top, child) => observer.observe(child));
    return () => observer.disconnect();
  }, [layoutKey]);

  return ref;
};
