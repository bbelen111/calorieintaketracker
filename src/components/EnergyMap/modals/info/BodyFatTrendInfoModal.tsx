import React from 'react';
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
import { ModalShell } from '../../common/ModalShell';
import {
  calculateGoalAlignment,
  getGoalAlignedTextClass,
  hasTrendData,
} from '../../../../utils/calculations/goalAlignment';
import { goals } from '../../../../constants/goals/goals';
import { getGoalRateRangeText } from '../../../../utils/visuals/trackerHelpers';
import { getTrendLabelThresholds } from '../../../../constants/goals/goalDefinitions';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type {
  BodyFatEntry,
  MetricTrend,
  TrendDirection,
} from '../../../../types/measurements.ts';
import type { GoalKey } from '../../../../types/phases.ts';
import type { GoalAlignment } from '../../../../utils/calculations/goalAlignment.ts';

interface BodyFatTrendInfoModalProps extends ModalBaseProps {
  trend: MetricTrend<BodyFatEntry>;
  selectedGoal?: string;
}

// The edges `calculateBodyFatTrend` labels by (sized from the body-fat bands).
const TREND_THRESHOLDS = getTrendLabelThresholds('bodyFat');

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
    return 'Body fat is changing faster than target. Consider moderating intake.';
  }
  if (lower.includes('too slowly')) {
    return 'Body fat is changing slower than target. Consider adjusting intake.';
  }
  if (lower.includes('just above target')) {
    return 'Slightly above target range.';
  }
  if (lower.includes('just below target')) {
    return 'Slightly below target range.';
  }

  return `${description}.`;
};

export const BodyFatTrendInfoModal = ({
  isOpen,
  isClosing,
  trend,
  selectedGoal = 'maintenance',
  onClose,
}: BodyFatTrendInfoModalProps) => {
  const safeTrend: MetricTrend<BodyFatEntry> =
    trend && Number.isFinite(trend.weeklyRate)
      ? trend
      : ({
          label: 'No data yet',
          weeklyRate: 0,
          direction: 'flat',
          sampleRange: [],
        } as unknown as MetricTrend<BodyFatEntry>);

  const hasData = hasTrendData(safeTrend);

  const getTrendColor = () => {
    if (!hasData) {
      return 'text-foreground';
    }
    return getGoalAlignedTextClass(safeTrend, selectedGoal, 'bodyFat');
  };

  const alignment = calculateGoalAlignment(
    safeTrend.weeklyRate,
    selectedGoal,
    'bodyFat'
  );
  const statusVisual = getStatusVisual(alignment.alignment);
  const targetRate = getGoalRateRangeText(selectedGoal, 'bodyFat');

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
          <h3 className="text-foreground font-bold text-xl">Body Fat Trends</h3>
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
          Your body fat trend is calculated by analyzing your recent entries to
          determine the rate and direction of change over time.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4">
          <p className="font-bold text-foreground mb-2">
            How We Calculate Your Trend:
          </p>
          <div className="text-sm space-y-2">
            <p>
              We analyze your body fat entries over a{' '}
              <span className="text-accent-blue font-semibold">
                selectable time window
              </span>{' '}
              (30 days, 90 days, 6 months, or all available data).
            </p>
            <p>
              The trend compares the earliest and latest entries in the chosen
              window (anchored to your latest reading) and converts that change
              into a{' '}
              <span className="text-accent-blue font-semibold">
                weekly rate of change
              </span>
              . If a window has fewer than two points, the app falls back to
              your latest two entries so a trend can still be shown.
            </p>
            <p>
              Body fat trends are best interpreted over weeks, not days, because
              measurement method and timing can introduce noise.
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
                    {safeTrend.weeklyRate >= 0 ? '+' : ''}
                    {safeTrend.weeklyRate.toFixed(2)} %/week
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

        <div className="bg-accent-emerald/15 border border-accent-emerald/50 rounded-lg p-4">
          <p className="font-bold text-accent-emerald mb-3">Goal Alignment:</p>
          <div className="text-sm space-y-2">
            <p>
              Your selected goal is{' '}
              <span className="text-foreground font-semibold">
                {goals[selectedGoal as GoalKey]?.label || 'Maintenance'}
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
                  {safeTrend.weeklyRate >= 0 ? '+' : ''}
                  {safeTrend.weeklyRate.toFixed(2)} %/week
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
                    {(safeTrend as MetricTrend<BodyFatEntry>).isStaleFallback
                      ? 'Your last two readings are too far apart to describe a current trend. Log a new reading to refresh it.'
                      : 'Log two readings at least a day apart to compare your rate with this goal.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="bg-surface-highlight/80 border border-border rounded-lg p-4 space-y-2">
          <p className="text-foreground font-semibold text-sm uppercase tracking-wide">
            Trend Classifications
          </p>
          <div className="grid gap-2 text-xs md:text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted">Stable</span>
              <span className="text-accent-blue font-semibold">
                &lt; {TREND_THRESHOLDS.stable} %/week
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Gradual change</span>
              <span className="text-accent-green font-semibold">
                {TREND_THRESHOLDS.stable} - {TREND_THRESHOLDS.gradual} %/week
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Moderate change</span>
              <span className="text-accent-yellow font-semibold">
                {TREND_THRESHOLDS.gradual} - {TREND_THRESHOLDS.moderate} %/week
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Aggressive change</span>
              <span className="text-accent-orange font-semibold">
                {TREND_THRESHOLDS.moderate} - {TREND_THRESHOLDS.aggressive}{' '}
                %/week
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Severe change</span>
              <span className="text-accent-red font-semibold">
                &gt; {TREND_THRESHOLDS.aggressive} %/week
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
              Body fat estimates can vary based on measurement method and timing
            </li>
            <li>More data points provide more accurate trend analysis</li>
            <li>
              Compare your trend to your goal&apos;s target rate for best
              results
            </li>
            <li>Severe rates may not be sustainable or healthy long-term</li>
          </ul>
        </div>

        <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs md:text-sm">
          <span className="text-foreground font-semibold">Tip:</span> Track body
          fat with the same method and timing for the most consistent trends.
        </div>
      </div>

      <div className="mt-6">
        <button
          onClick={onClose}
          type="button"
          className="w-full bg-primary text-primary-foreground px-6 py-3 rounded-lg md:hover:brightness-110 transition-all press-feedback focus-ring"
        >
          Got it!
        </button>
      </div>
    </ModalShell>
  );
};
