/**
 * Reads a `.vsdx` (an OPC zip) with hard limits, and parses its XML parts without DOCTYPE or entities.
 * Nothing in a file can make this allocate more than `limits.totalBytes`, open more than `limits.entries` entries,
 * or pull in anything from outside the archive.
 */
import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';

export interface ImportLimits {
  /** Zip entries read (the count in the central directory). */
  entries: number;
  /** One decompressed entry. */
  entryBytes: number;
  /** All decompressed entries together. */
  totalBytes: number;
  /** Shapes on all pages together (every nested shape counts). */
  shapes: number;
  /** Nesting depth of groups (and of Master chains). */
  depth: number;
  /** Pages read. */
  pages: number;
  /** Input size. */
  inputBytes: number;
  /** One embedded picture (PNG, JPEG, GIF, BMP). Larger ones are left out with a warning. */
  imageBytes: number;
  /** All pictures and outline images embedded in the result together (a picture used by many shapes is counted per use). */
  mediaBytes: number;
  /** Rows plus cells read from Shape Sheets in total; a file past this is refused (it is a CPU bomb, not a drawing). */
  sheetWork: number;
}

export const DEFAULT_LIMITS: ImportLimits = {
  entries: 4000,
  entryBytes: 48 * 1024 * 1024,
  totalBytes: 160 * 1024 * 1024,
  shapes: 30000,
  depth: 40,
  pages: 200,
  inputBytes: 50 * 1024 * 1024,
  imageBytes: 2 * 1024 * 1024,
  mediaBytes: 24 * 1024 * 1024,
  sheetWork: 3_000_000,
};

const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export class Package {
  constructor(private readonly files: Record<string, Uint8Array>) {}

  has(path: string): boolean {
    return path in this.files;
  }

  bytes(path: string): Uint8Array | undefined {
    return this.files[normalise(path)];
  }

  text(path: string): string | undefined {
    const b = this.bytes(path);
    return b ? decode(b) : undefined;
  }

  /** A parsed XML part, or undefined when it is missing. Throws when it is not well-formed or declares a DOCTYPE/ENTITY. */
  xml(path: string): Document | undefined {
    const t = this.text(path);
    return t === undefined ? undefined : parseXml(t, path);
  }

  /** Relationships of a part: id to zip path (resolved against the part's folder) and type. */
  rels(part: string): Map<string, { path: string; type: string; external: boolean }> {
    const slash = part.lastIndexOf('/');
    const dir = slash >= 0 ? part.slice(0, slash + 1) : '';
    const name = slash >= 0 ? part.slice(slash + 1) : part;
    const doc = this.xml(`${dir}_rels/${name}.rels`);
    const out = new Map<string, { path: string; type: string; external: boolean }>();
    if (!doc) return out;
    for (const r of Array.from(doc.getElementsByTagName('Relationship'))) {
      const id = r.getAttribute('Id');
      const target = r.getAttribute('Target');
      if (!id || !target) continue;
      const external = r.getAttribute('TargetMode') === 'External';
      out.set(id, { path: external ? target : resolvePath(dir, target), type: r.getAttribute('Type') ?? '', external });
    }
    return out;
  }
}

/** Zip paths use forward slashes and no leading slash. */
const normalise = (p: string) => p.replace(/\\/g, '/').replace(/^\/+/, '');

/** A relationship target against the folder of the part that holds it (`../media/x.png`, or absolute `/visio/x.xml`). */
export function resolvePath(dir: string, target: string): string {
  const t = target.replace(/\\/g, '/');
  const parts = (t.startsWith('/') ? [] : dir.split('/').filter(Boolean)).concat(t.split('/'));
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') out.pop();
    else out.push(p);
  }
  return out.join('/');
}

export function decode(b: Uint8Array): string {
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  return new TextDecoder('utf-8').decode(b);
}

export function parseXml(text: string, what: string): Document {
  // Refused outright: a Visio file has no use for either, and both are how XML bombs and XXE are written.
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error(`${what}: DOCTYPE and ENTITY declarations are not allowed.`);
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`${what} is not well-formed XML.`);
  return doc;
}

export function openPackage(bytes: Uint8Array, limits: ImportLimits): Package {
  if (bytes.length > limits.inputBytes) throw new Error(`The file is larger than ${Math.round(limits.inputBytes / 1048576)} MB.`);
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new Error('Not a .vsdx file (it is not a zip archive).');
  let entries = 0;
  let actual = 0;
  const clean: Record<string, Uint8Array> = {};
  // Streamed: the sizes in a header are only advisory (they can lie), so what is really inflated is counted as it comes
  // out and the run stops the moment a limit is crossed, instead of inflating everything and checking afterwards.
  const fail = (m: string) => new Error(m);
  try {
    const un = new Unzip();
    un.register(UnzipInflate);
    un.register(UnzipPassThrough);
    un.onfile = (f) => {
      if (++entries > limits.entries) throw fail(`The file has more than ${limits.entries} entries.`);
      if (f.originalSize !== undefined && f.originalSize > limits.entryBytes) throw fail(`"${f.name}" expands to more than ${Math.round(limits.entryBytes / 1048576)} MB.`);
      if (f.name.endsWith('/') || /^(?:docProps\/thumbnail|.*\.(?:emf|wmf))/i.test(f.name)) return;
      const chunks: Uint8Array[] = [];
      let size = 0;
      f.ondata = (err, chunk, final) => {
        if (err) throw err;
        size += chunk.length;
        actual += chunk.length;
        if (size > limits.entryBytes) throw fail(`"${f.name}" expands to more than ${Math.round(limits.entryBytes / 1048576)} MB.`);
        if (actual > limits.totalBytes) throw fail(`The file expands to more than ${Math.round(limits.totalBytes / 1048576)} MB.`);
        chunks.push(chunk);
        if (final) {
          const out = new Uint8Array(size);
          let at = 0;
          for (const c of chunks) {
            out.set(c, at);
            at += c.length;
          }
          clean[normalise(f.name)] = out;
        }
      };
      f.start();
    };
    un.push(bytes, true);
  } catch (e) {
    throw e instanceof Error && /entries|expands/.test(e.message) ? e : new Error(`Could not read the .vsdx archive: ${e instanceof Error ? e.message : String(e)}`);
  }
  return new Package(clean);
}

export const relId = (el: Element): string | null => el.getAttributeNS(NS_REL, 'id') ?? el.getAttribute('r:id');
