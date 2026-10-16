import { describe, expect, it } from 'vitest';
import { SHORTCUT_GROUPS, formatKeys } from '../src/ui/shortcuts';

describe('shortcut list', () => {
  it('has no duplicate key combo within a scope', () => {
    const seen = new Map<string, string>();
    for (const g of SHORTCUT_GROUPS) {
      for (const s of g.items) {
        const id = `${g.scope}:${s.keys.toLowerCase()}`;
        expect(seen.get(id), `${s.keys} in ${g.title} also in ${seen.get(id)}`).toBeUndefined();
        seen.set(id, g.title);
      }
    }
  });

  it('has the five groups, each entry with keys and a label', () => {
    expect(SHORTCUT_GROUPS.map((g) => g.title)).toEqual(['General', 'Editing', 'Tools', 'View', 'Present']);
    for (const g of SHORTCUT_GROUPS) for (const s of g.items) expect(Boolean(s.keys && s.label)).toBe(true);
  });

  it('shows Cmd for Ctrl on a Mac only', () => {
    expect(formatKeys('Ctrl+Shift+S', true)).toBe('Cmd+Shift+S');
    expect(formatKeys('Ctrl+Shift+S', false)).toBe('Ctrl+Shift+S');
    expect(formatKeys('Backspace', true)).toBe('Backspace');
  });
});
