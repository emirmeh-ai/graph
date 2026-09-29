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

/**
 * KNOWN BUG (reported, not yet fixed): maxGraph's style parser splits `key=value` at every `=`, so the trailing
 * base64 padding of an `image=data:image/svg+xml,...==` style is dropped on open. The image still decodes
 * (padding is optional for browsers), but it is a byte-level loss. Only that difference is tolerated here; the
 * strict `it.fails` test below flips red when the bug is fixed, as a reminder to remove the tolerance.
 */
const isPaddingOnly = (d: { kind: string; detail: string }) => {
  const m = /^image: "(.*)" -> "(.*)"$/.exec(d.detail);
  return d.kind === 'style' && !!m && m[1].replace(/=+$/, '') === m[2];
};
const ignoringPadding = (diff: ReturnType<typeof semanticDiff>) => diff.filter((d) => !isPaddingOnly(d));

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
      expect(ignoringPadding(semanticDiff(src, await roundTrip(src)))).toEqual([]);
    });
    it(`${name}: our open/save preserves draw.io's copy`, async () => {
      expect(ignoringPadding(semanticDiff(resaved, await roundTrip(resaved)))).toEqual([]);
    });
  }

  // Remove `.fails` (and the tolerance above) once the padding loss is fixed.
  it.fails('KNOWN BUG: base64 padding in image styles survives open/save (network-dogfood)', async () => {
    const src = readFileSync(join(real, 'network-dogfood.drawio'), 'utf8');
    expect(semanticDiff(src, await roundTrip(src))).toEqual([]);
  });
});
