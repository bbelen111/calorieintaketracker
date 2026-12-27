import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

interface HostMetrics {
  cardWidth: number;
  padLeft: number;
  padRight: number;
  cornerRadius: number;
}

interface NotchInput extends Pick<HostMetrics, 'cardWidth' | 'padLeft'> {
  padRight?: number;
  cornerRadius?: number;
  activeIndex: number;
  count?: number;
  notchDepth?: number;
}

type NotchGeometry = NonNullable<ReturnType<typeof computeNotchGeometry>>;

interface NotchedCardSurfaceProps {
  activeIndex: number;
  weekKey: string | null;
  count?: number;
  reducedMotion?: boolean;
}

export const NOTCH_DEPTH_PX = 10;
export const WEEK_PHASE_MS = 200;
export const NOTCH_TRANSITION =
  'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)';

const DEFAULT_CORNER_RADIUS_PX = 13.5;

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * Pure geometry for the Calorie Tracker header card's sliding bottom indent.
 * Computes the static SVG dimensions and GPU `translateX` offset needed to
 * center the concave rounded trapezoid directly beneath `activeIndex`.
 */
export const computeNotchGeometry = ({
  cardWidth,
  padLeft,
  padRight = padLeft,
  cornerRadius,
  activeIndex,
  count = 7,
  notchDepth = NOTCH_DEPTH_PX,
}: NotchInput) => {
  if (!Number.isFinite(cardWidth) || cardWidth <= 0 || count <= 0) {
    return null;
  }

  const safeCornerRadius =
    Number.isFinite(cornerRadius) && cornerRadius! > 0
      ? cornerRadius!
      : DEFAULT_CORNER_RADIUS_PX;
  const cornerSpan = Math.ceil(safeCornerRadius) + 1;
  const windowInset = Math.max(0, cornerSpan - 1);
  const trackWidth = cardWidth - windowInset * 2;
  if (trackWidth <= 0) {
    return null;
  }

  const safePadLeft = Number.isFinite(padLeft) && padLeft >= 0 ? padLeft : 24;
  const safePadRight =
    Number.isFinite(padRight) && padRight >= 0 ? padRight : safePadLeft;
  // Exact ratio of Tailwind `gap-1.5` (0.375rem) to `p-6` (1.5rem) at any scale.
  const gridGap = safePadLeft / 4;
  const gridWidth = Math.max(0, cardWidth - safePadLeft - safePadRight);
  const colWidth = (gridWidth - (count - 1) * gridGap) / count;
  const pitch = colWidth + gridGap;
  const clampedIndex = Math.min(
    count - 1,
    Math.max(0, Number.isFinite(activeIndex) ? activeIndex : 0)
  );
  const col0CenterX = safePadLeft + colWidth / 2;
  const activeCenterX = col0CenterX + clampedIndex * pitch;
  const maxSafeHalfWidth = Math.max(12, col0CenterX - cornerSpan - 1);
  const idealHalfWidth = Math.min(36, Math.max(24, colWidth * 0.64));
  const halfWidth = Math.min(idealHalfWidth, maxSafeHalfWidth);
  const topHalfWidth = halfWidth * 0.46;
  const localX = activeCenterX - windowInset;
  const translateX = localX - trackWidth;

  return {
    cornerRadius: safeCornerRadius,
    cornerSpan,
    windowInset,
    trackWidth,
    svgWidth: trackWidth * 2,
    notchCenterX: trackWidth,
    halfWidth,
    topHalfWidth,
    notchDepth,
    activeCenterX,
    localX,
    translateX,
  };
};

/**
 * Builds the rounded-trapezoid SVG path strings for a given `depthFactor`
 * (`1` = full indent, `0` = completely flat bottom edge).
 */
export const buildNotchPaths = (geometry: NotchGeometry, depthFactor = 1) => {
  const factor = Math.min(
    1,
    Math.max(0, Number.isFinite(depthFactor) ? depthFactor : 1)
  );
  const S = geometry.cornerSpan;
  const yBottom = S - 0.5;
  const yPeak = yBottom - geometry.notchDepth * factor;
  const cx = geometry.notchCenterX;
  const hw = geometry.halfWidth;
  const topHw = geometry.topHalfWidth ?? hw * 0.46;
  const svgW = geometry.svgWidth;
  const shoulder = hw - topHw;
  const k = 0.38;

  const trapezoidLeftToRight = `C ${cx - hw + shoulder * k} ${yBottom}, ${cx - topHw - shoulder * k} ${yPeak}, ${cx - topHw} ${yPeak} L ${cx + topHw} ${yPeak} C ${cx + topHw + shoulder * k} ${yPeak}, ${cx + hw - shoulder * k} ${yBottom}, ${cx + hw} ${yBottom}`;
  const trapezoidRightToLeft = `C ${cx + hw - shoulder * k} ${yBottom}, ${cx + topHw + shoulder * k} ${yPeak}, ${cx + topHw} ${yPeak} L ${cx - topHw} ${yPeak} C ${cx - topHw - shoulder * k} ${yPeak}, ${cx - hw + shoulder * k} ${yBottom}, ${cx - hw} ${yBottom}`;

  return {
    yBottom,
    yPeak,
    topHalfWidth: topHw,
    fillPath: `M 0 0 L ${svgW} 0 L ${svgW} ${yBottom} L ${cx + hw} ${yBottom} ${trapezoidRightToLeft} L 0 ${yBottom} Z`,
    borderPath: `M 0 ${yBottom} L ${cx - hw} ${yBottom} ${trapezoidLeftToRight} L ${svgW} ${yBottom}`,
    curvePath: `M ${cx - hw} ${yBottom} ${trapezoidLeftToRight}`,
  };
};

const readHostMetrics = (card: Element): HostMetrics | null => {
  if (!card || card.clientWidth <= 0) {
    return null;
  }
  const style = window.getComputedStyle(card);
  const rootFontSize = parseFloat(
    window.getComputedStyle(document.documentElement).fontSize
  );
  return {
    cardWidth: card.clientWidth,
    padLeft: parseFloat(style.paddingLeft) || 0,
    padRight: parseFloat(style.paddingRight) || 0,
    // `rounded-2xl` is `1rem`, which tracks the root font-size across breakpoints.
    cornerRadius:
      Number.isFinite(rootFontSize) && rootFontSize > 0
        ? rootFontSize
        : DEFAULT_CORNER_RADIUS_PX,
  };
};

const areMetricsEqual = (a: HostMetrics | null, b: HostMetrics | null) =>
  a === b ||
  (a != null &&
    b != null &&
    a.cardWidth === b.cardWidth &&
    a.padLeft === b.padLeft &&
    a.padRight === b.padRight &&
    a.cornerRadius === b.cornerRadius);

const SURFACE_SHEEN_STYLE = {
  backgroundImage:
    'linear-gradient(to bottom, rgb(var(--card-sheen)), rgb(255 255 255 / 0) 160px)',
};

/**
 * Renders the Calorie Tracker header card background with a transparent
 * rounded-trapezoid bottom-edge indent. Same-week day taps glide via a single
 * composited `translate3d`; week changes flatten to straight and rise back in
 * sync with the week strip's 200ms exit + 200ms enter animation.
 */
export const NotchedCardSurface = ({
  activeIndex,
  weekKey,
  count = 7,
  reducedMotion = false,
}: NotchedCardSurfaceProps) => {
  const glowGradId = useId();
  const surfaceRef = useRef<HTMLDivElement>(null);
  const fillPathRef = useRef<SVGPathElement>(null);
  const shadowPathRef = useRef<SVGPathElement>(null);
  const borderPathRef = useRef<SVGPathElement>(null);
  const glowPathRef = useRef<SVGPathElement>(null);
  const geometryRef = useRef<NotchGeometry | null>(null);
  const depthFactorRef = useRef(1);
  const prevWeekKeyRef = useRef(weekKey);
  const [metrics, setMetrics] = useState<HostMetrics | null>(null);

  const [syncedWeek, setSyncedWeek] = useState(weekKey);
  const [displayedIndex, setDisplayedIndex] = useState(activeIndex);
  const [pendingWeekIndex, setPendingWeekIndex] = useState<number | null>(null);
  const [snapHorizontal, setSnapHorizontal] = useState(false);

  if (weekKey !== syncedWeek) {
    setSyncedWeek(weekKey);
    if (reducedMotion || activeIndex === displayedIndex) {
      setDisplayedIndex(activeIndex);
      setPendingWeekIndex(null);
      setSnapHorizontal(reducedMotion);
    } else {
      // Hold the previous day column while the indent flattens during exit.
      setPendingWeekIndex(activeIndex);
      setSnapHorizontal(false);
    }
  } else if (pendingWeekIndex !== null) {
    if (activeIndex !== pendingWeekIndex) {
      setPendingWeekIndex(null);
      setDisplayedIndex(activeIndex);
      setSnapHorizontal(false);
    }
  } else if (activeIndex !== displayedIndex) {
    setDisplayedIndex(activeIndex);
    setSnapHorizontal(false);
  }

  useLayoutEffect(() => {
    const card = surfaceRef.current?.parentElement;
    if (!card || typeof window === 'undefined') {
      return undefined;
    }

    const measure = () => {
      const next = readHostMetrics(card);
      setMetrics((prev) => (areMetricsEqual(prev, next) ? prev : next));
    };

    measure();

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(card);

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(min-width: 768px)')
        : null;
    mediaQuery?.addEventListener?.('change', measure);

    return () => {
      observer?.disconnect();
      mediaQuery?.removeEventListener?.('change', measure);
    };
  }, []);

  const geometry = metrics
    ? computeNotchGeometry({
        ...metrics,
        activeIndex: displayedIndex,
        count,
      })
    : null;

  const applyDepth = (geom: NotchGeometry | null, depth: number) => {
    depthFactorRef.current = depth;
    if (!geom) return;
    const paths = buildNotchPaths(geom, depth);
    fillPathRef.current?.setAttribute('d', paths.fillPath);
    shadowPathRef.current?.setAttribute('d', paths.curvePath);
    borderPathRef.current?.setAttribute('d', paths.borderPath);
    glowPathRef.current?.setAttribute('d', paths.curvePath);
    const opacity = String(depth);
    shadowPathRef.current?.setAttribute('stroke-opacity', opacity);
    glowPathRef.current?.setAttribute('stroke-opacity', opacity);
  };

  useLayoutEffect(() => {
    geometryRef.current = geometry;
    if (geometry) {
      applyDepth(geometry, depthFactorRef.current);
    }
  }, [geometry]);

  useEffect(() => {
    if (weekKey === prevWeekKeyRef.current) {
      return undefined;
    }
    prevWeekKeyRef.current = weekKey;

    if (
      reducedMotion ||
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      applyDepth(geometryRef.current, 1);
      return undefined;
    }

    const startDepth = depthFactorRef.current;
    let startTime: number | null = null;
    let didMidpointSnap = false;
    let rafId: number | null = null;

    const tick = (now: number) => {
      if (startTime === null) {
        startTime = now;
      }
      const elapsed = Math.max(0, now - startTime);

      if (elapsed < WEEK_PHASE_MS) {
        const progress = easeOutCubic(elapsed / WEEK_PHASE_MS);
        applyDepth(geometryRef.current, startDepth * (1 - progress));
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (!didMidpointSnap) {
        didMidpointSnap = true;
        applyDepth(geometryRef.current, 0);
        setSnapHorizontal(true);
        setDisplayedIndex(activeIndex);
        setPendingWeekIndex(null);
      }

      if (elapsed < WEEK_PHASE_MS * 2) {
        const progress = easeOutCubic(
          (elapsed - WEEK_PHASE_MS) / WEEK_PHASE_MS
        );
        applyDepth(geometryRef.current, progress);
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      applyDepth(geometryRef.current, 1);
      setSnapHorizontal(false);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [weekKey, activeIndex, reducedMotion]);

  const S = geometry?.cornerSpan ?? 0;
  const R = geometry?.cornerRadius ?? 0;
  const rStroke = Math.max(0, R - 0.5);
  const cx = geometry?.notchCenterX ?? 0;
  const hw = geometry?.halfWidth ?? 0;
  const svgW = geometry?.svgWidth ?? 0;
  const initialPaths = geometry ? buildNotchPaths(geometry, 1) : null;

  const capFillPath = `M 0.5 0 L ${S} 0 L ${S} ${S - 0.5} L ${R} ${S - 0.5} A ${rStroke} ${rStroke} 0 0 1 0.5 ${S - R} Z`;
  const capBorderPath = `M 0.5 0 L 0.5 ${S - R} A ${rStroke} ${rStroke} 0 0 0 ${R} ${S - 0.5} L ${S} ${S - 0.5}`;

  return (
    <div
      ref={surfaceRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 select-none"
    >
      {!geometry || !initialPaths ? (
        <div
          data-testid="tracker-header-surface-fallback"
          className="absolute inset-0 rounded-2xl bg-surface border border-border shadow-lg"
          style={SURFACE_SHEEN_STYLE}
        />
      ) : (
        <>
          {/* Ambient shadow inset clear of the concave cutout */}
          <div
            className="absolute inset-x-0 top-0 rounded-2xl shadow-lg"
            style={{ bottom: geometry.notchDepth }}
          />

          {/* Upper card body overlapping the bottom strip by 1px to avoid DPR seams */}
          <div
            className="absolute inset-x-0 top-0 rounded-t-2xl bg-surface border-x border-t border-border"
            style={{
              bottom: S - 1,
              ...SURFACE_SHEEN_STYLE,
            }}
          />

          {/* Sliding rounded-trapezoid notch strip */}
          <div
            className="absolute bottom-0 overflow-hidden"
            style={{
              left: geometry.windowInset,
              right: geometry.windowInset,
              height: S,
            }}
          >
            <svg
              data-testid="tracker-header-notch"
              data-active-index={displayedIndex}
              width={svgW}
              height={S}
              style={{
                display: 'block',
                width: svgW,
                height: S,
                transform: `translate3d(${geometry.translateX}px, 0, 0)`,
                transition:
                  reducedMotion || snapHorizontal ? 'none' : NOTCH_TRANSITION,
                willChange: 'transform',
              }}
            >
              <defs>
                <linearGradient
                  id={glowGradId}
                  gradientUnits="userSpaceOnUse"
                  x1={cx - hw}
                  x2={cx + hw}
                  y1="0"
                  y2="0"
                >
                  <stop
                    offset="0%"
                    stopColor="rgb(var(--accent-blue))"
                    stopOpacity="0"
                  />
                  <stop
                    offset="30%"
                    stopColor="rgb(var(--accent-blue))"
                    stopOpacity="0.28"
                  />
                  <stop
                    offset="50%"
                    stopColor="rgb(var(--accent-blue))"
                    stopOpacity="0.55"
                  />
                  <stop
                    offset="70%"
                    stopColor="rgb(var(--accent-blue))"
                    stopOpacity="0.28"
                  />
                  <stop
                    offset="100%"
                    stopColor="rgb(var(--accent-blue))"
                    stopOpacity="0"
                  />
                </linearGradient>
              </defs>
              <path
                ref={fillPathRef}
                data-part="notch-fill"
                d={initialPaths.fillPath}
                fill="rgb(var(--surface))"
              />
              <path
                ref={shadowPathRef}
                data-part="notch-shadow"
                d={initialPaths.curvePath}
                transform="translate(0, 1)"
                fill="none"
                stroke="rgb(var(--overlay-base) / 0.08)"
                strokeWidth={1.5}
              />
              <path
                ref={borderPathRef}
                data-part="notch-border"
                d={initialPaths.borderPath}
                fill="none"
                stroke="rgb(var(--border))"
                strokeWidth={1}
              />
              <path
                ref={glowPathRef}
                data-part="notch-glow"
                d={initialPaths.curvePath}
                fill="none"
                stroke={`url(#${glowGradId})`}
                strokeWidth={1.25}
                strokeLinecap="round"
              />
            </svg>
          </div>

          {/* Static left & right rounded-2xl corner caps overlapping strip edges by 1px */}
          <svg width={S} height={S} className="absolute bottom-0 left-0 z-[1]">
            <path d={capFillPath} fill="rgb(var(--surface))" />
            <path
              d={capBorderPath}
              fill="none"
              stroke="rgb(var(--border))"
              strokeWidth={1}
            />
          </svg>
          <svg
            width={S}
            height={S}
            className="absolute bottom-0 right-0 z-[1]"
            style={{ transform: 'scaleX(-1)' }}
          >
            <path d={capFillPath} fill="rgb(var(--surface))" />
            <path
              d={capBorderPath}
              fill="none"
              stroke="rgb(var(--border))"
              strokeWidth={1}
            />
          </svg>
        </>
      )}
    </div>
  );
};

NotchedCardSurface.displayName = 'NotchedCardSurface';
