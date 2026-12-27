import { useMemo, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { useEnergyMapStore } from '../../store/useEnergyMapStore.ts';
import {
  getTodayDateKey,
  normalizeDateKey,
} from '../../utils/data/dateKeys.ts';
import { goals as GOAL_LABELS } from '../../constants/goals/goals.ts';
import { subscribeDevClock } from '../clock.ts';
import {
  DevButton,
  DevCard,
  DevCheckbox,
  DevFeedback,
  DevField,
  DevStat,
  DEV_INPUT_CLASS,
  copyTextToClipboard,
  useDevVersion,
} from '../ui.tsx';
import { getErrorMessage } from '../../utils/formatting/errorMessage.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { EnergyMapActions } from '../../types/store.ts';
import type { DevFeedbackMessage } from '../ui.tsx';

/** A result, or the message of the error thrown while computing it. */
type Computed<Name extends 'calculateBreakdown' | 'calculateTargetForGoal'> =
  Partial<ReturnType<EnergyMapActions[Name]>> & { error?: string };

const safeJson = (value: unknown) => {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

export const PlaygroundPanel = () => {
  useDevVersion(subscribeDevClock);
  const state = useEnergyMapStore((store) => store);
  const { userData } = state;
  const todayKey = getTodayDateKey();
  const [dateKey, setDateKey] = useState(todayKey);
  const [stepsOverride, setStepsOverride] = useState<string | null>(null);
  const [trainingOverride, setTrainingOverride] = useState<boolean | null>(
    null
  );
  const [feedback, setFeedback] = useState<DevFeedbackMessage | null>(null);

  const recordedSnapshot = userData.dailySnapshots?.[dateKey] ?? null;
  const stepEntry = (userData.stepEntries ?? []).find(
    (entry) => entry?.date === dateKey
  );
  const defaultSteps = Number(
    stepEntry?.steps ?? recordedSnapshot?.stepCount ?? 0
  );
  const stepsValue =
    stepsOverride === null ? defaultSteps : Number(stepsOverride) || 0;
  const trainingValue =
    trainingOverride === null
      ? Boolean(recordedSnapshot?.isTrainingDay)
      : trainingOverride;

  const breakdown = useMemo((): Computed<'calculateBreakdown'> => {
    try {
      return state.calculateBreakdown(stepsValue, trainingValue, { dateKey });
    } catch (error) {
      return {
        error: getErrorMessage(error, String(error)),
      };
    }
  }, [state, stepsValue, trainingValue, dateKey]);

  const targetResult = useMemo((): Computed<'calculateTargetForGoal'> => {
    try {
      return state.calculateTargetForGoal(
        stepsValue,
        trainingValue,
        userData.selectedGoal,
        { dateKey }
      );
    } catch (error) {
      return {
        error: getErrorMessage(error, String(error)),
      };
    }
  }, [state, stepsValue, trainingValue, userData.selectedGoal, dateKey]);

  const snapshotDelta =
    recordedSnapshot &&
    Number.isFinite(Number(recordedSnapshot.tdee)) &&
    Number.isFinite(Number(breakdown?.total))
      ? Math.round(Number(breakdown.total) - Number(recordedSnapshot.tdee))
      : null;

  const handleDateChange = (nextDateKey: DateKey) => {
    setDateKey(nextDateKey);
    setStepsOverride(null);
    setTrainingOverride(null);
    setFeedback(null);
  };

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(
      safeJson({
        dateKey,
        stepsValue,
        trainingValue,
        breakdown,
        targetResult,
        recordedSnapshot,
      })
    );
    setFeedback({
      tone: ok ? 'ok' : 'error',
      text: ok ? 'Playground JSON copied.' : 'Could not copy playground JSON.',
    });
  };

  const breakdownError = breakdown?.error;
  const targetError = targetResult?.error;

  return (
    <div className="space-y-4">
      <DevCard
        title="Breakdown playground"
        description="Recomputes the live breakdown for any date, steps and training flag, and compares it with the stored snapshot. Goal-seeded target uses the same calculator the app's goal comparisons use."
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <DevField label="Date key">
            <input
              type="date"
              value={dateKey}
              onChange={(event) => {
                const nextDateKey = normalizeDateKey(event.target.value);
                if (nextDateKey) handleDateChange(nextDateKey);
              }}
              className={DEV_INPUT_CLASS}
            />
          </DevField>
          <DevField label="Steps" hint={`Stored entry: ${defaultSteps}`}>
            <input
              type="number"
              min="0"
              value={stepsValue}
              onChange={(event) => setStepsOverride(event.target.value)}
              className={DEV_INPUT_CLASS}
            />
          </DevField>
          <div className="flex flex-col justify-end gap-2 pb-1">
            <DevCheckbox
              checked={trainingValue}
              onChange={(checked) => setTrainingOverride(checked)}
              label="Training day"
            />
            <DevButton
              variant="secondary"
              onClick={() => {
                setStepsOverride(null);
                setTrainingOverride(null);
              }}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Reset overrides
            </DevButton>
          </div>
        </div>
        {dateKey !== todayKey ? (
          <DevButton
            variant="secondary"
            onClick={() => handleDateChange(todayKey)}
          >
            Use dev-today ({todayKey})
          </DevButton>
        ) : null}
        <DevFeedback feedback={feedback} />
      </DevCard>

      <DevCard
        title={`Breakdown for ${dateKey}`}
        description="calculateBreakdown with the store's canonical inputs."
      >
        {breakdownError ? (
          <p className="text-xs text-accent-red">{breakdownError}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <DevStat label="Total TDEE" value={breakdown.total} tone="blue" />
              <DevStat label="Baseline total" value={breakdown.baselineTotal} />
              <DevStat label="BMR" value={breakdown.bmr} />
              <DevStat
                label="Base activity (NEAT)"
                value={Math.round(Number(breakdown.baseActivity) || 0)}
              />
              <DevStat label="Steps burn" value={breakdown.stepCalories} />
              <DevStat label="Training burn" value={breakdown.trainingBurn} />
              <DevStat label="Cardio burn" value={breakdown.cardioBurn} />
              <DevStat label="EPOC" value={breakdown.epocCalories} />
              <DevStat label="Smart TEF" value={breakdown.smartTefCalories} />
              <DevStat
                label="AT correction"
                value={breakdown.adaptiveThermogenesisCorrection}
                tone={
                  Number(breakdown.adaptiveThermogenesisCorrection) !== 0
                    ? 'red'
                    : 'default'
                }
              />
              <DevStat
                label="Custom TDEE modifier"
                value={breakdown.customTdeeModifierCalories}
              />
              <DevStat
                label="NEAT override"
                value={
                  breakdown.dailyNeatOverrideApplied
                    ? `${breakdown.dailyNeatOverrideLabel ?? breakdown.dailyNeatOverridePresetKey ?? 'override'} (${breakdown.dailyNeatOverrideMultiplier})`
                    : 'none'
                }
              />
              <DevStat
                label="Effective activity mult."
                value={breakdown.effectiveActivityMultiplier}
              />
              <DevStat label="TEF mode" value={breakdown.tefMode ?? 'off'} />
              <DevStat
                label="AT mode"
                value={breakdown.adaptiveThermogenesisMode ?? 'off'}
              />
              <DevStat
                label="Steps estimated"
                value={breakdown.estimatedSteps}
              />
            </div>
            {(breakdown.trainingBurn ?? 0) > 0 ||
            (breakdown.cardioBurn ?? 0) > 0 ? (
              <p className="text-[11px] leading-relaxed text-muted">
                Sessions: {breakdown.trainingDetails?.length ?? 0} training,{' '}
                {breakdown.cardioDetails?.length ?? 0} cardio for this date.
                EPOC today {breakdown.epocFromTodaySessions}, carry-in{' '}
                {breakdown.epocCarryInCalories}.
              </p>
            ) : null}
          </>
        )}
      </DevCard>

      <DevCard
        title="Stored snapshot comparison"
        description="The snapshot recorded for this date is not changed by the playground."
      >
        {recordedSnapshot ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <DevStat label="Stored TDEE" value={recordedSnapshot.tdee} />
            <DevStat label="Stored intake" value={recordedSnapshot.intake} />
            <DevStat label="Stored deficit" value={recordedSnapshot.deficit} />
            <DevStat
              label="Computed − stored TDEE"
              value={
                snapshotDelta == null
                  ? '—'
                  : `${snapshotDelta > 0 ? '+' : ''}${snapshotDelta}`
              }
              tone={snapshotDelta === 0 ? 'green' : 'red'}
            />
            <DevStat
              label="Goal at snapshot"
              value={recordedSnapshot.goalAtSnapshot ?? '—'}
            />
            <DevStat
              label="Goal target"
              value={recordedSnapshot.goalTarget ?? 'nominal/legacy'}
            />
            <DevStat
              label="Snapshot steps"
              value={recordedSnapshot.stepCount}
            />
            <DevStat
              label="Step source"
              value={
                recordedSnapshot.stepSourceLabel ??
                recordedSnapshot.stepSource ??
                '—'
              }
            />
          </div>
        ) : (
          <p className="text-xs text-muted">
            No stored snapshot for {dateKey}. Generate history, log food/steps
            for that day, or pick another date.
          </p>
        )}
      </DevCard>

      <DevCard
        title="Goal-seeded target"
        description={`calculateTargetForGoal · selected goal ${GOAL_LABELS[userData.selectedGoal]?.label ?? userData.selectedGoal}. Display TEF context is not rebuilt here; use the live Home/Tracker for exact TEF target mode.`}
      >
        {targetError ? (
          <p className="text-xs text-accent-red">{targetError}</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <DevStat
              label="Target calories"
              value={targetResult?.targetCalories}
              tone="green"
            />
            <DevStat
              label="Target breakdown total"
              value={targetResult?.breakdown?.total}
            />
            <DevStat
              label="Target − breakdown"
              value={targetResult?.difference}
              tone={
                Number(targetResult?.difference) === 0 ? 'green' : 'default'
              }
            />
            <DevStat
              label="Selected goal delta"
              value={state.goalDailyBalanceTarget}
              tone="blue"
            />
          </div>
        )}
      </DevCard>

      <DevCard
        title="Raw result"
        right={
          <DevButton variant="secondary" onClick={handleCopy}>
            <Copy size={14} aria-hidden="true" />
            Copy JSON
          </DevButton>
        }
      >
        <details className="rounded-lg border border-border/60 bg-surface/60 p-2.5">
          <summary className="cursor-pointer text-xs font-semibold text-foreground">
            Breakdown & target JSON
          </summary>
          <pre className="mt-2 max-h-72 overflow-auto text-[11px] leading-relaxed text-muted">
            {safeJson({
              dateKey,
              stepsValue,
              trainingValue,
              breakdown,
              targetResult,
            })}
          </pre>
        </details>
        <DevFeedback feedback={feedback} />
      </DevCard>
    </div>
  );
};
