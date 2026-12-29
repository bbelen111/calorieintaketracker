import type { StatsMetric } from '../../../../../utils/calculations/calorieStats.ts';

interface StatsMetricStyle {
  key: StatsMetric;
  label: string;
  /** As in "Top calorie sources". */
  sourceNoun: string;
  fillClass: string;
  /** Today's bar: still being eaten. */
  openFillClass: string;
}

/** The metrics in the order of their tiles, in the Tracker's macro colours. */
export const STATS_METRIC_STYLES: readonly StatsMetricStyle[] = [
  {
    key: 'calories',
    label: 'Calories',
    sourceNoun: 'calorie',
    fillClass: 'bg-accent-amber',
    openFillClass: 'bg-accent-blue/25 border-accent-blue',
  },
  {
    key: 'protein',
    label: 'Protein',
    sourceNoun: 'protein',
    fillClass: 'bg-accent-red',
    openFillClass: 'bg-accent-red/25 border-accent-red',
  },
  {
    key: 'fats',
    label: 'Fats',
    sourceNoun: 'fat',
    fillClass: 'bg-accent-yellow',
    openFillClass: 'bg-accent-yellow/25 border-accent-yellow',
  },
  {
    key: 'carbs',
    label: 'Carbs',
    sourceNoun: 'carb',
    fillClass: 'bg-accent-teal',
    openFillClass: 'bg-accent-teal/25 border-accent-teal',
  },
];

export const getStatsMetricStyle = (metric: StatsMetric): StatsMetricStyle =>
  STATS_METRIC_STYLES.find(({ key }) => key === metric) ??
  STATS_METRIC_STYLES[0];
