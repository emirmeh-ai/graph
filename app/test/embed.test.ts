import { afterEach, describe, expect, it } from 'vitest';
import { MAX_INLINE_CHARS } from '../src/viewer/input';
import { PORTABLE_MAX_BYTES, buildPortableHtml, checkViewerScript, embedSnippet, viewerBase } from '../src/io/embed';
import { loadViewerScript } from '../src/io/viewerScript';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { fakeFiles, memoryAutosave } from './helpers';

const BASE = 'https://host.test/app/viewer/';
const SCRIPT = "(function(){customElements.define('graph-viewer',class extends HTMLElement{});})();";
const TEXT = '<mxfile><diagram name="a &amp; b"><mxGraphModel title="x" x=\'"\'/></diagram></mxfile>';

describe('viewerBase', () => {
  it('is the viewer folder beside the editor page', () => {
    expect(viewerBase('https://host.test/app/index.html')).toBe(BASE);
    expect(viewerBase('https://host.test/app/')).toBe(BASE);
    expect(viewerBase('https://host.test/')).toBe('https://host.test/viewer/');
  });
});

describe('embedSnippet', () => {
  it('web component: script tag and an escaped data attribute that parses back to the text', () => {
    const code = embedSnippet('element', { base: BASE, text: TEXT, page: 0 });
    const doc = new DOMParser().parseFromString(code, 'text/html');
    expect(doc.querySelector('script')?.getAttribute('src')).toBe(`${BASE}graph-viewer.js`);
    const el = doc.querySelector('graph-viewer')!;
    expect(el.getAttribute('data')).toBe(TEXT);
    expect(el.hasAttribute('page')).toBe(false);
  });

  it('carries a page number only when it is not the first', () => {
    expect(embedSnippet('element', { base: BASE, text: TEXT, page: 2 })).toContain(' page="2"');
  });

  it('refuses a diagram over the inline cap, and names the iframe route', () => {
    expect(() => embedSnippet('element', { base: BASE, text: 'x'.repeat(MAX_INLINE_CHARS + 1), page: 0 })).toThrow(/iframe/);
    expect(embedSnippet('element', { base: BASE, text: 'x'.repeat(MAX_INLINE_CHARS), page: 0 })).toContain('<graph-viewer');
  });

  it('iframe: points at viewer.html with a placeholder src, whatever the diagram size', () => {
    const code = embedSnippet('iframe', { base: BASE, text: 'x'.repeat(MAX_INLINE_CHARS + 1), page: 0 });
    const frame = new DOMParser().parseFromString(code, 'text/html').querySelector('iframe')!;
    const url = new URL(frame.getAttribute('src')!);
    expect(url.origin + url.pathname).toBe(`${BASE}viewer.html`);
    expect(url.searchParams.get('src')).toBe('https://YOUR-SERVER/diagram.drawio');
  });

  it('a hostile base cannot break out of the attribute', () => {
    const code = embedSnippet('element', { base: "https://h.test/'><img src=x onerror=alert(1)>/", text: TEXT, page: 0 });
    const doc = new DOMParser().parseFromString(code, 'text/html');
    expect(doc.querySelector('img')).toBeNull();
  });
});

describe('checkViewerScript', () => {
  it('accepts the viewer script, whatever quotes the build uses', () => {
    expect(checkViewerScript(SCRIPT)).toBe(SCRIPT);
    const built = 'customElements.get(`graph-viewer`)||customElements.define(`graph-viewer`,class{})';
    expect(checkViewerScript(built)).toBe(built);
  });
  it('rejects the single-page fallback HTML a host serves for a missing file', () => {
    expect(() => checkViewerScript('<!doctype html><html><body>graph-viewer</body></html>')).toThrow(/not found/);
  });
  it('rejects other scripts and oversize text', () => {
    expect(() => checkViewerScript('console.log(1)')).toThrow(/not found/);
    expect(() => checkViewerScript(SCRIPT + ' '.repeat(2 * 1024 * 1024))).toThrow(/larger/);
  });
});

describe('buildPortableHtml', () => {
  const build = async (over: Partial<Parameters<typeof buildPortableHtml>[0]> = {}) => buildPortableHtml({ title: 'My <diagram>', text: TEXT, page: 0, viewerScript: SCRIPT, ...over });

  it('is one page with the diagram and the script inside, and no external reference', async () => {
    const html = await build();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(doc.title).toBe('My <diagram>');
    expect(doc.querySelector('graph-viewer')!.getAttribute('data')).toBe(TEXT);
    expect(doc.querySelector('script')!.textContent).toBe(SCRIPT);
    expect(doc.querySelector('script[src], link[href], iframe, img')).toBeNull();
  });

  it('keeps a script that contains </script> or <!-- from ending the tag early', async () => {
    const evil = "var a='</script><img src=x onerror=1>'; var b='<!--';";
    const doc = new DOMParser().parseFromString(await build({ viewerScript: evil }), 'text/html');
    expect(doc.querySelectorAll('script')).toHaveLength(1);
    expect(doc.querySelector('img')).toBeNull();
    // The inserted backslashes mean the same thing inside a JS string.
    expect(doc.querySelector('script')!.textContent).toBe(String.raw`var a='<\/script><img src=x onerror=1>'; var b='<\x21--';`);
    expect(() => new Function(doc.querySelector('script')!.textContent!)).not.toThrow();
  });

  it('carries a policy that pins the one inline script by hash and forbids all fetching', async () => {
    const doc = new DOMParser().parseFromString(await build(), 'text/html');
    const csp = doc.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content')!;
    const body = doc.querySelector('script')!.textContent!;
    const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))).toString('base64');
    expect(csp).toContain(`script-src 'sha256-${hash}'`);
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("default-src 'none'");
    expect(doc.head.firstElementChild?.nextElementSibling?.tagName).toBeDefined();
    expect(doc.head.innerHTML.indexOf('Content-Security-Policy')).toBeLessThan(doc.head.innerHTML.indexOf('<title>'));
  });

  it('refuses a diagram over the inline cap and a page over the size limit', async () => {
    await expect(build({ text: 'x'.repeat(MAX_INLINE_CHARS + 1) })).rejects.toThrow(/larger/);
    await expect(build({ viewerScript: 'x'.repeat(PORTABLE_MAX_BYTES) })).rejects.toThrow(/limit/);
  });
});

describe('loadViewerScript', () => {
  const ok = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;

  it('reads viewer/graph-viewer.js beside the editor, without credentials', async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const f = (async (url: string, init?: RequestInit) => (seen.push({ url, init }), new Response(SCRIPT))) as unknown as typeof fetch;
    expect(await loadViewerScript('https://host.test/app/index.html', f)).toBe(SCRIPT);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('https://host.test/app/viewer/graph-viewer.js');
    expect(seen[0]!.init?.credentials).toBe('omit');
  });

  it('reports a failed request with its status', async () => {
    await expect(loadViewerScript('https://host.test/', ok('', 404))).rejects.toThrow(/404/);
  });
});

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

describe('exportPortableHtml in the controller', () => {
  const setup = () => {
    engine = new MaxGraphEngine();
    const files = fakeFiles();
    const controller = new EditorController(engine, files, memoryAutosave(), createEditorStore('light'), 1000);
    return { controller, files, state: () => controller.store.getState() };
  };

  it('downloads a .html named after the document, holding the diagram', async () => {
    const { controller, files } = setup();
    engine.addShape('rectangle', { x: 0, y: 0 });
    expect(await controller.exportPortableHtml(async () => SCRIPT)).toBe(true);
    expect(files.downloads).toHaveLength(1);
    const d = files.downloads[0]!;
    expect(d.name).toMatch(/\.html$/);
    expect(d.type).toBe('text/html');
    const doc = new DOMParser().parseFromString(d.data as string, 'text/html');
    expect(doc.querySelector('graph-viewer')!.getAttribute('data')).toContain('<mxCell');
  });

  it('says so when the diagram is empty or the viewer is missing, and downloads nothing', async () => {
    const { controller, files, state } = setup();
    expect(await controller.exportPortableHtml(async () => SCRIPT)).toBe(false);
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(state().notice!.text).toMatch(/empty/);
    engine.addShape('rectangle', { x: 0, y: 0 });
    await controller.exportPortableHtml(async () => '<!doctype html>');
    expect(state().notice!.text).toMatch(/viewer build was not found/);
    await controller.exportPortableHtml(async () => {
      throw new Error('offline');
    });
    expect(state().notice!.text).toMatch(/offline/);
    expect(files.downloads).toHaveLength(0);
  });
});
