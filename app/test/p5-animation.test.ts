import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TimelineClock } from '../src/anim/clock';
import { AnimationOverlay, readDensity, readMode } from '../src/anim/overlay';
import { MAX_LABEL, cleanLabel, parseFlow, serializeFlow } from '../src/anim/flows';
import { MAX_CAPTION, parseScenes, serializeScenes, type Scene } from '../src/anim/scenes';
import { readOverlayState } from '../src/export/frames';
import { Presentation } from '../src/ui/Presentation';
import { KEEP_MOTION_KEY, readKeepMotion, shouldReduceMotion, writeKeepMotion } from '../src/ui/motionPref';
import type { CellInfo, EngineEvent } from '../src/engine/DiagramEngine';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('flow token label and pulse style', () => {
  it('round-trips a label and the pulse style, and writes neither when unset', () => {
    const f = parseFlow('1', 'color=#2563eb;speed=80;dir=forward;style=pulse;offset=0;label=GET /api');
    expect(f).toMatchObject({ style: 'pulse', label: 'GET /api' });
    expect(parseFlow('1', serializeFlow(f!))).toEqual(f);
    const plain = serializeFlow(parseFlow('1', 'style=particle')!);
    expect(plain).not.toContain('label');
  });

  it('cleans a label: no separators, markup or control characters, at most 24 characters', () => {
    expect(cleanLabel('a;b=c<d>e')).toBe('a b c d e');
    expect(cleanLabel('x'.repeat(100))).toHaveLength(MAX_LABEL);
    expect(cleanLabel('  a\n\tb  ')).toBe('a b');
    expect(cleanLabel(5)).toBe('');
    // A hostile stored value cannot smuggle a second key into the flow text.
    expect(parseFlow('1', 'label=ok;speed=999;x')!.speed).toBe(999);
    expect(serializeFlow({ ...parseFlow('1', '')!, label: 'a;speed=1' })).not.toMatch(/speed=1(;|$)/);
  });

  it('an unknown style still falls back to particles', () => {
    expect(parseFlow('1', 'style=sparkle')!.style).toBe('particle');
  });
});

describe('scene caption', () => {
  it('is stored under a short key, capped, stripped of markup, and omitted when empty', () => {
    const scene: Scene = { name: 'A', flows: [], layers: [], duration: null, caption: 'Clients <b>call</b> the API' };
    const text = serializeScenes([scene, { name: 'B', flows: [], layers: [], duration: null }])!;
    const back = parseScenes(text);
    expect(back[0]!.caption).toBe('Clients bcall/b the API');
    expect(back[1]!.caption).toBeUndefined();
    expect(JSON.parse(text)[1]).not.toHaveProperty('c');
    expect(parseScenes(JSON.stringify([{ n: 'x', c: 'y'.repeat(1000) }]))[0]!.caption).toHaveLength(MAX_CAPTION);
  });
});

describe('document settings', () => {
  it('read mode and density, falling back to continuous and normal', () => {
    expect([readMode('causal'), readMode('scenario'), readMode('x'), readMode(null)]).toEqual(['causal', 'scenario', 'continuous', 'continuous']);
    expect([readDensity('fewer'), readDensity('more'), readDensity('lots'), readDensity(undefined)]).toEqual(['fewer', 'more', 'normal', 'normal']);
  });
});

function fakeEngine() {
  const listeners = new Set<(e: EngineEvent) => void>();
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const state = { cells: [] as CellInfo[], paths: [] as { id: string; d: string }[], doc: {} as Record<string, string> };
  const engine = {
    overlayHost: () => host,
    getCells: () => state.cells,
    edgePaths: () => state.paths,
    documentAttr: (n: string) => state.doc[n] ?? null,
    subscribe: (l: (e: EngineEvent) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { engine, host, state, emit: (e: EngineEvent) => listeners.forEach((l) => l(e)) };
}
const edge = (id: string, attrs: Record<string, string>): CellInfo => ({ id, kind: 'edge', label: '', attrs });

describe('overlay: density, pulse, token label', () => {
  const proto = (window as unknown as { SVGElement: { prototype: Record<string, unknown> } }).SVGElement.prototype;
  const saved = { len: proto.getTotalLength, at: proto.getPointAtLength };
  let overlay: AnimationOverlay | undefined;
  beforeEach(() => {
    proto.getTotalLength = function (this: Element) {
      return Number(/L(\d+)/.exec(this.getAttribute('d') ?? '')?.[1] ?? 0);
    };
    proto.getPointAtLength = (n: number) => ({ x: n, y: 0 });
  });
  afterEach(() => {
    overlay?.dispose();
    proto.getTotalLength = saved.len;
    proto.getPointAtLength = saved.at;
  });

  const visibleDots = (host: SVGGElement) => Array.from(host.querySelectorAll('circle')).filter((c) => c.getAttribute('visibility') === 'visible').length;

  function dotsAt(density: string | null) {
    const f = fakeEngine();
    if (density) f.state.doc.anim_density = density;
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;speed=50' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L960 0' }];
    overlay?.dispose();
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0.1);
    return visibleDots(f.host);
  }

  it('fewer dots, normal, more dots: the gap between dots stretches or shrinks', () => {
    const fewer = dotsAt('fewer');
    const normal = dotsAt(null);
    const more = dotsAt('more');
    expect(fewer).toBeLessThan(normal);
    expect(more).toBeGreaterThan(normal);
  });

  it('a pulse flow is one solid path whose opacity swells and fades with the clock, and is hidden before its start', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=pulse;speed=80;offset=1;color=#dc2626' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L200 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    const path = () => f.host.querySelector('path')!;
    overlay.draw(0.5);
    expect(path().getAttribute('visibility')).toBe('hidden');
    overlay.draw(1); // pulse time 0: the dimmest point
    const low = Number(path().getAttribute('stroke-opacity'));
    overlay.draw(2); // half a 2 s period later: the brightest
    const high = Number(path().getAttribute('stroke-opacity'));
    expect(path().getAttribute('visibility')).toBe('visible');
    expect(high).toBeGreaterThan(low + 0.5);
    expect(path().hasAttribute('stroke-dasharray')).toBe(false);
    overlay.draw(2);
    expect(Number(path().getAttribute('stroke-opacity'))).toBe(high); // a pure function of time
  });

  it('exported frames read the pulse opacity from the overlay', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=pulse;speed=80' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L200 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(1);
    const state = readOverlayState(f.host);
    expect(state.dashes).toHaveLength(1);
    expect(state.dashes[0]!.opacity).toBeCloseTo(0.72, 1); // half a period in: the brightest
    expect(state.dashes[0]!.dash).toEqual([]);
  });

  it('a token label rides on the dots in place of the link speed, as text only, and keeps the speed badge', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;speed=50;label=GET /api', link_speed: '10 Gbps' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L400 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(1.3);
    const texts = Array.from(f.host.querySelectorAll('text')).filter((t) => t.getAttribute('visibility') === 'visible').map((t) => t.textContent);
    expect(texts.length).toBeGreaterThan(0);
    for (const t of texts) expect(t).toBe('GET /api');
    expect(overlay.isLabelled('a')).toBe(false); // the static speed badge stays: the dots do not carry the speed
  });

  it('a token label works on an edge with no link speed', () => {
    const f = fakeEngine();
    f.state.cells = [edge('a', { anim_flow_1: 'style=particle;speed=50;label=ACK' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L400 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(1.3);
    expect(Array.from(f.host.querySelectorAll('text')).some((t) => t.textContent === 'ACK')).toBe(true);
  });

  it('scenario mode plays like continuous (the scenes narrow it from outside)', () => {
    const f = fakeEngine();
    f.state.doc.anim_mode = 'scenario';
    f.state.cells = [edge('a', { anim_flow_1: 'style=dash;speed=50' })];
    f.state.paths = [{ id: 'a', d: 'M0 0 L100 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0.3);
    expect(overlay.flowMode).toBe('scenario');
    expect(f.host.querySelector('path')!.getAttribute('visibility')).toBe('visible');
  });
});

describe('keep animations on', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (window as unknown as Record<string, unknown>).matchMedia;
  });

  it('is off by default and persists; reduced motion applies only while it is off', () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce') })) as never;
    expect(readKeepMotion()).toBe(false);
    expect(shouldReduceMotion()).toBe(true);
    writeKeepMotion(true);
    expect(store.get(KEEP_MOTION_KEY)).toBe('on');
    expect(shouldReduceMotion()).toBe(false);
    writeKeepMotion(false);
    expect(shouldReduceMotion()).toBe(true);
  });

  it('does nothing when the system does not ask for reduced motion', () => {
    window.matchMedia = (() => ({ matches: false })) as never;
    expect(shouldReduceMotion()).toBe(false);
  });
});

describe('presentation: caption and laser pointer', () => {
  let root: Root | undefined;
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number);
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  });
  afterEach(async () => {
    const r = root;
    root = undefined;
    if (r) await act(async () => r.unmount());
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  const scenes: Scene[] = [
    { name: 'One', flows: [], layers: [], duration: null, caption: 'First the request' },
    { name: 'Two', flows: [], layers: [], duration: null },
  ];

  async function mount() {
    const engine = { select: vi.fn(), zoomFit: vi.fn() };
    const overlay = { setSceneFilter: vi.fn(), onFrame: undefined as unknown };
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const r = root;
    await act(async () => {
      r.render(createElement(Presentation, { engine: engine as never, anim: { clock: new TimelineClock(), overlay: overlay as never }, scenes, onExit: vi.fn() }));
    });
    return host;
  }
  const key = async (k: string) => act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));

  it('shows the scene caption as text, and none for a scene without one', async () => {
    const host = await mount();
    expect(host.querySelector('[data-testid=presentation-caption]')?.textContent).toBe('First the request');
    await key('ArrowRight');
    expect(host.querySelector('[data-testid=presentation-caption]')).toBeNull();
    await key('ArrowLeft');
    expect(host.querySelector('[data-testid=presentation-caption]')?.textContent).toBe('First the request');
  });

  it('L toggles the laser pointer, which hides the cursor over the surface; the Laser button does the same', async () => {
    const host = await mount();
    const surface = () => host.querySelector('[data-testid=presentation-surface]')!;
    expect(host.querySelector('[data-testid=laser]')).toBeNull();
    expect(surface().className).toContain('cursor-pointer');
    await key('l');
    expect(host.querySelector('[data-testid=laser]')).not.toBeNull();
    expect(surface().className).toContain('cursor-none');
    await key('L');
    expect(host.querySelector('[data-testid=laser]')).toBeNull();
    const button = [...host.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Laser pointer')!;
    await act(async () => button.click());
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('[data-testid=laser]')).not.toBeNull();
  });
});
