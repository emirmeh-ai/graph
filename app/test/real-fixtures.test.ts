import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { semanticDiff } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument, saveDocument } from '../src/io/document';

/**
 * Phase 0/1 real-file exit criteria. spikes/fixtures/real holds files built in the app (dogfood) and hand-written
 * variants (see docs/decisions/fixtures.md); drawio-resaved/ holds the same files after draw.io desktop's CLI
 * re-exported them. Each must survive open -> engine -> save with nothing lost, and draw.io's copy must match ours.
 */
const real = join(import.meta.dirname, '..', '..', 'spikes', 'fixtures', 'real');
const names = readdirSync(real).filter((f) => f.endsWith('.drawio'));

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const roundTrip = async (src: string) => {
  engine = new MaxGraphEngine();
  return saveDocument(engine, await openDocument(engine, src));
};

describe('real fixtures', () => {
  it('finds 5 or more files, each with a draw.io re-saved copy', () => {
    expect(names.length).toBeGreaterThanOrEqual(5);
    expect(readdirSync(join(real, 'drawio-resaved')).sort()).toEqual([...names].sort());
  });

  for (const name of names) {
    const src = readFileSync(join(real, name), 'utf8');
    const resaved = readFileSync(join(real, 'drawio-resaved', name), 'utf8');

    it(`${name}: draw.io's re-save is semantically identical to the original`, () => {
      expect(semanticDiff(src, resaved)).toEqual([]);
    });
    it(`${name}: our open/save preserves the original`, async () => {
      expect(semanticDiff(src, await roundTrip(src))).toEqual([]);
    });
    it(`${name}: our open/save preserves draw.io's copy`, async () => {
      expect(semanticDiff(resaved, await roundTrip(resaved))).toEqual([]);
    });
  }
});
