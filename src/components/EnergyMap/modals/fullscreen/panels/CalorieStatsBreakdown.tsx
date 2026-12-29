import { memo, useMemo } from 'react';

import { useUnits } from '../../../../../hooks/useUnits.ts';
import {
  STATS_MACROS,
  formatStatsAmount,
  formatStatsDeviation,
  formatStatsNumber,
  getStatsMacroSplit,
  getStatsSources,
  getStatsWeekdays,
} from '../../../../../utils/calculations/calorieStats.ts';
import { getStatsMetricStyle } from './calorieStatsMetrics.ts';
import type { ReactNode } from 'react';
import type {
  StatsDay,
  StatsMetric,
} from '../../../../../utils/calculations/calorieStats.ts';
import type { NutritionData } from '../../../../../types/food.ts';

interface CalorieStatsBreakdownProps {
  /** Logged days only. */
  days: StatsDay[];
  nutritionData: NutritionData;
  metric: StatsMetric;
  scopeLabel: string;
  hasWeekdays: boolean;
}

const MAX_FOODS = 5;
const WEEKDAY_BAR_HEIGHT = 62;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DASH = '—';

const formatPercent = (value: number | undefined): string =>
  value === undefined ? DASH : `${Math.round(value)}%`;

const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h5 className="text-[12.5px] font-semibold text-foreground/80">{children}</h5>
);

/**
 * Where the energy or macro of the shown days came from. Its bars have a fixed
 * size and slide inside a clipped track, so a new value never lays out the page.
 */
export const CalorieStatsBreakdown = memo(function CalorieStatsBreakdown({
  days,
  nutritionData,
  metric,
  scopeLabel,
  hasWeekdays,
}: CalorieStatsBreakdownProps) {
  const units = useUnits();
  const style = getStatsMetricStyle(metric);
  const isAverage = days.length > 1;
  const suffix = isAverage ? ', avg/day' : '';

  const split = useMemo(() => getStatsMacroSplit(days), [days]);
  const sources = useMemo(
    () => getStatsSources(nutritionData, days, metric),
    [days, metric, nutritionData]
  );
  const weekdays = useMemo(
    () => (hasWeekdays ? getStatsWeekdays(days, metric) : null),
    [days, hasWeekdays, metric]
  );
  const { actual } = split;
  const splitStarts =
    actual &&
    STATS_MACROS.map((macro, index) => ({
      macro,
      start: STATS_MACROS.slice(0, index).reduce(
        (sum, previous) => sum + actual[previous],
        0
      ),
    }));
  const largestMeal = Math.max(...sources.meals.map(({ amount }) => amount));
  const highestWeekday = Math.max(
    ...(weekdays?.averages.map((value) => value ?? 0) ?? [0])
  );

  return (
    <div className="space-y-5 border-t border-border px-4 pt-4">
      <section>
        <div className="flex items-baseline justify-between gap-3">
          <h4 className="text-[15px] font-bold text-foreground">
            Intake breakdown
          </h4>
          <span className="text-[11.5px] text-muted">{scopeLabel}</span>
        </div>
        <div className="mt-3.5">
          <SectionTitle>Macro split, actual / target</SectionTitle>
        </div>
        <div
          aria-hidden="true"
          className="relative mt-2 h-3 overflow-hidden rounded-full bg-surface-highlight"
        >
          {/* Each covers the rest of the track; the next one lies on top. */}
          {splitStarts?.map(({ macro, start }, index) => (
            <span
              key={macro}
              className={`stats-bar-glide absolute inset-0 ${getStatsMetricStyle(macro).fillClass} ${
                index > 0 ? 'border-l-2 border-surface-highlight' : ''
              }`}
              style={{ transform: `translateX(${start}%)` }}
            />
          ))}
        </div>
        <ul className="mt-2 grid grid-cols-3 gap-2 text-[11.5px] text-muted">
          {STATS_MACROS.map((macro) => {
            const { label, fillClass } = getStatsMetricStyle(macro);
            return (
              <li key={macro}>
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`h-[7px] w-[7px] rounded-full ${fillClass}`}
                  />
                  {label}
                </span>
                <span className="mt-0.5 block text-[13px]">
                  <b className="text-foreground">
                    {formatPercent(split.actual?.[macro])}
                  </b>{' '}
                  / {formatPercent(split.target?.[macro])}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <SectionTitle>
          {style.label} by meal{suffix}
        </SectionTitle>
        <ul className="mt-1">
          {sources.meals.map(
            ({ key, label, icon: Icon, count, amount, percent }) => (
              <li
                key={key}
                className="grid grid-cols-[18px_4.75rem_minmax(0,1fr)_4rem_2.25rem] items-center gap-2 py-2 text-[13px]"
              >
                <Icon size={18} aria-hidden="true" className="text-muted" />
                <span className="text-foreground">{label}</span>
                <span
                  aria-hidden="true"
                  className="h-2 overflow-hidden rounded-full bg-surface-highlight"
                >
                  <span
                    className={`stats-bar-glide block h-full rounded-full ${style.fillClass}`}
                    style={{
                      transform: `translateX(${largestMeal > 0 ? (amount / largestMeal) * 100 - 100 : -100}%)`,
                    }}
                  />
                </span>
                <b className="whitespace-nowrap text-right text-foreground">
                  {count === 0
                    ? DASH
                    : metric === 'calories'
                      ? units.energy.value(amount)
                      : formatStatsAmount(amount, metric, units)}
                </b>
                <span className="text-right text-[11.5px] text-muted">
                  {count > 0 && formatPercent(percent)}
                </span>
              </li>
            )
          )}
        </ul>
      </section>

      {sources.foods.length > 0 && (
        <section>
          <SectionTitle>
            Top {style.sourceNoun} sources{suffix}
          </SectionTitle>
          <ul className="mt-1 divide-y divide-border/60">
            {sources.foods
              .slice(0, MAX_FOODS)
              .map(({ key, label, count, amount, percent }) => (
                <li
                  key={key}
                  className="flex items-center justify-between gap-3 py-2.5 text-[13px]"
                >
                  <span className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate font-semibold text-foreground">
                      {label}
                    </span>
                    {isAverage && (
                      <span className="shrink-0 text-[11.5px] text-muted">
                        {count}×
                      </span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-baseline gap-2">
                    <b className="text-foreground">
                      {formatStatsAmount(amount, metric, units)}
                    </b>
                    <span className="w-9 text-right text-[11.5px] text-muted">
                      {formatPercent(percent)}
                    </span>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}

      {weekdays && (
        <section>
          <div className="flex items-baseline justify-between gap-3">
            <SectionTitle>Average by weekday</SectionTitle>
            {weekdays.peak && (
              <span className="text-right text-[11.5px] text-muted">
                Peak: {WEEKDAYS[weekdays.peak.weekday]},{' '}
                {formatStatsDeviation(weekdays.peak.difference, metric, units)}{' '}
                vs others
              </span>
            )}
          </div>
          <ul className="mt-2.5 grid grid-cols-7 gap-2 text-center text-[11px]">
            {weekdays.averages.map((value, weekday) => {
              const isPeak = weekday === weekdays.peak?.weekday;
              const share =
                highestWeekday > 0 ? (value ?? 0) / highestWeekday : 0;
              const glide = {
                transform: `translateY(${WEEKDAY_BAR_HEIGHT * (1 - share)}px)`,
              };
              return (
                <li key={WEEKDAYS[weekday]} className="relative">
                  <span
                    className={`stats-bar-glide mb-1 block font-semibold ${isPeak ? 'text-foreground' : 'text-muted'}`}
                    style={glide}
                  >
                    {value === null
                      ? DASH
                      : metric === 'calories'
                        ? units.energy.value(value)
                        : formatStatsNumber(value, metric)}
                  </span>
                  <span
                    aria-hidden="true"
                    className="block overflow-hidden rounded-b-[5px]"
                  >
                    <span
                      className={`stats-bar-glide block rounded-[5px] ${style.fillClass} ${isPeak ? '' : 'opacity-50'}`}
                      style={{ ...glide, height: WEEKDAY_BAR_HEIGHT }}
                    />
                  </span>
                  <span className="mt-1 block text-muted">
                    <span aria-hidden="true">{WEEKDAYS[weekday][0]}</span>
                    <span className="sr-only">{WEEKDAYS[weekday]}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
});
