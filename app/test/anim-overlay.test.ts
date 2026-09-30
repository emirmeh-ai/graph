import { afterEach, describe, expect, it } from 'vitest';
import { TimelineClock } from '../src/anim/clock';
import { AnimationOverlay } from '../src/anim/overlay';
import type { CellInfo, EdgePath, EngineEvent } from '../src/engine/DiagramEngine';

/** Just the parts of the engine the overlay reads; the SVG probe has no layout in jsdom, so it is stubbed in beforeEach. */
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
  const emit = (e: EngineEvent) => listeners.forEach((l) => l(e));
  return { engine, host, state, emit };
}

const edge = (id: string, attrs: Record<string, string>): CellInfo => ({ id, kind: 'edge', label: '', attrs });

let overlay: AnimationOverlay | undefined;
afterEach(() => overlay?.dispose());


describe('AnimationOverlay', () => {
  it('draws particles for a flow and drops them when the flow is removed', () => {
    const f = fakeEngine();
    const clock = new TimelineClock();
    // A measure-less path: sample() falls back to length 0 in jsdom, so only dash flows draw here.
    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash;speed=50', anim_flow_2: 'style=dash;dir=both' })];
    f.state.paths = [{ id: 'e1', d: 'M0 0 L100 0' }];
    overlay = new AnimationOverlay(f.engine as never, clock);
    overlay.draw(0);
    expect(f.host.querySelectorAll('path').length).toBe(3); // 1 + 2 (both)
    expect(overlay.flowCount()).toBe(2);

    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash;speed=50' })];
    f.emit({ type: 'change' });
    overlay.draw(0);
    expect(f.host.querySelectorAll('path').length).toBe(1);

    f.state.cells = [];
    f.emit({ type: 'change' });
    overlay.draw(0);
    expect(f.host.querySelectorAll('path').length).toBe(0);
    expect(overlay.flowCount()).toBe(0);
  });

  it('follows a re-routed edge and keeps the clock untouched by edits', () => {
    const f = fakeEngine();
    const clock = new TimelineClock();
    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash' })];
    f.state.paths = [{ id: 'e1', d: 'M0 0 L100 0' }];
    overlay = new AnimationOverlay(f.engine as never, clock);
    clock.seek(4);
    overlay.draw(4);
    f.state.paths = [{ id: 'e1', d: 'M0 0 L100 50 L200 50' }];
    f.emit({ type: 'geometry' });
    overlay.draw(4);
    expect(f.host.querySelector('path')!.getAttribute('d')).toBe('M0 0 L100 50 L200 50');
    f.emit({ type: 'change' });
    expect(clock.time).toBe(4);
  });

  it('skips an edge that is hidden (no path) without failing', () => {
    const f = fakeEngine();
    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash' })];
    f.state.paths = [];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(0);
    expect(overlay.flowCount()).toBe(0);
  });

  it('hides a dash flow until its start offset', () => {
    const f = fakeEngine();
    f.state.cells = [edge('e1', { anim_flow_1: 'style=dash;offset=2' })];
    f.state.paths = [{ id: 'e1', d: 'M0 0 L100 0' }];
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    overlay.draw(1);
    expect(f.host.querySelector('path')!.getAttribute('visibility')).toBe('hidden');
    overlay.draw(3);
    expect(f.host.querySelector('path')!.getAttribute('visibility')).toBe('visible');
  });
});
