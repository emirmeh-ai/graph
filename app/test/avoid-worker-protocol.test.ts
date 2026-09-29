import { describe, expect, it } from 'vitest';
import type { RouteRequest, RouteResponse } from '../src/engine/avoid/protocol';

describe('avoid router protocol', () => {
  it('a request survives structuredClone unchanged', () => {
    const req: RouteRequest = {
      seq: 1,
      shapes: [{ id: 'a', x: 0, y: 0, w: 10, h: 10 }],
      edges: [{ id: 'e1', from: 'a', to: 'b' }],
      tier: 'cheap',
    };
    expect(structuredClone(req)).toEqual(req);
  });

  it('a response survives structuredClone unchanged', () => {
    const res: RouteResponse = { seq: 1, routes: [{ edgeId: 'e1', points: [{ x: 0, y: 0 }] }], degraded: false };
    expect(structuredClone(res)).toEqual(res);
  });
});
