import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ChevronDown,
  History,
  Info,
  Plus,
  RefreshCw,
  Watch,
} from 'lucide-react';
import { HeartRateIcon } from '../../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { useElementSize } from '../../../../hooks/useElementSize.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import {
  FullscreenBackButton,
  FullscreenHeaderActionButton,
  FullscreenHeaderActionPill,
} from '../../common/FullscreenHeaderButtons.tsx';
import {
  TrackerCardMetric,
  TrackerSelectionCard,
} from '../../common/TrackerSelectionCard.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  getTodayDateKey,
  getWindowDateKeys,
} from '../../../../utils/data/dateKeys.ts';
import {
  formatDateLabel,
  getPreviousEntryDelta,
  getWindowAverageDeviation,
} from '../../../../utils/measurements/weight.ts';
import {
  getRestingHrSeries,
  resolveRestingHrTrendFamily,
} from '../../../../utils/measurements/heartRate.ts';
import {
  calculateRestingHrTrend,
  resolveHeartRateZones,
} from '../../../../utils/calculations/heartRate.ts';
import { buildTaggedChartSlots } from '../../../../utils/visuals/trackerHelpers.tsx';
import {
  buildBezierPaths,
  buildGapAwarePathRuns,
} from '../../../../utils/visuals/bezierPath.ts';
import {
  describeMaxHrSource,
  describeRestingHrMethod,
  formatSignedBpm,
} from '../../../../utils/formatting/heartRate.ts';
import { HEART_RATE_ZONE_CLASSES } from '../../../../constants/health/heartRate.ts';
import {
  HealthConnectStatus,
  getHealthSourceName,
} from '../../../../constants/health/healthSources.ts';
import {
  connectHeartRateSync,
  refreshHeartRateSync,
  useHeartRateSyncState,
} from '../../../../services/heartRateSync.ts';
import type { MouseEvent, ReactNode } from 'react';
import type { RestingHrFamily } from '../../../../types/measurements.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type { ChartSlot } from '../../../../utils/visuals/trackerHelpers.tsx';
import type { PathRun } from '../../../../utils/visuals/bezierPath.ts';

type HeartRateViewMode = '30d' | '90d' | '12m';
type RestingHrSeries = ReturnType<typeof getRestingHrSeries>;

/** A plotted day, or a month in the 12-month view (then `count` is set). */
interface HeartRateSlot {
  /** Day key, or `YYYY-MM` in the 12-month view. */
  date: string;
  entry: { restingHr: number; count?: number } | null;
}

interface HeartRateTrackerModalProps extends ModalBaseProps {
  /** Both take the day to open the form on. */
  onAddReading?: (dateKey?: string | null) => void;
  onEditReading?: (dateKey?: string | null) => void;
  onOpenHistory?: () => void;
  onOpenZonesInfo?: () => void;
}

const VIEW_MODES: ({ key: HeartRateViewMode; label: string } & (
  { days: number; months?: undefined } | { months: number; days?: undefined }
))[] = [
  { key: '30d', label: '30 days', days: 30 },
  { key: '90d', label: '90 days', days: 90 },
  { key: '12m', label: '12 months', months: 12 },
];
const PLOT_TOP_PX = 8;
const Y_TICK_COUNT = 6;
// Label track under the plot + breathing room, mirroring the Weight tracker.
const TIMELINE_TRACK_HEIGHT = 36;
const DEFAULT_CHART_HEIGHT = 200;
const MODE_POINT: Record<HeartRateViewMode, number> = {
  '30d': 4,
  '90d': 3,
  '12m': 6,
};
// Minimum horizontal room per day slot. Fitting 30 / 90 days into one
// viewport leaves ~10 px / ~3 px per day — too narrow to tap a specific
// reading — so below this width the plot scrolls sideways instead (latest on
// the right). 12 months always fits the viewport.
const MIN_SLOT_PX: Record<HeartRateViewMode, number> = {
  '30d': 24,
  '90d': 20,
  '12m': 0,
};

const formatShortDate = (dateKey: string) =>
  formatDateLabel(dateKey, { month: 'short', day: 'numeric' });

const monthKeyOf = (dateKey: string) => dateKey.slice(0, 7);

const buildLastMonthKeys = (todayKey: string, count: number) => {
  const [year, month] = todayKey.split('-').map(Number);
  const keys = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - offset, 1));
    keys.push(date.toISOString().slice(0, 7));
  }
  return keys;
};

const MONTH_KEY_LENGTH = 'YYYY-MM'.length;
const MONTH_SHORT_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  timeZone: 'UTC',
});

const MONTH_LABEL_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
});

const formatMonthShort = (monthKey: string) =>
  MONTH_SHORT_FORMATTER.format(new Date(`${monthKey}-01T00:00:00Z`));

const formatMonthLabel = (monthKey: string) =>
  MONTH_LABEL_FORMATTER.format(new Date(`${monthKey}-01T00:00:00Z`));

const formatTimelineDay = (dateKey: string) => {
  if (!dateKey || dateKey.length < 10) return '';
  return `${Number(dateKey.slice(5, 7))}/${Number(dateKey.slice(8, 10))}`;
};

/**
 * Resting heart-rate tracker (fullscreen, lazy). Mirrors the Weight tracker
 * contract: gap-aware runs (solid <= 7 days, dashed <= 14, broken beyond),
 * the shared fixed-slot TrackerSelectionCard + an in-SVG guide line, honest
 * "no data" (never zero-filled), uncoloured deltas. One method family per
 * window (measured vs estimated never share a line).
 */
export const HeartRateTrackerModal = ({
  isOpen,
  isClosing,
  onClose,
  onAddReading,
  onEditReading,
  onOpenHistory,
  onOpenZonesInfo,
}: HeartRateTrackerModalProps) => {
  const { heartRateEntries, heartRateProfile } = useEnergyMapStore(
    (state) => ({
      heartRateEntries: state.heartRateEntries ?? [],
      heartRateProfile: state.heartRateProfile,
    }),
    shallow
  );
  const sync = useHeartRateSyncState();
  const todayKey = getTodayDateKey();

  const [viewMode, setViewMode] = useState<HeartRateViewMode>('30d');
  const [hasSwitchedViewMode, setHasSwitchedViewMode] = useState(false);
  const [zonesOpen, setZonesOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [lastSelectedKey, setLastSelectedKey] = useState<string | null>(null);
  if (selectedKey != null && selectedKey !== lastSelectedKey) {
    setLastSelectedKey(selectedKey);
  }

  const {
    ref: chartContainerRef,
    width: measuredChartWidth,
    height: viewportHeight,
    mountCount: chartMountCount,
  } = useElementSize();
  const chartWidth = measuredChartWidth || 320;

  // The plot fills whatever the column gives it, like the other trackers.
  const chartHeight =
    viewportHeight > 0
      ? Math.max(viewportHeight - TIMELINE_TRACK_HEIGHT - 24, 100)
      : DEFAULT_CHART_HEIGHT;

  const mode =
    VIEW_MODES.find((item) => item.key === viewMode) ?? VIEW_MODES[0];

  const { slots, family, series } = useMemo((): {
    slots: HeartRateSlot[];
    family: RestingHrFamily | null;
    series: RestingHrSeries;
  } => {
    if (mode.months !== undefined) {
      const monthKeys = buildLastMonthKeys(todayKey, mode.months);
      const windowStart = `${monthKeys[0]}-01`;
      const resolvedFamily = resolveRestingHrTrendFamily(heartRateEntries, {
        startDateKey: windowStart,
        endDateKey: todayKey,
      });
      const familySeries = resolvedFamily
        ? getRestingHrSeries(heartRateEntries, { family: resolvedFamily })
        : [];
      const byMonth = new Map<string, number[]>();
      familySeries.forEach((entry) => {
        const key = monthKeyOf(entry.date);
        const readings = byMonth.get(key);
        if (readings) {
          readings.push(entry.restingHr);
        } else {
          byMonth.set(key, [entry.restingHr]);
        }
      });
      return {
        family: resolvedFamily,
        series: familySeries,
        slots: monthKeys.map((key) => {
          const values = byMonth.get(key);
          return {
            date: key,
            entry: values?.length
              ? {
                  restingHr:
                    Math.round(
                      (values.reduce((sum, value) => sum + value, 0) /
                        values.length) *
                        10
                    ) / 10,
                  count: values.length,
                }
              : null,
          };
        }),
      };
    }

    const dateKeys = getWindowDateKeys(todayKey, mode.days);
    const resolvedFamily = resolveRestingHrTrendFamily(heartRateEntries, {
      startDateKey: dateKeys[0],
      endDateKey: todayKey,
    });
    const familySeries = resolvedFamily
      ? getRestingHrSeries(heartRateEntries, { family: resolvedFamily })
      : [];
    const byDate = new Map<string, RestingHrSeries[number]>(
      familySeries.map((entry) => [entry.date, entry])
    );
    return {
      family: resolvedFamily,
      series: familySeries,
      slots: dateKeys.map((date) => ({
        date,
        entry: byDate.get(date) ?? null,
      })),
    };
  }, [heartRateEntries, mode, todayKey]);

  // The plot is as wide as the viewport, or wider when the window would
  // squeeze its day slots below MIN_SLOT_PX (then it scrolls horizontally).
  const plotWidth = Math.max(
    chartWidth,
    slots.length * (MIN_SLOT_PX[viewMode] ?? 0)
  );

  const chart = useMemo(() => {
    const values = slots
      .map((slot) => slot.entry?.restingHr)
      .filter((value): value is number => Number.isFinite(value));
    if (!values.length) {
      return null;
    }
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const pad = Math.max(3, (rawMax - rawMin) * 0.15);
    // Whole-bpm ticks: pick an integer step so every grid line is a real
    // number and the labels never drift off their lines.
    const segments = Y_TICK_COUNT - 1;
    const tickStep = Math.max(
      1,
      Math.ceil((rawMax - rawMin + pad * 2) / segments)
    );
    const slack = tickStep * segments - (rawMax - rawMin);
    const minValue = Math.floor(rawMin - slack / 2);
    const maxValue = minValue + tickStep * segments;
    const range = tickStep * segments;
    const tagged = buildTaggedChartSlots({
      days: slots,
      getValue: (entry) => entry.restingHr,
      minValue,
      range,
      chartWidth: plotWidth,
      windowSize: slots.length,
      chartHeight,
    });
    // Edge extension is decided against the FULL runs array (like the Weight /
    // Body Fat trackers): the first run reaches the left edge, the last the
    // right edge, and a lone reading stretches into a flat line end to end.
    const gapRuns = buildGapAwarePathRuns(tagged);
    const runs: (PathRun & { pathData: string; areaData: string })[] = [];
    gapRuns.forEach((run, runIndex) => {
      if (!run.points.length) {
        return;
      }
      const isFirstRun = runIndex === 0;
      const isLastRun = runIndex === gapRuns.length - 1;
      const { pathData, areaData } = buildBezierPaths(run.points, {
        chartWidth: plotWidth,
        chartHeight,
        extendToEdges:
          isFirstRun && isLastRun
            ? true
            : isFirstRun
              ? 'left'
              : isLastRun
                ? 'right'
                : false,
        singlePointStretch: run.points.length === 1 && isFirstRun && isLastRun,
      });
      runs.push({ ...run, pathData, areaData });
    });
    const ticks = Array.from({ length: Y_TICK_COUNT }, (_, index) => ({
      value: maxValue - tickStep * index,
      y: (index / segments) * chartHeight,
    }));
    let latestReal: ChartSlot | null = null;
    for (const slot of tagged) {
      if (slot && !slot.isInterpolated) {
        latestReal = slot;
      }
    }
    return { tagged, runs, ticks, latestReal };
  }, [chartHeight, plotWidth, slots]);

  // Latest data lives on the right: open (and re-open on a window change or
  // first layout measurement) scrolled to the end. Layout effect so the first
  // paint is already there.
  const scrollRef = useRef<HTMLDivElement>(null);
  const hasChart = chart != null;
  useLayoutEffect(() => {
    if (!isOpen || !hasChart || chartMountCount === 0) return;
    const node = scrollRef.current;
    if (node) {
      node.scrollLeft = node.scrollWidth - node.clientWidth;
    }
  }, [
    isOpen,
    chartMountCount,
    viewMode,
    plotWidth,
    measuredChartWidth,
    hasChart,
  ]);

  // Panning the plot dismisses the card ("let me read the plot"). Functional
  // update so scroll frames with nothing selected cost no re-render.
  const handlePlotScroll = useCallback(() => {
    setSelectedKey((current) => (current === null ? current : null));
  }, []);

  const zoneModel = useMemo(
    () => resolveHeartRateZones(heartRateProfile),
    [heartRateProfile]
  );
  const trend = useMemo(
    () => calculateRestingHrTrend(heartRateEntries, todayKey),
    [heartRateEntries, todayKey]
  );
  const latest = series.length ? series[series.length - 1] : null;
  const todayEntry = heartRateEntries.find((entry) => entry.date === todayKey);

  const isMonthMode = Boolean(mode.months);
  const retainedKey = selectedKey ?? lastSelectedKey;
  const retainedSlot = chart?.tagged.find(
    (slot) => slot && !slot.isInterpolated && slot.date === retainedKey
  );
  const retainedEntry = slots.find((slot) => slot.date === retainedKey)?.entry;
  const rawEntry = !isMonthMode
    ? heartRateEntries.find((entry) => entry.date === retainedKey)
    : null;
  const previousDelta =
    !isMonthMode && retainedKey
      ? getPreviousEntryDelta(series, retainedKey, 'restingHr')
      : null;
  const weekDeviation =
    !isMonthMode && retainedKey
      ? getWindowAverageDeviation(series, retainedKey, 7, 'restingHr')
      : null;

  const dismissSelection = useCallback(() => {
    setSelectedKey(null);
    setZonesOpen(false);
  }, []);

  // Same routing as the weight tracker's re-tap / card action: a day with a
  // manual reading edits it; any other day (including one that only has a
  // watch reading) adds one. The "Log" buttons never route here — they always
  // add.
  const openReadingForDay = useCallback(
    (dateKey: string) => {
      const entry = heartRateEntries.find((item) => item.date === dateKey);
      if (entry?.restingHrMethod === 'manual') {
        onEditReading?.(dateKey);
      } else {
        onAddReading?.(dateKey);
      }
    },
    [heartRateEntries, onAddReading, onEditReading]
  );

  const handleSlotTap = useCallback(
    (event: MouseEvent, slot: ChartSlot | null) => {
      if (!slot) {
        return;
      }
      event.stopPropagation();
      setZonesOpen(false);
      if (selectedKey === slot.date && !isMonthMode) {
        openReadingForDay(slot.date);
        return;
      }
      setSelectedKey(slot.date);
    },
    [isMonthMode, openReadingForDay, selectedKey]
  );

  const handleViewModeChange = useCallback((nextMode: HeartRateViewMode) => {
    setViewMode((current) => {
      if (current === nextMode) {
        return current;
      }
      setHasSwitchedViewMode(true);
      return nextMode;
    });
    setSelectedKey(null);
  }, []);

  const modeIndex = VIEW_MODES.findIndex((item) => item.key === viewMode);
  const healthSourceName = getHealthSourceName();
  const step = slots.length ? plotWidth / slots.length : 0;
  // Nothing heart-rate related has ever been recorded. The stat strip (all
  // dashes), the window toggle and the chart placeholder would all be noise —
  // one guided empty state owns the surface instead.
  const hasAnyData =
    heartRateEntries.length > 0 || heartRateProfile?.restingHr != null;
  const canConnectHeartRate =
    sync.status === HealthConnectStatus.DISCONNECTED ||
    sync.status === HealthConnectStatus.ERROR;

  const pointRadius = MODE_POINT[viewMode] ?? 3;
  const labelEvery = isMonthMode ? 1 : mode.days === 90 ? 4 : 2;
  const latestRealDate = chart?.latestReal?.date ?? null;
  const currentPoint = isMonthMode ? null : (chart?.latestReal ?? null);

  // Sync status lives beside the log button (one bar for "add data" and
  // "where data comes from"). It stays out of the way when the platform has
  // no health store at all.
  // Without the log button (12m mode, empty state) the row owns the whole bar:
  // status text left-aligned, refresh/connect pinned to the right edge, instead
  // of a right-hugging cluster with dead space on its left.
  const showLogButton = hasAnyData && !isMonthMode;
  const showHistoryButton =
    hasAnyData &&
    heartRateEntries.length > 0 &&
    typeof onOpenHistory === 'function';
  const showLeftAction = showLogButton || showHistoryButton;
  const syncControl =
    sync.status === HealthConnectStatus.UNAVAILABLE ? null : (
      <div
        className={`flex min-w-0 items-center gap-2 text-[11px] text-muted ${
          showLeftAction ? 'ml-auto' : 'flex-1'
        }`}
      >
        {sync.status === HealthConnectStatus.CONNECTED ? (
          <>
            <Watch size={14} className="shrink-0 text-accent-green" />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate">
                Synced from {healthSourceName}
              </span>
              {sync.lastSynced && (
                <span className="block truncate text-[10px] text-muted/80">
                  {sync.lastSynced.toLocaleTimeString(undefined, {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => refreshHeartRateSync()}
              aria-label="Refresh heart rate"
              className="shrink-0 p-1.5 rounded-md text-muted md:hover:text-foreground focus-ring pressable-inline"
            >
              <RefreshCw
                size={14}
                className={sync.isLoading ? 'animate-spin' : ''}
              />
            </button>
          </>
        ) : sync.status === HealthConnectStatus.NOT_INSTALLED ? (
          <span className="min-w-0 flex-1 truncate">
            Install {healthSourceName} to sync
          </span>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate">
              {sync.error ?? `Sync from ${healthSourceName}`}
            </span>
            <button
              type="button"
              onClick={() => connectHeartRateSync()}
              disabled={sync.status === HealthConnectStatus.CONNECTING}
              className="shrink-0 rounded-md bg-accent-blue/15 px-3 py-1.5 font-medium text-accent-blue focus-ring pressable-inline disabled:opacity-60"
            >
              {sync.status === HealthConnectStatus.CONNECTING
                ? 'Connecting…'
                : 'Connect'}
            </button>
          </>
        )}
      </div>
    );

  // Timeline labels under the plot (same grammar as the Weight tracker: a
  // label every N days counted back from today, year tucked under the first
  // label of each year, dimmed where there is no reading). Memoized so point
  // taps and zones toggles never rebuild the timeline strip.
  const timelineLabels = useMemo(() => {
    if (!chart) return [];
    const labels: ReactNode[] = [];
    let previousYear: string | null = null;
    slots.forEach((slot, index) => {
      if ((slots.length - 1 - index) % labelEvery !== 0) {
        return;
      }
      const year = slot.date.slice(0, 4);
      const showYear = year !== previousYear;
      previousYear = year;
      const hasEntry = Boolean(slot.entry);
      labels.push(
        <div
          key={slot.date}
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 cursor-pointer"
          style={{ left: `${(index + 0.5) * step}px` }}
          onClick={(event) => {
            const tagged = chart.tagged[index];
            if (tagged && !tagged.isInterpolated) {
              handleSlotTap(event, tagged);
            }
          }}
        >
          <div className="flex flex-col items-center leading-none">
            <span
              className={`text-[11px] font-semibold whitespace-nowrap ${
                !hasEntry
                  ? 'text-muted/30'
                  : slot.date === latestRealDate
                    ? 'text-accent-blue'
                    : 'text-muted'
              }`}
            >
              {isMonthMode
                ? formatMonthShort(slot.date)
                : formatTimelineDay(slot.date)}
            </span>
            {showYear && (
              <span
                className={`mt-0.5 text-[9px] font-medium ${
                  hasEntry ? 'text-muted/70' : 'text-muted/30'
                }`}
              >
                {year}
              </span>
            )}
          </div>
        </div>
      );
    });
    return labels;
  }, [
    chart,
    handleSlotTap,
    isMonthMode,
    labelEvery,
    latestRealDate,
    slots,
    step,
  ]);

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      fullHeight
      overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch!"
      contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] modal-content-fullscreen"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <FullscreenBackButton onClick={() => onClose?.()} />
          <h3 className="text-foreground font-bold text-xl leading-tight truncate">
            Heart Rate
          </h3>
        </div>
        <FullscreenHeaderActionPill>
          <FullscreenHeaderActionButton
            icon={Info}
            label="Zones"
            position="only"
            onClick={() => onOpenZonesInfo?.()}
            ariaLabel="About heart-rate zones"
            title="About heart-rate zones"
          />
        </FullscreenHeaderActionPill>
      </div>

      <div className="flex-1 fullscreen-body bg-surface border-t border-border overflow-y-auto flex flex-col">
        {!hasAnyData ? (
          <>
            {syncControl && (
              <div className="px-4 py-2 flex items-center border-b border-border shrink-0">
                {syncControl}
              </div>
            )}
            <div className="flex-1 flex flex-col items-center justify-center px-6 py-10 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-highlight border border-border/60 shadow-sm">
                <HeartRateIcon size={30} className="text-accent-blue" />
              </div>
              <h4 className="mt-5 text-xl font-bold text-foreground">
                No resting heart rate yet
              </h4>
              <p className="mt-2 max-w-xs text-sm text-muted">
                Log a morning reading
                {canConnectHeartRate
                  ? ` or connect ${healthSourceName}`
                  : ''}{' '}
                to start your trend.
              </p>
              <button
                type="button"
                onClick={() => onAddReading?.(todayKey)}
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent-blue px-5 py-3 text-sm font-semibold text-primary-foreground transition-all press-feedback focus-ring md:hover:brightness-110"
              >
                <Plus size={18} />
                Log a resting reading
              </button>
              <p className="mt-3 text-xs text-muted">
                Three readings unlock personal heart-rate zones.
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="px-4 pt-3 pb-1 shrink-0 bg-surface">
              <div className="relative flex items-center gap-2 p-1 bg-surface-highlight rounded-lg">
                <div
                  className="absolute inset-y-1 rounded-md shadow-md bg-accent-blue"
                  style={{
                    left: 'var(--spacing)',
                    width: 'calc((100% - var(--spacing) * 6) / 3)',
                    transform: `translate3d(calc(${modeIndex * 100}% + var(--spacing) * ${modeIndex * 2}), 0, 0)`,
                    transition:
                      'transform 0.24s cubic-bezier(0.32, 0.72, 0, 1)',
                  }}
                />
                {VIEW_MODES.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleViewModeChange(item.key)}
                    className={`relative z-10 flex-1 flex items-center justify-center px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                      viewMode === item.key
                        ? 'text-primary-foreground'
                        : 'text-muted md:hover:text-foreground'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-4 pt-3 pb-3 grid grid-cols-2 md:grid-cols-4 gap-3 shrink-0 bg-surface">
              <div>
                <p className="text-muted text-xs uppercase tracking-wide mb-1">
                  Resting
                </p>
                <p className="text-foreground text-2xl font-bold">
                  {heartRateProfile?.restingHr != null
                    ? heartRateProfile.restingHr
                    : '—'}
                  <span className="text-sm font-medium text-muted"> bpm</span>
                </p>
                <p className="text-muted text-[11px] mt-1">7-day average</p>
              </div>
              <div>
                <p className="text-muted text-xs uppercase tracking-wide mb-1">
                  Latest
                </p>
                <p className="text-foreground text-2xl font-bold">
                  {latest ? latest.restingHr : '—'}
                  <span className="text-sm font-medium text-muted"> bpm</span>
                </p>
                <p className="text-muted text-[11px] mt-1">
                  {latest
                    ? `${formatShortDate(latest.date)} · ${describeRestingHrMethod(latest.restingHrMethod)}`
                    : 'No readings yet'}
                </p>
              </div>
              <div>
                <p className="text-muted text-xs uppercase tracking-wide mb-1">
                  28-day change
                </p>
                <p className="text-foreground text-2xl font-bold">
                  {trend ? formatSignedBpm(trend.deltaBpm) : '—'}
                </p>
                <p className="text-muted text-[11px] mt-1">
                  {trend ? `${trend.readings} readings` : 'Needs 7 readings'}
                </p>
              </div>
              <div>
                <p className="text-muted text-xs uppercase tracking-wide mb-1">
                  Max HR
                </p>
                <p className="text-foreground text-2xl font-bold">
                  {heartRateProfile?.maxHr ?? '—'}
                  <span className="text-sm font-medium text-muted"> bpm</span>
                </p>
                <p className="text-muted text-[11px] mt-1">
                  {describeMaxHrSource(heartRateProfile?.maxHrSource)}
                </p>
              </div>
            </div>

            {/* Log resting + History + sync status */}
            {showLeftAction || syncControl ? (
              <div className="sticky top-0 z-10 px-4 py-2 bg-surface border-b border-border shrink-0 flex items-center gap-2 flex-wrap">
                {showLogButton && (
                  <button
                    type="button"
                    onClick={() => onAddReading?.(todayKey)}
                    className="shrink-0 px-3.5 py-1.5 md:px-4 md:py-2.5 rounded-xl border-2 bg-accent-blue border-accent-blue/70 text-primary-foreground transition-all font-semibold text-sm md:hover:brightness-110 press-feedback focus-ring flex justify-center items-center"
                  >
                    <Plus size={16} className="mr-1" />
                    Log resting
                  </button>
                )}
                {showHistoryButton && (
                  <button
                    type="button"
                    onClick={() => onOpenHistory?.()}
                    aria-label={`History (${heartRateEntries.length})`}
                    className="shrink-0 px-3 py-1.5 md:px-3.5 md:py-2.5 rounded-xl border border-border bg-surface-highlight text-foreground transition-all font-semibold text-sm md:hover:border-accent-blue/60 press-feedback focus-ring inline-flex justify-center items-center gap-1.5"
                  >
                    <History size={16} aria-hidden="true" />
                    <span>History</span>
                    <span className="text-muted text-xs tabular-nums">
                      ({heartRateEntries.length})
                    </span>
                  </button>
                )}
                {syncControl}
              </div>
            ) : (
              <div className="border-b border-border shrink-0" />
            )}

            {zoneModel && (
              // z-20 + relative: the list below opens as an overlay over the
              // chart instead of pushing it down.
              <div className="relative z-20 border-b border-border/60 shrink-0 bg-surface">
                <button
                  type="button"
                  onClick={() => setZonesOpen((open) => !open)}
                  aria-expanded={zonesOpen}
                  aria-controls="heart-rate-zones-list"
                  className="w-full flex items-center gap-2 px-4 py-2.5 text-left focus-ring pressable-inline"
                >
                  <span className="text-foreground text-sm font-semibold shrink-0">
                    Your zones
                  </span>
                  <span className="text-muted text-[11px] truncate">
                    {zoneModel.model === 'hrr'
                      ? `Reserve ${heartRateProfile.restingHr} → ${heartRateProfile.maxHr} bpm`
                      : `% of max ${heartRateProfile.maxHr} bpm`}
                  </span>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className={`ml-auto shrink-0 text-muted transition-transform duration-200 ${
                      zonesOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <div
                  id="heart-rate-zones-list"
                  className={`absolute inset-x-2 top-full mt-1 rounded-xl border border-border/40 bg-surface/85 supports-[backdrop-filter]:bg-surface/55 backdrop-blur-2xl backdrop-saturate-150 shadow-2xl shadow-background/40 transition-[opacity,transform,visibility] duration-200 ease-out ${
                    zonesOpen
                      ? 'opacity-100 translate-y-0 visible'
                      : 'pointer-events-none opacity-0 -translate-y-1 invisible'
                  }`}
                  aria-hidden={!zonesOpen}
                  inert={zonesOpen ? undefined : ''}
                >
                  <ul className="space-y-1.5 px-4 py-3">
                    {zoneModel.zones.map((zone) => (
                      <li
                        key={zone.key}
                        className="flex items-center justify-between text-sm"
                      >
                        <span className="inline-flex items-center gap-2">
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${HEART_RATE_ZONE_CLASSES[zone.key].bg}`}
                          />
                          <span className="text-foreground font-medium">
                            {zone.label}
                          </span>
                          <span className="text-muted text-xs">
                            {zone.name}
                          </span>
                        </span>
                        <span className="text-foreground tabular-nums">
                          {zone.lowerBpm}–{zone.upperBpm} bpm
                        </span>
                      </li>
                    ))}
                  </ul>
                  {zoneModel.model !== 'hrr' && (
                    <p className="px-4 pb-3 text-muted text-[11px]">
                      Log 3 resting readings for personal zones.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Graph + Y-axis — fills the rest of the screen like the other trackers */}
            <div
              className="relative flex-1 flex flex-col min-h-[280px]"
              onClick={dismissSelection}
            >
              {chart ? (
                <div className="flex-1 min-h-0 pr-2 pb-1 overflow-hidden flex">
                  <div
                    ref={chartContainerRef}
                    className="relative rounded-l-lg flex-1 min-w-0 overflow-hidden"
                  >
                    <div
                      key={viewMode}
                      className={`absolute inset-0${
                        hasSwitchedViewMode ? ' tracker-graph-switch' : ''
                      }`}
                    >
                      <div
                        ref={scrollRef}
                        onScroll={handlePlotScroll}
                        className="absolute inset-0 overflow-x-auto overflow-y-hidden"
                      >
                        <div
                          className="relative h-full"
                          style={{ width: `${plotWidth}px` }}
                        >
                          <svg
                            width={plotWidth}
                            height={chartHeight}
                            viewBox={`0 0 ${plotWidth} ${chartHeight}`}
                            className="absolute left-0 block"
                            style={{ top: `${PLOT_TOP_PX}px` }}
                            role="img"
                            aria-label="Resting heart rate chart"
                          >
                            <defs>
                              <linearGradient
                                id="heart-rate-area-gradient"
                                gradientUnits="userSpaceOnUse"
                                x1="0"
                                x2="0"
                                y1="0"
                                y2={chartHeight}
                              >
                                <stop
                                  offset="0%"
                                  stopColor="rgb(var(--accent-red) / 1)"
                                  stopOpacity={0.3}
                                />
                                <stop
                                  offset="100%"
                                  stopColor="rgb(var(--accent-red) / 1)"
                                  stopOpacity={0.02}
                                />
                              </linearGradient>
                            </defs>
                            {chart.ticks.map((tick, index) => {
                              const isBaseline =
                                index === chart.ticks.length - 1;
                              return (
                                <line
                                  key={tick.y}
                                  x1={0}
                                  x2={plotWidth}
                                  y1={tick.y}
                                  y2={tick.y}
                                  stroke={
                                    isBaseline
                                      ? 'rgb(var(--foreground) / 0.6)'
                                      : 'currentColor'
                                  }
                                  strokeWidth={isBaseline ? 2 : 1}
                                  strokeDasharray={isBaseline ? 'none' : '4 6'}
                                  className={
                                    isBaseline
                                      ? 'opacity-80'
                                      : 'text-muted opacity-60'
                                  }
                                />
                              );
                            })}
                            {retainedSlot && selectedKey && (
                              <line
                                x1={retainedSlot.x}
                                x2={retainedSlot.x}
                                y1={0}
                                y2={chartHeight}
                                stroke="rgb(var(--accent-blue) / 0.45)"
                                strokeWidth={1.5}
                                strokeDasharray="3 4"
                                pointerEvents="none"
                              />
                            )}
                            {chart.runs.map((run, index) => (
                              <React.Fragment
                                key={`${index}-${run.dashArray ?? 'solid'}`}
                              >
                                {run.areaData && (
                                  <path
                                    d={run.areaData}
                                    fill="url(#heart-rate-area-gradient)"
                                    className="tracker-graph-fill"
                                  />
                                )}
                                {run.pathData && (
                                  <path
                                    d={run.pathData}
                                    fill="none"
                                    stroke="rgb(var(--accent-red) / 1)"
                                    strokeWidth={isMonthMode ? 3 : 2}
                                    strokeDasharray={run.dashArray ?? 'none'}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="tracker-graph-path"
                                  />
                                )}
                              </React.Fragment>
                            ))}
                            {chart.tagged.map((slot) =>
                              slot && !slot.isInterpolated ? (
                                <circle
                                  key={slot.date}
                                  cx={slot.x}
                                  cy={slot.y}
                                  r={
                                    selectedKey === slot.date
                                      ? pointRadius + 2
                                      : pointRadius
                                  }
                                  fill={
                                    selectedKey === slot.date
                                      ? 'rgb(var(--accent-blue) / 1)'
                                      : 'rgb(var(--surface) / 1)'
                                  }
                                  stroke={
                                    selectedKey === slot.date
                                      ? 'rgb(var(--surface) / 1)'
                                      : 'rgb(var(--accent-red) / 1)'
                                  }
                                  strokeWidth={
                                    selectedKey === slot.date ? 3 : 2
                                  }
                                  className="tracker-graph-point"
                                />
                              ) : null
                            )}
                            {slots.map((slot, index) =>
                              chart.tagged[index] &&
                              !chart.tagged[index].isInterpolated ? (
                                <rect
                                  key={`hit-${slot.date}`}
                                  x={index * step}
                                  y={0}
                                  width={step}
                                  height={chartHeight}
                                  fill="transparent"
                                  className="cursor-pointer"
                                  onClick={(event) =>
                                    handleSlotTap(event, chart.tagged[index])
                                  }
                                />
                              ) : null
                            )}
                          </svg>
                          <div className="absolute inset-x-0 bottom-0 pb-2">
                            <div
                              className="relative"
                              style={{ height: `${TIMELINE_TRACK_HEIGHT}px` }}
                            >
                              {timelineLabels}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="pointer-events-none absolute right-0 -mr-1 top-0 h-full w-3 bg-linear-to-l from-surface/90 to-transparent" />
                  </div>

                  <div className="rounded-r-lg w-16 shrink-0 relative">
                    <div
                      className="absolute inset-x-0 px-1"
                      style={{
                        top: `${PLOT_TOP_PX}px`,
                        height: `${chartHeight}px`,
                      }}
                    >
                      {chart.ticks.map((tick) => (
                        <div
                          key={tick.y}
                          className="absolute right-2 text-sm font-semibold text-foreground/70 tracking-tight text-right"
                          style={{
                            top: `${tick.y}px`,
                            transform: 'translateY(-50%)',
                          }}
                        >
                          {tick.value}
                        </div>
                      ))}
                      {currentPoint && (
                        <div
                          className="absolute right-0.5 px-2 py-1 rounded-lg text-[12px] font-bold text-primary-foreground bg-accent-red shadow-md flex items-center justify-center leading-none whitespace-nowrap"
                          style={{
                            top: `${currentPoint.y}px`,
                            transform: 'translateY(-50%)',
                          }}
                        >
                          <span>
                            {currentPoint.value}
                            <span className="text-[10px] font-semibold opacity-90">
                              {' '}
                              bpm
                            </span>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center gap-2 px-6 text-center">
                  <HeartRateIcon size={28} className="text-muted" />
                  <p className="text-foreground text-sm font-medium">
                    No resting heart rate in this window
                  </p>
                  <p className="text-muted text-xs max-w-xs">
                    Log a morning reading
                    {sync.status !== HealthConnectStatus.UNAVAILABLE
                      ? ` or connect ${healthSourceName}`
                      : ''}{' '}
                    to extend your trend.
                  </p>
                </div>
              )}
              {family === 'estimated' && chart && (
                <p className="px-4 pb-2 text-[11px] text-muted">
                  Estimated from your watch&apos;s lowest hourly average — it
                  reads a few beats above a true resting measurement, so compare
                  it only with itself.
                </p>
              )}

              <TrackerSelectionCard
                isOpen={Boolean(selectedKey && retainedEntry)}
                topPx={PLOT_TOP_PX}
                actionLabel={isMonthMode ? null : 'Tap to edit reading'}
                onAction={
                  isMonthMode || !retainedKey
                    ? undefined
                    : () => openReadingForDay(retainedKey)
                }
                ariaLabel="Selected resting heart rate"
              >
                <p className="text-muted text-[11px]">
                  {retainedKey
                    ? // The closing card outlives a switch from days to months.
                      retainedKey.length === MONTH_KEY_LENGTH
                      ? formatMonthLabel(retainedKey)
                      : formatDateLabel(retainedKey, {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                        })
                    : ''}
                </p>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="text-foreground text-xl font-bold">
                    {retainedEntry?.restingHr ?? '—'}
                    <span className="text-xs font-medium text-muted"> bpm</span>
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {isMonthMode && retainedEntry?.count != null && (
                      <TrackerCardMetric
                        label="Readings"
                        value={retainedEntry.count}
                      />
                    )}
                    {previousDelta && (
                      <TrackerCardMetric
                        label={
                          previousDelta.spanDays > 1
                            ? `vs prev (${previousDelta.spanDays}d)`
                            : 'vs prev'
                        }
                        value={formatSignedBpm(previousDelta.delta)}
                      />
                    )}
                    {weekDeviation != null && (
                      <TrackerCardMetric
                        label="vs 7d avg"
                        value={formatSignedBpm(weekDeviation)}
                      />
                    )}
                    {rawEntry?.avgHr != null && (
                      <TrackerCardMetric
                        label="Day avg"
                        value={`${rawEntry.avgHr}`}
                      />
                    )}
                    {rawEntry?.maxHr != null && (
                      <TrackerCardMetric
                        label="Max"
                        value={`${rawEntry.maxHr}`}
                      />
                    )}
                  </div>
                </div>
              </TrackerSelectionCard>
            </div>

            {todayEntry &&
              (todayEntry.avgHr != null || todayEntry.maxHr != null) && (
                <div className="mx-4 my-3 grid grid-cols-3 gap-3 rounded-xl bg-surface-highlight/50 p-3 text-center shrink-0">
                  <div>
                    <p className="text-muted text-[11px] uppercase tracking-wide">
                      Today avg
                    </p>
                    <p className="text-foreground font-semibold">
                      {todayEntry.avgHr ?? '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted text-[11px] uppercase tracking-wide">
                      Min
                    </p>
                    <p className="text-foreground font-semibold">
                      {todayEntry.minHr ?? '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted text-[11px] uppercase tracking-wide">
                      Max
                    </p>
                    <p className="text-foreground font-semibold">
                      {todayEntry.maxHr ?? '—'}
                    </p>
                  </div>
                </div>
              )}
          </>
        )}
      </div>
    </ModalShell>
  );
};

export default HeartRateTrackerModal;
