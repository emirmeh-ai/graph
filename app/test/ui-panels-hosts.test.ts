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

  describe('link speed in the properties panel', () => {
    const edge = (id: string, attrs: Record<string, string> = {}) => ({ id, kind: 'edge', label: '', source: 'a', target: 'b', attrs });
    const speedInput = (name: RegExp) => [...host.querySelectorAll<HTMLInputElement>('input[role=combobox]')].find((i) => name.test(i.getAttribute('aria-label') ?? ''))!;
    const setValue = (input: HTMLInputElement, v: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
    const keydown = (el: HTMLElement, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));

    it('keeps the field and its focus when a preset pick or Enter changes the stored speed', () => {
      let cells = [edge('e1')];
      const updateAttributes = vi.fn((changes: { id: string; attrs: Record<string, string | null> }[]) => {
        cells = [edge('e1', Object.fromEntries(Object.entries(changes[0].attrs).filter(([, v]) => v !== null) as [string, string][]))];
        store.setState({ revision: store.getState().revision + 1 } as never);
      });
      const { controller, engine } = fake({ selectedIds: ['e1'] }, { getCells: () => cells, updateAttributes });
      const store = controller.store as unknown as { getState: () => { revision: number }; setState: (s: never) => void };
      render(createElement(PropertiesPanel, { engine, controller }));
      const input = speedInput(/Link speed/);
      act(() => input.focus());
      keydown(input, 'ArrowDown');
      keydown(input, 'ArrowDown');
      keydown(input, 'Enter');
      expect(updateAttributes).toHaveBeenCalledTimes(1);
      expect(speedInput(/Link speed/)).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe('100 Mbps');
      setValue(input, '1g');
      keydown(input, 'Enter');
      expect(updateAttributes).toHaveBeenCalledTimes(2);
      expect(speedInput(/Link speed/)).toBe(input);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe('1 Gbps');
    });

    it('Clear link speed removes both attributes from every selected connector in one update', () => {
      const cells = [
        edge('e1', { link_speed: '10 Gbps', link_speed_bps: '10000000000' }),
        edge('e2', { link_speed: '1 Gbps', link_speed_bps: '1000000000' }),
      ];
      const updateAttributes = vi.fn();
      const { controller, engine } = fake({ selectedIds: ['e1', 'e2'] }, { getCells: () => cells, updateAttributes });
      render(createElement(PropertiesPanel, { engine, controller }));
      expect(speedInput(/Link speed/).placeholder).toBe('Mixed');
      click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Clear link speed')!);
      expect(updateAttributes).toHaveBeenCalledTimes(1);
      expect(updateAttributes).toHaveBeenCalledWith([
        { id: 'e1', attrs: { link_speed: null, link_speed_bps: null } },
        { id: 'e2', attrs: { link_speed: null, link_speed_bps: null } },
      ]);
    });

    it('offers no Clear button when no selected connector has a speed', () => {
      const { controller, engine } = fake({ selectedIds: ['e1', 'e2'] }, { getCells: () => [edge('e1'), edge('e2')], updateAttributes: vi.fn() });
      render(createElement(PropertiesPanel, { engine, controller }));
      expect([...host.querySelectorAll('button')].some((b) => b.textContent === 'Clear link speed')).toBe(false);
    });
  });
});
