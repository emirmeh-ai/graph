import { AvoidCore } from './core';
import type { RouteRequest, RouteResponse } from './protocol';

// One AvoidCore per worker: libavoid's wasm module is a process-wide singleton.
const core = new AvoidCore();
const BUDGET_MS = 600;

// tsconfig only has the DOM lib (no WebWorker lib), so `self` is typed as Window. This narrow
// view of the worker global scope is all this file uses.
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<RouteRequest>) => void) | null;
  postMessage(message: RouteResponse): void;
};

async function handle({ seq, shapes, edges, tier }: RouteRequest): Promise<RouteResponse> {
  try {
    await core.ready;
    // Shapes then edges from the same request: they form one consistent graph snapshot.
    core.syncShapes(shapes);
    core.syncEdges(edges);
    const started = performance.now();
    const routes = core.route(tier);
    // processTransaction is synchronous, so the budget can only be checked after the fact.
    const degraded = tier === 'full' && performance.now() - started > BUDGET_MS;
    return { seq, routes, degraded };
  } catch (err) {
    console.error('avoid router worker: request failed', err);
    return { seq, routes: [], degraded: true, error: true };
  }
}

// onmessage handlers are async and would interleave across awaits; chain every request onto one
// queue so they are processed strictly in arrival order. handle() never rejects, so the chain
// cannot break.
let queue: Promise<void> = Promise.resolve();
scope.onmessage = (e) => {
  const req = e.data;
  queue = queue.then(async () => {
    scope.postMessage(await handle(req));
  });
};
