import { useMemo, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { useEnergyMapStore } from '../../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../../utils/data/dateKeys.ts';
import { clampWeight } from '../../utils/measurements/weight.ts';
import { clampBodyFat } from '../../utils/measurements/bodyFat.ts';
import { normalizeRestingHeartRate } from '../../constants/health/heartRate.ts';
import {
  QUICK_CARDIO_TYPES,
  SYNTHETIC_FOODS,
  buildQuickCardioSession,
  buildQuickFoodEntry,
  buildQuickTrainingSession,
  normalizeBulkOptions,
} from '../dataGenerator.ts';
import { applyDevBulkAdd } from '../devApply.ts';
import { subscribeDevClock } from '../clock.ts';
import {
  DevButton,
  DevCard,
  DevCheckbox,
  DevConfirmButton,
  DevFeedback,
  DevField,
  DevStat,
  DEV_INPUT_CLASS,
  useDevVersion,
} from '../ui.tsx';
import { getSessionActiveMinutes } from '../../utils/sessions/sessionTiming.ts';
import { cloneJson } from '../../utils/data/typedObject.ts';
import { getErrorMessage } from '../../utils/formatting/errorMessage.ts';
import { matchOption } from '../options.ts';
import type { ReactNode } from 'react';
import type { Intensity } from '../../types/sessions.ts';
import type { BulkOptionsInput, BulkStats } from '../dataGenerator.ts';
import type { DevFeedbackMessage } from '../ui.tsx';

type BulkGroupKey = Exclude<keyof BulkOptionsInput, 'seed' | 'days'>;
/** The bulk form fills in every option except the session types. */
type BulkForm = {
  [Key in BulkGroupKey]: Required<
    Omit<NonNullable<BulkOptionsInput[Key]>, 'types'>
  >;
} & { seed: string; days: number | string };

/** What a quick-add action reports; nothing at all means it worked. */
const INTENSITIES: Intensity[] = ['light', 'moderate', 'vigorous'];

interface QuickResult {
  ok?: boolean;
  error?: string;
  text?: string;
}

const INITIAL_BULK_INPUT: BulkForm = {
  seed: 'dev-seed',
  days: 28,
  steps: {
    enabled: true,
    count: 28,
    minSteps: 4000,
    maxSteps: 12000,
    source: 'healthConnect',
    includeMetrics: true,
  },
  cardio: {
    enabled: true,
    count: 8,
    minDuration: 20,
    maxDuration: 60,
    heartRateEffort: false,
  },
  training: {
    enabled: true,
    count: 8,
    minHours: 0.75,
    maxHours: 2,
    heartRateEffort: false,
  },
  food: { enabled: true, perDay: 3 },
  weight: {
    enabled: true,
    count: 15,
    trendKgPerWeek: -0.3,
    noiseKg: 0.15,
  },
  bodyFat: {
    enabled: true,
    count: 8,
    trendPercentPerWeek: -0.05,
    noisePercent: 0.12,
  },
  heartRate: { enabled: false, count: 20 },
};

const BULK_PRESETS: { id: string; label: string; options: BulkForm }[] = [
  {
    id: 'normal',
    label: 'Normal month',
    options: INITIAL_BULK_INPUT,
  },
  {
    id: 'thousand_days',
    label: '1,000-day history',
    options: {
      seed: 'thousand-days',
      days: 1000,
      steps: {
        enabled: true,
        count: 1000,
        minSteps: 4000,
        maxSteps: 13000,
        source: 'healthConnect',
        includeMetrics: true,
      },
      cardio: {
        enabled: true,
        count: 200,
        minDuration: 20,
        maxDuration: 60,
        heartRateEffort: true,
      },
      training: {
        enabled: true,
        count: 100,
        minHours: 0.75,
        maxHours: 2,
        heartRateEffort: false,
      },
      food: { enabled: true, perDay: 5 },
      weight: {
        enabled: true,
        count: 200,
        trendKgPerWeek: -0.15,
        noiseKg: 0.2,
      },
      bodyFat: {
        enabled: true,
        count: 100,
        trendPercentPerWeek: -0.04,
        noisePercent: 0.1,
      },
      heartRate: { enabled: true, count: 300 },
    },
  },
  {
    id: 'five_thousand_foods',
    label: '5,000 foods',
    options: {
      seed: 'five-thousand-foods',
      days: 100,
      steps: {
        enabled: true,
        count: 100,
        minSteps: 4000,
        maxSteps: 12000,
        source: 'healthConnect',
        includeMetrics: true,
      },
      cardio: {
        enabled: true,
        count: 30,
        minDuration: 20,
        maxDuration: 60,
        heartRateEffort: false,
      },
      training: {
        enabled: true,
        count: 20,
        minHours: 0.75,
        maxHours: 2,
        heartRateEffort: false,
      },
      food: { enabled: true, perDay: 50 },
      weight: { enabled: true, count: 20, trendKgPerWeek: -0.1, noiseKg: 0.2 },
      bodyFat: {
        enabled: true,
        count: 10,
        trendPercentPerWeek: 0,
        noisePercent: 0.1,
      },
      heartRate: { enabled: false, count: 0 },
    },
  },
];

const toInt = (value: unknown, fallback = 0) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.round(numeric) : fallback;
};

const QuickRow = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <div className="space-y-2 rounded-lg border border-border/60 bg-surface/70 p-2.5">
    <h5 className="text-xs font-semibold text-foreground">{title}</h5>
    {children}
  </div>
);

const runBulkAdd = async (options: BulkOptionsInput) => {
  const started =
    typeof performance !== 'undefined' && performance.now
      ? performance.now()
      : Date.now();
  const result = await applyDevBulkAdd({ options });
  const ended =
    typeof performance !== 'undefined' && performance.now
      ? performance.now()
      : Date.now();
  return { ...result, durationMs: Math.max(0, Math.round(ended - started)) };
};

export const DataPanel = () => {
  useDevVersion(subscribeDevClock);
  const userData = useEnergyMapStore((state) => state.userData);
  const todayKey = getTodayDateKey();
  const todayStepEntry = (userData.stepEntries ?? []).find(
    (entry) => entry?.date === todayKey
  );

  const [quickFeedback, setQuickFeedback] = useState<DevFeedbackMessage | null>(
    null
  );
  const [bulkFeedback, setBulkFeedback] = useState<DevFeedbackMessage | null>(
    null
  );
  const [quickStepAmount, setQuickStepAmount] = useState<number | string>(1000);
  const [quickStepSource, setQuickStepSource] = useState('manual');
  const [quickCardioType, setQuickCardioType] = useState('treadmill_walk');
  const [quickCardioDuration, setQuickCardioDuration] = useState<
    number | string
  >(30);
  const [quickCardioIntensity, setQuickCardioIntensity] =
    useState<Intensity>('moderate');
  const [quickCardioEffort, setQuickCardioEffort] = useState('intensity');
  const [quickCardioHr, setQuickCardioHr] = useState<number | string>(130);
  const [quickTrainingType, setQuickTrainingType] = useState(
    Object.keys(userData.trainingType ?? {})[0] ?? 'trainingtype_1'
  );
  const [quickTrainingHours, setQuickTrainingHours] = useState<number | string>(
    1.5
  );
  const [quickTrainingIntensity, setQuickTrainingIntensity] =
    useState<Intensity>('moderate');
  const [quickTrainingEffort, setQuickTrainingEffort] = useState('intensity');
  const [quickTrainingHr, setQuickTrainingHr] = useState<number | string>(130);
  const [quickFoodIndex, setQuickFoodIndex] = useState(0);
  const [quickMealType, setQuickMealType] = useState('lunch');
  const [quickFoodGrams, setQuickFoodGrams] = useState<number | string>(150);
  const [quickWeight, setQuickWeight] = useState<number | string>(
    userData.weight ?? 74
  );
  const [quickBodyFat, setQuickBodyFat] = useState<number | string>(22);
  const [quickRestingHr, setQuickRestingHr] = useState<number | string>(60);

  const [bulk, setBulk] = useState(() => cloneJson(INITIAL_BULK_INPUT));
  const [lastStats, setLastStats] = useState<
    (BulkStats & { durationMs: number }) | null
  >(null);

  const trainingTypeKeys = Object.keys(userData.trainingType ?? {});
  const normalizedPreview = useMemo(
    () => normalizeBulkOptions(bulk, userData),
    [bulk, userData]
  );
  const previewTotals = useMemo(() => {
    const steps = normalizedPreview.steps.enabled
      ? normalizedPreview.steps.count
      : 0;
    const cardio = normalizedPreview.cardio.enabled
      ? normalizedPreview.cardio.count
      : 0;
    const training = normalizedPreview.training.enabled
      ? normalizedPreview.training.count
      : 0;
    const food = normalizedPreview.food.enabled
      ? normalizedPreview.food.perDay * normalizedPreview.days
      : 0;
    const weight = normalizedPreview.weight.enabled
      ? normalizedPreview.weight.count
      : 0;
    const bodyFat = normalizedPreview.bodyFat.enabled
      ? normalizedPreview.bodyFat.count
      : 0;
    const heartRate = normalizedPreview.heartRate.enabled
      ? normalizedPreview.heartRate.count
      : 0;
    return {
      steps,
      cardio,
      training,
      food,
      weight,
      bodyFat,
      heartRate,
      total: steps + cardio + training + food + weight + bodyFat + heartRate,
    };
  }, [normalizedPreview]);

  const updateBulk = (key: 'days' | 'seed', value: string) => {
    setBulk((previous) => ({ ...previous, [key]: value }));
  };
  const updateGroup = <Key extends BulkGroupKey>(
    group: Key,
    patch: Partial<BulkForm[Key]>
  ) => {
    setBulk((previous) => ({
      ...previous,
      [group]: { ...previous[group], ...patch },
    }));
  };

  const run = (label: string, action: () => QuickResult) => {
    try {
      const result = action();
      if (result?.ok === false) {
        setQuickFeedback({
          tone: 'error',
          text: result.error ?? `${label} failed.`,
        });
      } else if (result?.text) {
        setQuickFeedback({ tone: 'ok', text: result.text });
      } else {
        setQuickFeedback({ tone: 'ok', text: `${label} done.` });
      }
    } catch (error) {
      setQuickFeedback({
        tone: 'error',
        text: `${label} failed: ${getErrorMessage(error, String(error))}`,
      });
    }
  };

  const handleAddSteps = () => {
    run('Add steps', () => {
      const state = useEnergyMapStore.getState();
      const dateKey = getTodayDateKey();
      const existing = (state.userData.stepEntries ?? []).find(
        (entry) => entry?.date === dateKey
      );
      const amount = Math.max(0, toInt(quickStepAmount, 0));
      const base = Number(existing?.steps) || 0;
      const nextSteps = base + amount;
      state.saveStepEntry({
        date: dateKey,
        steps: nextSteps,
        source: existing?.source ?? quickStepSource,
      });
      return {
        text: `Steps for ${dateKey}: ${base.toLocaleString()} → ${nextSteps.toLocaleString()} (${existing?.source ?? quickStepSource}).`,
      };
    });
  };

  const handleAddCardio = () => {
    run('Add cardio', () => {
      const state = useEnergyMapStore.getState();
      const session = buildQuickCardioSession({
        dateKey: getTodayDateKey(),
        type: quickCardioType,
        durationMinutes: toInt(quickCardioDuration, 30),
        intensity: quickCardioIntensity,
        effortType: quickCardioEffort,
        averageHeartRate: toInt(quickCardioHr, 130),
      });
      state.addCardioSession(session);
      return {
        text: `Added ${quickCardioType} · ${getSessionActiveMinutes(session)} min (${session.effortType}) to today.`,
      };
    });
  };

  const handleAddTraining = () => {
    run('Add training', () => {
      const state = useEnergyMapStore.getState();
      const session = buildQuickTrainingSession({
        dateKey: getTodayDateKey(),
        type: quickTrainingType,
        durationHours: Number(quickTrainingHours) || 1.5,
        intensity: quickTrainingIntensity,
        effortType: quickTrainingEffort,
        averageHeartRate: toInt(quickTrainingHr, 130),
      });
      state.addTrainingSession(session);
      return {
        text: `Added ${quickTrainingType} · ${getSessionActiveMinutes(session)} min (${session.effortType}) to today.`,
      };
    });
  };

  const handleAddFood = () => {
    run('Add food', () => {
      const state = useEnergyMapStore.getState();
      const { mealType, entry } = buildQuickFoodEntry({
        dateKey: getTodayDateKey(),
        foodIndex: toInt(quickFoodIndex, 0),
        mealType: quickMealType,
        grams: toInt(quickFoodGrams, 150),
      });
      state.addFoodEntry(getTodayDateKey(), mealType, entry);
      return {
        text: `Logged ${entry.name} · ${entry.grams} g · ${entry.calories} kcal to ${mealType}.`,
      };
    });
  };

  const handleQuickWeight = () => {
    run('Add weigh-in', () => {
      const state = useEnergyMapStore.getState();
      const value = Number(quickWeight);
      const sanitized = clampWeight(value);
      if (sanitized == null) {
        return { ok: false, error: 'Enter a numeric weight.' };
      }
      state.saveWeightEntry({ date: getTodayDateKey(), weight: value });
      const clampedNote = sanitized !== value ? ` (clamped from ${value})` : '';
      return {
        text: `Saved weigh-in ${sanitized} kg for today${clampedNote}.`,
      };
    });
  };

  const handleQuickBodyFat = () => {
    run('Add body fat', () => {
      const state = useEnergyMapStore.getState();
      const value = Number(quickBodyFat);
      const sanitized = clampBodyFat(value);
      if (sanitized == null) {
        return { ok: false, error: 'Enter a numeric body fat percentage.' };
      }
      state.saveBodyFatEntry({ date: getTodayDateKey(), bodyFat: value });
      const clampedNote = sanitized !== value ? ` (clamped from ${value})` : '';
      return { text: `Saved body fat ${sanitized}% for today${clampedNote}.` };
    });
  };

  const handleQuickRestingHr = () => {
    run('Add resting HR', () => {
      const state = useEnergyMapStore.getState();
      const bpm = normalizeRestingHeartRate(toInt(quickRestingHr, 60));
      if (bpm == null) {
        return {
          ok: false,
          error: 'Resting HR must be a whole number between 30 and 120 bpm.',
        };
      }
      state.setManualRestingHeartRate(getTodayDateKey(), bpm);
      return { text: `Saved resting heart rate ${bpm} bpm for today.` };
    });
  };

  const handleBulkAdd = async () => {
    const result = await runBulkAdd(bulk);
    if (result.ok) {
      setLastStats({ ...result.stats, durationMs: result.durationMs });
    }
    return result;
  };

  return (
    <div className="space-y-4">
      <DevCard
        title="Quick add · today"
        description={`Append single records to ${todayKey} through the canonical store actions.`}
      >
        <div className="space-y-2">
          <QuickRow title="Steps">
            <div className="grid grid-cols-2 gap-2">
              <DevField label="Add steps">
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={quickStepAmount}
                  onChange={(event) => setQuickStepAmount(event.target.value)}
                  className={DEV_INPUT_CLASS}
                />
              </DevField>
              <DevField label="Source (when none today)">
                <select
                  value={quickStepSource}
                  onChange={(event) => setQuickStepSource(event.target.value)}
                  className={DEV_INPUT_CLASS}
                >
                  <option value="manual">manual</option>
                  <option value="healthConnect">healthConnect</option>
                </select>
              </DevField>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-muted">
                Today:{' '}
                {todayStepEntry
                  ? `${Number(todayStepEntry.steps || 0).toLocaleString()} (${todayStepEntry.source ?? 'manual'})`
                  : 'no entry'}
              </span>
              <DevButton variant="primary" onClick={handleAddSteps}>
                <Plus size={15} aria-hidden="true" />
                Add steps
              </DevButton>
            </div>
          </QuickRow>

          <QuickRow title="Food entry">
            <div className="grid grid-cols-2 gap-2">
              <DevField label="Synthetic food">
                <select
                  value={quickFoodIndex}
                  onChange={(event) =>
                    setQuickFoodIndex(Number(event.target.value) || 0)
                  }
                  className={DEV_INPUT_CLASS}
                >
                  {SYNTHETIC_FOODS.map((food, index) => (
                    <option key={food.id} value={index}>
                      {food.name}
                    </option>
                  ))}
                </select>
              </DevField>
              <DevField label="Meal">
                <select
                  value={quickMealType}
                  onChange={(event) => setQuickMealType(event.target.value)}
                  className={DEV_INPUT_CLASS}
                >
                  <option value="breakfast">breakfast</option>
                  <option value="morning_snack">morning_snack</option>
                  <option value="lunch">lunch</option>
                  <option value="afternoon_snack">afternoon_snack</option>
                  <option value="dinner">dinner</option>
                  <option value="evening_snack">evening_snack</option>
                </select>
              </DevField>
              <DevField label="Grams" className="col-span-2">
                <input
                  type="number"
                  min="1"
                  max="5000"
                  value={quickFoodGrams}
                  onChange={(event) => setQuickFoodGrams(event.target.value)}
                  className={DEV_INPUT_CLASS}
                />
              </DevField>
            </div>
            <DevButton variant="primary" onClick={handleAddFood}>
              <Plus size={15} aria-hidden="true" />
              Add food
            </DevButton>
          </QuickRow>

          <QuickRow title="Cardio session">
            <div className="grid grid-cols-2 gap-2">
              <DevField label="Type">
                <select
                  value={quickCardioType}
                  onChange={(event) => setQuickCardioType(event.target.value)}
                  className={DEV_INPUT_CLASS}
                >
                  {QUICK_CARDIO_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </DevField>
              <DevField label="Duration (min)">
                <input
                  type="number"
                  min="1"
                  value={quickCardioDuration}
                  onChange={(event) =>
                    setQuickCardioDuration(event.target.value)
                  }
                  className={DEV_INPUT_CLASS}
                />
              </DevField>
              <DevField label="Intensity">
                <select
                  value={quickCardioIntensity}
                  onChange={(event) => {
                    const next = matchOption(INTENSITIES, event.target.value);
                    if (next) setQuickCardioIntensity(next);
                  }}
                  className={DEV_INPUT_CLASS}
                >
                  <option value="light">light</option>
                  <option value="moderate">moderate</option>
                  <option value="vigorous">vigorous</option>
                </select>
              </DevField>
              <DevField label="Effort tracking">
                <select
                  value={quickCardioEffort}
                  onChange={(event) => setQuickCardioEffort(event.target.value)}
                  className={DEV_INPUT_CLASS}
                >
                  <option value="intensity">intensity</option>
                  <option value="heartRate">heartRate</option>
                </select>
              </DevField>
              {quickCardioEffort === 'heartRate' ? (
                <DevField label="Avg HR (bpm)" className="col-span-2">
                  <input
                    type="number"
                    min="60"
                    max="220"
                    value={quickCardioHr}
                    onChange={(event) => setQuickCardioHr(event.target.value)}
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
              ) : null}
            </div>
            <DevButton variant="primary" onClick={handleAddCardio}>
              <Plus size={15} aria-hidden="true" />
              Add cardio
            </DevButton>
          </QuickRow>

          <QuickRow title="Training session">
            <div className="grid grid-cols-2 gap-2">
              <DevField label="Type">
                <select
                  value={quickTrainingType}
                  onChange={(event) => setQuickTrainingType(event.target.value)}
                  className={DEV_INPUT_CLASS}
                >
                  {(trainingTypeKeys.length
                    ? trainingTypeKeys
                    : ['trainingtype_1']
                  ).map((typeKey) => (
                    <option key={typeKey} value={typeKey}>
                      {userData.trainingType?.[typeKey]?.label ?? typeKey}
                    </option>
                  ))}
                </select>
              </DevField>
              <DevField label="Duration (hours)">
                <input
                  type="number"
                  min="0.25"
                  max="8"
                  step="0.25"
                  value={quickTrainingHours}
                  onChange={(event) =>
                    setQuickTrainingHours(event.target.value)
                  }
                  className={DEV_INPUT_CLASS}
                />
              </DevField>
              <DevField label="Intensity">
                <select
                  value={quickTrainingIntensity}
                  onChange={(event) => {
                    const next = matchOption(INTENSITIES, event.target.value);
                    if (next) setQuickTrainingIntensity(next);
                  }}
                  className={DEV_INPUT_CLASS}
                >
                  <option value="light">light</option>
                  <option value="moderate">moderate</option>
                  <option value="vigorous">vigorous</option>
                </select>
              </DevField>
              <DevField label="Effort tracking">
                <select
                  value={quickTrainingEffort}
                  onChange={(event) =>
                    setQuickTrainingEffort(event.target.value)
                  }
                  className={DEV_INPUT_CLASS}
                >
                  <option value="intensity">intensity</option>
                  <option value="heartRate">heartRate</option>
                </select>
              </DevField>
              {quickTrainingEffort === 'heartRate' ? (
                <DevField label="Avg HR (bpm)" className="col-span-2">
                  <input
                    type="number"
                    min="60"
                    max="220"
                    value={quickTrainingHr}
                    onChange={(event) => setQuickTrainingHr(event.target.value)}
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
              ) : null}
            </div>
            <DevButton variant="primary" onClick={handleAddTraining}>
              <Plus size={15} aria-hidden="true" />
              Add training
            </DevButton>
          </QuickRow>

          <QuickRow title="Measurements (today)">
            <div className="grid grid-cols-3 gap-2">
              <DevField label="Weight kg">
                <input
                  type="number"
                  step="0.1"
                  value={quickWeight}
                  onChange={(event) => setQuickWeight(event.target.value)}
                  className={DEV_INPUT_CLASS}
                />
              </DevField>
              <DevField label="Body fat %">
                <input
                  type="number"
                  step="0.1"
                  value={quickBodyFat}
                  onChange={(event) => setQuickBodyFat(event.target.value)}
                  className={DEV_INPUT_CLASS}
                />
              </DevField>
              <DevField label="Resting HR">
                <input
                  type="number"
                  value={quickRestingHr}
                  onChange={(event) => setQuickRestingHr(event.target.value)}
                  className={DEV_INPUT_CLASS}
                />
              </DevField>
            </div>
            <div className="flex flex-wrap gap-2">
              <DevButton variant="secondary" onClick={handleQuickWeight}>
                Add weigh-in
              </DevButton>
              <DevButton variant="secondary" onClick={handleQuickBodyFat}>
                Add body fat
              </DevButton>
              <DevButton variant="secondary" onClick={handleQuickRestingHr}>
                Add resting HR
              </DevButton>
            </div>
          </QuickRow>
        </div>
        <DevFeedback feedback={quickFeedback} />
      </DevCard>

      <DevCard
        title="Bulk generate"
        description="Deterministic history builder. Spreads entries across the last N days; add to current data or pair with a Backup undo from the header."
        right={
          <span className="rounded-full border border-accent-blue/40 bg-accent-blue/15 px-2 py-0.5 text-[10px] font-semibold text-accent-blue">
            {previewTotals.total.toLocaleString()} entries
          </span>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {BULK_PRESETS.map((preset) => (
              <DevButton
                key={preset.id}
                variant="secondary"
                onClick={() => setBulk(cloneJson(preset.options))}
              >
                <Sparkles size={14} aria-hidden="true" />
                {preset.label}
              </DevButton>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <DevField label="Days back (1–3650)">
              <input
                type="number"
                min="1"
                max="3650"
                value={bulk.days}
                onChange={(event) => updateBulk('days', event.target.value)}
                className={DEV_INPUT_CLASS}
              />
            </DevField>
            <DevField label="Seed">
              <input
                type="text"
                value={bulk.seed}
                onChange={(event) => updateBulk('seed', event.target.value)}
                className={DEV_INPUT_CLASS}
              />
            </DevField>
          </div>

          <div className="grid gap-2">
            <DevCard className="bg-surface/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <DevCheckbox
                  checked={bulk.steps.enabled}
                  onChange={(enabled) => updateGroup('steps', { enabled })}
                  label="Steps"
                />
                <span className="text-[11px] text-muted">
                  {previewTotals.steps} day entries
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <DevField label="Days with steps">
                  <input
                    type="number"
                    min="0"
                    value={bulk.steps.count}
                    onChange={(event) =>
                      updateGroup('steps', { count: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Source">
                  <select
                    value={bulk.steps.source}
                    onChange={(event) =>
                      updateGroup('steps', { source: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  >
                    <option value="healthConnect">healthConnect</option>
                    <option value="manual">manual</option>
                  </select>
                </DevField>
                <DevField label="Min steps">
                  <input
                    type="number"
                    min="0"
                    value={bulk.steps.minSteps}
                    onChange={(event) =>
                      updateGroup('steps', { minSteps: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Max steps">
                  <input
                    type="number"
                    min="0"
                    value={bulk.steps.maxSteps}
                    onChange={(event) =>
                      updateGroup('steps', { maxSteps: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
              </div>
              <DevCheckbox
                checked={bulk.steps.includeMetrics}
                onChange={(includeMetrics) =>
                  updateGroup('steps', { includeMetrics })
                }
                label="Include distance & floors"
              />
            </DevCard>

            <DevCard className="bg-surface/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <DevCheckbox
                  checked={bulk.cardio.enabled}
                  onChange={(enabled) => updateGroup('cardio', { enabled })}
                  label="Cardio sessions"
                />
                <span className="text-[11px] text-muted">
                  {previewTotals.cardio} sessions
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <DevField label="Count">
                  <input
                    type="number"
                    min="0"
                    value={bulk.cardio.count}
                    onChange={(event) =>
                      updateGroup('cardio', { count: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Min (min)">
                  <input
                    type="number"
                    min="5"
                    value={bulk.cardio.minDuration}
                    onChange={(event) =>
                      updateGroup('cardio', {
                        minDuration: event.target.value,
                      })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Max (min)">
                  <input
                    type="number"
                    min="5"
                    value={bulk.cardio.maxDuration}
                    onChange={(event) =>
                      updateGroup('cardio', {
                        maxDuration: event.target.value,
                      })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
              </div>
              <DevCheckbox
                checked={bulk.cardio.heartRateEffort}
                onChange={(heartRateEffort) =>
                  updateGroup('cardio', { heartRateEffort })
                }
                label="Some HR-effort sessions"
              />
            </DevCard>

            <DevCard className="bg-surface/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <DevCheckbox
                  checked={bulk.training.enabled}
                  onChange={(enabled) => updateGroup('training', { enabled })}
                  label="Training sessions"
                />
                <span className="text-[11px] text-muted">
                  {previewTotals.training} sessions
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <DevField label="Count">
                  <input
                    type="number"
                    min="0"
                    value={bulk.training.count}
                    onChange={(event) =>
                      updateGroup('training', { count: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Min (h)">
                  <input
                    type="number"
                    min="0.25"
                    step="0.25"
                    value={bulk.training.minHours}
                    onChange={(event) =>
                      updateGroup('training', { minHours: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Max (h)">
                  <input
                    type="number"
                    min="0.25"
                    step="0.25"
                    value={bulk.training.maxHours}
                    onChange={(event) =>
                      updateGroup('training', { maxHours: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
              </div>
              <DevCheckbox
                checked={bulk.training.heartRateEffort}
                onChange={(heartRateEffort) =>
                  updateGroup('training', { heartRateEffort })
                }
                label="Some HR-effort sessions"
              />
            </DevCard>

            <DevCard className="bg-surface/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <DevCheckbox
                  checked={bulk.food.enabled}
                  onChange={(enabled) => updateGroup('food', { enabled })}
                  label="Food entries"
                />
                <span className="text-[11px] text-muted">
                  {previewTotals.food.toLocaleString()} entries
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <DevField
                  label="Entries per day"
                  hint={`Up to ${Math.max(1, Math.min(5000, Math.floor(50000 / Math.max(1, normalizedPreview.days))))} for this day count.`}
                >
                  <input
                    type="number"
                    min="0"
                    value={bulk.food.perDay}
                    onChange={(event) =>
                      updateGroup('food', { perDay: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <div className="flex items-end pb-1 text-[11px] text-muted">
                  Total capped at 50,000 entries.
                </div>
              </div>
            </DevCard>

            <DevCard className="bg-surface/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <DevCheckbox
                  checked={bulk.weight.enabled}
                  onChange={(enabled) => updateGroup('weight', { enabled })}
                  label="Weigh-ins"
                />
                <span className="text-[11px] text-muted">
                  {previewTotals.weight} entries
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <DevField label="Count">
                  <input
                    type="number"
                    min="0"
                    value={bulk.weight.count}
                    onChange={(event) =>
                      updateGroup('weight', { count: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Trend kg/wk">
                  <input
                    type="number"
                    step="0.05"
                    value={bulk.weight.trendKgPerWeek}
                    onChange={(event) =>
                      updateGroup('weight', {
                        trendKgPerWeek: event.target.value,
                      })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Noise kg">
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    value={bulk.weight.noiseKg}
                    onChange={(event) =>
                      updateGroup('weight', { noiseKg: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
              </div>
            </DevCard>

            <DevCard className="bg-surface/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <DevCheckbox
                  checked={bulk.bodyFat.enabled}
                  onChange={(enabled) => updateGroup('bodyFat', { enabled })}
                  label="Body fat readings"
                />
                <span className="text-[11px] text-muted">
                  {previewTotals.bodyFat} entries
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <DevField label="Count">
                  <input
                    type="number"
                    min="0"
                    value={bulk.bodyFat.count}
                    onChange={(event) =>
                      updateGroup('bodyFat', { count: event.target.value })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Trend %/wk">
                  <input
                    type="number"
                    step="0.02"
                    value={bulk.bodyFat.trendPercentPerWeek}
                    onChange={(event) =>
                      updateGroup('bodyFat', {
                        trendPercentPerWeek: event.target.value,
                      })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
                <DevField label="Noise %">
                  <input
                    type="number"
                    step="0.02"
                    min="0"
                    value={bulk.bodyFat.noisePercent}
                    onChange={(event) =>
                      updateGroup('bodyFat', {
                        noisePercent: event.target.value,
                      })
                    }
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
              </div>
            </DevCard>

            <DevCard className="bg-surface/60 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <DevCheckbox
                  checked={bulk.heartRate.enabled}
                  onChange={(enabled) => updateGroup('heartRate', { enabled })}
                  label="Heart-rate readings"
                />
                <span className="text-[11px] text-muted">
                  {previewTotals.heartRate} entries
                </span>
              </div>
              <DevField label="Count">
                <input
                  type="number"
                  min="0"
                  max={normalizedPreview.days}
                  value={bulk.heartRate.count}
                  onChange={(event) =>
                    updateGroup('heartRate', { count: event.target.value })
                  }
                  className={DEV_INPUT_CLASS}
                />
              </DevField>
            </DevCard>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <DevStat label="Days" value={normalizedPreview.days} />
            <DevStat
              label="Entries"
              value={previewTotals.total.toLocaleString()}
            />
            <DevStat
              label="Foods"
              value={previewTotals.food.toLocaleString()}
              tone="blue"
            />
          </div>

          {lastStats ? (
            <p className="text-[11px] text-muted">
              Last run: {lastStats.totalEntries.toLocaleString()} entries across{' '}
              {lastStats.days} days in {lastStats.durationMs} ms.
            </p>
          ) : null}

          <DevConfirmButton
            label="Add to current data"
            confirmLabel="Add generated data"
            tone="primary"
            prompt={`Add ~${previewTotals.total.toLocaleString()} entries across the last ${normalizedPreview.days} days? Existing day-keyed entries in that range are overwritten; sessions and food append. A backup is saved first.`}
            onConfirm={handleBulkAdd}
            onResult={(result) => {
              if (result?.ok) {
                setBulkFeedback({
                  tone: 'ok',
                  text: `Added ${result.stats.totalEntries.toLocaleString()} entries across ${result.stats.days} days (${result.affectedDates.length} dated snapshots refreshed) in ${result.durationMs} ms.`,
                });
              } else {
                setBulkFeedback({
                  tone: 'error',
                  text: result?.error ?? 'Bulk add failed.',
                });
              }
            }}
          />
          <DevFeedback feedback={bulkFeedback} />
        </div>
      </DevCard>
    </div>
  );
};
