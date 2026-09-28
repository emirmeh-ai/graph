/**
 * Reads a .drawio file into pages of plain mxGraphModel XML. Browser-safe: uses DOMParser and
 * DecompressionStream, no Node APIs. Cell-level import is left to the engine (maxGraph's
 * ModelXmlSerializer); this layer only unwraps the file container and compressed pages.
 */

export interface DrawioPage {
  id?: string;
  name?: string;
  /** Uncompressed `<mxGraphModel>` XML. */
  modelXml: string;
  /** Attributes on `<mxGraphModel>` (grid, page size, background, ...), kept so a save can put them back. */
  modelAttrs: Record<string, string>;
}

export interface DrawioFile {
  /** Attributes on `<mxfile>` (host, version, ...). Empty for a bare `<mxGraphModel>` file. */
  fileAttrs: Record<string, string>;
  pages: DrawioPage[];
}

const attrsOf = (el: Element): Record<string, string> =>
  Object.fromEntries([...el.attributes].map((a) => [a.name, a.value]));

/** draw.io stores compressed pages as base64(deflateRaw(encodeURIComponent(xml))). */
async function inflateRaw(bytes: Uint8Array): Promise<string> {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return new TextDecoder().decode(out);
}

async function decodeCompressed(payload: string): Promise<string> {
  const bin = atob(payload.replace(/\s+/g, ''));
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return decodeURIComponent(await inflateRaw(bytes));
}

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err) throw new Error(`Not valid XML: ${err.textContent?.trim().split('\n')[0] ?? 'parse error'}`);
  return doc;
}

const modelPage = (model: Element, id?: string, name?: string): DrawioPage => ({
  id,
  name,
  modelXml: new XMLSerializer().serializeToString(model),
  modelAttrs: attrsOf(model),
});

export async function parseDrawioFile(text: string): Promise<DrawioFile> {
  const root = parseXml(text).documentElement;
  if (root.tagName === 'mxGraphModel') return { fileAttrs: {}, pages: [modelPage(root)] };
  if (root.tagName !== 'mxfile') throw new Error(`Not a draw.io file (root element <${root.tagName}>)`);

  const pages: DrawioPage[] = [];
  for (const d of [...root.children].filter((c) => c.tagName === 'diagram')) {
    const id = d.getAttribute('id') ?? undefined;
    const name = d.getAttribute('name') ?? undefined;
    const inline = [...d.children].find((c) => c.tagName === 'mxGraphModel');
    if (inline) {
      pages.push(modelPage(inline, id, name));
      continue;
    }
    const payload = d.textContent?.trim();
    if (!payload) throw new Error(`Page "${name ?? id ?? pages.length + 1}" has no content`);
    const inner = parseXml(await decodeCompressed(payload)).documentElement;
    pages.push(modelPage(inner, id, name));
  }
  if (!pages.length) throw new Error('draw.io file has no pages');
  return { fileAttrs: attrsOf(root), pages };
}
