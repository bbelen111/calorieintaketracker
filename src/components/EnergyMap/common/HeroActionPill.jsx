import React from 'react';
import { Utensils } from 'lucide-react';
import { HERO_ACTION_ICONS_BY_KEY } from './heroActionIcons';
import { HeroProgressOutline } from './HeroProgressOutline';

// The pill is one of the hero buttons (`bg-primary`, `rounded-xl`, `px-3.5 py-2.5`,
// semibold, a 20px icon) with a progress outline on top, so it hugs its content
// and matches TrackerScreen's segmented header pill box (`36.875px` mobile /
// `46.75px` desktop). That box must be *derived* the way theirs is, never a
// fixed rem height: the root font is 13.5px mobile / 17px desktop, and the
// height is `py-2.5` + max(icon 20px, label line box). `leading-none
// md:leading-normal` keeps this pill's line box under the icon on phones
// (where sibling buttons hide or line-clamp their label so their content is
// icon-driven) and equal to it on desktop, which lands on 36.875px / 46.75px —
// identical to TrackerScreen, LogbookScreen and ActivityScreen at both
// breakpoints.
const OUTLINE_RADIUS_PX = 8.625; // concentric inside `rounded-xl` (10.125px at 13.5px root)

/**
 * Home's hero action as one tappable control: a readout for today plus the
 * action behind it, in a single tap target.
 *
 * It renders a display `model` built by `buildHeroActionModel`
 * (`utils/calculations/heroActionMetrics.js`) and knows nothing about which
 * metric it is: `iconKey`, `value`, `unit`, `progress` and `ariaLabel` are all it
 * needs. `progress` is a 0-100 outline fill (0 shows the empty track), or `null`
 * for a metric with no goal (a plain readout with no outline at all).
 *
 * It is a *sibling* of the other screens' hero buttons, not a lookalike: same
 * `bg-primary` fill, `rounded-xl`, `px-3.5 py-2.5`, semibold label, no shadow
 * utility and no rim of its own (the global `button.bg-primary` sheen/glow rule
 * styles it and its siblings alike) and the same press/hover behaviour — it just
 * carries a number and a progress outline. It hugs its content with
 * `whitespace-nowrap`, so a long number widens it instead of wrapping onto a
 * second line or clipping. `shrink-0` matters: the hero title row must wrap the
 * pill rather than squeeze it.
 *
 * The outline (`HeroProgressOutline`, shared with the tiles) is drawn in a
 * bright pale ice-blue (`--accent-blue-light`) so it reads as blue while still
 * contrasting clearly against the solid `bg-primary` fill on every theme.
 */
export const HeroActionPill = ({
  model,
  onPress,
  className = '',
  ariaLabel,
}) => {
  const Icon = HERO_ACTION_ICONS_BY_KEY[model?.iconKey] ?? Utensils;

  return (
    <button
      type="button"
      onClick={onPress}
      aria-label={ariaLabel ?? model?.ariaLabel}
      className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2.5 font-semibold text-primary-foreground transition-all press-feedback focus-ring md:hover:brightness-110 ${className}`.trim()}
    >
      <HeroProgressOutline
        progress={model?.progress}
        radius={OUTLINE_RADIUS_PX}
        colorVar="--accent-blue-light"
      />
      <Icon size={20} className="shrink-0" aria-hidden="true" />
      <span className="tabular-nums leading-none md:leading-normal whitespace-nowrap">
        {model?.value}
        {model?.unit ? (
          <>
            {' '}
            <span className="text-[0.9em] opacity-85">{model.unit}</span>
          </>
        ) : null}
      </span>
    </button>
  );
};

HeroActionPill.displayName = 'HeroActionPill';
