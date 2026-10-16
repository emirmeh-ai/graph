import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_IMAGE_BYTES, fitImage, readImage, sniffImage } from '../src/io/images';
import { ARROWHEAD_CHOICES, arrowheadsOf, arrowheadsPatch, fontFamilyOf, fontFamilyPatch, fontFlag, fontFlagPatch, fontSizeOf, fontSizePatch, DEFAULT_FONT_SIZE } from '../src/ui/styling';
import { BACKGROUNDS, BACKGROUND_KEY, DEFAULT_FLOW_KEY, SNAP_KEY, readBackgroundPref, readDefaultFlowPref, readSnapPref } from '../src/ui/canvasPref';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument, saveDocument } from '../src/io/document';
import { EditorController, createEditorStore } from '../src/state/editor';
import { readFlows } from '../src/anim/flows';
import { attrsOf } from '../src/engine/cellValue';
import { fakeFiles, memoryAutosave } from './helpers';

const bytes = (...n: number[]) => new Uint8Array(n);

/** A valid-looking 7 x 5 PNG header (signature + IHDR); enough for sniffing and sizing. */
function png(w = 7, h = 5): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}

/** A JPEG with an APP0 segment, then SOF0 holding the size. */
function jpeg(w = 300, h = 200): Uint8Array {
  return bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x01, 0x01, 0x11, 0x00);
}

const svgBytes = (s: string) => new TextEncoder().encode(s);

describe('readImage', () => {
  it('recognises PNG, JPEG and SVG by content, and reads PNG and JPEG sizes', () => {
    expect(sniffImage(png())).toBe('png');
    expect(sniffImage(jpeg())).toBe('jpeg');
    expect(sniffImage(svgBytes('<?xml version="1.0"?>\n<!-- c -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>'))).toBe('svg');
    expect(sniffImage(svgBytes('hello'))).toBeNull();
    const p = readImage(png(7, 5));
    expect([p.kind, p.width, p.height]).toEqual(['png', 7, 5]);
    expect(p.uri.startsWith('data:image/png,')).toBe(true);
    expect(p.uri).not.toContain(';'); // ";" would split the style string
    const j = readImage(jpeg(300, 200));
    expect([j.kind, j.width, j.height]).toEqual(['jpeg', 300, 200]);
  });

  it('keeps PNG bytes exactly, in base64', () => {
    const b = png();
    const back = Uint8Array.from(atob(readImage(b).uri.slice('data:image/png,'.length)), (c) => c.charCodeAt(0));
    expect([...back]).toEqual([...b]);
  });

  it('cleans an SVG: no script, handlers or foreignObject survive, and the viewBox gives the size', () => {
    const dirty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20" onload="alert(1)"><script>alert(1)</script><foreignObject><div>x</div></foreignObject><rect width="10" height="10" onclick="x()"/></svg>';
    const img = readImage(svgBytes(dirty));
    const svg = atob(img.uri.slice('data:image/svg+xml,'.length));
    expect(svg).not.toMatch(/script|onload|onclick|foreignObject/i);
    expect(svg).toContain('<rect');
    expect([img.width, img.height]).toEqual([40, 20]);
  });

  it('refuses unknown files, empty files, oversize files and unusable SVG, with a reason', () => {
    expect(() => readImage(svgBytes('not a picture'))).toThrow(/only PNG, JPEG and SVG/);
    expect(() => readImage(new Uint8Array(0))).toThrow(/empty/);
    expect(() => readImage(new Uint8Array(MAX_IMAGE_BYTES + 1))).toThrow(/8 MB/);
    expect(() => readImage(svgBytes('<!DOCTYPE svg [<!ENTITY a "b">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>'))).toThrow(/SVG could not be used/);
  });

  it('fits a picture to 400 px on its longer side, keeping the aspect, and gives a size to a file that has none', () => {
    expect(fitImage(800, 400)).toEqual({ w: 400, h: 200 });
    expect(fitImage(100, 50)).toEqual({ w: 100, h: 50 });
    expect(fitImage(0, 0)).toEqual({ w: 120, h: 120 });
    expect(fitImage(5000, 1)).toEqual({ w: 400, h: 16 });
  });
});

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

function setup() {
  engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
  const files = fakeFiles();
  const controller = new EditorController(engine, files, memoryAutosave(), createEditorStore('light'), 1000);
  return { controller, state: () => controller.store.getState() };
}

describe('insert picture', () => {
  it('adds an image shape of the fitted size and survives save and open in .drawio', async () => {
    const { controller } = setup();
    expect(controller.insertImage(png(800, 400))).toBe(true);
    const cell = engine.getCells().find((c) => c.kind === 'vertex')!;
    expect(cell.style?.shape).toBe('image');
    expect(cell.style?.image?.startsWith('data:image/png,')).toBe(true);
    const text = saveDocument(engine, (await openDocumentFromEngine()).doc);
    const other = new MaxGraphEngine();
    try {
      await openDocument(other, text);
      const back = other.getCells().find((c) => c.kind === 'vertex')!;
      expect(back.style?.shape).toBe('image');
      expect(back.style?.image).toBe(cell.style?.image);
      expect(back.style?.imageAspect).toBe('1');
    } finally {
      other.destroy();
    }
  });

  it('says why a bad file was refused and adds nothing', () => {
    const { controller, state } = setup();
    expect(controller.insertImage(svgBytes('nope'))).toBe(false);
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(state().notice!.text).toMatch(/only PNG, JPEG and SVG/);
    expect(engine.getCells()).toHaveLength(0);
  });

  it('a file over the cap is refused before it is read', async () => {
    const { controller, state } = setup();
    let read = false;
    const big = { size: MAX_IMAGE_BYTES + 1, arrayBuffer: async () => ((read = true), new ArrayBuffer(0)) } as unknown as File;
    expect(await controller.insertImageFile(big)).toBe(false);
    expect(read).toBe(false);
    expect(state().notice!.text).toMatch(/8 MB/);
    expect(await controller.insertImageFile(new File([png() as BlobPart], 'a.png'))).toBe(true);
  });

  it('a drop outside the canvas inserts nothing', () => {
    const { controller } = setup();
    expect(controller.insertImage(png(), { x: -5000, y: -5000 })).toBe(false);
    expect(engine.getCells()).toHaveLength(0);
  });
});

/** The controller keeps its document private; a fresh one opened from the engine's own model is enough to serialise it. */
async function openDocumentFromEngine() {
  const doc = await openDocument(new MaxGraphEngine(), '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>');
  return { doc };
}

describe('arrowheads', () => {
  it('reads the layout from the style, with draw.io defaults (end arrow on, start off)', () => {
    expect(arrowheadsOf(undefined)).toBe('end');
    expect(arrowheadsOf({ endArrow: 'none' })).toBe('none');
    expect(arrowheadsOf({ startArrow: 'classic' })).toBe('both');
    expect(arrowheadsOf({ startArrow: 'block', endArrow: 'none' })).toBe('start');
  });

  it('every choice patches to a style that reads back as the same choice', () => {
    for (const c of ARROWHEAD_CHOICES) {
      const patch = arrowheadsPatch(c.value);
      expect(arrowheadsOf({ startArrow: String(patch.startArrow), endArrow: String(patch.endArrow) })).toBe(c.value);
    }
  });

  it('applies to every selected connector in one undo step', () => {
    engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
    engine.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="b" vertex="1" parent="1"><mxGeometry x="200" y="0" width="40" height="40" as="geometry"/></mxCell>
<mxCell id="e1" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e2" edge="1" parent="1" source="b" target="a"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`);
    engine.select(['e1', 'e2']);
    engine.styleSelection(arrowheadsPatch('both'), 'edge');
    for (const id of ['e1', 'e2']) expect(arrowheadsOf(engine.getCells().find((c) => c.id === id)!.style)).toBe('both');
    engine.undo();
    for (const id of ['e1', 'e2']) expect(arrowheadsOf(engine.getCells().find((c) => c.id === id)!.style)).toBe('end');
  });
});

describe('font helpers', () => {
  it('family: blank goes back to the default; the size is clamped and rounded', () => {
    expect(fontFamilyPatch('')).toEqual({ fontFamily: null });
    expect(fontFamilyPatch('Georgia')).toEqual({ fontFamily: 'Georgia' });
    expect(fontFamilyOf({ fontFamily: 'Georgia' })).toBe('Georgia');
    expect(fontFamilyOf(undefined)).toBe('');
    expect(fontSizePatch(2)).toEqual({ fontSize: 6 });
    expect(fontSizePatch(500)).toEqual({ fontSize: 96 });
    expect(fontSizePatch(13.4)).toEqual({ fontSize: 13 });
    expect(fontSizeOf(undefined)).toBe(DEFAULT_FONT_SIZE);
    expect(fontSizeOf({ fontSize: '18' })).toBe(18);
  });

  it('bold and italic are bits of fontStyle; the others (underline) are kept', () => {
    expect(fontFlag({ fontStyle: '3' }, 'bold')).toBe(true);
    expect(fontFlag({ fontStyle: '2' }, 'bold')).toBe(false);
    expect(fontFlagPatch({ fontStyle: '4' }, 'bold', true)).toEqual({ fontStyle: 5 });
    expect(fontFlagPatch({ fontStyle: '5' }, 'bold', false)).toEqual({ fontStyle: 4 });
    expect(fontFlagPatch({ fontStyle: '1' }, 'bold', false)).toEqual({ fontStyle: null });
    expect(fontFlagPatch(undefined, 'italic', true)).toEqual({ fontStyle: 2 });
  });

  it('a font change on a shape is written to its style and round-trips through .drawio', async () => {
    engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
    engine.load('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>');
    engine.select(['a']);
    engine.styleSelection({ ...fontFamilyPatch('Georgia'), ...fontSizePatch(18), ...fontFlagPatch(undefined, 'bold', true), fontColor: '#336699' }, 'vertex');
    const doc = await openDocumentFromEngine();
    const other = new MaxGraphEngine();
    try {
      await openDocument(other, saveDocument(engine, doc.doc));
      const s = other.getCells().find((c) => c.id === 'a')!.style!;
      expect([s.fontFamily, s.fontSize, s.fontStyle, s.fontColor]).toEqual(['Georgia', '18', '1', '#336699']);
    } finally {
      other.destroy();
    }
  });
});

describe('view and editing preferences', () => {
  it('read their stored value, ignore junk, and default to lines, snap on, no default flow', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), clear: () => store.clear() });
    localStorage.clear();
    expect([readBackgroundPref(), readSnapPref(), readDefaultFlowPref()]).toEqual(['lines', true, false]);
    localStorage.setItem(BACKGROUND_KEY, 'dots');
    localStorage.setItem(SNAP_KEY, 'off');
    localStorage.setItem(DEFAULT_FLOW_KEY, 'on');
    expect([readBackgroundPref(), readSnapPref(), readDefaultFlowPref()]).toEqual(['dots', false, true]);
    localStorage.setItem(BACKGROUND_KEY, 'wallpaper');
    expect(readBackgroundPref()).toBe('lines');
    localStorage.clear();
    vi.unstubAllGlobals();
    expect(BACKGROUNDS.map((b) => b.value)).toEqual(['lines', 'dots', 'cross', 'none']);
  });

  it('the canvas pattern is a data attribute on the container; lines is the unmarked default', () => {
    const container = document.body.appendChild(document.createElement('div'));
    engine = new MaxGraphEngine({ container });
    engine.setCanvasBackground('dots');
    expect(container.getAttribute('data-bg')).toBe('dots');
    engine.setCanvasBackground('lines');
    expect(container.hasAttribute('data-bg')).toBe(false);
  });

  it('snap off places a new shape where asked, snap on rounds it to the 10 px grid', () => {
    engine = new MaxGraphEngine({ container: document.body.appendChild(document.createElement('div')) });
    const at = (x: number) => {
      const id = engine.addShape('rectangle', { x, y: 0 })!;
      return engine.modelGeometry().vertices.find((v) => v.id === id)!.x;
    };
    engine.setSnapToGrid(true);
    expect(at(23)).toBe(20);
    engine.setSnapToGrid(false);
    expect(at(23)).toBe(23);
  });

  it('new connectors get one default flow only when asked', () => {
    engine = new MaxGraphEngine();
    const make = () => (engine as unknown as { newEdgeValue(v: unknown): unknown }).newEdgeValue('');
    expect(readFlows(attrsOf(make()))).toHaveLength(0);
    engine.setDefaultFlowForNewEdges(true);
    const flows = readFlows(attrsOf(make()));
    expect(flows).toHaveLength(1);
    expect(flows[0]!.style).toBe('particle');
  });
});
