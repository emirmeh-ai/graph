import { afterEach, describe, expect, it } from 'vitest';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { fakeFiles, memoryAutosave } from './helpers';

const XML = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="Left" vertex="1" parent="1"><mxGeometry x="0" y="0" width="100" height="60" as="geometry"/></mxCell>
<mxCell id="b" value="Right" vertex="1" parent="1"><mxGeometry x="1000" y="0" width="100" height="60" as="geometry"/></mxCell>
</root></mxGraphModel>`;

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

/** A container the size of a 400 x 300 canvas scrolled to (left, top); jsdom has no layout, so the numbers are set by hand. */
function viewport(left = 0, top = 0) {
  const c = document.body.appendChild(document.createElement('div'));
  Object.defineProperties(c, {
    clientWidth: { value: 400, configurable: true },
    clientHeight: { value: 300, configurable: true },
    scrollLeft: { value: left, writable: true, configurable: true },
    scrollTop: { value: top, writable: true, configurable: true },
  });
  return c;
}

describe('exportSvg area', () => {
  it('whole diagram is the default: both shapes, with a margin', () => {
    engine = new MaxGraphEngine({ container: viewport() });
    engine.load(XML);
    const out = engine.exportSvg()!;
    expect(out.width).toBeGreaterThan(1100);
    expect(out.svg).toContain('Left');
    expect(out.svg).toContain('Right');
  });

  it('current view is exactly the canvas rectangle, no margin', () => {
    engine = new MaxGraphEngine({ container: viewport() });
    engine.load(XML);
    const out = engine.exportSvg(undefined, { area: 'view' })!;
    expect(out.width).toBe(400);
    expect(out.height).toBe(300);
    expect(out.svg).toContain('viewBox="0 0 400 300"');
  });

  it('current view follows the scroll position: a shape at x=1000 sits at 50 when scrolled to 950', () => {
    const near = new MaxGraphEngine({ container: viewport(0) });
    near.load(XML);
    const far = new MaxGraphEngine({ container: viewport(950) });
    far.load(XML);
    engine = far;
    const xs = (svg: string) => [...svg.matchAll(/<rect[^>]* x="(-?[\d.]+)"/g)].map((m) => Number(m[1]));
    const a = xs(near.exportSvg(undefined, { area: 'view' })!.svg);
    const b = xs(far.exportSvg(undefined, { area: 'view' })!.svg);
    near.destroy();
    expect(a).toContain(0);
    expect(b).toContain(50);
  });

  it('is null when no part of the diagram is in view', () => {
    engine = new MaxGraphEngine({ container: viewport(400, 5000) });
    engine.load(XML);
    expect(engine.exportSvg(undefined, { area: 'view' })).toBeNull();
    expect(engine.exportSvg()).not.toBeNull();
  });

  it('a headless engine (no canvas) falls back to the whole diagram', () => {
    engine = new MaxGraphEngine();
    engine.load(XML);
    expect(engine.exportSvg(undefined, { area: 'view' })).not.toBeNull();
  });
});

describe('copy and export area in the controller', () => {
  const setup = (left = 0, top = 0) => {
    engine = new MaxGraphEngine({ container: viewport(left, top) });
    const files = fakeFiles();
    const controller = new EditorController(engine, files, memoryAutosave(), createEditorStore('light'), 1000);
    engine.load(XML); // after the controller: it starts from an empty document
    return { controller, files, state: () => controller.store.getState() };
  };
  const io = () => {
    const seen = { text: '', image: null as Promise<Blob> | null };
    return { seen, io: { writeText: async (t: string) => void (seen.text = t), writeImage: async (b: Promise<Blob>) => void (seen.image = b) } };
  };

  it('copies SVG as text, and says so', async () => {
    const { controller, state } = setup();
    const c = io();
    expect(await controller.copyDiagram('svg', c.io)).toBe(true);
    expect(c.seen.text).toMatch(/^<svg /);
    expect(state().notice).toMatchObject({ kind: 'info' });
  });

  it('copies SVG for the current view only when that area is chosen', async () => {
    const { controller } = setup();
    controller.setExportArea('view');
    const c = io();
    await controller.copyDiagram('svg', c.io);
    expect(c.seen.text).toContain('viewBox="0 0 400 300"');
  });

  it('reports a refused clipboard, and nothing in view, as errors', async () => {
    const { controller, state } = setup();
    expect(await controller.copyDiagram('svg', { writeText: async () => Promise.reject(new Error('denied')), writeImage: async () => {} })).toBe(false);
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(state().notice!.text).toMatch(/denied/);
    const away = setup(400, 5000);
    away.controller.setExportArea('view');
    expect(await away.controller.copyDiagram('svg', io().io)).toBe(false);
    expect(away.state().notice!.text).toMatch(/in view/);
  });

  it('copying PNG hands the clipboard a pending image, so the write starts inside the click', async () => {
    const { controller } = setup();
    let started = false;
    let resolved = false;
    const writeImage = async (p: Promise<Blob>) => {
      started = true;
      p.then(() => (resolved = true), () => {});
    };
    // svgToPng needs a real canvas, which jsdom lacks: the write call must happen before it, and its failure must surface as an error.
    await controller.copyDiagram('png', { writeText: async () => {}, writeImage });
    expect(started).toBe(true);
    expect(resolved).toBe(false);
  });

  it('VSDX ignores the area: nothing in view does not block it', async () => {
    const { controller, state } = setup(400, 5000);
    controller.setExportArea('view');
    await controller.exportDiagram('vsdx');
    expect(state().notice?.text ?? '').not.toMatch(/in view/);
  });

  it('svg export honours the area', async () => {
    const { controller, files } = setup();
    controller.setExportArea('view');
    await controller.exportDiagram('svg');
    expect(files.downloads[0]!.data as string).toContain('viewBox="0 0 400 300"');
  });
});
