import React from 'react';
import { Save, Star, ChevronsUpDown, Info } from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { ModalShell } from '../../common/ModalShell';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal';
import { CardioTypeListModal } from '../lists/CardioTypeListModal';
import { CustomCardioTypeModal } from './CustomCardioTypeModal';
import { DurationPickerModal } from '../pickers/DurationPickerModal';
import { HeartRatePickerModal } from '../pickers/HeartRatePickerModal';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import { calculateCardioCalories } from '../../../../utils/calculations/calculations';
import { resolveCardioSessionEpoc } from '../../../../utils/calculations/epoc';
import {
  formatTimeOfDay12Hour,
  normalizeTimeOfDay,
  roundDurationHours,
} from '../../../../utils/formatting/time';
import { isStepBasedCardioType } from '../../../../utils/calculations/steps';
import {
  isHeartRateTrackingEnabled,
  normalizeSessionHeartRate,
} from '../../../../constants/health/heartRate';
import { useShowHeartRateEffort } from '../../../../hooks/useShowHeartRateEffort';
import {
  applyManualHeartRate,
  clearHeartRateFields,
} from '../../../../utils/calculations/sessionHeartRate';
import { getTodayDateKey } from '../../../../utils/data/dateKeys';
import { formatDateLabel } from '../../../../utils/measurements/weight';
import { SessionHeartRatePanel } from '../../common/SessionHeartRatePanel';
import { ImportWorkoutButton } from '../../common/ImportWorkoutButton';
import { SegmentedToggle } from '../../common/SegmentedToggle';
import { SmoothHeight } from '../../common/SmoothHeight';
import { useUnits } from '../../../../hooks/useUnits';

const EFFORT_TYPE_OPTIONS = [
  { id: 'intensity', label: 'Intensity' },
  { id: 'heartRate', label: 'Average Heart Rate' },
];
const INTENSITY_OPTIONS = [
  { id: 'light', label: 'Light' },
  { id: 'moderate', label: 'Moderate' },
  { id: 'vigorous', label: 'Vigorous' },
];

export const CardioModal = ({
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
}) => {
  const units = useUnits();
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
    ? 'Add Favourite Cardio Session'
    : isEditing
      ? 'Edit Cardio Session'
      : 'Add Cardio Session';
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
  const sessionDateKey = session?.date || getTodayDateKey();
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
  const estimatedBurn = calculateCardioCalories(
    pricedSession,
    pricingUserData,
    resolvedCardioTypes
  );
  const estimatedEpoc = React.useMemo(() => {
    const epoc = resolveCardioSessionEpoc({
      session: pricedSession,
      exerciseCalories: estimatedBurn,
      cardioType: resolvedCardioTypes?.[session?.type],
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
  const [importNote, setImportNote] = React.useState(null);
  const hasValidDuration =
    Number.isFinite(Number(session.duration)) && Number(session.duration) > 0;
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
  const intensityValue = session.intensity ?? 'moderate';
  const heartRateValue =
    session.averageHeartRate === '' || session.averageHeartRate == null
      ? ''
      : session.averageHeartRate;
  const sessionDurationMinutes = React.useMemo(() => {
    const numeric = Number(session.duration);
    return Number.isFinite(numeric) ? numeric : 0;
  }, [session.duration]);

  const sessionDurationHours = React.useMemo(() => {
    return sessionDurationMinutes / 60;
  }, [sessionDurationMinutes]);

  const normalizedStartTime = React.useMemo(
    () => normalizeTimeOfDay(session.startTime, '12:00'),
    [session.startTime]
  );

  const formattedStartTime12h = React.useMemo(
    () => formatTimeOfDay12Hour(normalizedStartTime, '12:00 PM'),
    [normalizedStartTime]
  );

  const formattedSessionDuration = React.useMemo(() => {
    if (session.duration === '') return '--';
    if (sessionDurationMinutes < 60) {
      return `${sessionDurationMinutes} min`;
    }
    const roundedHours = roundDurationHours(sessionDurationHours);
    return `${roundedHours.toFixed(1)}hrs`;
  }, [session.duration, sessionDurationMinutes, sessionDurationHours]);

  const formattedSessionDurationMinutes = React.useMemo(() => {
    if (session.duration === '' || sessionDurationMinutes < 60) {
      return null;
    }
    return `~${sessionDurationMinutes} min`;
  }, [session.duration, sessionDurationMinutes]);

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
  const {
    isOpen: isHeartRatePickerOpen,
    isClosing: isHeartRatePickerClosing,
    open: openHeartRatePicker,
    requestClose: requestHeartRatePickerClose,
    forceClose: forceHeartRatePickerClose,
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
  const selectedCardio = resolvedCardioTypes?.[session.type] ?? null;
  const showStepOverlapToggle = isStepBasedCardioType(
    session.type,
    selectedCardio
  );
  const stepOverlapEnabled = showStepOverlapToggle
    ? (session.stepOverlapEnabled ?? true)
    : false;
  const formatMetValue = (value) =>
    typeof value === 'number' ? value.toFixed(1) : '--';
  const selectedMetSummary = selectedCardio
    ? `Light ${formatMetValue(selectedCardio.met?.light)} • Moderate ${formatMetValue(
        selectedCardio.met?.moderate
      )} • Vigorous ${formatMetValue(selectedCardio.met?.vigorous)} METs`
    : 'Browse the full cardio library to find the best match.';

  const handleCardioTypeSelect = (typeKey) => {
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

  const handleStepOverlapToggle = () => {
    if (!showStepOverlapToggle) {
      return;
    }

    onChange({
      ...session,
      stepOverlapEnabled: !stepOverlapEnabled,
    });
  };

  React.useEffect(() => {
    if (!isOpen) {
      forceTypePickerClose();
      forceCustomModalClose();
      forceDurationPickerClose();
      forceHeartRatePickerClose();
    }
  }, [
    forceCustomModalClose,
    forceDurationPickerClose,
    forceHeartRatePickerClose,
    forceTypePickerClose,
    isOpen,
  ]);

  React.useEffect(() => {
    if (!isCustomModalOpen && !isCustomModalClosing) {
      resetCustomState();
    }
  }, [isCustomModalClosing, isCustomModalOpen, resetCustomState]);

  const handleDurationPickerChange = React.useCallback(
    (minutes) => {
      if (!Number.isFinite(minutes)) {
        return;
      }

      const currentValue = Number(session.duration);
      if (
        session.duration !== '' &&
        Number.isFinite(currentValue) &&
        currentValue === minutes
      ) {
        return;
      }

      onChange({ ...session, duration: minutes });
    },
    [onChange, session]
  );

  const handleDurationPickerSave = React.useCallback(
    (minutes) => {
      handleDurationPickerChange(minutes);
      requestDurationPickerClose();
    },
    [handleDurationPickerChange, requestDurationPickerClose]
  );

  const handleEffortTypeChange = (nextType) => {
    if (nextType === effortType) {
      return;
    }

    if (nextType === 'heartRate') {
      onChange({
        ...session,
        effortType: 'heartRate',
        averageHeartRate: session.averageHeartRate ?? '',
      });
      return;
    }

    onChange({
      ...clearHeartRateFields(session),
      effortType: 'intensity',
      intensity: session.intensity ?? 'moderate',
      averageHeartRate: '',
    });
  };

  const handleIntensityChange = (nextIntensity) => {
    if (nextIntensity === intensityValue) {
      return;
    }

    onChange({ ...session, intensity: nextIntensity });
  };

  const handleHeartRatePickerSave = React.useCallback(
    (bpm) => {
      // A typed average replaces the wearable's (and its peak / zone time).
      onChange(applyManualHeartRate(session, bpm));
      requestHeartRatePickerClose();
    },
    [onChange, session, requestHeartRatePickerClose]
  );

  const formattedHeartRate = React.useMemo(() => {
    const numeric = Number(heartRateValue);
    if (heartRateValue === '' || !Number.isFinite(numeric) || numeric <= 0) {
      return '--';
    }
    return `${numeric} bpm`;
  }, [heartRateValue]);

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

  const handleDeleteCustomCardioType = (typeKey) => {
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
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        contentClassName="p-6 max-w-md w-full"
        overlayClassName={overlayClassName}
      >
        <div className="flex flex-wrap items-center justify-between mb-4 gap-x-3 gap-y-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="text-foreground font-bold text-xl">
                {headerTitle}
              </h3>
              <button
                type="button"
                onClick={() => onOpenInfo?.()}
                aria-label="About cardio sessions"
                className="p-1 rounded-md text-muted md:hover:text-foreground transition-all pressable-inline focus-ring"
              >
                <Info size={18} />
              </button>
            </div>
            {isPastSessionDate && formattedSessionDate && (
              <p className="text-xs font-medium text-accent-blue mt-0.5">
                {formattedSessionDate}
              </p>
            )}
          </div>
          {/* Wraps under the title on narrow screens, staying side by side. */}
          <div className="ml-auto flex items-center gap-2">
            {!isFavouriteMode && (
              <ImportWorkoutButton
                kind="cardio"
                session={session}
                onChange={onChange}
                dateKey={sessionDateKey}
                cardioTypes={resolvedCardioTypes}
                onNote={setImportNote}
              />
            )}
            {showFavouritesButton && typeof onOpenFavourites === 'function' && (
              <button
                type="button"
                onClick={onOpenFavourites}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-foreground transition-colors press-feedback focus-ring md:hover:border-accent-amber"
              >
                <Star size={14} />
                Favourites
              </button>
            )}
          </div>
        </div>
        {importNote && (
          <p aria-live="polite" className="-mt-2 mb-3 text-xs text-muted">
            {importNote}
          </p>
        )}

        <div className="space-y-4">
          <div>
            <label className="text-foreground text-sm block mb-2">
              Cardio Type
            </label>
            <button
              type="button"
              onClick={() => openTypePicker()}
              className="w-full px-3 py-2 rounded-lg border-2 bg-primary border-primary text-primary-foreground transition-all press-feedback focus-ring flex items-start justify-between gap-3"
            >
              <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="font-semibold text-sm md:text-base truncate">
                  {selectedCardio?.label ?? 'Select Cardio Type'}
                </span>
                <span
                  className="text-[11px] md:text-xs opacity-90 truncate whitespace-nowrap leading-tight"
                  title={selectedMetSummary}
                >
                  {selectedMetSummary}
                </span>
              </span>
              <span className="text-[11px] opacity-75 whitespace-nowrap">
                Tap to change
              </span>
            </button>
          </div>

          <div>
            <label className="text-foreground text-sm block mb-2">
              Start Time
            </label>
            <button
              type="button"
              onClick={onStartTimePickerClick}
              className="w-full bg-surface-highlight text-foreground px-4 py-3 rounded-lg border border-border transition-all text-left focus-ring md:hover:border-muted/50 flex items-center justify-between gap-3 pressable-inline"
              aria-label="Open start time picker"
            >
              <span className="font-medium text-base">
                <span className="text-foreground">{formattedStartTime12h}</span>
                <span className="text-foreground/70">
                  {' '}
                  ({normalizedStartTime})
                </span>
              </span>
              <ChevronsUpDown size={16} className="text-muted shrink-0" />
            </button>
            <p className="text-xs text-muted mt-2">
              Used to place post-session carryover accurately across date
              boundaries.
            </p>
          </div>

          <div>
            <label className="text-foreground text-sm block mb-2">
              Duration (minutes)
            </label>
            <button
              onClick={openDurationPicker}
              type="button"
              className="w-full px-3 py-2 rounded-lg border-2 bg-primary border-primary text-primary-foreground transition-all active:scale-[0.98] flex items-center justify-between focus-ring press-feedback"
            >
              <div className="flex items-baseline gap-x-2">
                <span className="font-semibold text-sm md:text-base">
                  {formattedSessionDuration}
                </span>
                {formattedSessionDurationMinutes && (
                  <span className="text-xs opacity-90">
                    {formattedSessionDurationMinutes}
                  </span>
                )}
              </div>
              <span className="text-[11px] opacity-75">Tap to change</span>
            </button>
          </div>

          {showEffortChoice && (
            <div>
              <label className="text-foreground text-sm block mb-2">
                Effort Tracking
              </label>
              <SegmentedToggle
                ariaLabel="Effort tracking"
                options={EFFORT_TYPE_OPTIONS}
                value={effortType}
                onChange={handleEffortTypeChange}
              />
              <p className="text-xs text-muted mt-2">
                Use heart rate for wearable-based estimates or intensity for
                quick selections.
              </p>
            </div>
          )}

          <SmoothHeight swapKey={effortType}>
            {effortType === 'intensity' ? (
              <div>
                <label className="text-foreground text-sm block mb-2">
                  Intensity
                </label>
                <SegmentedToggle
                  ariaLabel="Intensity"
                  options={INTENSITY_OPTIONS}
                  value={intensityValue}
                  onChange={handleIntensityChange}
                />
                <p className="text-xs text-muted mt-2">
                  Pick the perceived exertion level that best matches the
                  session.
                </p>
              </div>
            ) : (
              <div>
                <label className="text-foreground text-sm block mb-2">
                  Average Heart Rate (bpm)
                </label>
                <button
                  onClick={openHeartRatePicker}
                  type="button"
                  className="w-full px-3 py-2 rounded-lg border-2 bg-primary border-primary text-primary-foreground transition-all active:scale-[0.98] flex items-center justify-between focus-ring press-feedback"
                >
                  <span className="font-semibold text-sm md:text-base">
                    {formattedHeartRate}
                  </span>
                  <span className="text-[11px] opacity-75">Tap to change</span>
                </button>
                <p className="text-xs text-muted mt-2">
                  Select the average beats per minute recorded during this
                  session.
                </p>
                {heartRateTracked && (
                  <SessionHeartRatePanel
                    session={session}
                    dateKey={sessionDateKey}
                  />
                )}
              </div>
            )}
          </SmoothHeight>

          {showStepOverlapToggle && (
            <div className="rounded-lg border border-border bg-surface-highlight/40 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    Avoid step double count
                  </p>
                  <p className="text-xs text-muted mt-1">
                    Deduct estimated steps from this session before step
                    calories are calculated.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={stepOverlapEnabled}
                  onClick={handleStepOverlapToggle}
                  aria-label="Toggle avoid step double count"
                  className="inline-flex items-center rounded-full focus-ring pressable-inline"
                >
                  <span
                    className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-all ${
                      stepOverlapEnabled
                        ? 'bg-accent-green border-accent-green/70'
                        : 'bg-surface-highlight border-border'
                    }`}
                  >
                    <span
                      className={`h-4 w-4 rounded-full bg-primary-foreground shadow-xs transition-transform duration-200 ${stepOverlapEnabled ? 'translate-x-6' : 'translate-x-1'}`}
                    />
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className="bg-surface-highlight rounded-lg p-3">
            <p className="text-foreground/80 text-xs text-center mb-1">
              Estimated Burn:
            </p>
            <p className="text-foreground font-bold text-xl text-center">
              ~{units.energy.value(estimatedBurn, { grouping: false })}{' '}
              {units.energy.longUnit}
            </p>
            {epocEnabled && (
              <p className="text-muted text-xs text-center mt-1">
                +~{units.energy.value(estimatedEpoc, { grouping: false })} EPOC
              </p>
            )}
          </div>
        </div>

        <div className="flex gap-3 mt-6">
          <button
            onClick={onCancel}
            type="button"
            className="flex-1 bg-surface-highlight text-foreground px-4 py-2 rounded-lg transition-all press-feedback focus-ring md:hover:bg-surface"
          >
            Cancel
          </button>
          <button
            onClick={onSave}
            type="button"
            disabled={!canSave}
            className={`flex-1 text-primary-foreground px-4 py-2 rounded-lg transition-all flex items-center justify-center gap-2 focus-ring press-feedback ${
              canSave
                ? 'bg-primary md:hover:brightness-110'
                : 'bg-primary/60 cursor-not-allowed opacity-70'
            }`}
          >
            <Save size={20} />
            {saveLabel}
          </button>
        </div>
      </ModalShell>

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

      <HeartRatePickerModal
        isOpen={isHeartRatePickerOpen}
        isClosing={isHeartRatePickerClosing}
        value={heartRateValue}
        onCancel={requestHeartRatePickerClose}
        onSave={handleHeartRatePickerSave}
      />
    </>
  );
};
