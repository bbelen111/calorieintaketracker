import React from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface ScreenHeaderActionGroupProps {
  ariaLabel: string;
  className?: string;
  children: ReactNode;
}

interface ScreenHeaderActionButtonProps {
  icon: LucideIcon;
  label?: string;
  position?: 'only' | 'first' | 'middle' | 'last';
  onClick: () => void;
  ariaLabel: string;
  title?: string;
  className?: string;
}

const RADIUS_CLASSES = {
  only: 'rounded-xl',
  first: 'rounded-l-xl',
  middle: 'rounded-none',
  last: 'rounded-r-xl',
};

export const ScreenHeaderActionGroup = ({
  ariaLabel,
  className = '',
  children,
}: ScreenHeaderActionGroupProps) => (
  <div
    role="group"
    aria-label={ariaLabel}
    className={`inline-flex shrink-0 items-center rounded-xl bg-primary text-primary-foreground ${className}`.trim()}
  >
    {children}
  </div>
);

export const ScreenHeaderActionDivider = () => (
  <span
    aria-hidden="true"
    className="h-5 w-[1.5px] shrink-0 rounded-full bg-black/35"
  />
);

export const ScreenHeaderActionButton = ({
  icon: Icon,
  label,
  position = 'only',
  onClick,
  ariaLabel,
  title,
  className = '',
}: ScreenHeaderActionButtonProps) => {
  const radiusClass = RADIUS_CLASSES[position] ?? RADIUS_CLASSES.only;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={title}
      className={`group/btn flex items-center justify-center gap-2 ${radiusClass} px-3.5 py-2.5 font-semibold transition-colors active:bg-white/15 focus-ring md:hover:bg-white/10 ${className}`.trim()}
    >
      <Icon
        size={20}
        aria-hidden="true"
        className="transition-transform group-active/btn:scale-90"
      />
      {label ? (
        <span className="hidden md:inline transition-transform group-active/btn:scale-95">
          {label}
        </span>
      ) : null}
    </button>
  );
};
