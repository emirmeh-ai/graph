import { createRouteHandler } from './handler';
import type { RouteRequest, RouteResponse } from './protocol';

// One handler per worker: libavoid's wasm module is a process-wide singleton.
const handle = createRouteHandler();

// tsconfig only has the DOM lib (no WebWorker lib), so `self` is typed as Window. This narrow
// view of the worker global scope is all this file uses.
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<RouteRequest>) => void) | null;
  postMessage(message: RouteResponse): void;
};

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
