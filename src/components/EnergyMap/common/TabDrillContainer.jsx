import React, { useState } from 'react';

/**
 * Directional enter-only transition wrapper for in-tab drill-downs
 * (Logbook <-> PhaseDetailScreen and Activity <-> Steps/Workout/Cardio hubs).
 * Tracks navigation direction during render so entering a detail plays
 * `tab-drill-forward` immediately with zero exit wait, returning plays
 * `tab-drill-back`, and initial mount plays no entrance animation.
 */
export const TabDrillContainer = ({
  isDetail,
  viewKey,
  className = '',
  children,
}) => {
  const [navTrack, setNavTrack] = useState({
    lastKey: viewKey,
    lastIsDetail: isDetail,
    animClass: '',
  });

  if (navTrack.lastKey !== viewKey) {
    const animClass = isDetail
      ? 'tab-drill-forward'
      : navTrack.lastIsDetail
        ? 'tab-drill-back'
        : '';
    setNavTrack({
      lastKey: viewKey,
      lastIsDetail: isDetail,
      animClass,
    });
  }

  const combinedClassName = [navTrack.animClass, className]
    .filter(Boolean)
    .join(' ');
  const direction =
    navTrack.animClass === 'tab-drill-forward'
      ? 'forward'
      : navTrack.animClass === 'tab-drill-back'
        ? 'back'
        : 'none';

  return (
    <div
      key={viewKey}
      data-drill-direction={direction}
      className={combinedClassName || undefined}
    >
      {children}
    </div>
  );
};

/**
 * Enter-only directional wrapper for persistent top-bar action buttons
 * (Order / New Phase <-> Back). Isolates the entrance animation from the
 * child button's own press-feedback transform and skips animation on mount
 * or when staying inside detail mode.
 */
export const TabHeaderAction = ({ isDetail, className = '', children }) => {
  const [navTrack, setNavTrack] = useState({
    lastIsDetail: isDetail,
    animClass: '',
  });

  if (navTrack.lastIsDetail !== isDetail) {
    setNavTrack({
      lastIsDetail: isDetail,
      animClass: isDetail
        ? 'tab-header-action-forward'
        : 'tab-header-action-back',
    });
  }

  if (children == null || children === false) {
    return null;
  }

  const combinedClassName = ['shrink-0', navTrack.animClass, className]
    .filter(Boolean)
    .join(' ');
  const direction =
    navTrack.animClass === 'tab-header-action-forward'
      ? 'forward'
      : navTrack.animClass === 'tab-header-action-back'
        ? 'back'
        : 'none';

  return (
    <div
      key={isDetail ? 'detail' : 'root'}
      data-header-action-direction={direction}
      className={combinedClassName}
    >
      {children}
    </div>
  );
};
