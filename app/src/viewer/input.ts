/**
 * Everything the embed viewer accepts from outside (an attribute, a query string, a message, a fetched file) is checked here
 * before it reaches the engine. The viewer is read-only, but a diagram is still untrusted: sizes are capped, URLs are limited to
 * http(s), and the model goes through the same structural validation as an import.
 */
import { validateModelXml } from '../io/validateModel';

/** Largest file the viewer downloads or accepts through a message, in bytes (or UTF-16 units for text). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Largest inline `data` attribute. Attributes live in the host page's HTML, so this is much smaller than a file. */
export const MAX_INLINE_CHARS = 1024 * 1024;
/** Largest page after decompression; a deflate stream can expand a thousand-fold. */
export const MAX_INFLATED_BYTES = 20 * 1024 * 1024;
export const MAX_URL_LENGTH = 2048;
export const MAX_CELLS = 50_000;
export const FETCH_TIMEOUT_MS = 15_000;

export class ViewerInputError extends Error {}

const fail = (msg: string): never => {
  throw new ViewerInputError(msg);
};

/**
 * The absolute URL for a `src`, or throws. Only http and https pass (so no javascript:, data:, blob:, file: ...), relative
 * references are resolved against `base`, which must itself be http(s), and credentials in the URL are refused.
 */
export function resolveSrc(raw: unknown, base: string): string {
  if (typeof raw !== 'string') return fail('src must be a string');
  const text = raw.trim();
  if (!text) return fail('src is empty');
  if (text.length > MAX_URL_LENGTH) return fail(`src is longer than ${MAX_URL_LENGTH} characters`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(text)) return fail('src has control characters');
  let url: URL;
  try {
    url = new URL(text, base);
  } catch {
    return fail('src is not a valid URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return fail('src must be an http or https URL');
  if (url.username || url.password) return fail('src must not carry credentials');
  return url.href;
}

/**
 * The URL of the routing worker for `<graph-viewer>`, or null when it cannot be used. A module worker must come from the page's own
 * origin, so anything else (a script served from a CDN) is refused here instead of failing inside the Worker constructor.
 * `attr` is the `worker-src` attribute; without it the worker is looked for beside the script (`assets/router.worker.js`).
 */
export function resolveWorkerUrl(attr: string | null, scriptUrl: string, baseUrl: string, origin: string): string | null {
  try {
    const page = new URL(origin);
    const url = attr !== null && attr.trim() ? new URL(attr.trim(), baseUrl) : scriptUrl ? new URL('assets/router.worker.js', scriptUrl) : null;
    if (!url || url.protocol !== page.protocol || url.origin !== page.origin || url.username || url.password) return null;
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Checks an inline `data` value (the diagram text itself). */
export function checkInline(data: unknown): string {
  if (typeof data !== 'string') return fail('data must be a string');
  if (data.length > MAX_INLINE_CHARS) return fail(`data is larger than ${MAX_INLINE_CHARS} characters`);
  return data;
}

/** Reads a response body as text, stopping at the cap (the Content-Length header is only a hint a server can lie about). */
export async function readCapped(res: Response, cap = MAX_FILE_BYTES): Promise<string> {
  const tooBig = () => fail(`the file is larger than ${Math.round(cap / 1024 / 1024)} MB`);
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > cap) return tooBig();
  if (!res.body) {
    // By the Fetch rules a null body is an empty one, so there is nothing to stream; anything that claims otherwise (a polyfill, a
    // proxy object) cannot be read in bounded pieces, so it is refused when it declares content, and measured in bytes when it does not.
    if (declared > 0) return fail('the response has no readable body');
    const text = await res.text();
    return new TextEncoder().encode(text.slice(0, cap + 1)).byteLength > cap ? tooBig() : text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > cap) {
      void reader.cancel().catch(() => undefined);
      return tooBig();
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(concat(chunks, size));
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

/**
 * Downloads a diagram. CORS applies as usual (the server must allow this origin); no cookies or referrer are sent, redirects
 * are followed by the browser (which only ever speaks http(s) here), and the request is abandoned after FETCH_TIMEOUT_MS.
 */
export async function fetchDiagram(url: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<string> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'follow', signal: ctl.signal });
    if (!res.ok) return fail(`the server answered ${res.status}`);
    return await readCapped(res);
  } catch (e) {
    if (e instanceof ViewerInputError) throw e;
    return fail(ctl.signal.aborted ? 'the download timed out' : 'the file could not be loaded (network error or blocked by CORS)');
  } finally {
    clearTimeout(timer);
  }
}

async function inflateCapped(bytes: Uint8Array): Promise<string> {
  const source = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes);
      c.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_INFLATED_BYTES) {
      void reader.cancel().catch(() => undefined);
      return fail('a compressed page expands past the size limit');
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(concat(chunks, size));
}

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) return fail('not valid XML');
  return doc;
}

/**
 * Turns the text of a .drawio file (or a bare mxGraphModel) into the model XML of one page, validated. Compressed pages are
 * inflated with a size cap. Throws ViewerInputError with a short reason.
 */
export async function modelFromText(text: string, pageIndex = 0): Promise<string> {
  if (text.length > MAX_FILE_BYTES) return fail('the file is too large');
  if (/<!(?:DOCTYPE|ENTITY)/i.test(text)) return fail('the file has a DOCTYPE or ENTITY declaration');
  const root = parseXml(text).documentElement;
  let model: Element | undefined;
  if (root.tagName === 'mxGraphModel') model = root;
  else if (root.tagName === 'mxfile') {
    const pages = [...root.children].filter((c) => c.tagName === 'diagram');
    const page = pages[Math.min(Math.max(0, Math.trunc(pageIndex) || 0), pages.length - 1)];
    if (!page) return fail('the file has no pages');
    model = [...page.children].find((c) => c.tagName === 'mxGraphModel');
    if (!model) {
      const payload = page.textContent?.trim();
      if (!payload) return fail('the page is empty');
      let inflated: string;
      try {
        inflated = decodeURIComponent(await inflateCapped(Uint8Array.from(atob(payload.replace(/\s+/g, '')), (c) => c.charCodeAt(0))));
      } catch (e) {
        if (e instanceof ViewerInputError) throw e;
        return fail('the compressed page could not be read');
      }
      if (/<!(?:DOCTYPE|ENTITY)/i.test(inflated)) return fail('the page has a DOCTYPE or ENTITY declaration');
      model = parseXml(inflated).documentElement;
    }
  } else return fail('not a draw.io file');
  const xml = new XMLSerializer().serializeToString(model);
  if ((xml.match(/<mxCell[\s>]/g) ?? []).length > MAX_CELLS) return fail(`the diagram has more than ${MAX_CELLS} cells`);
  try {
    validateModelXml(xml);
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'the diagram is not valid');
  }
  return xml;
}

/** Messages the embed page accepts from its parent. Anything else is dropped. */
export type ViewerMessage =
  | { type: 'graph-viewer:load'; data?: string; src?: string; page?: number }
  | { type: 'graph-viewer:scene'; index: number }
  | { type: 'graph-viewer:play' }
  | { type: 'graph-viewer:pause' };

const smallInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1000;

/** Returns the message when it has exactly an allowed shape (plain object, known type, typed and bounded fields), else null. */
export function parseMessage(raw: unknown): ViewerMessage | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) return null;
  const o = raw as Record<string, unknown>;
  const only = (...keys: string[]) => Object.keys(o).every((k) => k === 'type' || keys.includes(k));
  switch (o.type) {
    case 'graph-viewer:play':
    case 'graph-viewer:pause':
      return only() ? { type: o.type } : null;
    case 'graph-viewer:scene':
      return only('index') && smallInt(o.index) ? { type: o.type, index: o.index } : null;
    case 'graph-viewer:load': {
      if (!only('data', 'src', 'page')) return null;
      const hasData = typeof o.data === 'string' && o.data.length <= MAX_FILE_BYTES;
      const hasSrc = typeof o.src === 'string' && o.src.length <= MAX_URL_LENGTH;
      if (hasData === hasSrc) return null; // exactly one of them, and well typed
      if (o.page !== undefined && !smallInt(o.page)) return null;
      return { type: o.type, ...(hasData ? { data: o.data as string } : { src: o.src as string }), ...(o.page !== undefined ? { page: o.page as number } : {}) };
    }
    default:
      return null;
  }
}

/** The origins allowed to send messages: the page's own, plus the exact origins listed in `?origin=` (no wildcards, no paths). */
export function allowedOrigins(search: string, self: string): string[] {
  const out = new Set([self]);
  for (const v of new URLSearchParams(search).getAll('origin').flatMap((s) => s.split(','))) {
    try {
      const text = v.trim();
      const u = new URL(text);
      if ((u.protocol === 'https:' || u.protocol === 'http:') && u.origin === text) out.add(u.origin);
    } catch {
      /* not an origin: ignored */
    }
  }
  return [...out];
}
