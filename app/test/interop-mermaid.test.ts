import { describe, expect, it } from 'vitest';
import { extractFlowchart, MAX_ELEMENTS, MAX_INPUT_CHARS } from '../src/interop/mermaid/extract';
import { flowchartToIr, plainLabel } from '../src/interop/mermaid/toIr';
import { validateGraph } from '../src/interop/ir';
import { mermaidImporter } from '../src/interop/mermaid';
import { importerById } from '../src/interop/registry';

const ir = async (text: string) => flowchartToIr(await extractFlowchart(text), text);

describe('mermaid import: structure', { timeout: 60_000 }, () => {
  it('maps directions, shapes and labelled edges', async () => {
    const g = await ir('graph TD\nA[Start] --> B{Ok?}\nB -->|yes| C((Done))\nB -->|no| D(Round)');
    expect(g.direction).toBe('DOWN');
    expect(g.nodes.map((n) => [n.id, n.label, n.shape])).toEqual([
      ['A', 'Start', 'rectangle'],
      ['B', 'Ok?', 'diamond'],
      ['C', 'Done', 'ellipse'],
      ['D', 'Round', 'rounded'],
    ]);
    expect(g.edges.map((e) => [e.from, e.to, e.label])).toEqual([
      ['A', 'B', undefined],
      ['B', 'C', 'yes'],
      ['B', 'D', 'no'],
    ]);
    validateGraph(g);
  });

  it.each([
    ['LR', 'RIGHT'],
    ['RL', 'LEFT'],
    ['BT', 'UP'],
    ['TB', 'DOWN'],
  ])('direction %s', async (d, want) => {
    expect((await ir(`flowchart ${d}\nA-->B`)).direction).toBe(want);
  });

  it('expands chains and & lists', async () => {
    const g = await ir('flowchart LR\nA-->B-->C\nA & B --> D & E');
    expect(g.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['A>B', 'B>C', 'A>D', 'A>E', 'B>D', 'B>E']);
  });

  it('nests subgraphs and treats a subgraph edge end as the group', async () => {
    const g = await ir('flowchart TB\nsubgraph outer [Outer]\n subgraph inner [Inner]\n X-->Y\n end\n Z\nend\nW --> inner\nouter --> V');
    const grp = Object.fromEntries(g.groups.map((x) => [x.id, x]));
    expect(grp.inner).toMatchObject({ label: 'Inner', group: 'outer' });
    expect(grp.outer.group).toBeUndefined();
    const node = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
    expect(node.X.group).toBe('inner');
    expect(node.Z.group).toBe('outer');
    expect(node.W.group).toBeUndefined();
    expect(g.nodes.map((n) => n.id).sort()).toEqual(['V', 'W', 'X', 'Y', 'Z']); // no node named after a subgraph
    expect(g.edges.find((e) => e.from === 'W')?.to).toBe('inner');
    expect(g.edges.find((e) => e.to === 'V')?.from).toBe('outer');
    validateGraph(g);
  });

  it('styles dotted, thick, open and double-ended edges', async () => {
    const g = await ir('flowchart LR\nA -.-> B\nB ==> C\nC --- D\nD <--> E');
    expect(g.edges[0].style).toMatchObject({ dashed: 1 });
    expect(g.edges[1].style).toMatchObject({ strokeWidth: 3 });
    expect(g.edges[2].style).toMatchObject({ endArrow: 'none' });
    expect(g.edges[3].style).toMatchObject({ startArrow: 'classic', endArrow: 'classic' });
  });

  it('avoids the reserved ids 0 and 1', async () => {
    const g = await ir('graph LR\n0-->1');
    expect(g.nodes.map((n) => n.id)).toEqual(['n0', 'n1']);
    validateGraph(g);
  });

  it('defaults a missing direction to DOWN and keeps self-loops', async () => {
    const g = await ir('flowchart\nA-->A\nA-->B');
    expect(g.direction).toBe('DOWN');
    expect(g.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['A>A', 'A>B']);
    validateGraph(g);
  });

  it('treats a node written with the same id as a subgraph as the group', async () => {
    const g = await ir('flowchart TD\nsubgraph X [Group X]\na\nend\nX --> a');
    expect(g.groups.map((x) => x.id)).toEqual(['X']);
    expect(g.nodes.map((n) => n.id)).toEqual(['a']);
    expect(g.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['X>a']);
    validateGraph(g);
  });
});

describe('mermaid import: warnings and security', { timeout: 60_000 }, () => {
  it('warns on classDef, style, linkStyle, click and unsupported shapes, and never runs click', async () => {
    let called = false;
    (globalThis as Record<string, unknown>).evil = () => (called = true);
    const g = await ir(
      'flowchart TD\nA[a] --> B[b]\nA~~~B\nclassDef k fill:#f00\nclass A k\nstyle A fill:#0f0\nlinkStyle 0 stroke:red\nclick A call evil()\nclick B "javascript:alert(1)"\nC@{ shape: cyl, label: "DB" }',
    );
    expect(called).toBe(false);
    const w = g.warnings.join('\n');
    expect(w).toMatch(/classDef\/style/);
    expect(w).toMatch(/linkStyle/);
    expect(w).toMatch(/click/);
    expect(w).toMatch(/invisible/);
    expect(w).toMatch(/shape/);
    expect(g.edges).toHaveLength(1);
    // Nothing from styling or links reaches the graph.
    expect(JSON.stringify(g)).not.toMatch(/javascript:|fill:/);
  });

  it('strips HTML from labels', async () => {
    const g = await ir('flowchart TD\nA["<img src=x onerror=alert(1)>hi<script>alert(1)</script><b>bold</b><br/>two"] -->|"<i>e</i>"| B');
    expect(g.nodes[0].label).toBe('hibold\ntwo');
    expect(g.edges[0].label).toBe('e');
    expect(plainLabel('&lt;script&gt;x&lt;/script&gt; &quot;q&quot;')).toBe('<script>x</script> "q"');
    expect((await ir('flowchart TD\nA["say #quot;hi#35;"]')).nodes[0].label).toBe('say "hi#');
    expect(plainLabel('a <b unterminated')).toBe('a');
    expect(plainLabel('`**md** text`')).toBe('**md** text');
  });

  it('writes hostile labels into the model escaped, as text', async () => {
    const out = await mermaidImporter.import({
      name: 't',
      text: 'flowchart TD\nA["x&quot; onmouseover=&quot;evil()"] --> B["&lt;script&gt;alert(1)&lt;/script&gt;"]',
    });
    const xml = out.pages[0].modelXml;
    expect(xml).not.toMatch(/<script/);
    expect(xml).toContain('html=0');
    expect(new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror')).toBeNull();
  });
});

describe('mermaid import: refusals', { timeout: 60_000 }, () => {
  it('refuses other diagram types with a clear message', async () => {
    await expect(extractFlowchart('sequenceDiagram\nA->>B: hi')).rejects.toThrow(/Only flowcharts/);
    await expect(extractFlowchart('pie\n"a": 1')).rejects.toThrow(/Only flowcharts/);
  });
  it('refuses text that is not Mermaid', async () => {
    await expect(extractFlowchart('hello world')).rejects.toThrow(/Not a Mermaid diagram/);
  });
  it('reports syntax errors', async () => {
    await expect(extractFlowchart('flowchart TD\nA --> --> B [')).rejects.toThrow(/syntax error/i);
  });
  it('refuses empty and oversized input before parsing', async () => {
    await expect(extractFlowchart('  \n')).rejects.toThrow(/empty/);
    await expect(extractFlowchart('graph TD\n' + 'A-->B\n'.repeat(MAX_INPUT_CHARS / 6 + 10))).rejects.toThrow(/too large/);
  });
  it('refuses too many elements', async () => {
    const lines = Array.from({ length: MAX_ELEMENTS }, (_, i) => `n${i}-->m${i}`).join('\n');
    expect(lines.length).toBeLessThan(MAX_INPUT_CHARS);
    await expect(extractFlowchart('graph TD\n' + lines)).rejects.toThrow(/too large/);
  });
});

describe('mermaid registry entry', { timeout: 60_000 }, () => {
  it('loads the real importer', async () => {
    const imp = await importerById('mermaid').load();
    const out = await imp.import({ name: 'x.mmd', text: 'graph LR\nA-->B' });
    expect(out.pages).toHaveLength(1);
    expect(out.pages[0].modelXml).toContain('<mxGraphModel');
  });
});
