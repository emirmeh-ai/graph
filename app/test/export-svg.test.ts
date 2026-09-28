import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument } from '../src/io/document';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());
const fixture = (n: string) => readFileSync(join(import.meta.dirname, '..', '..', 'fixtures', n), 'utf8');

describe('exportSvg (headless)', () => {
  it('is null for an empty diagram', () => {
    engine = new MaxGraphEngine();
    expect(engine.exportSvg()).toBeNull();
  });

  it('exports a diagram', async () => {
    engine = new MaxGraphEngine();
    await openDocument(engine, fixture('network-branch.drawio'));
    const out = engine.exportSvg();
    (await import('node:fs')).writeFileSync('C:/Users/Emir/AppData/Local/Temp/claude/C--Temp-Projects-GRAPH/487dd93f-c766-4ba6-b60a-23305608462a/scratchpad/branch.svg', out!.svg);
    expect(out).not.toBeNull();
  });
});
