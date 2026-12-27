import { useState } from 'react';
import { ExternalLink, MousePointerClick } from 'lucide-react';
import { useEnergyMapStore } from '../../store/useEnergyMapStore.ts';
import {
  SCREEN_DEFINITIONS,
  SCREEN_KEYS,
} from '../../constants/navigation/screens.ts';
import {
  UNIT_PRESETS,
  applyUnitPreset,
  matchUnitPreset,
} from '../../constants/units/units.ts';
import { getTodayDateKey } from '../../utils/data/dateKeys.ts';
import {
  DevButton,
  DevCard,
  DevFeedback,
  DevField,
  DEV_INPUT_CLASS,
} from '../ui.tsx';
import type { ScreenKey } from '../../constants/navigation/screens.ts';
import type { UserData } from '../../types/userData.ts';
import type { DevFeedbackMessage } from '../ui.tsx';

/** What the orchestrator lets the Developer page drive. */
export interface DevActions {
  goToScreen?: (screenKey: ScreenKey) => void;
  setSelectedDate?: (dateKey: string) => void;
  /** Keyed by the ids in `MODAL_LAUNCHERS`. */
  modalOpeners?: Record<string, () => void>;
}

interface PresetRowProps {
  label: string;
  options: string[];
  value: string;
  onSelect: (option: string) => void;
}

const MODAL_LAUNCHERS = [
  { id: 'weightTracker', label: 'Weight Tracker' },
  { id: 'bodyFatTracker', label: 'Body Fat Tracker' },
  { id: 'stepTracker', label: 'Step Tracker' },
  { id: 'goal', label: 'Goal modal' },
  { id: 'macroPicker', label: 'Macro Picker' },
  { id: 'heartRateTracker', label: 'Heart Rate Tracker' },
  { id: 'phaseCreation', label: 'Phase Creation' },
  { id: 'notifications', label: 'Notifications center' },
  { id: 'calendar', label: 'Tracker calendar' },
  { id: 'mealEntryFlow', label: 'Meal entry flow (meal picker)' },
  { id: 'dailyNeatOverride', label: 'Daily NEAT override' },
  { id: 'adaptiveThermogenesis', label: 'Adaptive Thermogenesis' },
  { id: 'rollingEnergyBalance', label: 'Rolling Energy Balance' },
];

const THEME_KEYS = [
  'auto',
  'dark',
  'light',
  'amoled_dark',
  'forest',
  'dawn',
  'dusk',
  'midnight',
];
const BACKDROP_KEYS = ['spotlight', 'gradient', 'plain'];
const FONT_SCALE_KEYS = ['small', 'default', 'large', 'xlarge'];
const DENSITY_KEYS = ['compact', 'default', 'comfortable'];
const MOTION_KEYS = ['system', 'full', 'reduced', 'off'];

const PresetRow = ({ label, options, value, onSelect }: PresetRowProps) => (
  <div className="space-y-1.5">
    <p className="text-xs font-medium text-foreground/80">{label}</p>
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(option)}
            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors focus-ring pressable-inline ${
              active
                ? 'border-accent-blue/60 bg-accent-blue/20 text-accent-blue'
                : 'border-border bg-surface text-muted md:hover:text-foreground'
            }`}
          >
            {option}
          </button>
        );
      })}
    </div>
  </div>
);

export const LauncherPanel = ({
  devActions = null,
}: {
  devActions?: DevActions | null;
}) => {
  const userData = useEnergyMapStore((state) => state.userData);
  const [dateKey, setDateKey] = useState<string>(getTodayDateKey());
  const [feedback, setFeedback] = useState<DevFeedbackMessage | null>(null);

  const setField = <Field extends keyof UserData>(
    field: Field,
    value: UserData[Field]
  ) => {
    useEnergyMapStore.getState().handleUserDataChange(field, value);
    setFeedback({ tone: 'ok', text: `${field} → ${value}.` });
  };

  const unitPreset = matchUnitPreset(userData.unitPreferences);
  const modalOpeners = devActions?.modalOpeners ?? {};

  return (
    <div className="space-y-4">
      <DevCard
        title="Screens & dates"
        description="Closes Settings, then navigates. Screen order follows the user's Navigation setting."
      >
        {!devActions ? (
          <p className="text-xs text-muted">
            Launcher callbacks are not wired in this context.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {Object.values(SCREEN_KEYS).map((key) => (
                <DevButton
                  key={key}
                  variant="secondary"
                  onClick={() => devActions.goToScreen?.(key)}
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  {SCREEN_DEFINITIONS[key]?.label ?? key}
                </DevButton>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[160px] flex-1">
                <DevField label="Tracker selected date">
                  <input
                    type="date"
                    value={dateKey}
                    onChange={(event) => setDateKey(event.target.value)}
                    className={DEV_INPUT_CLASS}
                  />
                </DevField>
              </div>
              <DevButton
                variant="primary"
                onClick={() => devActions.setSelectedDate?.(dateKey)}
              >
                Open Tracker on date
              </DevButton>
            </div>
          </>
        )}
      </DevCard>

      <DevCard
        title="Modal launchers"
        description="Opens the real top-level modals over Settings; Back/Escape returns here. Uses the orchestrator's own openers."
      >
        {!devActions ? (
          <p className="text-xs text-muted">
            Launcher callbacks are not wired in this context.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {MODAL_LAUNCHERS.map((item) => {
              const opener = modalOpeners[item.id];
              return (
                <DevButton
                  key={item.id}
                  variant="secondary"
                  disabled={typeof opener !== 'function'}
                  onClick={() => opener?.()}
                  className="justify-start"
                >
                  <MousePointerClick size={14} aria-hidden="true" />
                  {item.label}
                </DevButton>
              );
            })}
          </div>
        )}
        {!devActions
          ? null
          : Object.keys(modalOpeners).length === 0 && (
              <p className="text-xs text-muted">
                No openers were registered by this build.
              </p>
            )}
      </DevCard>

      <DevCard
        title="Appearance, motion & units presets"
        description="Writes through handleUserDataChange so every surface updates live."
      >
        <PresetRow
          label="Theme"
          options={THEME_KEYS}
          value={userData.theme ?? 'auto'}
          onSelect={(value) => setField('theme', value)}
        />
        <PresetRow
          label="Backdrop"
          options={BACKDROP_KEYS}
          value={userData.backdropStyle ?? 'spotlight'}
          onSelect={(value) => setField('backdropStyle', value)}
        />
        <PresetRow
          label="Text size"
          options={FONT_SCALE_KEYS}
          value={userData.fontScale ?? 'default'}
          onSelect={(value) => setField('fontScale', value)}
        />
        <PresetRow
          label="Density"
          options={DENSITY_KEYS}
          value={userData.uiDensity ?? 'default'}
          onSelect={(value) => setField('uiDensity', value)}
        />
        <PresetRow
          label="Animations"
          options={MOTION_KEYS}
          value={userData.motionPreference ?? 'system'}
          onSelect={(value) => setField('motionPreference', value)}
        />
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-foreground/80">
            Unit preset
            {unitPreset ? ` (current: ${unitPreset})` : ' (custom mix)'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {UNIT_PRESETS.map((preset) => (
              <button
                key={preset.key}
                type="button"
                aria-pressed={unitPreset === preset.key}
                onClick={() =>
                  setField(
                    'unitPreferences',
                    applyUnitPreset(userData.unitPreferences, preset.key)
                  )
                }
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors focus-ring pressable-inline ${
                  unitPreset === preset.key
                    ? 'border-accent-blue/60 bg-accent-blue/20 text-accent-blue'
                    : 'border-border bg-surface text-muted md:hover:text-foreground'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
        <DevFeedback feedback={feedback} />
      </DevCard>
    </div>
  );
};
