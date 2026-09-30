import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { semanticDiff, normalize } from '../src/diff';

const model = (cells: string) =>
  `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`;

const base = model(`
  <object label="Core" id="a" anim_speed="2" role="core"><mxCell style="rounded=1;fillColor=#fff;" vertex="1" parent="1"><mxGeometry x="10" y="20" width="80" height="40" as="geometry"/></mxCell></object>
  <mxCell id="b" value="Edge B" style="shape=rectangle;fillColor=#eee" vertex="1" parent="1"><mxGeometry x="200" y="20" width="80" height="40" as="geometry"/></mxCell>
  <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="150" y="40"/><mxPoint x="150" y="80"/></Array></mxGeometry></mxCell>
`);

describe('semanticDiff', () => {
  it('reports no differences for identical input', () => {
    expect(semanticDiff(base, base)).toEqual([]);
  });

  it('ignores style key order and sub-pixel geometry noise', () => {
    const after = base
      .replace('rounded=1;fillColor=#fff;', 'fillColor=#fff;rounded=1')
      .replace('x="10" y="20"', 'x="10.4" y="19.6"');
    expect(semanticDiff(base, after)).toEqual([]);
  });

  it('detects a lost custom attribute', () => {
    const after = base.replace(' anim_speed="2"', '');
    const d = semanticDiff(base, after);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ cellId: 'a', kind: 'attr' });
  });

  it('detects lost waypoints on an edge', () => {
    const after = base.replace(/<Array as="points">.*?<\/Array>/, '');
    const d = semanticDiff(base, after);
    expect(d.map((x) => x.kind)).toEqual(['waypoints']);
  });

  it('detects a moved waypoint beyond 1px', () => {
    const after = base.replace('x="150" y="80"', 'x="153" y="80"');
    expect(semanticDiff(base, after).map((x) => x.kind)).toEqual(['waypoints']);
  });

  it('detects missing and extra cells', () => {
    const after = base.replace(/<mxCell id="b".*?<\/mxCell>/s, '');
    const kinds = semanticDiff(base, after).map((x) => x.kind);
    expect(kinds).toContain('missing-cell');
    expect(semanticDiff(after, base).map((x) => x.kind)).toContain('extra-cell');
  });

  it('detects a style value change', () => {
    const after = base.replace('fillColor=#eee', 'fillColor=#000');
    expect(semanticDiff(base, after)[0]).toMatchObject({ cellId: 'b', kind: 'style' });
  });
});

describe('normalize', () => {
  it('reads wrapped cells, labels and attributes', () => {
    const cells = normalize(base);
    const a = cells.get('a')!;
    expect(a.label).toBe('Core');
    expect(a.attrs).toEqual({ anim_speed: '2', role: 'core' });
    expect(a.style).toEqual({ rounded: '1', fillColor: '#fff' });
    expect(cells.get('e1')!.points).toHaveLength(2);
  });

  it('decodes compressed diagrams inside an mxfile', () => {
    const compressed = deflateRawSync(Buffer.from(encodeURIComponent(base))).toString('base64');
    const file = `<mxfile><diagram id="p1" name="Page-1">${compressed}</diagram></mxfile>`;
    const wrapped = `<mxfile><diagram id="p1" name="Page-1">${base}</diagram></mxfile>`;
    expect(semanticDiff(file, wrapped)).toEqual([]);
    expect(normalize(file).get('a')!.label).toBe('Core');
  });
});

describe('semanticDiff: extra attributes and geometry details', () => {
  const t = (cell: string) => model(cell);
  it('treats numerically equal style values as equal', () => {
    const a = t('<mxCell id="x" style="strokeWidth=0.50;fontSize=12.0" vertex="1" parent="1"><mxGeometry x="0" y="0" width="1" height="1" as="geometry"/></mxCell>');
    const b = a.replace('0.50', '0.5').replace('12.0', '12');
    expect(semanticDiff(a, b)).toEqual([]);
  });
  it('still flags different numbers and non-numeric text changes', () => {
    const a = t('<mxCell id="x" style="strokeWidth=0.5;fontFamily=Arial" vertex="1" parent="1"><mxGeometry x="0" y="0" width="1" height="1" as="geometry"/></mxCell>');
    expect(semanticDiff(a, a.replace('0.5', '0.6')).map((d) => d.kind)).toEqual(['style']);
    expect(semanticDiff(a, a.replace('Arial', 'Helvetica')).map((d) => d.kind)).toEqual(['style']);
  });
  it('detects lost visible flag', () => {
    const a = t('<mxCell id="x" visible="0" vertex="1" parent="1"><mxGeometry x="0" y="0" width="1" height="1" as="geometry"/></mxCell>');
    expect(semanticDiff(a, a.replace(' visible="0"', '')).map((d) => d.kind)).toEqual(['extra']);
  });
  it('detects lost edge label offset and source/target points', () => {
    const a = t('<mxCell id="e" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="5" y="6" as="offset"/><mxPoint x="1" y="2" as="sourcePoint"/><mxPoint x="3" y="4" as="targetPoint"/></mxGeometry></mxCell>');
    expect(semanticDiff(a, a.replace('<mxPoint x="5" y="6" as="offset"/>', '')).map((d) => d.kind)).toEqual(['geo-extra']);
    expect(semanticDiff(a, a.replace('<mxPoint x="1" y="2" as="sourcePoint"/>', '')).map((d) => d.kind)).toEqual(['geo-extra']);
  });
});

describe('semanticDiff: character references in labels', () => {
  const cell = (label: string, wrapper = false) =>
    model(
      wrapper
        ? `<object label="${label}" id="a"><mxCell style="html=0;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></object>`
        : `<mxCell id="a" value="${label}" style="html=0;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>`,
    );
  const label = (xml: string) => normalize(xml).get('a')!.label;

  it('decodes &#10; and &#xa; (how draw.io writes a line break in an html=0 label) to a newline', () => {
    for (const wrapper of [false, true]) {
      expect(label(cell('one&#10;two', wrapper))).toBe('one\ntwo');
      expect(label(cell('one&#xa;two', wrapper))).toBe('one\ntwo');
      expect(label(cell('one&#xA;two', wrapper))).toBe('one\ntwo');
    }
    expect(semanticDiff(cell('one&#10;two'), cell('one&#xa;two'))).toEqual([]);
  });

  it('still tells a real newline from the literal text "&#10;"', () => {
    const diffs = semanticDiff(cell('one&#10;two'), cell('one&amp;#10;two'));
    expect(diffs.map((d) => d.kind)).toEqual(['label']);
    expect(label(cell('a&amp;b &lt;c&gt; &quot;d&quot;'))).toBe('a&b <c> "d"');
  });
});
