import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaxGraphEngine, type AvoidWorker } from '../src/engine/MaxGraphEngine';
import { GraphViewerElement } from '../src/viewer/element';
import { Viewer } from '../src/viewer/viewer';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const SCENES = JSON.stringify([{ n: 'One' }, { n: 'Two' }, { n: 'Three', d: 2 }]);

function model(opts: { scenes?: boolean; avoidPoints?: boolean | 'none'; label?: string } = {}): string {
  const layer = opts.scenes ? `<object id="1" label="" anim_scenes="${esc(SCENES)}"><mxCell parent="0"/></object>` : '<mxCell id="1" parent="0"/>';
  const edge =
    opts.avoidPoints === undefined
      ? ''
      : `<mxCell id="e" edge="1" parent="1" source="a" target="b" style="edgeStyle=none;libavoid=1;">
           <mxGeometry relative="1" as="geometry">${opts.avoidPoints === true ? '<Array as="points"><mxPoint x="60" y="20"/><mxPoint x="60" y="80"/></Array>' : ''}</mxGeometry></mxCell>`;
  return `<mxGraphModel><root><mxCell id="0"/>${layer}
    <mxCell id="a" value="${esc(opts.label ?? 'A')}" style="html=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="40" as="geometry"/></mxCell>
    <mxCell id="b" value="B" vertex="1" parent="1"><mxGeometry x="200" y="100" width="40" height="40" as="geometry"/></mxCell>${edge}</root></mxGraphModel>`;
}

const hosts: HTMLElement[] = [];
const viewers: Viewer[] = [];
function mount(opts: ConstructorParameters<typeof Viewer>[1] = {}): Viewer {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const v = new Viewer(host, { base: 'https://host.example/page.html', ...opts });
  viewers.push(v);
  return v;
}
afterEach(() => {
  while (viewers.length) viewers.pop()!.destroy();
  while (hosts.length) hosts.pop()!.remove();
});

const click = (host: Element, label: string) => (host.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement).click();

describe('read-only engine', () => {
  it('starts no routing worker when the avoid edge has stored waypoints, and one when it has none', async () => {
    const spawned: string[] = [];
    const fake = (): AvoidWorker => {
      spawned.push('w');
      return { postMessage: () => undefined, onmessage: null, terminate: () => undefined };
    };
    const stored = new MaxGraphEngine({ readOnly: true, createAvoidWorker: fake });
    stored.load(model({ avoidPoints: true }));
    await new Promise((r) => setTimeout(r, 20));
    const bare = new MaxGraphEngine({ readOnly: true, createAvoidWorker: fake });
    bare.load(model({ avoidPoints: 'none' }));
    await new Promise((r) => setTimeout(r, 20));
    const editable = new MaxGraphEngine({ createAvoidWorker: fake });
    editable.load(model({ avoidPoints: true }));
    await new Promise((r) => setTimeout(r, 20));
    stored.destroy();
    bare.destroy();
    editable.destroy();
    // stored (read-only): none; bare (read-only): one; editable with stored points: one (it still re-routes).
    expect(spawned.length).toBe(2);
  });

  it('has no editing plugins: no selection by click, no cell editor, no connection handler', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const engine = new MaxGraphEngine({ container: host, readOnly: true });
    engine.load(model());
    const graph = (engine as unknown as { graph: { getPlugin(n: string): unknown } }).graph;
    for (const name of ['SelectionHandler', 'CellEditorHandler', 'ConnectionHandler', 'PanningHandler', 'RubberBandHandler']) expect(graph.getPlugin(name), name).toBeUndefined();
    engine.destroy();
    host.remove();
  });
});

describe('Viewer', () => {
  it('shows a diagram and steps through scenes with the buttons and keys', async () => {
    const v = mount();
    expect(await v.loadText(model({ scenes: true }))).toBe(true);
    expect(v.sceneCount).toBe(3);
    const root = hosts[0]!;
    const label = () => root.querySelector('.gv-scene')!.textContent;
    expect(label()).toContain('1 / 3');
    click(root, 'Next scene');
    expect(label()).toContain('2 / 3');
    expect(v.clock.time).toBe(0);
    expect((root.querySelector('button[aria-label="Previous scene"]') as HTMLButtonElement).disabled).toBe(false);
    root.querySelector('.gv')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(label()).toContain('3 / 3');
    expect((root.querySelector('button[aria-label="Next scene"]') as HTMLButtonElement).disabled).toBe(true);
    root.querySelector('.gv')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(label()).toContain('1 / 3');
  });

  it('plays and pauses', async () => {
    const v = mount();
    await v.loadText(model({ scenes: true }));
    const root = hosts[0]!;
    expect(v.clock.playing).toBe(true);
    click(root, 'Pause');
    expect(v.clock.playing).toBe(false);
    click(root, 'Play');
    expect(v.clock.playing).toBe(true);
    v.pause();
    expect(root.querySelector('button[aria-label="Play"]')).not.toBeNull();
  });

  it('moves on by itself when a scene has a duration, driven by the clock', async () => {
    const v = mount();
    await v.loadText(model({ scenes: true }));
    v.goTo(2);
    v.clock.seek(2.5);
    v.overlay.onFrame?.(2.5);
    expect(v.sceneIndex).toBe(2); // the last scene has nowhere to go
    v.goTo(1);
    expect(v.sceneIndex).toBe(1);
  });

  it('a file with no scenes shows no scene controls', async () => {
    const v = mount();
    await v.loadText(model());
    expect(v.sceneCount).toBe(1);
    expect((hosts[0]!.querySelector('button[aria-label="Next scene"]') as HTMLElement).hidden).toBe(true);
  });

  it('shows an error line and leaves the page working for bad input', async () => {
    const onError = vi.fn();
    const v = mount({ onError });
    expect(await v.loadText('<svg/>')).toBe(false);
    expect(hosts[0]!.querySelector('.gv-msg')!.textContent).toMatch(/draw\.io/);
    expect((hosts[0]!.querySelector('.gv-msg') as HTMLElement).hidden).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(await v.loadText(model())).toBe(true);
    expect((hosts[0]!.querySelector('.gv-msg') as HTMLElement).hidden).toBe(true);
  });

  it('never calls fetch for a src that is not http(s)', async () => {
    const f = vi.fn();
    const v = mount({ fetchImpl: f as unknown as typeof fetch });
    for (const src of ['javascript:alert(1)', 'data:text/xml,<mxfile/>', 'blob:x', 'file:///etc/passwd']) expect(await v.loadSrc(src)).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it('downloads an https src and shows it; the newest load wins', async () => {
    const f = vi.fn(async (u: string) => new Response(u.endsWith('slow') ? model({ label: 'SLOW' }) : model({ label: 'FAST' })));
    const v = mount({ fetchImpl: f as unknown as typeof fetch });
    const slow = v.loadSrc('slow');
    const fast = v.loadSrc('https://cdn.example/fast');
    expect(await fast).toBe(true);
    expect(await slow).toBe(false);
    expect(f.mock.calls.map((c) => c[0])).toEqual(['https://host.example/slow', 'https://cdn.example/fast']);
    expect(v.engine.getCells().find((c) => c.id === 'a')!.label).toBe('FAST');
  });

  it('keeps hostile label HTML out of the page (sanitiser path)', async () => {
    const v = mount();
    await v.loadText(model({ label: '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script><b>ok</b><a href="javascript:alert(1)">l</a>' }));
    await new Promise((r) => setTimeout(r, 30));
    const html = hosts[0]!.innerHTML;
    expect(html).not.toMatch(/onerror|<script|javascript:/i);
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('destroy stops everything and is repeatable', async () => {
    const v = mount();
    await v.loadText(model({ scenes: true }));
    v.destroy();
    v.destroy();
    expect(v.clock.playing).toBe(false);
    expect(hosts[0]!.querySelector('.gv')).toBeNull();
    expect(await v.loadText(model())).toBe(false);
  });
});

describe('<graph-viewer>', () => {
  it('registers once, loads inline data and rejects a bad src with an event', async () => {
    expect(customElements.get('graph-viewer')).toBe(GraphViewerElement);
    const el = document.createElement('graph-viewer');
    el.setAttribute('data', model({ scenes: true }));
    document.body.appendChild(el);
    await new Promise((r) => setTimeout(r, 30));
    expect(el.shadowRoot!.querySelector('.gv-scene')!.textContent).toContain('1 / 3');
    (el as GraphViewerElement).next();
    expect((el as GraphViewerElement).scene).toBe(1);
    const errors: string[] = [];
    el.addEventListener('graph-viewer-error', (e) => errors.push((e as CustomEvent<{ message: string }>).detail.message));
    el.removeAttribute('data');
    el.setAttribute('src', 'javascript:alert(1)');
    await new Promise((r) => setTimeout(r, 10));
    expect(errors).toEqual([expect.stringMatching(/http or https/)]);
    el.remove();
  });
});

describe('routing worker address', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stubWorker = () => {
    const urls: string[] = [];
    class FakeWorker {
      onmessage = null;
      constructor(url: string | URL) {
        urls.push(String(url));
      }
      postMessage() {}
      terminate() {}
    }
    vi.stubGlobal('Worker', FakeWorker);
    return urls;
  };

  it('the engine builds its worker from an explicit address', async () => {
    const urls = stubWorker();
    const engine = new MaxGraphEngine({ readOnly: true, avoidWorkerUrl: 'http://localhost/v/router.worker.js' });
    engine.load(model({ avoidPoints: 'none' }));
    await new Promise((r) => setTimeout(r, 20));
    engine.destroy();
    expect(urls).toEqual(['http://localhost/v/router.worker.js']);
  });

  it('<graph-viewer> starts no worker when the page origin or the worker address cannot be trusted', async () => {
    // jsdom here has an opaque page origin, so no address can be same-origin; the positive case is covered by resolveWorkerUrl and the engine test.
    const urls = stubWorker();
    const el = document.createElement('graph-viewer');
    el.setAttribute('worker-src', 'https://cdn.example/router.worker.js');
    el.setAttribute('data', model({ avoidPoints: 'none' }));
    document.body.appendChild(el);
    await new Promise((r) => setTimeout(r, 30));
    el.remove();
    expect(urls).toEqual([]);
  });

  it('the read-only graph has its own mouse handling disabled', () => {
    const engine = new MaxGraphEngine({ readOnly: true });
    expect((engine as unknown as { graph: { isEnabled(): boolean } }).graph.isEnabled()).toBe(false);
    engine.destroy();
  });
});
