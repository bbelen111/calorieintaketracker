import { Check } from 'lucide-react';

interface DontShowAgainCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** The "Don't show again" row of a dialog that can be silenced. */
export const DontShowAgainCheckbox = ({
  checked,
  onChange,
}: DontShowAgainCheckboxProps) => (
  <label
    className={`group flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm select-none transition-colors pressable-inline ${
      checked
        ? 'border-accent-blue/40 bg-accent-blue/10 text-foreground'
        : 'border-border/70 bg-surface-highlight/30 text-muted md:hover:border-border md:hover:bg-surface-highlight/50 md:hover:text-foreground'
    }`}
  >
    <input
      type="checkbox"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
      className="peer sr-only"
    />
    <span
      aria-hidden="true"
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-all peer-focus-visible:ring-2 peer-focus-visible:ring-accent-blue/60 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface ${
        checked
          ? 'border-primary bg-primary text-primary-foreground shadow-sm'
          : 'border-border bg-background/60 md:group-hover:border-muted/70'
      }`}
    >
      {checked ? <Check size={13} strokeWidth={3} /> : null}
    </span>
    <span className="font-medium leading-tight">Don&apos;t show again</span>
  </label>
);
