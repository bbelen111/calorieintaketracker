import type {
  BodyFatEntry,
  HeartRateEntry,
  WeightEntry,
} from '../../../../types/measurements.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type { PopulatedMonth } from '../../../../utils/visuals/calendarList.ts';

/** One square of the month grid, before a mode adds its own facts. */
export interface CalendarBaseCell {
  date: DateKey;
  dayNum: number;
  /** Belongs to the month before or after the one shown. */
  isGhost: boolean;
  isFuture: boolean;
}

export interface CalendarCellProps<Day> {
  day: Day;
  monthNames: readonly string[];
  isSelected: boolean;
  isFocused: boolean;
  onSelectCell: (date: DateKey) => void;
  onFocusCell: (date: DateKey) => void;
}

export interface CalendarMonthProps {
  monthNames: readonly string[];
  /** 0-based. */
  currentMonth: number;
  currentYear: number;
}

/** For the modes that can jump to a month with data, or list the month. */
export interface MonthNavigationProps {
  nearestMonths?: {
    prev: PopulatedMonth | null;
    next: PopulatedMonth | null;
  };
  onJumpToMonth?: (month: number, year: number) => void;
  onOpenMonthList?: () => void;
}

export type MeasurementMetric = 'weight' | 'bodyFat' | 'heartRate';

/** An entry of whichever measurement the calendar shows. */
export type MeasurementEntry = Pick<WeightEntry, 'date'> &
  Partial<
    Omit<WeightEntry, 'date'> &
      Omit<BodyFatEntry, 'date'> &
      Omit<HeartRateEntry, 'date'>
  >;
