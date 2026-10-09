import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, createRef, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { StatusPill, STATUS_DEBOUNCE_MS } from '../src/ui/StatusPill';
import { Toolbar, type PanelToggles } from '../src/ui/Toolbar';
import { Notices } from '../src/ui/Toast';
import { InspectorBody } from '../src/ui/Inspector';
import { fakeFiles, memoryAutosave } from './helpers';

// React's act needs a development build: run with NODE_ENV=test.
(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let engine: MaxGraphEngine;
let controller: EditorController;

beforeEach(() => {
  engine = new MaxGraphEngine();
  controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
});
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
  controller.dispose();
  engine.destroy();
  vi.restoreAllMocks();
});

async function mount(el: ReactElement) {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => r.render(el));
  return host;
}
const click = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const byName = (host: ParentNode, name: string) => host.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;

const panels = (over: Partial<PanelToggles> = {}): PanelToggles => ({
  leftOpen: false,
  rightOpen: false,
  onToggleLeft: () => {},
  onToggleRight: () => {},
  ...over,
});

describe('StatusPill', () => {
  const pill = () => mount(createElement(StatusPill, { engine, controller, canvas: createRef<HTMLElement>() }));

  it('keeps a persistent status region that announces saved state and selection after the values settle, not zoom', async () => {
    vi.useFakeTimers();
    try {
      const host = await pill();
      const status = () => host.querySelector<HTMLElement>('[role=status]')!;
      expect(status().textContent).toBe('Saved');
      await act(async () => controller.store.setState({ dirty: true, selectionCount: 1 }));
      await act(async () => controller.store.setState({ selectionCount: 3 }));
      expect(status().textContent).toBe('Saved'); // still settling: a burst is not read out
      await act(async () => void (await vi.advanceTimersByTimeAsync(STATUS_DEBOUNCE_MS + 50)));
      expect(status().textContent).toBe('Unsaved changes, 3 selected');
      expect(host.querySelectorAll('[aria-live],[role=status],[role=alert]').length).toBe(1); // the zoom value is not live
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the saved state and the selection count as visible text', async () => {
    const host = await pill();
    expect(host.textContent).toContain('Saved');
    expect(host.querySelector('[data-testid=selection-count]')).toBeNull();
    await act(async () => controller.store.setState({ dirty: true, selectionCount: 2 }));
    expect(host.textContent).toContain('Unsaved');
    expect(host.querySelector('[data-testid=selection-count]')!.textContent).toBe('2 selected');
  });

  it('reserves width for the status and selection segments so the zoom buttons keep their place', async () => {
    const host = await pill();
    const reserved = () => [...host.querySelectorAll('[data-testid=save-state],[data-testid=selection-slot]')].map((e) => e.className);
    const before = reserved();
    expect(before).toHaveLength(2);
    expect(before.every((c) => /min-w-\[/.test(c))).toBe(true);
    await act(async () => controller.store.setState({ dirty: true, selectionCount: 1 }));
    expect(reserved()).toEqual(before);
    expect(host.querySelector('[data-testid=selection-slot] [data-testid=selection-count]')).not.toBeNull();
  });

  it('drives zoom out, zoom in, actual size and fit through the engine', async () => {
    const calls: string[] = [];
    engine.zoomOut = () => void calls.push('out');
    engine.zoomIn = () => void calls.push('in');
    engine.zoomReset = () => void calls.push('reset');
    engine.zoomFit = () => void calls.push('fit');
    const host = await pill();
    await click(byName(host, 'Zoom out'));
    await click(byName(host, 'Zoom in'));
    await click(host.querySelector<HTMLElement>('button[aria-label$="Actual size"]')!);
    await click(byName(host, 'Fit to window'));
    expect(calls).toEqual(['out', 'in', 'reset', 'fit']);
  });
});

describe('Toolbar', () => {
  it('has the file menu, undo/redo, the tool radio, insert, edges, arrange and Export in labelled groups', async () => {
    const host = await mount(createElement(Toolbar, { engine, controller, panels: panels() }));
    for (const name of ['File', 'Edges', 'Arrange', 'Export', 'Undo', 'Redo', 'Select', 'Connect', 'Add rectangle', 'Add ellipse']) {
      expect(byName(host, name), name).not.toBeNull();
    }
    expect(host.querySelector('[role=radiogroup][aria-label="Tool"]')).not.toBeNull();
    expect(byName(host, 'Select').getAttribute('aria-checked')).toBe('true');
    expect(byName(host, 'Undo').hasAttribute('disabled')).toBe(true);
  });

  it('picks the connect tool and adds a shape', async () => {
    const host = await mount(createElement(Toolbar, { engine, controller, panels: panels() }));
    await click(byName(host, 'Connect'));
    expect(controller.store.getState().tool).toBe('connect');
    expect(byName(host, 'Connect').getAttribute('aria-checked')).toBe('true');
    await click(byName(host, 'Add rectangle'));
    expect(engine.getCells()).toHaveLength(1);
  });

  it('the Edges menu marks the current edge style as checked and changes it', async () => {
    const host = await mount(createElement(Toolbar, { engine, controller, panels: panels() }));
    await click(byName(host, 'Edges'));
    const items = Array.from(document.querySelectorAll<HTMLElement>('[role=menuitemcheckbox]'));
    expect(items.find((i) => i.textContent === 'Orthogonal')!.getAttribute('aria-checked')).toBe('true');
    await click(items.find((i) => i.textContent === 'Curved')!);
    expect(controller.store.getState().edgePreset).toBe('curved');
  });

  it('the inspector, tools panel and animation toggles report their state and call back', async () => {
    const onToggleInspector = vi.fn();
    const onToggleRail = vi.fn();
    const onToggleAnimation = vi.fn();
    const host = await mount(
      createElement(Toolbar, { engine, controller, panels: panels({ inspectorOpen: true, railVisible: false, animationOpen: true, onToggleInspector, onToggleRail, onToggleAnimation }) }),
    );
    expect(byName(host, 'Properties panel').getAttribute('aria-expanded')).toBe('true');
    expect(byName(host, 'Tools panel').getAttribute('aria-expanded')).toBe('false');
    expect(byName(host, 'Animate').getAttribute('aria-pressed')).toBe('true');
    await click(byName(host, 'Properties panel'));
    await click(byName(host, 'Tools panel'));
    await click(byName(host, 'Animate'));
    expect([onToggleInspector, onToggleRail, onToggleAnimation].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it('the theme button switches the theme', async () => {
    const host = await mount(createElement(Toolbar, { engine, controller, panels: panels() }));
    await click(byName(host, 'Switch to dark theme'));
    expect(controller.store.getState().theme).toBe('dark');
    expect(byName(host, 'Switch to light theme')).not.toBeNull();
  });

  it('the Arrange menu disables Align until two shapes are selected and says why', async () => {
    const host = await mount(createElement(Toolbar, { engine, controller, panels: panels() }));
    await click(byName(host, 'Arrange'));
    const align = Array.from(document.querySelectorAll<HTMLElement>('[role=menuitem]')).find((i) => i.textContent?.startsWith('Align left'))!;
    expect(align.getAttribute('aria-disabled')).toBe('true');
    expect(align.textContent).toContain('select two or more shapes');
  });
});

describe('Notices (toast)', () => {
  const live = (host: ParentNode, role: 'alert' | 'status') => host.querySelector<HTMLElement>(`[role=${role}]`)!;
  const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(100)));
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('mounts empty polite and assertive live regions up front, with no toast', async () => {
    const host = await mount(createElement(Notices, { controller }));
    expect(live(host, 'status').textContent).toBe('');
    expect(live(host, 'alert').textContent).toBe('');
    expect(host.querySelector('[data-kind]')).toBeNull();
  });

  it('announces an error assertively, an info notice politely, shows the toast and dismisses it', async () => {
    const host = await mount(createElement(Notices, { controller }));
    await act(async () => controller.store.setState({ notice: { kind: 'error', text: 'Boom.' } }));
    await settle();
    expect(live(host, 'alert').textContent).toBe('Boom.');
    expect(live(host, 'status').textContent).toBe('');
    expect(host.querySelector('[data-kind=error]')!.textContent).toContain('Boom.');
    // The toast is not a live region itself: the message would be read twice.
    expect(host.querySelector('[data-kind=error]')!.hasAttribute('role')).toBe(false);
    await act(async () => controller.store.setState({ notice: { kind: 'info', text: 'Done.' } }));
    await settle();
    expect(live(host, 'status').textContent).toBe('Done.');
    expect(live(host, 'alert').textContent).toBe('');
    await click(byName(host, 'Dismiss message'));
    expect(controller.store.getState().notice).toBeNull();
    expect(host.querySelector('[data-kind]')).toBeNull();
    expect(live(host, 'status').textContent).toBe('');
  });

  it('empties and refills the region for a repeat of the same text, so it is announced again', async () => {
    const host = await mount(createElement(Notices, { controller }));
    await act(async () => controller.store.setState({ notice: { kind: 'info', text: 'Same.' } }));
    await settle();
    expect(live(host, 'status').textContent).toBe('Same.');
    await act(async () => controller.store.setState({ notice: { kind: 'info', text: 'Same.' } }));
    expect(live(host, 'status').textContent).toBe(''); // cleared first
    await settle();
    expect(live(host, 'status').textContent).toBe('Same.');
  });
});

describe('InspectorBody', () => {
  it('shows Properties on Design and Layers on Layers, as a tablist with arrow-key movement', async () => {
    let tab: 'design' | 'layers' | 'scenes' = 'design';
    const render = () => createElement(InspectorBody, { engine, controller, tab, onTab: (t) => { tab = t; void root!.render(render()); } });
    const host = await mount(render());
    expect(host.querySelector('[role=tab][aria-selected=true]')!.textContent).toBe('Design');
    expect(host.querySelector('[data-panel=Properties]')).not.toBeNull();
    expect(host.querySelector('[data-panel=Layers]')).toBeNull();
    const design = host.querySelector<HTMLElement>('#inspector-tab-design')!;
    await act(async () => void design.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
    expect(tab).toBe('layers');
    expect(host.querySelector('[data-panel=Layers]')).not.toBeNull();
    expect(host.querySelector('[data-panel=Properties]')).toBeNull();
    const layers = host.querySelector<HTMLElement>('#inspector-tab-layers')!;
    await act(async () => void layers.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
    expect(tab).toBe('scenes');
    expect(host.querySelector('[data-panel=Scenes]')).not.toBeNull();
  });

  it('uses the shared segmented tabs: accent outline when selected, one labelled tabpanel, no nested landmarks', async () => {
    const host = await mount(createElement(InspectorBody, { engine, controller, tab: 'design', onTab: () => {} }));
    const selected = host.querySelector<HTMLElement>('[role=tab][aria-selected=true]')!;
    expect(selected.className).toContain('text-accent-text');
    expect(selected.className).toContain('ring-accent-text');
    const panel = host.querySelector<HTMLElement>('[role=tabpanel]')!;
    expect(panel.id).toBe(selected.getAttribute('aria-controls'));
    expect(panel.getAttribute('aria-labelledby')).toBe(selected.id);
    // The unselected tab does not point at a panel that is not rendered.
    expect(host.querySelector('[role=tab][aria-selected=false]')!.hasAttribute('aria-controls')).toBe(false);
    expect(host.querySelector('aside, [role=complementary], [role=region]')).toBeNull();
    await act(async () => root!.render(createElement(InspectorBody, { engine, controller, tab: 'layers', onTab: () => {} })));
    expect(host.querySelector('aside')).toBeNull();
    expect(host.querySelectorAll('h2').length).toBeGreaterThan(0);
  });
});

describe('Toolbar fixes (D3, D5, D11)', () => {
  it('Animate points aria-controls at the card only while the card exists', async () => {
    const host = await mount(createElement(Toolbar, { engine, controller, panels: panels({ onToggleAnimation: () => {}, animationOpen: false }) }));
    expect(byName(host, 'Animate').hasAttribute('aria-controls')).toBe(false);
    await act(async () => root!.render(createElement(Toolbar, { engine, controller, panels: panels({ onToggleAnimation: () => {}, animationOpen: true }) })));
    expect(byName(host, 'Animate').getAttribute('aria-controls')).toBe('animation-card');
  });

  it('the phone Properties and Shapes buttons show active state while their drawer is open', async () => {
    const host = await mount(createElement(Toolbar, { engine, controller, panels: panels({ rightOpen: true }) }));
    const props = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Properties')!;
    const shapes = byName(host, 'Shapes and icons');
    expect(props.getAttribute('aria-expanded')).toBe('true');
    expect(props.className).toContain('bg-accent-soft');
    expect(shapes.className).not.toContain('bg-accent-soft');
  });

  it('shows an end fade when the tool row overflows and a start fade after scrolling', async () => {
    const proto = HTMLElement.prototype;
    const dims: Record<string, number> = { clientWidth: 375, scrollWidth: 936 };
    for (const k of Object.keys(dims)) Object.defineProperty(proto, k, { configurable: true, get: () => dims[k] });
    try {
      const host = await mount(createElement(Toolbar, { engine, controller, panels: panels() }));
      expect(host.querySelector('[data-testid=toolbar-fade-end]')).not.toBeNull();
      expect(host.querySelector('[data-testid=toolbar-fade-start]')).toBeNull();
      const scroller = host.querySelector<HTMLElement>('[aria-label="Diagram tools"]')!;
      scroller.scrollLeft = 561;
      await act(async () => void scroller.dispatchEvent(new UIEvent('scroll')));
      expect(host.querySelector('[data-testid=toolbar-fade-start]')).not.toBeNull();
      expect(host.querySelector('[data-testid=toolbar-fade-end]')).toBeNull();
    } finally {
      delete (proto as unknown as Record<string, unknown>).clientWidth;
      delete (proto as unknown as Record<string, unknown>).scrollWidth;
    }
  });
});
