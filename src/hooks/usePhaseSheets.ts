import { useCallback, useMemo, useState } from 'react';
import { useAnimatedModal } from './useAnimatedModal.ts';
import type { AnimatedModal } from './useAnimatedModal.ts';

export type PhaseSheetName =
  'create' | 'edit' | 'break' | 'checkIn' | 'review' | 'weeks' | 'goal';

export interface PhaseSheets {
  modals: Record<PhaseSheetName, AnimatedModal>;
  /** The phase the sheets are about; none for `create`. */
  phaseId: string | null;
  open: (sheet: PhaseSheetName, phaseId?: string) => void;
}

/** The open state of every phase sheet. `open` never changes identity. */
export const usePhaseSheets = (): PhaseSheets => {
  const create = useAnimatedModal();
  const edit = useAnimatedModal();
  const pause = useAnimatedModal();
  const checkIn = useAnimatedModal();
  const review = useAnimatedModal();
  const weeks = useAnimatedModal();
  const goal = useAnimatedModal();
  const [phaseId, setPhaseId] = useState<string | null>(null);

  const modals = useMemo(
    () => ({ create, edit, break: pause, checkIn, review, weeks, goal }),
    [create, edit, pause, checkIn, review, weeks, goal]
  );
  const openers = useMemo(
    () => ({
      create: create.open,
      edit: edit.open,
      break: pause.open,
      checkIn: checkIn.open,
      review: review.open,
      weeks: weeks.open,
      goal: goal.open,
    }),
    [
      create.open,
      edit.open,
      pause.open,
      checkIn.open,
      review.open,
      weeks.open,
      goal.open,
    ]
  );
  const open = useCallback(
    (sheet: PhaseSheetName, id?: string) => {
      if (id !== undefined) {
        setPhaseId(id);
      }
      openers[sheet]();
    },
    [openers]
  );

  return useMemo(() => ({ modals, phaseId, open }), [modals, phaseId, open]);
};
