import React from 'react';
import { ChevronRight, Utensils } from 'lucide-react';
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
const CAP_OUTLINE_RADIUS_PX = 12;
const CAP_OUTLINE_STROKE_PX = 3;

/**
 * Home's hero action as one tappable control: a readout for today plus the
 * action behind it, in a single tap target.
 *
 * It renders a display `model` built by `buildHeroActionModel`
 * (`utils/calculations/heroActionMetrics.js`) and knows nothing about which
 * metric it is: `iconKey`, `value`, `unit`, `capLabel`, `capPrimary`,
 * `capUnit`, `capBadge`, `capSecondary`, `progress` and `ariaLabel` are all it
 * needs. `progress` is a 0-100 outline
 * fill (0 shows the empty track), or `null` for a metric with no goal (a plain
 * readout with no outline at all).
 *
 * Variants:
 * - `'default'`: sibling of the other screens' hero buttons (`bg-primary`,
 *   single-line readout).
 * - `'cap'`: 3-row dark high-contrast readout capsule used inside Home's
 *   colored goal cap (and Settings -> Home & Tips live preview).
 */
export const HeroActionPill = ({
  model,
  onPress,
  className = '',
  ariaLabel,
  variant = 'default',
}) => {
  const Icon = HERO_ACTION_ICONS_BY_KEY[model?.iconKey] ?? Utensils;

  if (variant === 'cap') {
    const labelText = model?.capLabel ?? model?.shortLabel ?? '';
    const badgeText = model?.capBadge ?? null;
    const topText = model?.capPrimary ?? model?.value ?? '—';
    const unitText = model?.capUnit ?? '';
    const bottomText =
      model?.capSecondary !== undefined
        ? model.capSecondary
        : (model?.unit ?? '');
    return (
      <button
        type="button"
        onClick={onPress}
        aria-label={ariaLabel ?? model?.ariaLabel}
        className={`home-hero-cap-pill relative inline-flex shrink-0 flex-col rounded-2xl px-3.5 py-2.5 text-left leading-tight transition-all press-feedback focus-ring md:hover:brightness-110 ${className}`.trim()}
      >
        <HeroProgressOutline
          progress={model?.progress}
          radius={CAP_OUTLINE_RADIUS_PX}
          colorVar="--accent-blue-light"
          strokeWidth={CAP_OUTLINE_STROKE_PX}
        />
        <span className="flex w-full items-center justify-between gap-2.5 text-[11px] font-semibold leading-none opacity-80">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Icon size={14} className="shrink-0" aria-hidden="true" />
            <span>{labelText}</span>
          </span>
          <span className="inline-flex items-center gap-0.5 whitespace-nowrap tabular-nums">
            {badgeText ? <span className="opacity-90">{badgeText}</span> : null}
            <ChevronRight
              size={13}
              className="shrink-0 opacity-70"
              aria-hidden="true"
            />
          </span>
        </span>
        <span className="mt-1.5 flex items-baseline gap-1 whitespace-nowrap leading-none tabular-nums">
          <span className="text-xl font-bold">{topText}</span>
          {unitText ? (
            <span className="text-xs font-semibold opacity-75">{unitText}</span>
          ) : null}
        </span>
        {bottomText ? (
          <span className="mt-1 block text-[12px] font-medium leading-tight whitespace-nowrap opacity-80 tabular-nums">
            {bottomText}
          </span>
        ) : null}
      </button>
    );
  }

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
