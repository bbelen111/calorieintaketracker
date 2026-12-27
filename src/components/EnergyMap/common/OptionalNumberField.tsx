import React, { useId, useState } from 'react';
import { roundTo } from '../../../utils/units/unitFormatter';

interface NumberRules {
  min: number;
  max: number;
  decimals: number;
}

interface OptionalNumberFieldProps {
  label: string;
  unit: string;
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  min?: number;
  max: number;
  decimals?: number;
  placeholder?: string;
  hint?: string;
}

const parseNumber = (text: string, { min, max, decimals }: NumberRules) => {
  const trimmed = text.trim().replace(',', '.');
  const numeric = trimmed === '' ? NaN : Number(trimmed);
  return numeric >= min && numeric <= max ? roundTo(numeric, decimals) : null;
};

/**
 * A typed number that may be left empty. `value` and `onChange` use display
 * units. Text that is not an accepted number reports `null` and says why, so
 * nothing the user typed is dropped silently at save.
 */
export const OptionalNumberField = ({
  label,
  unit,
  value,
  onChange,
  min = 0,
  max,
  decimals = 0,
  placeholder = 'Optional',
  hint,
}: OptionalNumberFieldProps) => {
  const id = useId();
  // The user's own text while editing; otherwise the field mirrors `value`.
  const [draft, setDraft] = useState<string | null>(null);
  const rules = { min, max, decimals };
  const accepted = draft == null ? value : parseNumber(draft, rules);
  // Rejected text stays visible until something else supplies a value.
  const text =
    draft == null || (accepted == null && value != null)
      ? value == null
        ? ''
        : String(roundTo(value, decimals))
      : draft;
  const isRejected =
    accepted == null && value == null && Boolean(draft?.trim());
  const helpText = isRejected ? `Enter a number from ${min} to ${max}.` : hint;

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs text-muted">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode={decimals > 0 ? 'decimal' : 'numeric'}
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          aria-invalid={isRejected}
          aria-describedby={helpText ? `${id}-help` : undefined}
          onChange={(event) => {
            setDraft(event.target.value);
            onChange(parseNumber(event.target.value, rules));
          }}
          onBlur={() => {
            if (!isRejected) {
              setDraft(null);
            }
          }}
          className={`w-full bg-surface-highlight text-foreground placeholder:text-muted pl-4 pr-16 py-3 rounded-lg border focus:outline-hidden focus-ring text-base tabular-nums ${
            isRejected
              ? 'border-accent-orange'
              : 'border-border focus:border-accent-blue'
          }`}
        />
        <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm text-muted">
          {unit}
        </span>
      </div>
      {helpText && (
        <p
          id={`${id}-help`}
          className={`text-xs mt-2 ${isRejected ? 'text-accent-orange' : 'text-muted'}`}
        >
          {helpText}
        </p>
      )}
    </div>
  );
};
