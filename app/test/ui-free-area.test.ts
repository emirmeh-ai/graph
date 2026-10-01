import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useRef, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useFreeArea } from '../src/ui/useFreeArea';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const rect = (l: number, t: number, w: number, h: number) =>
  ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h, x: l, y: t, toJSON: () => ({}) }) as DOMRect;

function Harness({ flag }: { flag: boolean }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useFreeArea(ref, [flag]);
  return createElement(
    'div',
    { 'data-shell': '' },
    createElement(
      'div',
      { id: 'wrap' },
      createElement('div', { id: 'canvas', ref }),
      createElement('div', { id: 'card', 'data-chrome': 'left' }),
    ),
  );
}

async function setup() {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => r.render(createElement(Harness, { flag: false })));
  return { host, r };
}

describe('useFreeArea', () => {
  it('works without ResizeObserver', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.id === 'wrap' ? rect(0, 0, 1000, 700) : rect(0, 0, 0, 0);
    });
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal('ResizeObserver', undefined);
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const r = root;
    await act(async () => r.render(createElement(Harness, { flag: false })));
    expect(document.getElementById('canvas')!.style.left).toBe('12px');
  });

  it('sizes the canvas to the free area and never pads it (padding would offset every maxGraph pointer interaction)', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'wrap') return rect(0, 0, 1000, 700);
      if (this.id === 'card') return rect(12, 70, 280, 300); // left card reaching x = 292
      return rect(0, 0, 0, 0);
    });
    await setup();
    const canvas = document.getElementById('canvas')!;
    expect(canvas.style.padding).toBe('');
    expect(canvas.style.left).toBe('304px'); // 292 + 12 gap
    expect(canvas.style.top).toBe('12px');
    expect(canvas.style.right).toBe('12px');
    expect(canvas.style.bottom).toBe('12px');
  });

  it('does not move the scroll position when the layout flags change (the effect re-runs with fresh state)', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'wrap') return rect(0, 0, 1000, 700);
      if (this.id === 'card') return rect(12, 70, 280, 300);
      return rect(0, 0, 0, 0);
    });
    const { r } = await setup();
    const canvas = document.getElementById('canvas')!;
    canvas.scrollLeft = 250;
    canvas.scrollTop = 130;
    await act(async () => r.render(createElement(Harness, { flag: true })));
    expect(canvas.scrollLeft).toBe(250);
    expect(canvas.scrollTop).toBe(130);
    expect(canvas.style.left).toBe('304px');
  });
});
