import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { semanticDiff } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { newDocument, openDocument, saveDocument } from '../src/io/document';

const dir = join(import.meta.dirname, '..', '..', 'fixtures');
const fixtures = readdirSync(dir).filter((f) => f.endsWith('.drawio'));

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

describe('round trip through the real app code (open -> engine -> save)', () => {
  it('finds the fixtures', () => expect(fixtures.length).toBeGreaterThanOrEqual(5));

  for (const name of fixtures) {
    it(`${name} is semantically preserved`, async () => {
      const src = readFileSync(join(dir, name), 'utf8');
      engine = new MaxGraphEngine();
      const doc = await openDocument(engine, src);
      const out = saveDocument(engine, doc);
      expect(semanticDiff(src, out)).toEqual([]);
    });

    it(`${name} survives a second open/save (output is stable)`, async () => {
      const src = readFileSync(join(dir, name), 'utf8');
      engine = new MaxGraphEngine();
      const once = saveDocument(engine, await openDocument(engine, src));
      const twice = saveDocument(engine, await openDocument(engine, once));
      expect(semanticDiff(once, twice)).toEqual([]);
    });
  }

  it('an edit made through the engine shows up in the saved file, and the rest is untouched', async () => {
    const src = readFileSync(join(dir, 'network-campus.drawio'), 'utf8');
    engine = new MaxGraphEngine();
    const doc = await openDocument(engine, src);
    const id = engine.addShape('rounded', { x: 500, y: 500 })!;
    const diff = semanticDiff(src, saveDocument(engine, doc));
    expect(diff).toEqual([{ cellId: id, kind: 'extra-cell', detail: 'unexpected new cell' }]);
  });

  it('rejects a non-draw.io file and leaves the open diagram alone', async () => {
    engine = new MaxGraphEngine();
    const doc = newDocument(engine);
    const id = engine.addShape('rectangle')!;
    await expect(openDocument(engine, '<html/>')).rejects.toThrow();
    expect(saveDocument(engine, doc)).toContain(`id="${id}"`);
  });
});

describe('link speed attributes round trip', () => {
  it('network-linkspeed.drawio keeps link_speed, link_speed_bps, the unparsed text and follow=link after save and reopen', async () => {
    const src = readFileSync(join(dir, 'network-linkspeed.drawio'), 'utf8');
    engine = new MaxGraphEngine();
    const once = saveDocument(engine, await openDocument(engine, src));
    const again = saveDocument(engine, await openDocument(engine, once));
    for (const out of [once, again]) {
      expect(out).toContain('link_speed="10 Gbps"');
      expect(out).toContain('link_speed_bps="10000000000"');
      expect(out).toContain('link_speed="fast"');
      expect(out).not.toMatch(/link_speed="fast"[^>]*link_speed_bps/);
      expect(out).toContain('follow=link');
    }
    expect(engine.getCells().find((c) => c.id === 'l3')?.attrs.link_speed).toBe('fast');
    expect(engine.getCells().find((c) => c.id === 'l1')?.attrs.link_speed).toBe('10 Gbps');
  });
});
