import { AvoidCore, type Tier } from './core';
import type { RouteRequest, RouteResponse } from './protocol';

/** A whole-diagram full-quality route slower than this degrades later full requests to cheap settings. */
export const BUDGET_MS = 600;

/**
 * Serves route requests. Whole-diagram requests go to one persistent router; `scope: 'local'` drag previews go to a
 * second one, so a neighbourhood snapshot never makes the whole-diagram router drop and later re-add the other shapes.
 * Both share libavoid's process-wide wasm module.
 *
 * Degrade (the revised gate in docs/decisions/p0-libavoid-spike.md): full quality (crossing penalty, nudging) costs about
 * 0.2 s per moved shape at 300 shapes but seconds at 1000. Once a whole-diagram full route takes longer than BUDGET_MS,
 * later full requests are routed with cheap settings (reported as `degraded`) until the diagram shrinks below half the size
 * at which that happened, e.g. a smaller document is opened.
 */
export function createRouteHandler(makeCore: () => AvoidCore = () => new AvoidCore()): (req: RouteRequest) => Promise<RouteResponse> {
  const core = makeCore();
  let local: AvoidCore | undefined;
  /** Shape count at which full routing went over budget; 0 while full quality is affordable. */
  let degradedAt = 0;
  return async ({ seq, shapes, edges, tier, scope }) => {
    try {
      const target = scope === 'local' ? (local ??= makeCore()) : core;
      await target.ready;
      if (target === core && degradedAt && shapes.length < degradedAt / 2) degradedAt = 0;
      const effective: Tier = target === core && tier === 'full' && degradedAt ? 'cheap' : tier;
      // Settings first: libavoid routes inside the syncs' transactions, and a later settings change would route everything again.
      target.setTier(effective);
      const started = performance.now();
      // Shapes then edges from the same request: they form one consistent graph snapshot.
      target.syncShapes(shapes);
      target.syncEdges(edges);
      const routes = target.route(effective);
      // processTransaction is synchronous, so the budget can only be checked after the fact.
      const slow = performance.now() - started > BUDGET_MS;
      if (target === core && effective === 'full' && slow) degradedAt = shapes.length;
      return { seq, routes, degraded: tier === 'full' && (slow || effective !== tier) };
    } catch (err) {
      console.error('avoid router worker: request failed', err);
      return { seq, routes: [], degraded: true, error: true };
    }
  };
}
