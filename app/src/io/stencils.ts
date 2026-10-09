import { createStore, del, entries, get, set } from 'idb-keyval';
import { validateModelXml } from './validateModel';
import { sanitizeSvg } from '../icons/packs/sanitizeSvg';

/** A saved piece of a diagram the user reuses. `fragment` is a self-contained `<mxGraphModel>` with its cells at the origin. */
export interface Stencil {
  id: string;
  name: string;
  createdAt: number;
  fragment: string;
  /** Size of the piece in diagram units. */
  w: number;
  h: number;
  /** A sanitised SVG preview, or '' when there is none. */
  thumb: string;
}

/** What the palette needs to list a stencil; the fragment stays in storage until it is inserted. */
export type StencilSummary = Pick<Stencil, 'id' | 'name' | 'w' | 'h' | 'thumb'>;

export const MAX_STENCILS = 200;
export const MAX_FRAGMENT_CHARS = 1_000_000;
export const MAX_TOTAL_CHARS = 10_000_000;
/** Most cells one stencil may hold; a hostile file could otherwise pack a million into the size cap. */
export const MAX_CELLS = 5000;
/** A style that makes the page fetch a picture from somewhere else when the stencil is added or previewed. */
const OUTSIDE_IMAGE = /image\s*=\s*(?:https?:)?\/\//i;
export const MAX_THUMB_CHARS = 20_000;
export const MAX_NAME_CHARS = 60;
export const STENCIL_FORMAT = 'graph-stencils';

export interface StencilStore {
  list(): Promise<Stencil[]>;
  get(id: string): Promise<Stencil | undefined>;
  put(stencil: Stencil): Promise<void>;
  remove(id: string): Promise<void>;
}

/** IndexedDB, in this browser only: one record per stencil, keyed by id. */
export function idbStencilStore(): StencilStore {
  const store = createStore('graph-stencils', 'stencils');
  return {
    list: async () => (await entries<string, Stencil>(store)).map(([, v]) => v).sort((a, b) => a.createdAt - b.createdAt),
    get: (id) => get<Stencil>(id, store),
    put: (s) => set(s.id, s, store),
    remove: (id) => del(id, store),
  };
}

export function memoryStencilStore(): StencilStore & { items: Map<string, Stencil> } {
  const items = new Map<string, Stencil>();
  return {
    items,
    list: async () => [...items.values()].sort((a, b) => a.createdAt - b.createdAt),
    get: async (id) => items.get(id),
    put: async (s) => void items.set(s.id, s),
    remove: async (id) => void items.delete(id),
  };
}

export const summarise = (s: Stencil): StencilSummary => ({ id: s.id, name: s.name, w: s.w, h: s.h, thumb: s.thumb });

/** A name as the palette shows it: trimmed, one line, at most MAX_NAME_CHARS. */
export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_CHARS);

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * One stencil from untrusted data (a stencil file): every field is checked, the fragment must be a well-formed diagram,
 * and the preview goes through the same SVG sanitiser as icon packs, or is dropped. The id is always a new one, so an
 * imported file can never overwrite a stencil that is already there. Throws with a reason.
 */
export function parseStencil(raw: unknown): Stencil {
  if (typeof raw !== 'object' || raw === null) throw new Error('not an object');
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || !cleanName(r.name)) throw new Error('no name');
  if (typeof r.fragment !== 'string' || !r.fragment) throw new Error('no diagram');
  if (r.fragment.length > MAX_FRAGMENT_CHARS) throw new Error('too large');
  if (!finite(r.w) || !finite(r.h) || r.w <= 0 || r.h <= 0 || r.w > 1e6 || r.h > 1e6) throw new Error('bad size');
  validateModelXml(r.fragment);
  if ((r.fragment.match(/<mxCell\b/g)?.length ?? 0) > MAX_CELLS) throw new Error('too many cells');
  if (OUTSIDE_IMAGE.test(r.fragment)) throw new Error('refers to a picture outside the file');
  let thumb = '';
  if (typeof r.thumb === 'string' && r.thumb && r.thumb.length <= MAX_THUMB_CHARS) thumb = sanitizeSvg(r.thumb) ?? '';
  return {
    id: crypto.randomUUID(),
    name: cleanName(r.name),
    createdAt: finite(r.createdAt) ? r.createdAt : Date.now(),
    fragment: r.fragment,
    w: r.w,
    h: r.h,
    thumb,
  };
}

/** The stencils in a file's text, and how many entries were skipped. Throws when the file is not a stencil file at all. */
export function parseStencilFile(text: string): { stencils: Stencil[]; skipped: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('the file is not valid JSON');
  }
  const d = data as { format?: unknown; version?: unknown; stencils?: unknown };
  if (!d || d.format !== STENCIL_FORMAT) throw new Error('the file is not a stencil file');
  if (d.version !== 1) throw new Error('the file is from a newer version of the app');
  if (!Array.isArray(d.stencils)) throw new Error('the file has no stencils');
  const stencils: Stencil[] = [];
  let skipped = 0;
  for (const item of d.stencils.slice(0, MAX_STENCILS)) {
    try {
      stencils.push(parseStencil(item));
    } catch {
      skipped++;
    }
  }
  return { stencils, skipped: skipped + Math.max(0, d.stencils.length - MAX_STENCILS) };
}

export function serializeStencilFile(stencils: Stencil[]): string {
  return JSON.stringify({ format: STENCIL_FORMAT, version: 1, stencils }, null, 1);
}

/** Total characters stored, for the total cap. */
export const sizeOf = (list: Stencil[]): number => list.reduce((n, s) => n + s.fragment.length + s.thumb.length, 0);
