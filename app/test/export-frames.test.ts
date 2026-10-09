import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TimelineClock } from '../src/anim/clock';
import { AnimationOverlay } from '../src/anim/overlay';
import { createFrameSource, placement, readOverlayState, type CanvasLike, type FrameDeps } from '../src/export/frames';
import type { CellInfo, EdgePath, EngineEvent } from '../src/engine/DiagramEngine';

function fakeEngine() {
  const listeners = new Set<(e: EngineEvent) => void>();
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const state = { cells: [] as CellInfo[], paths: [] as EdgePath[] };
  const engine = {
    overlayHost: () => host,
    getCells: () => state.cells,
    edgePaths: () => state.paths,
    subscribe: (l: (e: EngineEvent) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { engine, host, state };
}

const edge = (id: string, attrs: Record<string, string>): CellInfo => ({ id, kind: 'edge', label: '', attrs });

/** A canvas that records every call as text, so two frames can be compared without pixels. */
function recordingDeps(log: string[]): FrameDeps {
  const makeCtx = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, prop: string) => (...a: unknown[]) => {
          log.push(`${name}.${prop}(${a.map((x) => (typeof x === 'object' ? 'obj' : String(x))).join(',')})`);
        },
        set: (_t, prop: string, v) => {
          log.push(`${name}.${prop}=${String(v)}`);
          return true;
        },
      },
    );
  return {
    makeCanvas: (width, height) => {
      const ctx = makeCtx(`c${log.length}`);
      return { width, height, getContext: () => ctx } as unknown as CanvasLike;
    },
    loadSvg: async () => ({}) as CanvasImageSource,
    makePath: (d) => ({ d }),
    toBitmap: async () => ({ width: 0, height: 0 }) as ImageBitmap,
  };
}

describe('frame source', () => {
  const proto = (window as unknown as { SVGElement: { prototype: Record<string, unknown> } }).SVGElement.prototype;
  const saved = { len: proto.getTotalLength, at: proto.getPointAtLength };
  beforeEach(() => {
    proto.getTotalLength = function (this: Element) {
      return Number(/L(\d+)/.exec(this.getAttribute('d') ?? '')?.[1] ?? 0);
    };
    proto.getPointAtLength = (n: number) => ({ x: n, y: 0 });
  });
  let overlay: AnimationOverlay | undefined;
  afterEach(() => {
    overlay?.dispose();
    proto.getTotalLength = saved.len;
    proto.getPointAtLength = saved.at;
  });

  function setup() {
    const f = fakeEngine();
    f.state.cells = [
      edge('a', { anim_flow_1: 'style=particle;speed=50;color=#15803d', anim_flow_2: 'style=dash;speed=30;color=#1d4ed8', link_speed: '10 Gbps' }),
      edge('b', { anim_flow_1: 'style=particle;speed=80;dir=both' }),
    ];
    f.state.paths = [
      { id: 'a', d: 'M0 0 L960 0' },
      { id: 'b', d: 'M0 40 L400 40' },
    ];
    const clock = new TimelineClock();
    overlay = new AnimationOverlay(f.engine as never, clock);
    const svg = { svg: '<svg/>', width: 1000, height: 100, view: { scale: 1, x: 20, y: 10 } };
    return { f, clock, svg };
  }

  it('shows the live overlay state at the same time, whatever was drawn before', async () => {
    const { f, clock, svg } = setup();
    const src = await createFrameSource({ svg, overlayRoot: f.host, overlay: overlay!, clock, width: 500, height: 50 }, recordingDeps([]));
    src.stateAt(7.3); // an unrelated time first
    const frame = src.stateAt(1.25);
    overlay!.draw(1.25); // the live path
    const live = readOverlayState(f.host);
    expect(frame.dots.length).toBeGreaterThan(0);
    expect(frame.dashes.length).toBeGreaterThan(0);
    expect(frame).toEqual(live);
    expect(clock.time).toBe(1.25);
  });

  it('moves particles with time and matches an independent read of the DOM', async () => {
    const { f, clock, svg } = setup();
    const src = await createFrameSource({ svg, overlayRoot: f.host, overlay: overlay!, clock, width: 500, height: 50 }, recordingDeps([]));
    const a = src.stateAt(1);
    const b = src.stateAt(2);
    expect(b.dots[0]).not.toEqual(a.dots[0]);
    const circles = Array.from(f.host.querySelectorAll('circle')).filter((c) => c.getAttribute('visibility') === 'visible');
    expect(b.dots.map((d) => d.x)).toEqual(circles.map((c) => Number(c.getAttribute('cx'))));
  });

  it('draws the same calls for the same time twice (determinism)', async () => {
    const { f, clock, svg } = setup();
    const log: string[] = [];
    const src = await createFrameSource({ svg, overlayRoot: f.host, overlay: overlay!, clock, width: 500, height: 50 }, recordingDeps(log));
    log.length = 0;
    await src.renderFrame(2.5);
    const first = log.splice(0);
    await src.renderFrame(9);
    log.length = 0;
    await src.renderFrame(2.5);
    expect(log).toEqual(first);
    expect(first.some((l) => l.includes('.arc('))).toBe(true);
  });

  it('pauses the clock while it lives and restores it on dispose', async () => {
    const { f, clock, svg } = setup();
    clock.seek(3);
    clock.play();
    const src = await createFrameSource({ svg, overlayRoot: f.host, overlay: overlay!, clock, width: 100, height: 10 }, recordingDeps([]));
    expect(clock.playing).toBe(false);
    src.stateAt(8);
    src.dispose();
    expect(clock.time).toBe(3);
    expect(clock.playing).toBe(true);
  });

  it('rejects absurd sizes', async () => {
    const { f, clock, svg } = setup();
    await expect(createFrameSource({ svg, overlayRoot: f.host, overlay: overlay!, clock, width: 0, height: 10 }, recordingDeps([]))).rejects.toThrow();
    await expect(createFrameSource({ svg, overlayRoot: f.host, overlay: overlay!, clock, width: 100000, height: 10 }, recordingDeps([]))).rejects.toThrow();
  });

  it('ignores the label clip path and replays it as a clip when painting', async () => {
    const { f, clock, svg } = setup();
    (f.engine as unknown as { labelRects: () => unknown[] }).labelRects = () => [{ x: 100, y: -10, w: 60, h: 20 }];
    const log: string[] = [];
    const src = await createFrameSource({ svg, overlayRoot: f.host, overlay: overlay!, clock, width: 500, height: 50 }, recordingDeps(log));
    const state = src.stateAt(1.25);
    expect(f.host.querySelector('clipPath[data-label-clip] path')).not.toBeNull();
    expect(state.dashes.every((d) => !d.d.includes('H1000000'))).toBe(true);
    expect(state.dashes.length).toBe(1);
    expect(state.clip).toContain('M100 -10h60v20h-60Z');
    log.length = 0;
    await src.renderFrame(1.25);
    expect(log.some((l) => l.includes('.clip(obj,evenodd)'))).toBe(true);
  });

  it('says which edges draw their speed on particles (so the export drops the static badge)', () => {
    const { f } = setup();
    f.state.cells.push(edge('c', { anim_flow_1: 'style=dash;speed=30', link_speed: '1 Gbps' }));
    overlay!.setSceneFilter(null); // re-read the cells
    expect(overlay!.drawsSpeedText('a')).toBe(true);
    expect(overlay!.drawsSpeedText('b')).toBe(false); // no link speed
    expect(overlay!.drawsSpeedText('c')).toBe(false); // dash flows carry no text
  });

  it('places the overlay with the view offset, letterboxed', () => {
    const p = placement({ width: 1000, height: 100, view: { scale: 2, x: 40, y: 20 } }, 500, 100);
    expect(p.fit).toBe(0.5);
    expect(p.oy).toBe(25);
    // a view point (0,0) is at svg ((0+40)/2, (0+20)/2) = (20,10), then x0.5 and the letterbox offset
    expect(p.overlay.x + 0 * p.overlay.scale).toBeCloseTo(10);
    expect(p.overlay.y).toBeCloseTo(25 + 5);
  });
});
