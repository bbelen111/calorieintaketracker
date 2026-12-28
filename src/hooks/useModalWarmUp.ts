import { useEffect } from 'react';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { scheduleIdleCallback } from '../utils/idleCallback.ts';
import { getModalPreloads } from '../utils/lazyModal.ts';
import type { Preload } from '../utils/lazyModal.ts';

// Leaves first paint and carousel layout alone, but beats most first taps.
const WARM_UP_DELAY_MS = 1000;

// A busy app still gets each modal loaded within this budget.
const WARM_UP_IDLE_TIMEOUT_MS = 5000;

/**
 * Loads the code of every lazy modal once the store has hydrated: one at a time,
 * in idle time, `first` before the rest. Without it the first tap on a modal waits
 * for its code to load, which reads as a slow, unanimated opening.
 *
 * Failures are ignored: the modal loads again when it is opened.
 */
export const useModalWarmUp = (first: readonly Preload[]) => {
  const isLoaded = useEnergyMapStore((state) => state.isLoaded);

  useEffect(() => {
    if (!isLoaded) {
      return undefined;
    }

    let cancelled = false;
    let cancelIdle: (() => void) | null = null;
    const done = new Set<Preload>();

    const loadNext = () => {
      // Read again each time: loading a modal can define more of them.
      const next = [...first, ...getModalPreloads()].find(
        (preload) => !done.has(preload)
      );
      if (cancelled || !next) return;

      done.add(next);
      cancelIdle = scheduleIdleCallback(() => {
        next()
          .catch(() => {})
          .then(loadNext);
      }, WARM_UP_IDLE_TIMEOUT_MS);
    };

    const delayTimer = window.setTimeout(loadNext, WARM_UP_DELAY_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      cancelIdle?.();
    };
  }, [first, isLoaded]);
};
