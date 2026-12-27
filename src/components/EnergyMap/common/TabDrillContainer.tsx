import React, { useEffect, useState } from 'react';
import { MOTION_MODES } from '../../../constants/appearance/motion';
import { getMotionMode } from '../../../utils/visuals/motionPreference';
import type { ReactNode } from 'react';

type DrillDirection = 'none' | 'forward' | 'back';

interface DrillView {
  id: number;
  viewKey: string;
  isDetail: boolean;
  direction: DrillDirection;
  children: ReactNode;
}

interface DrillTransition {
  nextId: number;
  active: DrillView;
  exiting: (DrillView & { exitDirection: DrillDirection }) | null;
}

interface TabDrillContainerProps {
  isDetail: boolean;
  viewKey: string;
  className?: string;
  children: ReactNode;
}

const DRILL_EXIT_FALLBACK_MS = 170;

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
}: TabDrillContainerProps) => {
  const [transition, setTransition] = useState<DrillTransition>(() => ({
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
