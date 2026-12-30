import {
  Info,
  TrendingUp,
  TrendingDown,
  Minus,
  X,
  CheckCircle2,
  AlertCircle,
  XCircle,
} from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import {
  calculateGoalAlignment,
  getGoalAlignedTextClass,
  hasTrendData,
} from '../../../../utils/calculations/goalAlignment.ts';
import { getGoalMeta } from '../../../../constants/goals/goals.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { getGoalRateRangeText } from '../../../../utils/visuals/trackerHelpers.tsx';
import { getTrendLabelThresholds } from '../../../../constants/goals/goalDefinitions.ts';
import {
  describePlannedPace,
  PHASE_TONE_CLASSES,
} from '../../../../utils/phases/phasePresentation.ts';
import type { PhaseComparison } from '../../../../utils/phases/phaseComparison.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type {
  WeightEntry,
  MetricTrend,
  TrendDirection,
} from '../../../../types/measurements.ts';
import type { GoalAlignment } from '../../../../utils/calculations/goalAlignment.ts';

interface WeightTrendInfoModalProps extends ModalBaseProps {
  trend: MetricTrend<WeightEntry>;
  selectedGoal?: string;
  /** The phase the tracker compares with, in place of the goal. */
  comparison?: PhaseComparison | null;
}

// The edges `calculateWeightTrend` labels by (kg/wk).
const TREND_THRESHOLDS = getTrendLabelThresholds('weight');

const TrendIcon = ({ direction }: { direction: TrendDirection }) => {
  if (direction === 'up') {
    return <TrendingUp size={20} />;
  }
  if (direction === 'down') {
    return <TrendingDown size={20} />;
  }
  return <Minus size={20} />;
};

const getStatusVisual = (alignment: GoalAlignment['alignment']) => {
  if (
    alignment === 'perfect' ||
    alignment === 'good' ||
    alignment === 'acceptable'
  ) {
    return {
      icon: <CheckCircle2 size={16} className="text-accent-green" />,
      textClass: 'text-accent-green',
    };
  }

  if (alignment === 'moderate') {
    return {
      icon: <AlertCircle size={16} className="text-accent-yellow" />,
      textClass: 'text-accent-yellow',
    };
  }

  if (alignment === 'poor') {
    return {
      icon: <AlertCircle size={16} className="text-accent-orange" />,
      textClass: 'text-accent-orange',
    };
  }

  if (alignment === 'very-poor') {
    return {
      icon: <XCircle size={16} className="text-accent-red" />,
      textClass: 'text-accent-red',
    };
  }

  return {
    icon: <Info size={16} className="text-accent-blue" />,
    textClass: 'text-muted',
  };
};

const toPrettyDescription = (description: string) => {
  if (!description) {
    return 'Track consistently to establish your trend.';
  }

  const lower = description.toLowerCase();
  if (lower.includes('opposite direction')) {
    return 'Moving in the opposite direction of your selected goal.';
  }
  if (lower.includes('too rapidly')) {
    return 'Progressing faster than target. Consider moderating calories.';
  }
  if (lower.includes('too slowly')) {
    return 'Progressing slower than target. Consider adjusting calories.';
  }
  if (lower.includes('just above target')) {
    return 'Slightly above target range.';
  }
  if (lower.includes('just below target')) {
    return 'Slightly below target range.';
  }

  return `${description}.`;
};

export const WeightTrendInfoModal = ({
  isOpen,
  isClosing,
  trend,
  selectedGoal = 'maintenance',
  comparison = null,
  onClose,
}: WeightTrendInfoModalProps) => {
  const units = useUnits();
  const { bodyWeight } = units;
  const safeTrend: MetricTrend<WeightEntry> =
    trend && Number.isFinite(trend.weeklyRate)
      ? trend
      : {
          label: 'No data yet',
          delta: 0,
          weeklyRate: 0,
          direction: 'flat',
          sampleRange: [],
        };
  const { isStaleFallback } = safeTrend;

  const hasData = hasTrendData(safeTrend);

  const getTrendColor = () => {
    if (!hasData || comparison) {
      return 'text-foreground';
    }
    return getGoalAlignedTextClass(safeTrend, selectedGoal, 'weight');
  };

  const alignment = calculateGoalAlignment(
    safeTrend.weeklyRate,
    selectedGoal,
    'weight'
  );
  const statusVisual = getStatusVisual(alignment.alignment);
  const { linearUnit } = bodyWeight;
  const targetRate = getGoalRateRangeText(selectedGoal, 'weight', units);
  // Classification thresholds (kg per week), written in the user's unit.
  const threshold = (kg: number) =>
    linearUnit === 'kg'
      ? String(kg)
      : (bodyWeight.toNumber(kg) ?? kg).toFixed(1);
  const currentRate = `${safeTrend.weeklyRate >= 0 ? '+' : ''}${(
    bodyWeight.toNumber(safeTrend.weeklyRate) ?? safeTrend.weeklyRate
  ).toFixed(2)} ${linearUnit}/week`;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      contentClassName="p-6 max-w-lg w-full"
    >
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <Info size={28} className="text-accent-blue" />
          <h3 className="text-foreground font-bold text-xl">Weight Trends</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted md:hover:text-foreground transition-colors focus-ring"
        >
          <X size={20} />
        </button>
      </div>

      <div className="space-y-4 text-muted">
        <p>
          Your weight trend is calculated by analyzing your recent weight
          entries to determine the rate and direction of change over time.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4">
          <p className="font-bold text-foreground mb-2">
            How We Calculate Your Trend:
          </p>
          <div className="text-sm space-y-2">
            <p>
              We analyze your weight entries over a{' '}
              <span className="text-accent-blue font-semibold">
                selectable time window
              </span>{' '}
              (7, 14 or 30 days).
            </p>
            <p>
              A line is fitted through every reading in the window (anchored to
              your latest weigh-in), and its slope is your{' '}
              <span className="text-accent-blue font-semibold">
                weekly rate of change
              </span>
              . One unusually high or low reading therefore moves it only a
              little. If a window has fewer than two readings, your latest two
              are used instead.
            </p>
            <p>
              This is a trend estimate, not a day-to-day verdict—normal scale
              noise (water, food volume, glycogen) can mask real progress in the
              short term.
            </p>
          </div>
        </div>

        <div className="bg-accent-blue/15 border border-accent-blue/50 rounded-lg p-4">
          <p className="font-bold text-accent-blue mb-3">Your Current Trend:</p>
          <div className="flex items-center gap-3 mb-3">
            <span
              className={`${getTrendColor()} font-semibold text-lg flex items-center gap-2`}
            >
              <TrendIcon direction={safeTrend.direction} />
              {hasData ? safeTrend.label : 'Not enough data yet'}
            </span>
          </div>
          <div className="text-sm space-y-1">
            {hasData && (
              <>
                <p>
                  Weekly Rate:{' '}
                  <span className="text-foreground font-semibold">
                    {currentRate}
                  </span>
                </p>
                <p>
                  Data Points:{' '}
                  <span className="text-foreground font-semibold">
                    {safeTrend.sampleRange?.length || 0} entries
                  </span>
                </p>
                {safeTrend.sampleRange && safeTrend.sampleRange.length >= 2 && (
                  <p>
                    Period:{' '}
                    <span className="text-foreground font-semibold">
                      {safeTrend.sampleRange[0].date} to{' '}
                      {
                        safeTrend.sampleRange[safeTrend.sampleRange.length - 1]
                          .date
                      }
                    </span>
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        {comparison ? (
          <div className="bg-accent-emerald/15 border border-accent-emerald/50 rounded-lg p-4">
            <p className="font-bold text-accent-emerald mb-3">
              Compared With Your Phase:
            </p>
            <div className="text-sm space-y-2">
              <p>
                {comparison.phase.name}:{' '}
                <span
                  className={`font-semibold ${PHASE_TONE_CLASSES[comparison.verdict.tone].text}`}
                >
                  {comparison.verdict.label}
                </span>
              </p>
              <p>
                Your plan:{' '}
                <span className="text-foreground font-semibold">
                  {describePlannedPace(comparison.plannedKgPerWeek, units)}
                </span>
              </p>
              <p>
                The verdict is the one your phase shows. It holds the trend
                weight of the last four weeks against the plan, so it can differ
                from the rate above. To compare with the range of your goal
                instead, turn off Compare with phase on the Insights screen.
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-accent-emerald/15 border border-accent-emerald/50 rounded-lg p-4">
            <p className="font-bold text-accent-emerald mb-3">
              Goal Alignment:
            </p>
            <div className="text-sm space-y-2">
              <p>
                Your selected goal is{' '}
                <span className="text-foreground font-semibold">
                  {getGoalMeta(selectedGoal)?.label || 'Maintenance'}
                </span>
                .
              </p>
              <p>
                Target rate:{' '}
                <span className="text-foreground font-semibold">
                  {targetRate}
                </span>
              </p>
              {hasData && (
                <p>
                  Your current rate:{' '}
                  <span className={`${getTrendColor()} font-semibold`}>
                    {currentRate}
                  </span>
                </p>
              )}
              <div className="mt-3 pt-3 border-t border-accent-emerald/30">
                {hasData ? (
                  <div className="flex items-center gap-3">
                    <span className="shrink-0">{statusVisual.icon}</span>
                    <p className={statusVisual.textClass}>
                      {toPrettyDescription(alignment.description)}
                    </p>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <span className="shrink-0">
                      <Info size={16} className="text-accent-blue" />
                    </span>
                    <p className="text-muted">
                      {isStaleFallback
                        ? 'Your last two weigh-ins are too far apart to describe a current trend. Log a new weigh-in to refresh it.'
                        : 'Log two weigh-ins at least a day apart to compare your rate with this goal.'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="bg-surface-highlight/80 border border-border rounded-lg p-4 space-y-2">
          <p className="text-foreground font-semibold text-sm uppercase tracking-wide">
            Trend Classifications
          </p>
          <div className="grid gap-2 text-xs md:text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted">Stable</span>
              <span className="text-accent-blue font-semibold">
                &lt; {threshold(TREND_THRESHOLDS.stable)} {linearUnit}/week
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Gradual change</span>
              <span className="text-accent-green font-semibold">
                {threshold(TREND_THRESHOLDS.stable)} -{' '}
                {threshold(TREND_THRESHOLDS.gradual)} {linearUnit}/week
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Moderate change</span>
              <span className="text-accent-yellow font-semibold">
                {threshold(TREND_THRESHOLDS.gradual)} -{' '}
                {threshold(TREND_THRESHOLDS.moderate)} {linearUnit}/week
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Aggressive change</span>
              <span className="text-accent-orange font-semibold">
                {threshold(TREND_THRESHOLDS.moderate)} -{' '}
                {threshold(TREND_THRESHOLDS.aggressive)} {linearUnit}/week
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Severe change</span>
              <span className="text-accent-red font-semibold">
                &gt; {threshold(TREND_THRESHOLDS.aggressive)} {linearUnit}/week
              </span>
            </div>
          </div>
        </div>

        <div className="bg-accent-yellow/15 border border-accent-yellow/50 rounded-lg p-4 text-xs md:text-sm">
          <p className="text-accent-yellow font-semibold mb-2">
            Important Notes
          </p>
          <ul className="space-y-1 list-disc list-inside text-foreground/90">
            <li>
              Weight naturally fluctuates daily due to hydration, sodium, and
              food mass
            </li>
            <li>More data points produce more reliable trend estimates</li>
            <li>
              Compare your trend to your goal&apos;s target rate instead of
              single daily weigh-ins
            </li>
            <li>Very aggressive rates are often harder to sustain long-term</li>
          </ul>
        </div>

        <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs md:text-sm">
          <span className="text-foreground font-semibold">Tip:</span> Track your
          weight at a consistent time and condition (e.g., morning, after
          bathroom, before food) for cleaner trends.
        </div>
      </div>

      <div className="mt-6">
        <button
          onClick={onClose}
          type="button"
          className="w-full bg-primary text-primary-foreground px-6 py-3 rounded-xl md:hover:brightness-110 transition-all press-feedback focus-ring"
        >
          Got it!
        </button>
      </div>
    </ModalShell>
  );
};
