/**
 * Whether the five-screen carousel is still. A screen's first entrance starts a
 * layer per moving part; in the middle of a swipe that doubled the layers an
 * Android WebView had to draw, and the first swipe to a screen flickered.
 */
let isMoving = false;
const waiting = new Set<() => void>();

/** Returns whether this started an entrance that was waiting for the landing. */
export const setCarouselMoving = (moving: boolean): boolean => {
  isMoving = moving;
  if (moving || waiting.size === 0) return false;
  const callbacks = [...waiting];
  waiting.clear();
  callbacks.forEach((callback) => callback());
  return true;
};

/** Runs `callback` now, or once the carousel is still. Returns a cancel. */
export const whenCarouselRests = (callback: () => void): (() => void) => {
  if (!isMoving) {
    callback();
    return () => {};
  }
  waiting.add(callback);
  return () => {
    waiting.delete(callback);
  };
};
