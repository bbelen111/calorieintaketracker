/**
 * Runs `callback` when the main thread is idle, or after `timeoutMs` at the
 * latest. Returns a function that cancels it.
 */
export const scheduleIdleCallback = (
  callback: () => void,
  timeoutMs: number
): (() => void) => {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(callback, { timeout: timeoutMs });
    return () => {
      if (typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(id);
      }
    };
  }

  // iOS WKWebView (and jsdom) lack requestIdleCallback — degrade to a plain
  // timeout, which is correct but less polite about busy frames.
  const id = window.setTimeout(callback, 0);
  return () => window.clearTimeout(id);
};
