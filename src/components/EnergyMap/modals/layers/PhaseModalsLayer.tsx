import { Suspense, useState } from 'react';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { lazyModal } from '../../../../utils/lazyModal.ts';
import { PhaseRemovalConfirm } from '../phases/PhaseRemovalConfirm.tsx';
import type {
  PhaseSheetName,
  PhaseSheets,
} from '../../../../hooks/usePhaseSheets.ts';
import type { DateKey } from '../../../../types/primitives.ts';

interface PhaseModalsLayerProps {
  sheets: PhaseSheets;
  /** A phase was created; show it. */
  onCreated: (phaseId: string) => void;
  /** The phase on show is gone. */
  onDeleted: () => void;
  onOpenDay: (date: DateKey) => void;
}

const PhaseCreateModal = lazyModal(() =>
  import('../phases/PhaseCreateModal.tsx').then(
    (module) => module.PhaseCreateModal
  )
);
const PhaseEditModal = lazyModal(() =>
  import('../phases/PhaseEditModal.tsx').then((module) => module.PhaseEditModal)
);
const PhaseBreakModal = lazyModal(() =>
  import('../phases/PhaseBreakModal.tsx').then(
    (module) => module.PhaseBreakModal
  )
);
const PhaseCheckInModal = lazyModal(() =>
  import('../phases/PhaseCheckInModal.tsx').then(
    (module) => module.PhaseCheckInModal
  )
);
const PhaseReviewModal = lazyModal(() =>
  import('../phases/PhaseReviewModal.tsx').then(
    (module) => module.PhaseReviewModal
  )
);
const PhaseWeeksModal = lazyModal(() =>
  import('../phases/PhaseWeeksModal.tsx').then(
    (module) => module.PhaseWeeksModal
  )
);
const PhaseGoalModal = lazyModal(() =>
  import('../phases/PhaseGoalModal.tsx').then((module) => module.PhaseGoalModal)
);
const PhaseInfoModal = lazyModal(() =>
  import('../info/PhaseInfoModal.tsx').then((module) => module.PhaseInfoModal)
);

/** Every phase sheet. Each one mounts when opened, so it starts fresh. */
export const PhaseModalsLayer = ({
  sheets,
  onCreated,
  onDeleted,
  onOpenDay,
}: PhaseModalsLayerProps) => {
  const storedPhase = useEnergyMapStore(
    (state) => state.phasePlans.find(({ id }) => id === sheets.phaseId) ?? null
  );
  const removePhase = useEnergyMapStore((state) => state.removePhase);
  // A sheet that removes its phase still has to close with it on show.
  const [phase, setPhase] = useState(storedPhase);
  if (storedPhase && storedPhase !== phase) {
    setPhase(storedPhase);
  }
  const { modals, open } = sheets;
  const isShown = (name: PhaseSheetName) =>
    modals[name].isOpen || modals[name].isClosing;
  const stateOf = (name: PhaseSheetName) => ({
    isOpen: modals[name].isOpen,
    isClosing: modals[name].isClosing,
    onClose: modals[name].requestClose,
  });
  /** One sheet gives way to another. */
  const switchTo = (from: PhaseSheetName, to: PhaseSheetName) => () => {
    modals[from].requestClose();
    open(to);
  };

  return (
    <Suspense fallback={null}>
      {isShown('create') && (
        <PhaseCreateModal {...stateOf('create')} onCreated={onCreated} />
      )}
      {isShown('info') && <PhaseInfoModal {...stateOf('info')} />}
      {phase && (
        <>
          {isShown('goal') && (
            <PhaseGoalModal
              {...stateOf('goal')}
              phase={phase}
              onEditPlan={switchTo('goal', 'edit')}
              onEndPhase={switchTo('goal', 'review')}
            />
          )}
          {isShown('weeks') && (
            <PhaseWeeksModal
              {...stateOf('weeks')}
              phase={phase}
              onOpenDay={onOpenDay}
            />
          )}
          {isShown('checkIn') && (
            <PhaseCheckInModal
              {...stateOf('checkIn')}
              phase={phase}
              onEditPlan={switchTo('checkIn', 'edit')}
            />
          )}
          {isShown('edit') && (
            <PhaseEditModal
              {...stateOf('edit')}
              phase={phase}
              onDeleted={onDeleted}
            />
          )}
          {isShown('break') && (
            <PhaseBreakModal {...stateOf('break')} phase={phase} />
          )}
          {isShown('review') && (
            <PhaseReviewModal
              {...stateOf('review')}
              phase={phase}
              onPlanNext={() => open('create')}
              onDeleted={onDeleted}
            />
          )}
          {isShown('delete') && (
            <PhaseRemovalConfirm
              modal={modals.delete}
              phaseName={phase.name}
              action="Delete"
              onConfirm={() => {
                onDeleted();
                removePhase(phase.id);
              }}
            />
          )}
        </>
      )}
    </Suspense>
  );
};
