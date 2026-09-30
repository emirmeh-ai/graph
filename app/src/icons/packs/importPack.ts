import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';
import { adapterFor, detectAdapter, type AdapterId } from './adapters';
import { DEFAULT_LIMITS, PackError, type PackLimits } from './limits';
import { sanitizeSvg } from './sanitizeSvg';
import type { IconDef } from '../types';

/**
 * Turns a pack the user picked (a zip, a folder, or a multi-selection of SVG files) into icons. Local files only:
 * nothing is downloaded. Everything is bounded before it is read (see limits.ts) and every SVG goes through the
 * sanitiser; artwork itself is never modified (vendor brand rules, docs/decisions/p4-icons.md).
 */

export interface PackEntry {
  /** Path inside the pack, `/`-separated. */
  path: string;
  /** Uncompressed size in bytes. */
  size: number;
  bytes: Uint8Array;
}

/** SVG candidates after junk filtering, plus the files dropped for size. */
export type PackFiles = PackEntry[] & { skipped: string[] };

export interface PackMeta {
  id: string;
  name: string;
  adapter: AdapterId;
  /** The file or folder name the user picked. */
  origin: string;
  /** Kit release marker when the pack carries one (AWS date, Azure V-number). */
  kitDate?: string;
  count: number;
  importedAt: number;
}

export interface ImportedPack {
  meta: PackMeta;
  icons: IconDef[];
  /** Non-fatal problems: skipped files, capped counts. Shown once after import. */
  warnings: string[];
}

export interface ImportOptions {
  sourceName: string;
  adapter?: AdapterId;
  limits?: Partial<PackLimits>;
}

export type ZipOptions = Partial<Pick<PackLimits, 'maxEntries' | 'maxTotalBytes' | 'maxArchiveBytes' | 'maxSvgBytes'>>;

/** Kit debris and anything that is not an SVG: `__MACOSX`, `.DS_Store`, AppleDouble `._` files, PNGs, PDFs. */
function isJunk(path: string): boolean {
  const segs = path.split('/');
  if (segs.some((s) => s === '__MACOSX')) return true;
  const base = segs[segs.length - 1]!;
  return base === '.DS_Store' || base.startsWith('._') || !/\.svg$/i.test(base);
}

/**
 * Bounds an entry stream: counts entries, drops junk, skips oversized SVGs and refuses the pack when the entry count
 * or total size exceeds its cap. `consider` returning false must mean the entry is never read or inflated.
 */
function sieve(limits: PackLimits) {
  let entries = 0;
  let total = 0;
  const kept: { path: string; size: number }[] = [];
  const skipped: string[] = [];
  return {
    kept,
    skipped,
    consider(path: string, size: number): boolean {
      if (++entries > limits.maxEntries) throw new PackError(`Too many entries in this pack (over ${limits.maxEntries}).`);
      if (isJunk(path)) return false;
      if (size > limits.maxSvgBytes) {
        skipped.push(path);
        return false;
      }
      total += size;
      if (total > limits.maxTotalBytes) throw new PackError(`This pack is too large (over ${limits.maxTotalBytes} bytes of SVG).`);
      kept.push({ path, size });
      return true;
    },
  };
}

/** Reads a zip into pack entries, refusing archives that are not zips or exceed the caps before anything is inflated. */
export function readZip(zipData: Uint8Array, opts: ZipOptions = {}): PackFiles {
  const limits = { ...DEFAULT_LIMITS, ...opts };
  if (zipData.length > limits.maxArchiveBytes) throw new PackError(`This archive is too large (over ${limits.maxArchiveBytes} bytes).`);
  if (!(zipData[0] === 0x50 && zipData[1] === 0x4b)) throw new PackError('This file is not a readable zip archive.');
  const s = sieve(limits);
  const data = new Map<string, Uint8Array>();
  let actualTotal = 0;
  try {
    // Streamed. The sizes in a zip header are advisory (a header can claim 64 bytes for an entry that inflates to
    // hundreds of MB), so the bytes actually produced are counted as they come out and inflating stops the moment an
    // entry passes the per-SVG cap or the pack passes the total cap.
    const un = new Unzip();
    un.register(UnzipInflate);
    un.register(UnzipPassThrough);
    un.onfile = (f) => {
      if (!s.consider(f.name, f.originalSize ?? 0)) return;
      const chunks: Uint8Array[] = [];
      let size = 0;
      let dropped = false;
      f.ondata = (err, chunk, final) => {
        if (err) throw err;
        if (dropped) return;
        size += chunk.length;
        actualTotal += chunk.length;
        if (actualTotal > limits.maxTotalBytes) throw new PackError(`This pack is too large (over ${limits.maxTotalBytes} bytes of SVG).`);
        if (size > limits.maxSvgBytes) {
          dropped = true;
          s.skipped.push(f.name);
          s.kept.splice(s.kept.findIndex((k) => k.path === f.name), 1);
          chunks.length = 0;
          f.terminate();
          return;
        }
        chunks.push(chunk);
        if (final) {
          const out = new Uint8Array(size);
          let at = 0;
          for (const c of chunks) {
            out.set(c, at);
            at += c.length;
          }
          data.set(f.name, out);
        }
      };
      f.start();
    };
    un.push(zipData, true);
  } catch (e) {
    if (e instanceof PackError) throw e;
    throw new PackError('This file is not a readable zip archive.');
  }
  return withSkipped(
    s.kept.filter((k) => data.has(k.path)).map((k) => ({ path: k.path, size: data.get(k.path)!.length, bytes: data.get(k.path)! })),
    s.skipped,
  );
}

/** Folder picker / multi-select input: entries with their size known before the bytes are read. */
export function filesFromEntries(
  entries: { path: string; size: number; bytes: Uint8Array }[],
  opts: ZipOptions = {},
): PackFiles {
  const s = sieve({ ...DEFAULT_LIMITS, ...opts });
  const files: PackEntry[] = [];
  for (const e of entries) {
    if (s.consider(e.path, e.size)) files.push({ path: e.path, size: e.size, bytes: e.bytes });
  }
  return withSkipped(files, s.skipped);
}

function withSkipped(files: PackEntry[], skipped: string[]): PackFiles {
  const out = files as PackFiles;
  out.skipped = skipped;
  return out;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'pack';

const YIELD_EVERY = 25;

/** Short stable hash (FNV-1a, base 36) of a key, to tell apart keys that slug to the same text. */
function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * `pack--slug(key)`. Keys that differ only by punctuation or case, or are wholly non-Latin, slug to the same text;
 * the first keeps the plain id (so ids of existing packs do not change) and later ones get a hash of their own key.
 */
function uniqueId(pack: string, key: string, used: Set<string>): string {
  const base = `${pack}--${slug(key)}`;
  let out = base;
  if (used.has(out)) out = `${base}-${shortHash(key)}`;
  for (let n = 2; used.has(out); n++) out = `${base}-${shortHash(key)}-${n}`;
  used.add(out);
  return out;
}

/** File System Access handles, structurally: `values()` is not in lib.dom. */
export interface PackFileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
}
export interface PackDirectoryHandle {
  kind: 'directory';
  name: string;
  values(): AsyncIterableIterator<PackFileHandle | PackDirectoryHandle>;
}

/** Imports a zip the user picked. */
export async function packFromZipFile(file: File): Promise<ImportedPack> {
  return importPack(readZip(new Uint8Array(await file.arrayBuffer())), { sourceName: file.name });
}

/** Imports a folder chosen with `showDirectoryPicker`; null when the user cancels or the API is unavailable. */
export async function pickPackDirectory(): Promise<ImportedPack | null> {
  const picker = (window as unknown as { showDirectoryPicker?: () => Promise<PackDirectoryHandle> }).showDirectoryPicker;
  if (typeof picker !== 'function') return null;
  let dir: PackDirectoryHandle;
  try {
    dir = await picker();
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw e;
  }
  return packFromDirectory(dir);
}

/** Walks a picked folder, reading only the SVGs that pass the caps. */
export async function packFromDirectory(dir: PackDirectoryHandle): Promise<ImportedPack> {
  const s = sieve(DEFAULT_LIMITS);
  const files: PackEntry[] = [];
  await walk(dir, '', s, files);
  return importPack(withSkipped(files, s.skipped), { sourceName: dir.name || 'folder' });
}

async function walk(dir: PackDirectoryHandle, prefix: string, s: ReturnType<typeof sieve>, files: PackEntry[]): Promise<void> {
  for await (const handle of dir.values()) {
    const path = prefix ? `${prefix}/${handle.name}` : handle.name;
    if (handle.kind === 'directory') {
      if (handle.name !== '__MACOSX') await walk(handle, path, s, files);
      continue;
    }
    const file = await handle.getFile();
    if (s.consider(path, file.size)) files.push({ path, size: file.size, bytes: new Uint8Array(await file.arrayBuffer()) });
  }
}

/** `webkitdirectory` / multi-select fallback: a FileList carrying `webkitRelativePath`. Null when nothing was chosen. */
export async function packFromFileList(list: FileList | File[]): Promise<ImportedPack | null> {
  const files = [...list];
  if (!files.length) return null;
  const rel = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  const sourceName = rel(files[0]!).split('/')[0] || files[0]!.name;
  const s = sieve(DEFAULT_LIMITS);
  const kept: PackEntry[] = [];
  for (const f of files) {
    const path = rel(f);
    if (s.consider(path, f.size)) kept.push({ path, size: f.size, bytes: new Uint8Array(await f.arrayBuffer()) });
  }
  return importPack(withSkipped(kept, s.skipped), { sourceName });
}

/** Parses, sanitises and dedupes a pack's SVGs into palette icons. */
export async function importPack(files: PackFiles, opts: ImportOptions): Promise<ImportedPack> {
  const limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const name = opts.sourceName.replace(/\.zip$/i, '');
  const id = slug(name);
  const adapter = opts.adapter ? adapterFor(opts.adapter) : detectAdapter(files.map((f) => f.path), opts.sourceName);
  const warnings = files.skipped.map((p) => `Skipped ${p}: over the per-file size cap.`);

  const { items, kitDate } = adapter.parse(files, { sourceName: opts.sourceName });
  // One artwork per icon: highest rank wins, first path breaks exact ties; sorted paths keep it deterministic.
  const byKey = new Map<string, (typeof items)[number]>();
  for (const item of [...items].sort((a, b) => a.path.localeCompare(b.path))) {
    const current = byKey.get(item.key);
    if (!current || item.rank > current.rank) byKey.set(item.key, item);
  }
  if (byKey.size > limits.maxIcons) warnings.push(`Kept the first ${limits.maxIcons} of ${byKey.size} icons: the pack exceeds the icon limit.`);

  const icons: IconDef[] = [];
  const decoder = new TextDecoder();
  const usedIds = new Set<string>();
  let sinceYield = 0;
  for (const item of [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(0, limits.maxIcons)) {
    // A big pack must not freeze the page: hand the event loop back every few icons.
    if (++sinceYield >= YIELD_EVERY) {
      sinceYield = 0;
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    const entry = files.find((f) => f.path === item.path)!;
    const svg = sanitizeSvg(decoder.decode(entry.bytes), { maxBytes: limits.maxSvgBytes });
    if (svg === null) {
      warnings.push(`Skipped ${item.path}: not a usable SVG.`);
      continue;
    }
    icons.push({ id: uniqueId(id, item.key, usedIds), label: item.label, category: item.category, pack: id, tags: item.tags, svg });
  }
  if (!icons.length) throw new PackError('No usable SVG icons found in this pack.');

  const meta: PackMeta = { id, name, adapter: adapter.id, origin: opts.sourceName, count: icons.length, importedAt: Date.now(), ...(kitDate ? { kitDate } : {}) };
  return { meta, icons, warnings };
}
