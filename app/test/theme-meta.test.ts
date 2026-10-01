import { describe, expect, it } from 'vitest';
import { applyTheme, THEME_COLOR } from '../src/theme';

describe('applyTheme theme-color', () => {
  it('updates every theme-color meta to match the chosen theme', () => {
    document.head.innerHTML =
      '<meta name="theme-color" content="#fff" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#000" media="(prefers-color-scheme: dark)">';
    applyTheme('dark');
    const all = [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content'));
    expect(all).toEqual([THEME_COLOR.dark, THEME_COLOR.dark]);
    applyTheme('light');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(THEME_COLOR.light);
  });
});
