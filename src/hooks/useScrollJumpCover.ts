import { createContext, useCallback, useMemo, useRef } from 'react';
import {
  CAROUSEL_SETTLE_MS,
  SLIDE_HORIZONTAL_INSET_PX,
  SLIDE_SETTLE_EASING,
} from '../utils/visuals/carouselLoop.ts';
import {
  isMotionOff,
  prefersReducedMotion,
} from '../utils/visuals/motionPreference.ts';
import { BACKDROP_STYLE_ATTRIBUTE } from '../constants/appearance/backdrop.ts';

interface JumpingTab {
  /** The tab's own header card. */
  bar?: Element | null;
  /** What is under it: the view that leaves and the one that arrives. */
  body?: Element | null;
}

/**
 * Scroll the page to `top` in one step, with the jump covered. `from` is where the
 * page was, for a caller whose new content is so short that the browser has
 * already pulled the scroll up. Returns how far (px) `body` is, as the roll starts,
 * from where the leaving view was: it has to make up for that itself.
 */
export type CoverScrollJump = (
  top: number,
  tab?: JumpingTab,
  from?: number
) => number;

// The gradient spans the whole page, so it shifts when only the height changes.
const isBackdropPageSized = () =>
  document.documentElement.getAttribute(BACKDROP_STYLE_ATTRIBUTE) ===
  'gradient';

export const jumpPageTo = (top: number) =>
  window.scrollTo({ top, behavior: 'instant' });

const jumpUncovered: CoverScrollJump = (top, _tab, from = window.scrollY) => {
  jumpPageTo(top);
  return window.scrollY - from;
};

/** For the drill-downs, which sit deep inside the memoized screens. */
export const ScrollJumpContext = createContext<CoverScrollJump>(jumpUncovered);

/**
 * Carries what the five screens share, the app header and the backdrop, through a
 * change from a scrolled screen to one that opens at its top. Everything follows
 * the carousel's position, so it moves with the finger and turns back with it.
 */
export interface ScreenChangeCover {
  /** The screen being left is scrolled by `scrolledBy`; the page has not moved. */
  start: (scrolledBy: number) => void;
  /** Another screen was chosen: jumps the page to its top. */
  jumpToTop: () => void;
  /**
   * How far the carousel is from the screen being left, from -1 (the screen
   * before it) to 1 (the screen after it). `animate` settles there in step with
   * the slides.
   */
  follow: (travel: number, animate: boolean) => void;
  /** The carousel has landed. */
  finish: () => void;
}

interface ScreenChange {
  scrolledBy: number;
  /** The header is scrolled out of view, so it comes in with the next screen. */
  isHeaderAway: boolean;
  hasJumped: boolean;
  travel: number;
}

// `side` is where the next screen comes from: -1 (left) or 1 (right).
const headerTransformAt = (
  { isHeaderAway, scrolledBy }: ScreenChange,
  travel: number,
  side: number
) => {
  const progress = Math.abs(travel);
  if (!isHeaderAway) return `translateY(${progress * scrolledBy}px)`;
  // One viewport width away, so none of it shows in the edge peek at rest.
  const away = side * (1 - progress);
  return `translateX(calc(${away * 100}% + ${away * SLIDE_HORIZONTAL_INSET_PX}px))`;
};

// The veil shows the backdrop the page itself does not: the one at the top until
// the page jumps there, and the old one from then on. Both blends are the same
// picture, so the jump does not show. A page-sized backdrop is only known once the
// page has its new height, so it waits for the jump.
const veilOpacityAt = ({ hasJumped }: ScreenChange, travel: number) => {
  const progress = Math.abs(travel);
  if (hasJumped) return 1 - progress;
  return isBackdropPageSized() ? 0 : progress;
};

/** Shows, at page offset `top`, the backdrop of a page scrolled by `shown`. */
const placeVeil = (
  veil: HTMLElement,
  top: number,
  shown: number,
  pageHeight?: number
) => {
  veil.style.top = `${top}px`;
  veil.style.visibility = 'visible';
  const backdrop = veil.firstElementChild;
  if (!(backdrop instanceof HTMLElement)) return;
  backdrop.style.transform = `translateY(${-shown}px)`;
  if (pageHeight !== undefined) {
    backdrop.style.height = `${pageHeight}px`;
  }
};

// Hard sync point with `--drill-roll` in index.css.
const ROLL_MS = 450;
const ROLL_EASING = 'cubic-bezier(0.3, 0.2, 0.1, 1)';
// A longer jump rolls only its last stretch, so it never turns into a blur.
const MAX_ROLL_PX = 480;
const REDUCED_FADE_MS = 180;

const limitRoll = (offset: number) =>
  Math.min(Math.max(offset, -MAX_ROLL_PX), MAX_ROLL_PX);

/**
 * Hides the page's instant jumps: to the top when the carousel changes screens or
 * a drill-down opens, and back to the list's place on Back. The screens animate
 * their own content; this covers what stays on the page.
 *
 * `coverScrollJump` is for a drill-down. The header, the tab's bar and the body
 * under it roll to the new position as one sheet, like a real scroll, and the
 * backdrop blends over (a veil shows the old one and fades out). Keep them on one
 * curve: anything that moves or fades on its own gives the jump away. A jump in the
 * middle of another picks everything up from where it is showing.
 *
 * `screenChangeCover` is for the carousel. A header that is out of view rides in
 * above the next screen, one that is still partly in view glides down, and the
 * backdrop blends over, all by the carousel's position. Like the slides, it moves
 * in every motion mode.
 *
 * Only opacity and transform are animated, so it all runs on the compositor.
 */
export const useScrollJumpCover = () => {
  const headerRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const runningRef = useRef(new Map<Element, Animation>());
  const changeRef = useRef<ScreenChange | null>(null);

  const cancelRunning = useCallback(() => {
    runningRef.current.forEach((animation) => animation.cancel());
    runningRef.current.clear();
  }, []);

  const finishScreenChange = useCallback(() => {
    if (!changeRef.current) return;
    changeRef.current = null;
    cancelRunning();

    const header = headerRef.current;
    if (header) {
      header.style.transform = '';
      header.style.translate = '';
      header.style.willChange = '';
    }
    const veil = veilRef.current;
    if (veil) {
      veil.style.visibility = 'hidden';
      veil.style.opacity = '';
      veil.style.willChange = '';
      veil.style.top = '0px';
    }
  }, [cancelRunning]);

  const coverScrollJump = useCallback<CoverScrollJump>(
    (top, tab, prev) => {
      const header = headerRef.current;
      const veil = veilRef.current;
      if (
        isMotionOff() ||
        !header ||
        !veil?.parentElement ||
        typeof header.animate !== 'function'
      ) {
        return jumpUncovered(top, tab, prev);
      }

      const scrolledNow = window.scrollY;
      const from = prev ?? scrolledNow;
      if (from === top && !isBackdropPageSized()) return 0;

      finishScreenChange();
      const running = runningRef.current;
      // Never shorter than what was on screen.
      const pageHeight = Math.max(
        veil.parentElement.offsetHeight,
        from + window.innerHeight
      );
      const body = tab?.body;
      const sheet = [header, tab?.bar, body]
        .filter((element) => element instanceof Element)
        .map((element) => ({
          element,
          shownTop: element.getBoundingClientRect().top + scrolledNow - from,
        }));

      cancelRunning();
      jumpPageTo(top);
      // The browser may stop short of `top` on a shorter page.
      const to = window.scrollY;
      const plans = sheet.map(({ element, shownTop }) => {
        const rect = element.getBoundingClientRect();
        return {
          element,
          offset: shownTop - rect.top,
          wasVisible: shownTop + rect.height > 0,
          isVisible: rect.bottom > 0,
        };
      });

      // Everything is measured: only writes from here on.
      const animate = (
        element: Element,
        frames: Keyframe[],
        timing: KeyframeAnimationOptions,
        onfinish?: () => void
      ) => {
        const animation = element.animate(frames, timing);
        animation.onfinish = () => {
          running.delete(element);
          onfinish?.();
        };
        running.set(element, animation);
      };
      const roll = { duration: ROLL_MS, easing: ROLL_EASING };
      const isReduced = prefersReducedMotion();
      let bodyGap = to - from;

      plans.forEach(({ element, offset, wasVisible, isVisible }) => {
        if (offset === 0) return;

        if (isReduced) {
          // The views in the body fade by themselves.
          if (element !== body && isVisible) {
            animate(element, [{ opacity: 0 }, { opacity: 1 }], {
              duration: REDUCED_FADE_MS,
              easing: 'ease-out',
            });
          }
          return;
        }

        const rolled = limitRoll(offset);
        // A bar on its way out starts where it was, and everything else ends where
        // it belongs. That only differs when the roll is shorter than the jump.
        const end =
          element !== body && wasVisible && !isVisible ? offset - rolled : 0;
        if (element === body) bodyGap = offset - rolled;
        animate(
          element,
          [
            { transform: `translateY(${end + rolled}px)` },
            { transform: `translateY(${end}px)` },
          ],
          roll
        );
      });

      placeVeil(veil, to, from, pageHeight);
      animate(veil, [{ opacity: 1 }, { opacity: 0 }], roll, () => {
        veil.style.visibility = 'hidden';
        // Left lower down, it could hold a shorter page open.
        veil.style.top = '0px';
      });
      return bodyGap;
    },
    [cancelRunning, finishScreenChange]
  );

  const followScreenChange = useCallback(
    (travel: number, animate: boolean) => {
      const change = changeRef.current;
      const header = headerRef.current;
      const veil = veilRef.current;
      if (!change || !header || !veil) return;

      const from = change.travel;
      change.travel = travel;
      const side = Math.sign(travel) || Math.sign(from) || 1;
      const fromSide = Math.sign(from) || side;
      const transform = headerTransformAt(change, travel, side);
      const opacity = veilOpacityAt(change, travel);

      cancelRunning();
      header.style.transform = transform;
      veil.style.opacity = String(opacity);
      if (!animate || typeof header.animate !== 'function') return;

      const timing = {
        duration: CAROUSEL_SETTLE_MS,
        easing: SLIDE_SETTLE_EASING,
      };
      const running = runningRef.current;
      running.set(
        header,
        header.animate(
          [
            { transform: headerTransformAt(change, from, fromSide) },
            { transform },
          ],
          timing
        )
      );
      running.set(
        veil,
        veil.animate(
          [{ opacity: veilOpacityAt(change, from) }, { opacity }],
          timing
        )
      );
    },
    [cancelRunning]
  );

  const startScreenChange = useCallback(
    (scrolledBy: number) => {
      const current = changeRef.current;
      if (current?.scrolledBy === scrolledBy && !current.hasJumped) return;

      const header = headerRef.current;
      const veil = veilRef.current;
      if (!header || !veil) return;

      finishScreenChange();
      cancelRunning();
      const isHeaderAway = header.getBoundingClientRect().bottom <= 0;
      const pageHeight = Math.max(
        veil.parentElement?.offsetHeight ?? 0,
        scrolledBy + window.innerHeight
      );
      const change = { scrolledBy, isHeaderAway, hasJumped: false, travel: 0 };
      changeRef.current = change;

      // The page's own offset goes in `translate`, apart from the motion in
      // `transform`, so the jump can swap it without touching the motion.
      header.style.translate = isHeaderAway ? `0 ${scrolledBy}px` : '';
      header.style.willChange = 'transform';
      veil.style.willChange = 'opacity';
      placeVeil(veil, scrolledBy, 0, pageHeight);
      followScreenChange(0, false);
    },
    [cancelRunning, finishScreenChange, followScreenChange]
  );

  const jumpToTop = useCallback(() => {
    const change = changeRef.current;
    const header = headerRef.current;
    const veil = veilRef.current;
    if (!change || !header || !veil) {
      coverScrollJump(0);
      return;
    }
    if (change.hasJumped) return;

    jumpPageTo(0);
    change.hasJumped = true;
    header.style.translate = change.isHeaderAway
      ? ''
      : `0 ${-change.scrolledBy}px`;
    placeVeil(veil, 0, change.scrolledBy);
    followScreenChange(change.travel, false);
  }, [coverScrollJump, followScreenChange]);

  const screenChangeCover = useMemo<ScreenChangeCover>(
    () => ({
      start: startScreenChange,
      jumpToTop,
      follow: followScreenChange,
      finish: finishScreenChange,
    }),
    [finishScreenChange, followScreenChange, jumpToTop, startScreenChange]
  );

  return { headerRef, veilRef, coverScrollJump, screenChangeCover };
};
