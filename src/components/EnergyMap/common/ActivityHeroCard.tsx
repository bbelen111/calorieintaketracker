import { ChevronRight } from 'lucide-react';
import { CardHintAnchor, CardHintFooter } from './CardHint.tsx';
import type { KeyboardEvent, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface HeroFact {
  strong: string;
  text?: string;
  /** Replaces the plain colour of `strong`. */
  toneClass?: string;
}

interface ActivityHeroCardProps {
  /** Glow and hover border. */
  className: string;
  icon: LucideIcon;
  iconClass: string;
  title: string;
  /** Sits after the title, such as the live dot. */
  titleMark?: ReactNode;
  subtitle: string;
  action?: {
    label: string;
    icon: LucideIcon;
    onClick?: () => void;
  } | null;
  /** The picture behind the words (common/ActivityScenes.tsx). */
  scene: ReactNode;
  hintKey: string;
  isHintSeen: boolean;
  footerText: string;
  hubLabel: string;
  onOpen: () => void;
  /** What fills the shared body, at its bottom edge. */
  children: ReactNode;
}

/** One line: a fact without room wraps out of sight as a whole. */
export const HeroFacts = ({ facts }: { facts: readonly HeroFact[] }) => (
  <ul className="flex flex-wrap gap-x-3 activity-hero-facts overflow-hidden text-sm text-muted tabular-nums">
    {facts.map(({ strong, text, toneClass = 'text-foreground' }) => (
      <li key={`${strong} ${text ?? ''}`} className="whitespace-nowrap">
        <span className={`font-semibold ${toneClass}`}>{strong}</span>
        {text && ` ${text}`}
      </li>
    ))}
  </ul>
);

/**
 * The frame of the Steps, Workouts and Cardio cards on the Activity screen.
 * One frame is what keeps them equally tall and laid out alike; put anything
 * that differs in the picture or the words. Design: docs/agents/activity-cards.md.
 */
export const ActivityHeroCard = ({
  className,
  icon: Icon,
  iconClass,
  title,
  titleMark,
  subtitle,
  action,
  scene,
  hintKey,
  isHintSeen,
  footerText,
  hubLabel,
  onOpen,
  children,
}: ActivityHeroCardProps) => {
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen();
    }
  };
  const ActionIcon = action?.icon;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={handleKeyDown}
      className={`relative w-full bg-surface rounded-2xl p-5 border border-border shadow-lg text-left transition-all focus-ring cursor-pointer active:scale-[0.99] activity-hero-card ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
      >
        {scene}
        {/* Keeps the hint readable over the picture. */}
        <div
          className={`absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-surface from-40% to-surface/0 transition-opacity duration-200 ${
            isHintSeen ? 'opacity-0' : ''
          }`}
        />
      </div>

      <div className="activity-over-scene relative flex items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <Icon
            className={`${iconClass} shrink-0`}
            size={28}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex items-center">
              <h2 className="text-foreground font-bold text-lg leading-tight">
                {title}
              </h2>
              <CardHintAnchor show={isHintSeen} hintKey={hintKey} size={14} />
              {titleMark}
            </div>
            <p className="text-muted text-sm truncate mt-0.5 tabular-nums">
              {subtitle}
            </p>
          </div>
        </div>
        {action && ActionIcon && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              action.onClick?.();
            }}
            aria-label={action.label}
            className="shrink-0 px-3.5 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold transition-all inline-flex items-center justify-center gap-2 press-feedback focus-ring md:hover:brightness-110"
          >
            <ActionIcon size={20} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="activity-hero-body activity-over-scene relative flex flex-col justify-end">
        {children}
      </div>

      <CardHintFooter
        show={!isHintSeen}
        hintKey={hintKey}
        className="relative flex items-center justify-between pt-3 gap-2"
      >
        <span className="text-muted text-xs">{footerText}</span>
        <span className="inline-flex items-center gap-0.5 text-accent-blue text-xs font-medium shrink-0">
          <span>{hubLabel}</span>
          <ChevronRight size={14} aria-hidden="true" />
        </span>
      </CardHintFooter>
    </div>
  );
};
