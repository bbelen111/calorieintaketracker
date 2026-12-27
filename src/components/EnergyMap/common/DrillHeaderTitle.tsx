import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';

interface DrillHeaderTitleProps {
  icon: LucideIcon;
  title: string;
  /** Every drill-down this tab can show, as `[key, label]`. */
  parts: readonly (readonly [key: string, label: string])[];
  activePart?: string | null;
  onBack?: () => void;
}

/**
 * A tab header's icon and title: `Activity`, or `Activity / Steps` inside a
 * drill-down. Used by the Activity and Logbook bars.
 *
 * One title stays mounted in every state and only `data-*` flags change, so
 * the motion is all CSS transitions (`.hub-title-*` in index.css): opening and
 * closing slide the ` / Steps` part, going straight from one part to another
 * rolls the word, and a tap mid-way reverses from wherever it is. No timers,
 * no measuring, no per-frame React work.
 *
 * Inside a drill-down, tapping the parent title is a second way back.
 */
export const DrillHeaderTitle = ({
  icon: Icon,
  title,
  parts,
  activePart = null,
  onBack,
}: DrillHeaderTitleProps) => {
  const part = parts.some(([key]) => key === activePart) ? activePart : null;
  // `word` keeps the last part's name in place while it slides out.
  const [view, setView] = useState(() => ({
    part,
    word: part ?? parts[0][0],
    rolls: false,
  }));
  if (view.part !== part) {
    setView({
      part,
      word: part ?? view.word,
      rolls: part !== null && view.part !== null,
    });
  }

  const isOpen = part !== null;
  const wordIndex = parts.findIndex(([key]) => key === view.word);

  return (
    <div className="flex items-center gap-3 min-w-0">
      <Icon
        className="text-accent-blue shrink-0"
        size={32}
        aria-hidden="true"
      />
      <h1
        aria-label={isOpen ? `${title} / ${parts[wordIndex][1]}` : title}
        data-open={isOpen}
        className="hub-title flex min-w-0 items-baseline whitespace-nowrap text-2xl md:text-3xl font-black"
      >
        {/* Large text sizes shorten the parent, never the part name. */}
        <span className="relative flex min-w-0">
          {isOpen && (
            <button
              type="button"
              onClick={() => onBack?.()}
              aria-label={`${title} overview`}
              className="peer absolute -inset-x-1.5 -inset-y-2.5 rounded-lg focus-ring"
            />
          )}
          <span className="hub-title-parent truncate pointer-events-none peer-active:opacity-60">
            {title}
          </span>
        </span>
        {/* Closed, it takes no width, so it never squeezes the buttons. */}
        <span
          aria-hidden="true"
          className={`inline-flex shrink-0 items-baseline font-bold pointer-events-none ${isOpen ? '' : 'w-0'}`}
        >
          <span className="hub-title-part mx-1 md:mx-1.5 text-muted">/</span>
          <span className="hub-title-part hub-title-part-late relative text-xl md:text-2xl text-foreground">
            {parts.map(([key, label], index) => (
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
