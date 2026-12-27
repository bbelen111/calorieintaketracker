import React, { memo, useMemo } from 'react';
import {
  ClipboardList,
  Plus,
  Calendar,
  CalendarRange,
  ChevronRight,
  TrendingUp,
  Target,
  Play,
  Archive,
} from 'lucide-react';
import { goals } from '../../../constants/goals/goals';
import { useUnits } from '../../../hooks/useUnits';
import { calculatePhaseMetrics } from '../../../utils/phases/phases';
import {
  buildDayLedgerCardSummary,
  DAY_LEDGER_BALANCE_META,
  formatSignedBalance,
  isDayOnTarget,
} from '../../../utils/calculations/dayLedgerPresentation';
import { getDailyBalanceKind } from '../../../utils/calculations/rollingEnergyBalance';
import { formatCustomTdeeModifierPercent } from '../../../utils/calculations/customTdeeModifier';
import { formatDateLabel } from '../../../utils/measurements/weight';
import { InsightStatus } from '../common/InsightHeadline';
import { DayBalanceStrip } from '../common/DayBalanceStrip';
import { CardStatMetric, CardStatSplit } from '../common/CardStatSplit';
import { HeaderMorphPill } from '../common/HeaderMorphPill';
import { TabDrillContainer } from '../common/TabDrillContainer';
import { normalizeOnTargetTolerance } from '../../../constants/goals/onTarget';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints';
import { useCardHint } from '../../../hooks/useCardHint';
import { CardHintAnchor, CardHintFooter } from '../common/CardHint';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import type { ReactNode } from 'react';
import type { PhaseMetrics } from '../../../utils/phases/phases.ts';
import type { BalanceKind } from '../../../utils/calculations/dayLedgerPresentation.ts';
import type { WeightEntry } from '../../../types/measurements.ts';
import type { NutritionData } from '../../../types/food.ts';
import type { GoalKey, PhaseView } from '../../../types/phases.ts';
import type { DateKey, EntityId } from '../../../types/primitives.ts';
import type { UserData } from '../../../types/userData.ts';

type PhaseWithMetrics = Omit<PhaseView, 'metrics'> & { metrics: PhaseMetrics };

interface PhaseCardProps {
  phase: PhaseWithMetrics;
  onPhaseClick: (phase: Pick<PhaseView, 'id'>) => void;
}

interface DayLedgerCardProps {
  dailySnapshots: UserData['dailySnapshots'];
  tolerance: number;
  onOpen?: () => void;
  onOpenDayDetail?: (dateKey: DateKey) => void;
}

interface LogbookBodyProps {
  phases?: PhaseView[];
  weightEntries?: WeightEntry[];
  nutritionData?: NutritionData;
  onCreatePhase?: () => void;
  onPhaseClick: (phase: Pick<PhaseView, 'id'>) => void;
  onOpenDayLedger?: () => void;
  onOpenDayDetail?: (dateKey: DateKey) => void;
}

interface LogbookScreenProps extends LogbookBodyProps {
  /** The phase open inside the tab, and what it shows. */
  activePhaseId?: EntityId | null;
  detailContent?: ReactNode;
  onBack?: () => void;
}

const getPhaseStatusBadge = (status: string) => {
  switch (status) {
    case 'active':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 bg-accent-green/15 border border-accent-green/50 rounded-md text-accent-green text-xs font-semibold">
          <span className="w-2 h-2 bg-accent-green rounded-full animate-pulse" />
          ACTIVE
        </span>
      );
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 bg-surface-highlight border border-border rounded-md text-muted text-xs font-semibold">
          <Archive size={12} />
          COMPLETED
        </span>
      );
    case 'paused':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 bg-accent-yellow/15 border border-accent-yellow/50 rounded-md text-accent-yellow text-xs font-semibold">
          PAUSED
        </span>
      );
    default:
      return null;
  }
};

const LONG_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const formatDate = (dateStr: string | null) => {
  if (!dateStr) return '';
  const date = new Date(dateStr + 'T00:00:00Z');
  return LONG_DATE_FORMATTER.format(date);
};

const calculatePhaseDays = (startDate: string, endDate: string | null) => {
  const start = new Date(startDate + 'T00:00:00Z');
  const end = endDate ? new Date(endDate + 'T00:00:00Z') : new Date();
  const diffTime = Math.abs(
    (end as unknown as number) - (start as unknown as number)
  );
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays;
};

const calculateCurrentDay = (startDate: string) => {
  const start = new Date(startDate + 'T00:00:00Z');
  const now = new Date();
  const diffTime = Math.abs(
    (now as unknown as number) - (start as unknown as number)
  );
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays;
};

const PhaseCard = memo(function PhaseCard({
  phase,
  onPhaseClick,
}: PhaseCardProps) {
  const { bodyWeight, energy } = useUnits();
  const goal = goals[phase.goalType as GoalKey] || goals.maintenance;
  // Helper for goal badge color classes
  const getGoalBadgeClass = () => {
    if (!goal || !goal.color)
      return 'bg-surface-highlight text-muted border-border';
    return `${goal.color} text-primary-foreground border-2 ${goal.color.replace('bg-', 'border-')}`;
  };
  const isActive = phase.status === 'active';
  const totalDays = phase.endDate
    ? calculatePhaseDays(phase.startDate, phase.endDate)
    : null;
  const currentDay = calculateCurrentDay(phase.startDate);

  const weightChange = phase.metrics?.weightChange || 0;
  const weightChangeDisplay =
    weightChange === 0 ? '—' : bodyWeight.formatDelta(weightChange);

  return (
    <button
      type="button"
      onClick={() => onPhaseClick(phase)}
      className={`w-full text-left p-5 rounded-xl border-2 transition-all md:hover:scale-[1.02] pressable-card focus-ring ${
        isActive
          ? 'bg-linear-to-br from-surface to-background border-accent-blue shadow-lg'
          : 'bg-surface-highlight/50 border border-border/50 md:hover:border-border'
      }`}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex-1">
          <h3 className="text-foreground font-bold text-lg mb-1">
            {phase.name}
          </h3>
          <div className="flex items-center gap-2 flex-wrap">
            {getPhaseStatusBadge(phase.status)}
            <span
              className={`px-2 py-1 rounded-md text-xs font-semibold ${getGoalBadgeClass()}`}
            >
              {goal.label}
            </span>
          </div>
        </div>
        <ClipboardList
          className={isActive ? 'text-accent-blue' : 'text-muted'}
          size={24}
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2 text-sm text-muted">
          <Calendar size={14} className="text-muted" />
          <span>
            {formatDate(phase.startDate)}
            {phase.endDate && ` - ${formatDate(phase.endDate)}`}
            {!phase.endDate && ' - Ongoing'}
          </span>
        </div>

        {isActive && totalDays && (
          <div className="flex items-center gap-2 text-sm text-muted">
            <Target size={14} className="text-muted" />
            <span>
              Day {currentDay} of {totalDays}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2 text-sm text-muted">
          <TrendingUp size={14} className="text-muted" />
          <span>
            {bodyWeight.format(phase.startingWeight)} → {weightChangeDisplay}
            {phase.targetWeight! > 0 &&
              ` (Target: ${bodyWeight.format(phase.targetWeight)})`}
          </span>
        </div>

        {phase.metrics?.activeDays > 0 && (
          <div className="mt-3 pt-3 border-t border-border">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-muted">Logged Days:</span>
                <span className="ml-1 text-foreground font-semibold">
                  {phase.metrics.activeDays}
                </span>
              </div>
              {phase.metrics.avgCalories > 0 && (
                <div>
                  <span className="text-muted">Avg {energy.noun}:</span>
                  <span className="ml-1 text-foreground font-semibold">
                    {energy.value(phase.metrics.avgCalories, {
                      grouping: false,
                    })}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </button>
  );
});

const formatStripDay = (dateKey: string) =>
  formatDate(dateKey).replace(/,\s*\d{4}$/, '');

/** "Oct 3", or "Oct 3, 2025" when it is not this year. */
const formatSinceDate = (dateKey: string) => {
  const full = formatDate(dateKey);
  return dateKey.slice(0, 4) === String(new Date().getFullYear())
    ? full.replace(/,\s*\d{4}$/, '')
    : full;
};

/**
 * The card's big number: the count beside a two-line unit ("days / logged").
 * The unit column is centred against the number's height and keeps its two
 * lines tight (a small gap, not spread across the full block), so it reads as
 * one compact block at any text size (both scale with Text size).
 */
const LedgerHeadline = ({
  value,
  singular,
}: {
  value: string;
  singular: boolean;
}) => (
  <span
    data-testid="day-ledger-headline"
    className="flex items-stretch justify-end gap-1.5"
  >
    <span className="text-4xl font-bold leading-none text-foreground">
      {value}
    </span>
    <span
      aria-hidden="true"
      className="flex flex-col justify-center gap-1 text-left text-[11px] font-medium leading-none text-muted"
    >
      <span>{singular ? 'day' : 'days'}</span>
      <span>logged</span>
    </span>
  </span>
);

const BALANCE_BREAKDOWN_ORDER: {
  kind: BalanceKind;
  key: 'deficitDays' | 'surplusDays' | 'maintenanceDays';
  shortLabel: string;
}[] = [
  { kind: 'deficit', key: 'deficitDays', shortLabel: 'deficit' },
  { kind: 'surplus', key: 'surplusDays', shortLabel: 'surplus' },
  { kind: 'maintenance', key: 'maintenanceDays', shortLabel: 'maint' },
];

const BALANCE_SHORT_LABEL = Object.fromEntries(
  BALANCE_BREAKDOWN_ORDER.map(({ kind, shortLabel }) => [kind, shortLabel])
);

/**
 * Logbook entry point to the Daily Ledger: a live preview of the last two
 * weeks (equal-height blocks per finished day, coloured by balance kind at
 * full opacity to match the ledger's calendar), a dot-coded count breakdown
 * with a balance-kind run pill, symmetric 7/14-day average balance split, and
 * an independently tappable docked Yesterday section showing finalized TDEE,
 * intake, balance, verdict, and mini TDEE composition bar.
 */
const DayLedgerCard = memo(function DayLedgerCard({
  dailySnapshots,
  tolerance,
  onOpen,
  onOpenDayDetail,
}: DayLedgerCardProps) {
  const units = useUnits();
  const { isSeen: hintSeen, markSeen: markHintSeen } = useCardHint(
    CARD_HINT_KEYS.LOGBOOK_DAILY_LEDGER
  );
  const handleOpen = () => {
    markHintSeen();
    onOpen?.();
  };
  const summary = useMemo(
    () =>
      buildDayLedgerCardSummary({
        snapshots: dailySnapshots,
        tolerance,
      }),
    [dailySnapshots, tolerance]
  );
  const {
    trackedDays,
    firstLoggedDate,
    days,
    yesterdayKey,
    yesterdayPreview,
    deficitDays,
    surplusDays,
    maintenanceDays,
    balanceStreak,
    balanceStreakKind,
    avgBalance7,
    avgBalance14,
  } = summary;
  const hasData = trackedDays > 0;
  const breakdownCounts = { deficitDays, surplusDays, maintenanceDays };
  const nonZeroBreakdown = BALANCE_BREAKDOWN_ORDER.filter(
    ({ key }) => breakdownCounts[key] > 0
  );
  const balanceStreakMeta = balanceStreakKind
    ? (DAY_LEDGER_BALANCE_META[balanceStreakKind] ?? null)
    : null;
  const balanceStreakLabel = balanceStreakKind
    ? (BALANCE_SHORT_LABEL[balanceStreakKind] ?? null)
    : null;

  const subtitle = firstLoggedDate
    ? `Tracking since ${formatSinceDate(firstLoggedDate)}`
    : 'Browse your day-by-day energy history';

  const renderAverageMetric = (label: string, value: number | null) => {
    const meta =
      value !== null
        ? DAY_LEDGER_BALANCE_META[getDailyBalanceKind(value)]
        : null;
    return (
      <CardStatMetric
        value={value !== null ? formatSignedBalance(value, units) : '—'}
        unit={value !== null ? units.energy.unit : null}
        label={label}
        valueClass={meta?.textClass ?? 'text-muted/70'}
      />
    );
  };

  const yesterdayDateKey = yesterdayPreview?.date ?? yesterdayKey;
  const yesterdayShortDate = yesterdayDateKey
    ? formatDateLabel(yesterdayDateKey, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })
    : '';
  const yesterdayMeta =
    yesterdayPreview?.balanceKind != null
      ? (DAY_LEDGER_BALANCE_META[yesterdayPreview.balanceKind] ?? null)
      : null;
  const yesterdayBurnTotal = yesterdayPreview
    ? yesterdayPreview.barSegments.reduce((sum, seg) => sum + seg.value, 0)
    : 0;

  const renderYesterdayVerdict = () => {
    if (!yesterdayPreview!.hasLoggedFood) {
      return (
        <span className="text-[11px] font-medium text-muted">
          No food logged
        </span>
      );
    }
    if (yesterdayPreview!.targetDeviation === null) {
      return <span className="text-[11px] text-muted">No target recorded</span>;
    }
    if (isDayOnTarget(yesterdayPreview!.targetDeviation, tolerance)) {
      return (
        <span className="text-[11px] font-semibold text-accent-green">
          On target
        </span>
      );
    }
    return (
      <span className="text-[11px] font-semibold text-accent-orange">
        {formatSignedBalance(yesterdayPreview!.targetDeviation, units)} vs
        target
      </span>
    );
  };

  return (
    <div className="bg-surface rounded-2xl border border-border shadow-lg overflow-hidden">
      <div className="p-5 md:p-6">
        <button
          type="button"
          onClick={handleOpen}
          aria-label={
            hasData
              ? `Daily Ledger, ${trackedDays} ${trackedDays === 1 ? 'day' : 'days'} logged. Open`
              : 'Daily Ledger. Open'
          }
          className="w-full text-left rounded-xl transition-all group pressable-card focus-ring"
        >
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <CalendarRange className="text-accent-blue" size={30} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-foreground">
                Daily Ledger
              </h2>
              <p className="text-muted text-sm truncate">{subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center justify-end">
              {hasData ? (
                <LedgerHeadline
                  value={trackedDays.toLocaleString()}
                  singular={trackedDays === 1}
                />
              ) : (
                <InsightStatus label="No days yet" />
              )}
              <CardHintAnchor
                show={hintSeen}
                hintKey={CARD_HINT_KEYS.LOGBOOK_DAILY_LEDGER}
              />
            </div>
          </div>

          {hasData ? (
            <>
              <div className="mt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  {nonZeroBreakdown.length > 0 ? (
                    <span
                      data-testid="day-ledger-balance-breakdown"
                      className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted"
                    >
                      {nonZeroBreakdown.map(({ kind, key, shortLabel }) => {
                        const meta = DAY_LEDGER_BALANCE_META[kind];
                        return (
                          <span
                            key={kind}
                            className="inline-flex items-center gap-1"
                          >
                            <span
                              aria-hidden="true"
                              className={`h-2 w-2 rounded-xs ${meta.dotClass}`}
                            />
                            {breakdownCounts[key]} {shortLabel}
                          </span>
                        );
                      })}
                    </span>
                  ) : (
                    <span className="text-xs text-muted">
                      Last {summary.windowDays} days
                    </span>
                  )}
                  {balanceStreak >= 2 &&
                    balanceStreakMeta &&
                    balanceStreakLabel && (
                      <span
                        data-testid="day-ledger-balance-streak"
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${balanceStreakMeta.cellClass} ${balanceStreakMeta.textClass}`}
                      >
                        {balanceStreak}-day {balanceStreakLabel}
                      </span>
                    )}
                </div>
                <DayBalanceStrip
                  days={days}
                  variant="flat"
                  colorMode="balance"
                  heightClass="h-2.5"
                  ariaLabel={`${summary.loggedDays} of ${summary.windowDays} recent days logged`}
                  testId="day-ledger-strip"
                  getDayTitle={formatStripDay}
                />
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted">
                  <span>{formatStripDay(days[0].date)}</span>
                  <span>Yesterday</span>
                </div>
              </div>

              <CardStatSplit
                className="mt-3"
                left={renderAverageMetric('7-day avg balance', avgBalance7)}
                right={renderAverageMetric('14-day avg balance', avgBalance14)}
              />
            </>
          ) : (
            <p className="mt-3 text-muted text-sm">
              Log a day of food and it lands here: energy in, energy out, and
              the balance between them, one day at a time.
            </p>
          )}

          <CardHintFooter
            show={!hintSeen}
            hintKey={CARD_HINT_KEYS.LOGBOOK_DAILY_LEDGER}
            className="flex items-center justify-between pt-3"
          >
            <span className="text-xs text-accent-blue/80">
              {hasData ? 'Tap to browse every day' : 'Tap to open the ledger'}
            </span>
            <ChevronRight
              size={16}
              className="text-muted transition-colors md:group-hover:text-primary"
            />
          </CardHintFooter>
        </button>
      </div>

      {hasData && (
        <div className="px-5 md:px-6 py-4 border-t border-border/50">
          {yesterdayPreview ? (
            <button
              type="button"
              onClick={() => onOpenDayDetail?.(yesterdayPreview.date!)}
              aria-label={`Yesterday, ${yesterdayShortDate}. TDEE ${units.energy.value(yesterdayPreview.tdee)} ${units.energy.unit}. Open ledger`}
              className="w-full text-left rounded-xl transition-all group pressable-card focus-ring"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground truncate">
                  Yesterday
                  {yesterdayShortDate && (
                    <span className="font-normal text-muted">
                      {' · '}
                      {yesterdayShortDate}
                    </span>
                  )}
                </p>
                <div className="flex items-center gap-1.5 shrink-0">
                  {renderYesterdayVerdict()}
                  <ChevronRight
                    size={16}
                    className="text-muted transition-colors md:group-hover:text-primary"
                  />
                </div>
              </div>

              {yesterdayBurnTotal > 0 && (
                <div
                  data-testid="day-ledger-yesterday-burn-bar"
                  className="mt-2.5 flex h-1.5 w-full gap-[2px] rounded-full overflow-hidden"
                >
                  {yesterdayPreview.barSegments.map((segment) => (
                    <div
                      key={segment.key}
                      className={`${segment.colorClass} h-full rounded-full`}
                      style={{
                        width: `${(segment.value / yesterdayBurnTotal) * 100}%`,
                        minWidth: '2px',
                      }}
                    />
                  ))}
                </div>
              )}

              <div className="mt-2.5 grid grid-cols-3 gap-2 items-end">
                <div className="min-w-0">
                  <p className="text-lg font-extrabold tabular-nums leading-none truncate text-foreground">
                    {units.energy.value(yesterdayPreview.tdee)}
                    <span className="ml-1 text-[10px] font-normal text-muted">
                      {units.energy.unit}
                    </span>
                  </p>
                  <p className="text-[11px] text-muted mt-1 truncate">
                    TDEE
                    {yesterdayPreview.customTdeeModifierPercent !== 0 && (
                      <span className="ml-1 font-semibold text-accent-amber tabular-nums">
                        (
                        {formatCustomTdeeModifierPercent(
                          yesterdayPreview.customTdeeModifierPercent
                        )}
                        )
                      </span>
                    )}
                  </p>
                </div>

                <div className="min-w-0">
                  <p
                    className={`text-lg font-extrabold tabular-nums leading-none truncate ${
                      yesterdayPreview.hasLoggedFood
                        ? 'text-foreground'
                        : 'text-muted/70'
                    }`}
                  >
                    {yesterdayPreview.hasLoggedFood ? (
                      <>
                        {units.energy.value(yesterdayPreview.intake)}
                        <span className="ml-1 text-[10px] font-normal text-muted">
                          {units.energy.unit}
                        </span>
                      </>
                    ) : (
                      '—'
                    )}
                  </p>
                  <p className="text-[11px] text-muted mt-1 truncate">Eaten</p>
                </div>

                <div className="min-w-0 text-right">
                  <p
                    className={`text-lg font-extrabold tabular-nums leading-none truncate ${
                      yesterdayPreview.hasLoggedFood && yesterdayMeta
                        ? yesterdayMeta.textClass
                        : 'text-muted/70'
                    }`}
                  >
                    {yesterdayPreview.hasLoggedFood
                      ? formatSignedBalance(yesterdayPreview.deficit, units)
                      : '—'}
                  </p>
                  <p className="text-[11px] text-muted mt-1 truncate">
                    {yesterdayPreview.hasLoggedFood && yesterdayMeta
                      ? yesterdayMeta.label
                      : 'Balance'}
                  </p>
                </div>
              </div>
            </button>
          ) : (
            <div
              data-testid="day-ledger-yesterday-missing"
              className="flex items-center justify-between gap-2"
            >
              <p className="text-xs font-semibold text-muted truncate">
                Yesterday
                {yesterdayShortDate && (
                  <span className="font-normal"> · {yesterdayShortDate}</span>
                )}
              </p>
              <span className="text-[11px] text-muted shrink-0">
                No snapshot recorded
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

const LogbookBody = memo(function LogbookBody({
  phases,
  weightEntries,
  nutritionData,
  onCreatePhase,
  onPhaseClick,
  onOpenDayLedger,
  onOpenDayDetail,
}: LogbookBodyProps) {
  const store = useEnergyMapStore(
    (state) => ({
      phases: state.phases ?? [],
      weightEntries: state.weightEntries ?? [],
      nutritionData: state.nutritionData ?? {},
      dailySnapshots: state.userData?.dailySnapshots ?? {},
      onTargetToleranceKcal: state.userData?.onTargetToleranceKcal,
    }),
    shallow
  );

  const resolvedPhases = phases ?? store.phases;
  const resolvedWeightEntries = weightEntries ?? store.weightEntries;
  const resolvedNutritionData = nutritionData ?? store.nutritionData;

  const phasesWithMetrics = useMemo(
    () =>
      resolvedPhases.map((phase) => ({
        ...phase,
        metrics: calculatePhaseMetrics(
          phase,
          resolvedWeightEntries,
          resolvedNutritionData
        ),
      })),
    [resolvedNutritionData, resolvedPhases, resolvedWeightEntries]
  );

  const activePhases = useMemo(
    () => phasesWithMetrics.filter((phase) => phase.status === 'active'),
    [phasesWithMetrics]
  );

  const completedPhases = useMemo(
    () => phasesWithMetrics.filter((phase) => phase.status === 'completed'),
    [phasesWithMetrics]
  );

  const hasPhases = phasesWithMetrics.length > 0;

  return (
    <div className="space-y-5">
      {/* Empty State */}
      {!hasPhases && (
        <div className="bg-surface rounded-2xl p-8 md:p-12 border border-border text-center">
          <div className="max-w-md mx-auto">
            <div className="w-16 h-16 bg-surface-highlight rounded-full flex items-center justify-center mx-auto mb-4">
              <ClipboardList className="text-muted" size={32} />
            </div>
            <h3 className="text-foreground font-bold text-xl mb-2">
              No Phases Yet
            </h3>
            <p className="text-muted text-sm mb-6">
              Create your first phase to start organizing your fitness journey.
              Phases help you track specific goals like bulking, cutting, or
              maintaining over time.
            </p>
            <button
              type="button"
              onClick={onCreatePhase}
              className="px-6 py-3 bg-primary text-primary-foreground rounded-xl font-semibold transition-all inline-flex items-center gap-2 press-feedback focus-ring md:hover:brightness-110"
            >
              <Plus size={20} />
              Create Your First Phase
            </button>
          </div>
        </div>
      )}

      {/* Active Phases */}
      {activePhases.length > 0 && (
        <div className="bg-surface rounded-2xl p-5 border border-border shadow-lg">
          <h2 className="text-foreground font-bold text-lg mb-3 flex items-center gap-2">
            <Play className="text-accent-blue" size={18} />
            Active Phases
          </h2>
          <div className="space-y-3">
            {activePhases.map((phase) => (
              <PhaseCard
                key={phase.id}
                phase={phase}
                onPhaseClick={onPhaseClick}
              />
            ))}
          </div>
        </div>
      )}

      {/* Completed Phases */}
      {completedPhases.length > 0 && (
        <div className="bg-surface rounded-2xl p-5 border border-border shadow-lg">
          <h2 className="text-foreground font-bold text-lg mb-3 flex items-center gap-2">
            <Archive size={18} />
            Completed Phases
          </h2>
          <div className="space-y-3">
            {completedPhases.map((phase) => (
              <PhaseCard
                key={phase.id}
                phase={phase}
                onPhaseClick={onPhaseClick}
              />
            ))}
          </div>
        </div>
      )}

      {/* Daily Ledger entry card */}
      <DayLedgerCard
        dailySnapshots={store.dailySnapshots}
        tolerance={normalizeOnTargetTolerance(store.onTargetToleranceKcal)}
        onOpen={onOpenDayLedger}
        onOpenDayDetail={onOpenDayDetail}
      />
    </div>
  );
});

// Memoized: the orchestrator's local state churn (modal opens, drafts,
// pickers) re-renders its whole tree; the carousel screens receive stable
// props, so React.memo keeps unrelated screens from reconciling each time.
export const LogbookScreen = memo(function LogbookScreen({
  phases,
  weightEntries,
  nutritionData,
  activePhaseId = null,
  detailContent = null,
  onBack,
  onCreatePhase,
  onPhaseClick,
  onOpenDayLedger,
  onOpenDayDetail,
}: LogbookScreenProps) {
  const showDetail = Boolean(activePhaseId != null && detailContent);

  return (
    <div className="space-y-5 pb-10">
      {/* Persistent Top Logbook Header */}
      <div className="bg-surface rounded-2xl p-6 border border-border shadow-lg">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ClipboardList
              className="text-accent-blue shrink-0"
              size={32}
              aria-hidden="true"
            />
            <h1 className="text-2xl md:text-3xl font-black text-foreground">
              Logbook
            </h1>
          </div>
          <HeaderMorphPill
            variant="logbook"
            isOpen={activePhaseId != null}
            onBack={onBack}
            backLabel="Back to Logbook"
          >
            <button
              type="button"
              onClick={onCreatePhase}
              aria-label="New Phase"
              className="group/btn flex w-full items-center justify-center rounded-xl py-2.5 font-semibold transition-colors active:bg-white/15 focus-ring md:hover:bg-white/10"
            >
              <span className="header-pill-action flex items-center gap-2">
                <Plus
                  size={20}
                  aria-hidden="true"
                  className="transition-transform group-active/btn:scale-90"
                />
                <span className="hidden sm:inline whitespace-nowrap">
                  New Phase
                </span>
              </span>
            </button>
          </HeaderMorphPill>
        </div>
      </div>

      {/* Swapping Body Below Header */}
      <TabDrillContainer
        isDetail={showDetail}
        viewKey={showDetail ? `phase-detail-${activePhaseId}` : 'logbook-list'}
      >
        {showDetail ? (
          detailContent
        ) : (
          <LogbookBody
            phases={phases}
            weightEntries={weightEntries}
            nutritionData={nutritionData}
            onCreatePhase={onCreatePhase}
            onPhaseClick={onPhaseClick}
            onOpenDayLedger={onOpenDayLedger}
            onOpenDayDetail={onOpenDayDetail}
          />
        )}
      </TabDrillContainer>
    </div>
  );
});
