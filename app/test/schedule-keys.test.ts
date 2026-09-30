import { describe, expect, it } from 'vitest';
import { cellKey, composing, keyTarget, scopeValue, parseScopeValue } from '../src/ui/scheduleKeys';
import type { ScheduleScope } from '../src/schedule/schedule';

const rows = ['e1', 'e2', 'e3'];

describe('keyTarget (schedule table keyboard)', () => {
  it('Enter and ArrowDown move to the same column one row down; Shift+Enter and ArrowUp one row up', () => {
    expect(keyTarget(rows, 'e1', 'vlan', { key: 'Enter', shiftKey: false })).toEqual({ rowId: 'e2', col: 'vlan' });
    expect(keyTarget(rows, 'e2', 'vlan', { key: 'ArrowDown', shiftKey: false })).toEqual({ rowId: 'e3', col: 'vlan' });
    expect(keyTarget(rows, 'e2', 'notes', { key: 'Enter', shiftKey: true })).toEqual({ rowId: 'e1', col: 'notes' });
    expect(keyTarget(rows, 'e3', 'notes', { key: 'ArrowUp', shiftKey: false })).toEqual({ rowId: 'e2', col: 'notes' });
  });

  it('at the first or last row there is nowhere to go: Enter still commits (null target), arrows do nothing', () => {
    expect(keyTarget(rows, 'e3', 'vlan', { key: 'Enter', shiftKey: false })).toBeNull();
    expect(keyTarget(rows, 'e1', 'vlan', { key: 'ArrowUp', shiftKey: false })).toBeNull();
  });

  it('other keys are not handled (Tab and left/right stay native)', () => {
    for (const key of ['Tab', 'ArrowLeft', 'ArrowRight', 'a']) expect(keyTarget(rows, 'e1', 'vlan', { key, shiftKey: false })).toBeUndefined();
  });

  it('keys pressed while an IME is composing are left to the IME (no commit, no move)', () => {
    for (const key of ['Enter', 'ArrowDown', 'ArrowUp']) {
      expect(keyTarget(rows, 'e1', 'vlan', { key, shiftKey: false, isComposing: true })).toBeUndefined();
      expect(keyTarget(rows, 'e1', 'vlan', { key, shiftKey: false, keyCode: 229 })).toBeUndefined();
    }
    expect(composing({ isComposing: true })).toBe(true);
    expect(composing({ keyCode: 229 })).toBe(true);
    expect(composing({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(composing({})).toBe(false);
  });

  it('cellKey is unique per row and column', () => {
    expect(cellKey('e1', 'vlan')).not.toBe(cellKey('e1', 'notes'));
    expect(cellKey('a|b', 'c')).not.toBe(cellKey('a', 'b|c'));
  });
});

describe('scope select value', () => {
  it('round-trips each scope kind', () => {
    for (const s of [{ kind: 'all' }, { kind: 'layer', layerId: 'L:2' }, { kind: 'selection', ids: ['x'] }] as ScheduleScope[]) {
      const v = scopeValue(s);
      expect(typeof v).toBe('string');
      const back = parseScopeValue(v);
      if (s.kind === 'selection') expect(back).toBe('selection');
      else expect(back).toEqual(s);
    }
  });
});
