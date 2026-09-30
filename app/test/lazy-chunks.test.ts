import { afterEach, describe, expect, it, vi } from 'vitest';
import { lazyOnce } from '../src/lazyOnce';

afterEach(() => {
  vi.resetModules();
  vi.doUnmock('elkjs/lib/elk.bundled.js');
  vi.doUnmock('mermaid');
});

describe('lazyOnce', () => {
  it('retries after a rejection and then caches the success', async () => {
    let calls = 0;
    const load = lazyOnce(async () => {
      if (++calls === 1) throw new Error('chunk failed');
      return 'ok';
    });
    await expect(load()).rejects.toThrow('chunk failed');
    await expect(load()).resolves.toBe('ok');
    await expect(load()).resolves.toBe('ok');
    expect(calls).toBe(2);
  });

  it('shares one in-flight attempt', async () => {
    let calls = 0;
    const load = lazyOnce(async () => ++calls);
    const [a, b] = await Promise.all([load(), load()]);
    expect([a, b, calls]).toEqual([1, 1, 1]);
  });
});

describe('lazy chunk retry in the real loaders', () => {
  it('elk layout recovers after the chunk fails to load once', async () => {
    let attempts = 0;
    vi.doMock('elkjs/lib/elk.bundled.js', () => {
      if (++attempts === 1) throw new Error('Failed to fetch dynamically imported module');
      return { default: class { layout = async (g: { children?: unknown[] }) => ({ ...g, children: [{ id: 'a', x: 5, y: 6 }] }); } };
    });
    const { elkLayout } = await import('../src/engine/arrange');
    const input = { nodes: [{ id: 'a', w: 10, h: 10 }], edges: [], direction: 'DOWN' as const, nodeSpacing: 10, layerSpacing: 10 };
    await expect(elkLayout.layout(input)).rejects.toThrow(/Failed to fetch|error when mocking/);
    const result = await elkLayout.layout(input);
    expect(result.get('a')).toEqual({ x: 5, y: 6 });
  });

  it('mermaid extract recovers after the chunk fails to load once', async () => {
    let attempts = 0;
    vi.doMock('mermaid', () => {
      if (++attempts === 1) throw new Error('Failed to fetch dynamically imported module');
      return {
        default: {
          initialize() {},
          mermaidAPI: {
            getDiagramFromText: async () => ({
              type: 'flowchart-v2',
              db: { getVertices: () => new Map(), getEdges: () => [], getSubGraphs: () => [], getDirection: () => 'TB' },
            }),
          },
        },
      };
    });
    const { extractFlowchart } = await import('../src/interop/mermaid/extract');
    await expect(extractFlowchart('graph TD\nA-->B')).rejects.toThrow(/Failed to fetch|error when mocking/);
    await expect(extractFlowchart('graph TD\nA-->B')).resolves.toMatchObject({ direction: 'TB' });
  });
});
