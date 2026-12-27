import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CAROUSEL_SETTLE_MS,
  SCREEN_DRAG_DURATION_ANIMATED,
  SCREEN_DRAG_DURATION_INSTANT,
  SCREEN_EDGE_PEEK_PX,
  SLIDE_FADE_LEFT_VAR,
  SLIDE_FADE_RIGHT_VAR,
  SLIDE_SETTLE_TRANSITION_SET,
  alignPositionToReference,
  applyEdgeResistance,
  buildSlideTransform,
  clampPosition,
  isSlideTeleport,
  normalizePosition,
  removeEdgeResistance,
  resolveCarouselStride,
  resolveSettlePositionAt,
  resolveSettleTarget,
  resolveShortestScreenDelta,
  resolveSlideFadeStrengths,
  resolveSlideOffsets,
} from '../utils/visuals/carouselLoop.ts';
import { publishCarouselDragVars } from '../utils/visuals/carouselDragVars.ts';
import type {
  MouseEvent as ReactMouseEvent,
  RefObject,
  TouchEvent as ReactTouchEvent,
} from 'react';
import type { ScreenKey } from '../constants/navigation/screens.ts';

interface SwipeOptions {
  loop?: boolean;
  /** The screens in slide order. */
  screenKeys?: readonly ScreenKey[];
}

interface MoveOptions {
  animate?: boolean;
  publish?: boolean;
}

interface Gesture {
  startX: number | null;
  startY: number | null;
  isActive: boolean;
  hasDirection: boolean;
  interruptedSettle: boolean;
  lockedAxis: 'x' | 'y' | null;
}

interface Settle {
  startPosition: number;
  targetPosition: number;
  startedAt: number;
}

// Re-exported for callers that key off the peek geometry (hard sync point with
// `.carousel-slide` in index.css); the canonical definition lives in
// utils/visuals/carouselLoop.ts.
export { SCREEN_EDGE_PEEK_PX };

const BASE_SWIPE_THRESHOLD = 130;
const SWIPE_DIRECTION_LOCK_THRESHOLD = 8;
const AXIS_DOMINANCE_RATIO = 1.15;
const MIN_SWIPE_DIRECTION_PX = 6;

// A settle is landed (normalized) shortly after its CSS transition should have
// finished; `transitionend` is the fast path when the browser reports it.
const SETTLE_FINALIZE_BUFFER_MS = 40;
// A foreign or stale `transitionend` must never land an animation early.
const SETTLE_FINALIZE_EARLY_TOLERANCE_MS = 40;

const measureElementWidth = (element: HTMLElement | null): number => {
  const width = element?.clientWidth;
  return Number.isFinite(width) && width > 0 ? width : 0;
};

// Edge-fade strengths are quantized before they are written: the ramp is 20px
// wide, so 1/50 steps move it by 0.4px — visually continuous while keeping the
// mask invalidation off the hot path for slides that are not moving.
const FADE_QUANTIZATION_STEPS = 50;

const quantizeFade = (value: number): number =>
  Math.round(value * FADE_QUANTIZATION_STEPS) / FADE_QUANTIZATION_STEPS;

const createIdleGesture = (): Gesture => ({
  startX: null,
  startY: null,
  isActive: false,
  hasDirection: false,
  interruptedSettle: false,
  lockedAxis: null,
});

// The 5-screen swipe carousel is direct-manipulation navigation: its slides
// track the finger live, so collapsing the release/tab settle to 0ms makes
// switching screens snap abruptly. Like spinners in index.css, the carousel
// settle stays animated across `full`, `reduced`, and `off` motion modes.

/**
 * Clone-free carousel for the five app screens, looping by default.
 *
 * Every screen is rendered exactly once and positioned by its own transform (see
 * utils/visuals/carouselLoop.ts). While looping the offsets wrap, so the carousel
 * loops in both directions without duplicated slides, ghost cells or
 * normalization timers; the position is a single continuous, unbounded value and
 * normalizing it after a wrap is invisible because the transforms are periodic.
 * With `loop: false` the track has two ends and a drag past one meets resistance.
 *
 * `screenKeys` names the screens in slide order. When that order changes, the
 * screen in view stays in view at its new slot.
 *
 * All motion (drag frames and settles) is written imperatively to the slide
 * elements — never through React style props. Drag frames are px `translate3d`
 * writes throttled with rAF; settles are a CSS transition
 * (`SLIDE_SETTLE_TRANSITION`) written onto the slides so they run on the
 * compositor thread. A JS/rAF settle is exposed to every main-thread stall
 * (React renders, `:root` custom-property style recalc, paint), which is plainly
 * visible on a 120Hz panel.
 *
 * Every write pairs its `transition` with its `transform`, so no code path can
 * strand a `transition: none` — that stranded transition (left behind by a
 * gesture that never advanced `isSwiping`, e.g. a vertical scroll) was what made
 * the next programmatic navigation snap instead of slide.
 */
export const useSwipeableScreens = (
  totalScreens: number,
  viewportRef: RefObject<HTMLElement>,
  initialScreen = 0,
  { loop = true, screenKeys }: SwipeOptions = {}
) => {
  const screenCount = Math.max(Math.floor(Number(totalScreens)) || 0, 1);
  const clampedInitialScreen = Math.max(
    0,
    Math.min(Math.round(Number(initialScreen) || 0), screenCount - 1)
  );

  const [currentScreen, setCurrentScreen] = useState(clampedInitialScreen);
  // Optimistic display screen: flips the moment a settle's *target* is known
  // (swipe release, tab tap) instead of when the settle normalizes ~350ms later,
  // so the header stat line and the tab icon colours respond immediately. The
  // `currentScreen` state above stays the committed screen (rest position and
  // hardware-back semantics).
  const [visibleScreen, setVisibleScreen] = useState(clampedInitialScreen);
  const [isSwiping, setIsSwiping] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(1);

  // A new screen order (or a loop toggle) is settled during render, so the chrome
  // never shows a frame with the old index against the new order. The slides are
  // rewritten by the layout effect below.
  const layoutKey = `${loop}:${screenKeys?.join(',') ?? ''}`;
  const [layout, setLayout] = useState(() => ({ key: layoutKey, screenKeys }));
  if (layout.key !== layoutKey) {
    const heldKey = layout.screenKeys?.[visibleScreen];
    const movedTo =
      heldKey === undefined ? -1 : (screenKeys?.indexOf(heldKey) ?? -1);
    const nextScreen = movedTo >= 0 ? movedTo : visibleScreen;
    setLayout({ key: layoutKey, screenKeys });
    setCurrentScreen(nextScreen);
    setVisibleScreen(nextScreen);
    setIsSwiping(false);
  }

  const resizeFrameIdRef = useRef<number | null>(null);
  const swipeFrameIdRef = useRef<number | null>(null);
  const settleTimerIdRef = useRef<number | null>(null);
  const settleTokenRef = useRef(0);
  const settleStateRef = useRef<Settle | null>(null);
  const slideElementsRef = useRef<(HTMLElement | null)[]>([]);
  const slideOffsetsRef = useRef<number[]>([]);
  const slideFadeRef = useRef<({ left: number; right: number } | null)[]>([]);
  const positionRef = useRef(clampedInitialScreen + 1);
  const pendingPositionRef = useRef(clampedInitialScreen + 1);
  const dragStartPositionRef = useRef(clampedInitialScreen + 1);
  const restPositionRef = useRef(clampedInitialScreen + 1);
  // Cached viewport width, used **only** by the drag/settle math (converting
  // finger px into slide units and the swipe threshold). Slide transforms never
  // read it — they are percentage-based and self-correct on any resize. Only a
  // real measurement is ever cached, so a not-yet-laid-out viewport cannot
  // poison the stride the way a `1px` fallback did (which froze every slide
  // within a couple of px and looked like a dead carousel).
  const viewportWidthRef = useRef(0);

  // Returns 0 (never a guess) when the viewport is not measurable yet.
  const resolveViewportWidth = useCallback(() => {
    const cached = viewportWidthRef.current;
    if (cached > 0) {
      return cached;
    }

    const measured = measureElementWidth(viewportRef.current);
    if (measured > 0) {
      viewportWidthRef.current = measured;
    }
    return measured;
  }, [viewportRef]);
  const gestureRef = useRef(createIdleGesture());
  const appliedLayoutRef = useRef(layoutKey);

  const publishProgress = useCallback(
    (position: number, { animate = false }: MoveOptions = {}) => {
      // The published value is the *1-based* carousel position, unclamped while
      // looping. The tab-bar pill and the header dot are then ring affordances
      // (three copies each, see RING_COPY_OFFSETS), so a loop-seam crossing must be
      // free to glide one copy off the end of the track while the next enters from
      // the other end. Clamping there (and swapping at normalize) is what made a
      // wrap jump. Without the loop they stay pinned to the end during an
      // overscroll.
      //
      // The variables are written onto the drag-linked chrome elements themselves
      // (registered sinks), NOT `:root`: a `:root` custom-property write invalidates
      // style for the whole document on every drag frame, so that was an O(all
      // mounted DOM) recalc per frame. The shell also owns the affordances'
      // transition duration so they follow the finger (0s), glide in lockstep with
      // the slides on a settle, or jump instantly when a wrap normalizes — the ring
      // copies land on byte-identical positions there, so that swap must not
      // animate.
      const finite = Number.isFinite(position) ? position : 1;
      const value = loop ? finite : clampPosition(finite, screenCount);
      publishCarouselDragVars(
        value,
        animate ? SCREEN_DRAG_DURATION_ANIMATED : SCREEN_DRAG_DURATION_INSTANT
      );
    },
    [loop, screenCount]
  );

  const writeSlideTransforms = useCallback(
    (position: number, { animate = false }: MoveOptions = {}) => {
      const offsets = resolveSlideOffsets(position, screenCount, { loop });
      const transition = animate ? SLIDE_SETTLE_TRANSITION_SET : 'none';
      const isCarouselMoving =
        animate ||
        gestureRef.current.hasDirection ||
        gestureRef.current.interruptedSettle;

      for (let index = 0; index < screenCount; index += 1) {
        const element = slideElementsRef.current[index];
        if (!element) {
          continue;
        }

        const offset = offsets[index];
        // Only a looping track teleports: without the loop, a long tab jump is a
        // real slide across the screens in between.
        const teleport =
          loop &&
          isSlideTeleport(slideOffsetsRef.current[index], offset, screenCount);

        // `transition` and `transform` are always written together, in one task,
        // on every path (mount, drag frame, settle, normalize, resize). That
        // keeps the browser's "after-change style" authoritative: an animated
        // write animates, an instant write lands immediately, and no path can
        // strand a `transition: none` (which used to make the next tab tap
        // snap). A slide that is teleporting to the other side of the ring is
        // written without a transition so it can never sweep across the screen.
        //
        // Promote slides onto GPU layers ONLY while the carousel is actively
        // moving (dragging or settling) and release `will-change` at rest: a
        // permanent `will-change: transform` on tall slides forces mobile
        // WebViews to reallocate/re-rasterize full-screen GPU backing tiles on
        // every frame of in-screen height animations (accordions, presets).
        element.style.willChange = isCarouselMoving ? 'transform' : '';
        element.style.transition = teleport ? 'none' : transition;
        element.style.transform = buildSlideTransform(offset, index);

        // Edge alpha ramp. The mask geometry is permanent in CSS and only its
        // *strength* moves, so the ramp retracts with the slide instead of being
        // toggled as a class — toggling is what made the peek fades pop. The
        // strengths are quantized and only written when they actually change, so
        // a still slide costs nothing per frame.
        const strengths = resolveSlideFadeStrengths(offset);
        const left = quantizeFade(strengths.left);
        const right = quantizeFade(strengths.right);
        const previous = slideFadeRef.current[index];

        if (!previous || previous.left !== left || previous.right !== right) {
          element.style.setProperty(SLIDE_FADE_LEFT_VAR, String(left));
          element.style.setProperty(SLIDE_FADE_RIGHT_VAR, String(right));
          slideFadeRef.current[index] = { left, right };
        }

        // Drop full-height alpha masks at rest on both the active slide (alpha
        // is 1.0 everywhere) and completely off-screen slides (`|offset| > 1.5`,
        // clipped out of view) so mobile WebViews never hold or re-rasterize
        // unnecessary mask textures during in-screen height animations.
        // Restored before any drag or settle starts (`isCarouselMoving === true`).
        const shouldHideIdleMask =
          !isCarouselMoving &&
          ((left === 0 && right === 0) || Math.abs(offset) > 1.5);
        if (shouldHideIdleMask) {
          element.dataset.maskIdle = 'true';
        } else {
          delete element.dataset.maskIdle;
        }

        slideOffsetsRef.current[index] = offset;
      }
    },
    [loop, screenCount]
  );

  const commitPosition = useCallback(
    (
      position: number,
      { publish = true, animate = false }: MoveOptions = {}
    ) => {
      positionRef.current = position;
      writeSlideTransforms(position, { animate });

      if (publish) {
        publishProgress(position, { animate });
      }
    },
    [publishProgress, writeSlideTransforms]
  );

  const slideRefCallbacks = useMemo(
    () =>
      Array.from(
        { length: screenCount },
        (_, index) => (node: HTMLElement | null) => {
          slideElementsRef.current[index] = node;
          slideFadeRef.current[index] = null;
          if (!node) {
            return;
          }

          // Refs commit before paint, so this first write (instant, no transition)
          // prevents a flash of the un-shifted flex layout on mount. It needs no
          // viewport measurement: the percentage transform is stride-agnostic.
          const offsets = resolveSlideOffsets(
            positionRef.current,
            screenCount,
            {
              loop,
            }
          );
          const strengths = resolveSlideFadeStrengths(offsets[index]);
          const left = quantizeFade(strengths.left);
          const right = quantizeFade(strengths.right);
          node.style.willChange = '';
          node.style.transition = 'none';
          node.style.transform = buildSlideTransform(offsets[index], index);
          node.style.setProperty(SLIDE_FADE_LEFT_VAR, String(left));
          node.style.setProperty(SLIDE_FADE_RIGHT_VAR, String(right));
          if ((left === 0 && right === 0) || Math.abs(offsets[index]) > 1.5) {
            node.dataset.maskIdle = 'true';
          } else {
            delete node.dataset.maskIdle;
          }
          slideOffsetsRef.current[index] = offsets[index];
          slideFadeRef.current[index] = { left, right };
        }
      ),
    [loop, screenCount]
  );

  const getSlideProps = useCallback(
    (index: number) => ({ ref: slideRefCallbacks[index] }),
    [slideRefCallbacks]
  );

  const cancelSettleAnimation = useCallback(() => {
    // Token bump invalidates any pending timer / transitionend fast path.
    settleTokenRef.current += 1;

    if (settleTimerIdRef.current != null) {
      window.clearTimeout(settleTimerIdRef.current);
      settleTimerIdRef.current = null;
    }
    settleStateRef.current = null;
  }, []);

  // Wrapped normalization rewrites byte-identical transforms, so applying it at
  // the end of a wrap settle is invisible on screen — it only re-syncs the React
  // screen state (fade masks, tab pill, header dots, hardware-back logic).
  const applyNormalizedPosition = useCallback(
    (position: number) => {
      const normalized = normalizePosition(position, screenCount, { loop });
      // Byte-identical transforms (the loop is periodic) written without a
      // transition, and the affordances are published instantly too, so a seam
      // crossing swaps the tab pill / header dot onto the wrapped tab instead of
      // animating backwards across every tab.
      commitPosition(normalized.position, { animate: false, publish: false });
      publishProgress(normalized.position, { animate: false });
      setCurrentScreen((previousScreen) =>
        previousScreen === normalized.screenIndex
          ? previousScreen
          : normalized.screenIndex
      );
      return normalized.screenIndex;
    },
    [commitPosition, loop, publishProgress, screenCount]
  );

  // Lands the in-flight settle: normalize the position (transforms are periodic,
  // so this writes byte-identical values) and let the affordances swap if the
  // settle crossed the loop seam. Token-guarded, so a stale timer or a
  // `transitionend` from an older animation can never land a newer one.
  const finalizeSettle = useCallback(
    (token: number) => {
      if (token !== settleTokenRef.current) {
        return;
      }

      const state = settleStateRef.current;
      settleStateRef.current = null;

      if (settleTimerIdRef.current != null) {
        window.clearTimeout(settleTimerIdRef.current);
        settleTimerIdRef.current = null;
      }

      if (!state) {
        return;
      }

      applyNormalizedPosition(state.targetPosition);
    },
    [applyNormalizedPosition]
  );

  // Settle used by both swipe releases and programmatic navigation. It is a
  // single CSS transition write per slide — the browser animates on the
  // compositor thread, so React renders, style recalc and paint can no longer
  // stutter it (the regression a 120Hz panel exposed). No rAF loop runs here.
  const settleTo = useCallback(
    (targetPosition: number) => {
      cancelSettleAnimation();

      const startPosition = positionRef.current;
      const target = Number.isFinite(targetPosition)
        ? targetPosition
        : startPosition;

      if (
        !Number.isFinite(startPosition) ||
        Math.abs(target - startPosition) < 0.0005
      ) {
        applyNormalizedPosition(target);
        return false;
      }

      const token = settleTokenRef.current;

      settleStateRef.current = {
        startPosition,
        targetPosition: target,
        startedAt: window.performance.now(),
      };

      commitPosition(target, { animate: true });

      settleTimerIdRef.current = window.setTimeout(() => {
        settleTimerIdRef.current = null;
        finalizeSettle(token);
      }, CAROUSEL_SETTLE_MS + SETTLE_FINALIZE_BUFFER_MS);

      return true;
    },
    [
      applyNormalizedPosition,
      cancelSettleAnimation,
      commitPosition,
      finalizeSettle,
    ]
  );

  const cancelPendingDragFrame = useCallback(() => {
    if (swipeFrameIdRef.current != null) {
      window.cancelAnimationFrame(swipeFrameIdRef.current);
      swipeFrameIdRef.current = null;
    }
  }, []);

  const queueDragPosition = useCallback(
    (nextPosition: number) => {
      pendingPositionRef.current = nextPosition;

      if (swipeFrameIdRef.current != null) {
        return;
      }

      swipeFrameIdRef.current = window.requestAnimationFrame(() => {
        swipeFrameIdRef.current = null;
        commitPosition(pendingPositionRef.current);
      });
    },
    [commitPosition]
  );

  const getLatestPosition = useCallback(
    () =>
      swipeFrameIdRef.current != null
        ? pendingPositionRef.current
        : positionRef.current,
    []
  );

  // Live position part-way through a settle. The CSS transition and this helper
  // share one duration and curve, so the value is exactly what is on screen — an
  // interrupted settle hands its position to the finger (or a tab tap) with no
  // DOM measurement and no per-frame loop.
  const resolveInterruptedPosition = useCallback(() => {
    const state = settleStateRef.current;
    if (!state) {
      return positionRef.current;
    }

    return resolveSettlePositionAt({
      fromPosition: state.startPosition,
      toPosition: state.targetPosition,
      startedAt: state.startedAt,
      now: window.performance.now(),
      durationMs: CAROUSEL_SETTLE_MS,
    });
  }, []);

  // Rewrite the track after a re-order or loop toggle: the screen in view lands
  // on its new slot with no animation.
  useLayoutEffect(() => {
    if (appliedLayoutRef.current === layoutKey) {
      return;
    }
    appliedLayoutRef.current = layoutKey;

    cancelPendingDragFrame();
    cancelSettleAnimation();
    gestureRef.current = createIdleGesture();

    const position = currentScreen + 1;
    restPositionRef.current = position;
    dragStartPositionRef.current = position;
    pendingPositionRef.current = position;
    commitPosition(position, { animate: false });
  }, [
    cancelPendingDragFrame,
    cancelSettleAnimation,
    commitPosition,
    currentScreen,
    layoutKey,
  ]);

  // Keep the swipe-affordance custom property in sync after screen changes,
  // hydration and resizes. Only the custom property is published here — slide
  // transforms stay imperative-only so this can never fight a drag frame.
  useEffect(() => {
    // Resync the affordances after hydration / screen changes / resizes — but
    // never while a drag or a settle owns the position, or the pill would be
    // re-targeted mid-animation (which made the nav bar look mushy).
    if (gestureRef.current.hasDirection || settleStateRef.current) {
      return;
    }

    publishProgress(positionRef.current, { animate: false });
  }, [publishProgress, currentScreen, viewportWidth]);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return undefined;

    const syncViewportWidth = () => {
      const measured = measureElementWidth(element);
      if (measured === 0) {
        // Not laid out yet: learn nothing rather than caching a bogus width.
        return;
      }

      const changed = measured !== viewportWidthRef.current;
      viewportWidthRef.current = measured;
      setViewportWidth((previousWidth) =>
        previousWidth === measured ? previousWidth : measured
      );

      if (!changed) {
        return;
      }

      // Slide transforms are percentage-based, so a resize needs no transform
      // rewrite; only the drag-linked affordances are re-synced, and only when
      // nothing else owns the position.
      if (!gestureRef.current.hasDirection && !settleStateRef.current) {
        publishProgress(positionRef.current, { animate: false });
      }
    };

    syncViewportWidth();

    const queueSyncViewportWidth = () => {
      if (resizeFrameIdRef.current != null) {
        return;
      }

      resizeFrameIdRef.current = window.requestAnimationFrame(() => {
        resizeFrameIdRef.current = null;
        syncViewportWidth();
      });
    };

    const observer = new ResizeObserver((entries) => {
      // Ignore vertical-only resizes (e.g. accordions or cards growing/shrinking)
      // so in-screen height animations don't schedule per-frame rAF width reads.
      const inlineSize = entries?.[0]?.contentBoxSize?.[0]?.inlineSize;
      if (
        Number.isFinite(inlineSize) &&
        inlineSize > 0 &&
        Math.round(inlineSize) === viewportWidthRef.current
      ) {
        return;
      }
      queueSyncViewportWidth();
    });
    observer.observe(element);

    return () => {
      observer.disconnect();
      if (resizeFrameIdRef.current != null) {
        window.cancelAnimationFrame(resizeFrameIdRef.current);
        resizeFrameIdRef.current = null;
      }
    };
  }, [publishProgress, viewportRef]);

  // Fast path out of a settle: every animated slide shares one duration and start
  // frame, so the first transform `transitionend` means the animation is done.
  // The timer remains the fallback.
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) {
      return undefined;
    }

    const handleTransitionEnd = (event: TransitionEvent) => {
      if (event.propertyName !== 'transform') return;
      if (!slideElementsRef.current.includes(event.target)) return;

      const state = settleStateRef.current;
      if (!state) return;

      const elapsed = window.performance.now() - state.startedAt;
      if (elapsed < CAROUSEL_SETTLE_MS - SETTLE_FINALIZE_EARLY_TOLERANCE_MS) {
        return;
      }

      finalizeSettle(settleTokenRef.current);
    };

    element.addEventListener('transitionend', handleTransitionEnd);
    return () =>
      element.removeEventListener('transitionend', handleTransitionEnd);
  }, [finalizeSettle, viewportRef]);

  useEffect(
    () => () => {
      cancelPendingDragFrame();
      cancelSettleAnimation();
    },
    [cancelPendingDragFrame, cancelSettleAnimation]
  );

  const beginSwipe = useCallback(
    (clientX: number, clientY: number) => {
      // Take over any in-flight settle from the position it is actually showing
      // (derived from the settle's own clock, so no DOM measurement), then freeze
      // it with an instant write. When the carousel is already resting quietly,
      // skip rewriting all five slide styles on plain button taps so in-screen
      // interactions (e.g. accordions) don't invalidate GPU layers or blur bars.
      const wasSettling = settleStateRef.current != null;
      const livePosition = resolveInterruptedPosition();
      cancelPendingDragFrame();
      cancelSettleAnimation();

      const width = resolveViewportWidth();
      if (width > 0 && width !== viewportWidth) {
        setViewportWidth(width);
      }

      gestureRef.current = {
        startX: clientX,
        startY: clientY,
        isActive: true,
        hasDirection: false,
        interruptedSettle: wasSettling,
        lockedAxis: null,
      };

      if (wasSettling) {
        commitPosition(livePosition, { animate: false });
      }
      // Drag math runs on the finger's own track, before any end resistance.
      dragStartPositionRef.current = loop
        ? livePosition
        : removeEdgeResistance(livePosition, screenCount);
      // Keep the rest position in the live position's period (an interrupted
      // wrap settle can sit at e.g. 6.2 -> rest 6, not 1) so the release
      // animation always travels the short way.
      restPositionRef.current = alignPositionToReference(
        normalizePosition(livePosition, screenCount, { loop }).position,
        livePosition,
        screenCount,
        { loop }
      );
      pendingPositionRef.current = livePosition;
      setIsSwiping(false);
    },
    [
      cancelPendingDragFrame,
      cancelSettleAnimation,
      commitPosition,
      loop,
      resolveInterruptedPosition,
      resolveViewportWidth,
      screenCount,
      viewportWidth,
    ]
  );

  const updateSwipePosition = useCallback(
    (clientX: number, clientY: number) => {
      const gesture = gestureRef.current;
      if (!gesture.isActive || gesture.startX === null) return;

      const deltaX = clientX - gesture.startX;
      const startY = gesture.startY ?? clientY;
      const deltaY = clientY - startY;
      const absDeltaX = Math.abs(deltaX);
      const absDeltaY = Math.abs(deltaY);

      if (!gesture.lockedAxis) {
        if (
          absDeltaX < SWIPE_DIRECTION_LOCK_THRESHOLD &&
          absDeltaY < SWIPE_DIRECTION_LOCK_THRESHOLD
        ) {
          return;
        }

        if (absDeltaY > absDeltaX * AXIS_DOMINANCE_RATIO) {
          gesture.lockedAxis = 'y';
        } else if (absDeltaX > absDeltaY * AXIS_DOMINANCE_RATIO) {
          gesture.lockedAxis = 'x';
        } else {
          return;
        }
      }

      if (gesture.lockedAxis === 'y') {
        // Vertical scrolling wins: abandon the gesture and glide the carousel
        // back to its rest screen if this touch interrupted an in-flight settle.
        const needsSettle = gesture.interruptedSettle;
        gesture.isActive = false;
        gesture.hasDirection = false;
        gesture.interruptedSettle = false;
        gesture.startX = null;
        gesture.startY = null;
        setIsSwiping(false);
        cancelPendingDragFrame();
        if (needsSettle) {
          settleTo(restPositionRef.current);
        }
        return;
      }

      if (!gesture.hasDirection) {
        if (absDeltaX > MIN_SWIPE_DIRECTION_PX) {
          gesture.hasDirection = true;
          setIsSwiping(true);
        } else {
          return;
        }
      }

      // The viewport must be measurable before finger px can be converted into
      // slide units. A bogus stride here is what made the carousel look dead, so
      // an unmeasurable viewport skips the frame instead of moving wildly.
      const width = resolveViewportWidth();
      if (width === 0) {
        return;
      }

      const stride = resolveCarouselStride(width);
      const dragged = dragStartPositionRef.current - deltaX / stride;
      queueDragPosition(
        loop ? dragged : applyEdgeResistance(dragged, screenCount)
      );
    },
    [
      cancelPendingDragFrame,
      loop,
      queueDragPosition,
      resolveViewportWidth,
      screenCount,
      settleTo,
    ]
  );

  const finishSwipe = useCallback(() => {
    const gesture = gestureRef.current;
    if (gesture.startX === null) {
      return;
    }

    const hadDirection = gesture.hasDirection;
    const interruptedSettle = gesture.interruptedSettle;
    gesture.isActive = false;
    gesture.hasDirection = false;
    gesture.interruptedSettle = false;
    gesture.lockedAxis = null;
    gesture.startX = null;
    gesture.startY = null;
    setIsSwiping(false);

    // Plain tap while already at rest: nothing dragged and no settle was
    // interrupted, so leave slide transforms and drag-linked chrome untouched.
    if (!hadDirection && !interruptedSettle) {
      cancelPendingDragFrame();
      return;
    }

    // Decide the target screen, then settle from the live dragged position —
    // accepted swipes glide on, rejected swipes glide back, and drags of a full
    // slide or more land where the finger left them. The pending drag frame is
    // dropped after reading its value so it cannot overwrite the settle.
    const width = resolveViewportWidth();
    if (width === 0) {
      // No measurable viewport: treat the release as a rejected swipe.
      cancelPendingDragFrame();
      settleTo(restPositionRef.current);
      return;
    }

    const stride = resolveCarouselStride(width);
    const thresholdPx = Math.min(width * 0.25, BASE_SWIPE_THRESHOLD);
    const { targetPosition, screenIndex } = resolveSettleTarget({
      position: hadDirection ? getLatestPosition() : restPositionRef.current,
      restPosition: restPositionRef.current,
      thresholdSlides: Math.min(thresholdPx / stride, 0.5),
      totalScreens: screenCount,
      loop,
    });

    // The chrome (header stat line, tab icon colours) presents the destination
    // the instant the release commits it, rather than waiting ~350ms for the
    // settle to normalize.
    setVisibleScreen(screenIndex);

    cancelPendingDragFrame();
    settleTo(targetPosition);
  }, [
    cancelPendingDragFrame,
    getLatestPosition,
    loop,
    resolveViewportWidth,
    screenCount,
    settleTo,
  ]);

  const handleTouchStart = useCallback(
    (event: ReactTouchEvent) => {
      if (event.touches.length === 0) return;
      const touch = event.touches[0];
      beginSwipe(touch.clientX, touch.clientY);
    },
    [beginSwipe]
  );

  const handleTouchMove = useCallback(
    (event: ReactTouchEvent) => {
      if (event.touches.length === 0) return;
      const touch = event.touches[0];
      updateSwipePosition(touch.clientX, touch.clientY);

      // Lock vertical page scrolling once horizontal swipe intent is confirmed.
      // This creates symmetrical axis behavior with the existing vertical-first
      // cancellation logic.
      if (gestureRef.current.lockedAxis === 'x' && event.cancelable) {
        event.preventDefault();
      }
    },
    [updateSwipePosition]
  );

  const handleTouchEnd = useCallback(() => {
    finishSwipe();
  }, [finishSwipe]);

  const handleMouseDown = useCallback(
    (event: ReactMouseEvent) => {
      if (event.button !== 0) return;
      beginSwipe(event.clientX, event.clientY);
    },
    [beginSwipe]
  );

  const handleMouseMove = useCallback(
    (event: ReactMouseEvent) => {
      if (!gestureRef.current.isActive && !gestureRef.current.hasDirection) {
        return;
      }
      updateSwipePosition(event.clientX, event.clientY);
    },
    [updateSwipePosition]
  );

  const handleMouseUp = useCallback(() => {
    finishSwipe();
  }, [finishSwipe]);

  const handleMouseLeave = useCallback(() => {
    finishSwipe();
  }, [finishSwipe]);

  const goToScreen = useCallback(
    (index: number) => {
      const targetScreen = Math.max(
        0,
        Math.min(Math.round(Number(index) || 0), screenCount - 1)
      );
      // Plan from the position the user is actually looking at: a settle already
      // in flight is interrupted at its live (clock-derived) position.
      const livePosition = resolveInterruptedPosition();
      const rest = normalizePosition(livePosition, screenCount, { loop });
      const delta = resolveShortestScreenDelta(
        rest.screenIndex,
        targetScreen,
        screenCount,
        { loop }
      );
      // Same period as the live position so the tick always animates the short
      // way (a tab tap during a wrap settle must not spin the whole track).
      const restInPeriod = alignPositionToReference(
        rest.position,
        livePosition,
        screenCount,
        { loop }
      );

      cancelPendingDragFrame();
      cancelSettleAnimation();
      gestureRef.current = createIdleGesture();
      setIsSwiping(false);
      // Freeze the running animation on the frame it is showing before replanning.
      commitPosition(livePosition, { animate: false });

      // The chrome presents the destination immediately; the slides and the ring
      // affordances glide there over the settle, and the icon colour /
      // mask fades share that clock.
      setVisibleScreen(targetScreen);

      if (delta === 0) {
        settleTo(restInPeriod);
        return;
      }

      settleTo(restInPeriod + delta);
    },
    [
      cancelPendingDragFrame,
      cancelSettleAnimation,
      commitPosition,
      loop,
      resolveInterruptedPosition,
      screenCount,
      settleTo,
    ]
  );

  const handlers = {
    onTouchStart: handleTouchStart,
    onTouchMove: handleTouchMove,
    onTouchEnd: handleTouchEnd,
    onTouchCancel: handleTouchEnd,
    onMouseDown: handleMouseDown,
    onMouseMove: handleMouseMove,
    onMouseUp: handleMouseUp,
    onMouseLeave: handleMouseLeave,
  };

  return {
    currentScreen,
    visibleScreen,
    isSwiping,
    goToScreen,
    getSlideProps,
    handlers,
  };
};
