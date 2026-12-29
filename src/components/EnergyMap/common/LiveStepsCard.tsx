import {
  AlertCircle,
  ChartColumn,
  ChevronRight,
  Info,
  Link2,
  Loader2,
  Map as MapIcon,
  RefreshCw,
} from 'lucide-react';
import { StepsIcon } from '../../../constants/appearance/appIcons.ts';
import {
  HealthConnectStatus,
  getHealthSourceName,
} from '../../../constants/health/healthSources.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { CardHintAnchor, CardHintFooter } from './CardHint.tsx';
import type { KeyboardEvent } from 'react';
import type {
  BreakdownRequest,
  useCalorieTargetAndBreakdown,
} from '../../../hooks/useCalorieTargetAndBreakdown.ts';

interface WeeklySteps {
  days: {
    dateKey: string;
    steps: number;
    isToday: boolean;
    goalMet: boolean;
  }[];
  averageSteps: number;
  goalHitDays: number;
  maxSteps: number;
}

interface LiveStepsCardProps {
  liveStepData?: ReturnType<
    typeof useCalorieTargetAndBreakdown
  >['liveStepData'];
  healthConnectStatus?: string;
  healthConnectLoading?: boolean;
  healthConnectError?: string | null;
  isTarget?: boolean;
  onConnectHealth?: () => void;
  onRefreshSteps?: () => void;
  onOpenBreakdown?: (request: BreakdownRequest) => void;
  onOpenStepTracker?: () => void;
  onOpenStepTrackerShortcut?: (() => void) | null;
  onOpenCalorieMap?: (() => void) | null;
  showUnavailableFallback?: boolean;
  fallbackStepCount?: number;
  fallbackStepCalories?: number;
  fallbackDistanceKm?: number;
  liveDistanceKm?: number;
  liveStepCalories?: number;
  weeklySteps?: WeeklySteps | null;
  stepGoal?: number;
  variant?: 'default' | 'activity';
  className?: string;
  footerActionLabel?: string | null;
  hintSeen?: boolean;
  onHintSeen?: (() => void) | null;
}

const formatLastSynced = (date: Date | null) => {
  if (!date) return '';
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);

  if (diffMins < 1) return 'Just now';
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return date.toLocaleDateString();
};

const CalorieMapShortcutButton = ({
  onOpenCalorieMap,
  roundedClass = 'rounded-lg',
}: {
  onOpenCalorieMap?: (() => void) | null;
  roundedClass?: string;
}) => {
  if (!onOpenCalorieMap) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpenCalorieMap();
      }}
      className={`shrink-0 p-2 text-muted ${roundedClass} border border-border/60 bg-surface-highlight/40 transition-colors focus-ring md:hover:text-foreground md:hover:bg-border/60 active:scale-100!`}
      aria-label="Open Calorie Map"
      title="Calorie Map"
    >
      <MapIcon size={18} aria-hidden="true" />
    </button>
  );
};

const StepTrackerShortcutButton = ({
  onOpenStepTracker,
}: {
  onOpenStepTracker?: (() => void) | null;
}) => {
  if (!onOpenStepTracker) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpenStepTracker();
      }}
      aria-label="Open step tracker"
      title="Step tracker"
      className="shrink-0 px-3.5 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold transition-all inline-flex items-center justify-center gap-2 press-feedback focus-ring md:hover:brightness-110"
    >
      <ChartColumn size={20} aria-hidden="true" />
    </button>
  );
};

const ActivityStepsWeeklyStrip = ({
  weeklySteps,
  stepGoal,
}: {
  weeklySteps: WeeklySteps | null;
  stepGoal: number;
}) => {
  if (!Array.isArray(weeklySteps?.days) || weeklySteps.days.length !== 7) {
    return null;
  }

  let rightCaption = 'No steps this week';
  if (weeklySteps.averageSteps > 0) {
    rightCaption =
      stepGoal > 0
        ? `Avg ${weeklySteps.averageSteps.toLocaleString()}/d · ${weeklySteps.goalHitDays}/7 goal`
        : `Avg ${weeklySteps.averageSteps.toLocaleString()}/d`;
  }

  return (
    <div className="mt-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-xs font-medium text-muted/80 leading-none">
          Last 7d
        </span>
        <div className="flex items-center gap-1.5">
          {weeklySteps.days.map((day) => {
            const heightPct =
              day.steps > 0
                ? Math.min(
                    100,
                    Math.max(
                      25,
                      Math.round((day.steps / weeklySteps.maxSteps) * 100)
                    )
                  )
                : 0;

            return (
              <div
                key={day.dateKey}
                className={`w-2.5 h-4 rounded-[3px] overflow-hidden flex items-end ${
                  day.isToday
                    ? 'bg-surface-highlight'
                    : 'bg-surface-highlight/55'
                }`}
                title={`${day.dateKey}: ${day.steps.toLocaleString()} steps`}
              >
                {day.steps > 0 && (
                  <div
                    className={`w-full rounded-[2px] transition-all duration-300 ${
                      day.goalMet ? 'bg-accent-green' : 'bg-accent-blue'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
      <span className="text-sm text-muted tabular-nums truncate">
        {rightCaption}
      </span>
    </div>
  );
};

/**
 * Live Steps Hero Card — shows current step data from Health Connect / Apple
 * Health, and returns null when no platform step tracker is available (unless
 * `showUnavailableFallback` is enabled for the Activity screen).
 */
export const LiveStepsCard = ({
  liveStepData,
  healthConnectStatus,
  healthConnectLoading,
  healthConnectError,
  isTarget = false,
  onConnectHealth,
  onRefreshSteps,
  onOpenBreakdown,
  onOpenStepTracker,
  onOpenStepTrackerShortcut = null,
  onOpenCalorieMap = null,
  showUnavailableFallback = false,
  fallbackStepCount = 0,
  fallbackStepCalories = 0,
  fallbackDistanceKm = 0,
  liveDistanceKm = 0,
  liveStepCalories = 0,
  weeklySteps = null,
  stepGoal = 10000,
  variant = 'default',
  className = 'mb-4',
  footerActionLabel = null,
  hintSeen = false,
  onHintSeen = null,
}: LiveStepsCardProps) => {
  const { energy, distance } = useUnits();
  const isActivityVariant = variant === 'activity';
  const isConnected = healthConnectStatus === HealthConnectStatus.CONNECTED;
  const isUnavailable =
    healthConnectStatus === HealthConnectStatus.UNAVAILABLE ||
    healthConnectStatus === undefined;
  const isNotInstalled =
    healthConnectStatus === HealthConnectStatus.NOT_INSTALLED;
  const isDisconnected =
    healthConnectStatus === HealthConnectStatus.DISCONNECTED;
  const isConnecting = healthConnectStatus === HealthConnectStatus.CONNECTING;
  const hasError = healthConnectStatus === HealthConnectStatus.ERROR;
  // "Health Connect" on Android, "Apple Health" on iOS. Single source of the
  // brand name (constants/health/healthSources.ts), so the copy cannot drift.
  const healthSourceName = getHealthSourceName();

  // On ActivityScreen, fall back to a recorded-steps hero when no
  // platform step tracker is available so all three Activity pillars stay visible.
  if (isUnavailable) {
    if (!showUnavailableFallback) {
      return null;
    }

    const steps = Math.max(0, Math.round(Number(fallbackStepCount) || 0));
    const stepBurn = Math.max(0, Math.round(Number(fallbackStepCalories) || 0));
    const stepDistanceKm = Math.max(0, Number(fallbackDistanceKm) || 0);
    const handleFallbackActivate = () => {
      onHintSeen?.();
      onOpenStepTracker?.();
    };
    const handleFallbackKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleFallbackActivate();
      }
    };

    if (isActivityVariant) {
      const percent = stepGoal > 0 ? Math.round((steps / stepGoal) * 100) : 0;
      const isGoalMet = stepGoal > 0 && steps >= stepGoal;
      const subtitle =
        steps > 0
          ? stepDistanceKm > 0
            ? `≈ ${distance.format(stepDistanceKm, { digits: 1 })} · ${energy.value(stepBurn, { grouping: false })} ${energy.unit}`
            : `≈ ${energy.value(stepBurn, { grouping: false })} ${energy.unit}`
          : 'No steps recorded today';

      return (
        <div
          role="button"
          tabIndex={0}
          onClick={handleFallbackActivate}
          onKeyDown={handleFallbackKeyDown}
          className={`w-full bg-surface rounded-2xl p-5 border text-left md:hover:border-accent-green/40 transition-all focus-ring cursor-pointer active:scale-[0.99] shadow-lg activity-hero-card activity-hero-card-steps ${
            isTarget ? 'border-accent-blue/40' : 'border-border'
          } ${className}`}
        >
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-3 min-w-0">
              <StepsIcon
                className="text-accent-green shrink-0"
                size={24}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-foreground font-bold text-lg leading-tight">
                    Today&apos;s Steps
                  </h2>
                  <CardHintAnchor
                    show={hintSeen}
                    hintKey={CARD_HINT_KEYS.ACTIVITY_STEPS}
                    size={14}
                    gap={0}
                  />
                  {isTarget && (
                    <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue leading-none">
                      Active
                    </span>
                  )}
                </div>
                <p className="text-muted text-sm truncate mt-0.5 tabular-nums">
                  {subtitle}
                </p>
              </div>
            </div>
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-2 shrink-0"
            >
              <StepTrackerShortcutButton
                onOpenStepTracker={onOpenStepTrackerShortcut}
              />
            </div>
          </div>

          <div className="flex items-baseline justify-between gap-3">
            <p
              className={`font-extrabold text-3xl tabular-nums leading-none ${
                steps > 0 ? 'text-foreground' : 'text-muted/70'
              }`}
            >
              {steps.toLocaleString()}
              {stepGoal > 0 ? (
                <span className="text-sm font-normal text-muted ml-1.5">
                  / {stepGoal.toLocaleString()} steps
                </span>
              ) : (
                <span className="text-sm font-normal text-muted ml-1.5">
                  steps
                </span>
              )}
            </p>
            {stepGoal > 0 && (
              <p
                className={`text-sm font-semibold tabular-nums leading-none shrink-0 ${
                  steps > 0
                    ? isGoalMet
                      ? 'text-accent-green'
                      : 'text-accent-blue'
                    : 'text-muted'
                }`}
              >
                {percent}%
              </p>
            )}
          </div>

          {stepGoal > 0 ? (
            <div className="mt-1.5 min-h-[calc(1rem*var(--font-scale))] flex items-center">
              <div className="w-full bg-surface-highlight/80 rounded-full h-2 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isGoalMet ? 'bg-accent-green' : 'bg-accent-blue'
                  }`}
                  style={{
                    width: `${Math.min(100, (steps / stepGoal) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ) : (
            <p className="text-muted text-xs mt-1.5">Steps today</p>
          )}

          <ActivityStepsWeeklyStrip
            weeklySteps={weeklySteps}
            stepGoal={stepGoal}
          />

          <CardHintFooter
            show={!hintSeen}
            hintKey={CARD_HINT_KEYS.ACTIVITY_STEPS}
            className="flex items-center justify-between pt-3 gap-2"
          >
            <span className="text-muted text-xs">View step history</span>
            <span className="inline-flex items-center gap-0.5 text-accent-blue text-xs font-medium shrink-0">
              <span>{footerActionLabel ?? 'Steps hub'}</span>
              <ChevronRight size={14} aria-hidden="true" />
            </span>
          </CardHintFooter>
        </div>
      );
    }

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenStepTracker?.()}
        onKeyDown={handleFallbackKeyDown}
        className={`w-full bg-surface rounded-2xl p-5 border text-left md:hover:border-accent-blue/40 transition-all focus-ring cursor-pointer active:scale-[0.99] shadow-lg ${
          isTarget ? 'border-accent-blue/40' : 'border-border'
        } ${className}`}
      >
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-accent-green/15 rounded-xl shrink-0">
              <StepsIcon className="text-accent-green" size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-foreground font-bold text-lg">
                  Today&apos;s Steps
                </h2>
                {isTarget && (
                  <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue leading-none">
                    Active
                  </span>
                )}
              </div>
              <p className="text-muted text-sm mt-0.5">
                {stepBurn > 0
                  ? `~${energy.value(stepBurn, { grouping: false })} ${energy.unit} step burn`
                  : 'Track daily steps'}
              </p>
            </div>
          </div>
          <div onClick={(e) => e.stopPropagation()} className="flex gap-2">
            <CalorieMapShortcutButton onOpenCalorieMap={onOpenCalorieMap} />
          </div>
        </div>

        <div className="flex items-baseline justify-between gap-3">
          <p
            className={`font-bold text-2xl tabular-nums leading-tight ${
              stepGoal > 0 && steps >= stepGoal
                ? 'text-accent-green'
                : 'text-accent-blue'
            }`}
          >
            {steps.toLocaleString()}
            <span className="text-sm font-normal text-muted ml-1.5">steps</span>
          </p>
          {stepGoal > 0 && (
            <p
              className={`text-sm font-semibold tabular-nums ${
                steps >= stepGoal ? 'text-accent-green' : 'text-accent-blue'
              }`}
            >
              {Math.round((steps / stepGoal) * 100)}%
            </p>
          )}
        </div>

        {stepGoal > 0 && (
          <div className="mt-2">
            <div className="w-full bg-surface-highlight rounded-full h-2 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  steps >= stepGoal ? 'bg-accent-green' : 'bg-accent-blue'
                }`}
                style={{
                  width: `${Math.min(100, (steps / stepGoal) * 100)}%`,
                }}
              />
            </div>
            <p className="text-muted text-xs tabular-nums mt-1.5">
              Goal: {stepGoal.toLocaleString()} steps
            </p>
          </div>
        )}

        <div className="flex items-center justify-between mt-3 pt-3 border-t border-border/50 gap-2">
          <span className="text-muted text-xs">Tap to view step history</span>
          <span className="inline-flex items-center gap-1 text-accent-blue/80 text-xs tracking-wide shrink-0">
            <span>{footerActionLabel ?? 'Step tracker'}</span>
            <ChevronRight size={14} className="text-muted" aria-hidden="true" />
          </span>
        </div>
      </div>
    );
  }

  if (isNotInstalled) {
    return (
      <div
        className={`${
          isActivityVariant
            ? 'bg-surface rounded-2xl p-5 border border-border shadow-lg activity-hero-card activity-hero-card-steps'
            : 'bg-linear-to-br from-surface-highlight/80 to-surface/80 rounded-2xl p-5 border border-border/50'
        } ${className}`}
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-3">
            {isActivityVariant ? (
              <AlertCircle
                className="text-accent-amber shrink-0"
                size={24}
                aria-hidden="true"
              />
            ) : (
              <div className="p-2 bg-accent-amber/20 rounded-xl">
                <AlertCircle className="text-accent-amber" size={24} />
              </div>
            )}
            <div>
              <h2 className="text-foreground font-semibold text-base">
                Health Connect Required
              </h2>
              <p className="text-muted text-sm">
                Install Health Connect to track your steps
              </p>
            </div>
          </div>
          {isActivityVariant ? (
            <StepTrackerShortcutButton
              onOpenStepTracker={onOpenStepTrackerShortcut}
            />
          ) : (
            <CalorieMapShortcutButton onOpenCalorieMap={onOpenCalorieMap} />
          )}
        </div>
        <p className="text-muted text-sm mb-3">
          Health Connect syncs steps from your phone, smartwatch, and fitness
          apps like Garmin, Fitbit, Samsung Health, and more.
        </p>
        <a
          href="https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg font-medium text-sm transition-all press-feedback focus-ring md:hover:brightness-110"
        >
          <Link2 size={16} />
          Get Health Connect
        </a>
      </div>
    );
  }

  // Disconnected - prompt to connect
  if (isDisconnected || hasError) {
    return (
      <div
        className={`${
          isActivityVariant
            ? 'bg-surface rounded-2xl p-5 border border-border shadow-lg activity-hero-card activity-hero-card-steps'
            : 'bg-linear-to-br from-surface-highlight/80 to-surface/80 rounded-2xl p-5 border border-border/50'
        } ${className}`}
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-3 flex-1">
            {isActivityVariant ? (
              <StepsIcon
                className="text-accent-green shrink-0"
                size={24}
                aria-hidden="true"
              />
            ) : (
              <div className="p-2 bg-accent-blue/20 rounded-xl">
                <StepsIcon className="text-accent-blue" size={24} />
              </div>
            )}
            <div className="flex-1">
              <h2 className="text-foreground font-semibold text-base">
                Track Your Steps
              </h2>
              <p className="text-muted text-sm">
                Connect to see your real step count
              </p>
            </div>
          </div>
          {isActivityVariant ? (
            <StepTrackerShortcutButton
              onOpenStepTracker={onOpenStepTrackerShortcut}
            />
          ) : (
            <CalorieMapShortcutButton onOpenCalorieMap={onOpenCalorieMap} />
          )}
        </div>
        {hasError && healthConnectError && (
          <p className="text-accent-red text-sm mb-3 flex items-center gap-1.5">
            <AlertCircle size={14} />
            {healthConnectError}
          </p>
        )}
        <p className="text-muted text-sm mb-3">
          {`Sync steps from your phone, wearables and fitness apps via ${healthSourceName}.`}
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onConnectHealth}
            disabled={healthConnectLoading}
            className="inline-flex items-center gap-2 px-4 py-2 bg-primary disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground rounded-lg font-medium text-sm transition-all press-feedback focus-ring md:hover:brightness-110"
          >
            {healthConnectLoading ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Link2 size={16} />
            )}
            {healthConnectLoading ? 'Connecting...' : 'Connect Health Data'}
          </button>
          {showUnavailableFallback && onOpenStepTracker && (
            <button
              type="button"
              onClick={onOpenStepTracker}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-surface-highlight/50 text-foreground text-sm font-medium transition-colors focus-ring press-feedback md:hover:bg-border/60"
            >
              {footerActionLabel ? 'Open Hub' : 'Step Tracker'}
              <ChevronRight size={15} className="text-muted" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // Connecting state
  if (isConnecting) {
    return (
      <div
        className={`${
          isActivityVariant
            ? 'bg-surface rounded-2xl p-5 border border-accent-blue/30 shadow-lg activity-hero-card activity-hero-card-steps'
            : 'bg-linear-to-br from-accent-blue/15 to-surface/80 rounded-2xl p-5 border border-accent-blue/30'
        } ${className}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Loader2 className="text-accent-blue animate-spin" size={24} />
            <span className="text-foreground font-medium">
              {`Connecting to ${healthSourceName}...`}
            </span>
          </div>
          {isActivityVariant ? (
            <StepTrackerShortcutButton
              onOpenStepTracker={onOpenStepTrackerShortcut}
            />
          ) : (
            <CalorieMapShortcutButton onOpenCalorieMap={onOpenCalorieMap} />
          )}
        </div>
      </div>
    );
  }

  // Connected with live data
  if (isConnected && liveStepData) {
    const {
      stepCount,
      flightsClimbed,
      targetCalories,
      breakdown,
      difference,
      lastSynced,
    } = liveStepData;
    const floorsClimbed =
      Number.isFinite(Number(flightsClimbed)) && Number(flightsClimbed) > 0
        ? Math.round(Number(flightsClimbed))
        : 0;

    const handleCardActivate = () => {
      onHintSeen?.();
      onOpenStepTracker?.();
    };
    const handleCardKeyDown = (event: KeyboardEvent) => {
      if (event.target !== event.currentTarget) {
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleCardActivate();
      }
    };

    if (isActivityVariant) {
      const steps = Math.max(0, Math.round(Number(stepCount) || 0));
      const liveDistKm = Math.max(0, Number(liveDistanceKm) || 0);
      const liveBurn = Math.max(0, Math.round(Number(liveStepCalories) || 0));
      const hasSyncedDistance = Number(liveStepData.distanceMeters) > 0;
      const percent = stepGoal > 0 ? Math.round((steps / stepGoal) * 100) : 0;
      const isGoalMet = stepGoal > 0 && steps >= stepGoal;
      const syncStatusLabel = lastSynced
        ? `Synced ${formatLastSynced(lastSynced)}`
        : 'Live synced';
      const subtitleParts = [];
      if (steps > 0 && liveDistKm > 0) {
        subtitleParts.push(
          `${hasSyncedDistance ? '' : '≈ '}${distance.format(liveDistKm, { digits: 1 })}`
        );
      }
      if (steps > 0 && liveBurn > 0) {
        subtitleParts.push(
          `${energy.value(liveBurn, { grouping: false })} ${energy.unit}`
        );
      }
      if (floorsClimbed > 0) {
        subtitleParts.push(
          `${floorsClimbed.toLocaleString()} ${floorsClimbed === 1 ? 'floor' : 'floors'}`
        );
      }
      const subtitleText =
        subtitleParts.length > 0
          ? subtitleParts.join(' · ')
          : 'No steps synced yet';

      return (
        <div
          role="button"
          tabIndex={0}
          onClick={handleCardActivate}
          onKeyDown={handleCardKeyDown}
          className={`w-full bg-surface rounded-2xl p-5 border text-left md:hover:border-accent-green/40 transition-all focus-ring cursor-pointer active:scale-[0.99] shadow-lg activity-hero-card activity-hero-card-steps ${
            isTarget ? 'border-accent-blue/40' : 'border-border'
          } ${className}`}
        >
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-3 min-w-0">
              <StepsIcon
                className="text-accent-green shrink-0"
                size={24}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-foreground font-bold text-lg leading-tight">
                    Today&apos;s Steps
                  </h2>
                  <CardHintAnchor
                    show={hintSeen}
                    hintKey={CARD_HINT_KEYS.ACTIVITY_STEPS}
                    size={14}
                    gap={0}
                  />
                  <span
                    className="w-2 h-2 bg-accent-green rounded-full animate-pulse shrink-0"
                    title={syncStatusLabel}
                    aria-label={syncStatusLabel}
                  />
                  {isTarget && (
                    <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue leading-none">
                      Active
                    </span>
                  )}
                </div>
                <p className="text-muted text-sm truncate mt-0.5 tabular-nums">
                  {subtitleText}
                </p>
              </div>
            </div>
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-2 shrink-0"
            >
              <StepTrackerShortcutButton
                onOpenStepTracker={onOpenStepTrackerShortcut}
              />
            </div>
          </div>

          <div className="flex items-baseline justify-between gap-3">
            <p
              className={`font-extrabold text-3xl tabular-nums leading-none ${
                steps > 0 ? 'text-foreground' : 'text-muted/70'
              }`}
            >
              {steps.toLocaleString()}
              {stepGoal > 0 ? (
                <span className="text-sm font-normal text-muted ml-1.5">
                  / {stepGoal.toLocaleString()} steps
                </span>
              ) : (
                <span className="text-sm font-normal text-muted ml-1.5">
                  steps
                </span>
              )}
            </p>
            {stepGoal > 0 && (
              <p
                className={`text-sm font-semibold tabular-nums leading-none shrink-0 ${
                  steps > 0
                    ? isGoalMet
                      ? 'text-accent-green'
                      : 'text-accent-blue'
                    : 'text-muted'
                }`}
              >
                {percent}%
              </p>
            )}
          </div>

          {stepGoal > 0 ? (
            <div className="mt-1.5 min-h-[calc(1rem*var(--font-scale))] flex items-center">
              <div className="w-full bg-surface-highlight/80 rounded-full h-2 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isGoalMet ? 'bg-accent-green' : 'bg-accent-blue'
                  }`}
                  style={{
                    width: `${Math.min(100, (steps / stepGoal) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ) : (
            <p className="text-muted text-xs mt-1.5">Steps today</p>
          )}

          <ActivityStepsWeeklyStrip
            weeklySteps={weeklySteps}
            stepGoal={stepGoal}
          />

          <CardHintFooter
            show={!hintSeen}
            hintKey={CARD_HINT_KEYS.ACTIVITY_STEPS}
            className="flex items-center justify-between pt-3 gap-2"
          >
            <span className="text-muted text-xs">View step history</span>
            <span className="inline-flex items-center gap-0.5 text-accent-blue text-xs font-medium shrink-0">
              <span>{footerActionLabel ?? 'Steps hub'}</span>
              <ChevronRight size={14} aria-hidden="true" />
            </span>
          </CardHintFooter>
        </div>
      );
    }

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenStepTracker?.()}
        onKeyDown={handleCardKeyDown}
        className={`w-full bg-surface rounded-2xl p-4 border text-left md:hover:border-accent-blue/40 transition-all focus-ring cursor-pointer active:scale-[0.99] ${
          isTarget ? 'border-accent-blue/40' : 'border-border'
        } ${className}`}
      >
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-foreground font-bold text-lg">
                Today&apos;s Steps
              </h2>
              {isTarget && (
                <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 text-accent-blue leading-none">
                  Active
                </span>
              )}
            </div>
            <p className="text-muted text-sm flex items-center gap-1.5 mt-0.5">
              <span className="w-1.5 h-1.5 bg-accent-blue rounded-full animate-pulse" />
              Synced {formatLastSynced(lastSynced)}
            </p>
          </div>
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center gap-2 shrink-0"
          >
            <CalorieMapShortcutButton onOpenCalorieMap={onOpenCalorieMap} />
            <button
              type="button"
              onClick={onRefreshSteps}
              disabled={healthConnectLoading}
              className="shrink-0 p-2 text-muted rounded-lg border border-border/60 bg-surface-highlight/40 transition-colors focus-ring md:hover:text-foreground md:hover:bg-border/60 disabled:opacity-50 disabled:cursor-not-allowed active:scale-100!"
              aria-label="Refresh steps"
            >
              <RefreshCw
                size={18}
                className={healthConnectLoading ? 'animate-spin' : ''}
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {/* Step Count (+ Floors when synced) */}
          <div className="bg-surface-highlight/60 rounded-2xl px-3 py-4 text-center flex items-center justify-center">
            {floorsClimbed > 0 ? (
              <div className="flex items-center justify-center gap-2.5 min-w-0">
                <div className="min-w-0">
                  <p
                    className={`font-bold text-2xl tabular-nums leading-tight ${
                      stepCount >= stepGoal
                        ? 'text-accent-green'
                        : 'text-accent-blue'
                    }`}
                  >
                    {stepCount.toLocaleString()}
                  </p>
                  <p className="text-muted text-sm leading-tight mt-0.5">
                    Steps
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="text-muted/70 text-lg font-bold leading-none select-none shrink-0"
                >
                  ·
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-2xl tabular-nums leading-tight text-foreground">
                    {floorsClimbed.toLocaleString()}
                  </p>
                  <p className="text-muted text-sm leading-tight mt-0.5">
                    {floorsClimbed === 1 ? 'Floor' : 'Floors'}
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <p
                  className={`font-bold text-2xl tabular-nums leading-tight ${
                    stepCount >= stepGoal
                      ? 'text-accent-green'
                      : 'text-accent-blue'
                  }`}
                >
                  {stepCount.toLocaleString()}
                </p>
                <p className="text-muted text-sm leading-tight mt-0.5">Steps</p>
              </div>
            )}
          </div>

          {/* Target Calories */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenBreakdown?.({
                steps: stepCount,
                stepMetrics: {
                  distanceMeters: liveStepData.distanceMeters ?? null,
                  flightsClimbed: liveStepData.flightsClimbed ?? null,
                },
                stepSource: 'tracked',
                stepSourceLabel: null,
                tefContext: liveStepData.tefContext,
                isToday: true,
              });
            }}
            className="bg-primary rounded-2xl px-3 py-4 text-center flex flex-col items-center justify-center relative pressable-card focus-ring md:hover:brightness-110 transition-all"
          >
            <Info
              size={14}
              className="absolute top-2.5 right-2.5 text-primary-foreground/75"
              aria-hidden="true"
            />
            <p className="text-primary-foreground text-2xl font-bold tabular-nums leading-tight">
              {energy.value(targetCalories)}
              <span className="text-sm font-medium text-primary-foreground/90 ml-1">
                {energy.unit}
              </span>
            </p>
            <p className="text-primary-foreground/90 text-xs font-medium mt-0.5">
              Target
            </p>
          </button>
        </div>

        {/* Step Goal Progress Bar */}
        {stepGoal > 0 && (
          <div className="mt-3">
            <div className="flex items-center justify-between mb-1">
              <p className="text-muted text-sm tabular-nums">
                Goal: {stepGoal.toLocaleString()} steps
              </p>
              <p
                className={`text-sm font-semibold tabular-nums ${
                  stepCount >= stepGoal
                    ? 'text-accent-green'
                    : 'text-accent-blue'
                }`}
              >
                {Math.round((stepCount / stepGoal) * 100)}%
              </p>
            </div>
            <div className="w-full bg-surface-highlight rounded-full h-2 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  stepCount >= stepGoal ? 'bg-accent-green' : 'bg-accent-blue'
                }`}
                style={{
                  width: `${Math.min(100, (stepCount / stepGoal) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between mt-2 pt-3 border-t border-border/50 gap-2">
          <p className="text-muted text-xs tabular-nums">
            TDEE: {energy.value(breakdown.total)} {energy.unit}
            {difference !== 0 && (
              <span className="ml-1 font-semibold text-muted">
                {energy.value(difference, { signed: true })} {energy.unit}
              </span>
            )}
          </p>
          <p className="inline-flex items-center gap-1 text-accent-blue/80 text-xs tracking-wide shrink-0">
            <span>{footerActionLabel ?? 'Tap to open step tracker'}</span>
            <ChevronRight size={14} className="text-muted" aria-hidden="true" />
          </p>
        </div>
      </div>
    );
  }

  // Fallback - loading initial state
  if (healthConnectLoading) {
    return (
      <div
        className={`${
          isActivityVariant
            ? 'bg-surface rounded-2xl p-5 border border-border shadow-lg activity-hero-card activity-hero-card-steps'
            : 'bg-linear-to-br from-surface-highlight/80 to-surface/80 rounded-2xl p-5 border border-border/50'
        } ${className}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Loader2 className="text-accent-blue animate-spin" size={24} />
            <span className="text-foreground font-medium">
              Loading step data...
            </span>
          </div>
          {isActivityVariant ? (
            <StepTrackerShortcutButton
              onOpenStepTracker={onOpenStepTrackerShortcut}
            />
          ) : (
            <CalorieMapShortcutButton onOpenCalorieMap={onOpenCalorieMap} />
          )}
        </div>
      </div>
    );
  }

  return null;
};
