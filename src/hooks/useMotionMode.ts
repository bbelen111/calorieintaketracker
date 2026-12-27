import { useSyncExternalStore } from 'react';
import {
  getMotionMode,
  subscribeMotionMode,
} from '../utils/visuals/motionPreference.ts';
import type { MotionMode } from '../constants/appearance/motion.ts';

// Server snapshot (there is no SSR here, but the API requires one): animate.
const getServerMotionMode = (): MotionMode => 'full';

/** The resolved motion mode: 'full' | 'reduced' | 'off'. Re-renders on change. */
export const useMotionMode = (): MotionMode =>
  useSyncExternalStore(subscribeMotionMode, getMotionMode, getServerMotionMode);

/**
 * Drop-in replacement for framer-motion's `useReducedMotion()`, which only knows
 * the device setting. True for `reduced` AND `off`, so every component that already
 * branched on "reduced motion" honours the in-app preference too.
 */
export const useReducedMotionPreference = (): boolean =>
  useMotionMode() !== 'full';
