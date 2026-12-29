import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronRight, Flame, Info, Lock, X } from 'lucide-react';
import {
  GoalTargetIcon,
  PhaseIcon,
} from '../../../constants/appearance/appIcons.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import {
  DEFAULT_HOME_HERO_STYLE_KEY,
  isSurfaceNativeHomeHeroStyle,
  normalizeHomeHeroStyleKey,
  resolveGoalCapTokenVars,
} from '../../../constants/appearance/homeHeroStyle.ts';
import {
  describeActiveGoalTarget,
  describeGoal,
} from '../../../utils/units/goalDescription.ts';
import {
  buildDayLedgerCardSummary,
  formatSignedBalance,
} from '../../../utils/calculations/dayLedgerPresentation.ts';
import {
  buildGoalPlanCardModel,
  buildGoalTileCalorieSummary,
  GOAL_PLAN_NUDGE,
  GOAL_PLAN_STATE,
  GOAL_PLAN_STRIP_DAYS,
  PHASE_RATE_MIN_SPAN_DAYS,
  selectPhaseLedgerInput,
  shortenVerdict,
} from '../../../utils/calculations/goalPlanCard.ts';
import {
  calculateWeightTrend,
  formatDateLabel,
} from '../../../utils/measurements/weight.ts';
import { formatBodyFat } from '../../../utils/measurements/bodyFat.ts';
import {
  getGoalAlignmentText,
  getGoalWeeklyTarget,
} from '../../../utils/visuals/trackerHelpers.tsx';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import { isMotionOff } from '../../../utils/visuals/motionPreference.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { useCardHint } from '../../../hooks/useCardHint.ts';
import { goals } from '../../../constants/goals/goals.ts';
import { DayBalanceStrip } from './DayBalanceStrip.tsx';
import { CardHintAnchor, CardHintFooter } from './CardHint.tsx';
import { CardStatSplit } from './CardStatSplit.tsx';
import type { MouseEvent, ReactNode, TransitionEvent } from 'react';
import type { DayLedgerCardSummary } from '../../../utils/calculations/dayLedgerPresentation.ts';
import type {
  buildGoalTileCalorieSummary as BuildGoalTileCalorieSummary,
  GoalPlanGoalModel,
  GoalPlanNudgeKind,
  GoalPlanPhaseModel,
} from '../../../utils/calculations/goalPlanCard.ts';
import type { UnitFormatter } from '../../../utils/units/unitFormatter.ts';
import type { WeightEntry } from '../../../types/measurements.ts';
import type { GoalKey, PhaseView } from '../../../types/phases.ts';
import type { DeficitKcal } from '../../../types/primitives.ts';
import type { DailySnapshots } from '../../../types/snapshots.ts';

type GoalConfig = (typeof goals)[GoalKey];
type GoalTileInput = NonNullable<
  Parameters<typeof BuildGoalTileCalorieSummary>[0]
>;

interface NudgeProps {
  children: ReactNode;
  tone?: 'amber' | 'orange';
  onDismiss?: () => void;
  dismissDisabled?: boolean;
}

interface GoalCapReadoutProps {
  goalConfig: GoalConfig;
  description?: string;
  calorieSummary: ReturnType<typeof BuildGoalTileCalorieSummary>;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  isSurfaceNative?: boolean;
}

interface AdherenceSplitCellProps {
  ledger: DayLedgerCardSummary;
  showChevron?: boolean;
  emptyText?: string;
}

interface GoalProgressCardProps {
  selectedGoal: string;
  goalConfig: GoalConfig;
  model: GoalPlanGoalModel;
  ledger: DayLedgerCardSummary;
  units: UnitFormatter;
  showPhasePrompt: boolean;
  onStartPhase?: () => void;
  onDismissPhasePrompt?: () => void;
  onOpenWeightTracker?: (() => void) | null;
  onOpenDayLedger?: (() => void) | null;
  dismissedGoalNudge?: GoalPlanNudgeKind | null;
  onDismissGoalNudge?: (kind: GoalPlanNudgeKind | null) => void;
  standalone?: boolean;
}

interface PhaseProgressCardProps {
  model: GoalPlanPhaseModel;
  ledger: DayLedgerCardSummary;
  goalType: string;
  units: UnitFormatter;
  onOpenActivePhase?: () => void;
  standalone?: boolean;
}

export interface GoalPlanCardProps extends Pick<
  GoalProgressCardProps,
  | 'selectedGoal'
  | 'onStartPhase'
  | 'onDismissPhasePrompt'
  | 'onOpenWeightTracker'
  | 'onOpenDayLedger'
  | 'dismissedGoalNudge'
  | 'onDismissGoalNudge'
> {
  goalConfig?: GoalConfig | null;
  goalDurationDays?: number;
  isGoalLocked?: boolean;
  activePhase?: PhaseView | null;
  balanceTarget?: DeficitKcal | null;
  calorieTarget?: GoalTileInput['calorieTarget'];
  todayCalorieTarget?: number | null;
  todayTdee?: number | null;
  subtitleOverride?: string | null;
  weightEntries?: WeightEntry[];
  dailySnapshots?: DailySnapshots | null;
  onTargetTolerance?: number;
  onGoalClick?: () => void;
  onOpenBreakdown?: GoalCapReadoutProps['onClick'];
  onOpenGoalInfo?: () => void;
  onOpenActivePhase?: () => void;
  showPhasePrompt?: boolean;
  heroStyle?: string;
  heroTopTile?: ReactNode;
  heroActionPill?: ReactNode;
  straddlingTiles?: ReactNode;
  activityBurnSection?: ReactNode;
}

const SHORT_DATE: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
};
const PHASE_PROMPT_EXIT_MS = 240;

// Shared 4-track vertical rhythm for the paired Goal / Phase split readouts
// (label -> primary figure -> status/strip -> reference caption), so every
// horizontal band aligns across the divider at every font-scale and density.
const SPLIT_LABEL_ROW_CLASS =
  'flex min-h-[calc(11px*var(--font-scale)+var(--spacing)*1.5)] items-center justify-between gap-1';
const SPLIT_VALUE_CLASS = 'mt-1 text-lg leading-tight tabular-nums truncate';
const SPLIT_SIGNAL_ROW_CLASS =
  'mt-1.5 flex min-h-[calc(1rem*var(--font-scale))] items-center';
const SPLIT_CAPTION_CLASS =
  'mt-1.5 text-[11px] leading-snug text-muted truncate tabular-nums';
// Negative -m-1.5 expands the interactive hit area on all four sides without
// indenting the right content edge (plain w-full + -m-1.5 would shrink the
// inner right edge by 3 spacing units).
const SPLIT_CELL_BUTTON_CLASS =
  'flex flex-1 flex-col w-[calc(100%+var(--spacing)*3)] text-left rounded-xl -m-1.5 p-1.5 transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight/50';

/**
 * Shared cap backdrop layer for the 3 locked-in Appearance -> Home card styles.
 * Reused by `HomeLayoutSettingsSection` so its live preview always stays 1:1.
 */
export const GoalCapBackdrop = ({ heroStyle }: { heroStyle?: string }) => {
  const styleKey = normalizeHomeHeroStyleKey(heroStyle);

  if (styleKey === 'arch') {
    return (
      <div
        aria-hidden="true"
        data-hero-backdrop="arch"
        className="pointer-events-none absolute inset-x-0 top-0 flex flex-col"
        style={{ height: 'calc(100% - 26px)' }}
      >
        <div className="home-hero-cap-arch-fill flex-1" />
        <svg
          viewBox="0 0 360 22"
          preserveAspectRatio="none"
          className="-mt-px block h-[22px] w-full shrink-0"
          style={{ fill: 'rgb(var(--hero-goal-rgb))' }}
        >
          <path d="M0,0 L360,0 L360,2 Q180,22 0,2 Z" />
        </svg>
      </div>
    );
  }

  if (styleKey === 'wash') {
    return (
      <div
        aria-hidden="true"
        data-hero-backdrop="wash"
        className="home-hero-cap-wash pointer-events-none absolute inset-0"
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      data-hero-backdrop="dissolve"
      className="home-hero-cap-dissolve pointer-events-none absolute inset-x-0 top-0"
    />
  );
};

const formatShortDate = (dateKey: string | null) =>
  formatDateLabel(dateKey, SHORT_DATE);

const Nudge = ({
  children,
  tone = 'amber',
  onDismiss,
  dismissDisabled = false,
}: NudgeProps) => (
  <div
    data-testid="goal-plan-nudge"
    className={`relative flex items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-center text-[11px] ${
      typeof onDismiss === 'function' ? 'pr-8' : ''
    } ${
      tone === 'orange'
        ? 'border-accent-orange/20 bg-accent-orange/5 text-accent-orange/85'
        : 'border-accent-amber/20 bg-accent-amber/5 text-accent-amber/85'
    }`}
  >
    <AlertCircle size={13} className="shrink-0 opacity-85" aria-hidden="true" />
    <span>{children}</span>
    {typeof onDismiss === 'function' && (
      <button
        type="button"
        onClick={onDismiss}
        disabled={dismissDisabled}
        tabIndex={dismissDisabled ? -1 : undefined}
        aria-label="Dismiss warning"
        className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-current opacity-60 transition-opacity pressable-inline focus-ring md:hover:opacity-100"
      >
        <X size={12} aria-hidden="true" />
      </button>
    )}
  </div>
);

const describeNudge = (nudge: GoalPlanGoalModel['nudge']) => {
  switch (nudge?.kind) {
    case GOAL_PLAN_NUDGE.STALE_WEIGH_IN:
      return `No weigh-in for ${nudge.days} days. Log one to update your trend.`;
    case GOAL_PLAN_NUDGE.LONG_CUT:
      return `${nudge.weeks} weeks cutting. A maintenance week can help reset.`;
    case GOAL_PLAN_NUDGE.GAINING_FAST:
      return 'Gaining fast. A smaller surplus keeps it lean.';
    default:
      return null;
  }
};

/** "Day 18 of 56", "Day 18" (open-ended) or "Starts in 4 days". */
const describePhaseTiming = (model: GoalPlanPhaseModel) => {
  if (model.startsInDays > 0) {
    return model.startsInDays === 1
      ? 'Starts tomorrow'
      : `Starts in ${model.startsInDays} days`;
  }
  if (model.totalDays !== null) {
    return `Day ${Math.min(model.dayNumber ?? 1, model.totalDays)} of ${model.totalDays}`;
  }
  return `Day ${model.dayNumber}`;
};

const describePhaseEnd = (model: GoalPlanPhaseModel) => {
  if (model.state === GOAL_PLAN_STATE.PHASE_OVERDUE) {
    return `Ended ${formatShortDate(model.endDate)}. Open it to mark it complete.`;
  }
  if (model.state === GOAL_PLAN_STATE.PHASE_ENDING) {
    const when =
      model.daysLeft === 0
        ? 'today'
        : model.daysLeft === 1
          ? 'tomorrow'
          : `in ${model.daysLeft} days`;
    return `Ends ${when}. Time to review how it went.`;
  }
  return null;
};

/**
 * Target-calories readout button inside the upper goal cap. Tapping it opens
 * the calorie breakdown and retires the one-time card hint beside `kcal`.
 */
const GoalCapReadout = ({
  goalConfig,
  description,
  calorieSummary,
  onClick,
  isSurfaceNative = false,
}: GoalCapReadoutProps) => {
  const { isSeen: hintSeen, markSeen: markHintSeen } = useCardHint(
    CARD_HINT_KEYS.HOME_GOAL
  );
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    markHintSeen();
    onClick?.(event);
  };
  const hasCalories = calorieSummary?.caloriesValue != null;
  const subtitleText = hasCalories ? calorieSummary.subtitle : description;
  const ariaDetail = hasCalories
    ? [
        `${calorieSummary.caloriesValue} ${calorieSummary.caloriesUnit}`,
        subtitleText,
      ]
        .filter(Boolean)
        .join(', ')
    : description;

  return (
    <button
      onClick={handleClick}
      type="button"
      aria-label={`Goal: ${goalConfig.label}, ${ariaDetail}. Tap for breakdown`}
      className="min-w-0 w-full flex-1 rounded-xl text-left transition-all pressable-inline focus-ring md:hover:opacity-95"
    >
      {hasCalories ? (
        <>
          <p className="text-xs font-bold uppercase tracking-wider opacity-80">
            Today&apos;s goal
          </p>
          <div
            data-testid="goal-plan-calories"
            className="mt-0.5 flex items-baseline gap-1.5"
          >
            <span className="text-5xl font-black leading-none tracking-tight tabular-nums md:text-6xl">
              {calorieSummary.caloriesValue}
            </span>
            <span className="relative text-lg font-bold opacity-85">
              {calorieSummary.caloriesUnit}
              <CardHintAnchor
                show={hintSeen}
                hintKey={CARD_HINT_KEYS.HOME_GOAL}
                size={12}
                gap={2}
                iconClassName="text-current opacity-90"
                className="absolute left-full top-1/2 -translate-y-1/2"
              />
            </span>
          </div>
          {subtitleText && (
            <p
              data-testid="goal-plan-subtitle"
              className="mt-1 text-xs md:text-sm font-medium leading-snug opacity-85 tabular-nums"
            >
              {subtitleText}
            </p>
          )}
        </>
      ) : (
        <>
          <div className="inline-flex flex-wrap items-center gap-1.5">
            <p className="text-lg font-bold leading-tight">
              {goalConfig.label}
            </p>
            <CardHintAnchor
              show={hintSeen}
              hintKey={CARD_HINT_KEYS.HOME_GOAL}
              size={16}
              gap={0}
              iconClassName="text-current opacity-90"
            />
          </div>
          {subtitleText && (
            <p
              data-testid="goal-plan-subtitle"
              className="mt-1 text-xs opacity-85"
            >
              {subtitleText}
            </p>
          )}
        </>
      )}
      <CardHintFooter
        show={!hintSeen}
        hintKey={CARD_HINT_KEYS.HOME_GOAL}
        className="pt-1.5"
      >
        <span
          className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
            isSurfaceNative ? 'text-foreground/85' : 'opacity-90'
          }`}
        >
          <span>Tap for breakdown</span>
          <ChevronRight size={13} aria-hidden="true" />
        </span>
      </CardHintFooter>
    </button>
  );
};

/** Compact right-column adherence readout shared by the split progress cards. */
const AdherenceSplitCell = ({
  ledger,
  showChevron = false,
  emptyText = 'No logs yet',
}: AdherenceSplitCellProps) => {
  const hasLoggedDays = ledger.loggedDays > 0;
  const readout =
    ledger.judgedDays > 0
      ? `${ledger.onTargetDays}/${ledger.judgedDays}`
      : `${ledger.loggedDays}/${ledger.windowDays}`;
  const stripCaption =
    ledger.judgedDays > 0
      ? ledger.loggedDays === ledger.windowDays
        ? `${ledger.onTargetDays} on target · ${ledger.loggedDays} logged`
        : `${ledger.onTargetDays} on target · ${ledger.loggedDays}/${ledger.windowDays} logged`
      : `${ledger.loggedDays} of ${ledger.windowDays} logged`;

  return (
    <div data-testid="goal-plan-adherence" className="min-w-0">
      <div className={SPLIT_LABEL_ROW_CLASS}>
        <p className="text-[11px] font-semibold leading-none text-muted">
          7d calories
        </p>
        <span className="inline-flex items-center gap-1 shrink-0">
          {ledger.streak >= 2 && (
            <span className="inline-flex items-center gap-0.5 rounded-full border border-accent-orange/40 bg-accent-orange/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-accent-orange tabular-nums">
              <Flame size={10} aria-hidden="true" />
              {ledger.streak}d
            </span>
          )}
          {showChevron && (
            <ChevronRight
              size={13}
              className="text-muted/70 shrink-0"
              aria-hidden="true"
            />
          )}
        </span>
      </div>
      <p
        className={`${SPLIT_VALUE_CLASS} font-extrabold ${
          hasLoggedDays ? 'text-foreground' : 'text-muted'
        }`}
      >
        {hasLoggedDays ? readout : '—'}
      </p>
      {hasLoggedDays ? (
        <>
          <div className={SPLIT_SIGNAL_ROW_CLASS}>
            <div className="w-full">
              <DayBalanceStrip
                days={ledger.days}
                variant="flat"
                colorMode="adherence"
                heightClass="h-2"
                testId="goal-plan-strip"
                ariaLabel={`${ledger.loggedDays} of ${ledger.windowDays} recent days logged`}
                getDayTitle={formatShortDate}
              />
            </div>
          </div>
          <p
            data-testid="goal-plan-adherence-caption"
            className={SPLIT_CAPTION_CLASS}
          >
            {stripCaption}
          </p>
        </>
      ) : (
        <div className={SPLIT_SIGNAL_ROW_CLASS}>
          <p className="text-xs leading-tight text-muted truncate">
            {emptyText}
          </p>
        </div>
      )}
    </div>
  );
};

/**
 * Pure helper computing segmented milestone blocks for an active phase (P2):
 * weight-based phases use 8 blocks labeled `start → target`; time-based phases
 * use 1 block per week up to 12 weeks, or 10 grouped blocks beyond 12 weeks.
 */
const buildPhaseProgressBlocks = (
  model: GoalPlanPhaseModel,
  units: UnitFormatter
) => {
  const { progress } = model;
  if (!progress || model.startsInDays !== 0) {
    return null;
  }

  let label = '';
  let segmentCount = 10;

  if (progress.kind === 'weight') {
    label = `${units.bodyWeight.format(model.weight.startKg)} → ${units.bodyWeight.format(model.weight.targetKg)}`;
    segmentCount = 8;
  } else if (model.totalDays) {
    const weeksTotal = Math.max(1, Math.round(model.totalDays / 7));
    const currentWeek = Math.min(
      weeksTotal,
      Math.max(1, Math.ceil((model.dayNumber ?? 1) / 7))
    );
    label = `Week ${currentWeek} of ${weeksTotal}`;
    segmentCount = weeksTotal <= 12 ? weeksTotal : 10;
  }

  const filledExact = (progress.percent / 100) * segmentCount;
  const segments = Array.from({ length: segmentCount }, (_, index) => {
    const rawPct = Math.max(0, Math.min(1, filledExact - index)) * 100;
    return index === 0 && progress.percent > 0 ? Math.max(rawPct, 24) : rawPct;
  });

  return { label, segments };
};

/**
 * Always-present Goal Progress card rendered below the Today hero when no
 * phase is active (G2 compact fresh state + grounded Target footer, G3
 * optional tappable stat halves).
 */
const GoalProgressCard = ({
  selectedGoal,
  goalConfig,
  model,
  ledger,
  units,
  showPhasePrompt,
  onStartPhase,
  onDismissPhasePrompt,
  onOpenWeightTracker,
  onOpenDayLedger,
  dismissedGoalNudge,
  onDismissGoalNudge,
  standalone = false,
}: GoalProgressCardProps) => {
  const { trend, projection } = model;
  const hasLoggedDays = ledger.loggedDays > 0;
  const nudgeText = describeNudge(model.nudge);
  const nudgeKind = model.nudge?.kind ?? null;
  const isNudgeDismissed =
    nudgeKind != null && dismissedGoalNudge === nudgeKind;
  const shouldShowNudge = Boolean(nudgeText) && !isNudgeDismissed;

  // Collapse the nudge with the grid-row + fade/rise transition: keep
  // rendering the last nudge while it exits, then unmount.
  const [nudgeState, setNudgeState] = useState(() => ({
    prevShow: shouldShowNudge,
    isExiting: false,
    text: shouldShowNudge ? nudgeText : null,
    kind: shouldShowNudge ? nudgeKind : null,
  }));

  if (nudgeState.prevShow !== shouldShowNudge) {
    setNudgeState({
      prevShow: shouldShowNudge,
      isExiting: nudgeState.prevShow && !shouldShowNudge && !isMotionOff(),
      text: shouldShowNudge ? nudgeText : nudgeState.text,
      kind: shouldShowNudge ? nudgeKind : nudgeState.kind,
    });
  } else if (
    shouldShowNudge &&
    (nudgeState.text !== nudgeText || nudgeState.kind !== nudgeKind)
  ) {
    setNudgeState({ ...nudgeState, text: nudgeText, kind: nudgeKind });
  }

  const isNudgeExiting = !shouldShowNudge && nudgeState.isExiting;
  const shouldRenderNudge = shouldShowNudge || isNudgeExiting;
  const renderedNudgeText = shouldShowNudge ? nudgeText : nudgeState.text;
  const renderedNudgeKind = shouldShowNudge ? nudgeKind : nudgeState.kind;

  useEffect(() => {
    if (!isNudgeExiting) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setNudgeState((current) =>
        current.isExiting ? { ...current, isExiting: false } : current
      );
    }, PHASE_PROMPT_EXIT_MS);
    return () => clearTimeout(timer);
  }, [isNudgeExiting]);

  const handleNudgeTransitionEnd = useCallback(
    (event: TransitionEvent) => {
      if (
        !isNudgeExiting ||
        event.target !== event.currentTarget ||
        event.propertyName !== 'grid-template-rows'
      ) {
        return;
      }
      setNudgeState((current) =>
        current.isExiting ? { ...current, isExiting: false } : current
      );
    },
    [isNudgeExiting]
  );

  const [promptState, setPromptState] = useState(() => ({
    prevShow: showPhasePrompt,
    isExiting: false,
    justDismissed: false,
  }));

  if (promptState.prevShow !== showPhasePrompt) {
    const dismissing = promptState.prevShow && !showPhasePrompt;
    setPromptState({
      prevShow: showPhasePrompt,
      isExiting: dismissing && !isMotionOff(),
      justDismissed: dismissing && !isMotionOff(),
    });
  }

  const isPromptExiting = !showPhasePrompt && promptState.isExiting;
  const shouldRenderPhasePrompt = showPhasePrompt || isPromptExiting;

  useEffect(() => {
    if (!isPromptExiting) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setPromptState((current) =>
        current.isExiting ? { ...current, isExiting: false } : current
      );
    }, PHASE_PROMPT_EXIT_MS);
    return () => clearTimeout(timer);
  }, [isPromptExiting]);

  const handlePromptTransitionEnd = useCallback(
    (event: TransitionEvent) => {
      if (
        !isPromptExiting ||
        event.target !== event.currentTarget ||
        event.propertyName !== 'opacity'
      ) {
        return;
      }
      setPromptState((current) =>
        current.isExiting ? { ...current, isExiting: false } : current
      );
    },
    [isPromptExiting]
  );

  const hasDetails = hasLoggedDays || Boolean(trend);
  const canOpenWeight = typeof onOpenWeightTracker === 'function';
  const canOpenLedger = typeof onOpenDayLedger === 'function';
  const goalTargetRate = Object.hasOwn(goals, selectedGoal)
    ? getGoalWeeklyTarget(selectedGoal, 'weight', units)
    : null;

  const leftTrendCell = (
    <div data-testid="goal-plan-trend" className="min-w-0">
      <div className={SPLIT_LABEL_ROW_CLASS}>
        <p className="text-[11px] font-semibold leading-none text-muted">
          Weekly pace
        </p>
        {canOpenWeight && (
          <ChevronRight
            size={13}
            className="text-muted/70 shrink-0"
            aria-hidden="true"
          />
        )}
      </div>
      {trend ? (
        <>
          <p className={`${SPLIT_VALUE_CLASS} font-extrabold text-foreground`}>
            {units.bodyWeight.formatRate(trend.weeklyRate)}
          </p>
          {trend.alignment && (
            <div className={SPLIT_SIGNAL_ROW_CLASS}>
              <p
                className={`text-xs leading-tight truncate ${trend.alignment.color}`}
              >
                {shortenVerdict(trend.alignment.text)}
              </p>
            </div>
          )}
        </>
      ) : (
        <>
          <p className={`${SPLIT_VALUE_CLASS} font-extrabold text-muted`}>—</p>
          <div className={SPLIT_SIGNAL_ROW_CLASS}>
            <p className="text-xs leading-tight text-muted truncate">
              {canOpenWeight ? 'Log weigh-in' : 'Need more data'}
            </p>
          </div>
        </>
      )}
      {goalTargetRate && (
        <p data-testid="goal-plan-target-rate" className={SPLIT_CAPTION_CLASS}>
          {goalTargetRate}
        </p>
      )}
    </div>
  );

  const rightLedgerCell = (
    <AdherenceSplitCell
      ledger={ledger}
      showChevron={canOpenLedger}
      emptyText={canOpenLedger ? 'Log meals' : 'No logs yet'}
    />
  );

  return (
    <div
      data-testid="goal-plan-band"
      className={
        standalone ? 'tracker-graph-switch' : 'pt-5 tracker-graph-switch'
      }
    >
      <div
        data-testid="goal-plan-progress-card"
        data-state="goal"
        className="bg-surface rounded-2xl border border-border shadow-lg p-5 md:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <GoalTargetIcon
              size={20}
              className="text-accent-blue shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h3 className="text-base font-bold text-foreground truncate leading-tight">
                Goal Progress
              </h3>
              <p className="text-xs text-muted tabular-nums mt-0.5 truncate">
                Day {model.dayInGoal} · {goalConfig.label}
              </p>
            </div>
          </div>
          {projection && (
            <p
              data-testid="goal-plan-projection"
              className="text-xs text-muted tabular-nums shrink-0"
            >
              {projection.isHolding && 'Holding '}
              <span className="font-semibold text-foreground">
                ~{units.bodyWeight.format(projection.weightKg)}
              </span>
              {!projection.isHolding && ` in ${projection.weeks} wk`}
            </p>
          )}
        </div>

        {hasDetails ? (
          <CardStatSplit
            testId="goal-plan-details"
            className="mt-4"
            left={
              canOpenWeight ? (
                <button
                  type="button"
                  onClick={onOpenWeightTracker}
                  aria-label="Weekly pace. Open weight tracker"
                  className={SPLIT_CELL_BUTTON_CLASS}
                >
                  {leftTrendCell}
                </button>
              ) : (
                leftTrendCell
              )
            }
            right={
              canOpenLedger ? (
                <button
                  type="button"
                  onClick={onOpenDayLedger}
                  aria-label="7d calories. Open daily balance"
                  className={SPLIT_CELL_BUTTON_CLASS}
                >
                  {rightLedgerCell}
                </button>
              ) : (
                rightLedgerCell
              )
            }
          />
        ) : (
          <p
            data-testid="goal-plan-empty"
            className="mt-4 text-sm text-muted leading-relaxed"
          >
            Weigh in and log meals to track your weekly pace and 7-day target
            adherence.
          </p>
        )}

        {shouldRenderNudge && (
          <div
            data-testid="goal-plan-nudge-collapse"
            data-exiting={isNudgeExiting ? 'true' : 'false'}
            aria-hidden={isNudgeExiting || undefined}
            onTransitionEnd={handleNudgeTransitionEnd}
            className="goal-card-collapse"
          >
            <div
              className={isNudgeExiting ? 'min-h-0 overflow-hidden' : 'min-h-0'}
            >
              <div className="goal-card-collapse-inner pt-4">
                <Nudge
                  onDismiss={
                    typeof onDismissGoalNudge === 'function' &&
                    renderedNudgeKind
                      ? () => onDismissGoalNudge(renderedNudgeKind)
                      : undefined
                  }
                  dismissDisabled={isNudgeExiting}
                >
                  {renderedNudgeText}
                </Nudge>
              </div>
            </div>
          </div>
        )}

        <div
          data-testid="goal-plan-footer"
          className="mt-4 border-t border-border/50 pt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted tabular-nums"
        >
          <p data-testid="goal-plan-footer-stat">
            {ledger.avgBalance7 !== null ? (
              <>
                7d avg{' '}
                <Value>
                  {formatSignedBalance(ledger.avgBalance7, units)}{' '}
                  {units.energy.unit}/d
                </Value>
              </>
            ) : (
              <>
                On target{' '}
                <Value>±{units.energy.format(ledger.tolerance)}</Value>
              </>
            )}
          </p>
          {(shouldRenderPhasePrompt || canOpenLedger) && (
            <div className="goal-footer-swap ml-auto">
              {shouldRenderPhasePrompt && (
                <div
                  data-testid="goal-plan-phase-prompt"
                  data-exiting={isPromptExiting ? 'true' : 'false'}
                  aria-hidden={isPromptExiting || undefined}
                  onTransitionEnd={handlePromptTransitionEnd}
                  className="goal-footer-prompt inline-flex items-center gap-1.5"
                >
                  <button
                    type="button"
                    onClick={onStartPhase}
                    disabled={isPromptExiting}
                    tabIndex={isPromptExiting ? -1 : undefined}
                    className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-accent-blue pressable-inline focus-ring"
                  >
                    Start a phase
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                  {typeof onDismissPhasePrompt === 'function' && (
                    <button
                      type="button"
                      onClick={onDismissPhasePrompt}
                      disabled={isPromptExiting}
                      tabIndex={isPromptExiting ? -1 : undefined}
                      aria-label="Hide phase prompt"
                      className="-m-1 inline-flex shrink-0 items-center justify-center rounded-md p-1 text-muted/70 transition-colors pressable-inline focus-ring md:hover:text-foreground"
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
              {!showPhasePrompt && canOpenLedger && (
                <button
                  type="button"
                  onClick={onOpenDayLedger}
                  className={`inline-flex shrink-0 items-center gap-0.5 font-medium text-muted pressable-inline focus-ring md:hover:text-foreground ${
                    promptState.justDismissed ? 'goal-footer-enter' : ''
                  }`}
                >
                  View daily balance
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const Value = ({ children }: { children: ReactNode }) => (
  <span className="font-semibold text-foreground">{children}</span>
);

/** Standalone Active Phase card rendered below the Today hero while a phase runs. */
const PhaseProgressCard = ({
  model,
  ledger,
  goalType,
  units,
  onOpenActivePhase,
  standalone = false,
}: PhaseProgressCardProps) => {
  const { progress } = model;
  const { startKg, currentKg, changeKg, targetKg } = model.weight;
  const { plannedWeeklyRateKg, trend } = model.pace;
  const timing = describePhaseTiming(model);
  const endText = describePhaseEnd(model);
  // The ending / overdue nudge and "Starts in ..." already speak about dates.
  const showEndDate =
    model.state === GOAL_PLAN_STATE.PHASE &&
    model.endDate &&
    model.startsInDays === 0;

  const target =
    targetKg !== null
      ? units.bodyWeight.format(targetKg)
      : model.targetBodyFat !== null
        ? `${formatBodyFat(model.targetBodyFat)}% BF`
        : null;
  // Without a planned rate, the phase's goal band is both target and judge.
  const hasPlan = plannedWeeklyRateKg !== null;
  const targetRate = hasPlan
    ? units.bodyWeight.formatRate(plannedWeeklyRateKg)
    : Object.hasOwn(goals, goalType)
      ? getGoalWeeklyTarget(goalType, 'weight', units)
      : null;
  const phaseTargetRateLabel = targetRate
    ? hasPlan
      ? `Target ${targetRate}`
      : targetRate
    : null;
  const verdict = hasPlan
    ? model.pace.verdict
    : trend && getGoalAlignmentText(trend, goalType);

  const hasWeights = startKg !== null || currentKg !== null;
  let footerLeft: ReactNode = null;
  if (hasWeights) {
    footerLeft = (
      <>
        {startKg !== null && (
          <>
            Start <Value>{units.bodyWeight.format(startKg)}</Value>
          </>
        )}
        {currentKg !== null && (
          <>
            {startKg !== null && ' · '}
            Now <Value>{units.bodyWeight.format(currentKg)}</Value>
            {changeKg !== null &&
              ` (${units.bodyWeight.formatDelta(changeKg)})`}
          </>
        )}
      </>
    );
  } else if (model.startDate) {
    footerLeft = `Since ${formatDateLabel(model.startDate)}`;
  }

  let footerRight: ReactNode = null;
  if (target) {
    footerRight = (
      <>
        Target <Value>{target}</Value>
      </>
    );
  } else if (model.startDate && hasWeights) {
    footerRight = `Since ${formatShortDate(model.startDate)}`;
  }

  const progressBlocks = buildPhaseProgressBlocks(model, units);
  const isInteractive = typeof onOpenActivePhase === 'function';
  const cardContent = (
    <div data-testid="goal-plan-phase" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <PhaseIcon
            size={20}
            className="text-accent-blue shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h3 className="text-base font-bold text-foreground truncate leading-tight">
              {model.phaseName}
            </h3>
            <p className="text-xs text-muted tabular-nums mt-0.5 truncate">
              {timing}
              {showEndDate && ` · ends ${formatShortDate(model.endDate)}`}
            </p>
          </div>
        </div>
        {isInteractive && (
          <ChevronRight
            size={18}
            className="text-muted shrink-0"
            aria-hidden="true"
          />
        )}
      </div>

      {progress && progressBlocks && (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          aria-label={
            progress.kind === 'weight'
              ? 'Progress toward target weight'
              : 'Phase time elapsed'
          }
          data-testid="goal-plan-progress"
        >
          <div className="flex items-baseline justify-between gap-2 text-[11px] tabular-nums mb-1.5">
            <span className="text-muted truncate">{progressBlocks.label}</span>
            <span className="font-semibold text-foreground shrink-0">
              {progress.percent}%
            </span>
          </div>
          <div className="flex items-center gap-1">
            {progressBlocks.segments.map((fillPct, index) => (
              <div
                key={index}
                data-progress-segment={index}
                className="flex-1 h-2 rounded-full overflow-hidden bg-surface-highlight"
              >
                {fillPct > 0 && (
                  <div
                    className="h-full rounded-full bg-accent-blue"
                    style={{ width: `${fillPct}%` }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <CardStatSplit
        testId="goal-plan-phase-split"
        className=""
        left={
          <div data-testid="goal-plan-phase-pace" className="min-w-0">
            <div className={SPLIT_LABEL_ROW_CLASS}>
              <p className="text-[11px] font-semibold leading-none text-muted">
                Pace
              </p>
            </div>
            {model.startsInDays > 0 ? (
              <>
                <p className={`${SPLIT_VALUE_CLASS} font-bold text-foreground`}>
                  Upcoming
                </p>
                <div className={SPLIT_SIGNAL_ROW_CLASS}>
                  <p className="text-xs leading-tight text-muted truncate">
                    Starts {formatShortDate(model.startDate)}
                  </p>
                </div>
              </>
            ) : trend ? (
              <>
                <p
                  className={`${SPLIT_VALUE_CLASS} font-extrabold text-foreground`}
                >
                  {units.bodyWeight.formatRate(trend.weeklyRate)}
                </p>
                {verdict && (
                  <div className={SPLIT_SIGNAL_ROW_CLASS}>
                    <p
                      className={`text-xs leading-tight truncate ${verdict.color}`}
                    >
                      {shortenVerdict(verdict.text)}
                    </p>
                  </div>
                )}
              </>
            ) : currentKg !== null ? (
              <>
                <p className={`${SPLIT_VALUE_CLASS} font-bold text-foreground`}>
                  Pending
                </p>
                <div className={SPLIT_SIGNAL_ROW_CLASS}>
                  <p className="text-xs leading-tight text-muted truncate">
                    Rate after {PHASE_RATE_MIN_SPAN_DAYS} days
                  </p>
                </div>
              </>
            ) : (
              <>
                <p className={`${SPLIT_VALUE_CLASS} font-extrabold text-muted`}>
                  —
                </p>
                <div className={SPLIT_SIGNAL_ROW_CLASS}>
                  <p className="text-xs leading-tight text-muted truncate">
                    No weigh-in yet
                  </p>
                </div>
              </>
            )}
            {phaseTargetRateLabel && (
              <p
                data-testid="goal-plan-phase-target-rate"
                className={SPLIT_CAPTION_CLASS}
              >
                {phaseTargetRateLabel}
              </p>
            )}
          </div>
        }
        right={<AdherenceSplitCell ledger={ledger} />}
      />

      {(footerLeft || footerRight) && (
        <div
          data-testid="goal-plan-phase-facts"
          className="border-t border-border/50 pt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-muted tabular-nums"
        >
          {footerLeft && (
            <p data-testid="goal-plan-phase-start">{footerLeft}</p>
          )}
          {footerRight && (
            <p data-testid="goal-plan-phase-target" className="ml-auto">
              {footerRight}
            </p>
          )}
        </div>
      )}

      {endText && (
        <Nudge
          tone={
            model.state === GOAL_PLAN_STATE.PHASE_OVERDUE ? 'orange' : 'amber'
          }
        >
          {endText}
        </Nudge>
      )}
    </div>
  );

  return (
    <div
      className={
        standalone ? 'tracker-graph-switch' : 'pt-5 tracker-graph-switch'
      }
    >
      {isInteractive ? (
        <button
          type="button"
          onClick={onOpenActivePhase}
          data-testid="goal-plan-progress-card"
          data-state={model.state}
          aria-label={`${model.phaseName}. Open phase`}
          className="w-full text-left bg-surface rounded-2xl border border-border shadow-lg p-5 md:p-6 transition-all pressable-card focus-ring md:hover:border-accent-blue/40"
        >
          {cardContent}
        </button>
      ) : (
        <div
          data-testid="goal-plan-progress-card"
          data-state={model.state}
          className="bg-surface rounded-2xl border border-border shadow-lg p-5 md:p-6"
        >
          {cardContent}
        </div>
      )}
    </div>
  );
};

export interface UseGoalPlanCardStateParams {
  selectedGoal: string;
  goalConfig?: GoalConfig | null;
  goalDurationDays?: number;
  activePhase?: PhaseView | null;
  balanceTarget?: DeficitKcal | null;
  calorieTarget?: GoalTileInput['calorieTarget'];
  todayCalorieTarget?: number | null;
  todayTdee?: number | null;
  subtitleOverride?: string | null;
  weightEntries?: WeightEntry[];
  dailySnapshots?: DailySnapshots | null;
  onTargetTolerance?: number;
  dismissedGoalNudge?: GoalPlanNudgeKind | null;
  onDismissGoalNudge?: (kind: GoalPlanNudgeKind | null) => void;
}

export const useGoalPlanCardState = ({
  selectedGoal,
  goalConfig,
  goalDurationDays,
  activePhase,
  balanceTarget,
  calorieTarget = null,
  todayCalorieTarget = null,
  todayTdee = null,
  subtitleOverride = null,
  weightEntries,
  dailySnapshots,
  onTargetTolerance,
  dismissedGoalNudge = null,
  onDismissGoalNudge,
}: UseGoalPlanCardStateParams) => {
  const units = useUnits();
  const todayKey = getTodayDateKey();

  const weightTrend = useMemo(
    () => calculateWeightTrend(weightEntries),
    [weightEntries]
  );
  const alignment = useMemo(
    () => getGoalAlignmentText(weightTrend, selectedGoal),
    [weightTrend, selectedGoal]
  );
  const model = useMemo(
    () =>
      buildGoalPlanCardModel({
        selectedGoal,
        goalDurationDays,
        phase: activePhase,
        weightEntries,
        weightTrend,
        alignment,
        todayKey,
      }),
    [
      selectedGoal,
      goalDurationDays,
      activePhase,
      weightEntries,
      weightTrend,
      alignment,
      todayKey,
    ]
  );
  const isGoalState = model.state === GOAL_PLAN_STATE.GOAL;
  const ledger = useMemo(
    () =>
      buildDayLedgerCardSummary({
        ...(isGoalState || !activePhase
          ? { snapshots: dailySnapshots, todayKey }
          : selectPhaseLedgerInput({
              phase: activePhase,
              snapshots: dailySnapshots,
              todayKey,
            })),
        currentGoal: selectedGoal,
        tolerance: onTargetTolerance,
        windowDays: GOAL_PLAN_STRIP_DAYS,
      }),
    [
      isGoalState,
      activePhase,
      dailySnapshots,
      selectedGoal,
      onTargetTolerance,
      todayKey,
    ]
  );

  // A phase can own a smart delta that differs from the goal's nominal one.
  const description = isGoalState
    ? describeGoal(selectedGoal, goalConfig, units)
    : describeActiveGoalTarget(selectedGoal, goalConfig, units, balanceTarget);

  const calorieSummary = useMemo(
    () =>
      buildGoalTileCalorieSummary({
        selectedGoal,
        balanceTarget: isGoalState ? null : balanceTarget,
        calorieTarget,
        todayCalorieTarget,
        todayTdee,
        units,
        fallbackDescription: description,
        subtitleOverride,
      }),
    [
      selectedGoal,
      isGoalState,
      balanceTarget,
      calorieTarget,
      todayCalorieTarget,
      todayTdee,
      units,
      description,
      subtitleOverride,
    ]
  );

  // A dismissal lasts only while the same goal-state nudge is active. Once
  // the condition clears/changes (or a phase takes over the card), forget the
  // dismissal so the nudge can show again if it later comes back.
  const activeNudgeKind =
    model.state === GOAL_PLAN_STATE.GOAL ? (model.nudge?.kind ?? null) : null;
  useEffect(() => {
    if (
      dismissedGoalNudge != null &&
      dismissedGoalNudge !== activeNudgeKind &&
      typeof onDismissGoalNudge === 'function'
    ) {
      onDismissGoalNudge(null);
    }
  }, [dismissedGoalNudge, activeNudgeKind, onDismissGoalNudge]);

  return {
    units,
    model,
    isGoalState,
    ledger,
    description,
    calorieSummary,
  };
};

type GoalPlanDerivedState = ReturnType<typeof useGoalPlanCardState>;

export interface GoalTodayCardProps {
  goalConfig?: GoalConfig | null;
  model: GoalPlanDerivedState['model'];
  isGoalState: boolean;
  description?: string;
  calorieSummary: GoalPlanDerivedState['calorieSummary'];
  isGoalLocked?: boolean;
  onGoalClick?: () => void;
  onOpenBreakdown?: GoalCapReadoutProps['onClick'];
  onOpenGoalInfo?: () => void;
  onOpenActivePhase?: () => void;
  heroStyle?: string;
  heroTopTile?: ReactNode;
  heroActionPill?: ReactNode;
  straddlingTiles?: ReactNode;
  activityBurnSection?: ReactNode;
}

/** Card 1: Strictly "Today" — colored goal cap, configurable tiles, and Activity Burn. */
export const GoalTodayCard = ({
  goalConfig,
  model,
  isGoalState,
  description,
  calorieSummary,
  isGoalLocked,
  onGoalClick,
  onOpenBreakdown,
  onOpenGoalInfo,
  onOpenActivePhase,
  heroStyle = DEFAULT_HOME_HERO_STYLE_KEY,
  heroTopTile = null,
  heroActionPill = null,
  straddlingTiles = null,
  activityBurnSection = null,
}: GoalTodayCardProps) => {
  if (!goalConfig) {
    return null;
  }

  const topTile = heroTopTile ?? heroActionPill;
  const resolvedHeroStyle = normalizeHomeHeroStyleKey(heroStyle);
  const isSurfaceNative = isSurfaceNativeHomeHeroStyle(resolvedHeroStyle);
  const { colorVar, inkVar } = resolveGoalCapTokenVars(goalConfig.color);
  const GoalIcon = goalConfig.icon;
  const capVars = {
    '--hero-goal-rgb': `var(${colorVar})`,
    '--hero-goal-ink': `var(${inkVar})`,
  };
  const capInkStyle = isSurfaceNative
    ? undefined
    : { color: 'rgb(var(--hero-goal-ink))' };
  const capActionClass = isSurfaceNative
    ? 'border border-foreground/20 bg-surface/75 text-foreground shadow-sm md:hover:bg-surface'
    : 'border border-current/20 bg-current/12 text-current md:hover:bg-current/20';

  const burnBandClass = straddlingTiles
    ? 'border-t border-border/50 px-5 pt-2.5 pb-4 md:px-6 md:pt-3 md:pb-5'
    : 'border-t border-border/50 px-5 pt-3 pb-4 md:px-6 md:pt-3.5 md:pb-5';

  return (
    <div
      data-testid="goal-plan-card"
      data-state={model.state}
      data-hero-style={resolvedHeroStyle}
      className="bg-surface rounded-2xl border border-border shadow-lg overflow-hidden"
    >
      {/* Upper Goal Cap + Straddling Configurable Tiles */}
      <div className="relative" style={capVars}>
        <GoalCapBackdrop heroStyle={resolvedHeroStyle} />

        <div
          className={`relative z-10 px-5 pt-5 md:px-6 md:pt-6 ${
            straddlingTiles ? 'pb-3' : 'pb-4'
          }`}
          style={capInkStyle}
        >
          {/* Single-line de-cluttered header: goal type only (phase name lives in Card 2) */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {GoalIcon && (
                <GoalIcon
                  size={19}
                  className={`shrink-0 ${
                    isSurfaceNative
                      ? goalConfig.color.replace('bg-', 'text-')
                      : ''
                  }`}
                  aria-hidden="true"
                />
              )}
              <span className="truncate text-lg font-bold tracking-tight">
                {goalConfig.label}
              </span>
              {model.state === GOAL_PLAN_STATE.GOAL &&
                model.dayInGoal != null && (
                  <>
                    <span aria-hidden="true" className="opacity-70">
                      ·
                    </span>
                    <span
                      data-testid="goal-plan-day-badge"
                      className="shrink-0 text-base font-medium opacity-80 tabular-nums"
                    >
                      Day {model.dayInGoal}
                    </span>
                  </>
                )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {!isGoalState ? (
                <button
                  type="button"
                  onClick={onOpenActivePhase}
                  data-testid="goal-plan-lock-badge"
                  aria-label="Set by your phase. Open phase"
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-semibold transition-colors pressable-inline focus-ring ${capActionClass}`}
                >
                  <Lock size={14} aria-hidden="true" />
                  <span>Open phase</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              ) : isGoalLocked ? (
                <button
                  type="button"
                  disabled
                  data-testid="goal-plan-lock-badge"
                  aria-label="Set by your phase"
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-semibold cursor-default opacity-75 ${capActionClass}`}
                >
                  <Lock size={14} aria-hidden="true" />
                  <span>Phase</span>
                </button>
              ) : (
                typeof onGoalClick === 'function' && (
                  <button
                    type="button"
                    onClick={onGoalClick}
                    aria-label="Change goal"
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-semibold transition-colors pressable-inline focus-ring ${capActionClass}`}
                  >
                    <span>Change goal</span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                )
              )}
              {typeof onOpenGoalInfo === 'function' && (
                <button
                  type="button"
                  onClick={onOpenGoalInfo}
                  aria-label="About goals"
                  className={`-m-1.5 p-2 rounded-full transition-opacity pressable-inline focus-ring ${
                    isSurfaceNative
                      ? 'text-muted md:hover:text-foreground'
                      : 'text-current opacity-75 md:hover:opacity-100'
                  }`}
                >
                  <Info size={20} />
                </button>
              )}
            </div>
          </div>

          {/* Target Calories + Configurable Top HeroActionTile */}
          <div
            data-testid="goal-plan-top-row"
            className={
              topTile
                ? 'mt-2.5 grid grid-cols-2 items-center gap-3'
                : 'mt-2.5 flex items-center justify-between gap-3'
            }
          >
            <GoalCapReadout
              goalConfig={goalConfig}
              description={description}
              calorieSummary={calorieSummary}
              onClick={onOpenBreakdown}
              isSurfaceNative={isSurfaceNative}
            />
            {topTile}
          </div>
        </div>

        {/* Opaque straddling HeroActionTiles */}
        {straddlingTiles && (
          <div
            className={`relative z-10 px-5 md:px-6 ${
              activityBurnSection ? 'pb-3' : 'pb-1'
            }`}
          >
            {straddlingTiles}
          </div>
        )}
      </div>

      {/* Today's Activity Burn sits directly under the Today tiles */}
      {activityBurnSection && (
        <div data-testid="goal-plan-burn-band" className={burnBandClass}>
          {activityBurnSection}
        </div>
      )}
    </div>
  );
};

export interface GoalPlanProgressSectionProps {
  selectedGoal: string;
  goalConfig?: GoalConfig | null;
  activePhase?: PhaseView | null;
  model: GoalPlanDerivedState['model'];
  ledger: GoalPlanDerivedState['ledger'];
  units: GoalPlanDerivedState['units'];
  showPhasePrompt?: boolean;
  onStartPhase?: () => void;
  onDismissPhasePrompt?: () => void;
  onOpenWeightTracker?: (() => void) | null;
  onOpenDayLedger?: (() => void) | null;
  onOpenActivePhase?: () => void;
  dismissedGoalNudge?: GoalPlanNudgeKind | null;
  onDismissGoalNudge?: (kind: GoalPlanNudgeKind | null) => void;
  standalone?: boolean;
}

/** Card 2: Multi-week horizon — standalone Active Phase or Goal Progress card. */
export const GoalPlanProgressSection = ({
  selectedGoal,
  goalConfig,
  activePhase,
  model,
  ledger,
  units,
  showPhasePrompt = true,
  onStartPhase,
  onDismissPhasePrompt,
  onOpenWeightTracker = null,
  onOpenDayLedger = null,
  onOpenActivePhase,
  dismissedGoalNudge = null,
  onDismissGoalNudge,
  standalone = false,
}: GoalPlanProgressSectionProps) => {
  if (!goalConfig) {
    return null;
  }

  return model.state === GOAL_PLAN_STATE.GOAL ? (
    <GoalProgressCard
      key={model.state}
      selectedGoal={selectedGoal}
      goalConfig={goalConfig}
      model={model}
      ledger={ledger}
      units={units}
      showPhasePrompt={showPhasePrompt}
      onStartPhase={onStartPhase}
      onDismissPhasePrompt={onDismissPhasePrompt}
      onOpenWeightTracker={onOpenWeightTracker}
      onOpenDayLedger={onOpenDayLedger}
      dismissedGoalNudge={dismissedGoalNudge}
      onDismissGoalNudge={onDismissGoalNudge}
      standalone={standalone}
    />
  ) : (
    <PhaseProgressCard
      key={model.state}
      model={model}
      ledger={ledger}
      goalType={activePhase?.goalType ?? ''}
      units={units}
      onOpenActivePhase={onOpenActivePhase}
      standalone={standalone}
    />
  );
};

/**
 * Split Home Hero & Progress cards.
 * Card 1 stays strictly "Today" (colored goal cap, configurable hero action
 * tiles, and Today's Activity Burn). Card 2 renders the multi-week horizon
 * directly below: either a tappable Active Phase card with segmented progress
 * blocks (P2) or an always-present Goal Progress card (G2 + G3).
 *
 * Numbers come from `buildGoalPlanCardModel` + `buildDayLedgerCardSummary`;
 * missing data is left out, never a zero.
 */
export const GoalPlanCard = ({
  selectedGoal,
  goalConfig,
  goalDurationDays,
  isGoalLocked,
  activePhase,
  balanceTarget,
  calorieTarget = null,
  todayCalorieTarget = null,
  todayTdee = null,
  subtitleOverride = null,
  weightEntries,
  dailySnapshots,
  onTargetTolerance,
  onGoalClick,
  onOpenBreakdown,
  onOpenGoalInfo,
  onOpenActivePhase,
  onStartPhase,
  onOpenWeightTracker = null,
  onOpenDayLedger = null,
  onDismissPhasePrompt,
  showPhasePrompt = true,
  dismissedGoalNudge = null,
  onDismissGoalNudge,
  heroStyle = DEFAULT_HOME_HERO_STYLE_KEY,
  heroTopTile = null,
  heroActionPill = null,
  straddlingTiles = null,
  activityBurnSection = null,
}: GoalPlanCardProps) => {
  const { units, model, isGoalState, ledger, description, calorieSummary } =
    useGoalPlanCardState({
      selectedGoal,
      goalConfig,
      goalDurationDays,
      activePhase,
      balanceTarget,
      calorieTarget,
      todayCalorieTarget,
      todayTdee,
      subtitleOverride,
      weightEntries,
      dailySnapshots,
      onTargetTolerance,
      dismissedGoalNudge,
      onDismissGoalNudge,
    });

  if (!goalConfig) {
    return null;
  }

  return (
    <div>
      <GoalTodayCard
        goalConfig={goalConfig}
        model={model}
        isGoalState={isGoalState}
        description={description}
        calorieSummary={calorieSummary}
        isGoalLocked={isGoalLocked}
        onGoalClick={onGoalClick}
        onOpenBreakdown={onOpenBreakdown}
        onOpenGoalInfo={onOpenGoalInfo}
        onOpenActivePhase={onOpenActivePhase}
        heroStyle={heroStyle}
        heroTopTile={heroTopTile}
        heroActionPill={heroActionPill}
        straddlingTiles={straddlingTiles}
        activityBurnSection={activityBurnSection}
      />
      <GoalPlanProgressSection
        selectedGoal={selectedGoal}
        goalConfig={goalConfig}
        activePhase={activePhase}
        model={model}
        ledger={ledger}
        units={units}
        showPhasePrompt={showPhasePrompt}
        onStartPhase={onStartPhase}
        onDismissPhasePrompt={onDismissPhasePrompt}
        onOpenWeightTracker={onOpenWeightTracker}
        onOpenDayLedger={onOpenDayLedger}
        onOpenActivePhase={onOpenActivePhase}
        dismissedGoalNudge={dismissedGoalNudge}
        onDismissGoalNudge={onDismissGoalNudge}
      />
    </div>
  );
};
