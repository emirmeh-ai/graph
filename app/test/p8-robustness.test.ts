import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore, isQuotaError } from '../src/state/editor';
import { MAX_IMPORT_BYTES, browserFiles, sizeRefusal } from '../src/io/files';
import { CrashBoundary } from '../src/ui/CrashBoundary';
import { fakeFiles, memoryAutosave } from './helpers';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const engines: MaxGraphEngine[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
});

/** One browser tab: its own engine and controller, sharing `autosave` (IndexedDB is shared between tabs) with other tabs. */
function tab(autosave: ReturnType<typeof memoryAutosave>, files = fakeFiles()) {
  const engine = new MaxGraphEngine();
  engines.push(engine);
  const controller = new EditorController(engine, files, autosave, createEditorStore('light'), 1000);
  return { engine, controller, files, state: () => controller.store.getState() };
}

describe('autosave and another tab', () => {
  it('a tab that finds a newer copy from another tab pauses instead of overwriting it, and keeps its own copy', async () => {
    const autosave = memoryAutosave();
    const a = tab(autosave);
    const b = tab(autosave);
    a.engine.addShape('rectangle', { x: 0, y: 0 });
    await a.controller.flushAutosave();
    const theirs = autosave.record!;
    expect(theirs.tab).toBeDefined();
    b.engine.addShape('ellipse', { x: 0, y: 0 });
    await b.controller.flushAutosave();
    expect(b.state().autosavePaused).toBe(true);
    expect(autosave.record).toBe(theirs); // not overwritten
    expect(b.state().notice).toMatchObject({ kind: 'error' });
    expect(b.state().notice!.text).toMatch(/another tab/);
    expect(autosave.recovery.map((r) => r.reason).join()).toMatch(/Autosave paused/);
    // Further edits in the paused tab write nothing.
    b.engine.addShape('diamond', { x: 50, y: 0 });
    await b.controller.flushAutosave();
    expect(autosave.record).toBe(theirs);
  });

  it('resuming takes over: this tab writes again, and the other tab then pauses in its turn', async () => {
    const autosave = memoryAutosave();
    const a = tab(autosave);
    const b = tab(autosave);
    a.engine.addShape('rectangle', { x: 0, y: 0 });
    await a.controller.flushAutosave();
    b.engine.addShape('ellipse', { x: 0, y: 0 });
    await b.controller.flushAutosave();
    expect(b.state().autosavePaused).toBe(true);
    await b.controller.resumeAutosave();
    expect(b.state().autosavePaused).toBe(false);
    expect(autosave.record!.text).toContain('ellipse');
    a.engine.addShape('diamond', { x: 80, y: 0 });
    await a.controller.flushAutosave();
    expect(a.state().autosavePaused).toBe(true);
  });

  it('a reload of the same tab, which restores the saved copy first, does not pause', async () => {
    const autosave = memoryAutosave();
    const a = tab(autosave);
    a.engine.addShape('rectangle', { x: 0, y: 0 });
    await a.controller.flushAutosave();
    const b = tab(autosave); // the tab after a reload: a new id
    await b.controller.restore();
    b.engine.addShape('ellipse', { x: 0, y: 0 });
    await b.controller.flushAutosave();
    expect(b.state().autosavePaused).toBe(false);
    expect(autosave.record!.text).toContain('ellipse');
  });

  it('uses the cheap stamp when the storage has one, and the tab that wrote last is never paused by itself', async () => {
    const autosave = memoryAutosave();
    const stamp = vi.fn(async () => (autosave.record ? { tab: autosave.record.tab, savedAt: autosave.record.savedAt } : undefined));
    (autosave as unknown as { readStamp: typeof stamp }).readStamp = stamp;
    const readFull = vi.spyOn(autosave, 'read');
    const a = tab(autosave);
    for (let i = 0; i < 3; i++) {
      a.engine.addShape('rectangle', { x: i * 60, y: 0 });
      await a.controller.flushAutosave();
    }
    expect(a.state().autosavePaused).toBe(false);
    expect(stamp).toHaveBeenCalledTimes(3);
    expect(readFull).not.toHaveBeenCalled();
    expect(autosave.writes).toBe(3);
  });
});

describe('storage full', () => {
  it('names a full storage and says what to do, once', async () => {
    const autosave = memoryAutosave();
    autosave.write = async () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
    const a = tab(autosave);
    a.engine.addShape('rectangle', { x: 0, y: 0 });
    await a.controller.flushAutosave();
    expect(a.state().notice!.text).toMatch(/storage for the site is full/);
    expect(a.state().notice!.text).toMatch(/File > Save/);
    a.controller.dismissNotice();
    a.engine.addShape('rectangle', { x: 80, y: 0 });
    await a.controller.flushAutosave();
    expect(a.state().notice).toBeNull(); // not repeated on every failed write
  });

  it('recognises the quota error by its name or message in the browsers', () => {
    expect(isQuotaError(new DOMException('x', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaError(new Error('QuotaExceededError: over quota'))).toBe(true);
    expect(isQuotaError(new Error('disk on fire'))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
  });

  it('warns once when the browser says the storage is almost full, but not while there is room', async () => {
    const a = tab(memoryAutosave());
    a.controller.storageEstimate = async () => ({ usage: 50, quota: 100 });
    a.engine.addShape('rectangle', { x: 0, y: 0 });
    await a.controller.flushAutosave();
    await Promise.resolve();
    expect(a.state().notice).toBeNull();

    const b = tab(memoryAutosave());
    b.controller.storageEstimate = async () => ({ usage: 95, quota: 100 });
    b.engine.addShape('rectangle', { x: 0, y: 0 });
    await b.controller.flushAutosave();
    await new Promise((r) => setTimeout(r, 0));
    expect(b.state().notice!.text).toMatch(/95% full/);
    expect(b.state().notice!.text).toMatch(/File > Save/);
  });

  it('an estimate that fails or is missing changes nothing', async () => {
    const a = tab(memoryAutosave());
    a.controller.storageEstimate = async () => {
      throw new Error('no');
    };
    a.engine.addShape('rectangle', { x: 0, y: 0 });
    await a.controller.flushAutosave();
    await new Promise((r) => setTimeout(r, 0));
    expect(a.state().notice).toBeNull();
  });
});

describe('replacing the open diagram keeps a copy', () => {
  const LUCID = 'Id,Name,Page ID,Line Source,Line Destination,Text Area 1\ns1,Process,p,,,Hello\n';

  it('an import, an opened file and a new diagram each put unsaved work in the recovery list first', async () => {
    const autosave = memoryAutosave();
    const files = fakeFiles();
    const a = tab(autosave, files);
    a.engine.addShape('rectangle', { x: 0, y: 0 });
    expect(a.state().dirty).toBe(true);
    await a.controller.importText('lucid', LUCID);
    expect(autosave.recovery.map((r) => r.reason)).toEqual(['Replaced by an import']);

    a.engine.addShape('ellipse', { x: 0, y: 0 });
    files.next = { name: 'other.drawio', text: '<mxfile><diagram name="P"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>' };
    await a.controller.open();
    expect(autosave.recovery[0]!.reason).toBe('Replaced by an opened file');

    a.engine.addShape('diamond', { x: 0, y: 0 });
    a.controller.newFile();
    await new Promise((r) => setTimeout(r, 0));
    expect(autosave.recovery[0]!.reason).toBe('Replaced by a new diagram');
    expect(autosave.recovery).toHaveLength(3);
  });

  it('a clean diagram leaves nothing behind, and a file that cannot be read replaces nothing and keeps nothing', async () => {
    const autosave = memoryAutosave();
    const files = fakeFiles();
    const a = tab(autosave, files);
    await a.controller.importText('lucid', LUCID);
    expect(autosave.recovery).toHaveLength(0);
    a.engine.addShape('rectangle', { x: 0, y: 0 });
    files.next = { name: 'bad.drawio', text: 'this is not a diagram' };
    await a.controller.open();
    expect(a.state().notice).toMatchObject({ kind: 'error' });
    expect(autosave.recovery).toHaveLength(0);
    expect(a.engine.getCells().length).toBeGreaterThan(0);
  });

  it('if the copy cannot be kept, an import replaces nothing', async () => {
    const autosave = memoryAutosave();
    autosave.pushRecovery = async () => {
      throw new Error('storage broke');
    };
    const a = tab(autosave);
    a.engine.addShape('rectangle', { x: 0, y: 0 });
    const before = a.engine.serialize();
    await a.controller.importText('lucid', LUCID);
    expect(a.state().notice!.text).toMatch(/could not be kept first/);
    expect(a.engine.serialize()).toBe(before);
  });
});

describe('the 25 MB file limit', () => {
  const big = () => {
    const read = vi.fn(async () => 'x');
    const file = { name: 'huge.drawio', size: MAX_IMPORT_BYTES + 1_500_000, text: read, arrayBuffer: async () => new ArrayBuffer(0) } as unknown as File;
    return { file, read };
  };

  it('is 25 MB, and says the real size and the limit', () => {
    expect(MAX_IMPORT_BYTES).toBe(25 * 1024 * 1024);
    expect(sizeRefusal(30 * 1024 * 1024)).toBe('the file is 30.0 MB, and 25 MB is the most Graph opens');
  });

  it('opening a file refuses it before reading it, on the picker path and the input path', async () => {
    const { file, read } = big();
    (window as unknown as Record<string, unknown>).showOpenFilePicker = async () => [{ name: 'huge.drawio', getFile: async () => file }];
    await expect(browserFiles.open()).rejects.toThrow(/26\.4 MB, and 25 MB is the most/);
    expect(read).not.toHaveBeenCalled();
    delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      Object.defineProperty(this, 'files', { value: [file] });
      void (this.onchange as (() => void) | null)?.();
    });
    await expect(browserFiles.open()).rejects.toThrow(/25 MB is the most/);
    expect(read).not.toHaveBeenCalled();
  });

  it('the controller shows the refusal as a notice and changes nothing', async () => {
    const files = fakeFiles();
    const a = tab(memoryAutosave(), files);
    files.open = async () => {
      throw new Error(sizeRefusal(40 * 1024 * 1024));
    };
    await a.controller.open();
    expect(a.state().notice!.text).toBe('Could not open file: the file is 40.0 MB, and 25 MB is the most Graph opens');
  });
});

describe('CrashBoundary', () => {
  let root: Root | undefined;
  afterEach(async () => {
    const r = root;
    root = undefined;
    if (r) await act(async () => r.unmount());
    document.body.innerHTML = '';
  });

  function Boom(): never {
    throw new Error('render failed on purpose');
  }

  async function mount(props: Partial<ConstructorParameters<typeof CrashBoundary>[0]> = {}, child = createElement(Boom)) {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const r = root;
    await act(async () => void r.render(createElement(CrashBoundary, props as never, child)));
    return host;
  }
  const button = (host: HTMLElement, text: RegExp) => [...host.querySelectorAll('button')].find((b) => text.test(b.textContent ?? ''))!;

  it('shows what happened instead of a blank page, with the error text, and passes children through when nothing fails', async () => {
    const host = await mount();
    expect(host.querySelector('[role=alert]')).not.toBeNull();
    expect(host.querySelector('h1')!.textContent).toBe('Something went wrong');
    expect(host.querySelector('[data-testid=crash-details]')!.textContent).toContain('render failed on purpose');
    expect(host.textContent).toContain('nothing was sent anywhere');
    await act(async () => root!.unmount());
    root = undefined;
    document.body.innerHTML = '';
    const ok = await mount({}, createElement('p', { id: 'fine' }, 'all good') as never);
    expect(ok.querySelector('#fine')!.textContent).toBe('all good');
  });

  it('Reload reloads, and Download hands over the autosaved diagram as a file', async () => {
    const reload = vi.fn();
    const download = vi.fn();
    const host = await mount({ reload, download, readAutosave: async () => ({ name: 'My net.drawio', text: '<mxfile/>' }) });
    await act(async () => button(host, /^Reload/).click());
    expect(reload).toHaveBeenCalledTimes(1);
    await act(async () => button(host, /Download autosaved/).click());
    expect(download).toHaveBeenCalledWith('<mxfile/>', 'My net-recovered.drawio');
    expect(host.querySelector('[role=status]')!.textContent).toContain('My net-recovered.drawio');
  });

  it('says so when there is no autosaved copy or it cannot be read', async () => {
    const none = await mount({ readAutosave: async () => undefined, download: vi.fn() });
    await act(async () => button(none, /Download autosaved/).click());
    expect(none.querySelector('[role=status]')!.textContent).toMatch(/no autosaved copy/);
    await act(async () => root!.unmount());
    root = undefined;
    document.body.innerHTML = '';
    const broken = await mount({
      readAutosave: async () => {
        throw new Error('idb gone');
      },
    });
    await act(async () => button(broken, /Download autosaved/).click());
    expect(broken.querySelector('[role=status]')!.textContent).toMatch(/idb gone/);
  });
});
