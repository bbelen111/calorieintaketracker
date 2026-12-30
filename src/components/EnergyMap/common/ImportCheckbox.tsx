import { Check, Minus } from 'lucide-react';

/**
 * The tick box of the import screens, with a full-size touch target. `mixed`
 * is a group of which only some items are on.
 */
export const ImportCheckbox = ({
  checked,
  label,
  onChange,
}: {
  checked: boolean | 'mixed';
  label: string;
  onChange: (checked: boolean) => void;
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(checked !== true)}
    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg pressable-inline focus-ring"
  >
    <ImportCheckmark checked={checked} />
  </button>
);

/** Just the box, for rows that are a checkbox as a whole. */
export const ImportCheckmark = ({
  checked,
}: {
  checked: boolean | 'mixed';
}) => (
  <span
    aria-hidden="true"
    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
      checked
        ? 'border-primary bg-primary text-primary-foreground'
        : 'border-muted/60 bg-surface'
    }`}
  >
    {checked === 'mixed' ? (
      <Minus size={14} strokeWidth={3} />
    ) : (
      checked && <Check size={14} strokeWidth={3} />
    )}
  </span>
);
