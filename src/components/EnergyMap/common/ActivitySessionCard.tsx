import { useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { CardHintAnchor, CardHintFooter } from './CardHint.tsx';
import type { KeyboardEvent, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { useCardHint } from '../../../hooks/useCardHint.ts';
import type { SessionCardContent } from '../../../utils/sessions/sessionCardContent.ts';

interface ActivitySessionCardProps {
  kind: 'workout' | 'cardio';
  icon: LucideIcon;
  title: string;
  /** The latest session in words; `null` before the first one. */
  content: SessionCardContent | null;
  /** Changes with the session, so new words fade in. */
  contentKey: string;
  /** The picture behind the words (common/ActivityScenes.tsx). */
  scene: ReactNode;
  totalLogged: number;
  hintKey: string;
  hint: ReturnType<typeof useCardHint>;
  onOpenHub?: () => void;
  onLog?: () => void;
}

const KINDS = {
  workout: {
    noun: 'workout',
    hubLabel: 'Workout hub',
    emptyTitle: 'Log your first workout',
    emptyText: 'What you train lights up.',
    cardClass: 'activity-hero-card-workout md:hover:border-accent-blue/40',
    iconClass: 'text-accent-blue',
  },
  cardio: {
    noun: 'cardio',
    hubLabel: 'Cardio hub',
    emptyTitle: 'Log your first cardio',
    emptyText: 'Each session runs a lane.',
    cardClass: 'activity-hero-card-cardio md:hover:border-accent-red/40',
    iconClass: 'text-accent-red',
  },
};

/**
 * The Workouts and Cardio cards on the Activity screen: the latest session's
 * main number over a picture of it. Always as tall as the Steps card
 * (`.activity-hero-body`). Today's burn is not repeated here: the Activity bar
 * above shows it for both. Design: docs/agents/activity-cards.md.
 */
export const ActivitySessionCard = ({
  kind,
  icon: Icon,
  title,
  content,
  contentKey,
  scene,
  totalLogged,
  hintKey,
  hint,
  onOpenHub,
  onLog,
}: ActivitySessionCardProps) => {
  const look = KINDS[kind];
  // Only a change fades in, never the first words: the card has its own entrance.
  const [shown, setShown] = useState({ contentKey, hasChanged: false });
  if (shown.contentKey !== contentKey) {
    setShown({ contentKey, hasChanged: true });
  }
  const swapClass = shown.hasChanged ? 'activity-session-swap' : '';

  const handleOpen = () => {
    hint.markSeen();
    onOpenHub?.();
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleOpen();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleOpen}
      onKeyDown={handleKeyDown}
      className={`relative w-full bg-surface rounded-2xl p-5 border border-border shadow-lg text-left transition-all focus-ring cursor-pointer active:scale-[0.99] activity-hero-card ${look.cardClass}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
      >
        {scene}
        {/* Keeps the hint readable over the picture. */}
        <div
          className={`absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-surface from-40% to-surface/0 transition-opacity duration-200 ${
            hint.isSeen ? 'opacity-0' : ''
          }`}
        />
      </div>

      <div className="activity-over-scene relative flex items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <Icon
            className={`${look.iconClass} shrink-0`}
            size={24}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex items-center">
              <h2 className="text-foreground font-bold text-lg leading-tight">
                {title}
              </h2>
              <CardHintAnchor show={hint.isSeen} hintKey={hintKey} size={14} />
            </div>
            <p className="text-muted text-sm truncate mt-0.5">
              {content?.subtitle ?? 'Nothing logged yet'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onLog?.();
          }}
          aria-label={`Log ${look.noun}`}
          className="shrink-0 px-3.5 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold transition-all inline-flex items-center justify-center gap-2 press-feedback focus-ring md:hover:brightness-110"
        >
          <Plus size={20} aria-hidden="true" />
        </button>
      </div>

      <div
        key={contentKey}
        data-testid={`activity-${kind}-body`}
        className={`activity-hero-body activity-over-scene relative flex flex-col justify-end ${swapClass}`}
      >
        {content ? (
          <>
            <p className="font-extrabold text-[2.5rem] tabular-nums leading-none text-foreground">
              {content.value}
              <span className="text-base font-normal text-muted ml-1.5">
                {content.unit}
              </span>
            </p>
            {/* One line: a fact without room wraps out of sight as a whole. */}
            <ul className="mt-2 flex flex-wrap gap-x-3 activity-hero-facts overflow-hidden text-sm text-muted tabular-nums">
              {content.facts.map(({ strong, text }) => (
                <li
                  key={`${strong} ${text ?? ''}`}
                  className="whitespace-nowrap"
                >
                  <span className="font-semibold text-foreground">
                    {strong}
                  </span>
                  {text && ` ${text}`}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className="max-w-[60%]">
            <p className="text-lg font-bold leading-tight text-foreground">
              {look.emptyTitle}
            </p>
            <p className="mt-1 text-sm text-muted">{look.emptyText}</p>
          </div>
        )}
      </div>

      <CardHintFooter
        show={!hint.isSeen}
        hintKey={hintKey}
        className="relative flex items-center justify-between pt-3 gap-2"
      >
        <span className="text-muted text-xs">
          {totalLogged > 0
            ? `${totalLogged} total logged`
            : 'View sessions & history'}
        </span>
        <span className="inline-flex items-center gap-0.5 text-accent-blue text-xs font-medium shrink-0">
          <span>{look.hubLabel}</span>
          <ChevronRight size={14} aria-hidden="true" />
        </span>
      </CardHintFooter>
    </div>
  );
};
