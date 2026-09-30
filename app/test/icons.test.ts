import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { iconDataUri, iconImgSrc, loadIcons } from '../src/icons';
import type { IconDef } from '../src/icons';
import { buildPdf } from '../src/export/pdf';

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const ROLES = ['router', 'switch', 'firewall', 'server', 'workstation', 'cloud'];
const decode = (uri: string) => Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64').toString('utf8');

describe('icon registry', () => {
  it('loads lazily through import() and returns the registry', async () => {
    const { icons, categories } = await loadIcons();
    expect(icons.length).toBeGreaterThanOrEqual(20);
    expect(categories.length).toBeGreaterThan(1);
  });

  it('has unique ids, labels, categories and tags', async () => {
    const { icons, categories } = await loadIcons();
    expect(new Set(icons.map((i) => i.id)).size).toBe(icons.length);
    for (const i of icons) {
      expect(i.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(i.label.length).toBeGreaterThan(0);
      expect(categories).toContain(i.category);
      expect(i.tags.length).toBeGreaterThan(0);
      if (i.role) expect(ROLES).toContain(i.role);
    }
  });

  it('holds well-formed 48x48 SVG with no external references or vendor names', async () => {
    const { icons } = await loadIcons();
    for (const i of icons) {
      const doc = new DOMParser().parseFromString(i.svg, 'image/svg+xml');
      expect(doc.getElementsByTagName('parsererror').length, i.id).toBe(0);
      expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 48 48');
      expect(i.svg, i.id).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
      expect(i.svg, i.id).not.toMatch(/href|<script|<image|<foreignObject|url\(/i);
      expect(`${i.id} ${i.label} ${i.tags.join(' ')}`, i.id).not.toMatch(/(aws|amazon|azure|gcp|google|cisco|lambda|s3)/i);
    }
  });

  it('encodes the draw.io way: no ";" in the URI, base64 round-trips to the SVG', async () => {
    const { icons } = await loadIcons();
    const uri = iconDataUri(icons[0].svg);
    expect(uri.startsWith('data:image/svg+xml,')).toBe(true);
    expect(uri).not.toContain(';');
    expect(decode(uri)).toBe(icons[0].svg);
  });
});

describe('palette tile image source', () => {
  it('is a valid base64 data URI for <img>, distinct from the draw.io style form', async () => {
    const { icons } = await loadIcons();
    for (const i of icons) {
      const src = iconImgSrc(i.svg);
      expect(src.startsWith('data:image/svg+xml;base64,')).toBe(true);
      expect(Buffer.from(src.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8')).toBe(i.svg);
    }
  });
});

describe('addIcon', () => {
  const find = async (id: string): Promise<IconDef> => (await loadIcons()).icons.find((i) => i.id === id)!;

  it('creates a 60x60 image vertex with draw.io style and a prefilled role', async () => {
    engine = new MaxGraphEngine();
    const router = await find('router');
    const id = engine.addIcon(router, { x: 100, y: 80 })!;
    const cell = normalize(engine.serialize()).get(id)!;
    expect(cell.vertex).toBe(true);
    expect(cell.geometry).toMatchObject({ x: 100, y: 80, width: 60, height: 60 });
    expect(cell.style).toMatchObject({
      shape: 'image',
      verticalLabelPosition: 'bottom',
      verticalAlign: 'top',
      labelPosition: 'center',
      align: 'center',
      html: '1',
    });
    expect(decode(String((cell.style as Record<string, string>).image))).toBe(router.svg);
    expect(engine.getCells().find((c) => c.id === id)!.attrs).toEqual({ role: 'router' });
    expect(engine.selectionIds()).toEqual([id]);
  });

  it('adds no role for icons without one, and is one undo step', async () => {
    engine = new MaxGraphEngine();
    const id = engine.addIcon(await find('printer'))!;
    expect(engine.getCells().find((c) => c.id === id)!.attrs).toEqual({});
    engine.undo();
    expect(engine.getCells()).toHaveLength(0);
  });

  it('survives serialize() and load()', async () => {
    engine = new MaxGraphEngine();
    const id = engine.addIcon(await find('firewall'), { x: 0, y: 0 })!;
    const xml = engine.serialize();
    expect(xml).toMatch(/image=data:image\/svg\+xml,[A-Za-z0-9+/=]+/);
    const before = normalize(xml).get(id);
    const second = new MaxGraphEngine();
    second.load(xml);
    expect(normalize(second.serialize()).get(id)).toEqual(before);
    expect(second.getCells().find((c) => c.id === id)!.attrs).toEqual({ role: 'firewall' });
    second.destroy();
  });

  it('a loaded icon whose base64 ends in "=" renders with its padding (canvas and SVG export)', () => {
    const b64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
    expect(b64.endsWith('=') && !b64.endsWith('==')).toBe(true);
    const container = document.body.appendChild(document.createElement('div'));
    engine = new MaxGraphEngine({ container });
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="i" style="shape=image;image=data:image/svg+xml,${b64};" vertex="1" parent="1"><mxGeometry x="0" y="0" width="60" height="60" as="geometry"/></mxCell>
</root></mxGraphModel>`);
    const hrefs = (root: ParentNode) => [...root.querySelectorAll('image')].map((n) => n.getAttribute('href') ?? n.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? '');
    const onCanvas = hrefs(container);
    expect(onCanvas).toHaveLength(1);
    expect(onCanvas[0].endsWith(b64)).toBe(true);
    const exported = hrefs(new DOMParser().parseFromString(engine.exportSvg()!.svg, 'image/svg+xml'));
    expect(exported[0].endsWith(b64)).toBe(true);
  });

  it('exports the image into the SVG', async () => {
    engine = new MaxGraphEngine();
    engine.addIcon(await find('server'), { x: 10, y: 10 });
    const out = engine.exportSvg()!;
    expect(out.svg).toContain('<image');
    expect(out.svg).toContain('data:image/svg+xml');
  });

  it('builds a PDF that includes the icon', async () => {
    engine = new MaxGraphEngine();
    engine.addIcon(await find('server'), { x: 10, y: 10 });
    const blob = await buildPdf({ title: 't', diagram: engine.exportSvg() });
    expect(blob.size).toBeGreaterThan(1000);
  });
});
