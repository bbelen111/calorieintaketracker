import { ConfirmActionModal } from '../common/ConfirmActionModal.tsx';
import type { AnimatedModal } from '../../../../hooks/useAnimatedModal.ts';

interface PhaseRemovalConfirmProps {
  modal: Pick<AnimatedModal, 'isOpen' | 'isClosing' | 'requestClose'>;
  phaseName: string;
  /** A phase that has only just begun is discarded, any other is deleted. */
  action: 'Delete' | 'Discard';
  onConfirm: () => void;
}

/** Asked before a phase is removed for good, wherever that starts. */
export const PhaseRemovalConfirm = ({
  modal,
  phaseName,
  action,
  onConfirm,
}: PhaseRemovalConfirmProps) => (
  <ConfirmActionModal
    isOpen={modal.isOpen}
    isClosing={modal.isClosing}
    title={`${action} phase`}
    description={`"${phaseName}" and its check-ins will be removed. Your food, weight and daily records stay.`}
    confirmLabel={action}
    onCancel={modal.requestClose}
    onConfirm={() => {
      modal.requestClose();
      onConfirm();
    }}
  />
);
