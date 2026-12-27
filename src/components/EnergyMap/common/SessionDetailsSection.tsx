import React, { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection';
import {
  MAX_NOTES_LENGTH,
  MAX_TITLE_LENGTH,
} from '../../../utils/sessions/sessionFields';
import type { ReactNode } from 'react';
import type { SessionDraft } from '../../../types/sessions.ts';

interface SessionDetailsSectionProps {
  session: SessionDraft;
  onChange: (session: SessionDraft) => void;
  children?: ReactNode;
}

const FIELD_CLASS =
  'w-full bg-surface-highlight text-foreground placeholder:text-muted px-4 py-3 rounded-lg border border-border focus:border-accent-blue focus:outline-hidden focus-ring text-base';

/**
 * The collapsed "Optional details" of the cardio / training forms: a title and
 * notes, after whatever measured fields the form passes as `children`.
 */
export const SessionDetailsSection = ({
  session,
  onChange,
  children,
}: SessionDetailsSectionProps) => {
  const id = useId();
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-lg border border-border bg-surface-highlight/40">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={`${id}-content`}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between gap-3 rounded-lg p-3 text-left text-sm font-semibold text-foreground pressable-inline focus-ring"
      >
        Optional details
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={`shrink-0 text-muted transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      <CollapsibleSection expanded={expanded}>
        <div id={`${id}-content`} className="space-y-4 px-3 pt-1 pb-3">
          {children}
          <div>
            <label
              htmlFor={`${id}-title`}
              className="mb-1.5 block text-xs text-muted"
            >
              Title
            </label>
            <input
              id={`${id}-title`}
              type="text"
              value={session.title ?? ''}
              maxLength={MAX_TITLE_LENGTH}
              onChange={(event) =>
                onChange({ ...session, title: event.target.value })
              }
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label
              htmlFor={`${id}-notes`}
              className="mb-1.5 block text-xs text-muted"
            >
              Notes
            </label>
            <textarea
              id={`${id}-notes`}
              value={session.notes ?? ''}
              rows={3}
              maxLength={MAX_NOTES_LENGTH}
              onChange={(event) =>
                onChange({ ...session, notes: event.target.value })
              }
              className={`${FIELD_CLASS} resize-none`}
            />
          </div>
        </div>
      </CollapsibleSection>
    </div>
  );
};
