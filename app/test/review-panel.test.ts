import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { CellInfo } from '../src/engine/DiagramEngine';
import { createEditorStore, type Baseline } from '../src/state/editor';
import { ReviewPanel } from '../src/ui/ReviewPanel';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
});

const dev = (id: string, label: string, attrs: Record<string, string> = {}): CellInfo => ({ id, kind: 'vertex', label, attrs });
const link = (id: string, source: string, target: string): CellInfo => ({ id, kind: 'edge', label: '', source, target, attrs: {} });

// Internet - Router - Server: an exposed server (security), the router is a cut point (reliability).
const CELLS = [dev('w', 'Internet'), dev('r', 'Edge Router', { role: 'router' }), dev('s', 'DB Server'), dev('x', 'Spare'), link('1', 'w', 'r'), link('2', 'r', 's')];

async function mount(opts: { baseline?: Baseline | null } = {}) {
  const store = createEditorStore('light');
  const select = vi.fn();
  const engine = { getCells: () => CELLS, select };
  const controller = { store, toggleReview: vi.fn(), exportReview: vi.fn(), readBaseline: vi.fn(async () => opts.baseline ?? null) };
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => r.render(createElement(ReviewPanel, { engine: engine as never, controller: controller as never })));
  return { host, select, controller, store };
}

const button = (host: HTMLElement, text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)!;
const click = (el: HTMLElement) => act(async () => el.click());

describe('ReviewPanel', () => {
  it('shows the counts and the tabs with stable accessible names', async () => {
    const { host } = await mount();
    expect(host.textContent).toMatch(/4 devices, 2 links/);
    const tabs = Array.from(host.querySelectorAll('[role=tab]'));
    expect(tabs.map((t) => t.getAttribute('aria-label'))).toEqual([null, 'Reliability', 'Network', 'Performance', 'Security']);
    expect(host.textContent).toMatch(/Evidence limitations/);
  });

  it('lists a lens, and Focus affected selects the cells of the finding', async () => {
    const { host, select } = await mount();
    await click(Array.from(host.querySelectorAll<HTMLElement>('[role=tab]')).find((t) => t.textContent?.startsWith('Security'))!);
    expect(host.textContent).toMatch(/DB Server can be reached from Internet without a firewall/);
    await click(button(host, 'Focus affected'));
    expect(select).toHaveBeenCalledWith(expect.arrayContaining(['w', 'r', 's']));
  });

  it('hands keyboard focus to the canvas after selecting, so Delete reaches the selection', async () => {
    const canvas = document.body.appendChild(document.createElement('main'));
    canvas.id = 'diagram-canvas';
    canvas.tabIndex = 0;
    const { host } = await mount();
    await click(Array.from(host.querySelectorAll<HTMLElement>('[role=tab]')).find((t) => t.textContent?.startsWith('Security'))!);
    const focusAffected = button(host, 'Focus affected');
    focusAffected.focus();
    expect(document.activeElement).toBe(focusAffected);
    await click(focusAffected);
    expect(document.activeElement).toBe(canvas);
  });

  it('Analyse stays off until something is selected, then lists what is reached', async () => {
    const { host, store } = await mount();
    expect(button(host, 'Analyse').disabled).toBe(true);
    await act(async () => store.setState({ selectedIds: ['w'], selectionCount: 1 }));
    expect(button(host, 'Analyse').disabled).toBe(false);
    await click(button(host, 'Analyse'));
    expect(host.textContent).toMatch(/2 devices are reached/);
    expect(host.textContent).toMatch(/Edge Router/);
    expect(button(host, 'Select what is reached')).toBeDefined();
  });

  it('closes through the controller and exports through it', async () => {
    const { host, controller } = await mount();
    await click(button(host, 'Export Markdown'));
    expect(controller.exportReview).toHaveBeenCalledWith('md', expect.stringContaining('# Design check'));
    await click(button(host, 'Export CSV'));
    expect(controller.exportReview).toHaveBeenCalledWith('csv', expect.stringContaining('Lens,Severity'));
    await click(button(host, 'Close'));
    expect(controller.toggleReview).toHaveBeenCalledWith(false);
  });

  it('compares with a file: summary, no Focus on removed items, a page choice, and stop', async () => {
    const old = [dev('w', 'Internet'), dev('r', 'Edge Router', { role: 'router' }), dev('gone', 'Old Switch'), link('1', 'w', 'r')];
    const baseline: Baseline = { name: 'old.drawio', pageNames: ['Main', 'DR'], cells: old, cellsOf: (p) => (p === 0 ? old : [dev('w', 'Internet')]) };
    const { host, select } = await mount({ baseline });
    await click(button(host, 'Compare with a file'));
    expect(host.textContent).toMatch(/Baseline: old\.drawio/);
    expect(host.querySelector('[role=status]')?.textContent).toMatch(/\d+ added, 1 removed/);
    // Removed items exist only in the baseline: no Focus for them, Focus for the added ones.
    const removed = Array.from(host.querySelectorAll('h4')).find((h) => h.textContent?.startsWith('Removed'))!.parentElement!;
    expect(removed.querySelector('button')).toBeNull();
    const added = Array.from(host.querySelectorAll('h4')).find((h) => h.textContent?.startsWith('Added'))!.parentElement!;
    await click(added.querySelector('button')!);
    expect(select).toHaveBeenCalledTimes(1);
    // Choosing the other page recomputes against its cells.
    const pick = host.querySelector('select')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(pick, '1');
      pick.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    expect(host.querySelector('[role=status]')?.textContent).toMatch(/\d+ added, 0 removed/);
    await click(button(host, 'Stop comparing'));
    expect(host.querySelector('[role=status]')).toBeNull();
  });

  it('does nothing when the file pick is cancelled', async () => {
    const { host } = await mount({ baseline: null });
    await click(button(host, 'Compare with a file'));
    expect(host.textContent).not.toMatch(/Baseline:/);
  });
});
