import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
    if (f === 'mesh-50plus.mmd') {
      expect(g.nodes.length).toBeGreaterThanOrEqual(50);
      expect(g.groups.length).toBeGreaterThanOrEqual(10);
      expect(r.routable).toBeGreaterThan(20);
    }
    if (f === 'click-actions.mmd') expect(out.warnings.join()).toMatch(/click/);
    if (f === 'chained.mmd') expect(g.edges).toHaveLength(4);
    if (f === 'ampersand-matrix.mmd') expect(g.edges).toHaveLength(4);
    if (f === 'nested-subgraphs-direction.mmd') expect(g.groups.find((x) => x.id === 'B1')?.group).toBe('TOP');
  });
});
