import type { Theme } from './engine/DiagramEngine';

const KEY = 'graph-theme';

/** Saved choice if there is one (storage can be blocked), otherwise the OS preference. */
export function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // storage unavailable: fall through to the OS preference
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const THEME_COLOR: Record<Theme, string> = { light: '#ffffff', dark: '#1e293b' };

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  // An explicit choice overrides the media-specific tags in index.html.
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', THEME_COLOR[theme]));
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // not persisted; still applied for this session
  }
}
