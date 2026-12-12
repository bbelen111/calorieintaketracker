/**
 * Pure presentation helpers for grouping, sorting, and formatting
 * calorie-target options across CalorieTargetModal and TrackerCalorieTargetDropdown.
 */

export const isPrimaryStepOption = (option) => {
  const type = option?.type;
  if (
    type === 'live_steps' ||
    type === 'step_goal' ||
    type === 'average_steps'
  ) {
    return true;
  }
  const key = String(option?.key ?? option?.id ?? '').trim();
  return (
    key === 'live_steps' ||
    key === 'step_goal' ||
    key.startsWith('average_steps:')
  );
};

export const isLiveStepOption = (option) =>
  option?.badgeTone === 'live' ||
  option?.type === 'live_steps' ||
  option?.key === 'live_steps';

export const getOptionBadge = (option) => {
  if (option?.badge) {
    return String(option.badge);
  }
  if (option?.windowKey) {
    return String(option.windowKey);
  }
  if (isLiveStepOption(option)) {
    return 'Live';
  }
  return null;
};

export const sortWithPinnedFirst = (items, pinnedIds) => {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }
  return [...items].sort((a, b) => {
    const aId = String(a?.id ?? a?.key ?? '').trim();
    const bId = String(b?.id ?? b?.key ?? '').trim();
    const aIsPinned = pinnedIds.includes(aId);
    const bIsPinned = pinnedIds.includes(bId);

    if (aIsPinned && !bIsPinned) return -1;
    if (!aIsPinned && bIsPinned) return 1;
    return 0;
  });
};

export const groupCalorieTargetOptions = (options = [], pinnedIds = []) => {
  const safeOptions = Array.isArray(options) ? options : [];
  const pinned = Array.isArray(pinnedIds) ? pinnedIds : [];
  const tracked = [];
  const quick = [];

  safeOptions.forEach((option) => {
    if (isPrimaryStepOption(option)) {
      tracked.push(option);
    } else {
      quick.push(option);
    }
  });

  return {
    trackedOptions: sortWithPinnedFirst(tracked, pinned),
    quickEstimateOptions: sortWithPinnedFirst(quick, pinned),
  };
};

export const formatStepsLabel = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return `${value.toLocaleString()} steps`;
  return `${value} steps`;
};

export const formatTdeeLabel = (tdee, difference, energy) => {
  const total = energy.value(Number(tdee) || 0);

  if (Math.round(Number(difference) || 0) === 0) {
    return `TDEE: ${total}`;
  }

  const change = energy.value(difference, { signed: true });
  return `TDEE: ${total} (${change} ${energy.shortUnit})`;
};
