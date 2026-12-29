import React, { useEffect, useMemo } from 'react';
import { TrainingIcon } from '../../../../constants/appearance/appIcons.ts';
import {
  formatTimeOfDay12Hour,
  formatDurationLabel,
  normalizeTimeOfDay,
} from '../../../../utils/formatting/time.ts';
import {
  resolveTrainingMassFactor,
  resolveTrainingPricing,
} from '../../../../utils/calculations/calculations.ts';
import { describeTrainingTier } from '../../../../utils/formatting/burnTier.ts';
import { formatTrainingRate } from '../../../../utils/formatting/trainingRate.ts';
import { resolveTrainingSessionEpoc } from '../../../../utils/calculations/epoc.ts';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { TrainingTypeListModal } from '../lists/TrainingTypeListModal.tsx';
import { TrainingTypeEditorModal } from './TrainingTypeEditorModal.tsx';
import { getDefaultEnergyMapData } from '../../../../utils/data/storage.ts';
import {
  isHeartRateTrackingEnabled,
  normalizeSessionHeartRate,
} from '../../../../constants/health/heartRate.ts';
import { useShowHeartRateEffort } from '../../../../hooks/useShowHeartRateEffort.ts';
import {
  getTodayDateKey,
  normalizeDateKey,
} from '../../../../utils/data/dateKeys.ts';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import { ImportWorkoutButton } from '../../common/ImportWorkoutButton.tsx';
import { SessionDetailsSection } from '../../common/SessionDetailsSection.tsx';
import {
  BodyRegionChips,
  RpeField,
} from '../../common/TrainingEffortFields.tsx';
import { SessionEffortSection } from '../../common/SessionEffortSection.tsx';
import {
  describeHeartRateHint,
  describeIntensityHint,
  describeTimeHint,
} from '../../../../utils/formatting/sessionHints.ts';
import {
  SessionFieldHint,
  SessionFormSection,
  SessionFormShell,
  SessionPickerField,
} from '../../common/SessionFormShell.tsx';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { getSessionActiveHours } from '../../../../utils/sessions/sessionTiming.ts';
import type { Gender } from '../../../../types/primitives.ts';
import type {
  TrainingSession,
  TrainingTypeCatalog,
  SessionDraft,
  BodyRegionId,
} from '../../../../types/sessions.ts';
import type { PickerModalBaseProps } from '../../../../types/ui.ts';

type TrainingDraft = SessionDraft<TrainingSession>;

interface QuickTrainingModalProps extends PickerModalBaseProps {
  mode?: 'session' | 'favourite';
  trainingTypes?: TrainingTypeCatalog;
  customTrainingTypes?: TrainingTypeCatalog;
  session: TrainingDraft;
  onChange: (session: TrainingDraft) => void;
  onAddCustomTrainingType?: (type: {
    name: string;
    calories: number;
  }) => string;
  onDurationClick: () => void;
  onDeleteCustomTrainingType?: (typeKey: string) => void;
  onSave: () => void;
  userWeight?: number;
  userAge?: number;
  userGender?: Gender;
  onOpenFavourites?: () => void;
  onOpenInfo?: () => void;
  onStartTimePickerClick: () => void;
  showFavouritesButton?: boolean;
  isEditing?: boolean;
}

const DEFAULT_TRAINING_TYPE_CATALOG =
  getDefaultEnergyMapData().trainingType ?? {};
const FALLBACK_TRAINING_TYPE = 'trainingtype_1';
export const QuickTrainingModal = ({
  isOpen,
  isClosing,
  mode = 'session',
  trainingTypes,
  customTrainingTypes,
  session,
  onChange,
  onAddCustomTrainingType,
  onDeleteCustomTrainingType,
  onStartTimePickerClick,
  onDurationClick,
  onOpenFavourites,
  onOpenInfo,
  showFavouritesButton = false,
  userWeight,
  userAge,
  userGender,
  isEditing: isEditingProp,
  onCancel,
  onSave,
}: QuickTrainingModalProps) => {
  const store = useEnergyMapStore(
    (state) => ({
      trainingTypes: state.trainingTypes ?? {},
      trainingTypeOverrides: state.userData?.trainingType,
      userData: state.userData,
    }),
    shallow
  );
  const resolvedTrainingTypes = trainingTypes ?? store.trainingTypes;
  const resolvedCustomTrainingTypes = useMemo(() => {
    // Only non-preset overrides count as user-created training types.
    const raw = customTrainingTypes ?? store.trainingTypeOverrides;
    if (!raw || typeof raw !== 'object') {
      return {};
    }

    return Object.entries(raw).reduce<TrainingTypeCatalog>(
      (acc, [key, entry]) => {
        if (!DEFAULT_TRAINING_TYPE_CATALOG[key]) {
          acc[key] = entry;
        }
        return acc;
      },
      {}
    );
  }, [customTrainingTypes, store.trainingTypeOverrides]);
  const effortType = session?.effortType ?? 'intensity';
  const heartRateTracked = isHeartRateTrackingEnabled(store.userData);
  const showEffortChoice = useShowHeartRateEffort({
    isOpen,
    isClosing,
    usesHeartRate: effortType === 'heartRate',
    trackingEnabled: heartRateTracked,
  });
  const intensityValue = session?.intensity ?? 'moderate';
  const heartRateValue =
    session?.averageHeartRate === '' || session?.averageHeartRate == null
      ? ''
      : session?.averageHeartRate;

  const resolvedUserWeight = userWeight ?? store.userData?.weight;
  const resolvedUserAge = userAge ?? store.userData?.age;
  const resolvedUserGender = userGender ?? store.userData?.gender;
  const epocEnabled = store.userData?.epocEnabled ?? true;
  const isFavouriteMode = mode === 'favourite';
  const isEditing = Boolean(isEditingProp ?? session?.id != null);
  const headerTitle = isFavouriteMode
    ? 'Quick Training Favourite'
    : isEditing
      ? 'Edit Training Session'
      : 'Add Quick Training';
  const saveLabel = isFavouriteMode ? 'Save Favourite' : 'Save';
  const overlayClassName = isFavouriteMode ? 'z-80' : '';

  const sessionDateKey = normalizeDateKey(session?.date) ?? getTodayDateKey();
  const isPastSessionDate =
    !isFavouriteMode && sessionDateKey !== getTodayDateKey();
  const formattedSessionDate = isPastSessionDate
    ? formatDateLabel(sessionDateKey, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';
  const pseudoTrainingSession = useMemo((): TrainingDraft => {
    return {
      ...session,
      type: session?.type,
      date: sessionDateKey,
      effortType,
      intensity: intensityValue,
      averageHeartRate: effortType === 'heartRate' ? heartRateValue : '',
    };
  }, [session, sessionDateKey, effortType, heartRateValue, intensityValue]);

  // Same inputs as the breakdown: full userData (HR profile as of the session
  // date) with the form's profile overrides on top.
  const pricingUserData = useMemo(
    () => ({
      ...store.userData,
      weight: resolvedUserWeight,
      age: resolvedUserAge,
      gender: resolvedUserGender,
    }),
    [store.userData, resolvedUserWeight, resolvedUserAge, resolvedUserGender]
  );

  const pricing = useMemo(
    () =>
      resolveTrainingPricing(
        pseudoTrainingSession,
        pricingUserData,
        resolvedTrainingTypes
      ),
    [pseudoTrainingSession, pricingUserData, resolvedTrainingTypes]
  );
  const estimatedBurn = pricing.calories;

  const estimatedEpoc = useMemo(() => {
    const epoc = resolveTrainingSessionEpoc({
      session: pseudoTrainingSession,
      exerciseCalories: estimatedBurn,
      trainingType: resolvedTrainingTypes?.[session?.type ?? ''],
      userData: pricingUserData,
    });

    return Number(epoc?.totalCalories) || 0;
  }, [
    pseudoTrainingSession,
    estimatedBurn,
    resolvedTrainingTypes,
    session?.type,
    pricingUserData,
  ]);

  // One-line result of an "Import" from the watch (shown under the header).
  const [importNote, setImportNote] = React.useState<string | null>(null);
  const durationHours = getSessionActiveHours(session);
  const formattedDuration = formatDurationLabel(durationHours);
  const normalizedStartTime = useMemo(
    () => normalizeTimeOfDay(session?.startTime, '12:00'),
    [session?.startTime]
  );
  const formattedStartTime12h = useMemo(
    () => formatTimeOfDay12Hour(normalizedStartTime, '12:00 PM'),
    [normalizedStartTime]
  );

  const hasValidDuration = durationHours > 0;
  const hasValidHeartRate =
    effortType === 'heartRate'
      ? normalizeSessionHeartRate(heartRateValue) != null
      : true;
  const hasValidStartTime = /^([01]\d|2[0-3]):([0-5]\d)$/.test(
    String(session?.startTime ?? '').trim()
  );
  const canSave = hasValidDuration && hasValidHeartRate && hasValidStartTime;

  const units = useUnits();
  const selectedTraining = resolvedTrainingTypes?.[session?.type ?? ''] ?? null;
  const selectedCaloriesSummary = selectedTraining
    ? formatTrainingRate(selectedTraining.caloriesPerHour, {
        units,
        massFactor: resolveTrainingMassFactor(pricingUserData),
      })
    : 'Browse the full training library to find the best match.';

  const {
    isOpen: isTypePickerOpen,
    isClosing: isTypePickerClosing,
    open: openTypePicker,
    requestClose: requestTypePickerClose,
    forceClose: forceTypePickerClose,
  } = useAnimatedModal(false);
  const {
    isOpen: isCustomModalOpen,
    isClosing: isCustomModalClosing,
    open: openCustomModal,
    requestClose: requestCustomModalClose,
    forceClose: forceCustomModalClose,
  } = useAnimatedModal(false);
  const [customName, setCustomName] = React.useState('');
  const [customCalories, setCustomCalories] = React.useState<string | number>(
    ''
  );
  const resetCustomState = React.useCallback(() => {
    setCustomName('');
    setCustomCalories('');
  }, []);

  useEffect(() => {
    if (!isOpen) {
      forceTypePickerClose();
      forceCustomModalClose();
    }
  }, [forceCustomModalClose, forceTypePickerClose, isOpen]);

  useEffect(() => {
    if (!isCustomModalOpen && !isCustomModalClosing) {
      const timeout = setTimeout(() => {
        resetCustomState();
      }, 0);
      return () => clearTimeout(timeout);
    }
  }, [isCustomModalClosing, isCustomModalOpen, resetCustomState]);

  const handleTrainingTypeSelect = (typeKey: string) => {
    onChange({ ...session, type: typeKey });
    requestTypePickerClose();
  };

  const handleBodyRegionChange = (
    bodyRegion: BodyRegionId | null | undefined
  ) => {
    const next: TrainingDraft = { ...session };
    if (bodyRegion) {
      next.bodyRegion = bodyRegion;
    } else {
      delete next.bodyRegion;
    }
    onChange(next);
  };

  const handleOpenCustomTrainingModal = () => {
    resetCustomState();
    openCustomModal();
  };

  const customModalCanSave =
    Boolean(customName.trim()) &&
    Number.isFinite(Number(customCalories)) &&
    Number(customCalories) > 0;

  const handleCustomTrainingSave = () => {
    if (!customModalCanSave || !onAddCustomTrainingType) {
      return;
    }

    const newKey = onAddCustomTrainingType({
      name: customName,
      calories: Number(customCalories),
    });

    if (newKey) {
      handleTrainingTypeSelect(newKey);
    }

    requestCustomModalClose();
  };

  const handleCustomTrainingCancel = () => {
    requestCustomModalClose();
  };

  const handleDeleteCustomTrainingType = (typeKey: string) => {
    if (!onDeleteCustomTrainingType) {
      return;
    }

    onDeleteCustomTrainingType(typeKey);

    if (session?.type === typeKey) {
      onChange({ ...session, type: FALLBACK_TRAINING_TYPE });
    }
  };

  return (
    <>
      <SessionFormShell
        isOpen={isOpen}
        isClosing={isClosing}
        overlayClassName={overlayClassName}
        icon={TrainingIcon}
        iconClassName="text-accent-blue"
        title={headerTitle}
        dateLabel={formattedSessionDate}
        infoLabel="About training sessions"
        onOpenInfo={onOpenInfo}
        importAction={
          isFavouriteMode ? null : (
            <ImportWorkoutButton
              kind="training"
              session={session}
              onChange={onChange}
              dateKey={sessionDateKey}
              onNote={setImportNote}
            />
          )
        }
        importNote={importNote}
        onOpenFavourites={showFavouritesButton ? onOpenFavourites : null}
        estimate={{
          calories: estimatedBurn,
          epoc: epocEnabled ? estimatedEpoc : null,
          basis: describeTrainingTier(pricing),
        }}
        canSave={canSave}
        saveLabel={saveLabel}
        onCancel={onCancel}
        onSave={onSave}
      >
        <SessionFormSection title="Training type">
          <SessionPickerField
            value={selectedTraining?.label ?? 'Select training type'}
            detail={selectedCaloriesSummary}
            onClick={() => openTypePicker()}
          />
        </SessionFormSection>

        <SessionFormSection title="Time">
          <div className="grid grid-cols-2 gap-3">
            <SessionPickerField
              label="Start"
              value={formattedStartTime12h}
              onClick={onStartTimePickerClick}
              ariaLabel="Open start time picker"
            />
            <SessionPickerField
              label="Duration"
              value={hasValidDuration ? formattedDuration : 'Not set'}
              isEmpty={!hasValidDuration}
              onClick={onDurationClick}
              ariaLabel="Open duration picker"
            />
          </div>
          <SessionFieldHint>{describeTimeHint(epocEnabled)}</SessionFieldHint>
        </SessionFormSection>

        <SessionEffortSection
          session={session ?? {}}
          onChange={onChange}
          dateKey={sessionDateKey}
          allowHeartRate={showEffortChoice}
          showHeartRatePanel={heartRateTracked}
          intensityHint={describeIntensityHint({
            kind: 'training',
            intensity: intensityValue,
            tier: pricing.tier,
            epocEnabled,
          })}
          heartRateHint={describeHeartRateHint({
            kind: 'training',
            hasHeartRate: normalizeSessionHeartRate(heartRateValue) != null,
            tier: pricing.tier,
            epocEnabled,
          })}
        >
          <RpeField session={session} onChange={onChange} />
        </SessionEffortSection>

        <SessionFormSection title="Body region" optional>
          <BodyRegionChips
            value={session?.bodyRegion}
            onChange={handleBodyRegionChange}
          />
        </SessionFormSection>

        <SessionDetailsSection session={session ?? {}} onChange={onChange} />
      </SessionFormShell>

      <TrainingTypeListModal
        isOpen={isTypePickerOpen}
        isClosing={isTypePickerClosing}
        trainingTypes={resolvedTrainingTypes}
        customTrainingTypes={resolvedCustomTrainingTypes}
        selectedType={session?.type}
        onSelect={handleTrainingTypeSelect}
        onClose={requestTypePickerClose}
        onCreateCustomTrainingType={handleOpenCustomTrainingModal}
        onDeleteCustomTrainingType={handleDeleteCustomTrainingType}
      />

      <TrainingTypeEditorModal
        isOpen={isCustomModalOpen}
        isClosing={isCustomModalClosing}
        name={customName}
        calories={customCalories}
        onNameChange={setCustomName}
        onCaloriesChange={setCustomCalories}
        onCancel={handleCustomTrainingCancel}
        onSave={handleCustomTrainingSave}
        canSave={customModalCanSave}
      />
    </>
  );
};
