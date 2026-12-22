import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Flame,
  Info,
  Lock,
  Minus,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useUnits } from '../../../hooks/useUnits';
import { useFirstFit } from '../../../hooks/useFirstFit';
import {
  DEFAULT_HOME_HERO_STYLE_KEY,
  isSurfaceNativeHomeHeroStyle,
  normalizeHomeHeroStyleKey,
  resolveGoalCapTokenVars,
} from '../../../constants/appearance/homeHeroStyle';
import {
  describeActiveGoalTarget,
  describeGoal,
} from '../../../utils/units/goalDescription';
import { buildDayLedgerCardSummary } from '../../../utils/calculations/dayLedgerPresentation';
import {
  buildGoalPlanCardModel,
  buildGoalTileCalorieSummary,
  GOAL_PLAN_NUDGE,
  GOAL_PLAN_STATE,
  GOAL_PLAN_STRIP_DAYS,
  PHASE_RATE_MIN_SPAN_DAYS,
  selectPhaseLedgerInput,
  shortenVerdict,
} from '../../../utils/calculations/goalPlanCard';
import {
  calculateWeightTrend,
  formatDateLabel,
} from '../../../utils/measurements/weight';
import { formatBodyFat } from '../../../utils/measurements/bodyFat';
import {
  getGoalAlignmentText,
  getGoalWeeklyTarget,
} from '../../../utils/visuals/trackerHelpers';
import { getTodayDateKey } from '../../../utils/data/dateKeys';
import { isMotionOff } from '../../../utils/visuals/motionPreference';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints';
import { useCardHint } from '../../../hooks/useCardHint';
import { goals } from '../../../constants/goals/goals';
import { DayBalanceStrip } from './DayBalanceStrip';
import { CardHintAnchor, CardHintFooter } from './CardHint';

const SHORT_DATE = { month: 'short', day: 'numeric' };
const BELOW_TILE_STACK_CLASS = 'flex flex-col gap-3';
const PHASE_PROMPT_EXIT_MS = 240;

/**
 * Shared cap backdrop layer for the 3 locked-in Appearance -> Home card styles.
 * Reused by `HomeLayoutSettingsSection` so its live preview always stays 1:1.
 */
export const GoalCapBackdrop = ({ heroStyle }) => {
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

const formatShortDate = (dateKey) => formatDateLabel(dateKey, SHORT_DATE);

const TrendIcon = ({ weeklyRate }) => {
  const iconProps = {
    size: 16,
    className: 'shrink-0 text-muted',
    'aria-hidden': true,
  };
  if (weeklyRate < -0.1) return <TrendingDown {...iconProps} />;
  if (weeklyRate > 0.1) return <TrendingUp {...iconProps} />;
  return <Minus {...iconProps} />;
};

const Nudge = ({
  children,
  tone = 'amber',
  onDismiss,
  dismissDisabled = false,
}) => (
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

const describeNudge = (nudge) => {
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
const describePhaseTiming = (model) => {
  if (model.startsInDays > 0) {
    return model.startsInDays === 1
      ? 'Starts tomorrow'
      : `Starts in ${model.startsInDays} days`;
  }
  if (model.totalDays !== null) {
    return `Day ${Math.min(model.dayNumber, model.totalDays)} of ${model.totalDays}`;
  }
  return `Day ${model.dayNumber}`;
};

const describePhaseEnd = (model) => {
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
}) => {
  const { isSeen: hintSeen, markSeen: markHintSeen } = useCardHint(
    CARD_HINT_KEYS.HOME_GOAL
  );
  const handleClick = (event) => {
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
              className="mt-1 text-sm font-medium opacity-85 tabular-nums truncate"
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

/** On-target count, streak and the 7-day strip. */
const Adherence = ({ ledger }) => (
  <div data-testid="goal-plan-adherence">
    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <span className="text-sm text-muted">
        {ledger.judgedDays > 0
          ? `${ledger.onTargetDays} of ${ledger.judgedDays} logged ${
              ledger.judgedDays === 1 ? 'day' : 'days'
            } on target`
          : `${ledger.loggedDays} of ${ledger.windowDays} days logged`}
      </span>
      {ledger.streak >= 2 && (
        <span className="inline-flex items-center gap-1 rounded-full border border-accent-orange/40 bg-accent-orange/15 px-2 py-0.5 text-[11px] font-semibold text-accent-orange">
          <Flame size={12} aria-hidden="true" />
          {ledger.streak}-day streak
        </span>
      )}
    </div>
    <DayBalanceStrip
      days={ledger.days}
      variant="flat"
      colorMode="adherence"
      heightClass="h-2.5"
      testId="goal-plan-strip"
      ariaLabel={`${ledger.loggedDays} of ${ledger.windowDays} recent days logged`}
      getDayTitle={formatShortDate}
    />
  </div>
);

/** The weekly rate and verdict, with the projection beside it on one line. */
const TrendLine = ({ trend, projection, units }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
    <p
      data-testid="goal-plan-trend"
      className="flex min-w-0 items-center gap-1.5 text-foreground"
    >
      <TrendIcon weeklyRate={trend.weeklyRate} />
      <span className="min-w-0">
        <span className="font-semibold">
          {units.bodyWeight.formatRate(trend.weeklyRate)}
        </span>
        {trend.alignment && (
          <span className={trend.alignment.color}>
            {' · '}
            {shortenVerdict(trend.alignment.text)}
          </span>
        )}
      </span>
    </p>
    {projection && (
      <p data-testid="goal-plan-projection" className="text-muted">
        {projection.isHolding && 'Holding '}
        <span className="font-semibold text-foreground">
          ~{units.bodyWeight.format(projection.weightKg)}
        </span>
        {!projection.isHolding && ` in ${projection.weeks} wk`}
      </p>
    )}
  </div>
);

const GoalStateBody = ({
  model,
  ledger,
  units,
  showPhasePrompt,
  onStartPhase,
  onDismissPhasePrompt,
  dismissedGoalNudge,
  onDismissGoalNudge,
  activityBurnSection = null,
  hasStraddlingTiles = false,
}) => {
  const { trend, projection } = model;
  const hasLoggedDays = ledger.loggedDays > 0;
  const nudgeText = describeNudge(model.nudge);
  const nudgeKind = model.nudge?.kind ?? null;
  const isNudgeDismissed =
    nudgeKind != null && dismissedGoalNudge === nudgeKind;
  const shouldShowNudge = Boolean(nudgeText) && !isNudgeDismissed;

  // Collapse the nudge with the same grid-row + fade/rise transition as the
  // phase prompt: keep rendering the last nudge while it exits, then unmount.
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
    (event) => {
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
  }));

  if (promptState.prevShow !== showPhasePrompt) {
    setPromptState({
      prevShow: showPhasePrompt,
      isExiting: promptState.prevShow && !showPhasePrompt && !isMotionOff(),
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
    (event) => {
      if (
        !isPromptExiting ||
        event.target !== event.currentTarget ||
        event.propertyName !== 'grid-template-rows'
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
  const hasActiveGoalContent = hasDetails || shouldShowNudge || showPhasePrompt;
  const hasGoalBand =
    hasDetails || shouldRenderNudge || shouldRenderPhasePrompt;
  const isGoalBandExiting = hasGoalBand && !hasActiveGoalContent;
  const burnTopClass =
    hasGoalBand || !hasStraddlingTiles
      ? 'border-t border-border/50 pt-4 md:pt-5'
      : 'pt-3 md:pt-4';

  if (!hasGoalBand && !activityBurnSection) {
    return null;
  }

  return (
    <>
      {/* Band 1: Goal adherence, trend, dismissible nudge & Start a phase prompt. */}
      {hasGoalBand && (
        <div
          data-testid="goal-plan-band"
          data-exiting={isGoalBandExiting ? 'true' : 'false'}
          className="goal-card-band px-5 md:px-6"
        >
          {hasDetails && (
            <div
              data-testid="goal-plan-details"
              className={BELOW_TILE_STACK_CLASS}
            >
              {hasLoggedDays && <Adherence ledger={ledger} />}
              {trend && (
                <TrendLine
                  trend={trend}
                  projection={projection}
                  units={units}
                />
              )}
            </div>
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
                className={
                  isNudgeExiting ? 'min-h-0 overflow-hidden' : 'min-h-0'
                }
              >
                <div
                  className={`goal-card-collapse-inner ${
                    hasDetails
                      ? 'pt-3'
                      : isNudgeExiting && shouldRenderPhasePrompt
                        ? 'pb-3'
                        : ''
                  }`}
                >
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
          {shouldRenderPhasePrompt && (
            <div
              data-testid="goal-plan-phase-prompt-collapse"
              data-exiting={isPromptExiting ? 'true' : 'false'}
              aria-hidden={isPromptExiting || undefined}
              onTransitionEnd={handlePromptTransitionEnd}
              className="goal-card-collapse"
            >
              <div
                className={
                  isPromptExiting ? 'min-h-0 overflow-hidden' : 'min-h-0'
                }
              >
                <div
                  data-testid="goal-plan-phase-prompt"
                  className={`goal-card-collapse-inner flex w-full items-center justify-between gap-2 text-sm ${
                    hasDetails || shouldShowNudge ? 'pt-3' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-1">
                    <span className="text-muted">Give it an end date</span>
                    {typeof onDismissPhasePrompt === 'function' && (
                      <button
                        type="button"
                        onClick={onDismissPhasePrompt}
                        disabled={isPromptExiting}
                        tabIndex={isPromptExiting ? -1 : undefined}
                        aria-label="Hide phase prompt"
                        className="-m-1.5 inline-flex shrink-0 items-center justify-center rounded-md p-1.5 text-muted/70 transition-colors pressable-inline focus-ring md:hover:text-foreground"
                      >
                        <X
                          size={12}
                          className="translate-y-px"
                          aria-hidden="true"
                        />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onStartPhase}
                    disabled={isPromptExiting}
                    tabIndex={isPromptExiting ? -1 : undefined}
                    className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-accent-blue pressable-inline focus-ring"
                  >
                    Start a phase
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Band 2: Direct transplant of Today's Activity Burn. Omit the top divider
          when it sits directly beneath the straddling tiles with no Band 1 above it. */}
      {activityBurnSection && (
        <div
          data-testid="goal-plan-burn-band"
          className={`px-5 pb-6 md:px-6 md:pb-7 ${burnTopClass}`}
        >
          {activityBurnSection}
        </div>
      )}
    </>
  );
};

const Value = ({ children }) => (
  <span className="font-semibold text-foreground">{children}</span>
);

/** One line of phase facts; `right` drops under when both cannot fit. */
const PhaseRow = ({ testId, left, right }) => (
  <div
    data-testid={testId}
    className="flex flex-wrap items-baseline justify-between gap-x-2"
  >
    <p>{left}</p>
    {right && <p className="ml-auto">{right}</p>}
  </div>
);

/** Widest first: the two-line layouts, then one short line per fact. */
const PHASE_FACTS_LAYOUTS = ['two-lines', 'two-lines-tight', 'short-lines'];

/**
 * Start, target and current weight with the planned and measured weekly rate,
 * in the widest layout that fits: two lines (start and target, then current);
 * the same without the repeated "Target" / "Current" before the rates; else one
 * short line per fact, which holds up at the larger text sizes. A value with no
 * data behind it is left out or says why.
 */
const PhaseFacts = ({ model, goalType, units }) => {
  const { startKg, currentKg, changeKg, targetKg } = model.weight;
  const { plannedWeeklyRateKg, trend } = model.pace;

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
  const verdict = hasPlan
    ? model.pace.verdict
    : trend && getGoalAlignmentText(trend, goalType);
  const { frameRef, probeRef, firstFit } = useFirstFit();

  const start = (
    <>
      Start:{' '}
      <Value>{startKg !== null ? units.bodyWeight.format(startKg) : '—'}</Value>
    </>
  );
  const startDate = formatDateLabel(model.startDate);
  const current =
    currentKg === null ? null : (
      <>
        Current: <Value>{units.bodyWeight.format(currentKg)}</Value>
        {changeKg !== null && ` · ${units.bodyWeight.formatDelta(changeKg)}`}
      </>
    );
  const measuredRate = trend && (
    <>
      <Value>{units.bodyWeight.formatRate(trend.weeklyRate)}</Value>
      {verdict && (
        <span className={verdict.color}>
          {' · '}
          {shortenVerdict(verdict.text)}
        </span>
      )}
    </>
  );
  const ratePending =
    !trend && currentKg !== null
      ? `Rate after ${PHASE_RATE_MIN_SPAN_DAYS} days`
      : null;

  const hasCurrentRow = Boolean(current || measuredRate || ratePending);
  const twoLines = ({ isTight }) =>
    [
      {
        id: 'start',
        left: (
          <>
            {start} · {startDate}
            {target && (
              <>
                <span className="mx-1 opacity-50" aria-hidden="true">
                  |
                </span>
                Target: <Value>{target}</Value>
              </>
            )}
          </>
        ),
        // Without a target value beside it, the rate keeps its label.
        right: targetRate && (
          <>
            {!(isTight && target) && 'Target '}
            <Value>{targetRate}</Value>
          </>
        ),
      },
      hasCurrentRow && {
        id: 'current',
        left: current,
        right: measuredRate ? (
          <>
            {!isTight && 'Current '}
            {measuredRate}
          </>
        ) : (
          ratePending
        ),
      },
    ].filter(Boolean);
  const twoLineLayouts = [
    twoLines({ isTight: false }),
    twoLines({ isTight: true }),
  ];
  // The row labels already say what the right-hand values are.
  const shortLines = [
    { id: 'start', left: start, right: startDate },
    (target || targetRate) && {
      id: 'target',
      left: (
        <>
          Target: <Value>{target ?? targetRate}</Value>
        </>
      ),
      right: target && targetRate && <Value>{targetRate}</Value>,
    },
    hasCurrentRow && {
      id: 'current',
      left: current,
      right: measuredRate || ratePending,
    },
  ].filter(Boolean);

  return (
    <div
      ref={frameRef}
      data-testid="goal-plan-phase-facts"
      data-layout={PHASE_FACTS_LAYOUTS[firstFit]}
      className="relative text-[11px] text-muted"
    >
      {/* The two-line layouts at their natural widths, measured to choose. */}
      <div
        ref={probeRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden whitespace-nowrap"
      >
        {twoLineLayouts.map((lines, index) => (
          <div key={PHASE_FACTS_LAYOUTS[index]} className="w-max">
            {lines.map((line) => (
              <PhaseRow key={line.id} left={line.left} right={line.right} />
            ))}
          </div>
        ))}
      </div>
      <div className="space-y-1.5">
        {(twoLineLayouts[firstFit] ?? shortLines).map((line) => (
          <PhaseRow
            key={line.id}
            testId={`goal-plan-phase-${line.id}`}
            left={line.left}
            right={line.right}
          />
        ))}
      </div>
    </div>
  );
};

const PhaseStateBody = ({ model, ledger, goalType, units }) => {
  const { progress } = model;
  const timing = describePhaseTiming(model);
  const endText = describePhaseEnd(model);
  // The ending / overdue nudge and "Starts in ..." already speak about dates.
  const showEndDate =
    model.state === GOAL_PLAN_STATE.PHASE &&
    model.endDate &&
    model.startsInDays === 0;

  return (
    <div data-testid="goal-plan-phase" className={BELOW_TILE_STACK_CLASS}>
      <div>
        <div className="flex items-baseline justify-between gap-3 text-sm">
          <span className="min-w-0 truncate font-bold text-foreground">
            {model.phaseName}
          </span>
          <span className="shrink-0 text-muted">
            {timing}
            {showEndDate && ` · ends ${formatShortDate(model.endDate)}`}
          </span>
        </div>
        {progress && (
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
            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-highlight"
          >
            <div
              className="h-full rounded-full bg-accent-blue"
              // A just-started phase still shows a dot, as in the design.
              style={{ width: `max(${progress.percent}%, 0.375rem)` }}
            />
          </div>
        )}
      </div>

      <PhaseFacts model={model} goalType={goalType} units={units} />

      {ledger.loggedDays > 0 && <Adherence ledger={ledger} />}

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
};

/**
 * Unified Home Hero & Goal card. The colored goal cap owns the top edge of the
 * single `bg-surface rounded-2xl` card in one of 3 selectable Appearance styles
 * (`dissolve`, `arch`, `wash`), with a configurable `HeroActionTile` beside the
 * goal calories and the 2 opaque `HeroActionTile`s straddling the cap-to-surface seam.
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
  weightEntries,
  dailySnapshots,
  onTargetTolerance,
  onGoalClick,
  onOpenBreakdown,
  onOpenGoalInfo,
  onOpenActivePhase,
  onStartPhase,
  onDismissPhasePrompt,
  showPhasePrompt = true,
  dismissedGoalNudge = null,
  onDismissGoalNudge,
  heroStyle = DEFAULT_HOME_HERO_STYLE_KEY,
  heroTopTile = null,
  heroActionPill = null,
  straddlingTiles = null,
  activityBurnSection = null,
}) => {
  const topTile = heroTopTile ?? heroActionPill;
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
        ...(isGoalState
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

  if (!goalConfig) {
    return null;
  }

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
          {/* Single-line de-cluttered header: goal type only (phase name lives in Band 1) */}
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
              {isGoalState && model.dayInGoal != null && (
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
          <div className="relative z-10 px-5 pb-1 md:px-6">
            {straddlingTiles}
          </div>
        )}
      </div>

      {/* Band 1 (+ Band 2 for goal state) */}
      <div key={model.state} className="tracker-graph-switch">
        {isGoalState ? (
          <GoalStateBody
            model={model}
            ledger={ledger}
            units={units}
            showPhasePrompt={showPhasePrompt}
            onStartPhase={onStartPhase}
            onDismissPhasePrompt={onDismissPhasePrompt}
            dismissedGoalNudge={dismissedGoalNudge}
            onDismissGoalNudge={onDismissGoalNudge}
            activityBurnSection={activityBurnSection}
            hasStraddlingTiles={Boolean(straddlingTiles)}
          />
        ) : (
          <>
            <div className="px-5 py-4 md:px-6">
              <PhaseStateBody
                model={model}
                ledger={ledger}
                goalType={activePhase.goalType}
                units={units}
              />
            </div>
            {activityBurnSection && (
              <div
                data-testid="goal-plan-burn-band"
                className="border-t border-border/50 px-5 pt-4 pb-6 md:px-6 md:pt-5 md:pb-7"
              >
                {activityBurnSection}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
