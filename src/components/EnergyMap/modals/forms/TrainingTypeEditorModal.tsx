import React from 'react';
import { Save, ChevronsUpDown } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { CaloriesPerHourGuideModal } from '../info/CaloriesPerHourGuideModal.tsx';
import { CaloriesPerHourPickerModal } from '../pickers/CaloriesPerHourPickerModal.tsx';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { TRAINING_REFERENCE_WEIGHT_KG } from '../../../../constants/activity/trainingEffort.ts';
import type { PickerModalBaseProps } from '../../../../types/ui.ts';

interface TrainingTypeEditorModalProps extends PickerModalBaseProps {
  name: string;
  calories: string | number;
  onNameChange: (name: string) => void;
  onCaloriesChange: (calories: number) => void;
  onSave: () => void;
  canSave: boolean;
}

export const TrainingTypeEditorModal = ({
  isOpen,
  isClosing,
  name,
  calories,
  onNameChange,
  onCaloriesChange,
  onCancel,
  onSave,
  canSave,
}: TrainingTypeEditorModalProps) => {
  const infoModal = useAnimatedModal(false, 220);
  const caloriesPickerModal = useAnimatedModal(false, 220);

  const safeCalories = Number.isFinite(Number(calories)) ? Number(calories) : 0;
  const units = useUnits();

  const formattedCalories = Number.isFinite(Number(safeCalories))
    ? `${units.energy.value(safeCalories)} ${units.energy.unit}/hr`
    : `Select ${units.energy.noun.toLowerCase()} per hour`;

  React.useEffect(() => {
    if (!isOpen) {
      infoModal.forceClose();
      caloriesPickerModal.forceClose();
    }
  }, [caloriesPickerModal, infoModal, isOpen]);

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      overlayClassName="bg-surface/90 z-70"
      contentClassName="p-6 w-full max-w-md"
    >
      <h3 className="text-foreground font-bold text-xl mb-4 text-center">
        Create Custom Training
      </h3>

      <div className="space-y-4">
        <div>
          <label className="text-foreground text-sm block mb-2">
            Training Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            placeholder="e.g., Olympic Lifting"
            className="w-full bg-surface-highlight text-foreground px-4 py-3 rounded-lg border border-border focus:border-accent-blue focus:outline-hidden focus-ring text-base"
          />
        </div>

        <div>
          <label className="text-foreground text-sm block mb-2">
            {units.energy.noun} Per Hour at{' '}
            {units.bodyWeight.format(TRAINING_REFERENCE_WEIGHT_KG)}
          </label>
          <button
            type="button"
            onClick={caloriesPickerModal.open}
            className="w-full bg-surface-highlight text-foreground px-4 py-3 rounded-lg border border-border transition-all text-left focus-ring md:hover:border-muted/50 flex items-center justify-between gap-3 pressable-inline"
            aria-label="Open calories per hour picker"
          >
            <span className="font-medium text-base">{formattedCalories}</span>
            <ChevronsUpDown size={16} className="text-muted shrink-0" />
          </button>
          <button
            type="button"
            onClick={infoModal.open}
            className="mt-2 text-xs text-accent-blue/80 md:hover:text-accent-blue underline underline-offset-2 transition-colors focus-ring"
          >
            Not sure what number fits? View the quick guide.
          </button>
        </div>
      </div>

      <div className="flex gap-3 mt-6">
        <button
          onClick={onCancel}
          type="button"
          className="flex-1 bg-surface-highlight active:bg-surface-highlight/80 text-foreground px-6 py-3 rounded-lg transition-all active:scale-95 font-medium focus-ring press-feedback"
        >
          Cancel
        </button>
        <button
          onClick={onSave}
          type="button"
          disabled={!canSave}
          className={`flex-1 text-primary-foreground px-6 py-3 rounded-lg flex items-center justify-center gap-2 transition-all active:scale-95 font-medium focus-ring press-feedback ${
            canSave
              ? 'bg-primary active:brightness-110'
              : 'bg-primary/60 cursor-not-allowed opacity-70'
          }`}
        >
          <Save size={20} />
          Save
        </button>
      </div>

      <CaloriesPerHourGuideModal
        isOpen={infoModal.isOpen}
        isClosing={infoModal.isClosing}
        onClose={infoModal.requestClose}
      />
      <CaloriesPerHourPickerModal
        isOpen={caloriesPickerModal.isOpen}
        isClosing={caloriesPickerModal.isClosing}
        value={safeCalories}
        onCancel={caloriesPickerModal.requestClose}
        onSave={(nextCalories) => {
          onCaloriesChange(nextCalories);
          caloriesPickerModal.requestClose();
        }}
      />
    </ModalShell>
  );
};
