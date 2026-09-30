import { describe, expect, it } from 'vitest';
import { semanticDiff, normalize } from '@graph/drawio/diff';
import { parseDrawioFile } from '@graph/drawio';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { irToModel } from '../src/interop/build';
import { emptyGraph } from '../src/interop/ir';
import { openDocument, openImported, saveDocument } from '../src/io/document';

describe('multi-line labels survive the engine round trip', () => {
  it('vertex and edge labels', async () => {
    const ir = emptyGraph();
    ir.nodes.push({ id: 'a', label: 'line one\nline two' }, { id: 'b', label: 'plain' });
    ir.edges.push({ id: 'e', from: 'a', to: 'b', label: 'x\ny' });
    const modelXml = await irToModel(ir);
    const engine = new MaxGraphEngine({});
    try {
      const doc = openImported(engine, { fileAttrs: {}, pages: [{ name: 'P', modelXml, modelAttrs: {} }] });
      const saved = saveDocument(engine, doc);
      const file = await parseDrawioFile(saved);
      expect(normalize(modelXml).get('a')!.label).toBe('line one\nline two');
      expect(normalize(saved).get('a')!.label).toBe('line one\nline two');
      expect(normalize(saved).get('e')!.label).toBe('x\ny');
      expect(semanticDiff(modelXml, saved)).toEqual([]);
      expect(file.pages).toHaveLength(1);
      // The saved text must carry the breaks as character references: a raw line break in an attribute reads back as a space.
      expect(saved).toContain('line one&#xa;line two');
      expect(saved).not.toMatch(/value="[^"]*\n/);
      const second = new MaxGraphEngine({});
      try {
        const doc2 = await openDocument(second, saved);
        expect(second.getCells().find((c) => c.id === 'a')?.label).toBe('line one\nline two');
        expect(semanticDiff(saved, saveDocument(second, doc2))).toEqual([]);
      } finally {
        second.destroy();
      }
    } finally {
      engine.destroy();
    }
  }, 30000);
});
