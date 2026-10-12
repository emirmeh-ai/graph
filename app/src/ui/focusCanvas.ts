/**
 * Moves keyboard focus to the diagram. Delete, Backspace and the tool letters act only while the canvas or the page body has
 * focus (WCAG 2.1.4), so a button that selects cells on the canvas hands focus over; otherwise the selection it just made
 * could not be deleted with the keyboard.
 */
export const focusCanvas = (): void => document.getElementById('diagram-canvas')?.focus({ preventScroll: true });
