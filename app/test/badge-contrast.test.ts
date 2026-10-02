import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../src/anim/contrast';
import { CANVAS_BACKGROUND, FLOW_PALETTE } from '../src/anim/palette';
import { PALETTE } from '../src/engine/MaxGraphEngine';
import { BADGE_PALETTE, badgeColor } from '../src/engine/speedBadges';

describe('speed badge colours', () => {
  for (const theme of ['light', 'dark'] as const) {
    const c = BADGE_PALETTE[theme];
    it(`${theme}: the default text has 4.5:1 on the canvas and the halo is the canvas colour`, () => {
      expect(c.fill).toBe(CANVAS_BACKGROUND[theme]);
      expect(c.text).toBe(PALETTE[theme].text);
      expect(contrastRatio(c.text, c.fill)).toBeGreaterThanOrEqual(4.5);
    });
    it(`${theme}: every flow palette colour gets text with 4.5:1 against the canvas`, () => {
      for (const { hex } of FLOW_PALETTE) {
        expect(contrastRatio(badgeColor(hex, theme), CANVAS_BACKGROUND[theme]), hex).toBeGreaterThanOrEqual(4.5);
      }
    });
    it(`${theme}: awkward colours (pure yellow, pure blue, mid grey, short hex) end up at 4.5:1 too`, () => {
      for (const hex of ['#ffff00', '#0000ff', '#808080', '#fff', '#000000', '#ffffff', '#111827']) {
        expect(contrastRatio(badgeColor(hex, theme), CANVAS_BACKGROUND[theme]), hex).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it('keeps a colour that already passes, and darkens (light) or lightens (dark) one that does not', () => {
    expect(badgeColor('#15803d', 'light')).toBe('#15803d');
    expect(badgeColor('#ffff00', 'light')).not.toBe('#ffff00');
    expect(badgeColor('#2563eb', 'dark')).not.toBe('#2563eb');
  });

  it('uses the theme text colour for a missing or unusable base colour', () => {
    expect(badgeColor(undefined, 'light')).toBe('#000000');
    expect(badgeColor('red', 'dark')).toBe('#e5e7eb');
  });
});
