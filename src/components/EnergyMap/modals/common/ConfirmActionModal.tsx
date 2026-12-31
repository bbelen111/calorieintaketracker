import { ModalShell } from '../../common/ModalShell.tsx';
import type { ConfirmActionRequest } from '../../../../types/ui.ts';

type ConfirmTone = ConfirmActionRequest['tone'];

interface ConfirmActionModalProps {
  isOpen: boolean;
  isClosing: boolean;
  title?: string;
  description?: string | null;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  onConfirm: () => void;
  onCancel: () => void;
}

const getConfirmStyles = (tone: ConfirmTone) => {
  if (tone === 'danger') {
    return 'bg-accent-red active:bg-accent-red/80 text-primary-foreground press-feedback focus-ring md:hover:bg-accent-red/90';
  }
  if (tone === 'success') {
    return 'bg-accent-green active:bg-accent-green/80 text-primary-foreground press-feedback focus-ring md:hover:bg-accent-green/90';
  }
  return 'bg-primary active:brightness-90 text-primary-foreground press-feedback focus-ring md:hover:brightness-110';
};

export const ConfirmActionModal = ({
  isOpen,
  isClosing,
  title = 'Confirm Action',
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onCancel,
}: ConfirmActionModalProps) => {
  const confirmClasses = getConfirmStyles(tone);

  if (!isOpen) return null;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      overlayClassName="bg-surface/80 z-90"
      contentClassName="p-6 w-full max-w-md"
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <h3 className="text-foreground font-bold text-xl text-center">
            {title}
          </h3>
          {description ? (
            <p className="text-muted text-sm text-center leading-relaxed">
              {description}
            </p>
          ) : null}
        </div>

        <div className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 bg-surface-highlight active:bg-surface-highlight/80 text-foreground px-4 py-3 rounded-xl transition-all active:scale-95 press-feedback focus-ring md:hover:bg-surface-highlight"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 px-4 py-3 rounded-xl transition-all active:scale-95 ${confirmClasses}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
