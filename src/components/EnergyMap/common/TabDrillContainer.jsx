import React, { useEffect, useState } from 'react';
import { MOTION_MODES } from '../../../constants/appearance/motion';
import { getMotionMode } from '../../../utils/visuals/motionPreference';

const DRILL_EXIT_FALLBACK_MS = 170;
const HEADER_ACTION_EXIT_FALLBACK_MS = 150;

/**
 * Simultaneous GPU-composited cross-slide/crossfade container for in-tab
 * drill-downs (Logbook <-> PhaseDetailScreen and Activity <-> Hubs).
 * Keeps the outgoing DOM node mounted under its original React key during exit
 * so the viewport never drops to 0 opacity while the incoming view mounts.
 */
export const TabDrillContainer = ({
  isDetail,
  viewKey,
  className = '',
  children,
}) => {
  const [transition, setTransition] = useState(() => ({
    nextId: 2,
    active: {
      id: 1,
      viewKey,
      isDetail,
      direction: 'none',
      children,
    },
    exiting: null,
  }));

  if (transition.active.viewKey !== viewKey) {
    const direction = isDetail
      ? 'forward'
      : transition.active.isDetail
        ? 'back'
        : 'none';
    const shouldCrossfade =
      direction !== 'none' && getMotionMode() !== MOTION_MODES.OFF;
    const nextId = transition.nextId;

    setTransition({
      nextId: nextId + 1,
      active: {
        id: nextId,
        viewKey,
        isDetail,
        direction,
        children,
      },
      exiting: shouldCrossfade
        ? {
            ...transition.active,
            exitDirection: direction,
          }
        : null,
    });
  } else if (transition.active.children !== children) {
    setTransition((prev) => ({
      ...prev,
      active: {
        ...prev.active,
        isDetail,
        children,
      },
    }));
  }

  const exitingId = transition.exiting?.id ?? null;

  useEffect(() => {
    if (exitingId == null) return undefined;
    const timer = window.setTimeout(() => {
      setTransition((prev) =>
        prev.exiting?.id === exitingId ? { ...prev, exiting: null } : prev
      );
    }, DRILL_EXIT_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [exitingId]);

  const enterClass =
    transition.active.direction === 'forward'
      ? 'tab-drill-forward'
      : transition.active.direction === 'back'
        ? 'tab-drill-back'
        : '';

  const exitClass =
    transition.exiting?.exitDirection === 'forward'
      ? 'tab-drill-exit-forward'
      : transition.exiting?.exitDirection === 'back'
        ? 'tab-drill-exit-back'
        : '';

  return (
    <div className="relative">
      {transition.exiting && (
        <div
          key={transition.exiting.id}
          aria-hidden="true"
          inert=""
          data-drill-exiting="true"
          className={[
            'absolute inset-x-0 top-0 z-0 pointer-events-none select-none',
            exitClass,
          ]
            .filter(Boolean)
            .join(' ')}
          onAnimationEnd={(event) => {
            if (event.target !== event.currentTarget) return;
            setTransition((prev) =>
              prev.exiting?.id === transition.exiting?.id
                ? { ...prev, exiting: null }
                : prev
            );
          }}
        >
          {transition.exiting.children}
        </div>
      )}
      <div
        key={transition.active.id}
        data-drill-direction={transition.active.direction}
        className={['relative z-[1]', enterClass, className]
          .filter(Boolean)
          .join(' ')}
      >
        {children}
      </div>
    </div>
  );
};

/**
 * Simultaneous cross-transition wrapper for persistent top-bar action buttons
 * (Order / New Phase <-> Back). Preserves the outgoing button node during exit,
 * isolates entrance/exit transforms from child press feedback, and skips
 * animation on mount or when staying inside detail mode.
 */
export const TabHeaderAction = ({ isDetail, className = '', children }) => {
  const [transition, setTransition] = useState(() => ({
    nextId: 2,
    active: {
      id: 1,
      isDetail,
      direction: 'none',
      children,
    },
    exiting: null,
  }));

  if (transition.active.isDetail !== isDetail) {
    const direction = isDetail ? 'forward' : 'back';
    const hasOutgoingVisual =
      transition.active.children != null &&
      transition.active.children !== false;
    const shouldCrossfade =
      hasOutgoingVisual && getMotionMode() !== MOTION_MODES.OFF;
    const nextId = transition.nextId;

    setTransition({
      nextId: nextId + 1,
      active: {
        id: nextId,
        isDetail,
        direction,
        children,
      },
      exiting: shouldCrossfade
        ? {
            ...transition.active,
            exitDirection: direction,
          }
        : null,
    });
  } else if (transition.active.children !== children) {
    setTransition((prev) => ({
      ...prev,
      active: {
        ...prev.active,
        children,
      },
    }));
  }

  const exitingId = transition.exiting?.id ?? null;

  useEffect(() => {
    if (exitingId == null) return undefined;
    const timer = window.setTimeout(() => {
      setTransition((prev) =>
        prev.exiting?.id === exitingId ? { ...prev, exiting: null } : prev
      );
    }, HEADER_ACTION_EXIT_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [exitingId]);

  const hasActiveChild = children != null && children !== false;
  if (!hasActiveChild && transition.exiting == null) {
    return null;
  }

  const enterClass =
    transition.active.direction === 'forward'
      ? 'tab-header-action-forward'
      : transition.active.direction === 'back'
        ? 'tab-header-action-back'
        : '';

  const exitClass =
    transition.exiting?.exitDirection === 'forward'
      ? 'tab-header-action-exit-forward'
      : transition.exiting?.exitDirection === 'back'
        ? 'tab-header-action-exit-back'
        : '';

  return (
    <div className="relative shrink-0">
      {transition.exiting && (
        <div
          key={transition.exiting.id}
          aria-hidden="true"
          inert=""
          data-header-action-exiting="true"
          className={[
            hasActiveChild ? 'absolute right-0 top-0 z-0' : 'relative z-0',
            'pointer-events-none select-none',
            exitClass,
          ]
            .filter(Boolean)
            .join(' ')}
          onAnimationEnd={(event) => {
            if (event.target !== event.currentTarget) return;
            setTransition((prev) =>
              prev.exiting?.id === transition.exiting?.id
                ? { ...prev, exiting: null }
                : prev
            );
          }}
        >
          {transition.exiting.children}
        </div>
      )}
      {hasActiveChild && (
        <div
          key={transition.active.id}
          data-header-action-direction={transition.active.direction}
          className={['relative z-[1]', enterClass, className]
            .filter(Boolean)
            .join(' ')}
        >
          {children}
        </div>
      )}
    </div>
  );
};
