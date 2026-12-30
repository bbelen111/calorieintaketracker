import { useMemo, useState } from 'react';
import { shallow } from 'zustand/shallow';
import { useAnimatedModal } from '../../../../../hooks/useAnimatedModal.ts';
import { useEnergyMapStore } from '../../../../../store/useEnergyMapStore.ts';
import { listUntypedWorkouts } from '../../../../../utils/imports/describeImport.ts';
import { CardioTypeListModal } from '../../lists/CardioTypeListModal.tsx';
import { TrainingTypeListModal } from '../../lists/TrainingTypeListModal.tsx';
import type { ImportHub } from '../../../../../hooks/useImportHub.ts';
import type {
  ImportGroup,
  UntypedWorkouts,
} from '../../../../../utils/imports/describeImport.ts';

/** One button per activity without a type; picking one settles all of them. */
export const ImportWorkoutTypes = ({
  hub,
  group,
}: {
  hub: ImportHub;
  group: ImportGroup;
}) => {
  const { cardioTypes, trainingTypes } = useEnergyMapStore(
    (state) => ({
      cardioTypes: state.cardioTypes,
      trainingTypes: state.trainingTypes,
    }),
    shallow
  );
  const picker = useAnimatedModal();
  const [active, setActive] = useState<UntypedWorkouts | null>(null);
  const untyped = useMemo(
    () =>
      listUntypedWorkouts(
        [...group.fresh, ...group.clashes].filter(({ id }) =>
          hub.selectedIds.has(id)
        )
      ),
    [group, hub.selectedIds]
  );
  if (untyped.length === 0) {
    return null;
  }

  const Picker =
    active?.kind === 'training' ? TrainingTypeListModal : CardioTypeListModal;

  return (
    <div className="border-t border-border/60 px-4 py-3">
      <h5 className="text-xs font-semibold text-muted">
        What should these be saved as?
      </h5>
      <ul className="mt-2 space-y-2">
        {untyped.map((entry) => {
          const chosen = hub.chosenTypes[entry.key];
          const types = entry.kind === 'training' ? trainingTypes : cardioTypes;
          return (
            <li key={entry.key}>
              <button
                type="button"
                onClick={() => {
                  setActive(entry);
                  picker.open();
                }}
                className="flex w-full items-center gap-3 rounded-lg border border-border bg-surface-highlight px-3 py-2.5 text-left text-sm pressable-card focus-ring"
              >
                <span className="min-w-0 flex-1 text-foreground">
                  {entry.label}
                  <span className="text-muted"> · {entry.count}</span>
                </span>
                <span
                  className={`max-w-[55%] text-right font-semibold ${chosen ? 'text-foreground' : 'text-accent-blue'}`}
                >
                  {chosen ? (types[chosen]?.label ?? chosen) : 'Choose type'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {untyped.some(({ key }) => !hub.chosenTypes[key]) && (
        <p className="mt-2 text-xs text-muted">
          Workouts without a type are left out.
        </p>
      )}
      {active && (picker.isOpen || picker.isClosing) && (
        <Picker
          isOpen={picker.isOpen}
          isClosing={picker.isClosing}
          selectedType={hub.chosenTypes[active.key] ?? null}
          onClose={picker.requestClose}
          onSelect={(type) => {
            hub.chooseType(active.key, type);
            picker.requestClose();
          }}
        />
      )}
    </div>
  );
};
