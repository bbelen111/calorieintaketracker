import { AlertCircle, AlertTriangle, ChevronRight, Plus } from 'lucide-react';
import { HERO_ACTION_TONES } from '../../../utils/calculations/heroActionMetrics.ts';
import { HeroProgressOutline } from './HeroProgressOutline.tsx';
import type {
  HeroActionModel,
  HeroActionTone,
} from '../../../utils/calculations/heroActionMetrics.ts';

interface ToneStyle {
  outlineColorVar: string;
  emphasisTextClass: string;
  flatBorderClass: string;
}

interface HeroActionTileProps {
  model: HeroActionModel | null | undefined;
  onPress?: () => void;
  className?: string;
  ariaLabel?: string;
  variant?: 'default' | 'straddle';
}

const OUTLINE_RADIUS_PX = 11; // concentric inside `rounded-2xl` (13.5px at 13.5px root) and its 1px border

const TONE_STYLES: Record<HeroActionTone, ToneStyle> = {
  [HERO_ACTION_TONES.DEFAULT]: {
    outlineColorVar: '--accent-blue',
    emphasisTextClass: 'text-muted',
    flatBorderClass: '',
  },
  [HERO_ACTION_TONES.ON_TARGET]: {
    outlineColorVar: '--accent-green',
    emphasisTextClass: 'text-accent-green font-medium',
    flatBorderClass: 'border-accent-green/40',
  },
  [HERO_ACTION_TONES.OVER]: {
    outlineColorVar: '--accent-red',
    emphasisTextClass: 'text-accent-red font-medium',
    flatBorderClass: 'border-accent-red/50',
  },
};

/**
 * A Home readout tile for a hero metric - the same design, class for class, as
 * the original Weight / Body Fat tiles (label, large value, muted caption,
 * chevron), now the shell for whichever metric a tile slot is set to. Weight and
 * Body Fat are just two of the metrics it can show, including their staleness
 * warning chip.
 *
 * It renders a display model from `buildHeroActionModel`
 * (`utils/calculations/heroActionMetrics.ts`) and, like the pill, knows nothing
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
}: HeroActionTileProps) => {
  const isStraddle = variant === 'straddle';
  const tone = model?.tone ?? HERO_ACTION_TONES.DEFAULT;
  const toneTarget = model?.toneTarget ?? 'caption';
  const toneStyle = TONE_STYLES[tone] ?? TONE_STYLES[HERO_ACTION_TONES.DEFAULT];
  const hasFlatBorder =
    model?.progress == null && Boolean(toneStyle.flatBorderClass);
  const surfaceClass = isStraddle
    ? `home-hero-straddle-tile z-10 ${
        hasFlatBorder
          ? toneStyle.flatBorderClass
          : 'border-border/80 md:hover:border-border'
      } md:hover:brightness-105`
    : `bg-surface-highlight/50 ${
        hasFlatBorder
          ? toneStyle.flatBorderClass
          : 'border-border/50 md:hover:border-border/80'
      } md:hover:bg-surface-highlight`;
  const showLabelTone =
    tone !== HERO_ACTION_TONES.DEFAULT && toneTarget === 'label';
  const showCaptionTone =
    tone !== HERO_ACTION_TONES.DEFAULT && toneTarget === 'caption';
  const showLabelWarning =
    tone === HERO_ACTION_TONES.OVER && toneTarget === 'label';
  const showCaptionWarning =
    tone === HERO_ACTION_TONES.OVER &&
    toneTarget === 'caption' &&
    Boolean(model?.caption);
  const captionLead = model?.captionLead;
  const isCriticalWarning = model?.warningSeverity === 'critical';

  return (
    <button
      onClick={onPress}
      type="button"
      data-tone={tone}
      aria-label={ariaLabel ?? model?.ariaLabel}
      className={`group relative w-full text-left rounded-2xl p-3 md:p-4 border transition-all active:scale-[0.99] pressable-card focus-ring ${surfaceClass} ${className}`.trim()}
    >
      <HeroProgressOutline
        progress={model?.progress}
        radius={OUTLINE_RADIUS_PX}
        colorVar={toneStyle.outlineColorVar}
      />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p
            className={`text-xs font-medium flex items-center gap-1 min-w-0 ${
              showLabelTone ? toneStyle.emphasisTextClass : 'text-muted'
            }`}
          >
            {showLabelWarning && (
              <AlertTriangle
                size={11}
                data-testid="hero-tile-warning-icon"
                aria-hidden="true"
                className="shrink-0"
              />
            )}
            <span className="truncate">{model?.shortLabel}</span>
          </p>
          <p className="text-2xl md:text-3xl font-bold text-foreground leading-tight mt-1 flex items-baseline gap-1 tabular-nums">
            <span className="shrink-0">{model?.primary}</span>
            {model?.primaryUnit && (
              <span className="text-xs md:text-sm font-semibold text-muted shrink-0">
                {model.primaryUnit}
              </span>
            )}
            {model?.warning && (
              <span
                className={`inline-flex items-center gap-0.5 text-[10px] truncate min-w-0 ${
                  isCriticalWarning
                    ? 'text-accent-red font-semibold'
                    : 'text-accent-yellow font-medium'
                }`}
              >
                {isCriticalWarning ? (
                  <AlertTriangle
                    size={10}
                    data-testid="hero-tile-warning-icon"
                    aria-hidden="true"
                    className="shrink-0"
                  />
                ) : (
                  <AlertCircle
                    size={10}
                    aria-hidden="true"
                    className="shrink-0"
                  />
                )}
                {model.warning}
              </span>
            )}
          </p>
          <p
            className={`text-[11px] mt-1 flex items-center gap-1 min-w-0 ${
              showCaptionTone ? toneStyle.emphasisTextClass : 'text-muted'
            }`}
          >
            {showCaptionWarning && (
              <AlertTriangle
                size={11}
                data-testid="hero-tile-warning-icon"
                aria-hidden="true"
                className="shrink-0"
              />
            )}
            <span className="truncate">
              {captionLead ? (
                <>
                  <span className={`font-medium ${captionLead.textClass}`}>
                    {captionLead.text}
                  </span>
                  {model.caption.slice(captionLead.text.length)}
                </>
              ) : (
                model?.caption || '\u00A0'
              )}
            </span>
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
