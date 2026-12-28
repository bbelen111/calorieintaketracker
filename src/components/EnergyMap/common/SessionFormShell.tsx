import { useCallback } from 'react';
import { CalendarDays, ChevronsUpDown, Info, Star, X } from 'lucide-react';
import { AnimatedNumber } from './AnimatedNumber.tsx';
import { ModalShell } from './ModalShell.tsx';
import { useUnits } from '../../../hooks/useUnits.ts';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** A draft's live burn estimate and the line saying what it is based on. */
export interface SessionEstimate {
  calories: number;
  epoc: number | null;
  basis: string;
}

interface SessionFormShellProps {
  isOpen: boolean;
  isClosing: boolean;
  overlayClassName?: string;
  icon: LucideIcon;
  iconClassName: string;
  title: string;
  dateLabel?: string | null;
  infoLabel: string;
  onOpenInfo?: () => void;
  importAction?: ReactNode;
  importNote?: string | null;
  onOpenFavourites?: (() => void) | null;
  estimate: SessionEstimate;
  canSave: boolean;
  saveLabel: string;
  onCancel: () => void;
  onSave: () => void;
  children: ReactNode;
}

interface SessionFormSectionProps {
  title: string;
  optional?: boolean;
  children: ReactNode;
}

interface SessionPickerFieldProps {
  label?: string;
  value: ReactNode;
  detail?: ReactNode;
  hint?: ReactNode;
  onClick: () => void;
  /** Without one the button is read by its text. */
  ariaLabel?: string;
  isEmpty?: boolean;
  onClear?: () => void;
  clearLabel?: string;
}

/** The equal-width buttons of the header's action row (Import, Favourites). */
export const SESSION_FORM_ACTION_CLASS =
  'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-highlight px-3 py-2 text-xs font-semibold text-foreground transition-colors press-feedback focus-ring md:hover:border-muted/50';

/**
 * The frame of the cardio / training forms: a pinned header, one scrolling
 * body, and a pinned footer that keeps the burn estimate in view while the
 * fields above it change.
 */
export const SessionFormShell = ({
  isOpen,
  isClosing,
  overlayClassName,
  icon: Icon,
  iconClassName,
  title,
  dateLabel,
  infoLabel,
  onOpenInfo,
  importAction,
  importNote,
  onOpenFavourites,
  estimate,
  canSave,
  saveLabel,
  onCancel,
  onSave,
  children,
}: SessionFormShellProps) => {
  const { energy } = useUnits();
  const hasEstimate = estimate.calories > 0;
  const formatEnergy = useCallback(
    (calories: number) => `~${energy.value(calories, { grouping: false })}`,
    [energy]
  );

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      overlayClassName={overlayClassName}
      contentClassName="w-full max-w-md h-[min(88dvh,800px)] flex flex-col overflow-hidden! p-0"
    >
      <div className="shrink-0 border-b border-border/60 px-6 pb-4 pt-6">
        <div className="flex items-start gap-3">
          <span className="flex h-[1.25em] shrink-0 items-center text-xl leading-tight">
            <Icon size={26} aria-hidden="true" className={iconClassName} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-foreground font-bold text-xl leading-tight">
                {title}
              </h3>
              {dateLabel && (
                <span className="inline-flex items-center gap-1 rounded-full border border-accent-blue/20 bg-accent-blue/10 px-2.5 py-0.5 text-[10px] font-semibold text-accent-blue">
                  <CalendarDays size={11} aria-hidden="true" />
                  {dateLabel}
                </span>
              )}
            </div>
          </div>
          <span className="flex h-[1.25em] shrink-0 items-center text-xl leading-tight">
            <button
              type="button"
              onClick={() => onOpenInfo?.()}
              aria-label={infoLabel}
              className="-m-2 rounded-full p-2 text-muted transition-all pressable-inline focus-ring md:hover:text-foreground"
            >
              <Info size={20} />
            </button>
          </span>
        </div>
        {/* A favourite template has neither action. */}
        <div className="mt-4 flex gap-2 empty:hidden">
          {importAction}
          {onOpenFavourites && (
            <button
              type="button"
              onClick={onOpenFavourites}
              className={SESSION_FORM_ACTION_CLASS}
            >
              <Star size={14} aria-hidden="true" />
              Favourites
            </button>
          )}
        </div>
        {importNote && (
          <p aria-live="polite" className="mt-2 text-xs text-muted">
            {importNote}
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-6 py-5 scrollbar-thin scrollbar-thumb-[rgb(var(--border)/0.7)] scrollbar-track-[rgb(var(--surface)/1)]">
        <div className="space-y-5">{children}</div>
      </div>

      <div className="shrink-0 border-t border-border/60 px-6 pb-6 pt-3">
        <div className="mb-3 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              Estimated burn
            </p>
            <p className="text-xs text-muted">{estimate.basis}</p>
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <p className="text-xl font-bold leading-tight text-foreground">
              {hasEstimate ? (
                <AnimatedNumber
                  value={estimate.calories}
                  format={formatEnergy}
                />
              ) : (
                '–'
              )}{' '}
              <span className="text-sm font-semibold text-muted">
                {energy.unit}
              </span>
            </p>
            {hasEstimate && estimate.epoc != null && (
              <p className="text-xs text-muted">
                +
                <AnimatedNumber
                  value={estimate.epoc}
                  format={formatEnergy}
                />{' '}
                EPOC
              </p>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl bg-surface-highlight px-3 py-3 text-sm font-semibold text-foreground transition-all press-feedback focus-ring md:hover:bg-surface"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={!canSave}
            className="col-span-2 rounded-xl bg-primary px-3 py-3 text-sm font-semibold text-primary-foreground shadow-xs transition-all press-feedback focus-ring disabled:cursor-not-allowed disabled:bg-surface-highlight/60 disabled:text-muted md:hover:brightness-110"
          >
            {saveLabel}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

/** A titled group of the form; `optional` marks what may be left alone. */
export const SessionFormSection = ({
  title,
  optional = false,
  children,
}: SessionFormSectionProps) => (
  <section>
    <h4 className="mb-2 text-sm font-semibold text-foreground">
      {title}
      {optional && (
        <span className="text-xs font-normal text-muted"> (optional)</span>
      )}
    </h4>
    {children}
  </section>
);

/** The tiny line under a field that says what it changes. */
export const SessionFieldHint = ({
  className = 'mt-1.5',
  children,
}: {
  className?: string;
  children: ReactNode;
}) => (
  <p className={`text-[10px] leading-snug text-muted ${className}`}>
    {children}
  </p>
);

/**
 * A field that opens a picker: its value, and an optional second line inside or
 * `hint` below. With `onClear`, a set value can be removed again.
 */
export const SessionPickerField = ({
  label,
  value,
  detail,
  hint,
  onClick,
  ariaLabel,
  isEmpty = false,
  onClear,
  clearLabel,
}: SessionPickerFieldProps) => {
  const canClear = Boolean(onClear) && !isEmpty;

  return (
    <div className="min-w-0">
      {label && <p className="mb-1.5 text-xs text-muted">{label}</p>}
      <div className="relative">
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          className={`flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-highlight py-3 pl-4 text-left transition-all pressable-inline focus-ring md:hover:border-muted/50 ${canClear ? 'pr-11' : 'pr-4'}`}
        >
          <span className="min-w-0">
            <span
              className={`block truncate text-base font-medium ${isEmpty ? 'text-muted' : 'text-foreground'}`}
            >
              {value}
            </span>
            {detail && (
              <span className="mt-0.5 block text-xs text-muted">{detail}</span>
            )}
          </span>
          {!canClear && (
            <ChevronsUpDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-muted"
            />
          )}
        </button>
        {/* A sibling, since a button cannot hold a button. */}
        {canClear && (
          <button
            type="button"
            onClick={onClear}
            aria-label={clearLabel}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-lg text-muted focus-ring press-feedback md:hover:text-foreground"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {hint && <SessionFieldHint>{hint}</SessionFieldHint>}
    </div>
  );
};
