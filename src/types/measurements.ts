import type { DateKey } from './primitives.ts';

export interface WeightEntry {
  date: DateKey;
  /** kg */
  weight: number;
}

export interface BodyFatEntry {
  date: DateKey;
  /** Percent of body weight. */
  bodyFat: number;
}

export interface StepEntry {
  date: DateKey;
  steps: number;
  source: string;
  /** Synced from the health store only. */
  distanceMeters?: number;
  flightsClimbed?: number;
}

export type RestingHrMethod = 'device' | 'manual' | 'estimated';
/** Device and manual readings share a trend; estimates never join it. */
export type RestingHrFamily = 'measured' | 'estimated';

/** One day's heart rate. `null` = unknown, never zero-filled. */
export interface HeartRateEntry {
  date: DateKey;
  restingHr: number | null;
  restingHrMethod: RestingHrMethod | null;
  avgHr: number | null;
  minHr: number | null;
  maxHr: number | null;
  wakingAvgHr: number | null;
  /** mL/kg/min */
  vo2Max: number | null;
  updatedAt: number | null;
}

export type TrendDirection = 'up' | 'down' | 'flat';

export interface MetricTrend<Entry> {
  label: string;
  delta: number;
  weeklyRate: number;
  direction: TrendDirection;
  sampleRange: Entry[];
  isStaleFallback?: boolean;
}

export interface MonthGroup<Entry> {
  key: string;
  label: string;
  year: number;
  month: number;
  avg: number;
  entries: Entry[];
}
