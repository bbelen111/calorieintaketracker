import React, { Suspense, lazy } from 'react';
import { TemplatePickerModal } from '../pickers/TemplatePickerModal';
import type { usePhaseCreationController } from '../../../../hooks/usePhaseCreationController.ts';
import type { usePhaseDailyLogController } from '../../../../hooks/usePhaseDailyLogController.ts';
import type { NutritionData } from '../../../../types/food.ts';
import type {
  BodyFatEntry,
  WeightEntry,
} from '../../../../types/measurements.ts';
import type { ModalControl } from '../../../../types/ui.ts';
import type { UserData } from '../../../../types/userData.ts';

interface PhaseModalsLayerProps {
  phaseCreation: ReturnType<typeof usePhaseCreationController>;
  phaseDailyLog: ReturnType<typeof usePhaseDailyLogController>;
  modals: Record<'phaseCreation' | 'templatePicker' | 'dailyLog', ModalControl>;
  userData: UserData;
  latestWeight?: number;
  latestBodyFat?: number;
  weightEntries: WeightEntry[];
  bodyFatEntries: BodyFatEntry[];
  nutritionData: NutritionData;
  onManageWeight: () => void;
  onManageBodyFat: () => void;
}

const PhaseCreationModal = lazy(() =>
  import('../forms/PhaseCreationModal').then((module) => ({
    default: module.PhaseCreationModal,
  }))
);
const DailyLogModal = lazy(() =>
  import('../forms/DailyLogModal').then((module) => ({
    default: module.DailyLogModal,
  }))
);

export const PhaseModalsLayer = ({
  phaseCreation,
  phaseDailyLog,
  modals,
  userData,
  latestWeight,
  latestBodyFat,
  weightEntries,
  bodyFatEntries,
  nutritionData,
  onManageWeight,
  onManageBodyFat,
}: PhaseModalsLayerProps) => (
  <>
    {(modals.phaseCreation.isOpen || modals.phaseCreation.isClosing) && (
      <Suspense fallback={null}>
        <PhaseCreationModal
          isOpen={modals.phaseCreation.isOpen}
          isClosing={modals.phaseCreation.isClosing}
          phaseName={phaseCreation.draft.name}
          creationMode={phaseCreation.draft.creationMode}
          startDate={phaseCreation.draft.startDate}
          endDate={phaseCreation.draft.endDate}
          goalType={phaseCreation.draft.goalType}
          targetWeight={phaseCreation.draft.targetWeight}
          targetBodyFat={phaseCreation.draft.targetBodyFat}
          currentWeight={latestWeight || userData.weight}
          currentBodyFat={latestBodyFat ?? null}
          bodyFatTrackingEnabled={userData.bodyFatTrackingEnabled}
          onNameChange={(value) => phaseCreation.setField('name', value)}
          onCreationModeChange={phaseCreation.setCreationMode}
          onStartDateChange={(value) =>
            phaseCreation.setField('startDate', value)
          }
          onEndDateChange={(value) => phaseCreation.setField('endDate', value)}
          onGoalTypeChange={(value) =>
            phaseCreation.setField('goalType', value)
          }
          onTargetWeightChange={(value) =>
            phaseCreation.setField('targetWeight', value)
          }
          onTargetBodyFatChange={(value) =>
            phaseCreation.setField('targetBodyFat', value)
          }
          onTemplatesClick={() => {
            modals.templatePicker.open();
          }}
          onCancel={modals.phaseCreation.requestClose}
          onSave={phaseCreation.handleSave}
          error={phaseCreation.error}
        />
      </Suspense>
    )}

    <TemplatePickerModal
      isOpen={modals.templatePicker.isOpen}
      isClosing={modals.templatePicker.isClosing}
      selectedMode={phaseCreation.draft.creationMode}
      onSelectTemplate={(template) => {
        phaseCreation.handleTemplateSelect(template);
        modals.templatePicker.requestClose();
      }}
      onClose={modals.templatePicker.requestClose}
    />

    {(modals.dailyLog.isOpen || modals.dailyLog.isClosing) && (
      <Suspense fallback={null}>
        <DailyLogModal
          isOpen={modals.dailyLog.isOpen}
          isClosing={modals.dailyLog.isClosing}
          mode={phaseDailyLog.mode}
          date={phaseDailyLog.date}
          weightRef={phaseDailyLog.weightRef}
          bodyFatRef={phaseDailyLog.bodyFatRef}
          nutritionRef={phaseDailyLog.nutritionRef}
          notes={phaseDailyLog.notes}
          completed={phaseDailyLog.completed}
          availableWeightEntries={weightEntries}
          availableBodyFatEntries={bodyFatEntries}
          availableNutritionData={nutritionData}
          onDateChange={phaseDailyLog.setDate}
          onWeightRefChange={phaseDailyLog.setWeightRef}
          onBodyFatRefChange={phaseDailyLog.setBodyFatRef}
          onNutritionRefChange={phaseDailyLog.setNutritionRef}
          onNotesChange={phaseDailyLog.setNotes}
          onCompletedChange={phaseDailyLog.setCompleted}
          onManageWeightClick={onManageWeight}
          onManageBodyFatClick={
            userData.bodyFatTrackingEnabled ? onManageBodyFat : undefined
          }
          onManageNutritionClick={phaseDailyLog.handleManageNutrition}
          bodyFatTrackingEnabled={userData.bodyFatTrackingEnabled}
          onCancel={modals.dailyLog.requestClose}
          onSave={phaseDailyLog.handleSave}
          onDelete={
            phaseDailyLog.mode === 'edit'
              ? phaseDailyLog.handleDelete
              : undefined
          }
          error={phaseDailyLog.error}
          isDateLocked={phaseDailyLog.isDateLocked}
        />
      </Suspense>
    )}
  </>
);
