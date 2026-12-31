import { useEffect, useRef, useState } from 'react';
import { MOTION_MODES } from '../constants/appearance/motion.ts';
import { getMotionMode } from '../utils/visuals/motionPreference.ts';

const VISIBLE_SHARE = 0.4;

/**
 * False until the element is first on screen, then true for good. All carousel
 * screens mount together, so an entrance that ran on mount would be over before
 * anyone swiped to it. True from the start when nothing may move.
 */
export const useRevealOnce = <Target extends Element = HTMLDivElement>() => {
  const ref = useRef<Target>(null);
  const [isRevealed, setIsRevealed] = useState(
    () =>
      typeof IntersectionObserver === 'undefined' ||
      getMotionMode() !== MOTION_MODES.FULL
  );

  useEffect(() => {
    const target = ref.current;
    if (isRevealed || !target) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setIsRevealed(true);
      },
      { threshold: VISIBLE_SHARE }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [isRevealed]);

  return { ref, isRevealed };
};
