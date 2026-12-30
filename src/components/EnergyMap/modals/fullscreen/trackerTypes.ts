import type { DateKey } from '../../../../types/primitives.ts';

/** Range tabs shared by the weight, body-fat and step trackers. */
export type TrackerViewMode = '7d' | '30d' | '12m';

/** Where the weight tracker opens; the phase it shows defaults to the running one. */
export interface WeightTrackerRequest {
  view: TrackerViewMode | 'phase';
  phaseId?: string;
}

export type TimeoutHandle = ReturnType<typeof setTimeout>;

/** One day on a tracker timeline; padding days sit before the first entry. */
export interface DaySlot<Entry> {
  date: DateKey;
  entry: Entry | null;
  isPadding: boolean;
}

export interface DayTimeline<Entry> {
  days: DaySlot<Entry>[];
  totalSlots: number;
}

/** One month on the 12-month timeline; months without entries have no average. */
export interface MonthSlot<Entry> {
  key: string;
  label: string;
  year: number;
  month: number;
  entries: Entry[];
  avg: number | null;
  isEmpty?: boolean;
}

export interface MonthTimeline<Entry> {
  months: MonthSlot<Entry>[];
  totalSlots: number;
}

/** A plotted point; bridged gap days are marked `isInterpolated`. */
export interface TrackerPointBase {
  /** Day key, or `YYYY-MM` in the 12-month view. */
  date: string;
  x: number;
  y: number;
  label?: string;
  isInterpolated?: boolean;
  gapLength?: number;
}

/** Path strings for one unbroken stretch of the line. */
export interface RenderedRun {
  points: { x: number; y: number }[];
  dashArray: string | null;
  runPath: string;
  runArea: string;
}
