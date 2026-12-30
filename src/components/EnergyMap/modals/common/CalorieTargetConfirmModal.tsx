import { Check } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import type { TargetSwitchConfirmationCopy } from '../../../../utils/calculations/calorieTargetPresentation.ts';

interface CalorieTargetConfirmModalProps {
  isOpen: boolean;
  isClosing: boolean;
  copy: TargetSwitchConfirmationCopy | null;
  dontShowAgain: boolean;
  onDontShowAgainChange: (checked: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export const CalorieTargetConfirmModal = ({
  isOpen,
  isClosing,
  copy,
  dontShowAgain,
  onDontShowAgainChange,
  onConfirm,
  onCancel,
}: CalorieTargetConfirmModalProps) => {
  if (!copy && !isOpen && !isClosing) {
    return null;
  }

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onCancel}
      contentClassName="p-5 w-full max-w-sm"
    >
      <div className="space-y-3.5">
        <h3 className="text-foreground font-bold text-lg leading-snug">
          {copy?.title ?? 'Switch target?'}
        </h3>

        {copy ? (
          <div className="rounded-xl border border-border/80 bg-surface-highlight/50 px-3 py-2 flex items-center justify-between gap-2 text-sm font-semibold tabular-nums">
            <span className="text-foreground min-w-0 truncate">
              {copy.comparisonText}
            </span>
            {copy.deltaText ? (
              <span className="shrink-0 rounded-full border border-accent-blue/25 bg-accent-blue/12 px-2 py-0.5 text-xs font-semibold text-accent-blue leading-none">
                {copy.deltaText}
              </span>
            ) : null}
          </div>
        ) : null}

        {copy?.impactMessage ? (
          <p className="text-muted text-xs leading-relaxed">
            {copy.impactMessage}
          </p>
        ) : null}

        <label
          className={`group flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm select-none transition-colors pressable-inline ${
            dontShowAgain
              ? 'border-accent-blue/40 bg-accent-blue/10 text-foreground'
              : 'border-border/70 bg-surface-highlight/30 text-muted md:hover:border-border md:hover:bg-surface-highlight/50 md:hover:text-foreground'
          }`}
        >
          <input
            type="checkbox"
            checked={dontShowAgain}
            onChange={(event) => onDontShowAgainChange(event.target.checked)}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-accent-blue/60 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface ${
              dontShowAgain
                ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                : 'border-border bg-background/60 md:group-hover:border-muted/70'
            }`}
          >
            {dontShowAgain ? <Check size={13} strokeWidth={3} /> : null}
          </span>
          <span className="font-medium leading-tight">
            Don&apos;t show again
          </span>
        </label>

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
            onClick={onConfirm}
            className="flex-1 bg-primary active:brightness-90 text-primary-foreground px-4 py-2.5 rounded-xl text-sm font-semibold transition-all active:scale-95 press-feedback focus-ring md:hover:brightness-110"
          >
            Switch
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
