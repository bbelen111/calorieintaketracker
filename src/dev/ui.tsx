import React, { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface DevFeedbackMessage {
  tone?: 'ok' | 'error' | 'warn' | 'info';
  text?: string;
}

interface DevCardProps {
  title?: ReactNode;
  description?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  className?: string;
}

type DevButtonVariant = keyof typeof BUTTON_VARIANTS;

interface DevButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: DevButtonVariant;
  busy?: boolean;
}

interface DevFieldProps {
  label?: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
  className?: string;
}

interface DevSwitchProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

interface DevStatProps {
  label: string;
  value?: ReactNode;
  tone?: 'default' | 'green' | 'red' | 'blue';
}

interface DevConfirmButtonProps<Result> {
  label: string;
  confirmLabel?: string;
  cancelLabel?: string;
  prompt?: string;
  onConfirm?: () => Promise<Result>;
  onResult?: (result: Awaited<Result> | undefined) => void;
  disabled?: boolean;
  tone?: DevButtonVariant;
  className?: string;
}

export const DEV_INPUT_CLASS =
  'w-full rounded-lg border border-border bg-surface-highlight/70 px-2.5 py-2 text-sm text-foreground placeholder:text-muted/70 focus-ring';

export const DevCard = ({
  title,
  description,
  right,
  children,
  className = '',
}: DevCardProps) => (
  <section
    className={`space-y-3 rounded-xl border border-border bg-surface-highlight/30 p-3.5 ${className}`.trim()}
  >
    {title || description || right ? (
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {title ? (
            <h4 className="text-sm font-semibold text-foreground">{title}</h4>
          ) : null}
          {description ? (
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              {description}
            </p>
          ) : null}
        </div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </div>
    ) : null}
    {children}
  </section>
);

const BUTTON_VARIANTS = {
  primary: 'bg-primary text-primary-foreground md:hover:brightness-110',
  secondary:
    'border border-border bg-surface-highlight/70 text-foreground md:hover:border-muted/60',
  danger:
    'border border-accent-red/40 bg-accent-red/15 text-accent-red md:hover:bg-accent-red/25',
  warning:
    'border border-accent-amber/40 bg-accent-amber/15 text-accent-amber md:hover:bg-accent-amber/25',
  subtle: 'text-muted md:hover:text-foreground',
};

export const DevButton = ({
  children,
  variant = 'secondary',
  disabled = false,
  busy = false,
  className = '',
  type = 'button',
  ...props
}: DevButtonProps) => (
  <button
    type={type}
    disabled={disabled || busy}
    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-colors pressable-inline focus-ring disabled:cursor-not-allowed disabled:opacity-50 ${
      BUTTON_VARIANTS[variant] ?? BUTTON_VARIANTS.secondary
    } ${className}`.trim()}
    {...props}
  >
    {busy ? (
      <LoaderCircle size={15} aria-hidden="true" className="animate-spin" />
    ) : null}
    {children}
  </button>
);

export const DevField = ({
  label,
  hint,
  children,
  className = '',
}: DevFieldProps) => (
  <label className={`block space-y-1 ${className}`.trim()}>
    {label ? (
      <span className="block text-xs font-medium text-foreground/80">
        {label}
      </span>
    ) : null}
    {children}
    {hint ? <span className="block text-[11px] text-muted">{hint}</span> : null}
  </label>
);

export const DevCheckbox = ({
  checked,
  onChange,
  label,
  disabled = false,
  ariaLabel,
}: DevSwitchProps) => (
  <label className="flex items-center gap-2 text-xs text-foreground">
    <input
      type="checkbox"
      checked={Boolean(checked)}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(event) => onChange?.(event.target.checked)}
      className="h-4 w-4 rounded border-border accent-[rgb(var(--accent-blue))]"
    />
    <span>{label}</span>
  </label>
);

export const DevToggle = ({
  checked,
  onChange,
  label,
  disabled = false,
  ariaLabel,
}: DevSwitchProps) => (
  <button
    type="button"
    role="switch"
    aria-checked={Boolean(checked)}
    aria-label={ariaLabel ?? label}
    disabled={disabled}
    onClick={() => onChange?.(!checked)}
    className={`flex items-center gap-2 text-left text-xs font-medium text-foreground focus-ring disabled:cursor-not-allowed disabled:opacity-50 ${
      disabled ? '' : 'pressable-inline'
    }`}
  >
    <span
      aria-hidden="true"
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 ${
        checked
          ? 'border-accent-emerald/70 bg-accent-emerald/80'
          : 'border-border bg-surface-highlight'
      }`}
    >
      <span
        className={`h-3.5 w-3.5 rounded-full bg-primary-foreground shadow-xs transition-transform duration-200 ${
          checked ? 'translate-x-[1.1rem]' : 'translate-x-0.5'
        }`}
      />
    </span>
    {label ? <span>{label}</span> : null}
  </button>
);

export const DevStat = ({ label, value, tone = 'default' }: DevStatProps) => (
  <div className="rounded-lg border border-border/70 bg-surface px-2.5 py-2">
    <p className="text-[10px] font-medium uppercase tracking-wide text-muted">
      {label}
    </p>
    <p
      className={`mt-0.5 text-sm font-semibold tabular-nums ${
        tone === 'green'
          ? 'text-accent-emerald'
          : tone === 'red'
            ? 'text-accent-red'
            : tone === 'blue'
              ? 'text-accent-blue'
              : 'text-foreground'
      }`}
    >
      {value ?? '—'}
    </p>
  </div>
);

export const DevFeedback = ({
  feedback,
}: {
  feedback: DevFeedbackMessage | null;
}) => {
  if (!feedback?.text) return null;
  const toneClass =
    feedback.tone === 'ok'
      ? 'border-accent-emerald/40 bg-accent-emerald/10 text-accent-emerald'
      : feedback.tone === 'error'
        ? 'border-accent-red/40 bg-accent-red/10 text-accent-red'
        : feedback.tone === 'warn'
          ? 'border-accent-amber/40 bg-accent-amber/10 text-accent-amber'
          : 'border-border bg-surface-highlight/50 text-muted';
  return (
    <p
      role="status"
      className={`rounded-lg border px-2.5 py-2 text-xs leading-relaxed ${toneClass}`}
    >
      {feedback.text}
    </p>
  );
};

export const DevConfirmButton = <Result,>({
  label,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  prompt,
  onConfirm,
  onResult,
  disabled = false,
  tone = 'danger',
  className = '',
}: DevConfirmButtonProps<Result>) => {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!armed) {
    return (
      <DevButton
        type="button"
        variant={tone}
        disabled={disabled}
        className={className}
        onClick={() => setArmed(true)}
      >
        {label}
      </DevButton>
    );
  }

  return (
    <div className="w-full space-y-2 rounded-lg border border-accent-amber/40 bg-accent-amber/10 p-2.5">
      <p className="text-xs leading-relaxed text-foreground">
        {prompt ?? `Confirm: ${label}?`}
      </p>
      <div className="flex flex-wrap gap-2">
        <DevButton
          type="button"
          variant={tone}
          busy={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const result = await onConfirm?.();
              onResult?.(result);
            } finally {
              setBusy(false);
              setArmed(false);
            }
          }}
        >
          {busy ? 'Working…' : confirmLabel}
        </DevButton>
        <DevButton
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => setArmed(false)}
        >
          {cancelLabel}
        </DevButton>
      </div>
    </div>
  );
};

export const useDevVersion = (
  subscribe: (listener: () => void) => () => void
) => {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (typeof subscribe !== 'function') return undefined;
    const unsubscribe = subscribe(() => setVersion((value) => value + 1));
    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, [subscribe]);
  return version;
};

export const copyTextToClipboard = async (text: unknown) => {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(String(text));
      return true;
    }
  } catch {
    // fall through to textarea fallback
  }
  try {
    if (typeof document === 'undefined') return false;
    const area = document.createElement('textarea');
    area.value = String(text);
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand?.('copy') ?? false;
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
};

export const formatDevTimestamp = (epochMs: unknown) => {
  const numeric = Number(epochMs);
  if (!Number.isFinite(numeric) || numeric <= 0) return '—';
  const date = new Date(numeric);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};
