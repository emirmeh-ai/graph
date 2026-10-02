import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../src/anim/contrast';
import { CANVAS_BACKGROUND } from '../src/anim/palette';
import { PALETTE } from '../src/engine/MaxGraphEngine';
import { BADGE_PALETTE } from '../src/engine/speedBadges';

describe('speed badge colours', () => {
  for (const theme of ['light', 'dark'] as const) {
    const c = BADGE_PALETTE[theme];
    it(`${theme}: text has 4.5:1 on the pill and the border has 3:1 against the canvas`, () => {
      expect(contrastRatio(c.text, c.fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.stroke, CANVAS_BACKGROUND[theme])).toBeGreaterThanOrEqual(3);
    });
    it(`${theme}: the pill is filled with the canvas colour and text and border come from the engine palette`, () => {
      expect(c.fill).toBe(CANVAS_BACKGROUND[theme]);
      expect(c.text).toBe(PALETTE[theme].text);
      expect(c.stroke).toBe(PALETTE[theme].stroke);
    });
  }
});
