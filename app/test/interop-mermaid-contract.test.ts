import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

/** mermaid's flowchart data API is internal. These fail loudly if a version bump changes what the importer reads. */
describe('mermaid contract (pinned version)', { timeout: 60_000 }, () => {
  it('is pinned exactly', () => {
    const require = createRequire(import.meta.url);
    const pkg = require('../package.json') as { dependencies: Record<string, string> };
    expect(pkg.dependencies.mermaid).toBe('12.0.0');
    expect((require('mermaid/package.json') as { version: string }).version).toBe('12.0.0');
  });

  it('getDiagramFromText exposes the flowchart db with the shape the extractor reads', async () => {
    const mermaid = (await import('mermaid')).default;
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
    const d = await mermaid.mermaidAPI.getDiagramFromText('graph LR\nsubgraph S [Title]\nA{Q?} -->|yes| B((Done))\nend\nB -.-> C');
    expect(d.type).toBe('flowchart-v2');
    const db = d.db as unknown as Record<string, () => unknown>;
    for (const fn of ['getVertices', 'getEdges', 'getSubGraphs', 'getDirection']) expect(typeof db[fn]).toBe('function');
    expect(db.getDirection()).toBe('LR');
    const vs = db.getVertices() as Map<string, { id: string; text: string; type?: string }>;
    expect(vs).toBeInstanceOf(Map);
    expect(vs.get('A')).toMatchObject({ id: 'A', text: 'Q?', type: 'diamond' });
    expect(vs.get('B')).toMatchObject({ type: 'circle' });
    const es = db.getEdges() as { start: string; end: string; text: string; type: string; stroke: string }[];
    expect(es[0]).toMatchObject({ start: 'A', end: 'B', text: 'yes', type: 'arrow_point', stroke: 'normal' });
    expect(es[1]).toMatchObject({ start: 'B', end: 'C', stroke: 'dotted' });
    expect(db.getSubGraphs()).toEqual([expect.objectContaining({ id: 'S', title: 'Title', nodes: expect.arrayContaining(['A', 'B']) })]);
  });
});
