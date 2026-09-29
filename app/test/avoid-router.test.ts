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

  describe('latest-wins cheap requests', () => {
    const cheap = (n: number) => ({ shapes: [{ id: 's', x: n, y: 0, w: 1, h: 1 }], edges: [], tier: 'cheap' as const });
    const ok = (w: FakeWorker, i: number) => w.respond({ seq: w.sent[i].seq, routes: [], degraded: false });

    it('holds only the newest cheap request while a response is outstanding', () => {
      const worker = new FakeWorker();
      const router = new AvoidRouter(worker as never, () => {});
      router.request(cheap(1));
      router.request(cheap(2));
      router.request(cheap(3));
      expect(worker.sent).toHaveLength(1);
      ok(worker, 0);
      expect(worker.sent).toHaveLength(2);
      expect(worker.sent[1].shapes[0].x).toBe(3);
    });

    it('N cheap requests cause at most 2 posts', () => {
      const worker = new FakeWorker();
      const router = new AvoidRouter(worker as never, () => {});
      for (let i = 0; i < 50; i++) router.request(cheap(i));
      ok(worker, 0);
      expect(worker.sent).toHaveLength(2);
    });

    it('a full request posts immediately and drops the held cheap one', () => {
      const worker = new FakeWorker();
      const router = new AvoidRouter(worker as never, () => {});
      router.request(cheap(1));
      router.request(cheap(2));
      router.request({ shapes: [], edges: [], tier: 'full' });
      expect(worker.sent).toHaveLength(2);
      expect(worker.sent[1].tier).toBe('full');
      ok(worker, 0); // stale
      ok(worker, 1);
      expect(worker.sent).toHaveLength(2); // held cheap was dropped
    });

    it('every response, stale or error, decrements the counter (no leak)', () => {
      const worker = new FakeWorker();
      const router = new AvoidRouter(worker as never, () => {});
      router.request(cheap(1));
      router.request({ shapes: [], edges: [], tier: 'full' });
      ok(worker, 0); // stale
      worker.respond({ seq: worker.sent[1].seq, routes: [], degraded: true, error: true });
      router.request(cheap(2)); // nothing outstanding: posts at once
      expect(worker.sent).toHaveLength(3);
    });
    it('passes the tier of the answered request to the consumer', () => {
      const worker = new FakeWorker();
      const tiers: string[] = [];
      const router = new AvoidRouter(worker as never, (_res, tier) => tiers.push(tier));
      router.request(cheap(1));
      ok(worker, 0);
      router.request({ shapes: [], edges: [], tier: 'full' });
      ok(worker, 1);
      expect(tiers).toEqual(['cheap', 'full']);
    });

    it('still posts the held request when the consumer throws', () => {
      const worker = new FakeWorker();
      const router = new AvoidRouter(worker as never, () => {
        throw new Error('boom');
      });
      router.request(cheap(1));
      router.request(cheap(2));
      expect(() => ok(worker, 0)).toThrow('boom');
      expect(worker.sent).toHaveLength(2);
    });

    it('a full request forgets lost replies so cheap requests are not blocked forever', () => {
      const worker = new FakeWorker();
      const router = new AvoidRouter(worker as never, () => {});
      router.request(cheap(1)); // never answered
      router.request({ shapes: [], edges: [], tier: 'full' });
      ok(worker, 1);
      router.request(cheap(2));
      expect(worker.sent).toHaveLength(3);
    });
  });
});
