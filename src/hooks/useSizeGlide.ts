import { useLayoutEffect, useRef } from 'react';
import { MOTION_MODES } from '../constants/appearance/motion.ts';
import { getMotionMode } from '../utils/visuals/motionPreference.ts';

export const SIZE_GLIDE_MS = 350;
const SIZE_GLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

interface Glide {
  animation: Animation;
  /** Scale it started from; it always ends at 1. */
  from: number;
}

const getScale = ({ animation, from }: Glide): number => {
  // `progress` is eased already, and `null` once the animation is over.
  const progress = animation.effect?.getComputedTiming().progress ?? 1;
  return from + (1 - from) * progress;
};

/**
 * Lets a chart bar glide from its old height to its new one. The element gets
 * its new height at once and only its `transform` runs, so nothing is laid out
 * per frame, and an interrupted glide carries on from where it was. Give the
 * element `origin-bottom`. A bar that has just mounted never moves, nor does
 * any while motion is reduced or off.
 *
 * @param height in px
 * @param canGlide return `false` for a bar nobody can see
 */
export const useSizeGlide = <Bar extends HTMLElement = HTMLSpanElement>(
  height: number,
  canGlide?: () => boolean
) => {
  const ref = useRef<Bar>(null);
  const heightRef = useRef(height);
  const glideRef = useRef<Glide | null>(null);

  useLayoutEffect(() => {
    const previous = heightRef.current;
    heightRef.current = height;
    const node = ref.current;
    if (!node || previous === height) return;

    const running = glideRef.current;
    const seen = running ? previous * getScale(running) : previous;
    running?.animation.cancel();
    glideRef.current = null;
    if (
      height <= 0 ||
      getMotionMode() !== MOTION_MODES.FULL ||
      typeof node.animate !== 'function' ||
      canGlide?.() === false
    ) {
      return;
    }
    const from = seen / height;
    glideRef.current = {
      from,
      animation: node.animate(
        [{ transform: `scaleY(${from})` }, { transform: 'scaleY(1)' }],
        { duration: SIZE_GLIDE_MS, easing: SIZE_GLIDE_EASING }
      ),
    };
  }, [canGlide, height]);

  return ref;
};
