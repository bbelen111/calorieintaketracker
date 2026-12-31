import { useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { CardHintAnchor, CardHintFooter } from './CardHint.tsx';
import type { KeyboardEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { useCardHint } from '../../../hooks/useCardHint.ts';
import type { DateKey } from '../../../types/primitives.ts';

export interface WeekSummary {
  days: {
    dateKey: DateKey;
    isToday: boolean;
    count: number;
    minutes: number;
  }[];
  sessionCount: number;
  totalMinutes: number;
}

export interface LatestSession {
  label: string;
  dateKey: DateKey | null;
  relativeDate: string;
}

interface ActivitySessionCardProps {
  kind: 'workout' | 'cardio';
  icon: LucideIcon;
  title: string;
  /** Today's sessions; `label` is the latest one's type. */
  today: { count: number; minutes: number; label: string | null };
  week: WeekSummary;
  latest: LatestSession | null;
  totalLogged: number;
  hintKey: string;
  hint: ReturnType<typeof useCardHint>;
  onOpenHub?: () => void;
  onLog?: () => void;
}

const KINDS = {
  workout: {
    noun: 'workout',
    emptyText: 'No workouts logged today',
    hubLabel: 'Workout hub',
    cardClass: 'activity-hero-card-workout md:hover:border-accent-blue/40',
    iconClass: 'text-accent-blue',
    pillClass: 'bg-accent-blue',
  },
  cardio: {
    noun: 'cardio',
    emptyText: 'No cardio logged today',
    hubLabel: 'Cardio hub',
    cardClass: 'activity-hero-card-cardio md:hover:border-accent-red/40',
    iconClass: 'text-accent-red',
    pillClass: 'bg-accent-red',
  },
};

const WeekPills = ({
  days,
  pillClass,
}: {
  days: WeekSummary['days'];
  pillClass: string;
}) => (
  <div className="flex items-center gap-1.5">
    {days.map((day) => (
      <div
        key={day.dateKey}
        className={`h-2.5 w-3.5 rounded-[3px] transition-colors ${
          day.count > 0
            ? pillClass
            : day.isToday
              ? 'bg-surface-highlight'
              : 'bg-surface-highlight/55'
        }`}
        title={
          day.count > 0
            ? `${day.dateKey}: ${day.minutes} min`
            : `${day.dateKey}: Rest`
        }
      />
    ))}
  </div>
);

/**
 * The Workouts and Cardio cards on the Activity screen. A rest day is a header
 * and one row for the week. Once something is logged, today's minutes come in
 * with the week beside them. Today's burn is not repeated here: the Activity
 * bar above shows it for both.
 */
export const ActivitySessionCard = ({
  kind,
  icon: Icon,
  title,
  today,
  week,
  latest,
  totalLogged,
  hintKey,
  hint,
  onOpenHub,
  onLog,
}: ActivitySessionCardProps) => {
  const look = KINDS[kind];
  const isActive = today.count > 0;
  // Only a change fades in, never the first body: the card has its own entrance.
  const [body, setBody] = useState({ isActive, hasChanged: false });
  if (body.isActive !== isActive) {
    setBody({ isActive, hasChanged: true });
  }
  const swapClass = body.hasChanged ? 'activity-session-swap' : '';

  let weekCaption = '0 this week';
  if (week.sessionCount > 0) {
    weekCaption = `${week.sessionCount} this week · ${week.totalMinutes} min`;
  } else if (latest) {
    weekCaption = `Last: ${latest.label} · ${latest.relativeDate}`;
  }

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
      className={`w-full bg-surface rounded-2xl p-5 border border-border shadow-lg text-left transition-all focus-ring cursor-pointer active:scale-[0.99] activity-hero-card ${look.cardClass}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Icon
            className={`${look.iconClass} shrink-0`}
            size={24}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <span className="inline-flex items-center">
              <h2 className="text-foreground font-bold text-lg leading-tight">
                {title}
              </h2>
              <CardHintAnchor show={hint.isSeen} hintKey={hintKey} size={14} />
            </span>
            <p className="text-muted text-sm truncate mt-0.5">
              {isActive
                ? `${today.count} session${today.count === 1 ? '' : 's'} · ${today.label}`
                : look.emptyText}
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
          <span className="leading-none md:leading-normal">Log</span>
        </button>
      </div>

      {isActive ? (
        <div
          key="active"
          data-testid={`activity-${kind}-today`}
          className={`mt-4 grid grid-cols-2 items-start ${swapClass}`}
        >
          <div className="pr-4">
            <p
              className={`font-extrabold text-3xl tabular-nums leading-none ${
                today.minutes > 0 ? 'text-foreground' : 'text-muted/70'
              }`}
            >
              {today.minutes}
              <span className="text-sm font-normal text-muted ml-1">min</span>
            </p>
            <p className="text-muted text-xs mt-1.5">Duration today</p>
          </div>
          <div className="min-w-0 pl-4 border-l border-border/50">
            {/* As tall as the number beside it, so the two labels line up. */}
            <div className="flex h-[1em] items-center text-3xl leading-none">
              <WeekPills days={week.days} pillClass={look.pillClass} />
            </div>
            <p className="text-muted text-xs mt-1.5 truncate tabular-nums">
              {weekCaption}
            </p>
          </div>
        </div>
      ) : (
        <div
          key="rest"
          className={`mt-4 flex items-center justify-between gap-3 min-h-4 ${swapClass}`}
        >
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-medium text-muted/80 leading-none">
              Last 7d
            </span>
            <WeekPills days={week.days} pillClass={look.pillClass} />
          </div>
          <span className="text-sm text-muted tabular-nums truncate">
            {weekCaption}
          </span>
        </div>
      )}

      <CardHintFooter
        show={!hint.isSeen}
        hintKey={hintKey}
        className="flex items-center justify-between pt-3 gap-2"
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
