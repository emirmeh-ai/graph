/**
 * The one list of keyboard shortcuts the app really has, shown by the Help dialog. Keep it in step with the key handlers
 * (App.tsx, Presentation.tsx, the engine's Space-to-pan); the shortcuts test checks the list for clashes.
 * Keys are written with "Ctrl"; `formatKeys` shows Cmd on a Mac.
 */
export interface Shortcut {
  keys: string;
  label: string;
}

export interface ShortcutGroup {
  title: string;
  /** Shortcuts clash only inside one scope: the presentation owns the keyboard while it runs. */
  scope: 'editor' | 'present';
  items: Shortcut[];
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'General',
    scope: 'editor',
    items: [
      { keys: 'Ctrl+O', label: 'Open a file' },
      { keys: 'Ctrl+S', label: 'Save' },
      { keys: 'Ctrl+Shift+S', label: 'Save as' },
      { keys: 'Ctrl+Z', label: 'Undo' },
      { keys: 'Ctrl+Y', label: 'Redo' },
      { keys: 'Ctrl+Shift+Z', label: 'Redo' },
      { keys: '?', label: 'Show this help' },
    ],
  },
  {
    title: 'Editing',
    scope: 'editor',
    items: [
      { keys: 'Ctrl+C', label: 'Copy the selection' },
      { keys: 'Ctrl+X', label: 'Cut the selection' },
      { keys: 'Ctrl+V', label: 'Paste' },
      { keys: 'Ctrl+D', label: 'Duplicate the selection' },
      { keys: 'Ctrl+A', label: 'Select all' },
      { keys: 'Ctrl+G', label: 'Group' },
      { keys: 'Ctrl+Shift+G', label: 'Ungroup' },
      { keys: 'Delete', label: 'Delete the selection' },
      { keys: 'Backspace', label: 'Delete the selection' },
    ],
  },
  {
    title: 'Tools',
    scope: 'editor',
    items: [
      { keys: 'V', label: 'Select' },
      { keys: 'H', label: 'Hand (pan)' },
      { keys: 'C', label: 'Connect shapes' },
      { keys: 'L', label: 'Draw a line' },
      { keys: 'A', label: 'Draw an arrow' },
      { keys: 'P', label: 'Draw freehand (pen)' },
      { keys: 'Esc', label: 'Back to the Select tool' },
    ],
  },
  {
    title: 'View',
    scope: 'editor',
    items: [
      { keys: 'F', label: 'Fit the diagram to the window' },
      { keys: 'Space', label: 'Hold and drag to pan' },
    ],
  },
  {
    title: 'Present',
    scope: 'present',
    items: [
      { keys: 'Right', label: 'Next scene' },
      { keys: 'Down', label: 'Next scene' },
      { keys: 'PageDown', label: 'Next scene' },
      { keys: 'Space', label: 'Next scene' },
      { keys: 'Enter', label: 'Next scene' },
      { keys: 'Left', label: 'Previous scene' },
      { keys: 'Up', label: 'Previous scene' },
      { keys: 'PageUp', label: 'Previous scene' },
      { keys: 'Backspace', label: 'Previous scene' },
      { keys: 'Home', label: 'First scene' },
      { keys: 'End', label: 'Last scene' },
      { keys: 'P', label: 'Play or pause the animation' },
      { keys: 'Esc', label: 'End the presentation' },
    ],
  },
];

export const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');

/** "Ctrl+Shift+S" as shown to this user: Cmd instead of Ctrl on a Mac. */
export const formatKeys = (keys: string, mac = isMac()): string => (mac ? keys.replace(/\bCtrl\b/g, 'Cmd') : keys);
