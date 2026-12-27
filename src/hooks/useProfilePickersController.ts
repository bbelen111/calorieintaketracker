import { useCallback, useMemo, useState } from 'react';
import {
  DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT,
  clampCustomTdeeModifierPercent,
} from '../utils/calculations/customTdeeModifier.ts';
import {
  normalizeMacroLocks,
  normalizeMacroRecommendationSplit,
} from '../utils/calculations/macroRecommendations.ts';
import type { MacroLocks, MacroMap } from '../types/food.ts';
import type { EnergyMapActions } from '../types/store.ts';
import type { ModalControl } from '../types/ui.ts';
import type { UserData } from '../types/userData.ts';

interface ProfilePickersOptions {
  userData: UserData;
  ageModal: ModalControl;
  heightModal: ModalControl;
  epocWindowPickerModal: ModalControl;
  customTdeeModifierPickerModal: ModalControl;
  macroPickerModal: ModalControl;
  stepGoalPickerModal: ModalControl;
  onUserDataChange: EnergyMapActions['handleUserDataChange'];
  onSetStepGoal: EnergyMapActions['setStepGoal'];
}

export const useProfilePickersController = ({
  userData,
  ageModal,
  heightModal,
  epocWindowPickerModal,
  customTdeeModifierPickerModal,
  macroPickerModal,
  stepGoalPickerModal,
  onUserDataChange,
  onSetStepGoal,
}: ProfilePickersOptions) => {
  const {
    isOpen: isAgeOpen,
    isClosing: isAgeClosing,
    open: openAgeSheet,
    requestClose: closeAgeSheet,
  } = ageModal;
  const {
    isOpen: isHeightOpen,
    isClosing: isHeightClosing,
    open: openHeightSheet,
    requestClose: closeHeightSheet,
  } = heightModal;
  const {
    isOpen: isEpocOpen,
    isClosing: isEpocClosing,
    open: openEpocSheet,
    requestClose: closeEpocSheet,
  } = epocWindowPickerModal;
  const {
    isOpen: isCustomTdeeOpen,
    isClosing: isCustomTdeeClosing,
    open: openCustomTdeeSheet,
    requestClose: closeCustomTdeeSheet,
  } = customTdeeModifierPickerModal;
  const {
    isOpen: isMacroOpen,
    isClosing: isMacroClosing,
    open: openMacroSheet,
    requestClose: closeMacroSheet,
  } = macroPickerModal;
  const { open: openStepGoalSheet, requestClose: closeStepGoalSheet } =
    stepGoalPickerModal;

  const liveEpocWindowValue = userData.epocCarryoverHours ?? 6;
  const liveCustomTdeeModifierPercent = useMemo(
    () =>
      clampCustomTdeeModifierPercent(
        userData.customTdeeModifierPercent,
        DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
      ),
    [userData.customTdeeModifierPercent]
  );
  const liveMacroSplit = useMemo(
    () => normalizeMacroRecommendationSplit(userData.macroRecommendationSplit),
    [userData.macroRecommendationSplit]
  );
  const liveMacroLocks = useMemo(
    () => normalizeMacroLocks(userData.macroLocks),
    [userData.macroLocks]
  );

  const [ageDraft, setAgeDraft] = useState(userData.age);
  const [heightDraft, setHeightDraft] = useState(userData.height);
  const [epocWindowDraft, setEpocWindowDraft] = useState(liveEpocWindowValue);
  const [customTdeeModifierDraft, setCustomTdeeModifierDraft] = useState(
    liveCustomTdeeModifierPercent
  );
  const [macroSplitDraft, setMacroSplitDraft] = useState(liveMacroSplit);
  const [macroLocksDraft, setMacroLocksDraft] = useState(liveMacroLocks);

  const tempAge = isAgeOpen || isAgeClosing ? ageDraft : userData.age;
  const tempHeight =
    isHeightOpen || isHeightClosing ? heightDraft : userData.height;
  const tempEpocWindowValue =
    isEpocOpen || isEpocClosing ? epocWindowDraft : liveEpocWindowValue;
  const tempCustomTdeeModifierPercent =
    isCustomTdeeOpen || isCustomTdeeClosing
      ? customTdeeModifierDraft
      : liveCustomTdeeModifierPercent;
  const tempMacroRecommendationSplit =
    isMacroOpen || isMacroClosing ? macroSplitDraft : liveMacroSplit;
  const tempMacroLocks =
    isMacroOpen || isMacroClosing ? macroLocksDraft : liveMacroLocks;

  const openAgeModal = useCallback(() => {
    setAgeDraft(userData.age);
    openAgeSheet();
  }, [openAgeSheet, userData.age]);

  const handleAgeSave = useCallback(
    (value?: number | null) => {
      // Accept value from picker or fallback to temp state
      const age = value ?? tempAge;
      onUserDataChange('age', age);
      closeAgeSheet();
    },
    [closeAgeSheet, onUserDataChange, tempAge]
  );

  const openHeightModal = useCallback(() => {
    setHeightDraft(userData.height);
    openHeightSheet();
  }, [openHeightSheet, userData.height]);

  const handleHeightSave = useCallback(
    (value?: number | null) => {
      // Accept value from picker or fallback to temp state
      const height = value ?? tempHeight;
      onUserDataChange('height', height);
      closeHeightSheet();
    },
    [closeHeightSheet, onUserDataChange, tempHeight]
  );

  const openEpocWindowPickerModal = useCallback(() => {
    setEpocWindowDraft(liveEpocWindowValue);
    openEpocSheet();
  }, [liveEpocWindowValue, openEpocSheet]);

  const handleEpocWindowSave = useCallback(
    (value: number) => {
      const clamped = Math.min(Math.max(Math.round(value), 1), 24);
      onUserDataChange('epocCarryoverHours', clamped);
      closeEpocSheet();
    },
    [closeEpocSheet, onUserDataChange]
  );

  const handleEpocWindowCancel = useCallback(() => {
    closeEpocSheet();
  }, [closeEpocSheet]);

  const openCustomTdeeModifierPickerModal = useCallback(() => {
    setCustomTdeeModifierDraft(liveCustomTdeeModifierPercent);
    openCustomTdeeSheet();
  }, [liveCustomTdeeModifierPercent, openCustomTdeeSheet]);

  const handleCustomTdeeModifierSave = useCallback(
    (value: number) => {
      const clamped = clampCustomTdeeModifierPercent(
        value,
        DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
      );
      onUserDataChange('customTdeeModifierPercent', clamped);
      closeCustomTdeeSheet();
    },
    [closeCustomTdeeSheet, onUserDataChange]
  );

  const handleCustomTdeeModifierCancel = useCallback(() => {
    closeCustomTdeeSheet();
  }, [closeCustomTdeeSheet]);

  const openMacroPickerModal = useCallback(() => {
    setMacroSplitDraft(liveMacroSplit);
    setMacroLocksDraft(liveMacroLocks);
    openMacroSheet();
  }, [liveMacroLocks, liveMacroSplit, openMacroSheet]);

  const handleMacroPickerChange = useCallback((nextSplit: MacroMap) => {
    setMacroSplitDraft(normalizeMacroRecommendationSplit(nextSplit));
  }, []);

  const handleMacroLocksChange = useCallback((nextLocks: MacroLocks) => {
    setMacroLocksDraft(normalizeMacroLocks(nextLocks));
  }, []);

  const handleMacroPickerSave = useCallback(
    (nextSplit: MacroMap) => {
      const normalized = normalizeMacroRecommendationSplit(nextSplit);
      setMacroSplitDraft(normalized);
      onUserDataChange('macroRecommendationSplit', normalized);
      onUserDataChange('macroLocks', normalizeMacroLocks(tempMacroLocks));
      closeMacroSheet();
    },
    [closeMacroSheet, onUserDataChange, tempMacroLocks]
  );

  const handleToggleSmartTefLiveTargetMode = useCallback(
    (nextEnabled: boolean) => {
      if (nextEnabled) {
        onUserDataChange('smartTefQuickEstimatesTargetMode', true);
        onUserDataChange('smartTefLiveCardTargetMode', true);
      } else {
        onUserDataChange('smartTefLiveCardTargetMode', false);
      }
    },
    [onUserDataChange]
  );

  const openStepGoalPicker = useCallback(() => {
    openStepGoalSheet();
  }, [openStepGoalSheet]);

  const handleStepGoalSave = useCallback(
    (newGoal: number) => {
      onSetStepGoal(newGoal);
      closeStepGoalSheet();
    },
    [closeStepGoalSheet, onSetStepGoal]
  );

  return {
    tempAge,
    setTempAge: setAgeDraft,
    openAgeModal,
    handleAgeSave,
    tempHeight,
    setTempHeight: setHeightDraft,
    openHeightModal,
    handleHeightSave,
    tempEpocWindowValue,
    openEpocWindowPickerModal,
    handleEpocWindowSave,
    handleEpocWindowCancel,
    tempCustomTdeeModifierPercent,
    openCustomTdeeModifierPickerModal,
    handleCustomTdeeModifierSave,
    handleCustomTdeeModifierCancel,
    tempMacroRecommendationSplit,
    tempMacroLocks,
    openMacroPickerModal,
    handleMacroPickerChange,
    handleMacroLocksChange,
    handleMacroPickerSave,
    handleToggleSmartTefLiveTargetMode,
    openStepGoalPicker,
    handleStepGoalSave,
  };
};
