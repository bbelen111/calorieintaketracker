/**
 * Pure presentation helpers for grouping, sorting, and formatting
 * calorie-target options across CalorieMapModal and inline target cues.
 */

import { formatCompactStepCount } from './steps.ts';
import type { CalorieTargetOption } from '../../hooks/useCalorieTargetAndBreakdown.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';
import type { EatingTargetMode } from './steps.ts';

type OptionInput = Partial<CalorieTargetOption> | null | undefined;

export const isPrimaryStepOption = (option: OptionInput): boolean => {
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

export const isLiveStepOption = (option: OptionInput): boolean =>
  option?.badgeTone === 'live' ||
  option?.type === 'live_steps' ||
  option?.key === 'live_steps';

export const getOptionBadge = (option: OptionInput): string | null => {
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

export const sortWithPinnedFirst = <Option extends OptionInput>(
  items: Option[] | null | undefined,
  pinnedIds: string[]
): Option[] => {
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

export const groupCalorieTargetOptions = <Option extends OptionInput>(
  options: Option[] | null = [],
  pinnedIds: string[] | null = []
) => {
  const safeOptions = Array.isArray(options) ? options : [];
  const pinned = Array.isArray(pinnedIds) ? pinnedIds : [];
  const tracked: Option[] = [];
  const quick: Option[] = [];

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

export const formatStepsLabel = (
  value: string | number | null | undefined
): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return `${value.toLocaleString()} steps`;
  return `${value} steps`;
};

export const formatTdeeLabel = (
  tdee: number | null | undefined,
  difference: number | null | undefined,
  energy: UnitFormatter['energy']
): string => {
  const total = energy.value(Number(tdee) || 0);

  if (Math.round(Number(difference) || 0) === 0) {
    return `TDEE: ${total}`;
  }

  const change = energy.value(difference, { signed: true });
  return `TDEE: ${total} (${change} ${energy.shortUnit})`;
};

export interface ActiveTargetCue {
  mode: EatingTargetMode;
  shortText: string;
  tone: 'live' | 'planned' | 'estimate';
  isLiveDot: boolean;
  isAutoBumped: boolean;
  isEstimated: boolean;
  homeSubtitle: string;
}

export const describeActiveTargetCue = ({
  mode,
  steps,
  plannedSteps = null,
  shortLabel,
  sourceLabel = null,
}: {
  mode: EatingTargetMode;
  steps: number | null;
  plannedSteps?: number | null;
  shortLabel: string;
  sourceLabel?: string | null;
}): ActiveTargetCue => {
  const safeSteps =
    steps != null && Number.isFinite(steps) && steps >= 0
      ? Math.round(steps)
      : null;
  const formattedSteps = safeSteps != null ? safeSteps.toLocaleString() : '';
  const compactSteps =
    safeSteps != null && safeSteps > 0 ? formatCompactStepCount(safeSteps) : '';
  const resolvedShort = shortLabel || compactSteps || sourceLabel || '';

  if (mode === 'live') {
    return {
      mode: 'live',
      shortText: 'Live steps',
      tone: 'live',
      isLiveDot: true,
      isAutoBumped: false,
      isEstimated: false,
      homeSubtitle: formattedSteps
        ? `at ${formattedSteps} live steps`
        : 'at live steps',
    };
  }

  if (mode === 'auto_bumped') {
    const planLabel =
      shortLabel ||
      (plannedSteps != null ? formatCompactStepCount(plannedSteps) : '');
    return {
      mode: 'auto_bumped',
      shortText: compactSteps ? `↑ Live ${compactSteps}` : '↑ Live steps',
      tone: 'live',
      isLiveDot: false,
      isAutoBumped: true,
      isEstimated: false,
      homeSubtitle: formattedSteps
        ? planLabel
          ? `${formattedSteps} live steps · above ${planLabel} plan`
          : `${formattedSteps} live steps`
        : 'above planned steps',
    };
  }

  if (mode === 'est_fallback') {
    return {
      mode: 'est_fallback',
      shortText: resolvedShort ? `Est. · ${resolvedShort}` : 'Est.',
      tone: 'estimate',
      isLiveDot: false,
      isAutoBumped: false,
      isEstimated: true,
      homeSubtitle: formattedSteps
        ? `est. at ${formattedSteps} steps`
        : 'estimated target',
    };
  }

  return {
    mode: 'planned',
    shortText: resolvedShort ? `Planned · ${resolvedShort}` : 'Planned',
    tone: 'planned',
    isLiveDot: false,
    isAutoBumped: false,
    isEstimated: false,
    homeSubtitle: formattedSteps
      ? `planned for ${formattedSteps} steps`
      : 'planned target',
  };
};

export interface TargetSwitchConfirmationCopy {
  targetName: string;
  title: string;
  comparisonText: string;
  deltaText: string | null;
  impactMessage: string;
}

export const describeTargetSwitchConfirmation = ({
  option,
  currentTargetCalories = null,
  healthSyncConnected = null,
  energy,
}: {
  option: Pick<
    CalorieTargetOption,
    'type' | 'steps' | 'windowKey' | 'targetCalories'
  >;
  currentTargetCalories?: number | null;
  healthSyncConnected?: boolean | null;
  energy: UnitFormatter['energy'];
}): TargetSwitchConfirmationCopy => {
  const targetName =
    option.type === 'live_steps'
      ? 'Live Steps'
      : option.type === 'step_goal'
        ? 'Daily Step Goal'
        : option.type === 'average_steps'
          ? option.windowKey
            ? `${option.windowKey} avg`
            : 'Average Steps'
          : `${option.steps ?? ''} steps`.trim();

  const nextVal = Math.round(Number(option.targetCalories) || 0);
  const hasCurrent =
    currentTargetCalories != null &&
    Number.isFinite(Number(currentTargetCalories));
  const prevVal = hasCurrent ? Math.round(Number(currentTargetCalories)) : 0;
  const delta = hasCurrent ? nextVal - prevVal : 0;

  const comparisonText = hasCurrent
    ? `${energy.value(prevVal)} → ${energy.value(nextVal)} ${energy.unit}`
    : energy.format(nextVal);
  const deltaText =
    hasCurrent && delta !== 0 ? energy.value(delta, { signed: true }) : null;

  let impactMessage: string;
  if (healthSyncConnected === false) {
    impactMessage =
      "Updates today's calorie and macro targets on Home and Tracker. With Health sync offline, this also estimates today's TDEE and Daily Ledger (Est.). Past days aren't affected.";
  } else if (option.type === 'live_steps') {
    impactMessage =
      "Updates today's calorie and macro targets to follow your actual synced steps in real time, matching your Daily Ledger. Past days aren't affected.";
  } else {
    const planRef =
      option.type === 'step_range' && option.steps
        ? String(option.steps)
        : 'your plan';
    impactMessage = `Updates today's calorie and macro targets on Home and Tracker. Actual TDEE and Daily Ledger stay on live steps, and your target auto-bumps if live steps pass ${planRef}. Past days aren't affected.`;
  }

  return {
    targetName,
    title: `Switch to ${targetName}?`,
    comparisonText,
    deltaText,
    impactMessage,
  };
};
