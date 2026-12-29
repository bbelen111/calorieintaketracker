import React from 'react';
import { CardioIcon } from '../../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { CardioTypeListModal } from '../lists/CardioTypeListModal.tsx';
import { CustomCardioTypeModal } from './CustomCardioTypeModal.tsx';
import { DurationPickerModal } from '../pickers/DurationPickerModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { resolveCardioPricing } from '../../../../utils/calculations/calculations.ts';
import { resolveCardioSessionEpoc } from '../../../../utils/calculations/epoc.ts';
import {
  formatDurationLabel,
  formatTimeOfDay12Hour,
  normalizeTimeOfDay,
} from '../../../../utils/formatting/time.ts';
import { describeCardioTier } from '../../../../utils/formatting/burnTier.ts';
import { isStepBasedCardioType } from '../../../../utils/calculations/steps.ts';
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
import { CardioMetricFields } from '../../common/CardioMetricFields.tsx';
import { SessionDetailsSection } from '../../common/SessionDetailsSection.tsx';
import { SessionStepsCard } from '../../common/SessionStepsCard.tsx';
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
import {
  applySessionTimingEdit,
  getSessionActiveMinutes,
  getSessionActiveSeconds,
  minutesToSeconds,
} from '../../../../utils/sessions/sessionTiming.ts';
import type { Gender } from '../../../../types/primitives.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  Intensity,
  SessionDraft,
} from '../../../../types/sessions.ts';
import type { PickerModalBaseProps } from '../../../../types/ui.ts';

type CardioDraft = SessionDraft<CardioSession>;

interface QuickCardioModalProps extends PickerModalBaseProps {
  mode?: 'session' | 'favourite';
  cardioTypes?: CardioTypeCatalog;
  customCardioTypes?: CardioTypeCatalog;
  session: CardioDraft;
  onChange: (session: CardioDraft) => void;
  onAddCustomCardioType?: (type: {
    label: string;
    met: Record<Intensity, number>;
  }) => string;
  onDeleteCustomCardioType?: (typeKey: string) => void;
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

export const QuickCardioModal = ({
  isOpen,
  isClosing,
  cardioTypes,
  customCardioTypes,
  onAddCustomCardioType,
  onDeleteCustomCardioType,
  session,
  onChange,
  onCancel,
  onSave,
  userWeight,
  userAge,
  userGender,
  onOpenFavourites,
  onOpenInfo,
  onStartTimePickerClick,
  showFavouritesButton = false,
  mode = 'session',
  isEditing: isEditingProp,
}: QuickCardioModalProps) => {
  const {
    cardioTypes: storeCardioTypes,
    customCardioTypes: storeCustomTypes,
    userData,
  } = useEnergyMapStore(
    (state) => ({
      cardioTypes: state.cardioTypes,
      customCardioTypes: state.userData?.customCardioTypes,
      userData: state.userData,
    }),
    shallow
  );
  const resolvedCardioTypes = cardioTypes ?? storeCardioTypes;
  const resolvedCustomCardioTypes = customCardioTypes ?? storeCustomTypes;
  const resolvedUserWeight = userWeight ?? userData?.weight;
  const resolvedUserAge = userAge ?? userData?.age;
  const resolvedUserGender = userGender ?? userData?.gender;
  const epocEnabled = userData?.epocEnabled ?? true;
  const effortType = session.effortType ?? 'intensity';
  const isEditing = Boolean(isEditingProp ?? session?.id != null);
  const isFavouriteMode = mode === 'favourite';
  const headerTitle = isFavouriteMode
    ? 'Quick Cardio Favourite'
    : isEditing
      ? 'Edit Cardio Session'
      : 'Add Quick Cardio';
  const saveLabel = isFavouriteMode ? 'Save Favourite' : 'Save';
  const overlayClassName = isFavouriteMode ? 'z-80' : '';
  // The estimate prices with the same inputs the breakdown will: the full
  // userData (HR profile as of the session date -> zones, VO2 max) with the
  // form's profile overrides on top.
  const pricingUserData = React.useMemo(
    () => ({
      ...userData,
      weight: resolvedUserWeight,
      age: resolvedUserAge,
      gender: resolvedUserGender,
    }),
    [userData, resolvedUserWeight, resolvedUserAge, resolvedUserGender]
  );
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
  const pricedSession = React.useMemo(
    () => ({ ...session, date: sessionDateKey }),
    [session, sessionDateKey]
  );
  const pricing = React.useMemo(
    () =>
      resolveCardioPricing(pricedSession, pricingUserData, resolvedCardioTypes),
    [pricedSession, pricingUserData, resolvedCardioTypes]
  );
  const estimatedBurn = pricing.calories;
  const estimatedEpoc = React.useMemo(() => {
    const epoc = resolveCardioSessionEpoc({
      session: pricedSession,
      exerciseCalories: estimatedBurn,
      cardioType: resolvedCardioTypes?.[session?.type ?? ''],
      userData: pricingUserData,
    });

    return Number(epoc?.totalCalories) || 0;
  }, [
    pricedSession,
    estimatedBurn,
    resolvedCardioTypes,
    session?.type,
    pricingUserData,
  ]);
  // One-line result of an "Import" from the watch (shown under the header).
  const [importNote, setImportNote] = React.useState<string | null>(null);
  const hasValidDuration = getSessionActiveSeconds(session) > 0;
  const hasValidStartTime = /^([01]\d|2[0-3]):([0-5]\d)$/.test(
    String(session?.startTime ?? '').trim()
  );
  const hasValidHeartRate =
    effortType === 'heartRate'
      ? normalizeSessionHeartRate(session.averageHeartRate) != null
      : true;
  const canSave = hasValidDuration && hasValidHeartRate && hasValidStartTime;
  const heartRateTracked = isHeartRateTrackingEnabled(userData);
  const showEffortChoice = useShowHeartRateEffort({
    isOpen,
    isClosing,
    usesHeartRate: effortType === 'heartRate',
    trackingEnabled: heartRateTracked,
  });
  const sessionDurationMinutes = Math.round(getSessionActiveMinutes(session));
  const normalizedStartTime = React.useMemo(
    () => normalizeTimeOfDay(session.startTime, '12:00'),
    [session.startTime]
  );

  const formattedStartTime12h = React.useMemo(
    () => formatTimeOfDay12Hour(normalizedStartTime, '12:00 PM'),
    [normalizedStartTime]
  );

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
  const {
    isOpen: isDurationPickerOpen,
    isClosing: isDurationPickerClosing,
    open: openDurationPicker,
    requestClose: requestDurationPickerClose,
    forceClose: forceDurationPickerClose,
  } = useAnimatedModal(false);
  const [customName, setCustomName] = React.useState('');
  const [customMetLight, setCustomMetLight] = React.useState('');
  const [customMetModerate, setCustomMetModerate] = React.useState('');
  const [customMetVigorous, setCustomMetVigorous] = React.useState('');
  const resetCustomState = React.useCallback(() => {
    setCustomName('');
    setCustomMetLight('');
    setCustomMetModerate('');
    setCustomMetVigorous('');
  }, []);
  const selectedCardio = resolvedCardioTypes?.[session?.type ?? ''] ?? null;
  const formatMetValue = (value: unknown) =>
    typeof value === 'number' ? value.toFixed(1) : '--';
  const selectedMetSummary = selectedCardio
    ? `Light ${formatMetValue(selectedCardio.met?.light)} • Moderate ${formatMetValue(
        selectedCardio.met?.moderate
      )} • Vigorous ${formatMetValue(selectedCardio.met?.vigorous)} METs`
    : 'Browse the full cardio library to find the best match.';

  const handleCardioTypeSelect = (typeKey: string) => {
    const nextType = resolvedCardioTypes?.[typeKey] ?? null;
    const isStepBased = isStepBasedCardioType(typeKey, nextType);
    onChange({
      ...session,
      type: typeKey,
      stepOverlapEnabled: isStepBased
        ? (session.stepOverlapEnabled ?? true)
        : false,
    });
    requestTypePickerClose();
  };

  React.useEffect(() => {
    if (!isOpen) {
      forceTypePickerClose();
      forceCustomModalClose();
      forceDurationPickerClose();
    }
  }, [
    forceCustomModalClose,
    forceDurationPickerClose,
    forceTypePickerClose,
    isOpen,
  ]);

  React.useEffect(() => {
    if (!isCustomModalOpen && !isCustomModalClosing) {
      resetCustomState();
    }
  }, [isCustomModalClosing, isCustomModalOpen, resetCustomState]);

  const handleDurationPickerChange = React.useCallback(
    (minutes: number) => {
      if (!Number.isFinite(minutes)) {
        return;
      }

      // Re-confirming the shown minutes keeps an import's exact seconds.
      if (sessionDurationMinutes === minutes) {
        return;
      }

      onChange(
        applySessionTimingEdit(session, {
          activeDurationSeconds: minutesToSeconds(minutes),
        })
      );
    },
    [onChange, session, sessionDurationMinutes]
  );

  const handleDurationPickerSave = React.useCallback(
    (minutes: number) => {
      handleDurationPickerChange(minutes);
      requestDurationPickerClose();
    },
    [handleDurationPickerChange, requestDurationPickerClose]
  );

  const handleOpenCustomCardioModal = () => {
    resetCustomState();
    openCustomModal();
  };

  const customModalCanSave =
    Boolean(customName.trim()) &&
    [customMetLight, customMetModerate, customMetVigorous].every((value) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0;
    });

  const handleCustomCardioSave = () => {
    if (!customModalCanSave || !onAddCustomCardioType) {
      return;
    }

    const newKey = onAddCustomCardioType({
      label: customName,
      met: {
        light: Number(customMetLight),
        moderate: Number(customMetModerate),
        vigorous: Number(customMetVigorous),
      },
    });

    if (newKey) {
      handleCardioTypeSelect(newKey);
    }

    requestCustomModalClose();
  };

  const handleCustomCardioCancel = () => {
    requestCustomModalClose();
  };

  const handleDeleteCustomCardioType = (typeKey: string) => {
    if (!onDeleteCustomCardioType) {
      return;
    }

    const alternativeType =
      Object.keys(resolvedCardioTypes ?? {}).filter(
        (key) => key !== typeKey
      )[0] ?? 'treadmill_walk';
    onDeleteCustomCardioType(typeKey);

    if (session.type === typeKey) {
      onChange({ ...session, type: alternativeType });
    }
  };

  return (
    <>
      <SessionFormShell
        isOpen={isOpen}
        isClosing={isClosing}
        overlayClassName={overlayClassName}
        icon={CardioIcon}
        iconClassName="text-accent-red"
        title={headerTitle}
        dateLabel={formattedSessionDate}
        infoLabel="About cardio sessions"
        onOpenInfo={onOpenInfo}
        importAction={
          isFavouriteMode ? null : (
            <ImportWorkoutButton
              kind="cardio"
              session={session}
              onChange={onChange}
              dateKey={sessionDateKey}
              cardioTypes={resolvedCardioTypes}
              onNote={setImportNote}
            />
          )
        }
        importNote={importNote}
        onOpenFavourites={showFavouritesButton ? onOpenFavourites : null}
        estimate={{
          calories: estimatedBurn,
          epoc: epocEnabled ? estimatedEpoc : null,
          basis: describeCardioTier(pricing),
        }}
        canSave={canSave}
        saveLabel={saveLabel}
        onCancel={onCancel}
        onSave={onSave}
      >
        <SessionFormSection title="Cardio type">
          <SessionPickerField
            value={selectedCardio?.label ?? 'Select cardio type'}
            detail={selectedMetSummary}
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
              value={
                hasValidDuration
                  ? formatDurationLabel(sessionDurationMinutes / 60)
                  : 'Not set'
              }
              isEmpty={!hasValidDuration}
              onClick={openDurationPicker}
              ariaLabel="Open duration picker"
            />
          </div>
          <SessionFieldHint>{describeTimeHint(epocEnabled)}</SessionFieldHint>
        </SessionFormSection>

        <SessionEffortSection
          session={session}
          onChange={onChange}
          dateKey={sessionDateKey}
          allowHeartRate={showEffortChoice}
          showHeartRatePanel={heartRateTracked}
          intensityHint={describeIntensityHint({
            kind: 'cardio',
            intensity: session.intensity ?? 'moderate',
            tier: pricing.tier,
            epocEnabled,
          })}
          heartRateHint={describeHeartRateHint({
            kind: 'cardio',
            hasHeartRate:
              normalizeSessionHeartRate(session.averageHeartRate) != null,
            tier: pricing.tier,
            epocEnabled,
          })}
        />

        {isStepBasedCardioType(session.type, selectedCardio) && (
          <SessionStepsCard
            session={session}
            onChange={onChange}
            cardioTypes={resolvedCardioTypes}
            userData={pricingUserData}
            allowManual={!isFavouriteMode}
          />
        )}

        <SessionDetailsSection session={session} onChange={onChange}>
          <CardioMetricFields
            session={session}
            onChange={onChange}
            cardioType={selectedCardio}
          />
        </SessionDetailsSection>
      </SessionFormShell>

      <DurationPickerModal
        isOpen={isDurationPickerOpen}
        isClosing={isDurationPickerClosing}
        mode="minutes"
        title="Cardio Duration"
        minutes={sessionDurationMinutes}
        onCancel={requestDurationPickerClose}
        onSave={handleDurationPickerSave}
      />

      <CardioTypeListModal
        isOpen={isTypePickerOpen}
        isClosing={isTypePickerClosing}
        cardioTypes={resolvedCardioTypes}
        customCardioTypes={resolvedCustomCardioTypes}
        selectedType={session.type}
        onSelect={handleCardioTypeSelect}
        onClose={requestTypePickerClose}
        onCreateCustomCardioType={handleOpenCustomCardioModal}
        onDeleteCustomCardioType={handleDeleteCustomCardioType}
      />

      <CustomCardioTypeModal
        isOpen={isCustomModalOpen}
        isClosing={isCustomModalClosing}
        name={customName}
        metLight={customMetLight}
        metModerate={customMetModerate}
        metVigorous={customMetVigorous}
        onNameChange={setCustomName}
        onMetLightChange={setCustomMetLight}
        onMetModerateChange={setCustomMetModerate}
        onMetVigorousChange={setCustomMetVigorous}
        onCancel={handleCustomCardioCancel}
        onSave={handleCustomCardioSave}
        canSave={customModalCanSave}
      />
    </>
  );
};
