import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WELCOME_KEY, WelcomeNote } from '../src/ui/WelcomeNote';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
/** The jsdom globals here have no localStorage, so the test brings a minimal one. */
class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}
beforeEach(() => vi.stubGlobal('localStorage', new MemStorage()));
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
});

async function mount() {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  const shown: boolean[] = [];
  await act(async () => r.render(createElement(WelcomeNote, { onShownChange: (s: boolean) => shown.push(s) })));
  return { host, shown };
}

describe('WelcomeNote', () => {
  it('shows once, then stays dismissed', async () => {
    const { host, shown } = await mount();
    expect(host.textContent).toMatch(/saved in this browser only/);
    expect(shown.at(-1)).toBe(true);
    await act(async () => host.querySelector('button')!.click());
    expect(host.textContent).toBe('');
    expect(shown.at(-1)).toBe(false);
    expect(localStorage.getItem(WELCOME_KEY)).toBe('1');
    await act(async () => root!.unmount());
    root = undefined;
    document.body.innerHTML = '';
    const again = await mount();
    expect(again.host.textContent).toBe('');
  });
});
