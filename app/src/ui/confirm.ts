import type { EditorController } from '../state/editor';

export function confirmDiscard(controller: EditorController): boolean {
  return !controller.store.getState().dirty || window.confirm('Discard unsaved changes?');
}
