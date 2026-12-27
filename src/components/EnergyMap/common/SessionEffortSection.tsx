import { HeartRatePickerModal } from '../modals/pickers/HeartRatePickerModal.tsx';
import { SegmentedToggle } from './SegmentedToggle.tsx';
import {
  SessionFieldHint,
  SessionFormSection,
  SessionPickerField,
} from './SessionFormShell.tsx';
import { SessionHeartRatePanel } from './SessionHeartRatePanel.tsx';
import { SmoothHeight } from './SmoothHeight.tsx';
import { useAnimatedModal } from '../../../hooks/useAnimatedModal.ts';
import { EFFORT_TYPE_HINT } from '../../../utils/formatting/sessionHints.ts';
import {
  applyManualHeartRate,
  clearHeartRateFields,
} from '../../../utils/calculations/sessionHeartRate.ts';
import type { ReactNode } from 'react';
import type { DateKey } from '../../../types/primitives.ts';
import type {
  EffortType,
  Intensity,
  SessionDraft,
} from '../../../types/sessions.ts';
import type { SegmentedOption } from './SegmentedToggle.tsx';

interface SessionEffortSectionProps {
  session: SessionDraft;
  onChange: (session: SessionDraft) => void;
  dateKey?: DateKey;
  allowHeartRate: boolean;
  showHeartRatePanel?: boolean;
  intensityHint: ReactNode;
  heartRateHint?: ReactNode;
  children?: ReactNode;
}

const EFFORT_TYPE_OPTIONS: SegmentedOption<EffortType>[] = [
  { id: 'intensity', label: 'Intensity' },
  { id: 'heartRate', label: 'Average heart rate' },
];
const INTENSITY_OPTIONS: SegmentedOption<Intensity>[] = [
  { id: 'light', label: 'Light' },
  { id: 'moderate', label: 'Moderate' },
  { id: 'vigorous', label: 'Vigorous' },
];

/**
 * How hard the session was: an intensity level, or an average heart rate when
 * `allowHeartRate`. `children` go under the levels and share their mode.
 */
export const SessionEffortSection = ({
  session,
  onChange,
  dateKey,
  allowHeartRate,
  showHeartRatePanel,
  intensityHint,
  heartRateHint,
  children,
}: SessionEffortSectionProps) => {
  const heartRatePicker = useAnimatedModal(false);
  const effortType = session.effortType ?? 'intensity';
  const intensity = session.intensity ?? 'moderate';
  const heartRate = Number(session.averageHeartRate) || null;

  const handleEffortTypeChange = (nextType: EffortType) => {
    if (nextType === effortType) {
      return;
    }
    onChange(
      nextType === 'heartRate'
        ? {
            ...session,
            effortType: 'heartRate',
            averageHeartRate: session.averageHeartRate ?? '',
          }
        : {
            ...clearHeartRateFields(session),
            effortType: 'intensity',
            intensity,
            averageHeartRate: '',
          }
    );
  };

  const handleIntensityChange = (nextIntensity: Intensity) => {
    // Picking a level replaces the RPE that was standing in for it.
    const next = { ...session, intensity: nextIntensity };
    delete next.rpe;
    onChange(next);
  };

  const handleHeartRateSave = (bpm: number) => {
    // A typed average replaces the wearable's (and its peak / zone time).
    onChange(applyManualHeartRate(session, bpm));
    heartRatePicker.requestClose();
  };

  return (
    <SessionFormSection title="Effort">
      {allowHeartRate && (
        <div className="mb-3">
          <SegmentedToggle
            ariaLabel="Effort tracking"
            options={EFFORT_TYPE_OPTIONS}
            value={effortType}
            onChange={handleEffortTypeChange}
          />
          <SessionFieldHint>{EFFORT_TYPE_HINT}</SessionFieldHint>
        </div>
      )}
      <SmoothHeight swapKey={effortType}>
        {effortType === 'intensity' ? (
          <div className="space-y-3">
            <div>
              <SegmentedToggle
                ariaLabel="Intensity level"
                options={INTENSITY_OPTIONS}
                value={intensity}
                onChange={handleIntensityChange}
              />
              <SessionFieldHint>{intensityHint}</SessionFieldHint>
            </div>
            {children}
          </div>
        ) : (
          <>
            <SessionPickerField
              value={heartRate == null ? 'Not set' : `${heartRate} bpm`}
              isEmpty={heartRate == null}
              onClick={heartRatePicker.open}
              ariaLabel="Open average heart rate picker"
              hint={heartRateHint}
            />
            {showHeartRatePanel && (
              <SessionHeartRatePanel session={session} dateKey={dateKey} />
            )}
          </>
        )}
      </SmoothHeight>

      <HeartRatePickerModal
        isOpen={heartRatePicker.isOpen}
        isClosing={heartRatePicker.isClosing}
        value={session.averageHeartRate ?? ''}
        onCancel={heartRatePicker.requestClose}
        onSave={handleHeartRateSave}
      />
    </SessionFormSection>
  );
};
