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
