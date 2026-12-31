import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface DrillBarProps {
  /** Inside a drill-down: the band is shut away and the card is one row tall. */
  isCollapsed: boolean;
  /** Shown on the tab's own screen only, under the title row. */
  band: ReactNode;
  children: ReactNode;
}

/** Past the band's own motion (`--drill-bar-move` in index.css). */
const BAND_SHUT_MS = 500;

/**
 * A tab's header card with a band that closes on a drill-down, like a drawer.
 *
 * Its layout height never changes, so nothing is laid out while it moves: a
 * detail view is pulled up over the empty space by `--drill-band` instead. The
 * card is drawn in three pieces (`.drill-bar-*` in index.css): the cap stays,
 * the foot slides up, and the walls between them scale. The band is wiped by
 * the rising edge. All of it is transform and opacity transitions, so a tap
 * mid-way reverses from the current position.
 *
 * Mark the element that holds both this bar and the tab's `TabDrillContainer`
 * with `data-drill-scope`: it carries `--drill-band`.
 */
export const DrillBar = ({ isCollapsed, band, children }: DrillBarProps) => {
  const bandRef = useRef<HTMLDivElement>(null);
  // `inert` restyles the whole band, so it waits until the switch is over. On the
  // way back the band has to answer at once.
  const [isShut, setIsShut] = useState(isCollapsed);
  if (isShut && !isCollapsed) setIsShut(false);

  useEffect(() => {
    if (!isCollapsed) return undefined;
    const timer = window.setTimeout(() => setIsShut(true), BAND_SHUT_MS);
    return () => window.clearTimeout(timer);
  }, [isCollapsed]);

  useLayoutEffect(() => {
    const element = bandRef.current;
    const scope = element?.closest<HTMLElement>('[data-drill-scope]');
    if (!element || !scope) return undefined;

    const publish = () =>
      scope.style.setProperty(
        '--drill-band',
        `${element.getBoundingClientRect().height}px`
      );
    publish();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div data-collapsed={isCollapsed} className="drill-bar relative isolate">
      <div className="relative">
        <div
          aria-hidden="true"
          className="drill-bar-cap absolute inset-x-0 top-0 bottom-4 rounded-t-2xl border border-b-0 border-border bg-surface shadow-lg"
        />
        <div className="relative z-10 p-6">{children}</div>
        <div
          aria-hidden="true"
          className="drill-bar-rule absolute inset-x-6 bottom-2 z-10 border-t border-border/50"
        />
      </div>
      <div ref={bandRef} className="relative">
        <div
          aria-hidden="true"
          className="drill-bar-wall pointer-events-none absolute inset-x-0 border-x border-border bg-surface"
        />
        <div
          aria-hidden="true"
          className="drill-bar-foot pointer-events-none absolute inset-0"
        >
          <div className="drill-bar-foot-edge absolute inset-x-0 bottom-0 h-8 rounded-b-2xl border border-t-0 border-border bg-surface shadow-lg" />
        </div>
        <div className="drill-bar-clip overflow-hidden">
          <div
            aria-hidden={isShut}
            inert={isShut ? '' : undefined}
            className="drill-bar-band px-6 pt-2 pb-5"
          >
            {band}
          </div>
        </div>
      </div>
    </div>
  );
};
