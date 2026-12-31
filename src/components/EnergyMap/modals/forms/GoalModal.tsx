import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronRight,
  Info,
  Save,
} from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import { SmoothHeight } from '../../common/SmoothHeight.tsx';
import {
  getGoalMeta,
  goals as baseGoals,
} from '../../../../constants/goals/goals.ts';
import { resolveGoalCalorieDelta } from '../../../../utils/calculations/calculations.ts';
import { useMotionMode } from '../../../../hooks/useMotionMode.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { describeGoal } from '../../../../utils/units/goalDescription.ts';
import { entriesOf } from '../../../../utils/data/typedObject.ts';
import type { GoalKey } from '../../../../types/phases.ts';
import type { PickerModalBaseProps } from '../../../../types/ui.ts';

interface GoalModalProps extends PickerModalBaseProps {
  goals?: typeof baseGoals;
  tempSelectedGoal?: string | null;
  currentGoal?: string | null;
  goalDurationDays?: number;
  tdee?: number | null;
  onSelect: (goalKey: GoalKey) => void;
  onSave: () => void;
  onOpenInfo?: (() => void) | null;
  onOpenBreakdown?: (() => void) | null;
}

/** The two goals the "what changes" banner compares. */
interface GoalImpact {
  fromKey: string | null | undefined;
  toKey: string | null | undefined;
}

const GOAL_BORDER_CLASS_BY_BG: Record<string, string> = {
  'bg-accent-purple': 'border-accent-purple',
  'bg-accent-green': 'border-accent-green',
  'bg-accent-blue': 'border-accent-blue',
  'bg-accent-yellow': 'border-accent-yellow',
  'bg-accent-orange': 'border-accent-orange',
};

const GOAL_RING_ACCENT_CLASS_BY_BG: Record<string, string> = {
  'bg-accent-purple': 'text-accent-purple bg-accent-purple/15',
  'bg-accent-green': 'text-accent-green bg-accent-green/15',
  'bg-accent-blue': 'text-accent-blue bg-accent-blue/15',
  'bg-accent-yellow': 'text-accent-yellow bg-accent-yellow/15',
  'bg-accent-orange': 'text-accent-orange bg-accent-orange/15',
};

const REVEAL_TRANSITION =
  'grid-template-rows 260ms cubic-bezier(0.32, 0.72, 0, 1)';

export const GoalModal = ({
  isOpen,
  isClosing,
  goals,
  tempSelectedGoal,
  currentGoal = null,
  goalDurationDays = 0,
  tdee = null,
  onSelect,
  onCancel,
  onSave,
  onOpenInfo = null,
  onOpenBreakdown = null,
}: GoalModalProps) => {
  const resolvedGoals = goals ?? baseGoals;
  const units = useUnits();
  const motionMode = useMotionMode();
  const reduceMotion = motionMode !== 'full';
  const isMotionOff = motionMode === 'off';

  const currentGoalMeta = getGoalMeta(currentGoal, resolvedGoals);
  const hasCurrentGoal = currentGoalMeta !== null;
  const isChanged = Boolean(
    isOpen &&
    hasCurrentGoal &&
    tempSelectedGoal &&
    tempSelectedGoal !== currentGoal
  );

  // Retain the last staged comparison while collapsing so the banner fades out
  // smoothly as the grid track shrinks instead of clearing on frame 0.
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [lastImpact, setLastImpact] = useState<GoalImpact | null>(null);

  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setLastImpact(null);
    }
  }

  if (
    isOpen &&
    isChanged &&
    (lastImpact?.fromKey !== currentGoal ||
      lastImpact?.toKey !== tempSelectedGoal)
  ) {
    setLastImpact({ fromKey: currentGoal, toKey: tempSelectedGoal });
  }

  const activeImpact = isChanged
    ? { fromKey: currentGoal, toKey: tempSelectedGoal }
    : lastImpact;

  const numericTdee = Number(tdee);
  const hasTdee = Number.isFinite(numericTdee) && numericTdee > 0;
  const elapsedDays = Math.max(0, Math.floor(Number(goalDurationDays) || 0));
  const dayNumber = elapsedDays + 1;
  const hasStreakToReset = elapsedDays >= 1;

  const fromDelta = activeImpact
    ? resolveGoalCalorieDelta(activeImpact.fromKey)
    : 0;
  const toDelta = activeImpact
    ? resolveGoalCalorieDelta(activeImpact.toKey)
    : 0;
  const impactSwapKey = activeImpact
    ? `${activeImpact.fromKey}->${activeImpact.toKey}`
    : 'empty';

  if (!isOpen) return null;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onCancel}
      contentClassName="w-full md:max-w-2xl p-6 md:p-6"
    >
      <div className="flex items-start justify-between gap-3 mb-4 md:mb-5">
        <div className="min-w-0">
          <h3 className="text-foreground font-bold text-xl md:text-2xl">
            Select Goal
          </h3>
          {currentGoalMeta ? (
            <p className="text-xs text-muted mt-0.5 truncate">
              Currently:{' '}
              <span className="font-semibold text-foreground">
                {currentGoalMeta.label}
              </span>{' '}
              &middot; Day {dayNumber}
            </p>
          ) : null}
        </div>

        {(hasTdee || typeof onOpenInfo === 'function') && (
          <div className="flex items-center gap-1.5 shrink-0">
            {hasTdee ? (
              typeof onOpenBreakdown === 'function' ? (
                <button
                  type="button"
                  onClick={onOpenBreakdown}
                  aria-label="Open calorie breakdown"
                  className={`inline-flex items-center gap-1 rounded-lg border border-border/70 bg-surface-highlight/80 px-2.5 py-1.5 text-xs font-semibold text-muted tabular-nums focus-ring pressable-inline ${
                    isMotionOff
                      ? ''
                      : 'transition-[color,border-color,background-color,transform] duration-150 md:hover:border-accent-blue/60 md:hover:text-foreground'
                  }`}
                >
                  <span>TDEE {units.energy.format(numericTdee)}</span>
                  <ChevronRight
                    size={13}
                    className="opacity-70"
                    aria-hidden="true"
                  />
                </button>
              ) : (
                <span className="inline-flex items-center rounded-lg border border-border/70 bg-surface-highlight/80 px-2.5 py-1.5 text-xs font-semibold text-muted tabular-nums">
                  TDEE {units.energy.format(numericTdee)}
                </span>
              )
            ) : null}

            {typeof onOpenInfo === 'function' ? (
              <button
                type="button"
                onClick={onOpenInfo}
                aria-label="About goals"
                className={`p-1.5 rounded-lg text-muted md:hover:text-foreground md:hover:bg-surface-highlight/70 focus-ring pressable-inline ${
                  isMotionOff
                    ? ''
                    : 'transition-[color,background-color,transform] duration-150'
                }`}
              >
                <Info size={18} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3">
        {entriesOf(resolvedGoals).map(([key, goal]) => {
          const Icon = goal.icon;
          const isActive = tempSelectedGoal === key;
          const isSavedCurrent = hasCurrentGoal && key === currentGoal;
          const goalBorderClass =
            GOAL_BORDER_CLASS_BY_BG[goal.color] ?? 'border-primary-foreground';
          const currentPillClass = isActive
            ? 'bg-primary-foreground/20 text-primary-foreground'
            : (GOAL_RING_ACCENT_CLASS_BY_BG[goal.color] ??
              'bg-primary/15 text-primary');

          return (
            <button
              key={key}
              onClick={() => onSelect(key)}
              className={`p-4 rounded-xl border-2 text-left focus-ring pressable ${
                isMotionOff
                  ? ''
                  : 'transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-out active:scale-[0.98]'
              } ${
                isActive
                  ? `${goal.color} ${goalBorderClass} text-primary-foreground shadow-lg`
                  : 'bg-surface-highlight border-border text-muted md:hover:border-accent-blue'
              }`}
              type="button"
            >
              <div className="flex items-center gap-4">
                <Icon size={32} className="shrink-0" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-bold text-lg">{goal.label}</p>
                    {isSavedCurrent ? (
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full leading-none ${currentPillClass}`}
                      >
                        Current
                      </span>
                    ) : null}
                  </div>
                  <p className="text-sm opacity-90 mt-1">
                    {describeGoal(key, goal, units)}
                  </p>
                  {goal.warning && (
                    <p className="text-xs opacity-75 mt-2 line-clamp-2">
                      {goal.warning}
                    </p>
                  )}
                </div>
                <div
                  className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center ${
                    reduceMotion
                      ? ''
                      : 'transition-[background-color,border-color] duration-200 ease-out'
                  } ${
                    isActive
                      ? 'bg-primary-foreground/20'
                      : 'border border-border/70 bg-transparent'
                  }`}
                >
                  <div
                    className={`w-3 h-3 rounded-full bg-primary-foreground ${
                      reduceMotion
                        ? ''
                        : 'transition-[transform,opacity] duration-200 ease-out'
                    } ${isActive ? 'scale-100 opacity-100' : 'scale-0 opacity-0'}`}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {hasCurrentGoal ? (
        <div
          aria-hidden={!isChanged}
          className="grid"
          style={{
            gridTemplateRows: isChanged ? '1fr' : '0fr',
            transition: reduceMotion ? undefined : REVEAL_TRANSITION,
          }}
        >
          <div className="min-h-0 overflow-hidden">
            <div
              className={`pt-3 ${
                reduceMotion
                  ? ''
                  : 'transition-[opacity,transform] duration-200 ease-out'
              } ${
                isChanged
                  ? 'opacity-100 translate-y-0'
                  : 'opacity-0 -translate-y-1 pointer-events-none'
              }`}
            >
              <SmoothHeight swapKey={impactSwapKey}>
                {activeImpact ? (
                  <div className="space-y-2" data-testid="goal-impact-banner">
                    <div className="rounded-xl border border-border/70 bg-surface-highlight/60 px-3.5 py-2.5 text-xs space-y-1">
                      <div className="font-semibold text-foreground flex items-center flex-wrap gap-1.5">
                        {hasTdee ? (
                          <>
                            <span>Target changes:</span>
                            <span className="tabular-nums">
                              {units.energy.value(numericTdee + fromDelta)}
                            </span>
                            <ArrowRight
                              size={12}
                              className="text-muted shrink-0"
                              aria-hidden="true"
                            />
                            <span className="tabular-nums text-primary">
                              {units.energy.format(numericTdee + toDelta)}/day
                            </span>
                            <span className="text-muted font-normal tabular-nums">
                              ({units.energy.value(fromDelta, { signed: true })}{' '}
                              &rarr;{' '}
                              {units.energy.value(toDelta, { signed: true })}{' '}
                              {units.energy.unit})
                            </span>
                          </>
                        ) : (
                          <>
                            <span>Daily offset changes:</span>
                            <span className="tabular-nums">
                              {units.energy.format(fromDelta, { signed: true })}
                            </span>
                            <ArrowRight
                              size={12}
                              className="text-muted shrink-0"
                              aria-hidden="true"
                            />
                            <span className="tabular-nums text-primary">
                              {units.energy.format(toDelta, { signed: true })}
                              /day
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-muted leading-relaxed">
                        Today&apos;s calorie &amp; macro targets update
                        immediately. Past days stay untouched.
                      </p>
                    </div>

                    {hasStreakToReset ? (
                      <div className="rounded-xl border border-accent-amber/30 bg-accent-amber/10 px-3.5 py-2.5 text-xs flex items-start gap-2.5">
                        <AlertTriangle
                          size={15}
                          className="shrink-0 mt-0.5 text-accent-amber"
                          aria-hidden="true"
                        />
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-semibold text-foreground">
                            Resets your Day {dayNumber} counter to Day 1
                          </p>
                          <p className="text-muted">
                            You&apos;ll have an Undo banner right after
                            switching.
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </SmoothHeight>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex gap-2 md:gap-3 mt-4">
        <button
          onClick={onCancel}
          type="button"
          className={`flex-1 bg-surface-highlight active:bg-surface-highlight/80 text-foreground px-4 md:px-6 py-3 md:py-2 rounded-xl font-medium focus-ring ${
            isMotionOff
              ? ''
              : 'transition-[background-color,transform] duration-150 active:scale-95 press-feedback'
          }`}
        >
          Cancel
        </button>

        {hasCurrentGoal ? (
          <button
            onClick={onSave}
            type="button"
            disabled={!isChanged}
            className={`flex-1 px-4 md:px-6 py-3 md:py-2 rounded-xl flex items-center justify-center gap-2 font-medium focus-ring ${
              isMotionOff
                ? ''
                : 'transition-[background-color,color,opacity,transform] duration-200'
            } ${
              isChanged
                ? 'bg-primary active:brightness-90 text-primary-foreground active:scale-95 press-feedback'
                : 'bg-surface-highlight text-muted opacity-65 cursor-not-allowed'
            }`}
          >
            <span
              key={isChanged ? 'switch' : 'current'}
              className={`inline-flex items-center justify-center gap-2 ${
                reduceMotion ? '' : 'header-stat-in'
              }`}
            >
              {isChanged ? (
                <>
                  <Check size={18} aria-hidden="true" />
                  <span>Switch Goal</span>
                </>
              ) : (
                <span>Current Goal</span>
              )}
            </span>
          </button>
        ) : (
          <button
            onClick={onSave}
            type="button"
            className={`flex-1 bg-primary active:brightness-90 text-primary-foreground px-4 md:px-6 py-3 md:py-2 rounded-xl flex items-center justify-center gap-2 font-medium focus-ring ${
              isMotionOff
                ? ''
                : 'transition-[background-color,filter,transform] duration-150 active:scale-95 press-feedback'
            }`}
          >
            <Save size={20} aria-hidden="true" />
            <span className="hidden sm:inline">Save &amp;</span> Close
          </button>
        )}
      </div>
    </ModalShell>
  );
};
