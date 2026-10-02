import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useRef, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { inspectorMeetsStack, useFreeArea } from '../src/ui/useFreeArea';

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

let seen: ReturnType<typeof useFreeArea> | undefined;

function Harness({ flag, side = 'left' }: { flag: boolean; side?: string }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const insets = useFreeArea(ref, [flag]);
  seen = insets;
  return createElement(
    'div',
    { 'data-shell': '' },
    createElement(
      'div',
      { id: 'wrap' },
      createElement('div', { id: 'canvas', ref }),
      createElement('div', { id: 'card', 'data-chrome': side }),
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
  it('measures from the client box, so a scrollbar does not overstate the free area', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'canvas') return rect(0, 0, 1000, 700);
      if (this.id === 'card') return rect(900, 0, 100, 700);
      return rect(0, 0, 0, 0);
    });
    // 15px vertical scrollbar: clientWidth 985. Card is flush with the border box's right edge, so it reaches 85px into the client box.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.id === 'canvas' ? 985 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.id === 'canvas' ? 700 : 0;
    });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const r = root;
    await act(async () => r.render(createElement(Harness, { flag: false, side: 'right' })));
    // right = clientRight(985) - card.left(900) + GAP(12) = 97, not 112
    expect(seen!.right).toBe(97);
  });

  it('works without ResizeObserver', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.id === 'canvas' ? rect(0, 0, 1000, 700) : rect(0, 0, 0, 0);
    });
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal('ResizeObserver', undefined);
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const r = root;
    await act(async () => r.render(createElement(Harness, { flag: false })));
    expect(seen).toEqual({ top: 12, left: 12, right: 12, bottom: 12 });
  });

  it('reports the free-area insets but leaves the canvas full-bleed (bands beside the cards must keep taking pointer input)', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'canvas') return rect(0, 0, 1000, 700);
      if (this.id === 'card') return rect(12, 70, 280, 300); // left card reaching x = 292
      return rect(0, 0, 0, 0);
    });
    await setup();
    const canvas = document.getElementById('canvas')!;
    expect(seen).toEqual({ top: 12, left: 304, right: 12, bottom: 12 }); // 292 + 12 gap
    for (const side of ['top', 'left', 'right', 'bottom', 'padding'] as const) expect(canvas.style[side]).toBe('');
  });

  it('does not move the scroll position when the layout flags change (the effect re-runs with fresh state)', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'canvas') return rect(0, 0, 1000, 700);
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
    expect(seen?.left).toBe(304);
  });
});

describe('inspectorMeetsStack', () => {
  const insp = (bottom: number) => ({ width: 264, height: bottom - 68, bottom });
  it('does not reserve the inspector column while a short inspector ends above the cards', () => {
    expect(inspectorMeetsStack(insp(218), 542, 12)).toBe(false);
  });
  it('reserves it once the inspector reaches the cards (12px margin included)', () => {
    expect(inspectorMeetsStack(insp(540), 542, 12)).toBe(true);
    expect(inspectorMeetsStack(insp(530), 542, 12)).toBe(false);
  });
  it('never reserves for a hidden inspector or when there is no card', () => {
    expect(inspectorMeetsStack({ width: 0, height: 0, bottom: 0 }, 100, 12)).toBe(false);
    expect(inspectorMeetsStack(insp(600), Infinity, 12)).toBe(false);
  });
});
