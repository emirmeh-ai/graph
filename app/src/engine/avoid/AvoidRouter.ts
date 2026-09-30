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
  scope?: 'local';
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
  /** Requests posted whose response has not arrived yet (stale and error responses count too). */
  private outstanding = 0;
  /** Newest cheap request that arrived while a response was outstanding; posted when that response lands. */
  private held?: RouteInput;
  /** Tier of the most recently posted request; a response that passes the seq check answers exactly that one. */
  private latestTier: Tier = 'full';

  constructor(
    private readonly worker: WorkerLike,
    private readonly onRoutes: (res: RouteResponse, tier: Tier) => void,
    private readonly onFatal?: () => void,
  ) {
    this.worker.onmessage = (e) => {
      this.outstanding = Math.max(0, this.outstanding - 1);
      try {
        this.handle(e.data);
      } finally {
        // Even if the consumer threw, the held request must go out or the drag would stall until the next full one.
        const held = this.held;
        if (held && this.outstanding === 0) {
          this.held = undefined;
          this.post(held);
        }
      }
    };
  }

  private handle(res: RouteResponse): void {
    if (res.seq !== this.latestSeq) return; // stale, drop
    if (res.error) {
      this.consecutiveErrors += 1;
      if (this.consecutiveErrors === FATAL_AFTER_ERRORS) this.onFatal?.();
      return;
    }
    this.consecutiveErrors = 0;
    this.onRoutes(res, this.latestTier);
  }

  private post(input: RouteInput): void {
    this.seq += 1;
    this.latestSeq = this.seq;
    this.latestTier = input.tier;
    this.outstanding += 1;
    this.worker.postMessage({ seq: this.seq, ...input });
  }

  /** Latest-wins for cheap requests: while a response is outstanding only the newest is kept, so a fast drag
   * never queues a backlog in the worker. A full request goes out at once and discards any held cheap one. */
  request(input: RouteInput): void {
    if (input.tier === 'cheap' && this.outstanding > 0) {
      this.held = input;
      return;
    }
    this.held = undefined;
    // A full request is the recovery point: forget replies that never came so a lost one cannot block cheap requests forever.
    if (input.tier === 'full') this.outstanding = 0;
    this.post(input);
  }
}
