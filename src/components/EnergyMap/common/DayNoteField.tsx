import { useEffect, useRef, useState } from 'react';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { MAX_NOTES_LENGTH } from '../../../utils/sessions/sessionFields.ts';
import type { DateKey } from '../../../types/primitives.ts';

/**
 * The day's note. It is saved on leaving the field or the sheet, not per
 * keystroke. Give it `key={dateKey}`, so each day starts from its own text.
 */
export const DayNoteField = ({ dateKey }: { dateKey: DateKey }) => {
  const saved = useEnergyMapStore(
    (state) => state.userData.dayNotes?.[dateKey]?.text ?? ''
  );
  const [draft, setDraft] = useState(saved);
  const draftRef = useRef(draft);

  // Closing the sheet does not blur the field first.
  useEffect(
    () => () =>
      useEnergyMapStore.getState().setDayNote(dateKey, draftRef.current),
    [dateKey]
  );

  return (
    <textarea
      aria-label="Note for this day"
      placeholder="Add a note"
      value={draft}
      rows={2}
      maxLength={MAX_NOTES_LENGTH}
      onChange={(event) => {
        setDraft(event.target.value);
        draftRef.current = event.target.value;
      }}
      onBlur={() => useEnergyMapStore.getState().setDayNote(dateKey, draft)}
      className="block w-full resize-none rounded-xl border border-border/60 bg-surface-highlight/40 px-4 py-3 text-base leading-relaxed text-foreground placeholder:text-muted focus-ring"
    />
  );
};
