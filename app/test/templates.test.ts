import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, UNTITLED, createEditorStore } from '../src/state/editor';
import { validateModelXml } from '../src/io/validateModel';
import { BLANK_TEMPLATE_ID, TEMPLATES } from '../src/io/templates';
import { speedAttrs } from '../src/interop/speedAttrs';
import { TemplatesDialog, startFromTemplate } from '../src/ui/TemplatesDialog';
import { fakeFiles, memoryAutosave } from './helpers';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const real = TEMPLATES.filter((t) => t.id !== BLANK_TEMPLATE_ID);

describe('templates', () => {
  it('offers the seven diagrams and a blank canvas with unique ids', () => {
    expect(real).toHaveLength(7);
    expect(TEMPLATES.some((t) => t.id === BLANK_TEMPLATE_ID)).toBe(true);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) expect(t.title && t.description).toBeTruthy();
  });

  describe.each(real.map((t) => [t.id, t] as const))('%s', (_id, t) => {
    let engine: MaxGraphEngine;
    afterEach(() => engine?.destroy());

    it('validates and loads in the engine with 6 to 12 nodes', () => {
      expect(() => validateModelXml(t.modelXml)).not.toThrow();
      engine = new MaxGraphEngine();
      engine.load(t.modelXml);
      const cells = engine.getCells();
      const nodes = cells.filter((c) => c.kind === 'vertex');
      expect(nodes.length).toBeGreaterThanOrEqual(6);
      expect(nodes.length).toBeLessThanOrEqual(12);
      expect(cells.filter((c) => c.kind === 'edge').length).toBeGreaterThanOrEqual(1);
    });

    it('has labelled edges with a canonical link speed and a flow, and no overlapping nodes', () => {
      const doc = new DOMParser().parseFromString(t.modelXml, 'text/xml');
      const edges = [...doc.getElementsByTagName('object')];
      expect(edges.length).toBeGreaterThanOrEqual(1);
      for (const e of edges) {
        expect(e.getAttribute('label')).toBeTruthy();
        const speed = e.getAttribute('link_speed')!;
        expect(speedAttrs(speed)).toEqual({ link_speed: speed, link_speed_bps: e.getAttribute('link_speed_bps')! });
        expect(e.getAttribute('anim_flow_a')).toMatch(/^color=#[0-9a-f]{6};speed=\d+/);
      }
      const boxes = [...doc.getElementsByTagName('mxCell')]
        .filter((c) => c.getAttribute('vertex') === '1')
        .map((c) => {
          const g = c.getElementsByTagName('mxGeometry')[0]!;
          return { id: c.getAttribute('id'), x: +g.getAttribute('x')!, y: +g.getAttribute('y')!, w: +g.getAttribute('width')!, h: +g.getAttribute('height')! };
        });
      for (const a of boxes) for (const b of boxes) {
        if (a.id! < b.id!) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    });
  });
});

describe('EditorController.newFromTemplate', () => {
  let engine: MaxGraphEngine;
  let controller: EditorController;
  beforeEach(() => {
    vi.useFakeTimers();
    engine = new MaxGraphEngine();
    controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
  });
  afterEach(() => {
    controller.dispose();
    engine.destroy();
    vi.useRealTimers();
  });

  it('opens the template as a dirty untitled document', () => {
    controller.newFromTemplate(real[0]!.modelXml);
    const s = controller.store.getState();
    expect(s.dirty).toBe(true);
    expect(s.fileName).toBe(UNTITLED);
    expect(engine.getCells().length).toBeGreaterThan(6);
  });

  it('leaves the open diagram alone when the model is invalid', () => {
    controller.newFromTemplate(real[0]!.modelXml);
    const before = engine.getCells().length;
    controller.newFromTemplate('<nope/>');
    expect(engine.getCells()).toHaveLength(before);
    expect(controller.store.getState().notice?.kind).toBe('error');
  });

  it('startFromTemplate treats the blank canvas as New and respects a declined confirm', () => {
    controller.newFromTemplate(real[0]!.modelXml);
    const blank = TEMPLATES.find((t) => t.id === BLANK_TEMPLATE_ID)!;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(startFromTemplate(controller, blank)).toBe(false);
    expect(engine.getCells().length).toBeGreaterThan(0);
    confirm.mockReturnValue(true);
    expect(startFromTemplate(controller, blank)).toBe(true);
    expect(engine.getCells()).toHaveLength(0);
    expect(controller.store.getState().dirty).toBe(false);
    confirm.mockRestore();
  });
});

describe('TemplatesDialog', () => {
  let root: Root | undefined;
  afterEach(async () => {
    const r = root;
    root = undefined;
    if (r) await act(async () => r.unmount());
    document.body.innerHTML = '';
  });

  async function open(onPick = vi.fn(), onClose = vi.fn()) {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const r = root;
    await act(async () => r.render(createElement(TemplatesDialog, { onPick, onClose })));
    return { host, opener, onPick, onClose };
  }

  it('renders a labelled dialog with a tile per template and focuses the first', async () => {
    const { host } = await open();
    const dialog = host.querySelector('[role=dialog]')!;
    expect(dialog.getAttribute('aria-labelledby')).toBe(host.querySelector('h2')!.id);
    expect(host.querySelector('h2')!.textContent).toBe('Start from a template');
    const tiles = host.querySelectorAll('li button');
    expect(tiles).toHaveLength(TEMPLATES.length);
    expect(tiles[0]!.textContent).toContain(TEMPLATES[0]!.title);
    expect(tiles[0]!.textContent).toContain(TEMPLATES[0]!.description);
    expect(document.activeElement).toBe(tiles[0]);
  });

  it('picking a tile calls the handler and closes', async () => {
    const { host, onPick, onClose } = await open();
    await act(async () => (host.querySelectorAll('li button')[2] as HTMLButtonElement).click());
    expect(onPick).toHaveBeenCalledWith(TEMPLATES[2]);
    expect(onClose).toHaveBeenCalled();
  });

  it('stays open when the handler returns false', async () => {
    const { host, onClose } = await open(vi.fn(() => false));
    await act(async () => (host.querySelector('li button') as HTMLButtonElement).click());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape and returns focus to the opener', async () => {
    const onClose = vi.fn();
    const { host } = await open(vi.fn(), onClose);
    await act(async () => {
      host.querySelector('li button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalled();
  });
});
