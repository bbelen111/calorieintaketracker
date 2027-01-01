import { useEffect, useRef, useState } from 'react';
import { MOTION_MODES } from '../constants/appearance/motion.ts';
import { whenCarouselRests } from '../utils/visuals/carouselRest.ts';
import { getMotionMode } from '../utils/visuals/motionPreference.ts';

const VISIBLE_SHARE = 0.4;

/** The entrances that have played since the app was opened. */
const playedKeys = new Set<string>();

/**
 * False until the element is first on screen, then true for good. All carousel
 * screens mount together, so an entrance that ran on mount would be over before
 * anyone swiped to it. True from the start when nothing may move.
 *
 * It starts in the middle of a swipe. An entrance that is still running when the
 * swipe lands can make that frame flicker on a phone, so it must be over by then
 * (about 300ms), or pass `afterLanding` and wait (utils/visuals/carouselRest.ts).
 *
 * An element that is mounted anew on every Back needs a `playedKey`, or it would
 * play again each time.
 */
export const useRevealOnce = <Target extends Element = HTMLDivElement>({
  playedKey,
  afterLanding = false,
}: { playedKey?: string; afterLanding?: boolean } = {}) => {
  const ref = useRef<Target>(null);
  const [isRevealed, setIsRevealed] = useState(
    () =>
      typeof IntersectionObserver === 'undefined' ||
      (playedKey !== undefined && playedKeys.has(playedKey)) ||
      getMotionMode() !== MOTION_MODES.FULL
  );

  useEffect(() => {
    const target = ref.current;
    if (isRevealed || !target) return undefined;
    let cancelReveal = () => {};
    const observer = new IntersectionObserver(
      (entries) => {
        cancelReveal();
        if (!entries[entries.length - 1]?.isIntersecting) return;
        const reveal = () => {
          if (playedKey !== undefined) playedKeys.add(playedKey);
          setIsRevealed(true);
        };
        if (afterLanding) cancelReveal = whenCarouselRests(reveal);
        else reveal();
      },
      { threshold: VISIBLE_SHARE }
    );
    observer.observe(target);
    return () => {
      cancelReveal();
      observer.disconnect();
    };
  }, [afterLanding, isRevealed, playedKey]);

  return { ref, isRevealed };
};
