interface TrackerGuideLineProps {
  /** Of the selected slot, in chart coordinates; `null` while none is. */
  x: number | null;
  height: number;
}

/**
 * The dashed line that ties the selected slot to the selection card. It fades in
 * and glides on to the next slot. In an element of its own, because moving a line
 * inside the chart's SVG would repaint a year of chart on every frame. Put it in
 * an `isolate` layer with the chart, which it lies behind.
 */
export const TrackerGuideLine = ({ x, height }: TrackerGuideLineProps) =>
  x === null ? null : (
    <div
      aria-hidden="true"
      className="tracker-fade-in tracker-glide pointer-events-none absolute left-0 top-0 -z-10"
      style={{ transform: `translateX(${x - 1}px)` }}
    >
      <svg width={2} height={height} className="block">
        <line
          x1={1}
          x2={1}
          y1={0}
          y2={height}
          stroke="rgb(var(--accent-blue) / 0.45)"
          strokeWidth={1.5}
          strokeDasharray="3 4"
        />
      </svg>
    </div>
  );
