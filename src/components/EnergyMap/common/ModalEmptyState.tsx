import React from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface ModalEmptyStateProps {
  icon: LucideIcon;
  iconClassName?: string;
  title: string;
  description?: string;
  error?: string | null;
  children?: ReactNode;
}

/** Shared by the empty state and its list, so a short list keeps the size. */
export const MODAL_LIST_MIN_HEIGHT_CLASS = 'min-h-[min(46dvh,340px)]';

/** The main action of an empty state. */
export const EMPTY_STATE_ACTION_CLASS =
  'inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition-all press-feedback focus-ring md:hover:brightness-110';

/**
 * What a list modal shows instead of its list: an icon, what is missing, how to
 * fill it, and an optional action (`children`).
 */
export const ModalEmptyState = ({
  icon: Icon,
  iconClassName = 'text-accent-blue',
  title,
  description,
  error,
  children,
}: ModalEmptyStateProps) => (
  <div
    className={`flex ${MODAL_LIST_MIN_HEIGHT_CLASS} flex-col items-center justify-center px-4 py-8 text-center`}
  >
    <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-border/60 bg-surface-highlight shadow-sm">
      <Icon size={30} aria-hidden="true" className={iconClassName} />
    </div>
    <h4 className="mt-5 text-lg font-bold text-foreground">{title}</h4>
    {description && (
      <p className="mt-2 max-w-xs text-sm text-muted">{description}</p>
    )}
    {error && (
      <p role="alert" className="mt-3 max-w-xs text-sm text-accent-orange">
        {error}
      </p>
    )}
    {children && <div className="mt-6">{children}</div>}
  </div>
);
