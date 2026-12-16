import React, { memo, useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Footprints,
  Info,
  Link2,
  Map as MapIcon,
  RefreshCw,
  Target,
} from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { useUnits } from '../../../hooks/useUnits';
import {
  calculateCaloriesFromSteps,
  calculateStepAverages,
} from '../../../utils/calculations/steps';
import { getTodayDateKey } from '../../../utils/data/dateKeys';
import { formatPanelDate } from '../../../utils/visuals/trackerHelpers';
import { HealthConnectStatus } from '../../../constants/health/healthSources';
import { CardStatMetric, CardStatSplit } from '../common/CardStatSplit';

const INITIAL_HISTORY_DAYS = 7;

const toDateKey = (value) => {
  if (value == null) return null;
  const normalized = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? normalized : null;
};

/**
 * In-tab Steps Hub rendered below the persistent Activity top bar.
 * Surfaces today's step summary, 7d/30d averages, quick actions, and recent
 * logged days while delegating charts/logging to StepTrackerModal.
 */
export const StepsHubScreen = memo(function StepsHubScreen({
  userData,
  stepEntries,
  stepGoal,
  liveStepData,
  healthConnectStatus,
  healthConnectLoading,
  onConnectHealth,
  onRefreshSteps,
  onOpenStepTracker,
  onOpenCalorieMap,
  onOpenStepsInfo,
  onOpenStepGoalPicker,
  onOpenActivityCalendar,
}) {
  const units = useUnits();
  const [showAllHistory, setShowAllHistory] = useState(false);

  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      stepEntries: state.stepEntries ?? [],
      stepGoal: state.stepGoal ?? 10000,
    }),
    shallow
  );

  const resolvedUserData = userData ?? store.userData;
  const resolvedStepEntries = stepEntries ?? store.stepEntries;
  const resolvedStepGoal = Number(stepGoal ?? store.stepGoal) || 10000;
  const todayDateKey = getTodayDateKey();

  const isConnected = healthConnectStatus === HealthConnectStatus.CONNECTED;
  const isDisconnectedOrError =
    healthConnectStatus === HealthConnectStatus.DISCONNECTED ||
    healthConnectStatus === HealthConnectStatus.ERROR;

  const todayEntry = useMemo(
    () =>
      Array.isArray(resolvedStepEntries)
        ? resolvedStepEntries.find(
            (entry) => toDateKey(entry?.date) === todayDateKey
          )
        : null,
    [resolvedStepEntries, todayDateKey]
  );

  const todaySteps =
    isConnected && liveStepData?.stepCount != null
      ? Math.max(0, Math.round(Number(liveStepData.stepCount) || 0))
      : Math.max(0, Math.round(Number(todayEntry?.steps) || 0));

  const todayBurn =
    todaySteps > 0
      ? Math.round(calculateCaloriesFromSteps(todaySteps, resolvedUserData))
      : 0;

  const floorsClimbed =
    isConnected && Number(liveStepData?.flightsClimbed) > 0
      ? Math.round(Number(liveStepData.flightsClimbed))
      : 0;
  const distanceMeters =
    isConnected && Number(liveStepData?.distanceMeters) > 0
      ? Number(liveStepData.distanceMeters)
      : 0;

  const goalPercent =
    resolvedStepGoal > 0
      ? Math.round((todaySteps / resolvedStepGoal) * 100)
      : 0;
  const isGoalMet = resolvedStepGoal > 0 && todaySteps >= resolvedStepGoal;

  const averages = useMemo(
    () => calculateStepAverages(resolvedStepEntries, todayDateKey),
    [resolvedStepEntries, todayDateKey]
  );
  const avg7d = averages.find((item) => item.windowKey === '7d') ?? null;
  const avg30d = averages.find((item) => item.windowKey === '30d') ?? null;

  const sortedHistory = useMemo(() => {
    if (!Array.isArray(resolvedStepEntries)) return [];
    return resolvedStepEntries
      .filter((entry) => toDateKey(entry?.date) != null)
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [resolvedStepEntries]);

  const visibleHistory = showAllHistory
    ? sortedHistory
    : sortedHistory.slice(0, INITIAL_HISTORY_DAYS);

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions card */}
      <div className="bg-surface rounded-2xl p-6 border border-border shadow-lg">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Footprints
              className="text-accent-green shrink-0"
              size={28}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h2 className="text-xl md:text-2xl font-bold text-foreground leading-tight">
                Steps
              </h2>
              <p className="text-muted text-sm truncate">
                Goal: {resolvedStepGoal.toLocaleString()} steps
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenActivityCalendar && (
              <button
                type="button"
                onClick={() => onOpenActivityCalendar()}
                aria-label="Open steps calendar"
                title="Open steps calendar"
                className="p-2 rounded-lg border border-border/60 bg-surface-highlight/40 text-muted transition-colors pressable-inline focus-ring md:hover:text-foreground md:hover:bg-surface-highlight"
              >
                <Calendar size={18} aria-hidden="true" />
              </button>
            )}
            {onOpenStepsInfo && (
              <button
                type="button"
                onClick={onOpenStepsInfo}
                aria-label="About step calories"
                className="p-2 rounded-lg border border-border/60 bg-surface-highlight/40 text-muted transition-colors pressable-inline focus-ring md:hover:text-foreground md:hover:bg-surface-highlight"
              >
                <Info size={18} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenStepTracker}
              className="bg-primary text-primary-foreground px-4 py-2 rounded-lg flex items-center gap-1.5 font-semibold text-sm transition-all press-feedback focus-ring md:hover:brightness-110"
            >
              <BarChart3 size={18} aria-hidden="true" />
              <span>Tracker</span>
            </button>
          </div>
        </div>

        {/* Quick actions strip */}
        <div className="mt-4 pt-4 border-t border-border/60 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenStepTracker}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight/50 px-3 py-2 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
          >
            <BarChart3
              size={14}
              className="text-accent-blue"
              aria-hidden="true"
            />
            Charts &amp; Log
          </button>
          {onOpenCalorieMap && (
            <button
              type="button"
              onClick={onOpenCalorieMap}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight/50 px-3 py-2 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
            >
              <MapIcon
                size={14}
                className="text-accent-blue"
                aria-hidden="true"
              />
              Calorie Map
            </button>
          )}
          {onOpenStepGoalPicker && (
            <button
              type="button"
              onClick={onOpenStepGoalPicker}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight/50 px-3 py-2 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
            >
              <Target
                size={14}
                className="text-accent-green"
                aria-hidden="true"
              />
              Step Goal
            </button>
          )}
          {isConnected && onRefreshSteps && (
            <button
              type="button"
              onClick={onRefreshSteps}
              disabled={healthConnectLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight/50 px-3 py-2 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight disabled:opacity-50"
            >
              <RefreshCw
                size={14}
                className={healthConnectLoading ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              Refresh
            </button>
          )}
          {isDisconnectedOrError && onConnectHealth && (
            <button
              type="button"
              onClick={onConnectHealth}
              disabled={healthConnectLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent-blue/30 bg-accent-blue/10 px-3 py-2 text-xs font-semibold text-accent-blue transition-colors pressable-inline focus-ring md:hover:bg-accent-blue/20 disabled:opacity-50"
            >
              <Link2 size={14} aria-hidden="true" />
              {healthConnectLoading ? 'Connecting...' : 'Connect Health'}
            </button>
          )}
        </div>
      </div>

      {/* Today & Averages card */}
      <div className="bg-surface rounded-2xl p-5 border border-border shadow-lg space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Today
            </p>
            <p
              className={`text-3xl font-black tabular-nums leading-tight mt-0.5 ${
                isGoalMet ? 'text-accent-green' : 'text-accent-blue'
              }`}
            >
              {todaySteps.toLocaleString()}
              <span className="text-sm font-normal text-muted ml-1.5">
                steps
              </span>
            </p>
          </div>
          <div className="text-right">
            <p
              className={`text-sm font-bold tabular-nums ${
                isGoalMet ? 'text-accent-green' : 'text-accent-blue'
              }`}
            >
              {goalPercent}% of goal
            </p>
            <p className="text-xs text-muted tabular-nums mt-0.5">
              ~{units.energy.value(todayBurn, { grouping: false })}{' '}
              {units.energy.unit} burn
            </p>
          </div>
        </div>

        {resolvedStepGoal > 0 && (
          <div className="w-full bg-surface-highlight rounded-full h-2 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                isGoalMet ? 'bg-accent-green' : 'bg-accent-blue'
              }`}
              style={{
                width: `${Math.min(100, (todaySteps / resolvedStepGoal) * 100)}%`,
              }}
            />
          </div>
        )}

        {(floorsClimbed > 0 || distanceMeters > 0) && (
          <div className="flex flex-wrap gap-3 text-xs text-muted">
            {distanceMeters > 0 && (
              <span>
                Distance:{' '}
                <span className="font-semibold text-foreground tabular-nums">
                  {units.distance.format(distanceMeters / 1000, { digits: 2 })}
                </span>
              </span>
            )}
            {floorsClimbed > 0 && (
              <span>
                Floors:{' '}
                <span className="font-semibold text-foreground tabular-nums">
                  {floorsClimbed.toLocaleString()}
                </span>
              </span>
            )}
          </div>
        )}

        <CardStatSplit
          className="pt-3 border-t border-border/50"
          left={
            <CardStatMetric
              label="7-day avg"
              value={avg7d ? avg7d.averageSteps.toLocaleString() : '—'}
              unit={avg7d ? 'steps' : null}
              valueClass={avg7d ? 'text-foreground' : 'text-muted/70'}
            />
          }
          right={
            <CardStatMetric
              label="30-day avg"
              value={avg30d ? avg30d.averageSteps.toLocaleString() : '—'}
              unit={avg30d ? 'steps' : null}
              valueClass={avg30d ? 'text-foreground' : 'text-muted/70'}
            />
          }
        />
      </div>

      {/* Recent History card */}
      <div className="bg-surface rounded-2xl p-5 border border-border shadow-lg">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h3 className="text-lg font-bold text-foreground">Recent History</h3>
          {sortedHistory.length > 0 && (
            <span className="text-xs text-muted tabular-nums">
              {sortedHistory.length}{' '}
              {sortedHistory.length === 1 ? 'day' : 'days'}
            </span>
          )}
        </div>

        {visibleHistory.length > 0 ? (
          <div className="space-y-2.5">
            {visibleHistory.map((entry) => {
              const dateKey = toDateKey(entry.date);
              const steps = Math.max(0, Math.round(Number(entry.steps) || 0));
              const burn =
                steps > 0
                  ? Math.round(
                      calculateCaloriesFromSteps(steps, resolvedUserData)
                    )
                  : 0;
              const pct =
                resolvedStepGoal > 0
                  ? Math.round((steps / resolvedStepGoal) * 100)
                  : 0;
              const hitGoal = resolvedStepGoal > 0 && steps >= resolvedStepGoal;

              return (
                <button
                  key={dateKey}
                  type="button"
                  onClick={onOpenStepTracker}
                  className="w-full text-left bg-surface-highlight/50 rounded-xl px-4 py-3 border border-border/50 flex items-center justify-between gap-3 transition-colors pressable-card focus-ring md:hover:bg-surface-highlight"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {formatPanelDate(dateKey)}
                    </p>
                    <p className="text-xs text-muted tabular-nums mt-0.5">
                      ~{units.energy.value(burn, { grouping: false })}{' '}
                      {units.energy.unit}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-base font-bold text-foreground tabular-nums">
                      {steps.toLocaleString()}
                    </p>
                    <span
                      className={`inline-block text-[11px] font-semibold tabular-nums ${
                        hitGoal ? 'text-accent-green' : 'text-muted'
                      }`}
                    >
                      {pct}%
                    </span>
                  </div>
                </button>
              );
            })}

            {sortedHistory.length > INITIAL_HISTORY_DAYS && (
              <button
                type="button"
                onClick={() => setShowAllHistory((prev) => !prev)}
                className="w-full rounded-xl border border-border bg-surface-highlight/40 py-2.5 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
              >
                {showAllHistory
                  ? 'Show recent days'
                  : `Show all ${sortedHistory.length} days`}
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenStepTracker}
            className="w-full rounded-xl border border-dashed border-border bg-surface-highlight/30 px-4 py-5 text-center transition-colors pressable-card focus-ring md:hover:bg-surface-highlight/50"
          >
            <p className="text-sm font-bold text-foreground">
              No step entries logged yet
            </p>
            <p className="text-xs text-muted mt-1">
              Open Step Tracker to log or view step history
            </p>
          </button>
        )}
      </div>
    </div>
  );
});
