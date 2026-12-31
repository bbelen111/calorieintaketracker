/**
 * Whether the five-screen carousel is still. A screen's first entrance starts a
 * layer per moving part; in the middle of a swipe that doubled the layers an
 * Android WebView had to draw, and the first swipe to a screen flickered.
 */
let isMoving = false;
const waiting = new Set<() => void>();

export const setCarouselMoving = (moving: boolean): void => {
  if (isMoving === moving) return;
  isMoving = moving;
  if (moving) return;
  const callbacks = [...waiting];
  waiting.clear();
  callbacks.forEach((callback) => callback());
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
