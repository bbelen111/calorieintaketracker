import React from 'react';
import { ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';

interface HeaderMorphPillProps {
  variant: 'activity' | 'logbook';
  isOpen: boolean;
  onBack?: () => void;
  backLabel: string;
  backTextClassName?: string;
  groupLabel?: string | null;
  children?: ReactNode;
}

/**
 * A tab header's action pill that morphs into Back on a drill-down, used by
 * the Activity and Logbook bars.
 *
 * Both sets of buttons stay mounted over one blue shape (`.header-pill-*` in
 * index.css). The shape is a full-size plate sliding under a fixed rounded
 * clip, so the pill appears to change width with a transform alone, and a tap
 * mid-way reverses from the current position; the layout width snaps once,
 * underneath. Buttons sit outside the clip so focus rings are never cut off.
 *
 * `variant` picks the widths in index.css. Wrap each resting button in
 * `header-pill-action` to give it the icon motion.
 */
export const HeaderMorphPill = ({
  variant,
  isOpen,
  onBack,
  backLabel,
  backTextClassName = '',
  groupLabel = null,
  children,
}: HeaderMorphPillProps) => (
  <div
    data-open={isOpen}
    className={`header-pill header-pill-${variant} relative flex shrink-0 justify-end text-primary-foreground`}
  >
    <div className="relative grid shrink-0 justify-items-end pointer-events-none">
      <span className="header-pill-glow header-pill-glow-rest rounded-xl" />
      <span className="header-pill-glow header-pill-glow-back rounded-xl" />
      <div className="absolute inset-0 overflow-hidden rounded-xl">
        <div className="header-pill-plate h-full w-full rounded-xl bg-primary" />
      </div>

      <div
        role={groupLabel ? 'group' : undefined}
        aria-label={groupLabel ?? undefined}
        aria-hidden={isOpen}
        inert={isOpen ? '' : undefined}
        className={`header-pill-rest relative col-start-1 row-start-1 flex items-center ${isOpen ? '' : 'pointer-events-auto'}`}
      >
        {children}
      </div>

      <button
        type="button"
        onClick={() => onBack?.()}
        aria-label={backLabel}
        aria-hidden={!isOpen}
        inert={isOpen ? undefined : ''}
        className={`header-pill-back group/btn relative col-start-1 row-start-1 flex items-center justify-center rounded-xl py-2.5 font-semibold transition-colors active:bg-white/15 focus-ring md:hover:bg-white/10 ${isOpen ? 'pointer-events-auto' : ''}`}
      >
        <span className="header-pill-chevron flex items-center gap-2">
          <ChevronLeft
            size={20}
            aria-hidden="true"
            className="transition-transform group-active/btn:-translate-x-0.5"
          />
          <span
            className={`leading-none md:leading-normal ${backTextClassName}`}
          >
            Back
          </span>
        </span>
      </button>
    </div>
  </div>
);
