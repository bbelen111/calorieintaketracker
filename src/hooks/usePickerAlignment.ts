import { useCallback, useRef } from 'react';

/**
 * Moves a picker wheel to its `value` on the next frame, once its rows are laid
 * out. A tap can land before that frame, which would then undo it: call
 * `alignNow` first in the tap handler, so the tap is applied on top of the
 * opening value instead of being overwritten by it.
 */
export const usePickerAlignment = () => {
  const pendingRef = useRef<(() => void) | null>(null);

  /** Runs the waiting alignment at once; does nothing when none is waiting. */
  const alignNow = useCallback(() => {
    const align = pendingRef.current;
    pendingRef.current = null;
    align?.();
  }, []);

  /** Returns the cleanup for the effect that schedules it. */
  const alignNextFrame = useCallback(
    (align: () => void) => {
      pendingRef.current = align;
      const frame = requestAnimationFrame(alignNow);
      return () => {
        cancelAnimationFrame(frame);
        pendingRef.current = null;
      };
    },
    [alignNow]
  );

  return { alignNextFrame, alignNow };
};
