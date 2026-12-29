import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { CalendarDays, ChartColumnBig, ChevronRight, Info } from 'lucide-react';
import { shallow } from 'zustand/shallow';

import { GoalTargetIcon } from '../../../../constants/appearance/appIcons.ts';
import { DEFAULT_ON_TARGET_TOLERANCE_KCAL } from '../../../../constants/goals/onTarget.ts';
import { NUTRIENT_META } from '../../../../constants/nutrients/nutrients.ts';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { useContentRefresh } from '../../../../hooks/useContentRefresh.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  MIN_STATS_DAYS,
  buildDaySlots,
  buildMonthSlots,
  buildStatsDays,
  describeNutrientCoverage,
  describeStatsSlot,
  formatStatsAmount,
  formatStatsDeviation,
  formatStatsNumber,
  getBreakdownDays,
  isNutrientMetric,
  summarizeStatsDays,
} from '../../../../utils/calculations/calorieStats.ts';
import { resolveMacroTargetGrams } from '../../../../utils/calculations/macroRecommendations.ts';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import { formatPanelDate } from '../../../../utils/visuals/trackerHelpers.tsx';
import { ModalShell } from '../../common/ModalShell.tsx';
import {
  EMPTY_STATE_ACTION_CLASS,
  ModalEmptyState,
} from '../../common/ModalEmptyState.tsx';
import {
  FullscreenBackButton,
  FullscreenHeaderActionButton,
  FullscreenHeaderActionDivider,
  FullscreenHeaderActionPill,
} from '../../common/FullscreenHeaderButtons.tsx';
import { CalorieStatsInfoModal } from '../info/CalorieStatsInfoModal.tsx';
import { CalorieStatsBreakdown } from './panels/CalorieStatsBreakdown.tsx';
import { CalorieStatsChart } from './panels/CalorieStatsChart.tsx';
import {
  STATS_METRIC_STYLES,
  STATS_NUTRIENT_STYLES,
  getStatsMetricStyle,
} from './panels/calorieStatsMetrics.ts';
import type {
  StatsMetric,
  StatsSlot,
  StatsTargetMetric,
} from '../../../../utils/calculations/calorieStats.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type { TrackerViewMode } from './trackerTypes.ts';

interface CalorieStatsTrackerModalProps extends ModalBaseProps {
  /** Today's calorie target. */
  liveTargetCalories?: number;
  /** Shows a day on the Tracker screen. */
  onOpenDay?: (date: DateKey) => void;
  /** Opens the food calendar on the month of a `YYYY-MM(-DD)` key. */
  onOpenCalendar?: (dateKey: string) => void;
  onEditCalorieTarget?: () => void;
  onEditMacroTargets?: () => void;
}

const VIEW_MODES: {
  key: TrackerViewMode;
  label: string;
  windowSize: number;
  scope: string;
}[] = [
  { key: '7d', label: '7 Days', windowSize: 7, scope: '7 days' },
  { key: '30d', label: '30 Days', windowSize: 30, scope: '30 days' },
  { key: '12m', label: '12 Months', windowSize: 12, scope: '12 months' },
];

interface StatsView {
  viewMode: TrackerViewMode;
  metric: StatsMetric;
  selectedKey: string | null;
  /** First slot in view; `null` follows the latest one. */
  startIndex: number | null;
}

const INITIAL_VIEW: StatsView = {
  viewMode: '7d',
  metric: 'calories',
  selectedKey: null,
  startIndex: null,
};

const toDate = (key: string): Date =>
  new Date(`${key.length === 7 ? `${key}-01` : key}T00:00:00Z`);

const formatUtc = (key: string, options: Intl.DateTimeFormatOptions): string =>
  toDate(key).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });

const formatSlotName = (key: string): string =>
  key.length === 7
    ? formatUtc(key, { month: 'long', year: 'numeric' })
    : formatPanelDate(key);

/** "Dec 23 – Dec 29", "Jan – Dec 2026"; years only where they are needed. */
const formatWindow = (from: string, to: string, todayKey: string): string => {
  const isMonths = from.length === 7;
  const base: Intl.DateTimeFormatOptions = isMonths
    ? { month: 'short' }
    : { month: 'short', day: 'numeric' };
  const withYear = { ...base, year: 'numeric' as const };
  const isOneYear = from.slice(0, 4) === to.slice(0, 4);
  const needsYear =
    isMonths || !isOneYear || to.slice(0, 4) !== todayKey.slice(0, 4);
  return `${formatUtc(from, isOneYear ? base : withYear)} – ${formatUtc(to, needsYear ? withYear : base)}`;
};

const LINK_CLASS =
  'pressable-inline focus-ring -my-1.5 flex shrink-0 items-center rounded-md py-1.5 font-semibold text-accent-blue';

export const CalorieStatsTrackerModal = ({
  isOpen,
  isClosing,
  onClose,
  liveTargetCalories,
  onOpenDay,
  onOpenCalendar,
  onEditCalorieTarget,
  onEditMacroTargets,
}: CalorieStatsTrackerModalProps) => {
  const units = useUnits();
  const { nutritionData, userData } = useEnergyMapStore(
    (state) => ({
      nutritionData: state.nutritionData,
      userData: state.userData,
    }),
    shallow
  );
  const infoModal = useAnimatedModal();
  // `view` is what was tapped: the control and the chart's selection show it at
  // once. The rest follows from `shown`, in a render that never blocks a tap.
  const [view, setView] = useState(INITIAL_VIEW);
  const shown = useDeferredValue(view);
  if (!isOpen && (view.selectedKey !== null || view.startIndex !== null)) {
    setView({ ...view, selectedKey: null, startIndex: null });
  }
  const { viewMode, metric, selectedKey, startIndex } = shown;

  const todayKey = getTodayDateKey();
  const tolerance =
    userData.onTargetToleranceKcal ?? DEFAULT_ON_TARGET_TOLERANCE_KCAL;
  const { dailySnapshots } = userData;
  const { windowSize, scope } =
    VIEW_MODES.find(({ key }) => key === viewMode) ?? VIEW_MODES[0];
  const pillIndex = VIEW_MODES.findIndex(({ key }) => key === view.viewMode);
  const isMonths = viewMode === '12m';

  const liveMacroTargets = useMemo(
    () =>
      resolveMacroTargetGrams({
        targetCalories: liveTargetCalories,
        macroSplit: userData.macroRecommendationSplit,
        macroLocks: userData.macroLocks,
        userData,
      }),
    [liveTargetCalories, userData]
  );
  const days = useMemo(
    () =>
      buildStatsDays({
        nutritionData,
        dailySnapshots,
        liveTargetCalories,
        liveMacroTargets,
        tolerance,
        todayKey,
      }),
    [
      dailySnapshots,
      liveMacroTargets,
      liveTargetCalories,
      nutritionData,
      todayKey,
      tolerance,
    ]
  );
  const slots = useMemo(
    () =>
      (isMonths ? buildMonthSlots : buildDaySlots)(days, windowSize, tolerance),
    [days, isMonths, tolerance, windowSize]
  );

  const lastStart = Math.max(0, slots.length - windowSize);
  const firstVisible = Math.min(startIndex ?? lastStart, lastStart);
  const visibleSlots = useMemo(
    () => slots.slice(firstVisible, firstVisible + windowSize),
    [firstVisible, slots, windowSize]
  );
  const visibleDays = useMemo(
    () => visibleSlots.flatMap((slot) => slot.days),
    [visibleSlots]
  );
  const summary = useMemo(
    () => summarizeStatsDays(visibleDays, tolerance),
    [tolerance, visibleDays]
  );
  const selected = selectedKey
    ? (slots.find(({ key }) => key === selectedKey) ?? null)
    : null;
  const breakdownDays = useMemo(
    () =>
      selected
        ? getBreakdownDays(selected.days, { includeToday: !isMonths })
        : getBreakdownDays(visibleDays),
    [isMonths, selected, visibleDays]
  );

  const style = getStatsMetricStyle(metric);
  const isCalories = metric === 'calories';
  const totals = selected ? selected.totals : summary.averages;
  const liveTargets = {
    calories: liveTargetCalories ?? null,
    ...(liveMacroTargets ?? { protein: null, fats: null, carbs: null }),
  };
  const getTarget = (key: StatsTargetMetric): number | null => {
    if (!selected) {
      return summary.loggedDays > 0 ? summary.targets[key] : liveTargets[key];
    }
    return key === 'calories'
      ? selected.targetCalories
      : (selected.macroTargets?.[key] ?? null);
  };
  const formatTile = (key: StatsMetric, value: number | null | undefined) =>
    key === 'calories'
      ? units.energy.value(value)
      : formatStatsAmount(value, key, units);

  const hasEnoughDays = summary.loggedDays >= MIN_STATS_DAYS;
  const describeWindow = (): string => {
    if (isNutrientMetric(metric)) {
      return describeNutrientCoverage(breakdownDays, metric);
    }
    if (!hasEnoughDays) {
      return `Insufficient data (${summary.loggedDays} of ${MIN_STATS_DAYS} days)`;
    }
    const deviation = summary.deviations[metric];
    return deviation === null
      ? 'No target recorded'
      : `Avg deviation ${formatStatsDeviation(deviation, metric, units)}/day`;
  };
  const describeMacroReference = (): string => {
    const { borrowedMacroDays, loggedDays } = summary;
    if (borrowedMacroDays === 0) return 'vs daily target';
    return borrowedMacroDays === loggedDays
      ? 'vs current target'
      : `${borrowedMacroDays} of ${loggedDays} vs current target`;
  };

  const hasUnjudgedDays =
    isCalories &&
    visibleSlots.some((slot) => slot.totals && !slot.isToday && !slot.status);
  const isMacroTargetBorrowed = visibleDays.every(
    (day) => day.isToday || !day.hasOwnMacroTargets
  );
  const legend = isCalories
    ? [
        { label: 'On target', swatch: 'h-2.5 bg-accent-green' },
        { label: 'Above target', swatch: 'h-2.5 bg-accent-red' },
        { label: 'Below target', swatch: 'h-2.5 bg-accent-blue' },
        ...(hasUnjudgedDays
          ? [{ label: 'No target', swatch: 'h-2.5 bg-muted/60' }]
          : []),
        { label: 'Target range', swatch: 'h-2.5 bg-accent-green/30' },
      ]
    : [
        { label: style.label, swatch: `h-2.5 ${style.fillClass}` },
        ...(isNutrientMetric(metric)
          ? []
          : [
              {
                label:
                  isMacroTargetBorrowed && liveMacroTargets
                    ? `Current target, ${formatStatsAmount(liveTargets[metric], metric, units)}`
                    : 'Target',
                swatch: 'border-t-2 border-dashed border-accent-green',
              },
            ]),
      ];

  const selectSlot = useCallback(
    (key: string | null) =>
      setView((current) => ({ ...current, selectedKey: key })),
    []
  );
  const settleSwipe = useCallback(
    (index: number) =>
      setView((current) => ({
        ...current,
        startIndex: index >= lastStart ? null : index,
      })),
    [lastStart]
  );
  // Another range mounts another chart, so that one waits for `shown`.
  const chartView = view.viewMode === viewMode ? view : shown;

  const periodKey = `${viewMode}|${firstVisible}|${selectedKey}`;
  const totalsRef = useContentRefresh(periodKey);
  const headlineRef = useContentRefresh(`${periodKey}|${metric}`);
  const legendRef = useContentRefresh<HTMLUListElement>(metric);
  const breakdownRef = useContentRefresh(`${periodKey}|${metric}`);

  const setMetric = (nextMetric: StatsMetric) =>
    setView((current) => ({ ...current, metric: nextMetric }));
  const changeView = (nextMode: TrackerViewMode, start: number | null) =>
    setView((current) => ({
      ...current,
      viewMode: nextMode,
      selectedKey: null,
      startIndex: start,
    }));
  const showDaysOf = (month: StatsSlot) => {
    const lastDay = month.days[month.days.length - 1].date;
    const index = days.findIndex(({ date }) => date === lastDay);
    // The 30-day view starts with 29 empty slots, so the window ending on day
    // `index` also starts at slot `index`.
    changeView('30d', index === days.length - 1 ? null : index);
  };
  const selectedAction = selected && {
    label: isMonths
      ? 'View days'
      : selected.totals
        ? 'Open in Tracker'
        : 'Log food',
    run: () =>
      isMonths ? showDaysOf(selected) : onOpenDay?.(selected.days[0].date),
  };

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        onClose={onClose}
        overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch!"
        contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <FullscreenBackButton onClick={() => onClose?.()} />
            <h3 className="text-foreground font-bold text-xl leading-tight truncate">
              Calorie Stats
            </h3>
          </div>
          <FullscreenHeaderActionPill isGroup ariaLabel="Calorie stats actions">
            <FullscreenHeaderActionButton
              icon={CalendarDays}
              label="Calendar"
              position="first"
              onClick={() =>
                onOpenCalendar?.(
                  selected?.key ??
                    visibleSlots[visibleSlots.length - 1]?.key ??
                    todayKey
                )
              }
              ariaLabel="Open food calendar"
            />
            <FullscreenHeaderActionDivider />
            <FullscreenHeaderActionButton
              icon={GoalTargetIcon}
              label="Targets"
              position="middle"
              onClick={() =>
                (isCalories ? onEditCalorieTarget : onEditMacroTargets)?.()
              }
              ariaLabel={
                isCalories ? 'Edit calorie target' : 'Edit macro targets'
              }
            />
            <FullscreenHeaderActionDivider />
            <FullscreenHeaderActionButton
              icon={Info}
              label="Info"
              position="last"
              onClick={infoModal.open}
              ariaLabel="About calorie stats"
            />
          </FullscreenHeaderActionPill>
        </div>

        <div className="flex-1 fullscreen-body bg-surface border-t border-border overflow-y-auto flex flex-col">
          {days.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <ModalEmptyState
                icon={ChartColumnBig}
                title="No intake data"
                description="Statistics appear once food is logged in the Tracker."
              >
                <button
                  type="button"
                  className={EMPTY_STATE_ACTION_CLASS}
                  onClick={() => onOpenDay?.(todayKey)}
                >
                  Log food
                </button>
              </ModalEmptyState>
            </div>
          ) : (
            <>
              <div className="px-4 pt-3 pb-1 shrink-0">
                <div className="relative flex items-center gap-2 p-1 bg-surface-highlight rounded-lg">
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-1 rounded-md shadow-md bg-accent-blue"
                    style={{
                      left: 'var(--spacing)',
                      width: 'calc((100% - var(--spacing) * 6) / 3)',
                      transform: `translate3d(calc(${pillIndex * 100}% + var(--spacing) * ${pillIndex * 2}), 0, 0)`,
                      transition:
                        'transform 0.24s cubic-bezier(0.32, 0.72, 0, 1)',
                    }}
                  />
                  {VIEW_MODES.map(({ key, label }) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={key === view.viewMode}
                      onClick={() => {
                        if (key !== view.viewMode) changeView(key, null);
                      }}
                      className={`relative z-10 flex-1 flex items-center justify-center px-3 py-2 rounded-md text-sm font-medium transition-colors focus-ring ${
                        key === view.viewMode
                          ? 'text-primary-foreground'
                          : 'text-muted md:hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div ref={totalsRef} className="shrink-0 px-4 pt-2">
                <div className="flex items-center justify-between gap-3 text-[11.5px] text-muted">
                  {selected ? (
                    <>
                      <span className="min-w-0 truncate text-foreground">
                        {formatSlotName(selected.key)}
                        {isMonths && ' · daily average'}
                        {selected.isToday && ' · in progress'}
                      </span>
                      <button
                        type="button"
                        className={LINK_CLASS}
                        onClick={() => selectSlot(null)}
                      >
                        Clear selection
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 truncate">
                        Daily avg ·{' '}
                        {formatWindow(
                          visibleSlots[0].key,
                          visibleSlots[visibleSlots.length - 1].key,
                          todayKey
                        )}
                      </span>
                      <span className="shrink-0">
                        {summary.finishedDays > 0
                          ? `${summary.loggedDays} of ${summary.finishedDays} ${summary.finishedDays === 1 ? 'day' : 'days'} logged`
                          : 'No full days'}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {STATS_METRIC_STYLES.map(({ key, label, fillClass }) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={key === view.metric}
                      onClick={() => setMetric(key)}
                      className={`press-feedback transition-[transform,background-color,border-color] focus-ring min-w-0 rounded-[10px] border px-2 py-2.5 text-left ${
                        key === view.metric
                          ? 'border-accent-blue bg-accent-blue/20'
                          : 'border-border bg-surface-highlight/40'
                      }`}
                    >
                      <span
                        className={`flex items-center gap-1.5 text-[11px] ${key === view.metric ? 'text-foreground' : 'text-muted'}`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-[7px] w-[7px] shrink-0 rounded-full ${fillClass}`}
                        />
                        {label}
                      </span>
                      <span className="mt-0.5 block whitespace-nowrap text-[17px] font-bold leading-tight text-foreground">
                        {formatTile(key, totals?.[key])}
                      </span>
                      <span className="mt-0.5 block whitespace-nowrap text-[10px] text-muted">
                        Target {formatTile(key, getTarget(key))}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {STATS_NUTRIENT_STYLES.map(({ key, label, fillClass }) => {
                    const amount = totals?.[key] ?? null;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={key === view.metric}
                        onClick={() => setMetric(key)}
                        className={`press-feedback transition-[transform,background-color,border-color] focus-ring min-w-0 rounded-[10px] border px-2 py-2 text-left ${
                          key === view.metric
                            ? 'border-accent-blue bg-accent-blue/20'
                            : 'border-border bg-surface-highlight/40'
                        }`}
                      >
                        <span
                          className={`flex items-center gap-1.5 whitespace-nowrap text-[11px] ${key === view.metric ? 'text-foreground' : 'text-muted'}`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-[7px] w-[7px] shrink-0 rounded-full ${fillClass}`}
                          />
                          {label}
                        </span>
                        <span className="mt-0.5 block whitespace-nowrap text-[13px] font-bold leading-tight text-foreground">
                          {amount === null ? (
                            '—'
                          ) : (
                            <>
                              {formatStatsNumber(amount, key)}{' '}
                              <span className="text-[10px] font-normal text-muted">
                                {NUTRIENT_META[key].unit}
                              </span>
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                ref={headlineRef}
                className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 pb-2"
              >
                <h4 className="min-w-0 text-[14px] font-bold text-foreground">
                  {selected
                    ? describeStatsSlot(selected, metric, units)
                    : describeWindow()}
                </h4>
                {selectedAction ? (
                  <button
                    type="button"
                    className={`${LINK_CLASS} text-[12px]`}
                    onClick={selectedAction.run}
                  >
                    {selectedAction.label}
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                ) : (
                  hasEnoughDays &&
                  !isNutrientMetric(metric) &&
                  (isCalories ? (
                    summary.judgedDays > 0 && (
                      <span className="shrink-0 text-[12px] font-semibold text-accent-green">
                        On target {summary.onTargetDays}/{summary.judgedDays}{' '}
                        days
                      </span>
                    )
                  ) : (
                    <span className="shrink-0 text-[12px] font-semibold text-muted">
                      {describeMacroReference()}
                    </span>
                  ))
                )}
              </div>

              <div className="shrink-0">
                <CalorieStatsChart
                  key={viewMode}
                  slots={slots}
                  viewMode={viewMode}
                  windowSize={windowSize}
                  startIndex={Math.min(
                    chartView.startIndex ?? lastStart,
                    lastStart
                  )}
                  metric={metric}
                  selectedKey={chartView.selectedKey}
                  formatSlotName={formatSlotName}
                  onSelect={selectSlot}
                  onStartIndexChange={settleSwipe}
                />
              </div>
              <ul
                ref={legendRef}
                className="flex shrink-0 flex-wrap justify-center gap-x-3.5 gap-y-1 px-4 pt-1.5 pb-3 text-[11px] text-muted"
              >
                {legend.map(({ label, swatch }) => (
                  <li key={label} className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={`w-2.5 rounded-xs ${swatch}`}
                    />
                    {label}
                  </li>
                ))}
              </ul>

              <div ref={breakdownRef} className="shrink-0 pb-7">
                {breakdownDays.length > 0 ? (
                  <CalorieStatsBreakdown
                    days={breakdownDays}
                    nutritionData={nutritionData}
                    metric={metric}
                    scopeLabel={selected ? formatSlotName(selected.key) : scope}
                    hasWeekdays={!selected && viewMode !== '7d'}
                  />
                ) : (
                  <div className="border-t border-border px-10 py-11 text-center">
                    <p className="text-[15px] font-bold text-foreground">
                      No intake data
                    </p>
                    <p className="mt-1.5 text-[12.5px] text-muted">
                      {selected && !isMonths
                        ? 'Day excluded from all averages.'
                        : 'No finished days with food in this period.'}
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </ModalShell>
      <CalorieStatsInfoModal
        isOpen={infoModal.isOpen}
        isClosing={infoModal.isClosing}
        onClose={infoModal.requestClose}
        tolerance={tolerance}
      />
    </>
  );
};

export default CalorieStatsTrackerModal;
