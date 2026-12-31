import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

// Match the CSS animation duration for close (150ms) + small buffer
const DEFAULT_CLOSE_DURATION = 180;

/**
 * Open -> closing -> closed lifecycle of one modal.
 *
 * `open`, `requestClose` and `forceClose` never change identity, and the
 * returned object changes only when this modal's own state does. Callbacks
 * handed to memoized screens should depend on the methods, not on the object:
 * a dependency on the object re-renders the screen as the modal opens, which is
 * the worst moment for it.
 */
export const useAnimatedModal = (
  initiallyOpen = false,
  animationDuration = DEFAULT_CLOSE_DURATION
) => {
  const [isOpen, setIsOpen] = useState(initiallyOpen);
  const [isClosing, setIsClosing] = useState(false);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // What the methods last asked for, so they need no state in their closures.
  const phaseRef = useRef<'closed' | 'open' | 'closing'>(
    initiallyOpen ? 'open' : 'closed'
  );
  const durationRef = useRef(animationDuration);
  useEffect(() => {
    durationRef.current = animationDuration;
  }, [animationDuration]);

  const clearCloseTimeout = useCallback(() => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => clearCloseTimeout, [clearCloseTimeout]);

  const open = useCallback(() => {
    clearCloseTimeout();
    phaseRef.current = 'open';
    // Ensure clean state before opening
    setIsClosing(false);
    setIsOpen(true);
  }, [clearCloseTimeout]);

  const forceClose = useCallback(() => {
    clearCloseTimeout();
    phaseRef.current = 'closed';
    setIsOpen(false);
    setIsClosing(false);
  }, [clearCloseTimeout]);

  const requestClose = useCallback(() => {
    // Prevent double-close
    if (phaseRef.current !== 'open') return;

    phaseRef.current = 'closing';
    setIsClosing(true);
    clearCloseTimeout();
    closeTimeoutRef.current = setTimeout(forceClose, durationRef.current);
  }, [clearCloseTimeout, forceClose]);

  return useMemo(
    () => ({ isOpen, isClosing, open, requestClose, forceClose }),
    [isOpen, isClosing, open, requestClose, forceClose]
  );
};

export type AnimatedModal = ReturnType<typeof useAnimatedModal>;
