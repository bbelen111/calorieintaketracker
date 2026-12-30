import { memo, useMemo } from 'react';
import { Info, AlertCircle, AlertTriangle, UserRound } from 'lucide-react';
import {
  BodyFatIcon,
  WeightIcon,
} from '../../../constants/appearance/appIcons.ts';
import {
  calculateWeightTrend,
  createSparklinePoints,
  sortWeightEntries,
} from '../../../utils/measurements/weight.ts';
import {
  calculateBodyFatTrend,
  createBodyFatSparklinePoints,
  sortBodyFatEntries,
  formatBodyFat,
} from '../../../utils/measurements/bodyFat.ts';
import {
  calculateBMI,
  getBMICategory,
  calculateFFMI,
  getFFMICategory,
} from '../../../utils/calculations/calculations.ts';
import {
  getGoalAlignedStyle,
  hasTrendData,
} from '../../../utils/calculations/goalAlignment.ts';
import {
  TrendIcon,
  getTrendToneClass,
  getGoalAlignmentText,
  getGoalWeeklyTarget,
  formatWeeklyRate,
  formatSnapshotDate,
  getOldDataWarning,
} from '../../../utils/visuals/trackerHelpers.tsx';
import { shallow } from 'zustand/shallow';
import { Gauge, ChevronRight, BarChart3 } from 'lucide-react';
import { getTodayDateKey } from '../../../utils/data/dateKeys.ts';
import {
  computeAdaptiveThermogenesis,
  resolveAdaptiveThermogenesisMode,
} from '../../../utils/calculations/adaptiveThermogenesis.ts';
import {
  calculateRollingEnergyBalance,
  getDailyBalanceKind,
} from '../../../utils/calculations/rollingEnergyBalance.ts';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { RestingHeartRateCard } from '../common/RestingHeartRateCard.tsx';
import { isHeartRateTrackingEnabled } from '../../../constants/health/heartRate.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { useCardHint } from '../../../hooks/useCardHint.ts';
import { InsightHeadline, InsightStatus } from '../common/InsightHeadline.tsx';
import { CardStatMetric, CardStatSplit } from '../common/CardStatSplit.tsx';
import { CardHintAnchor, CardHintFooter } from '../common/CardHint.tsx';
import { useUnits } from '../../../hooks/useUnits.ts';
import { usePhaseComparison } from '../../../hooks/usePhaseComparison.ts';
import { comparedWeightOn } from '../../../utils/phases/phaseComparison.ts';
import {
  describePlannedPace,
  formatSignedPaceNumber,
  PHASE_LINE_COLORS,
  PHASE_TONE_CLASSES,
} from '../../../utils/phases/phasePresentation.ts';
import { readPhaseBodyFat } from '../../../utils/phases/phaseReview.ts';
import { useContentRefresh } from '../../../hooks/useContentRefresh.ts';
import { TrendPeriodPopover } from '../common/TrendPeriodPopover.tsx';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { RollingEnergyBalance } from '../../../utils/calculations/rollingEnergyBalance.ts';
import type { UnitFormatter } from '../../../utils/units/unitFormatter.ts';
import type { WeightTrackerRequest } from '../modals/fullscreen/trackerTypes.ts';
import type { OldDataWarning } from '../../../utils/visuals/trackerHelpers.tsx';
import type { BodyFatEntry, WeightEntry } from '../../../types/measurements.ts';
import type { UserData } from '../../../types/userData.ts';

type ThermogenesisResult = ReturnType<typeof computeAdaptiveThermogenesis>;

/** Which of these are set depends on the mode and on why it is idle. */
interface ThermogenesisDetails {
  reason?: string | null;
  goalType?: string;
  balancePressure?: number;
  milestone?: { kcal: number } | null;
  windowDays?: number;
  validDays?: number;
  minValidDays?: number;
  weightEntriesUsed?: number;
  minWeightEntries?: number;
  observedRateKgPerWeek?: number | null;
}

interface AdaptiveCorrectionSectionProps {
  result: Omit<ThermogenesisResult, 'details'> & {
    details: ThermogenesisDetails | null;
  };
  mode: ReturnType<typeof resolveAdaptiveThermogenesisMode>;
  goalDurationDays: number;
  onOpen?: () => void;
}

interface CardStat {
  label: string;
  value: string | number;
  unit?: string;
  isText?: boolean;
  muted?: boolean;
}

interface RollingBalancePreviewSectionProps {
  summary: RollingEnergyBalance;
  onOpen?: () => void;
}

interface CategoryColor {
  text: string;
  border: string;
  bg: string;
}

interface MeasurementTrendSectionProps {
  icon: LucideIcon;
  title: string;
  hintKey: Parameters<typeof useCardHint>[0];
  emptyTitle: string;
  emptyDescription: string;
  footerLabel: string;
  headlineValue: ReactNode;
  headlineUnit: string | null;
  headlineTestId: string;
  latestDate: string | undefined;
  oldDataWarning: OldDataWarning | null;
  entryCount: number;
  hasTrend: boolean;
  trend: ReturnType<typeof calculateWeightTrend | typeof calculateBodyFatTrend>;
  trendToneClass: string;
  badge: { text: string; className: string } | null;
  weeklyRateText: string;
  /** What follows the rate: the period, or what the phase asks for. */
  rateContext: string;
  /** Replays the "content refreshed" cue on the trend row. */
  refreshKey: string;
  trendHint: string;
  sparkline: ReturnType<
    typeof createSparklinePoints | typeof createBodyFatSparklinePoints
  >;
  visualStyle: Pick<
    ReturnType<typeof getGoalAlignedStyle>,
    'color' | 'topOpacity' | 'bottomOpacity'
  >;
  gradientIdPrefix: string;
  onOpen?: () => void;
}

interface BodyCompositionMetricProps {
  value: string;
  categoryLabel: string;
  label: string;
  toneClass: string;
  valueTestId?: string;
}

interface BodyCompositionSectionProps {
  bmi: ReturnType<typeof calculateBMI>;
  bmiCategory: ReturnType<typeof getBMICategory>;
  ffmiData: ReturnType<typeof calculateFFMI>;
  ffmiCategory: ReturnType<typeof getFFMICategory>;
  bodyFatTrackingEnabled: boolean;
  onOpenBmiInfo?: () => void;
  onOpenFfmiInfo?: () => void;
}

interface InsightsScreenProps extends Pick<
  BodyCompositionSectionProps,
  'onOpenBmiInfo' | 'onOpenFfmiInfo'
> {
  userData?: UserData;
  selectedGoal: string;
  weightEntries?: WeightEntry[];
  onOpenWeightTracker?: (request: WeightTrackerRequest) => void;
  bodyFatEntries?: BodyFatEntry[];
  bodyFatTrackingEnabled?: boolean;
  onOpenBodyFatTracker?: () => void;
  onOpenAdaptiveThermogenesis?: () => void;
  onOpenRollingEnergyBalance?: () => void;
  onOpenHeartRateTracker?: () => void;
}

// The smart mode's observed rate is a plain kg figure; other units convert it.
const formatObservedRateValue = (
  kgPerWeek: number,
  bodyWeight: UnitFormatter['bodyWeight']
) =>
  String(
    bodyWeight.linearUnit === 'kg'
      ? kgPerWeek
      : Number(bodyWeight.toNumber(kgPerWeek)).toFixed(2)
  );

function AdaptiveCorrectionSection({
  result,
  mode,
  goalDurationDays,
  onOpen,
}: AdaptiveCorrectionSectionProps) {
  const units = useUnits();
  const { isSeen: hintSeen, markSeen: markHintSeen } = useCardHint(
    CARD_HINT_KEYS.INSIGHTS_ADAPTIVE_THERMOGENESIS
  );
  const insufficientData = Boolean(result?.insufficientData);
  const correction = Number(result?.correction ?? 0);
  const active = Boolean(result?.active);
  const isCut = correction < 0;
  const neutral = mode === 'off' || insufficientData || !active;

  const accent = neutral
    ? 'text-muted'
    : isCut
      ? 'text-accent-orange'
      : 'text-accent-blue';

  // The state words stand alone; a real correction gets a small "kcal/day"
  // unit beside the big number (see InsightHeadline).
  const hasCorrection = mode !== 'off' && !insufficientData && active;
  const headline =
    mode === 'off'
      ? 'Off'
      : insufficientData
        ? 'No data'
        : !active
          ? 'Inactive'
          : units.energy.value(correction, { signed: true, grouping: false });

  const formatPressure = (value: unknown) => {
    const number = Number(value) || 0;
    return (number > 0 ? '+' : '') + Math.round(number * 100) / 100;
  };
  const crudePressure =
    mode === 'crude' ? formatPressure(result?.details?.balancePressure) : null;
  const isCrudeMaintenanceIdle =
    mode === 'crude' && !active && result?.details?.goalType === 'maintenance';
  const isSmartMaintenance =
    mode === 'smart' && result?.details?.reason === 'maintenance-goal';

  const subtitle =
    mode === 'off'
      ? 'Not enabled'
      : mode === 'crude'
        ? active
          ? `Staged mode · Pressure ${crudePressure}`
          : isCrudeMaintenanceIdle
            ? 'Staged mode · no adjustment at maintenance'
            : 'Staged mode · not yet active'
        : isSmartMaintenance
          ? 'Smart mode · paused at maintenance'
          : insufficientData
            ? 'Still collecting data'
            : !active
              ? 'No correction needed right now'
              : `Smart mode · ${Math.round((result?.confidence ?? 0) * 100)}% confidence`;

  const stats: CardStat[] = [];
  if (mode === 'crude') {
    const milestone = result?.details?.milestone;
    const windowDays = Number(result?.details?.windowDays) || 0;
    stats.push(
      milestone
        ? {
            label: 'Active stage',
            value: units.energy.value(milestone.kcal, {
              signed: true,
              grouping: false,
            }),
            unit: units.energy.unit,
          }
        : {
            label: 'Active stage',
            value: isCrudeMaintenanceIdle
              ? 'None at maintenance'
              : 'Not reached yet',
            isText: true,
          },
      {
        label: 'Tracked days',
        value: windowDays,
        unit: windowDays === 1 ? 'day' : 'days',
        muted: windowDays === 0,
      }
    );
  } else if (isSmartMaintenance) {
    const daysOnGoal = goalDurationDays ?? 0;
    stats.push(
      {
        label: 'Days on goal',
        value: daysOnGoal,
        unit: daysOnGoal === 1 ? 'day' : 'days',
        muted: daysOnGoal === 0,
      },
      { label: 'Status', value: 'None at maintenance', isText: true }
    );
  } else if (mode === 'smart' && insufficientData) {
    const d = result?.details;
    const validDays = d?.validDays ?? 0;
    const weightEntriesUsed = d?.weightEntriesUsed ?? 0;
    stats.push(
      {
        label: 'Logged days',
        value: validDays,
        unit: `/ ${d?.minValidDays ?? 14}`,
        muted: validDays === 0,
      },
      {
        label: 'Weigh-ins',
        value: weightEntriesUsed,
        unit: `/ ${d?.minWeightEntries ?? 4}`,
        muted: weightEntriesUsed === 0,
      }
    );
  } else if (mode === 'smart') {
    const daysOnGoal = goalDurationDays ?? 0;
    stats.push(
      {
        label: 'Days on goal',
        value: daysOnGoal,
        unit: daysOnGoal === 1 ? 'day' : 'days',
        muted: daysOnGoal === 0,
      },
      {
        label: 'Observed rate',
        value: formatObservedRateValue(
          result?.details?.observedRateKgPerWeek ?? 0,
          units.bodyWeight
        ),
        unit: `${units.bodyWeight.linearUnit}/wk`,
      }
    );
  } else {
    const daysOnGoal = goalDurationDays ?? 0;
    stats.push(
      { label: 'Status', value: 'Inactive', isText: true, muted: true },
      {
        label: 'Days on goal',
        value: daysOnGoal,
        unit: daysOnGoal === 1 ? 'day' : 'days',
        muted: daysOnGoal === 0,
      }
    );
  }

  const renderStat = (stat: CardStat) => (
    <CardStatMetric
      label={stat.label}
      value={stat.value}
      unit={stat.unit}
      isText={Boolean(stat.isText)}
      valueClass={stat.muted ? 'text-muted/70' : 'text-foreground'}
    />
  );

  const handleOpen = () => {
    markHintSeen();
    onOpen?.();
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      className="w-full text-left rounded-xl transition-all group pressable-card focus-ring"
    >
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1">
          <Gauge className="text-accent-blue" size={30} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-foreground">
            Adaptive Thermogenesis
          </h2>
          <p className="text-muted text-sm truncate">{subtitle}</p>
        </div>
        <div className="shrink-0 text-right">
          <span className="flex items-center justify-end">
            {hasCorrection ? (
              <InsightHeadline
                value={headline}
                unit={`${units.energy.unit}/day`}
                valueClass={accent}
              />
            ) : (
              <InsightStatus label={headline} />
            )}
            <CardHintAnchor
              show={hintSeen}
              hintKey={CARD_HINT_KEYS.INSIGHTS_ADAPTIVE_THERMOGENESIS}
            />
          </span>
          {active && (
            <span className="mt-1 block text-[11px] text-muted">
              applied to target
            </span>
          )}
        </div>
      </div>

      <CardStatSplit
        className="mt-4"
        left={renderStat(stats[0])}
        right={renderStat(stats[1])}
      />

      <CardHintFooter
        show={!hintSeen}
        hintKey={CARD_HINT_KEYS.INSIGHTS_ADAPTIVE_THERMOGENESIS}
        className="flex items-center justify-between pt-3.5"
      >
        <span className="text-xs text-accent-blue/80">
          Tap to view the full breakdown
        </span>
        <ChevronRight size={16} className="text-muted" />
      </CardHintFooter>
    </button>
  );
}
function RollingBalancePreviewSection({
  summary,
  onOpen,
}: RollingBalancePreviewSectionProps) {
  const units = useUnits();
  const { isSeen: hintSeen, markSeen: markHintSeen } = useCardHint(
    CARD_HINT_KEYS.INSIGHTS_ROLLING_BALANCE
  );
  const hasData = Boolean(summary?.hasData);
  const rolling = summary?.rollingBalance ?? 0;
  const kind = hasData ? getDailyBalanceKind(rolling) : null;
  const accent = !hasData
    ? 'text-muted'
    : kind === 'deficit'
      ? 'text-accent-red'
      : 'text-accent-green';

  const displayRolling = -rolling;
  const headline = `${units.energy.value(displayRolling, { signed: true })} ${units.energy.unit}`;

  const subtitle = !hasData
    ? 'Log calories to track a rolling balance'
    : `7-day balance · ${summary.trackedDays} of ${summary.windowDays} days tracked`;

  const handleOpen = () => {
    markHintSeen();
    onOpen?.();
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      className="w-full text-left rounded-xl transition-all group pressable-card focus-ring"
    >
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1">
          <BarChart3 className="text-accent-blue" size={30} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-foreground">
            Rolling Energy Balance
          </h2>
          <p className="text-muted text-sm truncate">{subtitle}</p>
        </div>
        <div className="shrink-0 text-right">
          <span className="flex items-center justify-end">
            {hasData ? (
              <span className={`block text-md font-bold ${accent}`}>
                {headline}
              </span>
            ) : (
              <InsightStatus label="No data" />
            )}
            <CardHintAnchor
              show={hintSeen}
              hintKey={CARD_HINT_KEYS.INSIGHTS_ROLLING_BALANCE}
            />
          </span>
          {hasData && summary?.averageDailyBalance != null && (
            <span className="text-[11px] text-muted">
              avg{' '}
              {units.energy.value(-summary.averageDailyBalance, {
                grouping: false,
                signed: true,
              })}{' '}
              {units.energy.unit}/day
            </span>
          )}
        </div>
      </div>

      <CardHintFooter
        show={!hintSeen}
        hintKey={CARD_HINT_KEYS.INSIGHTS_ROLLING_BALANCE}
        className="flex items-center justify-between pt-3"
      >
        <span className="text-xs text-accent-blue/80">
          {hasData
            ? summary.insufficientData
              ? 'Partial window — tap for details'
              : 'Tap for the full N-day trend'
            : 'Tap to learn more'}
        </span>
        <ChevronRight size={16} className="text-muted" />
      </CardHintFooter>
    </button>
  );
}

// Static category color classes for the BMI / FFMI chips (module scope —
// these literals used to be rebuilt on every render).
const BMI_COLOR_MAP: Record<string, CategoryColor> = {
  blue: {
    text: 'text-accent-blue',
    border: 'border-accent-blue/50',
    bg: 'bg-accent-blue/20',
  },
  green: {
    text: 'text-accent-green',
    border: 'border-accent-green/50',
    bg: 'bg-accent-green/20',
  },
  yellow: {
    text: 'text-accent-yellow',
    border: 'border-accent-yellow/50',
    bg: 'bg-accent-yellow/20',
  },
  red: {
    text: 'text-accent-red',
    border: 'border-accent-red/50',
    bg: 'bg-accent-red/20',
  },
  slate: {
    text: 'text-accent-slate',
    border: 'border-accent-slate/50',
    bg: 'bg-accent-slate/20',
  },
};

const FFMI_COLOR_MAP: Record<string, CategoryColor> = {
  blue: {
    text: 'text-accent-blue',
    border: 'border-accent-blue/50',
    bg: 'bg-accent-blue/20',
  },
  green: {
    text: 'text-accent-green',
    border: 'border-accent-green/50',
    bg: 'bg-accent-green/20',
  },
  emerald: {
    text: 'text-accent-emerald',
    border: 'border-accent-emerald/50',
    bg: 'bg-accent-emerald/20',
  },
  purple: {
    text: 'text-accent-purple',
    border: 'border-accent-purple/50',
    bg: 'bg-accent-purple/20',
  },
  amber: {
    text: 'text-accent-amber',
    border: 'border-accent-amber/50',
    bg: 'bg-accent-amber/20',
  },
  red: {
    text: 'text-accent-red',
    border: 'border-accent-red/50',
    bg: 'bg-accent-red/20',
  },
  slate: {
    text: 'text-accent-slate',
    border: 'border-accent-slate/50',
    bg: 'bg-accent-slate/20',
  },
};

const ALIGNMENT_BADGE_MAP: Record<string, string> = {
  'text-accent-green': 'bg-accent-green/15 text-accent-green',
  'text-accent-yellow': 'bg-accent-yellow/15 text-accent-yellow',
  'text-accent-blue': 'bg-accent-blue/15 text-accent-blue',
};

const toGoalBadge = (alignment: ReturnType<typeof getGoalAlignmentText>) =>
  alignment && {
    text: alignment.text,
    className: ALIGNMENT_BADGE_MAP[alignment.color] || alignment.color,
  };

const formatPercentChange = (change: number) =>
  `${change > 0 ? '+' : change < 0 ? '-' : ''}${Math.abs(change).toFixed(1)}%`;

function MeasurementTrendSection({
  icon: Icon,
  title,
  hintKey,
  emptyTitle,
  emptyDescription,
  footerLabel,
  headlineValue,
  headlineUnit,
  headlineTestId,
  latestDate,
  oldDataWarning,
  entryCount,
  hasTrend,
  trend,
  trendToneClass,
  badge,
  weeklyRateText,
  rateContext,
  refreshKey,
  trendHint,
  sparkline,
  visualStyle,
  gradientIdPrefix,
  onOpen,
}: MeasurementTrendSectionProps) {
  const gradientId = `${gradientIdPrefix}SparklineGradient`;
  const strokeId = `${gradientIdPrefix}SparklineStroke`;
  const showHeadline = entryCount > 0 && headlineValue != null;
  const { isSeen: hintSeen, markSeen: markHintSeen } = useCardHint(hintKey);
  const trendRef = useContentRefresh<HTMLDivElement>(refreshKey);

  const handleOpen = () => {
    markHintSeen();
    onOpen?.();
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      className="w-full text-left rounded-xl transition-all group pressable-card focus-ring"
    >
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1">
          <Icon className="text-accent-blue" size={30} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold text-foreground">{title}</h3>
          <p className="text-muted text-sm leading-snug flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {entryCount === 0 || !latestDate ? (
              <span>{emptyTitle}</span>
            ) : (
              <>
                <span className="whitespace-nowrap">
                  Latest · {formatSnapshotDate(latestDate)}
                </span>
                {oldDataWarning && (
                  <span
                    className={`inline-flex items-center gap-1 whitespace-nowrap ${
                      oldDataWarning.severity === 'critical'
                        ? 'text-accent-red font-medium'
                        : 'text-accent-yellow'
                    }`}
                  >
                    {oldDataWarning.severity === 'critical' ? (
                      <AlertTriangle
                        size={11}
                        aria-hidden="true"
                        className="shrink-0"
                      />
                    ) : (
                      <AlertCircle
                        size={11}
                        aria-hidden="true"
                        className="shrink-0"
                      />
                    )}
                    {typeof oldDataWarning === 'string'
                      ? oldDataWarning
                      : oldDataWarning.text}
                  </span>
                )}
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center justify-end">
          {showHeadline ? (
            <InsightHeadline
              testId={headlineTestId}
              value={headlineValue}
              unit={headlineUnit}
            />
          ) : (
            <InsightStatus label="No data" />
          )}
          <CardHintAnchor show={hintSeen} hintKey={hintKey} />
        </div>
      </div>

      {hasTrend ? (
        <div
          ref={trendRef}
          className="mt-3 flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`text-xl font-semibold inline-flex items-center gap-1.5 ${trendToneClass}`}
              >
                <TrendIcon direction={trend.direction} size={20} />
                {trend.label}
              </span>
              {badge && (
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-semibold ${badge.className}`}
                >
                  {badge.text}
                </span>
              )}
            </div>
            <p className="text-muted text-sm mt-1.5">
              <span className="font-bold text-foreground">
                {weeklyRateText}
              </span>
              {rateContext}
            </p>
          </div>
          {sparkline.pathData && (
            <div className="w-32 sm:w-36 h-14 relative shrink-0 mask-[linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
              <svg
                width="100%"
                height="100%"
                viewBox="0 0 160 56"
                preserveAspectRatio="none"
                className="overflow-visible"
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={visualStyle.color}
                      stopOpacity={visualStyle.topOpacity}
                    />
                    <stop
                      offset="100%"
                      stopColor={visualStyle.color}
                      stopOpacity={visualStyle.bottomOpacity}
                    />
                  </linearGradient>
                  <linearGradient
                    id={strokeId}
                    gradientUnits="userSpaceOnUse"
                    x1="0"
                    x2="0"
                    y1="0"
                    y2="56"
                  >
                    <stop
                      offset="0%"
                      stopColor={visualStyle.color}
                      stopOpacity="1"
                    />
                    <stop
                      offset="100%"
                      stopColor={visualStyle.color}
                      stopOpacity="0.8"
                    />
                  </linearGradient>
                </defs>
                {sparkline.areaPath && (
                  <path d={sparkline.areaPath} fill={`url(#${gradientId})`} />
                )}
                {'guidePoints' in sparkline &&
                  sparkline.guidePoints.length > 1 && (
                    <polyline
                      data-testid="sparkline-plan"
                      points={sparkline.guidePoints
                        .map(({ x, y }) => `${x},${y}`)
                        .join(' ')}
                      fill="none"
                      strokeWidth={1.5}
                      strokeDasharray="5 4"
                      strokeLinecap="round"
                      className="stroke-muted/70"
                    />
                  )}
                <path
                  d={sparkline.pathData}
                  fill="none"
                  stroke={`url(#${strokeId})`}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {sparkline.coordinates?.map((coord, index) => (
                  <circle
                    key={index}
                    cx={coord.x}
                    cy={coord.y}
                    r="2.5"
                    fill={visualStyle.color}
                    className="drop-shadow-xs"
                  />
                ))}
              </svg>
            </div>
          )}
        </div>
      ) : entryCount === 0 ? (
        <p className="mt-3 text-muted text-sm">{emptyDescription}</p>
      ) : (
        <p className="mt-3 text-muted text-sm">{trendHint}</p>
      )}

      <CardHintFooter
        show={!hintSeen}
        hintKey={hintKey}
        className="flex items-center justify-between pt-3.5"
      >
        <span className="text-xs text-accent-blue/80">{footerLabel}</span>
        <ChevronRight size={16} className="text-muted" />
      </CardHintFooter>
    </button>
  );
}

function BodyCompositionMetric({
  value,
  categoryLabel,
  label,
  toneClass,
  valueTestId,
}: BodyCompositionMetricProps) {
  return (
    <>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 leading-none">
          <span
            data-testid={valueTestId}
            className={`text-2xl font-extrabold tabular-nums leading-none ${toneClass}`}
          >
            {value}
          </span>
          <span className={`text-xs font-medium leading-tight ${toneClass}`}>
            {categoryLabel}
          </span>
        </p>
        <p className="mt-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
          {label}
        </p>
      </div>
      <Info size={16} className="text-muted/80 shrink-0" />
    </>
  );
}

function BodyCompositionSection({
  bmi,
  bmiCategory,
  ffmiData,
  ffmiCategory,
  bodyFatTrackingEnabled,
  onOpenBmiInfo,
  onOpenFfmiInfo,
}: BodyCompositionSectionProps) {
  const bmiTextClass =
    BMI_COLOR_MAP[bmiCategory.color]?.text || 'text-accent-slate';
  const ffmiTextClass = ffmiData
    ? FFMI_COLOR_MAP[ffmiCategory.color]?.text || 'text-accent-slate'
    : 'text-muted';
  const bmiValue = bmi ? bmi.toFixed(1) : '—';
  const ffmiValue = ffmiData ? ffmiData.normalized.toFixed(1) : '—';
  const ffmiLabel = ffmiData ? ffmiCategory.label : 'Requires body fat data';

  if (!bodyFatTrackingEnabled) {
    return (
      <button
        type="button"
        onClick={onOpenBmiInfo}
        className="w-full flex items-center justify-between gap-2 text-left rounded-xl transition-all group pressable-card focus-ring"
      >
        <BodyCompositionMetric
          value={bmiValue}
          categoryLabel={bmiCategory.label}
          label="BMI"
          toneClass={bmiTextClass}
          valueTestId="bmi-insight-headline"
        />
      </button>
    );
  }

  return (
    <CardStatSplit
      testId="body-composition-split"
      className=""
      left={
        <button
          type="button"
          onClick={onOpenBmiInfo}
          className="w-full h-full flex items-center justify-between gap-2 text-left rounded-xl transition-all group pressable-card focus-ring"
        >
          <BodyCompositionMetric
            value={bmiValue}
            categoryLabel={bmiCategory.label}
            label="BMI"
            toneClass={bmiTextClass}
          />
        </button>
      }
      right={
        <button
          type="button"
          onClick={onOpenFfmiInfo}
          className="w-full h-full flex items-center justify-between gap-2 text-left rounded-xl transition-all group pressable-card focus-ring"
        >
          <BodyCompositionMetric
            value={ffmiValue}
            categoryLabel={ffmiLabel}
            label="FFMI"
            toneClass={ffmiTextClass}
          />
        </button>
      }
    />
  );
}

// Memoized: the orchestrator's local state churn (modal opens, drafts,
// pickers) re-renders its whole tree; the carousel screens receive stable
// props, so React.memo keeps unrelated screens from reconciling each time.
export const InsightsScreen = memo(function InsightsScreen({
  userData,
  selectedGoal,
  weightEntries,
  onOpenWeightTracker,
  bodyFatEntries,
  bodyFatTrackingEnabled,
  onOpenBodyFatTracker,
  onOpenBmiInfo,
  onOpenFfmiInfo,
  onOpenAdaptiveThermogenesis,
  onOpenRollingEnergyBalance,
  onOpenHeartRateTracker,
}: InsightsScreenProps) {
  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      weightEntries: state.weightEntries ?? [],
      bodyFatEntries: state.bodyFatEntries ?? [],
      goalDurationDays: state.goalDurationDays ?? 0,
      handleUserDataChange: state.handleUserDataChange,
      goalDailyBalanceTarget: state.goalDailyBalanceTarget,
    }),
    shallow
  );

  const resolvedUserData = userData ?? store.userData;
  const resolvedWeightEntries = weightEntries ?? store.weightEntries;
  const resolvedBodyFatEntries = bodyFatEntries ?? store.bodyFatEntries;
  const resolvedBodyFatTrackingEnabled =
    typeof bodyFatTrackingEnabled === 'boolean'
      ? bodyFatTrackingEnabled
      : resolvedUserData.bodyFatTrackingEnabled;

  // Sort all entries — trend functions handle the 7-day time window internally
  const sortedEntries = useMemo(
    () => sortWeightEntries(resolvedWeightEntries ?? []),
    [resolvedWeightEntries]
  );

  const units = useUnits();
  const { running, compared, setCompared } = usePhaseComparison();
  const trendDays = store.userData.bodyTrendDays;
  const { handleUserDataChange } = store;

  // A calendar window, the same as the tracker's.
  const trend = useMemo(
    () => calculateWeightTrend(sortedEntries, trendDays),
    [sortedEntries, trendDays]
  );
  const weightGoalAlignment = useMemo(
    () => getGoalAlignmentText(trend, selectedGoal, 'weight'),
    [trend, selectedGoal]
  );
  const sparkline = useMemo(
    () =>
      createSparklinePoints(sortedEntries, {
        width: 160,
        height: 56,
        padding: 6,
        limit: trendDays,
        guide: compared
          ? (date) => comparedWeightOn(compared, date)
          : undefined,
      }),
    [sortedEntries, trendDays, compared]
  );

  const latestEntry = useMemo(
    () =>
      sortedEntries.length ? sortedEntries[sortedEntries.length - 1] : null,
    [sortedEntries]
  );

  const sortedBodyFatEntries = useMemo(
    () => sortBodyFatEntries(resolvedBodyFatEntries ?? []),
    [resolvedBodyFatEntries]
  );

  const bodyFatTrend = useMemo(
    () => calculateBodyFatTrend(sortedBodyFatEntries, trendDays),
    [sortedBodyFatEntries, trendDays]
  );
  const bodyFatGoalAlignment = useMemo(
    () => getGoalAlignmentText(bodyFatTrend, selectedGoal, 'bodyFat'),
    [bodyFatTrend, selectedGoal]
  );

  const bodyFatSparkline = useMemo(
    () =>
      createBodyFatSparklinePoints(sortedBodyFatEntries, {
        width: 160,
        height: 56,
        padding: 6,
        limit: trendDays,
      }),
    [sortedBodyFatEntries, trendDays]
  );

  const latestBodyFatEntry = useMemo(
    () =>
      sortedBodyFatEntries.length
        ? sortedBodyFatEntries[sortedBodyFatEntries.length - 1]
        : null,
    [sortedBodyFatEntries]
  );

  // BMI calculation
  const bmi = useMemo(
    () =>
      calculateBMI(
        latestEntry?.weight ?? resolvedUserData.weight,
        resolvedUserData.height
      ),
    [latestEntry, resolvedUserData.height, resolvedUserData.weight]
  );
  const bmiCategory = useMemo(() => getBMICategory(bmi), [bmi]);

  // FFMI calculation (requires body fat)
  const ffmiData = useMemo(
    () =>
      calculateFFMI(
        latestEntry?.weight ?? resolvedUserData.weight,
        resolvedUserData.height,
        latestBodyFatEntry?.bodyFat
      ),
    [
      latestEntry,
      latestBodyFatEntry,
      resolvedUserData.height,
      resolvedUserData.weight,
    ]
  );
  const ffmiCategory = useMemo(
    () => getFFMICategory(ffmiData?.normalized, resolvedUserData.gender),
    [ffmiData, resolvedUserData.gender]
  );

  const currentWeight = units.bodyWeight.parts(latestEntry?.weight);
  const weightOldDataWarning = useMemo(
    () => getOldDataWarning(latestEntry?.date),
    [latestEntry?.date]
  );

  const currentBodyFat = formatBodyFat(latestBodyFatEntry?.bodyFat);
  const bodyFatOldDataWarning = useMemo(
    () => getOldDataWarning(latestBodyFatEntry?.date),
    [latestBodyFatEntry?.date]
  );

  // A trend only exists once two entries sit close enough together to describe
  // one. Until then the cards must not print a rate (0.0 kg/wk) or a goal
  // verdict — see `hasTrendData`.
  const weightEntryCount = sortedEntries.length;
  const hasWeightTrend = hasTrendData(trend);
  const weightTrendHint = trend?.isStaleFallback
    ? 'Your last two weigh-ins are too far apart — log a new one to refresh your trend.'
    : `Add one more weigh-in to see your ${trendDays}-day trend.`;

  const bodyFatEntryCount = sortedBodyFatEntries.length;
  const hasBodyFatTrend = hasTrendData(bodyFatTrend);
  const bodyFatTrendHint = bodyFatTrend?.isStaleFallback
    ? 'Your last two readings are too far apart — log a new one to refresh your trend.'
    : `Add one more reading to see your ${trendDays}-day trend.`;

  // Calculate goal-aligned visual styles for sparklines
  const weightVisualStyle = useMemo(
    () => getGoalAlignedStyle(trend, selectedGoal, 'weight'),
    [trend, selectedGoal]
  );

  const bodyFatVisualStyle = useMemo(
    () => getGoalAlignedStyle(bodyFatTrend, selectedGoal, 'bodyFat'),
    [bodyFatTrend, selectedGoal]
  );

  // Compared with the phase, both rows drop the goal's verdict: weight takes the
  // phase's own, body fat has none because phases do not plan it.
  const period = ` over last ${trendDays} days`;
  const refreshKey = `${trendDays}|${compared?.phase.id ?? ''}`;
  const weightRow = compared
    ? {
        trendToneClass:
          compared.verdict.tone === 'neutral'
            ? 'text-foreground'
            : PHASE_TONE_CLASSES[compared.verdict.tone].text,
        badge: {
          text: compared.verdict.label,
          className: PHASE_TONE_CLASSES[compared.verdict.tone].badge,
        },
        rateContext:
          compared.plannedKgPerWeek === 0
            ? ', plan: hold weight'
            : `, plan ${formatSignedPaceNumber(compared.plannedKgPerWeek, units)}`,
        visualStyle: {
          ...weightVisualStyle,
          color: PHASE_LINE_COLORS[compared.verdict.tone],
        },
      }
    : {
        trendToneClass: getTrendToneClass(trend, selectedGoal, 'weight'),
        badge: toGoalBadge(weightGoalAlignment),
        rateContext: period,
        visualStyle: weightVisualStyle,
      };
  const phaseBodyFat = useMemo(
    () =>
      compared &&
      readPhaseBodyFat(
        sortedBodyFatEntries,
        compared.progress.startDate,
        getTodayDateKey()
      ),
    [compared, sortedBodyFatEntries]
  );
  const bodyFatRow = compared
    ? {
        trendToneClass: 'text-foreground',
        badge: null,
        rateContext: phaseBodyFat
          ? `, ${formatPercentChange(phaseBodyFat.end - phaseBodyFat.start)} since the phase began`
          : period,
        visualStyle: {
          ...bodyFatVisualStyle,
          color: PHASE_LINE_COLORS.neutral,
        },
      }
    : {
        trendToneClass: getTrendToneClass(
          bodyFatTrend,
          selectedGoal,
          'bodyFat'
        ),
        badge: toGoalBadge(bodyFatGoalAlignment),
        rateContext: period,
        visualStyle: bodyFatVisualStyle,
      };
  const goalTarget = getGoalWeeklyTarget(selectedGoal, 'weight', units);

  // Adaptive Thermogenesis preview (matches what the store applies today).
  // Deps are narrowed to the fields this computation actually reads: the
  // whole `resolvedUserData` object is replaced on EVERY store write, so
  // keying on its identity re-ran this 28-snapshot scan (plus the smart-mode
  // weight filter/sort/regression) on unrelated changes like theme toggles.
  // The AT-mode resolver is fed a narrow object on purpose — it only reads
  // the enabled/smartMode fields — so the memo never needs the full
  // `resolvedUserData` identity.
  const {
    goalChangedAt,
    dailySnapshots,
    adaptiveThermogenesisEnabled,
    adaptiveThermogenesisSmartMode,
    adaptiveThermogenesisSmoothingEnabled: adaptiveSmoothingEnabled,
    adaptiveThermogenesisSmoothingMethod: adaptiveSmoothingMethod,
    adaptiveThermogenesisSmoothingWindowDays: adaptiveSmoothingWindowDays,
  } = resolvedUserData ?? {};
  const adaptiveThermogenesis = useMemo(() => {
    const today = getTodayDateKey();
    const goalDurationDays = store.goalDurationDays ?? 0;
    const props = {
      selectedGoal,
      goalDurationDays,
      goalChangedAt,
      dateKey: today,
      dailySnapshots,
      weightEntries: resolvedWeightEntries,
      adaptiveSmoothingEnabled,
      adaptiveSmoothingMethod,
      adaptiveSmoothingWindowDays,
    };
    const mode = resolveAdaptiveThermogenesisMode({
      userData: {
        adaptiveThermogenesisEnabled,
        adaptiveThermogenesisSmartMode,
      },
    });
    return {
      mode,
      result: computeAdaptiveThermogenesis({ ...props, mode }),
      goalDurationDays,
    };
  }, [
    selectedGoal,
    store.goalDurationDays,
    resolvedWeightEntries,
    goalChangedAt,
    dailySnapshots,
    adaptiveThermogenesisEnabled,
    adaptiveThermogenesisSmartMode,
    adaptiveSmoothingEnabled,
    adaptiveSmoothingMethod,
    adaptiveSmoothingWindowDays,
  ]);
  // Rolling Energy Balance preview (7-day primary view)
  const rollingBalanceSummary = useMemo(
    () =>
      calculateRollingEnergyBalance({
        snapshots: resolvedUserData.dailySnapshots,
        windowDays: 7,
        asOfDate: getTodayDateKey(),
        goalDailyBalanceTarget: store.goalDailyBalanceTarget,
      }),
    [resolvedUserData.dailySnapshots, store.goalDailyBalanceTarget]
  );

  return (
    <div className="space-y-5 pb-10">
      <div className="bg-surface rounded-2xl border border-border shadow-lg">
        <div className="px-5 md:px-6 py-3.5 border-b border-border/50 flex items-center gap-2">
          <UserRound className="text-accent-blue shrink-0" size={20} />
          <h2 className="text-base font-bold text-foreground">
            Body &amp; Composition
          </h2>
          <TrendPeriodPopover
            days={trendDays}
            onDaysChange={(days) => handleUserDataChange('bodyTrendDays', days)}
            phase={
              running && {
                isOn: compared !== null,
                detail: compared
                  ? `Your plan: ${describePlannedPace(compared.plannedKgPerWeek, units)}`
                  : `Goal range: ${goalTarget.charAt(0).toLowerCase()}${goalTarget.slice(1)}`,
                onToggle: setCompared,
              }
            }
          />
        </div>

        <div className="p-5 md:p-6">
          <MeasurementTrendSection
            icon={WeightIcon}
            title="Weight"
            hintKey={CARD_HINT_KEYS.INSIGHTS_WEIGHT}
            emptyTitle="No weigh-ins yet"
            emptyDescription={`Log your weight to track a ${trendDays}-day trend and see how it compares with your goal.`}
            footerLabel="Tap to open weight tracker"
            headlineValue={currentWeight ? currentWeight.value : null}
            headlineUnit={currentWeight ? currentWeight.unit : null}
            headlineTestId="weight-insight-headline"
            latestDate={latestEntry?.date}
            oldDataWarning={weightOldDataWarning}
            entryCount={weightEntryCount}
            hasTrend={hasWeightTrend}
            trend={trend}
            {...weightRow}
            refreshKey={refreshKey}
            weeklyRateText={formatWeeklyRate(trend.weeklyRate, 'weight', units)}
            trendHint={weightTrendHint}
            sparkline={sparkline}
            gradientIdPrefix="weight"
            onOpen={() =>
              onOpenWeightTracker?.({ view: trendDays === 14 ? '30d' : '7d' })
            }
          />
        </div>

        {resolvedBodyFatTrackingEnabled && (
          <div className="border-t border-border/50 p-5 md:p-6">
            <MeasurementTrendSection
              icon={BodyFatIcon}
              title="Body Fat"
              hintKey={CARD_HINT_KEYS.INSIGHTS_BODY_FAT}
              emptyTitle="No body fat readings yet"
              emptyDescription={`Log your body fat percentage to track a ${trendDays}-day trend and see how it compares with your goal.`}
              footerLabel="Tap to open body fat tracker"
              headlineValue={currentBodyFat || null}
              headlineUnit={currentBodyFat ? '%' : null}
              headlineTestId="body-fat-insight-headline"
              latestDate={latestBodyFatEntry?.date}
              oldDataWarning={bodyFatOldDataWarning}
              entryCount={bodyFatEntryCount}
              hasTrend={hasBodyFatTrend}
              trend={bodyFatTrend}
              {...bodyFatRow}
              refreshKey={refreshKey}
              weeklyRateText={formatWeeklyRate(
                bodyFatTrend.weeklyRate,
                'bodyFat'
              )}
              trendHint={bodyFatTrendHint}
              sparkline={bodyFatSparkline}
              gradientIdPrefix="bodyFat"
              onOpen={onOpenBodyFatTracker}
            />
          </div>
        )}

        <div className="border-t border-border/50 px-5 md:px-6 py-4">
          <BodyCompositionSection
            bmi={bmi}
            bmiCategory={bmiCategory}
            ffmiData={ffmiData}
            ffmiCategory={ffmiCategory}
            bodyFatTrackingEnabled={resolvedBodyFatTrackingEnabled}
            onOpenBmiInfo={onOpenBmiInfo}
            onOpenFfmiInfo={onOpenFfmiInfo}
          />
        </div>
      </div>

      {isHeartRateTrackingEnabled(resolvedUserData) && (
        <RestingHeartRateCard onOpen={onOpenHeartRateTracker} />
      )}

      <div className="bg-surface rounded-2xl border border-border shadow-lg">
        <div className="p-5 md:p-6">
          <AdaptiveCorrectionSection
            result={adaptiveThermogenesis.result}
            mode={adaptiveThermogenesis.mode}
            goalDurationDays={adaptiveThermogenesis.goalDurationDays}
            onOpen={onOpenAdaptiveThermogenesis}
          />
        </div>
        <div className="border-t border-border/50 p-5 md:p-6">
          <RollingBalancePreviewSection
            summary={rollingBalanceSummary}
            onOpen={onOpenRollingEnergyBalance}
          />
        </div>
      </div>
    </div>
  );
});
