import type { EditorController } from '../state/editor';

export function confirmDiscard(controller: EditorController): boolean {
  // The replacing action keeps a recovery copy of the open diagram, so this is a confirmation, not a loss.
  return !controller.store.getState().dirty || window.confirm('Replace the open diagram? Its unsaved changes are kept under File > Recover earlier copy.');
}
