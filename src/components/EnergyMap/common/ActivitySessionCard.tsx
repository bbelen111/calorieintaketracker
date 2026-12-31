import { useState } from 'react';
import { Plus } from 'lucide-react';
import { ActivityHeroCard, HeroFacts } from './ActivityHeroCard.tsx';
import type { ReactNode } from 'react';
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
  scene: ReactNode;
  totalLogged: number;
  hintKey: string;
  hint: ReturnType<typeof useCardHint>;
  onOpenHub?: () => void;
  onLog?: () => void;
}

const KINDS = {
  workout: {
    logLabel: 'Log workout',
    hubLabel: 'Workout hub',
    emptyTitle: 'Log your first workout',
    emptyText: 'What you train lights up.',
    cardClass: 'activity-hero-card-workout md:hover:border-accent-blue/40',
    iconClass: 'text-accent-blue',
  },
  cardio: {
    logLabel: 'Log cardio',
    hubLabel: 'Cardio hub',
    emptyTitle: 'Log your first cardio',
    emptyText: 'Each session runs a lane.',
    cardClass: 'activity-hero-card-cardio md:hover:border-accent-red/40',
    iconClass: 'text-accent-red',
  },
};

/** Longer names take the smaller size, so most fit whole. */
const LONG_NAME = 14;

/**
 * The Workouts and Cardio cards on the Activity screen, over a picture of the
 * latest session: what it was, how long, then its details, each smaller than
 * the last. Its own burn is in the subtitle; the day's total and the EPOC are
 * in the Activity bar above.
 */
export const ActivitySessionCard = ({
  kind,
  icon,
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

  return (
    <ActivityHeroCard
      className={look.cardClass}
      icon={icon}
      iconClass={look.iconClass}
      title={title}
      subtitle={content?.subtitle ?? 'Nothing logged yet'}
      action={{ label: look.logLabel, icon: Plus, onClick: onLog }}
      scene={scene}
      hintKey={hintKey}
      isHintSeen={hint.isSeen}
      footerText={
        totalLogged > 0
          ? `${totalLogged} total logged`
          : 'View sessions & history'
      }
      hubLabel={look.hubLabel}
      onOpen={() => {
        hint.markSeen();
        onOpenHub?.();
      }}
    >
      <div
        key={contentKey}
        className={shown.hasChanged ? 'activity-session-swap' : ''}
      >
        {content ? (
          <>
            <p
              className={`truncate font-extrabold leading-tight text-foreground ${
                content.headline.length > LONG_NAME ? 'text-2xl' : 'text-3xl'
              }`}
            >
              {content.headline}
            </p>
            <p className="mt-0.5 mb-1 text-xl font-bold leading-none tabular-nums text-foreground">
              {content.minutes}
              <span className="ml-1 text-sm leading-none font-normal text-muted">
                min
              </span>
            </p>
            <HeroFacts facts={content.facts} />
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
    </ActivityHeroCard>
  );
};
