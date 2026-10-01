import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createStore } from 'zustand/vanilla';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LayersPanel } from '../src/ui/LayersPanel';
import { PropertiesPanel } from '../src/ui/PropertiesPanel';
import type { DiagramEngine } from '../src/engine/DiagramEngine';
import type { EditorController } from '../src/state/editor';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/** The hand-installed jsdom globals have no localStorage (opaque about:blank origin), so tests bring a minimal one. */
class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal('localStorage', new MemStorage());
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = (el: Parameters<Root['render']>[0]) => act(() => root.render(el));
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const byLabel = (label: string) => host.querySelector(`[aria-label="${label}"]`) as HTMLElement;

const fake = (state: Record<string, unknown>, engine: Record<string, unknown>) => {
  const store = createStore(() => ({ revision: 0, activeLayerId: 'l2', selectionCount: 0, selectedIds: [] as string[], ...state }));
  return { controller: { store } as unknown as EditorController, engine: engine as unknown as DiagramEngine };
};
const layers = [
  { id: 'l1', name: 'Base', visible: true, locked: false },
  { id: 'l2', name: 'Top', visible: false, locked: true },
];

describe('LayersPanel and PropertiesPanel on tokens', () => {
  it('LayersPanel marks the active row with an outline, names actions, and guides with no selection', () => {
    const { controller, engine } = fake({}, { listLayers: () => layers });
    render(createElement(LayersPanel, { engine, controller }));
    expect(byLabel('Draw on Top').closest('li')!.className).toContain('ring-accent-text');
    expect(byLabel('Draw on Base').closest('li')!.className).not.toContain('ring-accent-text');
    expect(byLabel('Show Top')).toBeTruthy(); // hidden layer: the action is Show
    expect(byLabel('Unlock Top')).toBeTruthy();
    expect(byLabel('Hide Base')).toBeTruthy();
    expect(host.textContent).toMatch(/Select shapes on the canvas/);
    expect(host.innerHTML).not.toMatch(/slate-|blue-|#[0-9a-f]{3,6}\b/i);
  });

  it('PropertiesPanel shows one-line guidance when nothing is selected', () => {
    const { controller, engine } = fake({}, { getCells: () => [] });
    render(createElement(PropertiesPanel, { engine, controller }));
    expect(host.textContent).toContain('Select a shape or connector to edit it.');
  });

  it('PropertiesPanel shows title, type and collapsible sections for a shape; the state persists', () => {
    const cell = { id: 'v1', kind: 'vertex', label: 'Core switch', attrs: { role: 'switch', vlan: '10' } };
    const { controller, engine } = fake({ selectedIds: ['v1'] }, { getCells: () => [cell] });
    render(createElement(PropertiesPanel, { engine, controller }));
    expect(host.querySelector('h2')!.textContent).toBe('Core switch');
    expect(host.textContent).toContain('Shape · switch');
    const details = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Details')!;
    expect(details.getAttribute('aria-expanded')).toBe('true');
    expect(host.textContent).toContain('VLAN');
    click(details);
    expect(host.textContent).not.toContain('VLAN');
    expect(JSON.parse(localStorage.getItem('graph.inspector.sections')!)).toEqual({ details: false });
  });
});
