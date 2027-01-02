import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { MOTION_MODES } from '../../../constants/appearance/motion.ts';
import { ScrollJumpContext } from '../../../hooks/useScrollJumpCover.ts';
import {
  getMotionMode,
  prefersReducedMotion,
} from '../../../utils/visuals/motionPreference.ts';
import type { AnimationEvent, ReactNode } from 'react';

type DrillDirection = 'none' | 'forward' | 'back';

interface DrillView {
  id: number;
  viewKey: string;
  isDetail: boolean;
  direction: DrillDirection;
  /** Between the list and a detail, not from one detail to another. */
  isCrossing: boolean;
  children: ReactNode;
}

interface DrillTransition {
  nextId: number;
  active: DrillView;
  exiting:
    | (DrillView & { exitDirection: DrillDirection; isExitCrossing: boolean })
    | null;
  settled: boolean;
  /** The page scroll just before `active` mounted. */
  scrolledFrom: number;
}

interface TabDrillContainerProps {
  isDetail: boolean;
  viewKey: string;
  className?: string;
  children: ReactNode;
}

/** Past the last card's delay + duration (`.tab-drill-*` in index.css). */
const DRILL_SETTLE_MS = 500;

const ENTER_CLASSES: Record<DrillDirection, string> = {
  none: '',
  forward: 'tab-drill-forward',
  back: 'tab-drill-back',
};

const EXIT_CLASSES: Record<DrillDirection, string> = {
  none: '',
  forward: 'tab-drill-exit-forward',
  back: 'tab-drill-exit-back',
};

/** The animations that fade a leaving view out (index.css). */
const EXIT_FADES = [
  'tabDrillExitForward',
  'tabDrillExitBack',
  'tabCrossfadeOut',
];

/**
 * A view that has faded out is not drawn any more. Left in place, it kept a layer
 * as large as the screen, and the page above it was drawn anew once it went, after
 * everything had settled: on phones that showed holes. `content-visibility` and not
 * `display: none` or an unmount, which cost a layout during the entrance and tell
 * the view's resize observers; the clip is for browsers without it.
 */
const hideFadedView = (event: AnimationEvent<HTMLDivElement>) => {
  const view = event.currentTarget;
  if (event.target !== view || !EXIT_FADES.includes(event.animationName))
    return;
  view.style.contentVisibility = 'hidden';
  view.style.clipPath = 'inset(100%)';
  view.style.animation = 'none';
};

const joinClasses = (...classes: string[]) => classes.filter(Boolean).join(' ');

/**
 * The body under a tab's persistent header, for in-tab drill-downs
 * (Logbook <-> PhaseDetailScreen and Activity <-> Hubs).
 *
 * A switch takes two steps, so the tap never waits for the new view to mount:
 * 1. The header changes and the old view starts leaving, and that is drawn.
 * 2. The new view mounts in one go and its cards cascade in. The old view keeps
 *    its DOM node, so its exit carries on (CSS, on the compositor).
 *
 * Do not slice step 2 (`useDeferredValue`, transitions): it landed ~200ms later
 * on a slow CPU, which left a blank gap.
 *
 * The page opens a detail from the top and returns to where the list was. It
 * jumps there; `ScrollJumpContext` rolls the header, the tab's bar (the element
 * before this one) and this container along, so it looks like a scroll. For that
 * switch `data-drill-rolls` takes the cards' own rise away and keeps the old view
 * solid until the new one covers it (index.css). The scroll is read
 * before the new view mounts: this tab alone sets the page's height, so a shorter
 * view makes the browser pull the scroll up at once.
 *
 * A leaving view is not `inert`: that restyles everything in it, which froze the
 * tap for ~100ms on a phone. `.tab-drill-exit-*` puts a layer over it instead. For
 * the same reason the entrance is styled through `data-drill-card` (index.css).
 *
 * `flow-root` keeps a detail's negative margin (`.tab-drill-detail`) on that
 * view, so the leaving list does not move with it.
 */
export const TabDrillContainer = ({
  isDetail,
  viewKey,
  className = '',
  children,
}: TabDrillContainerProps) => {
  const [transition, setTransition] = useState<DrillTransition>(() => ({
    nextId: 2,
    active: {
      id: 1,
      viewKey,
      isDetail,
      direction: 'none',
      isCrossing: false,
      children,
    },
    exiting: null,
    settled: true,
    scrolledFrom: 0,
  }));
  const { active, exiting, settled, scrolledFrom } = transition;
  const containerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  const exitingRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef<number | null>(null);
  const scrollPageTo = useContext(ScrollJumpContext);

  const [paintedKey, setPaintedKey] = useState(viewKey);

  const isSwitching = active.viewKey !== viewKey;
  const direction: DrillDirection = isDetail
    ? 'forward'
    : active.isDetail
      ? 'back'
      : 'none';
  const shouldAnimateExit =
    direction !== 'none' && getMotionMode() !== MOTION_MODES.OFF;
  const isCrossing = active.isDetail !== isDetail;
  const isLeaving = isSwitching && shouldAnimateExit && paintedKey !== viewKey;

  if (isSwitching && !isLeaving) {
    setTransition({
      nextId: transition.nextId + 1,
      active: {
        id: transition.nextId,
        viewKey,
        isDetail,
        direction,
        isCrossing,
        children,
      },
      exiting: shouldAnimateExit
        ? {
            ...active,
            // Settled views must not replay their entrance on the way out.
            direction: settled ? 'none' : active.direction,
            exitDirection: direction,
            isExitCrossing: isCrossing,
          }
        : null,
      settled: direction === 'none',
      scrolledFrom: window.scrollY,
    });
  } else if (!isSwitching && active.children !== children) {
    setTransition((prev) => ({
      ...prev,
      active: { ...prev.active, isDetail, children },
    }));
  }

  useEffect(() => {
    if (paintedKey === viewKey) return undefined;
    // A task queued from a frame callback runs after that frame is drawn.
    let task = 0;
    const frame = window.requestAnimationFrame(() => {
      task = window.setTimeout(() => setPaintedKey(viewKey), 0);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(task);
    };
  }, [paintedKey, viewKey]);

  // Known before the page moves, so the exit does not change its mind half-way.
  useLayoutEffect(() => {
    if (!isLeaving) return;
    // The view is hidden from assistive tech now, so it must not keep the focus.
    const focused = document.activeElement;
    if (
      focused instanceof HTMLElement &&
      activeRef.current?.contains(focused)
    ) {
      focused.blur();
    }
    const scrolledTo = isDetail ? 0 : (listScrollRef.current ?? window.scrollY);
    containerRef.current?.parentElement?.toggleAttribute(
      'data-drill-rolls',
      scrolledTo !== window.scrollY && !prefersReducedMotion()
    );
  }, [isDetail, isLeaving, viewKey]);

  const activeId = active.id;
  const activeDirection = active.direction;

  // The cards the entrance plays on. Before the effect below, which measures.
  useLayoutEffect(() => {
    const cards = activeRef.current?.firstElementChild?.children ?? [];
    for (const card of cards) card.setAttribute('data-drill-card', '');
  }, [activeId]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || activeDirection === 'none') return;

    // Drilled from another tab: the scroll position belongs to that screen.
    const { left, width } = container.getBoundingClientRect();
    const center = left + width / 2;
    if (center < 0 || center > window.innerWidth) {
      listScrollRef.current = null;
      return;
    }

    const from = scrolledFrom;
    let to = 0;
    if (activeDirection === 'forward') {
      listScrollRef.current ??= from;
    } else {
      to = listScrollRef.current ?? from;
      listScrollRef.current = null;
    }
    if (to === from) return;

    const gap = scrollPageTo(
      to,
      { bar: container.previousElementSibling, body: container },
      from
    );
    // Hold the leaving view where it was on screen.
    if (exitingRef.current) {
      exitingRef.current.style.top = `${gap}px`;
    }
  }, [activeId, activeDirection, scrollPageTo, scrolledFrom]);

  useEffect(() => {
    if (settled) return undefined;
    // One clean-up after everything has landed. It also drops the entrance
    // class, so a card added or moved later does not play it.
    const timer = window.setTimeout(() => {
      setTransition((prev) =>
        prev.active.id === activeId
          ? { ...prev, exiting: null, settled: true }
          : prev
      );
    }, DRILL_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [activeId, settled]);

  return (
    <div ref={containerRef} className="relative flow-root">
      {exiting && (
        <div
          key={exiting.id}
          ref={exitingRef}
          aria-hidden="true"
          data-drill-exiting="true"
          onAnimationEnd={hideFadedView}
          className={joinClasses(
            'absolute inset-x-0 top-0 z-0',
            // Left part-way in, its cards finish arriving under the fade.
            ENTER_CLASSES[exiting.direction],
            EXIT_CLASSES[exiting.exitDirection],
            exiting.isExitCrossing ? 'tab-drill-crossing' : '',
            exiting.isDetail ? 'tab-drill-detail' : ''
          )}
        >
          {exiting.children}
        </div>
      )}
      <div
        key={active.id}
        ref={activeRef}
        aria-hidden={isLeaving || undefined}
        data-drill-direction={active.direction}
        className={joinClasses(
          'relative z-[1]',
          settled ? '' : ENTER_CLASSES[active.direction],
          isLeaving ? EXIT_CLASSES[direction] : '',
          (isLeaving ? isCrossing : !settled && active.isCrossing)
            ? 'tab-drill-crossing'
            : '',
          active.isDetail ? 'tab-drill-detail' : '',
          className
        )}
      >
        {isLeaving ? active.children : children}
      </div>
    </div>
  );
};
