import { createContext, useCallback, useRef } from 'react';
import {
  CAROUSEL_SETTLE_MS,
  SLIDE_SETTLE_EASING,
} from '../utils/visuals/carouselLoop.ts';
import {
  isMotionOff,
  prefersReducedMotion,
} from '../utils/visuals/motionPreference.ts';
import { BACKDROP_STYLE_ATTRIBUTE } from '../constants/appearance/backdrop.ts';

/**
 * Scroll the page to `top` in one step, with the jump covered. `from` is where the
 * page was, for a caller whose new content is so short that the browser has
 * already pulled the scroll up.
 */
export type CoverScrollJump = (
  top: number,
  tabBar?: Element | null,
  from?: number
) => void;

// The gradient spans the whole page, so it shifts when only the height changes.
const isBackdropPageSized = () =>
  document.documentElement.getAttribute(BACKDROP_STYLE_ATTRIBUTE) ===
  'gradient';

export const jumpPageTo = (top: number) =>
  window.scrollTo({ top, behavior: 'instant' });

/** For the drill-downs, which sit deep inside the memoized screens. */
export const ScrollJumpContext = createContext<CoverScrollJump>(jumpPageTo);

// How far something travels while it fades in or out of the page's top.
const FADE_TRAVEL_PX = 24;
// Leaves with the old view (`.tab-drill-exit-*` in index.css).
const LEAVE_MS = 180;
const PEEK_FADE_MS = 180;

/**
 * Hides the page's instant jumps: to the top when the carousel changes screens or
 * a drill-down opens, and back to the list's place on Back.
 *
 * The screens animate their own content. This covers what stays on the page: the
 * app header, the tab's own bar, the backdrop (a veil shows it as it was before
 * the jump and fades out) and, for a drill-down, the edge peeks. Each bar glides
 * from where it was, or fades if it comes from or goes out of view. A jump in the
 * middle of another picks the bars up from where they are showing.
 *
 * Only opacity and transform are animated, so it all runs on the compositor.
 */
export const useScrollJumpCover = () => {
  const headerRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const runningRef = useRef(new Map<Element, Animation>());

  const coverScrollJump = useCallback<CoverScrollJump>((top, tabBar, prev) => {
    const header = headerRef.current;
    const veil = veilRef.current;
    const oldBackdrop = veil?.firstElementChild;
    if (
      isMotionOff() ||
      !header ||
      !veil?.parentElement ||
      !(oldBackdrop instanceof HTMLElement) ||
      typeof header.animate !== 'function'
    ) {
      jumpPageTo(top);
      return;
    }

    const scrolledNow = window.scrollY;
    const from = prev ?? scrolledNow;
    if (from === top && !isBackdropPageSized()) return;

    const running = runningRef.current;
    // Never shorter than what was on screen.
    const pageHeight = Math.max(
      veil.parentElement.offsetHeight,
      from + window.innerHeight
    );
    const bars = (tabBar ? [header, tabBar] : [header]).map((element) => ({
      element,
      shownTop: element.getBoundingClientRect().top + scrolledNow - from,
      shownOpacity: running.has(element)
        ? Number(getComputedStyle(element).opacity)
        : 1,
    }));

    running.forEach((animation) => animation.cancel());
    running.clear();
    jumpPageTo(top);
    // The browser may stop short of `top` on a shorter page.
    const to = window.scrollY;

    const isReduced = prefersReducedMotion();
    const plans = bars.map(({ element, shownTop, shownOpacity }) => {
      const rect = element.getBoundingClientRect();
      const offset = shownTop - rect.top;
      const wasVisible = shownTop + rect.height > 0 && shownOpacity > 0;
      return {
        element,
        offset,
        shownOpacity,
        wasVisible,
        isVisible: rect.bottom > 0,
      };
    });
    const slide = tabBar?.closest('.carousel-slide');
    const peeks = Array.from(slide?.parentElement?.children ?? []).filter(
      (element) => {
        if (element === slide) return false;
        const { left, right } = element.getBoundingClientRect();
        return right > 0 && left < window.innerWidth;
      }
    );

    // Everything is measured: only writes from here on.
    plans.forEach(
      ({ element, offset, shownOpacity, wasVisible, isVisible }) => {
        if (!wasVisible && !isVisible) return;
        if (isVisible && offset === 0 && shownOpacity === 1) return;

        const travel = isReduced ? 0 : FADE_TRAVEL_PX;
        let frames: Keyframe[];
        if (!wasVisible) {
          frames = [
            { opacity: 0, transform: `translateY(${-travel}px)` },
            { opacity: 1, transform: 'translateY(0px)' },
          ];
        } else if (!isVisible) {
          frames = [
            { opacity: shownOpacity, transform: `translateY(${offset}px)` },
            { opacity: 0, transform: `translateY(${offset - travel}px)` },
          ];
        } else if (isReduced) {
          frames = [{ opacity: 0 }, { opacity: 1 }];
        } else {
          frames = [
            { opacity: shownOpacity, transform: `translateY(${offset}px)` },
            { opacity: 1, transform: 'translateY(0px)' },
          ];
        }

        const animation = element.animate(frames, {
          duration: isVisible ? CAROUSEL_SETTLE_MS : LEAVE_MS,
          easing: isVisible ? SLIDE_SETTLE_EASING : 'ease-out',
        });
        animation.onfinish = () => running.delete(element);
        running.set(element, animation);
      }
    );

    peeks.forEach((element) => {
      element.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: PEEK_FADE_MS,
        easing: 'ease-out',
      });
    });

    veil.style.top = `${to}px`;
    veil.style.visibility = 'visible';
    oldBackdrop.style.height = `${pageHeight}px`;
    oldBackdrop.style.transform = `translateY(${-from}px)`;
    const veilFade = veil.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: CAROUSEL_SETTLE_MS,
      easing: SLIDE_SETTLE_EASING,
    });
    veilFade.onfinish = () => {
      running.delete(veil);
      veil.style.visibility = 'hidden';
      // Left lower down, it could hold a shorter page open.
      veil.style.top = '0px';
    };
    running.set(veil, veilFade);
  }, []);

  return { headerRef, veilRef, coverScrollJump };
};
