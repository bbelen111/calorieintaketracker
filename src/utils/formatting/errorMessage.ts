import { isRecord } from '../data/typedObject.ts';

/**
 * The text of whatever was thrown, which need not be an `Error`: a native
 * plugin may reject with a plain object or a string.
 */
export const getErrorMessage = (error: unknown, fallback = ''): string => {
  const message = isRecord(error) ? error.message : error;
  return typeof message === 'string' && message.trim() ? message : fallback;
};

export const isAbortError = (error: unknown): boolean =>
  isRecord(error) && error.name === 'AbortError';

/** The `error` text of a failed API reply. */
export const getApiErrorText = (payload: unknown, fallback: string): string =>
  getErrorMessage(isRecord(payload) ? payload.error : null, fallback);
