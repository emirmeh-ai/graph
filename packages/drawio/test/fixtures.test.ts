import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalize, semanticDiff } from '../src/diff';

const dir = join(import.meta.dirname, '..', '..', '..', 'fixtures');
const drawio = readdirSync(dir).filter((f) => f.endsWith('.drawio'));

describe('synthetic fixtures', () => {
  it('has at least 5 .drawio files', () => {
    expect(drawio.length).toBeGreaterThanOrEqual(5);
  });

  for (const f of drawio) {
    it(`${f} parses, has cells, and self-diffs clean`, () => {
      const xml = readFileSync(join(dir, f), 'utf8');
      const cells = normalize(xml);
      expect(cells.size).toBeGreaterThan(3);
      expect(semanticDiff(xml, xml)).toEqual([]);
    });
  }

  it('cloud fixture keeps nested parent relationships', () => {
    const cells = normalize(readFileSync(join(dir, 'cloud-aws.drawio'), 'utf8'));
    expect(cells.get('albb')!.parent).toBe('pubb');
    expect(cells.get('pubb')!.parent).toBe('azb');
    expect(cells.get('e_lb_a')!.attrs.anim_speed).toBe('1.5');
  });

  it('multipage fixture decodes the compressed page', () => {
    const cells = normalize(readFileSync(join(dir, 'multipage-compressed.drawio'), 'utf8'));
    expect(cells.has('1:d0')).toBe(true);
  });

  it('perf graph is 200 nodes / 300 unique edges', () => {
    const g = JSON.parse(readFileSync(join(dir, '..', 'spikes', 'fixtures', 'perf-200-300.json'), 'utf8'));
    expect(g.nodes).toHaveLength(200);
    expect(g.edges).toHaveLength(300);
  });
});
