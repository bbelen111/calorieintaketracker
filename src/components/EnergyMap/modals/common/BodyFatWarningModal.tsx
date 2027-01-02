import { useState } from 'react';
import { DontShowAgainCheckbox } from '../../common/DontShowAgainCheckbox.tsx';
import { ModalShell } from '../../common/ModalShell.tsx';

interface BodyFatWarningModalProps {
  isOpen: boolean;
  isClosing: boolean;
  onConfirm: (dontShowAgain: boolean) => void;
  onCancel: () => void;
}

/** Says how rough body fat readings are before tracking is turned on. */
export const BodyFatWarningModal = ({
  isOpen,
  isClosing,
  onConfirm,
  onCancel,
}: BodyFatWarningModalProps) => {
  const [dontShowAgain, setDontShowAgain] = useState(false);

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onCancel}
      contentClassName="p-5 w-full max-w-sm"
    >
      <div className="space-y-3.5">
        <h3 className="text-foreground font-bold text-lg leading-snug">
          Body fat readings are rough
        </h3>

        <div className="space-y-2.5 text-sm leading-relaxed text-muted">
          <p className="text-foreground">
            Smart scales can be off by 8 points or more. A true 20% could show
            as 12% or 28%.
          </p>
          <p>
            Your latest reading also changes your BMR, protein target and
            workout calories.
          </p>
          <p>
            For a more useful trend, use the same device at the same time of
            day.
          </p>
        </div>

        <DontShowAgainCheckbox
          checked={dontShowAgain}
          onChange={setDontShowAgain}
        />

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 bg-surface-highlight active:bg-surface-highlight/80 text-foreground px-4 py-2.5 rounded-xl text-sm font-medium transition-all active:scale-95 press-feedback focus-ring md:hover:bg-surface-highlight"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(dontShowAgain)}
            className="flex-1 bg-primary active:brightness-90 text-primary-foreground px-4 py-2.5 rounded-xl text-sm font-semibold transition-all active:scale-95 press-feedback focus-ring md:hover:brightness-110"
          >
            Turn on
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
