import { useRevealOnce } from '../../../hooks/useRevealOnce.ts';
import {
  CHART_LINE_WIDTH,
  INSIGHT_SPARKLINE,
} from '../../../utils/visuals/chartLine.ts';
import { ChartLine, ChartPlanLine } from './ChartLine.tsx';
import type { ChartPoint } from '../../../utils/visuals/bezierPath.ts';

interface InsightSparklineProps {
  sparkline: {
    pathData: string;
    areaPath: string;
    coordinates: readonly ChartPoint[];
    /** The phase's plan on the same days. */
    guidePoints?: readonly ChartPoint[];
  };
  color: string;
  /** Its place in the row. */
  className?: string;
}

/**
 * The graph beside the words of an Insights trend row, as wide as they leave
 * room for. Only the latest reading is marked. It draws itself in once, when
 * first on screen.
 */
export const InsightSparkline = ({
  sparkline: { pathData, areaPath, coordinates, guidePoints = [] },
  color,
  className = '',
}: InsightSparklineProps) => {
  const { ref, isRevealed } = useRevealOnce({ afterLanding: true });
  const latest = coordinates[coordinates.length - 1];
  const { width, height, padding } = INSIGHT_SPARKLINE;
  if (!pathData || !latest) return null;

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-testid="insight-sparkline"
      data-revealed={isRevealed}
      className={`insight-sparkline relative min-w-0 ${className}`}
    >
      {/* The frame slides open while the lines slide back, so they stand still. */}
      <div className="insight-sparkline-frame chart-reveal-frame absolute inset-0 overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="insight-sparkline-lines chart-reveal-lines h-full w-full"
        >
          <ChartLine
            runs={[
              {
                points: [...coordinates],
                dashArray: null,
                pathData,
                areaData: areaPath,
              },
            ]}
            color={color}
            strokeWidth={CHART_LINE_WIDTH.card}
            // The fill is gone before its lower edge, which would show as a line.
            height={height - padding * 1.5}
            topOpacity={0.32}
            bottomOpacity={0}
          />
          {guidePoints.length > 1 && (
            <ChartPlanLine
              testId="sparkline-plan"
              points={guidePoints.map(({ x, y }) => `${x},${y}`).join(' ')}
              strokeWidth={1.75}
            />
          )}
        </svg>
      </div>
      {/* Outside the stretched drawing, so it stays round at any width. */}
      <span
        className="insight-sparkline-now chart-reveal-now absolute size-2.5 rounded-full"
        style={{
          left: `${(latest.x / width) * 100}%`,
          top: `${(latest.y / height) * 100}%`,
          color,
        }}
      />
    </div>
  );
};
