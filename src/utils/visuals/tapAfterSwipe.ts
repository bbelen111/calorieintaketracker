/**
 * Chrome keeps a fling running after a sideways flick, even where `touch-action`
 * keeps the page from moving with it. The next tap only stops that fling and
 * never becomes a click, for over a second after a fast one. So the first tap
 * after a swipe gets its click from here instead.
 */

/** As far as a finger may wander, and as long as it may stay, in a tap. */
const TAP_SLOP_PX = 10;
const TAP_MAX_MS = 500;
/** These need the browser's own tap, for the focus and the picker it brings. */
const NATIVE_TAP_TARGETS = 'input, select, textarea, label, [contenteditable]';

let stopWaiting: (() => void) | null = null;

/** Call when the finger lifts from a swipe. Covers one touch, wherever it is. */
export const clickOnNextTap = (): void => {
  stopWaiting?.();
  const listeners = new AbortController();
  const stop = () => {
    listeners.abort();
    stopWaiting = null;
  };
  stopWaiting = stop;

  let start: { touch: Touch; time: number } | null = null;

  const handleStart = (event: TouchEvent) => {
    // A second finger, or a touch whose end never came.
    if (start || event.touches.length !== 1) {
      stop();
      return;
    }
    start = { touch: event.touches[0], time: event.timeStamp };
  };

  const handleMove = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (
      start &&
      Math.hypot(
        touch.clientX - start.touch.clientX,
        touch.clientY - start.touch.clientY
      ) > TAP_SLOP_PX
    ) {
      stop();
    }
  };

  const handleEnd = (event: TouchEvent) => {
    if (!start) return;
    const { touch, time } = start;
    const { target } = touch;
    stop();
    if (
      event.timeStamp - time > TAP_MAX_MS ||
      !event.cancelable ||
      !(target instanceof Element) ||
      target.closest(NATIVE_TAP_TARGETS)
    ) {
      return;
    }

    // Without this, a tap that the browser did accept would click twice.
    event.preventDefault();
    // After the handlers of this `touchend`, where the browser's click comes too.
    window.setTimeout(() => {
      target.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          composed: true,
          detail: 1,
          clientX: touch.clientX,
          clientY: touch.clientY,
        })
      );
    });
  };

  // Capturing, as some controls keep their touches from the carousel.
  const { signal } = listeners;
  const passive = { capture: true, passive: true, signal };
  document.addEventListener('touchstart', handleStart, passive);
  document.addEventListener('touchmove', handleMove, passive);
  document.addEventListener('touchcancel', stop, passive);
  document.addEventListener('touchend', handleEnd, {
    capture: true,
    passive: false,
    signal,
  });
};
