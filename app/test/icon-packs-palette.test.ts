import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { IconPalette } from '../src/ui/IconPalette';
import { memoryPackStore } from '../src/icons/packs/store';
import { ADAPTER_NOTES } from '../src/icons/packs/adapters';
import { packFromFileList } from '../src/icons/packs/importPack';
import type { EditorController } from '../src/state/editor';
import type { ImportedPack } from '../src/icons/packs/importPack';

// React resolves to its production build under vitest, so `act` is unavailable. Updates settle on their own; only the
// "not wrapped in act" complaints are silenced.
const consoleError = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
  if (/not wrapped in act/.test(String(args[0]))) return;
});

const ROOT = path.resolve(__dirname, '../../fixtures/interop/icon-packs');
(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const OK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>';
const packOf = (id: string, labels: string[]): ImportedPack => ({
  meta: { id, name: id, adapter: 'aws', origin: `${id}.zip`, kitDate: '07312026', count: labels.length, importedAt: 1 },
  icons: labels.map((label, k) => ({ id: `${id}--${k}`, label, category: 'Compute', pack: id, tags: [label.toLowerCase()], svg: OK_SVG })),
  warnings: [],
});

let root: Root | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  containerRoot = undefined;
});
beforeEach(() => {
  consoleError.mockClear();
});
let containerRoot: HTMLElement | undefined;

function render(store: ReturnType<typeof memoryPackStore>) {
  const controller = { addIcon: vi.fn() } as unknown as EditorController;
  containerRoot = document.body.appendChild(document.createElement('div'));
  const container = containerRoot;
  root = createRoot(container);
  root.render(createElement(IconPalette, { controller, packs: store }));
  const buttons = () => [...container.querySelectorAll('button')];
  const withText = (re: RegExp) => buttons().find((b) => re.test(b.textContent ?? ''));
  const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return { container, controller, buttons, withText, click };
}

/** jsdom has no timers to advance; let the scheduler run until the condition holds. */
async function until(predicate: () => boolean, what: string) {
  for (let i = 0; i < 100 && !predicate(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(predicate(), what).toBe(true);
}

/** The palette section is opened, so the pack UI is on screen. */
async function opened(store: ReturnType<typeof memoryPackStore>) {
  const view = render(store);
  await until(() => !!view.withText(/^Icons/), 'palette header appears');
  view.click(view.withText(/^Icons/)!);
  await until(() => !!view.withText(/Import pack/), 'import buttons appear');
  return view;
}

describe('IconPalette pack sections', () => {
  it('lists stored packs collapsed, without loading any artwork', async () => {
    const store = memoryPackStore();
    await store.save(packOf('my-kit', ['Thing one', 'Thing two']));
    const view = await opened(store);
    await until(() => view.container.textContent!.includes('my-kit'), 'pack listed');
    expect(view.container.textContent).toContain('2 icons');
    expect(store.reads).toBe(0);
    expect(view.container.textContent).not.toContain('Thing one');
  });

  it('loads a pack lazily on first expand and keeps it cached', async () => {
    const store = memoryPackStore();
    await store.save(packOf('my-kit', ['Thing one', 'Thing two']));
    const view = await opened(store);
    const header = view.withText(/my-kit/)!;
    view.click(header);
    await until(() => view.container.textContent!.includes('Thing one'), 'pack icons appear');
    expect(store.reads).toBe(1);
    expect(view.container.querySelectorAll('img').length).toBeGreaterThanOrEqual(2);

    view.click(header); // collapse
    await until(() => !view.container.textContent!.includes('Thing one'), 'pack icons hidden when collapsed');
    view.click(header); // expand again: served from the component, not the store
    await until(() => view.container.textContent!.includes('Thing one'), 'pack icons cached');
    expect(store.reads).toBe(1);
  });

  it('shows the pack terms note and kit date, and never styles the artwork', async () => {
    const store = memoryPackStore();
    await store.save(packOf('my-kit', ['Thing one']));
    const view = await opened(store);
    view.click(view.withText(/my-kit/)!);
    await until(() => view.container.textContent!.includes('Thing one'), 'pack icons appear');
    expect(view.container.textContent).toContain(ADAPTER_NOTES.aws);
    expect(view.container.textContent).toContain('07312026');
    const packImg = view.container.querySelector('img[alt="Thing one"]')!;
    expect([...packImg.attributes].map((a) => a.name)).not.toContain('style'); // no recolour or transform tricks
  });

  it('adds a pack icon through the controller on click', async () => {
    const store = memoryPackStore();
    await store.save(packOf('my-kit', ['Thing one']));
    const view = await opened(store);
    view.click(view.withText(/my-kit/)!);
    await until(() => !!view.withText(/Thing one/), 'pack icon button appears');
    view.click(view.withText(/Thing one/)!);
    expect(view.controller.addIcon).toHaveBeenCalledOnce();
    expect((view.controller.addIcon as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({ pack: 'my-kit', label: 'Thing one' });
  });

  it('removes a pack from the store and the palette', async () => {
    const store = memoryPackStore();
    await store.save(packOf('my-kit', ['Thing one']));
    const view = await opened(store);
    await until(() => !!view.buttons().find((b) => b.getAttribute('aria-label') === 'Remove pack my-kit'), 'remove button appears');
    view.click(view.buttons().find((b) => b.getAttribute('aria-label') === 'Remove pack my-kit')!);
    await until(() => !view.container.textContent!.includes('my-kit'), 'pack removed from palette');
    expect(await store.list()).toEqual([]);
  });

  it('imports a picked zip end to end', async () => {
    const store = memoryPackStore();
    const view = await opened(store);
    const tree: Record<string, Uint8Array> = {
      'Architecture-Service-Icons_01012099/Arch_Compute/64/Arch_Example-Compute_64.svg': new TextEncoder().encode(OK_SVG),
      'junk.txt': new TextEncoder().encode('x'),
    };
    const file = new File([zipSync(tree)], 'aws-kit.zip');
    const input = view.container.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new window.Event('change', { bubbles: true })); // jsdom's Event, not Node's
    await until(() => view.container.textContent!.includes('aws-kit'), 'new pack section appears');
    expect(view.container.textContent).toMatch(/Imported 1 icon/);
    expect(store.reads).toBe(0); // still collapsed: nothing loaded beyond the manifest
  });

  it('reports a refused import without touching the store', async () => {
    const store = memoryPackStore();
    const view = await opened(store);
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'broken.zip');
    const input = view.container.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new window.Event('change', { bubbles: true })); // jsdom's Event, not Node's
    await until(() => /Could not import the pack/.test(view.container.textContent!), 'failure notice appears');
    expect(await store.list()).toEqual([]);
  });
});

describe('folder input fallback', () => {
  function filesOf(dir: string): File[] {
    const out: File[] = [];
    const walk = (d: string, prefix: string) => {
      for (const name of readdirSync(d)) {
        const p = path.join(d, name);
        if (statSync(p).isDirectory()) walk(p, `${prefix}/${name}`);
        else out.push(Object.assign(new File([readFileSync(p)], name), { webkitRelativePath: `${prefix}/${name}` }));
      }
    };
    walk(path.join(ROOT, dir), dir);
    return out;
  }

  it('imports a webkitdirectory file list with the folder as the source name', async () => {
    const r = await packFromFileList(filesOf('cloudflare-like'));
    expect(r!.meta.origin).toBe('cloudflare-like');
    expect(r!.meta.adapter).toBe('cloudflare'); // the folder name matches the cloudflare terms adapter
    expect(r!.icons.map((i) => i.label).sort()).toEqual(['cf shield', 'cf worker']);
  });

  it('returns null for an empty selection', async () => {
    expect(await packFromFileList([])).toBeNull();
  });
});
