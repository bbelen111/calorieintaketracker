import type { NutrientKey } from '../../../../../types/food.ts';
import type {
  StatsMetric,
  StatsTargetMetric,
} from '../../../../../utils/calculations/calorieStats.ts';

interface StatsMetricStyle<Key extends StatsMetric = StatsMetric> {
  key: Key;
  label: string;
  /** As in "Top calorie sources". */
  sourceNoun: string;
  fillClass: string;
  /** Today's bar: still being eaten. */
  openFillClass: string;
}

/** The metrics in the order of their tiles, in the Tracker's macro colours. */
export const STATS_METRIC_STYLES: readonly StatsMetricStyle<StatsTargetMetric>[] =
  [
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

/** The nutrients below them, in the colours of the Tracker's nutrient row. */
export const STATS_NUTRIENT_STYLES: readonly StatsMetricStyle<NutrientKey>[] = [
  {
    key: 'fiber',
    label: 'Fiber',
    sourceNoun: 'fiber',
    fillClass: 'bg-accent-green',
    openFillClass: 'bg-accent-green/25 border-accent-green',
  },
  {
    key: 'sodium',
    label: 'Sodium',
    sourceNoun: 'sodium',
    fillClass: 'bg-accent-indigo',
    openFillClass: 'bg-accent-indigo/25 border-accent-indigo',
  },
  {
    key: 'saturatedFats',
    label: 'Sat. Fat',
    sourceNoun: 'saturated fat',
    fillClass: 'bg-accent-yellow',
    openFillClass: 'bg-accent-yellow/25 border-accent-yellow',
  },
  {
    key: 'sugars',
    label: 'Sugars',
    sourceNoun: 'sugar',
    fillClass: 'bg-accent-pink',
    openFillClass: 'bg-accent-pink/25 border-accent-pink',
  },
];

export const getStatsMetricStyle = (metric: StatsMetric): StatsMetricStyle =>
  [...STATS_METRIC_STYLES, ...STATS_NUTRIENT_STYLES].find(
    ({ key }) => key === metric
  ) ?? STATS_METRIC_STYLES[0];
