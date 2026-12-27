import type { AnimatedModal } from '../hooks/useAnimatedModal.ts';

/** What a hook needs to open its modal and to know when a draft is live. */
export type ModalControl = Pick<
  AnimatedModal,
  'isOpen' | 'isClosing' | 'open' | 'requestClose'
>;

/** Opens the shared confirm dialog. */
export interface ConfirmActionRequest {
  title: string;
  description: string;
  label: string;
  tone: 'default' | 'danger' | 'success';
  onConfirm: () => void;
}
export type RequestConfirmAction = (request: ConfirmActionRequest) => void;

export type EntryMode = 'add' | 'edit';

/** What every modal takes; `isClosing` runs the exit animation. */
export interface ModalBaseProps {
  isOpen: boolean;
  isClosing: boolean;
  onClose: () => void;
}

/** A picker ends by saving or cancelling, so it has no `onClose`. */
export interface PickerModalBaseProps {
  isOpen: boolean;
  isClosing: boolean;
  onCancel: () => void;
}
