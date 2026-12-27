/**
 * Bezier curve path generation utilities for SVG charts and sparklines.
 *
 * Provides smooth cubic Bézier curve interpolation between data points,
 * producing both a stroke path and a filled area path.
 */

export interface ChartPoint {
  x: number;
  y: number;
}

/** A chart slot: a real reading, or a value filled in across a gap. */
export interface TaggedPoint extends ChartPoint {
  isInterpolated?: boolean;
  /** Days in the gap this point fills. */
  gapLength?: number;
}

export interface PathRun {
  points: ChartPoint[];
  dashArray: string | null;
}

interface OpenRun {
  points: TaggedPoint[];
  dashArray: string | null;
}

type EdgeExtension = boolean | 'left' | 'right' | 'both';

export interface BezierPathOptions {
  chartWidth?: number;
  chartHeight?: number;
  extendToEdges?: EdgeExtension;
  singlePointStretch?: boolean;
}

/** Default tension for control-point spacing (0–0.5). */
const DEFAULT_TENSION = 0.4;

/** Gaps up to this many days are bridged with a solid line. */
export const GAP_SOLID_MAX_DAYS = 7;

/**
 * Gaps up to this many days (inclusive) are bridged with a dashed line. Longer
 * gaps are bridged too (the dashes already mark the span as missing data), so
 * a sparse log reads as one line instead of disconnected fragments.
 */
export const GAP_DASHED_MAX_DAYS = Infinity;

/** Dash pattern used for bridged gaps longer than GAP_SOLID_MAX_DAYS. */
export const GAP_DASH_PATTERN = '4 6';

/**
 * Build a cubic Bézier control-point pair for segment `current → next`.
 *
 * @param {{ x: number, y: number }} current
 * @param {{ x: number, y: number }} next
 * @param {number} [tension=DEFAULT_TENSION] - Horizontal control-point offset as a fraction of dx.
 * @returns {{ cp1x: number, cp1y: number, cp2x: number, cp2y: number }}
 */
export const bezierControlPoints = (
  current: ChartPoint,
  next: ChartPoint,
  tension = DEFAULT_TENSION
) => {
  const dx = next.x - current.x;
  return {
    cp1x: current.x + dx * tension,
    cp1y: current.y,
    cp2x: next.x - dx * tension,
    cp2y: next.y,
  };
};

/**
 * Fritsch–Carlson monotone tangents (dy/dx at each point).
 *
 * Horizontal control points (see `bezierControlPoints`) make every data point
 * a flat spot, so a dense sloped line turns into a staircase of S-curves.
 * Monotone tangents follow the data instead: collinear points stay a straight
 * line, and the curve never overshoots a local extremum.
 */
const monotoneTangents = (
  points: ChartPoint[],
  { flatStart = false, flatEnd = false } = {}
): number[] => {
  const n = points.length;
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    slopes.push(dx === 0 ? 0 : (points[i + 1].y - points[i].y) / dx);
  }

  const tangents = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    tangents[i] =
      slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2;
  }

  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i] / slopes[i];
    const b = tangents[i + 1] / slopes[i];
    const magnitude = a * a + b * b;
    if (magnitude > 9) {
      const scale = 3 / Math.sqrt(magnitude);
      tangents[i] = scale * a * slopes[i];
      tangents[i + 1] = scale * b * slopes[i];
    }
  }

  if (flatStart) tangents[0] = 0;
  if (flatEnd) tangents[n - 1] = 0;
  return tangents;
};

const monotoneControlPoints = (
  current: ChartPoint,
  next: ChartPoint,
  tangentCurrent: number,
  tangentNext: number
) => {
  const dx = next.x - current.x;
  return {
    cp1x: current.x + dx / 3,
    cp1y: current.y + (tangentCurrent * dx) / 3,
    cp2x: next.x - dx / 3,
    cp2y: next.y - (tangentNext * dx) / 3,
  };
};

/**
 * Normalize the `extendToEdges` option. Accepts `true`, `false`, or a
 * directional string ('left', 'right', 'both').
 */
const resolveEdgeExtension = (extendToEdges: EdgeExtension) => ({
  left:
    extendToEdges === true ||
    extendToEdges === 'left' ||
    extendToEdges === 'both',
  right:
    extendToEdges === true ||
    extendToEdges === 'right' ||
    extendToEdges === 'both',
});

/**
 * Generate a smooth SVG `<path>` d-attribute from an array of {x,y} points
 * using cubic Bézier curves.
 *
 * Options control edge-extension behaviour used by the full-size tracker charts:
 *  - `extendToEdges: true | 'left' | 'right' | 'both'` draws a horizontal
 *    leader from x=0 to the first point (left) and/or a trailer from the last
 *    point to `chartWidth` (right).
 *  - `singlePointStretch: true` draws a flat horizontal line across the full
 *    width when there is exactly one point.
 *
 * @param {{ x: number, y: number }[]} points
 * @param {object} [options]
 * @param {number}  [options.chartWidth]           - Total chart width (required when extending to edges).
 * @param {number}  [options.chartHeight]          - Total chart height (required for area baseline).
 * @param {boolean} [options.extendToEdges=false]  - Extend line to left/right edges.
 * @param {boolean} [options.singlePointStretch=false] - Stretch a single point across the viewport.
 * Segments use monotone cubic tangents (no tension option): the curve follows
 * the data without wobbling between points or overshooting extremes.
 * @returns {{ pathData: string, areaData: string }}
 */
export const buildBezierPaths = (
  points: ChartPoint[] | null | undefined,
  options: BezierPathOptions = {}
): { pathData: string; areaData: string } => {
  const {
    chartWidth = 0,
    chartHeight = 0,
    extendToEdges = false,
    singlePointStretch = false,
  } = options;

  if (!points || points.length === 0) {
    return { pathData: '', areaData: '' };
  }

  const edges = resolveEdgeExtension(extendToEdges);

  // --- Single-point stretch (tracker charts with viewport-wide stretch) ---
  if (points.length === 1 && singlePointStretch) {
    const { y } = points[0];
    const startX = 0;
    const endX = chartWidth;
    return {
      pathData: `M ${startX} ${y} L ${endX} ${y}`,
      areaData: `M ${startX} ${chartHeight} L ${startX} ${y} L ${endX} ${y} L ${endX} ${chartHeight} Z`,
    };
  }

  // --- Single point with edge extension (lone boundary fragments) ---
  // Draws only the horizontal leader/trailer so lone runs at chart edges
  // still connect to the viewport edge instead of disappearing.
  if (points.length === 1 && (edges.left || edges.right)) {
    const { x, y } = points[0];
    if (edges.left && edges.right) {
      return {
        pathData: `M 0 ${y} L ${x} ${y} L ${chartWidth} ${y}`,
        areaData: `M 0 ${chartHeight} L 0 ${y} L ${x} ${y} L ${chartWidth} ${y} L ${chartWidth} ${chartHeight} Z`,
      };
    }
    if (edges.left) {
      return {
        pathData: `M 0 ${y} L ${x} ${y}`,
        areaData: `M 0 ${chartHeight} L 0 ${y} L ${x} ${y} L ${x} ${chartHeight} Z`,
      };
    }
    return {
      pathData: `M ${x} ${y} L ${chartWidth} ${y}`,
      areaData: `M ${x} ${chartHeight} L ${x} ${y} L ${chartWidth} ${y} L ${chartWidth} ${chartHeight} Z`,
    };
  }

  // --- Multiple points ---
  if (points.length > 1) {
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];

    // Optionally lead from x=0 to first point
    let pathData = edges.left
      ? `M 0 ${firstPoint.y} L ${firstPoint.x} ${firstPoint.y}`
      : `M ${firstPoint.x} ${firstPoint.y}`;

    let areaData = edges.left
      ? `M 0 ${chartHeight} L 0 ${firstPoint.y} L ${firstPoint.x} ${firstPoint.y}`
      : `M ${firstPoint.x} ${chartHeight} L ${firstPoint.x} ${firstPoint.y}`;

    // Monotone cubic through each pair of consecutive points. Where a leader
    // or trailer is drawn, the end tangent is flat so the join stays smooth.
    const tangents = monotoneTangents(points, {
      flatStart: edges.left,
      flatEnd: edges.right,
    });
    for (let i = 0; i < points.length - 1; i++) {
      const { cp1x, cp1y, cp2x, cp2y } = monotoneControlPoints(
        points[i],
        points[i + 1],
        tangents[i],
        tangents[i + 1]
      );
      const seg = ` C ${cp1x} ${cp1y} ${cp2x} ${cp2y} ${points[i + 1].x} ${points[i + 1].y}`;
      pathData += seg;
      areaData += seg;
    }

    // Optionally trail from last point to chartWidth
    if (edges.right) {
      pathData += ` L ${chartWidth} ${lastPoint.y}`;
      areaData += ` L ${chartWidth} ${lastPoint.y} L ${chartWidth} ${chartHeight} Z`;
    } else {
      areaData += ` L ${lastPoint.x} ${chartHeight} Z`;
    }

    return { pathData, areaData };
  }

  // --- Single point without stretch (sparklines) ---
  // Nothing meaningful to draw
  return { pathData: '', areaData: '' };
};

/**
 * Group gap-tagged chart points into drawable polyline runs.
 *
 * Input slots are aligned to the chart timeline:
 *  - `null` / padding slots are skipped;
 *  - real points carry `{ x, y }` (no `isInterpolated`);
 *  - interpolated bridge points carry
 *    `{ x, y, isInterpolated: true, gapLength }` where `gapLength` is the
 *    number of consecutive missing days in their gap run.
 *
 * Gap tiers:
 *  - `gapLength <= solidMaxGapDays`  → bridged seamlessly: interpolated
 *    slots merge into the current solid run (no visual break);
 *  - `<= dashedMaxGapDays`           → bridged by a dedicated dashed run
 *    anchored at the preceding real point and closed by the next one;
 *  - otherwise                       → NOT bridged: line splits into runs.
 *
 * Every returned run ends on a real point; interpolated slots trailing past
 * the last real point are discarded.
 *
 * @param {({x:number,y:number,isInterpolated?:boolean,gapLength?:number}|null)[]} taggedPoints
 * @param {object} [options]
 * @param {number} [options.solidMaxGapDays=GAP_SOLID_MAX_DAYS]
 * @param {number} [options.dashedMaxGapDays=GAP_DASHED_MAX_DAYS]
 * @param {string} [options.dashPattern=GAP_DASH_PATTERN]
 * @returns {Array<{ points: {x:number,y:number}[], dashArray: string|null }>}
 */
export const buildGapAwarePathRuns = (
  taggedPoints: (TaggedPoint | null)[] | null | undefined,
  options: {
    solidMaxGapDays?: number;
    dashedMaxGapDays?: number;
    dashPattern?: string;
  } = {}
): PathRun[] => {
  const {
    solidMaxGapDays = GAP_SOLID_MAX_DAYS,
    dashedMaxGapDays = GAP_DASHED_MAX_DAYS,
    dashPattern = GAP_DASH_PATTERN,
  } = options;

  const runs: OpenRun[] = [];
  if (!Array.isArray(taggedPoints)) {
    return runs;
  }

  let openRun: OpenRun | null = null; // contiguous real + solid-bridged run
  let bridgeRun: OpenRun | null = null; // dashed bridge awaiting its closing real point

  const flushOpenRun = () => {
    if (openRun && openRun.points.length > 0) {
      runs.push(openRun);
    }
    openRun = null;
  };
  const flushBridgeRun = () => {
    if (bridgeRun && bridgeRun.points.length > 0) {
      runs.push(bridgeRun);
    }
    bridgeRun = null;
  };

  for (const slot of taggedPoints) {
    if (!slot || !Number.isFinite(slot.x) || !Number.isFinite(slot.y)) {
      continue;
    }

    if (!slot.isInterpolated) {
      // A real point closes any pending bridge, then continues the solid run
      // from the shared point so consecutive strokes stay connected.
      const point = { x: slot.x, y: slot.y };
      if (bridgeRun) {
        bridgeRun.points.push(point);
        flushBridgeRun();
      }
      if (!openRun) {
        openRun = { points: [], dashArray: null };
      }
      openRun.points.push(point);
      continue;
    }

    const gapLength = Number.isFinite(Number(slot.gapLength))
      ? Math.max(1, Number(slot.gapLength))
      : 1;

    if (gapLength > dashedMaxGapDays) {
      // Too wide to bridge honestly — break the line here.
      flushBridgeRun();
      flushOpenRun();
      continue;
    }

    if (gapLength <= solidMaxGapDays) {
      // Short gap: keep the line visually continuous by merging the
      // interpolated slots into the current solid run.
      if (!openRun) {
        openRun = { points: [], dashArray: null };
      }
      openRun.points.push({
        x: slot.x,
        y: slot.y,
        isInterpolated: true,
      });
      continue;
    }

    // Medium gap: dedicated dashed stroke. Anchor it at the preceding real
    // point so the dashes connect to the solid line instead of floating.
    if (!bridgeRun || bridgeRun.dashArray !== dashPattern) {
      const anchor =
        openRun && openRun.points.length > 0
          ? openRun.points[openRun.points.length - 1]
          : null;
      flushOpenRun();
      flushBridgeRun();
      bridgeRun = { points: [], dashArray: dashPattern };
      if (anchor && !anchor.isInterpolated) {
        bridgeRun.points.push({ x: anchor.x, y: anchor.y });
      }
    }
    bridgeRun.points.push({ x: slot.x, y: slot.y });
  }

  // A trailing bridge with no closing real point is not drawable data.
  bridgeRun = null;
  // Neither are interpolated slots trailing past the last real point inside
  // the open run — solid merges must never extend past real data.
  if (openRun) {
    while (
      openRun.points.length > 0 &&
      openRun.points[openRun.points.length - 1].isInterpolated
    ) {
      openRun.points.pop();
    }
  }
  flushOpenRun();

  // Return clean geometry — internal interpolation tags stay private.
  return runs.map((run) => ({
    dashArray: run.dashArray,
    points: run.points.map(({ x, y }) => ({ x, y })),
  }));
};
