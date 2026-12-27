import React, { useState } from 'react';
import { Activity } from 'lucide-react';

const HUB_TITLES = [
  ['steps', 'Steps'],
  ['workout', 'Workouts'],
  ['cardio', 'Cardio'],
];

/**
 * The Activity bar's icon and title: `Activity`, or `Activity / Steps` inside
 * a hub.
 *
 * One title stays mounted in every state and only `data-*` flags change, so
 * the motion is all CSS transitions (`.hub-title-*` in index.css): opening and
 * closing slide the ` / Steps` part, going straight from one hub to another
 * rolls the word, and a tap mid-way reverses from wherever it is. No timers,
 * no measuring, no per-frame React work.
 *
 * Inside a hub, tapping `Activity` is a second way back.
 */
export const ActivityHubTitle = ({
  activeHub = null,
  onBack,
}: {
  activeHub?: string | null;
  onBack?: () => void;
}) => {
  const hub = HUB_TITLES.some(([key]) => key === activeHub) ? activeHub : null;
  // `word` keeps the last hub's name in place while it slides out.
  const [view, setView] = useState(() => ({
    hub,
    word: hub ?? 'steps',
    rolls: false,
  }));
  if (view.hub !== hub) {
    setView({
      hub,
      word: hub ?? view.word,
      rolls: hub !== null && view.hub !== null,
    });
  }

  const isOpen = hub !== null;
  const wordIndex = HUB_TITLES.findIndex(([key]) => key === view.word);

  return (
    <div className="flex items-center gap-3 min-w-0">
      <Activity
        className="text-accent-blue shrink-0"
        size={32}
        aria-hidden="true"
      />
      <h1
        aria-label={
          isOpen ? `Activity / ${HUB_TITLES[wordIndex][1]}` : 'Activity'
        }
        data-open={isOpen}
        className="hub-title flex min-w-0 items-baseline whitespace-nowrap text-2xl md:text-3xl font-black"
      >
        {/* Large text sizes shorten the parent, never the hub name. */}
        <span className="relative flex min-w-0">
          {isOpen && (
            <button
              type="button"
              onClick={() => onBack?.()}
              aria-label="Activity overview"
              className="peer absolute -inset-x-1.5 -inset-y-2.5 rounded-lg focus-ring"
            />
          )}
          <span className="hub-title-parent truncate pointer-events-none peer-active:opacity-60">
            Activity
          </span>
        </span>
        {/* Closed, it takes no width, so it never squeezes the buttons. */}
        <span
          aria-hidden="true"
          className={`inline-flex shrink-0 items-baseline font-bold pointer-events-none ${isOpen ? '' : 'w-0'}`}
        >
          <span className="hub-title-part mx-1 md:mx-1.5 text-muted">/</span>
          <span className="hub-title-part hub-title-part-late relative text-xl md:text-2xl text-foreground">
            {HUB_TITLES.map(([key, label], index) => (
              <span
                key={key}
                data-label={label}
                data-place={
                  index === wordIndex
                    ? 'here'
                    : index < wordIndex
                      ? 'above'
                      : 'below'
                }
                data-rolls={view.rolls}
                className="hub-title-word"
              />
            ))}
          </span>
        </span>
      </h1>
    </div>
  );
};
