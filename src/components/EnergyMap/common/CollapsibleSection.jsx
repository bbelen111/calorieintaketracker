import React, { useLayoutEffect, useRef } from 'react';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode';

const HEIGHT_TRANSITION = 'height 220ms cubic-bezier(0.32, 0.72, 0, 1)';

/**
 * Flicker-free collapsible drawer for mobile WebViews (iOS WKWebView & Android
 * Chromium WebView).
 *
 * Animates ONLY explicit measured `height` (`0px` <-> `scrollHeight`) inside an
 * `overflow: hidden` clip — no `grid-template-rows` fractional-track bugs, no
 * nested `opacity` GPU layer spawn/destroy mid-resize, and no `layoutId` FLIP
 * conflict when an accordion swaps from one open row to another.
 *
 * Interruptible mid-flight (measures current rendered height before starting a
 * new transition), settles back to `height: auto` when open so dynamic text
 * scaling still flows, and snaps instantly under reduced/off motion.
 */
export const CollapsibleSection = ({ expanded, children, className = '' }) => {
  const reduceMotion = useReducedMotionPreference();
  const outerRef = useRef(null);
  const innerRef = useRef(null);
  const isFirstRenderRef = useRef(true);
  const expandedRef = useRef(expanded);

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

    // Measure current rendered height (handles mid-flight interruptions smoothly).
    const currentHeight = outer.getBoundingClientRect().height;

    if (expanded) {
      outer.style.visibility = '';
      outer.style.overflow = 'hidden';
      const targetHeight = inner.scrollHeight;

      if (Math.abs(targetHeight - currentHeight) < 0.5) {
        outer.style.transition = '';
        outer.style.height = 'auto';
        outer.style.overflow = '';
        return;
      }

      outer.style.transition = 'none';
      outer.style.height = `${currentHeight}px`;
      // Commit start height before engaging transition.
      void outer.offsetHeight;
      outer.style.transition = HEIGHT_TRANSITION;
      outer.style.height = `${targetHeight}px`;
    } else {
      if (currentHeight < 0.5) {
        outer.style.transition = '';
        outer.style.height = '0px';
        outer.style.overflow = 'hidden';
        outer.style.visibility = 'hidden';
        return;
      }

      outer.style.transition = 'none';
      outer.style.overflow = 'hidden';
      outer.style.height = `${currentHeight}px`;
      // Commit start height before engaging transition.
      void outer.offsetHeight;
      outer.style.transition = HEIGHT_TRANSITION;
      outer.style.height = '0px';
    }
  }, [expanded, reduceMotion]);

  const handleTransitionEnd = (event) => {
    if (event.target !== outerRef.current || event.propertyName !== 'height') {
      return;
    }
    const outer = outerRef.current;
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
