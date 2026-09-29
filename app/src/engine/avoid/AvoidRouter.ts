import type { EdgeInput, ShapeInput, Tier } from './core';
import type { RouteRequest, RouteResponse } from './protocol';

interface WorkerLike {
  postMessage(req: RouteRequest): void;
  onmessage: ((e: MessageEvent<RouteResponse>) => void) | null;
}

export interface RouteInput {
  shapes: ShapeInput[];
  edges: EdgeInput[];
  tier: Tier;
}

const FATAL_AFTER_ERRORS = 2;

/** Owns the worker connection. Tags every request with a monotonic seq and drops any response
 * that isn't for the most recent request — a superseded drag frame's route never overwrites a
 * newer one that already arrived, or a stale one that arrives after. Error responses are never
 * forwarded (their empty routes would wipe every edge); consecutive errors trigger onFatal so the
 * owner can respawn the worker, since a wasm abort is unrecoverable. */
export class AvoidRouter {
  private seq = 0;
  private latestSeq = 0;
  private consecutiveErrors = 0;

  constructor(
    private readonly worker: WorkerLike,
    private readonly onRoutes: (res: RouteResponse) => void,
    private readonly onFatal?: () => void,
  ) {
    this.worker.onmessage = (e) => {
      if (e.data.seq !== this.latestSeq) return; // stale, drop
      if (e.data.error) {
        this.consecutiveErrors += 1;
        if (this.consecutiveErrors === FATAL_AFTER_ERRORS) this.onFatal?.();
        return;
      }
      this.consecutiveErrors = 0;
      this.onRoutes(e.data);
    };
  }

  request(input: RouteInput): void {
    this.seq += 1;
    this.latestSeq = this.seq;
    this.worker.postMessage({ seq: this.seq, ...input });
  }
}
