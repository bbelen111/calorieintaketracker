import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode';
import type { ReactNode } from 'react';
import type { TransitionEvent } from 'react';

interface CollapsibleSectionProps {
  expanded: boolean;
  children: ReactNode;
  className?: string;
}

const COLLAPSE_DURATION_MS = 220;
const COLLAPSE_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
const HEIGHT_TRANSITION = `height ${COLLAPSE_DURATION_MS}ms ${COLLAPSE_EASING}`;

/**
 * Flicker-free collapsible drawer for mobile WebViews (iOS WKWebView & Android
 * Chromium WebView).
 *
 * Animates ONLY explicit measured `height` (`0px` <-> `scrollHeight`) inside an
 * `overflow: hidden` clip — no `grid-template-rows` fractional-track bugs, no
 * nested `opacity` GPU layer spawn/destroy mid-resize, and no `layoutId` FLIP
 * conflict when an accordion swaps from one open row to another.
 *
 * Uses the Web Animations API when available so sibling rows closing and
 * opening in the same commit share one `DocumentTimeline` start timestamp
 * without forcing synchronous `offsetHeight` reflows mid-commit; falls back to
 * a CSS `height` transition where WAAPI is unavailable (e.g. jsdom).
 */
export const CollapsibleSection = ({
  expanded,
  children,
  className = '',
}: CollapsibleSectionProps) => {
  const reduceMotion = useReducedMotionPreference();
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const animationRef = useRef<Animation | null>(null);
  const isFirstRenderRef = useRef(true);
  const expandedRef = useRef(expanded);

  useEffect(
    () => () => {
      if (animationRef.current) {
        animationRef.current.cancel();
        animationRef.current = null;
      }
    },
    []
  );

  useLayoutEffect(() => {
    expandedRef.current = expanded;
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) {
      return;
    }

    // Initial mount: land directly in resting state with no animation.
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      outer.style.transition = '';
      if (expanded) {
        outer.style.height = 'auto';
        outer.style.overflow = '';
        outer.style.visibility = '';
      } else {
        outer.style.height = '0px';
        outer.style.overflow = 'hidden';
        outer.style.visibility = 'hidden';
      }
      return;
    }

    // Capture the live rendered height BEFORE cancelling any in-flight
    // animation so mid-flight interruptions resume smoothly from where they are.
    const currentHeight = outer.getBoundingClientRect().height;
    if (animationRef.current) {
      animationRef.current.cancel();
      animationRef.current = null;
    }

    if (reduceMotion) {
      outer.style.transition = '';
      if (expanded) {
        outer.style.height = 'auto';
        outer.style.overflow = '';
        outer.style.visibility = '';
      } else {
        outer.style.height = '0px';
        outer.style.overflow = 'hidden';
        outer.style.visibility = 'hidden';
      }
      return;
    }

    const supportsWaapi = typeof outer.animate === 'function';

    if (expanded) {
      outer.style.visibility = '';
      outer.style.overflow = 'hidden';
      const targetHeight =
        inner.getBoundingClientRect().height || inner.scrollHeight;

      if (Math.abs(targetHeight - currentHeight) < 0.5) {
        outer.style.transition = '';
        outer.style.height = 'auto';
        outer.style.overflow = '';
        return;
      }

      if (supportsWaapi) {
        outer.style.transition = '';
        outer.style.height = `${targetHeight}px`;
        const animation = outer.animate(
          [{ height: `${currentHeight}px` }, { height: `${targetHeight}px` }],
          { duration: COLLAPSE_DURATION_MS, easing: COLLAPSE_EASING }
        );
        animationRef.current = animation;
        animation.onfinish = () => {
          if (animationRef.current !== animation) {
            return;
          }
          animationRef.current = null;
          outer.style.height = 'auto';
          outer.style.overflow = '';
        };
      } else {
        outer.style.transition = 'none';
        outer.style.height = `${currentHeight}px`;
        // Commit start height before engaging transition.
        void outer.offsetHeight;
        outer.style.transition = HEIGHT_TRANSITION;
        outer.style.height = `${targetHeight}px`;
      }
    } else {
      if (currentHeight < 0.5) {
        outer.style.transition = '';
        outer.style.height = '0px';
        outer.style.overflow = 'hidden';
        outer.style.visibility = 'hidden';
        return;
      }

      if (supportsWaapi) {
        outer.style.transition = '';
        outer.style.overflow = 'hidden';
        outer.style.height = '0px';
        const animation = outer.animate(
          [{ height: `${currentHeight}px` }, { height: '0px' }],
          { duration: COLLAPSE_DURATION_MS, easing: COLLAPSE_EASING }
        );
        animationRef.current = animation;
        animation.onfinish = () => {
          if (animationRef.current !== animation) {
            return;
          }
          animationRef.current = null;
          outer.style.height = '0px';
          outer.style.overflow = 'hidden';
          outer.style.visibility = 'hidden';
        };
      } else {
        outer.style.transition = 'none';
        outer.style.overflow = 'hidden';
        outer.style.height = `${currentHeight}px`;
        // Commit start height before engaging transition.
        void outer.offsetHeight;
        outer.style.transition = HEIGHT_TRANSITION;
        outer.style.height = '0px';
      }
    }
  }, [expanded, reduceMotion]);

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== outerRef.current || event.propertyName !== 'height') {
      return;
    }
    const outer = outerRef.current!;
    outer.style.transition = '';
    if (expandedRef.current) {
      outer.style.height = 'auto';
      outer.style.overflow = '';
    } else {
      outer.style.height = '0px';
      outer.style.overflow = 'hidden';
      outer.style.visibility = 'hidden';
    }
  };

  return (
    <div
      ref={outerRef}
      aria-hidden={!expanded}
      onTransitionEnd={handleTransitionEnd}
      className={className}
    >
      <div ref={innerRef} className="flow-root">
        {children}
      </div>
    </div>
  );
};
