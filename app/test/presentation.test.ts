import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Presentation } from '../src/ui/Presentation';
import { TimelineClock } from '../src/anim/clock';
import type { Scene } from '../src/anim/scenes';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const scenes = [
  { name: 'One', duration: null, flows: [], layers: [] },
  { name: 'Two', duration: null, flows: [], layers: [] },
  { name: 'Three', duration: null, flows: [], layers: [] },
] as unknown as Scene[];

let root: Root | undefined;
const fs = { resolve: undefined as (() => void) | undefined, reject: undefined as ((e: unknown) => void) | undefined, exits: 0 };

beforeEach(() => {
  fs.exits = 0;
  (document.documentElement as unknown as { requestFullscreen: () => Promise<void> }).requestFullscreen = () =>
    new Promise<void>((res, rej) => {
      fs.resolve = res;
      fs.reject = rej;
    });
  (document as unknown as { exitFullscreen: () => Promise<void> }).exitFullscreen = async () => {
    fs.exits++;
  };
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
});
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
  delete (document.documentElement as unknown as Record<string, unknown>).requestFullscreen;
  delete (document as unknown as Record<string, unknown>).exitFullscreen;
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
  vi.unstubAllGlobals();
});

async function mount() {
  const engine = { select: vi.fn(), zoomFit: vi.fn() };
  const overlay = { setSceneFilter: vi.fn(), onFrame: undefined as unknown };
  const clock = new TimelineClock();
  const onExit = vi.fn();
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => {
    r.render(createElement(Presentation, { engine: engine as never, anim: { clock, overlay: overlay as never }, scenes, onExit }));
  });
  return { engine, host, onExit };
}

const key = (k: string, target: EventTarget = window) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
};
const label = (host: HTMLElement) => host.querySelector('[data-testid=presentation-label]')!.textContent;

describe('Presentation keys', () => {
  it('Space on the surface steps, Escape exits', async () => {
    const { host, onExit } = await mount();
    expect(label(host)).toMatch(/^1 \/ 3/);
    await act(async () => void key(' '));
    expect(label(host)).toMatch(/^2 \/ 3/);
    await act(async () => void key('Escape'));
    expect(onExit).toHaveBeenCalled();
  });

  it('Space and Enter on a focused control button are left to the button (no step, no preventDefault)', async () => {
    const { host } = await mount();
    const exitButton = host.querySelector<HTMLButtonElement>('button[aria-label="Exit presentation"]')!;
    exitButton.focus();
    for (const k of [' ', 'Enter']) {
      const e = key(k, exitButton);
      expect(e.defaultPrevented).toBe(false);
    }
    expect(label(host)).toMatch(/^1 \/ 3/);
    expect(document.activeElement).toBe(exitButton);
  });

  it('Escape stays global even with a control focused', async () => {
    const { host, onExit } = await mount();
    const b = host.querySelector<HTMLButtonElement>('button[aria-label="Exit presentation"]')!;
    b.focus();
    await act(async () => void key('Escape', b));
    expect(onExit).toHaveBeenCalled();
  });
});

describe('Presentation fullscreen', () => {
  it('leaves fullscreen if the show ended before the request resolved', async () => {
    await mount();
    const r = root!;
    root = undefined;
    await act(async () => r.unmount());
    await act(async () => {
      fs.resolve!();
      await Promise.resolve();
    });
    expect(fs.exits).toBe(1);
  });

  it('refits after a refusal', async () => {
    const { engine } = await mount();
    const before = engine.zoomFit.mock.calls.length;
    await act(async () => {
      fs.reject!(new Error('refused'));
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(engine.zoomFit.mock.calls.length).toBeGreaterThan(before);
  });

  it('refits when the page is resized', async () => {
    const { engine } = await mount();
    const before = engine.zoomFit.mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new window.Event('resize'));
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(engine.zoomFit.mock.calls.length).toBeGreaterThan(before);
  });
});
