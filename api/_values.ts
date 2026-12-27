// Checks for values that came from a caller or another service.
// Leading underscore keeps Vercel from exposing this module as a route.

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The first of `values` that is a non-empty text. */
export const firstText = (...values: unknown[]): string | undefined =>
  values.find(
    (value): value is string => typeof value === 'string' && value !== ''
  );

/** The `result` of one command in an Upstash pipeline reply. */
export const readPipelineResult = (reply: unknown, index: number): unknown => {
  const item: unknown = Array.isArray(reply) ? reply[index] : null;
  return isRecord(item) ? item.result : undefined;
};
