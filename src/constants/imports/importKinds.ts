import {
  BodyFatIcon,
  CaloriesIcon,
  HeartRateIcon,
  StepsIcon,
  TrainingIcon,
  WeightIcon,
} from '../appearance/appIcons.ts';
import type { LucideIcon } from 'lucide-react';
import type { ImportKind } from '../../types/imports.ts';

interface ImportKindInfo {
  label: string;
  /** What one saved record is called, and several. */
  one: string;
  many: string;
  icon: LucideIcon;
}

/** The order kinds are offered, reviewed and counted in. */
export const IMPORT_KIND_ORDER = [
  'weight',
  'bodyFat',
  'food',
  'workouts',
  'steps',
  'heartRate',
] as const satisfies readonly ImportKind[];

export const IMPORT_KINDS: Record<ImportKind, ImportKindInfo> = {
  weight: {
    label: 'Weight',
    one: 'weigh-in',
    many: 'weigh-ins',
    icon: WeightIcon,
  },
  bodyFat: {
    label: 'Body fat',
    one: 'body fat reading',
    many: 'body fat readings',
    icon: BodyFatIcon,
  },
  food: {
    label: 'Food',
    one: 'day of food',
    many: 'days of food',
    icon: CaloriesIcon,
  },
  workouts: {
    label: 'Workouts',
    one: 'workout',
    many: 'workouts',
    icon: TrainingIcon,
  },
  steps: {
    label: 'Steps',
    one: 'day of steps',
    many: 'days of steps',
    icon: StepsIcon,
  },
  heartRate: {
    label: 'Heart rate',
    one: 'day of heart rate',
    many: 'days of heart rate',
    icon: HeartRateIcon,
  },
};

/** How far back to read; `days: null` is everything. */
export const IMPORT_RANGES = [
  { id: '30', label: '30 days', days: 30 },
  { id: '90', label: '90 days', days: 90 },
  { id: '365', label: '1 year', days: 365 },
  { id: 'all', label: 'All', days: null },
] as const;
export type ImportRangeId = (typeof IMPORT_RANGES)[number]['id'];
