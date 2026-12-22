import React from 'react';
import { AlertCircle, ChevronRight, Plus } from 'lucide-react';
import { HeroProgressOutline } from './HeroProgressOutline';

const OUTLINE_RADIUS_PX = 11; // concentric inside `rounded-2xl` (13.5px at 13.5px root) and its 1px border

/**
 * A Home readout tile for a hero metric - the same design, class for class, as
 * the original Weight / Body Fat tiles (label, large value, muted caption,
 * chevron), now the shell for whichever metric a tile slot is set to. Weight and
 * Body Fat are just two of the metrics it can show, including their staleness
 * warning chip.
 *
 * It renders a display model from `buildHeroActionModel`
 * (`utils/calculations/heroActionMetrics.js`) and, like the pill, knows nothing
 * about which metric it is: `shortLabel` / `primary` / `primaryUnit` /
 * `caption` / `warning` / `progress` / `actionKind` are all it needs
 * (`actionKind: 'add'` renders a `+` icon; `'navigate'` renders a chevron). A
 * metric with a goal draws the same progress outline as the pill
 * (`HeroProgressOutline`); a plain reading (Weight, resting HR) has none and
 * stays flat like its neighbours.
 */
export const HeroActionTile = ({
  model,
  onPress,
  className = '',
  ariaLabel,
  variant = 'default',
}) => {
  const isStraddle = variant === 'straddle';
  const surfaceClass = isStraddle
    ? 'home-hero-straddle-tile z-10 border-border/80 md:hover:border-border md:hover:brightness-105'
    : 'bg-surface-highlight/50 border-border/50 md:hover:bg-surface-highlight md:hover:border-border/80';

  return (
    <button
      onClick={onPress}
      type="button"
      aria-label={ariaLabel ?? model?.ariaLabel}
      className={`group relative w-full text-left rounded-2xl p-3 md:p-4 border transition-all active:scale-[0.99] pressable-card focus-ring ${surfaceClass} ${className}`.trim()}
    >
      <HeroProgressOutline
        progress={model?.progress}
        radius={OUTLINE_RADIUS_PX}
      />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-muted text-xs font-medium truncate">
            {model?.shortLabel}
          </p>
          <p className="text-2xl md:text-3xl font-bold text-foreground leading-tight mt-1 flex items-baseline gap-1 tabular-nums">
            <span className="shrink-0">{model?.primary}</span>
            {model?.primaryUnit && (
              <span className="text-xs md:text-sm font-semibold text-muted shrink-0">
                {model.primaryUnit}
              </span>
            )}
            {model?.warning && (
              <span className="inline-flex items-center gap-0.5 text-accent-yellow text-[10px] font-medium truncate min-w-0">
                <AlertCircle size={10} className="shrink-0" />
                {model.warning}
              </span>
            )}
          </p>
          <p className="text-muted text-[11px] mt-1 truncate">
            {model?.caption || ' '}
          </p>
        </div>
        {model?.actionKind === 'add' ? (
          <Plus
            size={18}
            data-trailing-icon="plus"
            aria-hidden="true"
            className="text-muted/60 shrink-0 mt-0.5 md:group-hover:text-primary transition-colors"
          />
        ) : (
          <ChevronRight
            size={20}
            data-trailing-icon="chevron"
            aria-hidden="true"
            className="text-muted/60 shrink-0 mt-1 md:group-hover:text-primary transition-colors"
          />
        )}
      </div>
    </button>
  );
};

HeroActionTile.displayName = 'HeroActionTile';
