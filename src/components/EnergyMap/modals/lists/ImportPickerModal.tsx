import { Check } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import type { ModalBaseProps } from '../../../../types/ui.ts';

export interface ImportPickerOption {
  /** `null` clears the choice. */
  id: number | null;
  label: string;
  /** What is in it, so similar names can be told apart. */
  detail?: string;
}

interface ImportPickerModalProps extends ModalBaseProps {
  title: string;
  options: readonly ImportPickerOption[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
}

/** Picks a column, or a list, of a file that is being imported. */
export const ImportPickerModal = ({
  isOpen,
  isClosing,
  onClose,
  title,
  options,
  selectedId,
  onSelect,
}: ImportPickerModalProps) => (
  <ModalShell
    isOpen={isOpen}
    isClosing={isClosing}
    onClose={onClose}
    overlayClassName="bg-surface/80 z-70"
    contentClassName="p-4 md:p-6 w-full md:max-w-lg"
  >
    <h3 className="mb-3 text-xl font-bold text-foreground">{title}</h3>
    <div
      role="listbox"
      aria-label={title}
      className="max-h-[60vh] space-y-1 overflow-y-auto pr-1"
    >
      {options.map(({ id, label, detail }) => {
        const isSelected = id === selectedId;
        return (
          <button
            key={id ?? 'none'}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => onSelect(id)}
            className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left pressable-inline focus-ring ${
              isSelected ? 'bg-accent-blue/15' : ''
            }`}
          >
            <span className="min-w-0 flex-1">
              <span
                className={`block truncate text-sm font-semibold ${isSelected ? 'text-accent-blue' : 'text-foreground'}`}
              >
                {label}
              </span>
              {detail && (
                <span className="block truncate text-xs text-muted">
                  {detail}
                </span>
              )}
            </span>
            {isSelected && (
              <Check
                size={16}
                aria-hidden="true"
                className="shrink-0 text-accent-blue"
              />
            )}
          </button>
        );
      })}
    </div>
    <button
      type="button"
      onClick={onClose}
      className="mt-4 w-full rounded-xl bg-surface-highlight px-4 py-3 font-medium text-foreground press-feedback focus-ring"
    >
      Cancel
    </button>
  </ModalShell>
);
