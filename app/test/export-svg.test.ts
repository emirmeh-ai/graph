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

describe('exportSvg line hops', () => {
  it('draws a hop (quadratic command) where an edge with jumpStyle=arc crosses an earlier edge', () => {
    engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="100" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="300" y="100" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="c" vertex="1" parent="1"><mxGeometry x="150" y="0" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="d" vertex="1" parent="1"><mxGeometry x="150" y="220" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="v" style="jumpStyle=arc;jumpSize=6;" edge="1" parent="1" source="c" target="d"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="h" style="jumpStyle=arc;jumpSize=6;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`);
    const svg = engine.exportSvg()!.svg;
    expect(svg).toMatch(/ Q /);
  });
});
