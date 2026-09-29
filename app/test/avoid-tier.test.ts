import { afterEach, describe, expect, it, vi } from 'vitest';
import { AvoidCore } from '../src/engine/avoid/core';

describe('AvoidCore tier switching', () => {
  let core: AvoidCore;
  afterEach(() => core?.dispose());

  // libavoid treats any routing-parameter or option write as "settings changed" and re-routes every connector on the
  // next transaction, which doubled the cost of every drag frame. Settings must only be written when the tier changes.
  it('writes routing settings only when the tier changes', async () => {
    core = new AvoidCore();
    await core.ready;
    core.syncShapes([
      { id: 'a', x: 0, y: 0, w: 40, h: 40 },
      { id: 'b', x: 200, y: 0, w: 40, h: 40 },
    ]);
    core.syncEdges([{ id: 'e', from: 'a', to: 'b' }]);
    const router = (core as unknown as { router: { setRoutingParameter: () => void; setRoutingOption: () => void } }).router;
    const param = vi.spyOn(router, 'setRoutingParameter');
    const option = vi.spyOn(router, 'setRoutingOption');
    core.route('full'); // already full since construction
    expect(param).not.toHaveBeenCalled();
    expect(option).not.toHaveBeenCalled();
    core.route('cheap');
    expect(param).toHaveBeenCalled();
    param.mockClear();
    option.mockClear();
    core.route('cheap');
    expect(param).not.toHaveBeenCalled();
    expect(option).not.toHaveBeenCalled();
    expect(core.route('full')[0].points.length).toBeGreaterThanOrEqual(2);
  });
});

describe('route handler scopes', () => {
  it('routes local previews on a second router, leaving the whole-diagram router untouched', async () => {
    const { createRouteHandler } = await import('../src/engine/avoid/handler');
    const cores: AvoidCore[] = [];
    const handle = createRouteHandler(() => (cores.push(new AvoidCore()), cores.at(-1)!));
    const shapes = [
      { id: 'a', x: 0, y: 0, w: 40, h: 40 },
      { id: 'b', x: 200, y: 0, w: 40, h: 40 },
      { id: 'c', x: 0, y: 200, w: 40, h: 40 },
    ];
    const edges = [
      { id: 'ab', from: 'a', to: 'b' },
      { id: 'ac', from: 'a', to: 'c' },
    ];
    expect((await handle({ seq: 1, shapes, edges, tier: 'full' })).routes).toHaveLength(2);
    const full = vi.spyOn(cores[0], 'syncShapes');
    const local = await handle({ seq: 2, shapes: shapes.slice(0, 2), edges: edges.slice(0, 1), tier: 'cheap', scope: 'local' });
    expect(local.routes.map((r) => r.edgeId)).toEqual(['ab']);
    expect(cores).toHaveLength(2);
    expect(full).not.toHaveBeenCalled();
    expect((await handle({ seq: 3, shapes, edges, tier: 'full' })).routes).toHaveLength(2);
    for (const c of cores) c.dispose();
  });
});

describe('route handler degrade', () => {
  /** A stand-in core whose routing takes `cost` ms of (mocked) time and records the tier it routed with. */
  function fakeCore(cost: () => number) {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const tiers: string[] = [];
    let tier = 'full';
    const core = {
      ready: Promise.resolve(),
      setTier: (t: string) => void (tier = t),
      syncShapes: () => void (now += cost()),
      syncEdges: () => {},
      route: (t: string) => (tiers.push(t === tier ? t : `${tier}->${t}`), []),
      dispose: () => {},
    };
    return { core: core as unknown as AvoidCore, tiers };
  }
  afterEach(() => vi.restoreAllMocks());

  it('after a whole-diagram full route over budget, routes later full requests with cheap settings and says so', async () => {
    const { createRouteHandler } = await import('../src/engine/avoid/handler');
    const { core, tiers } = fakeCore(() => 2000);
    const handle = createRouteHandler(() => ({ ...core }) as AvoidCore); // a distinct object for the local router
    const shapes = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, x: i * 100, y: 0, w: 40, h: 40 }));
    const first = await handle({ seq: 1, shapes, edges: [], tier: 'full' });
    expect(first.degraded).toBe(true); // over budget
    const second = await handle({ seq: 2, shapes, edges: [], tier: 'full' });
    expect(second.degraded).toBe(true);
    expect(tiers).toEqual(['full', 'cheap']);
    // A drag preview's small neighbourhood is not a smaller diagram: the next whole-diagram route stays degraded.
    await handle({ seq: 10, shapes: shapes.slice(0, 2), edges: [], tier: 'cheap', scope: 'local' });
    expect((await handle({ seq: 11, shapes, edges: [], tier: 'full' })).degraded).toBe(true);
    expect(tiers.at(-1)).toBe('cheap');
    // A much smaller diagram (a new document) gets full quality again.
    const third = await handle({ seq: 3, shapes: shapes.slice(0, 4), edges: [], tier: 'full' });
    expect(tiers.at(-1)).toBe('full');
    expect(third.degraded).toBe(true); // this fake is still slow, so it degrades again
  });

  it('keeps full quality while full routes stay within budget', async () => {
    const { createRouteHandler } = await import('../src/engine/avoid/handler');
    const { core, tiers } = fakeCore(() => 50);
    const handle = createRouteHandler(() => core);
    for (let seq = 1; seq <= 3; seq++) expect((await handle({ seq, shapes: [], edges: [], tier: 'full' })).degraded).toBe(false);
    expect(tiers).toEqual(['full', 'full', 'full']);
  });
});
