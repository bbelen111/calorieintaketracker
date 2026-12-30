/** The period the Body & Composition card measures its trends over. */
export type BodyTrendDays = 7 | 14;

export const DEFAULT_BODY_TREND_DAYS: BodyTrendDays = 7;

export const normalizeBodyTrendDays = (value: unknown): BodyTrendDays =>
  Number(value) === 14 ? 14 : DEFAULT_BODY_TREND_DAYS;
