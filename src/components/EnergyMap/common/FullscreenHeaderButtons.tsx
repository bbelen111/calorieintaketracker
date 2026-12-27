import React from 'react';
import { ChevronLeft } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

type ActionPosition = keyof typeof ACTION_RADIUS_CLASSES;

interface FullscreenBackButtonProps {
  onClick: () => void;
  ariaLabel?: string;
  className?: string;
}

interface FullscreenHeaderActionPillProps {
  ariaLabel?: string;
  isGroup?: boolean;
  className?: string;
  children: ReactNode;
}

interface FullscreenHeaderActionButtonProps {
  icon?: LucideIcon;
  iconSize?: number;
  label?: string;
  showLabelOnMobile?: boolean;
  position?: ActionPosition;
  onClick: () => void;
  ariaLabel: string;
  title?: string;
  className?: string;
  children?: ReactNode;
}

export const FULLSCREEN_HEADER_PILL_CLASS =
  'fullscreen-action-pill inline-flex shrink-0 items-center rounded-xl bg-primary text-primary-foreground';

const ACTION_RADIUS_CLASSES = {
  only: 'rounded-xl',
  first: 'rounded-l-xl',
  middle: 'rounded-none',
  last: 'rounded-r-xl',
};

export const FullscreenBackButton = ({
  onClick,
  ariaLabel = 'Back',
  className = '',
}: FullscreenBackButtonProps) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    className={`p-2 -ml-2 rounded-lg text-muted md:hover:text-foreground md:hover:bg-surface-highlight transition-colors pressable-inline focus-ring shrink-0 ${className}`.trim()}
  >
    <ChevronLeft size={24} />
  </button>
);

export const FullscreenHeaderActionPill = ({
  ariaLabel,
  isGroup = false,
  className = '',
  children,
}: FullscreenHeaderActionPillProps) => (
  <div
    role={isGroup ? 'group' : undefined}
    aria-label={isGroup ? ariaLabel : undefined}
    className={`${FULLSCREEN_HEADER_PILL_CLASS} ${className}`.trim()}
  >
    {children}
  </div>
);

export const FullscreenHeaderActionDivider = () => (
  <span
    aria-hidden="true"
    className="h-5 w-[1.5px] shrink-0 rounded-full bg-black/35"
  />
);

export const FullscreenHeaderActionButton = ({
  icon: Icon,
  iconSize = 18,
  label,
  showLabelOnMobile = false,
  position = 'only',
  onClick,
  ariaLabel,
  title,
  className = '',
  children,
}: FullscreenHeaderActionButtonProps) => {
  const radiusClass =
    ACTION_RADIUS_CLASSES[position] ?? ACTION_RADIUS_CLASSES.only;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={title}
      className={`group/btn flex items-center justify-center gap-2 ${radiusClass} px-3.5 py-2 font-semibold transition-colors active:bg-white/15 focus-ring md:hover:bg-white/10 ${className}`.trim()}
    >
      {Icon && (
        <Icon
          size={iconSize}
          aria-hidden="true"
          className="shrink-0 transition-transform group-active/btn:scale-90"
        />
      )}
      {label ? (
        <span
          className={`${showLabelOnMobile ? 'inline' : 'hidden md:inline'} text-sm transition-transform group-active/btn:scale-95`}
        >
          {label}
        </span>
      ) : null}
      {children}
    </button>
  );
};
