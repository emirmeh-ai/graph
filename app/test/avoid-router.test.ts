import { describe, expect, it, vi } from 'vitest';
import { AvoidRouter } from '../src/engine/avoid/AvoidRouter';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';

class FakeWorker {
  onmessage: ((e: MessageEvent<RouteResponse>) => void) | null = null;
  sent: RouteRequest[] = [];
  postMessage(req: RouteRequest) {
    this.sent.push(req);
  }
  respond(res: RouteResponse) {
    this.onmessage?.({ data: res } as MessageEvent<RouteResponse>);
  }
}

const input = { shapes: [], edges: [], tier: 'cheap' as const };

describe('AvoidRouter', () => {
  it('applies the response matching the latest request and ignores a stale one', () => {
    const worker = new FakeWorker();
    const applied: RouteResponse[] = [];
    const router = new AvoidRouter(worker as never, (res) => applied.push(res));

    router.request({ shapes: [], edges: [], tier: 'cheap' });
    router.request({ shapes: [], edges: [], tier: 'full' }); // supersedes the first before it replies

    worker.respond({ seq: worker.sent[0].seq, routes: [], degraded: false }); // stale, dropped
    worker.respond({ seq: worker.sent[1].seq, routes: [], degraded: false }); // current, applied

    expect(applied).toHaveLength(1);
    expect(applied[0].seq).toBe(worker.sent[1].seq);
  });

  it('does not apply an error response', () => {
    const worker = new FakeWorker();
    const applied: RouteResponse[] = [];
    const router = new AvoidRouter(worker as never, (res) => applied.push(res));
    router.request(input);
    worker.respond({ seq: worker.sent[0].seq, routes: [], degraded: true, error: true });
    expect(applied).toHaveLength(0);
  });

  it('calls onFatal after two consecutive errors', () => {
    const worker = new FakeWorker();
    const onFatal = vi.fn();
    const router = new AvoidRouter(worker as never, () => {}, onFatal);
    router.request(input);
    worker.respond({ seq: worker.sent[0].seq, routes: [], degraded: true, error: true });
    expect(onFatal).not.toHaveBeenCalled();
    router.request(input);
    worker.respond({ seq: worker.sent[1].seq, routes: [], degraded: true, error: true });
    expect(onFatal).toHaveBeenCalledTimes(1);
  });

  it('a success in between resets the error count', () => {
    const worker = new FakeWorker();
    const onFatal = vi.fn();
    const router = new AvoidRouter(worker as never, () => {}, onFatal);
    const err = (i: number) => worker.respond({ seq: worker.sent[i].seq, routes: [], degraded: true, error: true });
    router.request(input);
    err(0);
    router.request(input);
    worker.respond({ seq: worker.sent[1].seq, routes: [], degraded: false });
    router.request(input);
    err(2);
    expect(onFatal).not.toHaveBeenCalled();
  });

  it('a stale error does not count toward onFatal', () => {
    const worker = new FakeWorker();
    const onFatal = vi.fn();
    const router = new AvoidRouter(worker as never, () => {}, onFatal);
    router.request(input);
    router.request(input);
    worker.respond({ seq: worker.sent[0].seq, routes: [], degraded: true, error: true });
    worker.respond({ seq: worker.sent[0].seq, routes: [], degraded: true, error: true });
    expect(onFatal).not.toHaveBeenCalled();
  });
});
