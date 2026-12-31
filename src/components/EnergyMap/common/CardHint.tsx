import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight } from 'lucide-react';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode.ts';
import type { ReactNode } from 'react';
import type { Easing } from 'framer-motion';

interface CardHintFooterProps {
  show: boolean;
  hintKey: string;
  className?: string;
  children: ReactNode;
}

interface CardHintAnchorProps {
  show: boolean;
  hintKey: string;
  size?: number;
  gap?: number;
  className?: string;
  iconClassName?: string;
}

const HINT_EASE: Easing = [0.32, 0.72, 0, 1];
const HINT_COLLAPSE_MS = 240;
// The tap that retires a hint also opens something (200ms entrance). Collapsing
// lays the page out on every frame, so it waits until that entrance is over.
const HINT_SWAP_DELAY_MS = 260;
// Hard unmount ceiling: even if a browser stalls the exit animation, the
// footer leaves the DOM shortly after its collapse would have finished.
const HINT_EXIT_FALLBACK_MS = HINT_SWAP_DELAY_MS + HINT_COLLAPSE_MS + 60;

/**
 * One-time card hint footer.
 *
 * Renders the hint row while `show` is true. On the card's first activation
 * `show` flips to false and, once whatever it opened has finished its entrance,
 * the row collapses smoothly (height + opacity) and unmounts. Keep the row's top spacing as padding on the inner element
 * so collapsing the wrapper leaves no leftover gap. Reduced / off motion
 * swaps instantly. The exit is driven by local state + a fallback timer
 * (not AnimatePresence) so a stalled animation can never strand the footer
 * next to its relocated chevron. `initial={false}` keeps already-seen cards
 * from animating on mount.
 */
export const CardHintFooter = ({
  show,
  hintKey,
  className = '',
  children,
}: CardHintFooterProps) => {
  const reduceMotion = useReducedMotionPreference();
  const marker = hintKey ? { 'data-card-hint-footer': hintKey } : {};
  const [collapseState, setCollapseState] = useState(() => ({
    prevShow: show,
    isExiting: false,
  }));

  const shouldAnimate = !reduceMotion;
  if (collapseState.prevShow !== show) {
    setCollapseState({
      prevShow: show,
      isExiting: collapseState.prevShow && !show && shouldAnimate,
    });
  }

  const isExiting = collapseState.isExiting && !show;
  const shouldRender = show || isExiting;

  useEffect(() => {
    if (!isExiting) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setCollapseState((current) =>
        current.isExiting ? { ...current, isExiting: false } : current
      );
    }, HINT_EXIT_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [isExiting]);

  if (!shouldRender) {
    return null;
  }

  if (!shouldAnimate) {
    return (
      <div {...marker} className="overflow-hidden">
        <div className={className}>{children}</div>
      </div>
    );
  }

  return (
    <motion.div
      {...marker}
      initial={false}
      animate={
        isExiting ? { height: 0, opacity: 0 } : { height: 'auto', opacity: 1 }
      }
      transition={{
        height: {
          delay: isExiting ? HINT_SWAP_DELAY_MS / 1000 : 0,
          duration: HINT_COLLAPSE_MS / 1000,
          ease: HINT_EASE,
        },
        opacity: {
          delay: isExiting ? HINT_SWAP_DELAY_MS / 1000 : 0,
          duration: 0.18,
          ease: 'easeOut',
        },
      }}
      onAnimationComplete={() => {
        if (isExiting) {
          setCollapseState((current) =>
            current.isExiting ? { ...current, isExiting: false } : current
          );
        }
      }}
      className="overflow-hidden"
    >
      <div className={className}>{children}</div>
    </motion.div>
  );
};

/**
 * The relocated chevron that appears beside a card's title or headline once
 * the footer hint has been dismissed. It eases its frame in alongside a
 * fade so right-aligned values settle instead of snapping sideways; only the
 * tiny frame width changes (no viewport measurement, no layoutId FLIP).
 * Hidden completely while the hint is still pending.
 */
export const CardHintAnchor = ({
  show,
  hintKey,
  size = 16,
  gap = 4,
  className = '',
  iconClassName = 'text-muted',
}: CardHintAnchorProps) => {
  const reduceMotion = useReducedMotionPreference();
  const marker = hintKey ? { 'data-card-hint-anchor': hintKey } : {};

  if (reduceMotion) {
    if (!show) return null;
    return (
      <span
        {...marker}
        aria-hidden="true"
        style={{ width: size, marginLeft: gap }}
        className={`inline-flex shrink-0 items-center justify-center ${className}`}
      >
        <ChevronRight
          size={size}
          aria-hidden="true"
          className={iconClassName}
        />
      </span>
    );
  }

  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.span
          key="card-hint-anchor"
          {...marker}
          aria-hidden="true"
          initial={{ opacity: 0, width: 0, marginLeft: 0 }}
          animate={{ opacity: 1, width: size, marginLeft: gap }}
          exit={{ opacity: 0, width: 0, marginLeft: 0 }}
          transition={{
            delay: show ? HINT_SWAP_DELAY_MS / 1000 : 0,
            duration: 0.2,
            ease: HINT_EASE,
          }}
          style={{ overflow: 'hidden' }}
          className={`inline-flex shrink-0 items-center justify-center ${className}`}
        >
          <ChevronRight
            size={size}
            aria-hidden="true"
            className={iconClassName}
          />
        </motion.span>
      ) : null}
    </AnimatePresence>
  );
};
