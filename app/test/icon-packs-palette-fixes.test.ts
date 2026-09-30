import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { zipSync } from 'fflate';
import type { EditorController } from '../src/state/editor';
import type { ImportedPack } from '../src/icons/packs/importPack';

// Counts how many stores the palette creates when it is not given one.
const created: Array<ReturnType<typeof import('../src/icons/packs/store').memoryPackStore>> = [];
vi.mock('../src/icons/packs/store', async (orig) => {
  const real = await orig<typeof import('../src/icons/packs/store')>();
  return {
    ...real,
    idbPackStore: () => {
      const s = real.memoryPackStore();
      created.push(s);
      return s;
    },
  };
});
import { IconPalette } from '../src/ui/IconPalette';
import { memoryPackStore } from '../src/icons/packs/store';

vi.spyOn(console, 'error').mockImplementation(() => {});
(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(__dirname, '../../fixtures/interop/icon-packs');
const OK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>';
const packOf = (id: string, labels: string[], importedAt = 1): ImportedPack => ({
  meta: { id, name: id, adapter: 'aws', origin: `${id}.zip`, kitDate: '07312026', count: labels.length, importedAt },
  icons: labels.map((label, k) => ({ id: `${id}--${k}`, label, category: 'Compute', pack: id, tags: [label.toLowerCase()], svg: OK_SVG })),
  warnings: [],
});

let root: Root | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  created.length = 0;
});

const controller = () => ({ addIcon: vi.fn() }) as unknown as EditorController;
function mount(packs?: ReturnType<typeof memoryPackStore>) {
  const container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  const c = controller();
  const draw = () => root!.render(createElement(IconPalette, packs ? { controller: c, packs } : { controller: c }));
  draw();
  const withText = (re: RegExp) => [...container.querySelectorAll('button')].find((b) => re.test(b.textContent ?? ''));
  const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return { container, draw, withText, click };
}
async function until(predicate: () => boolean, what: string) {
  for (let i = 0; i < 100 && !predicate(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(predicate(), what).toBe(true);
}
async function opened(view: ReturnType<typeof mount>) {
  await until(() => !!view.withText(/^Icons/), 'header');
  view.click(view.withText(/^Icons/)!);
  await until(() => !!view.withText(/Import pack/), 'import buttons');
}

describe('palette store identity', () => {
  it('creates the default store once across re-renders', async () => {
    const view = mount();
    await opened(view);
    for (let i = 0; i < 4; i++) {
      view.draw();
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(created.length).toBe(1);
  });

  it('does not restart a pending pack load when the palette re-renders', async () => {
    const view = mount();
    await until(() => created.length > 0, 'store created');
    const store = created[0]!;
    await store.save(packOf('slow-kit', ['Thing one']));
    await opened(view);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const realLoad = store.load.bind(store);
    const load = vi.fn(async (id: string) => {
      await gate;
      return realLoad(id);
    });
    store.load = load;
    await until(() => !!view.withText(/slow-kit/), 'pack listed');
    view.click(view.withText(/slow-kit/)!);
    await until(() => load.mock.calls.length === 1, 'load started');
    view.draw();
    view.draw();
    await new Promise((r) => setTimeout(r, 20));
    release();
    await until(() => view.container.textContent!.includes('Thing one'), 'icons appear after the original load resolves');
    expect(load).toHaveBeenCalledTimes(1);
    expect(created.length).toBe(1);
  });

  it('uses a supplied store instead of creating one', async () => {
    const view = mount(memoryPackStore());
    await opened(view);
    expect(created.length).toBe(0);
  });
});

describe('re-imported pack refreshes', () => {
  it('shows the new artwork after a pack with the same id is imported again', async () => {
    const store = memoryPackStore();
    const view = mount(store);
    await opened(view);
    const zipInput = view.container.querySelector('input[type=file]') as HTMLInputElement;
    const importZip = (icon: string) => {
      const tree = { [`Architecture-Service-Icons_01012099/Arch_Compute/64/Arch_${icon}_64.svg`]: new TextEncoder().encode(OK_SVG) };
      Object.defineProperty(zipInput, 'files', { value: [new File([zipSync(tree)], 'kit.zip')], configurable: true });
      zipInput.dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    importZip('Alpha-Thing');
    await until(() => !!view.withText(/^kit/), 'pack listed');
    view.click(view.withText(/^kit/)!);
    await until(() => view.container.textContent!.includes('Alpha'), 'old icon');
    await new Promise((r) => setTimeout(r, 5)); // importedAt is a millisecond clock
    importZip('Beta-Thing');
    // The refreshed section starts collapsed; expanding it must fetch the new artwork, not show the cached old one.
    await until(() => !view.container.textContent!.includes('Alpha'), 'stale section dropped');
    view.click(view.withText(/^kit/)!);
    await until(() => view.container.textContent!.includes('Beta'), 'new icon shown');
    expect(view.container.textContent).not.toContain('Alpha');
  });
});

describe('folder input with a live FileList (Chrome)', () => {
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

  it('imports the folder even though clearing input.value empties the live list', async () => {
    const store = memoryPackStore();
    const view = mount(store);
    await opened(view);
    const input = view.container.querySelectorAll('input[type=file]')[1] as HTMLInputElement;
    const live = filesOf('cloudflare-like');
    Object.defineProperty(input, 'files', { get: () => live, configurable: true });
    Object.defineProperty(input, 'value', {
      get: () => '',
      set: () => {
        live.length = 0; // Chrome: the FileList is live
      },
      configurable: true,
    });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
    await until(() => view.container.textContent!.includes('cloudflare-like'), 'folder pack imported');
    expect(view.container.textContent).toMatch(/Imported 2 icons/);
  });
});
