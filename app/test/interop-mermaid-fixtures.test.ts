import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalize } from '@graph/drawio/diff';
import { extractFlowchart } from '../src/interop/mermaid/extract';
import { flowchartToIr } from '../src/interop/mermaid/toIr';
import { mermaidImporter } from '../src/interop/mermaid';
import { assertUsableTopology } from './interop-quality';

const dir = join(import.meta.dirname, '..', '..', 'fixtures', 'interop', 'mermaid');
const files = readdirSync(dir).filter((f) => f.endsWith('.mmd'));

describe('mermaid fixtures are usable topologies', { timeout: 120_000 }, () => {
  it('has the sample set', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it.each(files)('%s', async (f) => {
    const text = readFileSync(join(dir, f), 'utf8');
    const g = flowchartToIr(await extractFlowchart(text), text);
    const out = await mermaidImporter.import({ name: f, text });
    const vertices = g.nodes.length + g.groups.length;
    const r = await assertUsableTopology(out.pages[0].modelXml, { expected: { vertices, edges: g.edges.length } });
    expect(r.vertices).toBe(vertices);
    const groupIds = new Set(g.groups.map((x) => x.id));
    const containerEdges = g.edges.filter((e) => groupIds.has(e.from) || groupIds.has(e.to)).length;
    expect(r.containerEdges).toBe(containerEdges);
    expect(r.routable).toBe(g.edges.length - containerEdges);
    if (f === 'mesh-50plus.mmd') {
      expect(g.nodes.length).toBeGreaterThanOrEqual(50);
      expect(g.groups.length).toBeGreaterThanOrEqual(10);
      expect(r.routable).toBeGreaterThan(20);
    }
    if (f === 'click-actions.mmd') expect(out.warnings.join()).toMatch(/click/);
    if (f === 'multiline-labels.mmd') {
      // <br>, <br/> and <br /> become real newlines, written as &#10;, and assertUsableTopology's semanticDiff proved they survive the engine.
      expect(g.nodes.find((n) => n.id === 'A')?.label).toBe('Load balancer\n10.0.0.1');
      expect(g.nodes.find((n) => n.id === 'B')?.label).toBe('Web tier\ntwo lines');
      expect(g.edges[0].label).toBe('HTTPS\n443');
      const cells = normalize(out.pages[0].modelXml);
      expect(cells.get('A')?.label).toBe('Load balancer\n10.0.0.1');
      expect(cells.get(g.edges[0].id)?.label).toBe('HTTPS\n443');
    }
    if (f === 'chained.mmd') expect(g.edges).toHaveLength(4);
    if (f === 'ampersand-matrix.mmd') expect(g.edges).toHaveLength(4);
    if (f === 'nested-subgraphs-direction.mmd') expect(g.groups.find((x) => x.id === 'B1')?.group).toBe('TOP');
  });
});
