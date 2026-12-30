import { memo, useMemo } from 'react';
import { CalendarRange, ChevronRight, Plus } from 'lucide-react';
import { LogbookIcon } from '../../../constants/appearance/appIcons.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import {
  buildDayLedgerCardSummary,
  DAY_LEDGER_BALANCE_META,
  formatSignedBalance,
  isDayOnTarget,
} from '../../../utils/calculations/dayLedgerPresentation.ts';
import { getDailyBalanceKind } from '../../../utils/calculations/rollingEnergyBalance.ts';
import { formatCustomTdeeModifierPercent } from '../../../utils/calculations/customTdeeModifier.ts';
import { formatDateLabel } from '../../../utils/measurements/weight.ts';
import { InsightStatus } from '../common/InsightHeadline.tsx';
import { DayBalanceStrip } from '../common/DayBalanceStrip.tsx';
import { CardStatMetric, CardStatSplit } from '../common/CardStatSplit.tsx';
import { DrillHeaderTitle } from '../common/DrillHeaderTitle.tsx';
import { PhaseCards } from '../common/PhaseCards.tsx';
import { StackedHeadline } from '../common/StackedHeadline.tsx';
import { HeaderMorphPill } from '../common/HeaderMorphPill.tsx';
import { TabDrillContainer } from '../common/TabDrillContainer.tsx';
import { normalizeOnTargetTolerance } from '../../../constants/goals/onTarget.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { useCardHint } from '../../../hooks/useCardHint.ts';
import { CardHintAnchor, CardHintFooter } from '../common/CardHint.tsx';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import type { ReactNode } from 'react';
import type {
  BalanceKind,
  DaySnapshotPreview,
} from '../../../utils/calculations/dayLedgerPresentation.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { UserData } from '../../../types/userData.ts';

interface DayLedgerCardProps {
  dailySnapshots: UserData['dailySnapshots'];
  tolerance: number;
  onOpen?: () => void;
  onOpenDayDetail?: (dateKey: DateKey) => void;
}

interface LogbookBodyProps {
  onCreatePhase?: () => void;
  onOpenPhase: (phaseId: string) => void;
  onOpenDayLedger?: () => void;
  onOpenDayDetail?: (dateKey: DateKey) => void;
}

interface LogbookScreenProps extends LogbookBodyProps {
  /** The phase open inside the tab, and what it shows. */
  activePhaseId?: string | null;
  detailContent?: ReactNode;
  onBack?: () => void;
}

const LONG_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

const formatDate = (dateStr: string | null) => {
  if (!dateStr) return '';
  const date = new Date(dateStr + 'T00:00:00Z');
  return LONG_DATE_FORMATTER.format(date);
};

const formatStripDay = (dateKey: string) =>
  formatDate(dateKey).replace(/,\s*\d{4}$/, '');

/** "Oct 3", or "Oct 3, 2025" when it is not this year. */
const formatSinceDate = (dateKey: string) => {
  const full = formatDate(dateKey);
  return dateKey.slice(0, 4) === String(new Date().getFullYear())
    ? full.replace(/,\s*\d{4}$/, '')
    : full;
};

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

  const renderVerdict = (preview: DaySnapshotPreview) => {
    if (!preview.hasLoggedFood) {
      return (
        <span className="text-[11px] font-medium text-muted">
          No food logged
        </span>
      );
    }
    if (preview.targetDeviation === null) {
      return <span className="text-[11px] text-muted">No target recorded</span>;
    }
    if (isDayOnTarget(preview.targetDeviation, tolerance)) {
      return (
        <span className="text-[11px] font-semibold text-accent-green">
          On target
        </span>
      );
    }
    return (
      <span className="text-[11px] font-semibold text-accent-orange">
        {formatSignedBalance(preview.targetDeviation, units)} vs target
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
              ? `Daily Balance, ${trackedDays} ${trackedDays === 1 ? 'day' : 'days'} logged. Open`
              : 'Daily Balance. Open'
          }
          className="w-full text-left rounded-xl transition-all group pressable-card focus-ring"
        >
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <CalendarRange className="text-accent-blue" size={30} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-foreground">
                Daily Balance
              </h2>
              <p className="text-muted text-sm truncate">{subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center justify-end">
              {hasData ? (
                <StackedHeadline
                  testId="day-ledger-headline"
                  value={trackedDays.toLocaleString()}
                  lines={[trackedDays === 1 ? 'day' : 'days', 'logged']}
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
              {hasData
                ? 'Tap to browse every day'
                : 'Tap to open daily balance'}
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
              onClick={() =>
                yesterdayDateKey && onOpenDayDetail?.(yesterdayDateKey)
              }
              aria-label={`Yesterday, ${yesterdayShortDate}. TDEE ${units.energy.value(yesterdayPreview.tdee)} ${units.energy.unit}. Open day summary`}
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
                  {renderVerdict(yesterdayPreview)}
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
                No summary recorded
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

const LogbookBody = memo(function LogbookBody({
  onCreatePhase,
  onOpenPhase,
  onOpenDayLedger,
  onOpenDayDetail,
}: LogbookBodyProps) {
  const { dailySnapshots, onTargetToleranceKcal } = useEnergyMapStore(
    (state) => ({
      dailySnapshots: state.userData?.dailySnapshots ?? {},
      onTargetToleranceKcal: state.userData?.onTargetToleranceKcal,
    }),
    shallow
  );

  return (
    <div className="space-y-5">
      <PhaseCards onCreatePhase={onCreatePhase} onOpenPhase={onOpenPhase} />
      <DayLedgerCard
        dailySnapshots={dailySnapshots}
        tolerance={normalizeOnTargetTolerance(onTargetToleranceKcal)}
        onOpen={onOpenDayLedger}
        onOpenDayDetail={onOpenDayDetail}
      />
    </div>
  );
});

// The phase's own name heads the card below, and can be any length.
const LOGBOOK_PARTS = [['phase', 'Phase']] as const;

// Memoized: the orchestrator's local state churn (modal opens, drafts,
// pickers) re-renders its whole tree; the carousel screens receive stable
// props, so React.memo keeps unrelated screens from reconciling each time.
export const LogbookScreen = memo(function LogbookScreen({
  activePhaseId = null,
  detailContent = null,
  onBack,
  onCreatePhase,
  onOpenPhase,
  onOpenDayLedger,
  onOpenDayDetail,
}: LogbookScreenProps) {
  const showDetail = Boolean(activePhaseId != null && detailContent);

  return (
    <div className="space-y-5 pb-10">
      {/* Persistent Top Logbook Header */}
      <div className="bg-surface rounded-2xl p-6 border border-border shadow-lg">
        <div className="flex items-center justify-between gap-2 md:gap-3">
          <DrillHeaderTitle
            icon={LogbookIcon}
            title="Logbook"
            parts={LOGBOOK_PARTS}
            activePart={activePhaseId != null ? 'phase' : null}
            onBack={onBack}
          />
          <HeaderMorphPill
            variant="logbook"
            isOpen={activePhaseId != null}
            onBack={onBack}
            backLabel="Back to Logbook"
            // Icon-only on phones, like Activity.
            backTextClassName="hidden sm:inline"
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
            onCreatePhase={onCreatePhase}
            onOpenPhase={onOpenPhase}
            onOpenDayLedger={onOpenDayLedger}
            onOpenDayDetail={onOpenDayDetail}
          />
        )}
      </TabDrillContainer>
    </div>
  );
});
