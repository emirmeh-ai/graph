import type { ScheduleScope } from '../schedule/schedule';

export interface CellTarget {
  rowId: string;
  col: string;
}

/**
 * Where a key press in an editable schedule cell moves the focus, like a spreadsheet:
 * Enter / ArrowDown go one row down in the same column, Shift+Enter / ArrowUp one row up.
 * `null`: the key is handled but there is no row to go to (Enter then just commits).
 * `undefined`: not our key (Tab, left/right and typing stay native).
 */
export interface KeyInfo {
  key: string;
  shiftKey: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * True while an IME is composing (Japanese, Chinese, Korean input): Enter, arrows and Escape then belong to the IME.
 * keyCode 229 covers browsers that report the composition keydown without `isComposing`.
 */
export const composing = (e: { isComposing?: boolean; keyCode?: number }) => !!e.isComposing || e.keyCode === 229;

export function keyTarget(rowIds: readonly string[], rowId: string, col: string, e: KeyInfo): CellTarget | null | undefined {
  if (composing(e)) return undefined;
  let step: number;
  if (e.key === 'Enter') step = e.shiftKey ? -1 : 1;
  else if (e.key === 'ArrowDown') step = 1;
  else if (e.key === 'ArrowUp') step = -1;
  else return undefined;
  const next = rowIds[rowIds.indexOf(rowId) + step];
  return next === undefined ? null : { rowId: next, col };
}

/** Value of the `data-cell` attribute that identifies an editable cell. JSON so no separator can collide. */
export const cellKey = (rowId: string, col: string) => JSON.stringify([rowId, col]);

/** The scope select's option value. A selection is a snapshot, so it maps back to "take the selection now". */
export function scopeValue(scope: ScheduleScope): string {
  if (scope.kind === 'layer') return `layer:${scope.layerId}`;
  return scope.kind;
}

export function parseScopeValue(value: string): 'all' | 'selection' | ScheduleScope {
  if (value.startsWith('layer:')) return { kind: 'layer', layerId: value.slice('layer:'.length) };
  return value === 'selection' ? 'selection' : { kind: 'all' };
}

/** Inverse of cellKey; null for anything else. */
export function parseCellKey(key: string | null | undefined): CellTarget | null {
  try {
    const v: unknown = JSON.parse(key ?? '');
    return Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string' ? { rowId: v[0], col: v[1] } : null;
  } catch {
    return null;
  }
}

/** Ctrl+D (Cmd+D on Mac): copy the cell above into the focused cell, like a spreadsheet's fill down. */
export const isFillDown = (e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean; isComposing?: boolean; keyCode?: number }) =>
  !composing(e) && !!(e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'd';

/** The id of the row above `rowId` (the source of a fill down), or undefined for the first row. */
export const rowAbove = (rowIds: readonly string[], rowId: string): string | undefined => {
  const i = rowIds.indexOf(rowId);
  return i > 0 ? rowIds[i - 1] : undefined;
};
