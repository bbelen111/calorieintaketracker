import { Gauge, TrendingDown, Flame } from 'lucide-react';
import {
  BodyFatIcon,
  BurnIcon,
  CaloriesIcon,
  HeartRateIcon,
  PhaseIcon,
  ProteinIcon,
  StepsIcon,
  WeightIcon,
} from '../../../constants/appearance/appIcons.ts';
import { HERO_ACTION_METRICS } from '../../../constants/appearance/heroAction.ts';
import type { LucideIcon } from 'lucide-react';

// Presentation only: the metric list and copy live in
// `constants/appearance/heroAction.ts`. The pill reads the icon off the display
// model's `iconKey`; Settings looks it up by metric key.
export const HERO_ACTION_ICONS_BY_KEY: Record<string, LucideIcon> = {
  utensils: CaloriesIcon,
  beef: ProteinIcon,
  footprints: StepsIcon,
  gauge: Gauge,
  trendingDown: TrendingDown,
  flag: PhaseIcon,
  flame: Flame,
  heartPulse: HeartRateIcon,
  burn: BurnIcon,
  scale: WeightIcon,
  percent: BodyFatIcon,
};

export const HERO_ACTION_ICON_KEY_BY_METRIC: Record<string, string> = {
  [HERO_ACTION_METRICS.CALORIES]: 'utensils',
  [HERO_ACTION_METRICS.CALORIES_LEFT]: 'utensils',
  [HERO_ACTION_METRICS.PROTEIN]: 'beef',
  [HERO_ACTION_METRICS.STEPS]: 'footprints',
  [HERO_ACTION_METRICS.DEFICIT]: 'gauge',
  [HERO_ACTION_METRICS.BALANCE_7D]: 'trendingDown',
  [HERO_ACTION_METRICS.PHASE]: 'flag',
  [HERO_ACTION_METRICS.STREAK]: 'flame',
  [HERO_ACTION_METRICS.RESTING_HR]: 'heartPulse',
  [HERO_ACTION_METRICS.BURN]: 'burn',
  [HERO_ACTION_METRICS.WEIGHT]: 'scale',
  [HERO_ACTION_METRICS.BODY_FAT]: 'percent',
};
