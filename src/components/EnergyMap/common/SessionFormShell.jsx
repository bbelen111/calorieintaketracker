import React from 'react';
import { ChevronsUpDown, Info, Star } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { useUnits } from '../../../hooks/useUnits';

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
}) => {
  const { energy } = useUnits();
  const hasEstimate = estimate.calories > 0;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      overlayClassName={overlayClassName}
      contentClassName="w-full max-w-md h-[min(88dvh,800px)] flex flex-col overflow-hidden! p-0"
    >
      <div className="shrink-0 border-b border-border/60 px-6 pb-4 pt-6">
        <div className="flex items-center gap-3">
          <Icon
            size={26}
            aria-hidden="true"
            className={`shrink-0 ${iconClassName}`}
          />
          <h3 className="min-w-0 flex-1 text-foreground font-bold text-xl leading-tight">
            {title}
          </h3>
          <button
            type="button"
            onClick={() => onOpenInfo?.()}
            aria-label={infoLabel}
            className="-m-2 shrink-0 rounded-full p-2 text-muted transition-all pressable-inline focus-ring md:hover:text-foreground"
          >
            <Info size={20} />
          </button>
        </div>
        {dateLabel && (
          <p className="mt-1 text-xs font-medium text-accent-blue">
            {dateLabel}
          </p>
        )}
        {/* Import hides itself without watch sync, which can empty this row. */}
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
              {hasEstimate
                ? `~${energy.value(estimate.calories, { grouping: false })}`
                : '–'}{' '}
              <span className="text-sm font-semibold text-muted">
                {energy.unit}
              </span>
            </p>
            {hasEstimate && estimate.epoc != null && (
              <p className="text-xs text-muted">
                +~{energy.value(estimate.epoc, { grouping: false })} EPOC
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
export const SessionFormSection = ({ title, optional = false, children }) => (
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

/** A field that opens a picker: its value, and an optional second line. */
export const SessionPickerField = ({
  label,
  value,
  detail,
  onClick,
  ariaLabel,
  isEmpty = false,
}) => (
  <div className="min-w-0">
    {label && <p className="mb-1.5 text-xs text-muted">{label}</p>}
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-highlight px-4 py-3 text-left transition-all pressable-inline focus-ring md:hover:border-muted/50"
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
      <ChevronsUpDown
        size={16}
        aria-hidden="true"
        className="shrink-0 text-muted"
      />
    </button>
  </div>
);
