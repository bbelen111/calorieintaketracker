import { useMemo, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { useEnergyMapStore } from '../../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../../utils/data/dateKeys.ts';
import { GOAL_KEYS } from '../../constants/goals/goalDefinitions.ts';
import { goals as GOAL_LABELS } from '../../constants/goals/goals.ts';
import {
  DevButton,
  DevCard,
  DevFeedback,
  DevField,
  DevStat,
  DevToggle,
  DEV_INPUT_CLASS,
  copyTextToClipboard,
} from '../ui.tsx';
import { getErrorMessage } from '../../utils/formatting/errorMessage.ts';
import { matchOption } from '../options.ts';
import type { NutritionData } from '../../types/food.ts';
import type { GoalKey } from '../../types/phases.ts';
import type { Gender } from '../../types/primitives.ts';
import type { EnergyMapActions } from '../../types/store.ts';
import type { HistoryData, UserData } from '../../types/userData.ts';
import type { DevFeedbackMessage } from '../ui.tsx';

type ToggleField = {
  [Field in keyof UserData]: UserData[Field] extends boolean ? Field : never;
}[keyof UserData];

interface ProfileDraft {
  age: number | string;
  weight: number | string;
  height: number | string;
  gender: Gender;
}

const GENDERS: Gender[] = ['male', 'female'];

type Recompute = Partial<ReturnType<EnergyMapActions['calculateBreakdown']>> & {
  error?: string;
};

const PROFILE_HISTORY_FIELDS: (keyof HistoryData)[] = [
  'weightEntries',
  'bodyFatEntries',
  'stepEntries',
  'nutritionData',
  'phaseLogV2',
  'cardioSessions',
  'trainingSessions',
  'cachedFoods',
  'dailySnapshots',
  'dailyNeatOverrides',
  'heartRateEntries',
];

const TOGGLE_FIELDS: [ToggleField, string][] = [
  ['bodyFatTrackingEnabled', 'Body fat tracking'],
  ['heartRateTrackingEnabled', 'Heart rate tracking'],
  ['smartTefEnabled', 'Smart TEF'],
  ['adaptiveThermogenesisEnabled', 'Adaptive thermogenesis'],
  ['adaptiveThermogenesisSmartMode', 'AT Smart mode'],
  ['epocEnabled', 'EPOC'],
  ['customTdeeModifierEnabled', 'Custom TDEE modifier'],
  ['injectCalorieTargetStepsToTdee', 'Inject calorie-target steps into TDEE'],
];

const countFoodEntries = (nutritionData: NutritionData | undefined) => {
  let days = 0;
  let entries = 0;
  Object.values(nutritionData ?? {}).forEach((meals) => {
    if (!meals || typeof meals !== 'object') return;
    let dayHasEntries = false;
    Object.values(meals).forEach((list) => {
      if (!Array.isArray(list) || list.length === 0) return;
      dayHasEntries = true;
      entries += list.length;
    });
    if (dayHasEntries) days += 1;
  });
  return { days, entries };
};

export const StatePanel = () => {
  const state = useEnergyMapStore((store) => store);
  const { userData } = state;
  const todayKey = getTodayDateKey();

  const [profileDraft, setProfileDraft] = useState<ProfileDraft>({
    age: userData.age,
    weight: userData.weight,
    height: userData.height,
    gender: userData.gender,
  });
  const [feedback, setFeedback] = useState<DevFeedbackMessage | null>(null);

  const foodCounts = useMemo(
    () => countFoodEntries(userData.nutritionData),
    [userData.nutritionData]
  );

  const todaySnapshot = userData.dailySnapshots?.[todayKey] ?? null;
  const todayStepEntry = (userData.stepEntries ?? []).find(
    (entry) => entry?.date === todayKey
  );
  const todayBasicRecompute = useMemo((): Recompute | null => {
    if (!state.userData) return null;
    try {
      const steps = Number(
        todaySnapshot?.stepCount ?? todayStepEntry?.steps ?? 0
      );
      const isTrainingDay = Boolean(todaySnapshot?.isTrainingDay);
      return state.calculateBreakdown(
        Number.isFinite(steps) ? steps : 0,
        isTrainingDay,
        {
          dateKey: todayKey,
        }
      );
    } catch (error) {
      return {
        error: getErrorMessage(error, String(error)),
      };
    }
  }, [state, todayKey, todaySnapshot, todayStepEntry]);

  const profileSubset = useMemo(() => {
    const copy: Partial<UserData> = { ...userData };
    PROFILE_HISTORY_FIELDS.forEach((field) => {
      delete copy[field];
    });
    return copy;
  }, [userData]);

  const summaryPayload = useMemo(
    () => ({
      todayKey,
      isLoaded: state.isLoaded,
      derived: {
        bmr: state.bmr,
        trainingCalories: state.trainingCalories,
        totalCardioBurn: state.totalCardioBurn,
        selectedGoal: state.selectedGoal,
        goalDailyBalanceTarget: state.goalDailyBalanceTarget,
        goalDurationDays: state.goalDurationDays,
        isGoalLockedByActivePhase: state.isGoalLockedByActivePhase,
        activePhaseId: state.activePhaseId,
      },
      counts: {
        weightEntries: userData.weightEntries?.length ?? 0,
        bodyFatEntries: userData.bodyFatEntries?.length ?? 0,
        stepEntries: userData.stepEntries?.length ?? 0,
        cardioSessions: userData.cardioSessions?.length ?? 0,
        trainingSessions: userData.trainingSessions?.length ?? 0,
        heartRateEntries: userData.heartRateEntries?.length ?? 0,
        nutritionDays: foodCounts.days,
        foodEntries: foodCounts.entries,
        dailySnapshots: Object.keys(userData.dailySnapshots ?? {}).length,
        phases: state.phases?.length ?? 0,
        recipes: userData.recipes?.length ?? 0,
        cachedFoods: userData.cachedFoods?.length ?? 0,
      },
      todaySnapshot,
      todayBasicRecomputeTotal: todayBasicRecompute?.total ?? null,
    }),
    [
      todayKey,
      state.isLoaded,
      state.bmr,
      state.trainingCalories,
      state.totalCardioBurn,
      state.selectedGoal,
      state.goalDailyBalanceTarget,
      state.goalDurationDays,
      state.isGoalLockedByActivePhase,
      state.activePhaseId,
      state.phases,
      userData,
      foodCounts,
      todaySnapshot,
      todayBasicRecompute,
    ]
  );

  const handleToggle = (field: ToggleField, checked: boolean) => {
    useEnergyMapStore.getState().handleUserDataChange(field, checked);
    setFeedback({ tone: 'ok', text: `Set ${field} = ${checked}.` });
  };

  const handleApplyProfile = () => {
    try {
      const store = useEnergyMapStore.getState();
      store.handleUserDataChange('age', Number(profileDraft.age));
      store.handleUserDataChange('weight', Number(profileDraft.weight));
      store.handleUserDataChange('height', Number(profileDraft.height));
      store.handleUserDataChange('gender', profileDraft.gender);
      setFeedback({
        tone: 'ok',
        text: 'Profile fields applied through handleUserDataChange.',
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: getErrorMessage(error, String(error)),
      });
    }
  };

  const handleGoalChange = (goalKey: GoalKey) => {
    try {
      useEnergyMapStore.getState().setSelectedGoal(goalKey);
      setFeedback({ tone: 'ok', text: `Selected goal → ${goalKey}.` });
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: getErrorMessage(error, String(error)),
      });
    }
  };

  const handleCopy = async (label: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    setFeedback({
      tone: ok ? 'ok' : 'error',
      text: ok ? `${label} copied.` : `Could not copy ${label}.`,
    });
  };

  const recomputeDelta =
    todaySnapshot &&
    Number.isFinite(Number(todaySnapshot.tdee)) &&
    todayBasicRecompute?.total !== undefined
      ? Math.round(todayBasicRecompute.total - Number(todaySnapshot.tdee))
      : null;

  return (
    <div className="space-y-4">
      <DevCard
        title="Derived state"
        description="Live values from the Zustand store (re-renders on every store update)."
        right={
          <DevButton
            variant="secondary"
            onClick={() => {
              useEnergyMapStore.getState().upsertDailySnapshot(todayKey);
              setFeedback({
                tone: 'ok',
                text: `Refreshed snapshot for ${todayKey}.`,
              });
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Refresh today snapshot
          </DevButton>
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <DevStat label="isLoaded" value={String(Boolean(state.isLoaded))} />
          <DevStat label="BMR" value={Math.round(state.bmr)} />
          <DevStat
            label="Training burn (today)"
            value={Math.round(state.trainingCalories ?? 0)}
          />
          <DevStat
            label="Cardio burn (today)"
            value={Math.round(state.totalCardioBurn ?? 0)}
          />
          <DevStat
            label="Selected goal"
            value={state.selectedGoal}
            tone="blue"
          />
          <DevStat
            label="Goal daily balance target"
            value={state.goalDailyBalanceTarget}
            tone="green"
          />
          <DevStat label="Goal duration days" value={state.goalDurationDays} />
          <DevStat
            label="Goal locked by phase"
            value={String(Boolean(state.isGoalLockedByActivePhase))}
          />
          <DevStat
            label="Active phase"
            value={
              state.activePhase
                ? `${state.activePhase.name ?? state.activePhaseId}`
                : 'none'
            }
          />
        </div>
      </DevCard>

      <DevCard
        title="Profile & goal quick controls"
        description="Writes go through handleUserDataChange / setSelectedGoal so goal lock and phase sync still apply."
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <DevField label="Age">
            <input
              type="number"
              value={profileDraft.age}
              onChange={(event) =>
                setProfileDraft((prev) => ({
                  ...prev,
                  age: event.target.value,
                }))
              }
              className={DEV_INPUT_CLASS}
            />
          </DevField>
          <DevField label="Weight kg">
            <input
              type="number"
              step="0.1"
              value={profileDraft.weight}
              onChange={(event) =>
                setProfileDraft((prev) => ({
                  ...prev,
                  weight: event.target.value,
                }))
              }
              className={DEV_INPUT_CLASS}
            />
          </DevField>
          <DevField label="Height cm">
            <input
              type="number"
              value={profileDraft.height}
              onChange={(event) =>
                setProfileDraft((prev) => ({
                  ...prev,
                  height: event.target.value,
                }))
              }
              className={DEV_INPUT_CLASS}
            />
          </DevField>
          <DevField label="Gender">
            <select
              value={profileDraft.gender}
              onChange={(event) =>
                setProfileDraft((prev) => ({
                  ...prev,
                  gender:
                    matchOption(GENDERS, event.target.value) ?? prev.gender,
                }))
              }
              className={DEV_INPUT_CLASS}
            >
              <option value="male">male</option>
              <option value="female">female</option>
            </select>
          </DevField>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-[180px] flex-1">
            <DevField
              label="Selected goal"
              hint={
                state.isGoalLockedByActivePhase
                  ? `Locked while active phase runs (${state.activePhase?.goalType ?? state.selectedGoal}).`
                  : undefined
              }
            >
              <select
                value={state.selectedGoal}
                disabled={Boolean(state.isGoalLockedByActivePhase)}
                onChange={(event) => {
                  const goalKey = matchOption(GOAL_KEYS, event.target.value);
                  if (goalKey) handleGoalChange(goalKey);
                }}
                className={`${DEV_INPUT_CLASS} disabled:opacity-60`}
              >
                {GOAL_KEYS.map((goalKey) => (
                  <option key={goalKey} value={goalKey}>
                    {GOAL_LABELS[goalKey]?.label ?? goalKey}
                  </option>
                ))}
              </select>
            </DevField>
          </div>
          <DevButton variant="primary" onClick={handleApplyProfile}>
            Apply profile
          </DevButton>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {TOGGLE_FIELDS.map(([field, label]) => (
            <div
              key={field}
              className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-surface/60 px-2.5 py-2"
            >
              <span className="text-xs text-foreground">{label}</span>
              <DevToggle
                checked={Boolean(userData[field])}
                ariaLabel={label}
                onChange={(checked) => handleToggle(field, checked)}
              />
            </div>
          ))}
        </div>
      </DevCard>

      <DevCard
        title="History counts"
        description="Live record counts across the store."
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <DevStat
            label="Weigh-ins"
            value={userData.weightEntries?.length ?? 0}
          />
          <DevStat
            label="Body fat"
            value={userData.bodyFatEntries?.length ?? 0}
          />
          <DevStat
            label="Step entries"
            value={userData.stepEntries?.length ?? 0}
          />
          <DevStat
            label="Cardio sessions"
            value={userData.cardioSessions?.length ?? 0}
          />
          <DevStat
            label="Training sessions"
            value={userData.trainingSessions?.length ?? 0}
          />
          <DevStat
            label="HR entries"
            value={userData.heartRateEntries?.length ?? 0}
          />
          <DevStat label="Nutrition days" value={foodCounts.days} />
          <DevStat
            label="Food entries"
            value={foodCounts.entries}
            tone="blue"
          />
          <DevStat
            label="Daily snapshots"
            value={Object.keys(userData.dailySnapshots ?? {}).length}
          />
          <DevStat label="Phases" value={state.phases?.length ?? 0} />
          <DevStat label="Recipes" value={userData.recipes?.length ?? 0} />
          <DevStat
            label="Cached foods"
            value={userData.cachedFoods?.length ?? 0}
          />
        </div>
      </DevCard>

      <DevCard
        title="Today's snapshot vs basic recompute"
        description={`Date key ${todayKey}. The quick recompute calls calculateBreakdown without rebuilding display TEF contexts; use Playground for goal-seeded targets.`}
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <DevStat label="Stored TDEE" value={todaySnapshot?.tdee ?? 'none'} />
          <DevStat
            label="Stored intake"
            value={todaySnapshot?.intake ?? 'none'}
          />
          <DevStat
            label="Stored deficit"
            value={todaySnapshot?.deficit ?? 'none'}
          />
          <DevStat
            label="Goal at snapshot"
            value={todaySnapshot?.goalAtSnapshot ?? '—'}
          />
          <DevStat
            label="Snapshot goal target"
            value={
              todaySnapshot == null
                ? '—'
                : (todaySnapshot.goalTarget ?? 'nominal')
            }
          />
          <DevStat
            label="Basic recompute total"
            value={
              todayBasicRecompute?.total ?? todayBasicRecompute?.error ?? '—'
            }
            tone={recomputeDelta === 0 ? 'green' : 'default'}
          />
          <DevStat
            label="Recompute − stored"
            value={
              recomputeDelta == null
                ? '—'
                : `${recomputeDelta > 0 ? '+' : ''}${recomputeDelta}`
            }
            tone={recomputeDelta === 0 ? 'green' : 'red'}
          />
          <DevStat
            label="Step source"
            value={
              todaySnapshot?.stepSourceLabel ?? todaySnapshot?.stepSource ?? '—'
            }
          />
        </div>
        <details className="rounded-lg border border-border/60 bg-surface/60 p-2.5">
          <summary className="cursor-pointer text-xs font-semibold text-foreground">
            Today&apos;s snapshot JSON
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto text-[11px] leading-relaxed text-muted">
            {todaySnapshot
              ? JSON.stringify(todaySnapshot, null, 2)
              : 'No snapshot recorded for this date yet.'}
          </pre>
        </details>
      </DevCard>

      <DevCard title="Copy state">
        <div className="flex flex-wrap gap-2">
          <DevButton
            variant="secondary"
            onClick={() =>
              handleCopy('Profile JSON', JSON.stringify(profileSubset, null, 2))
            }
          >
            <Copy size={14} aria-hidden="true" />
            Copy profile JSON
          </DevButton>
          <DevButton
            variant="secondary"
            onClick={() =>
              handleCopy(
                'Summary JSON',
                JSON.stringify(summaryPayload, null, 2)
              )
            }
          >
            <Copy size={14} aria-hidden="true" />
            Copy summary JSON
          </DevButton>
        </div>
        <details className="rounded-lg border border-border/60 bg-surface/60 p-2.5">
          <summary className="cursor-pointer text-xs font-semibold text-foreground">
            Profile &amp; settings JSON
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto text-[11px] leading-relaxed text-muted">
            {JSON.stringify(profileSubset, null, 2)}
          </pre>
        </details>
        <DevFeedback feedback={feedback} />
      </DevCard>
    </div>
  );
};
