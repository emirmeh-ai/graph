import { createStore, del, get, set } from 'idb-keyval';
import type { ImportedPack, PackMeta } from './importPack';

/**
 * Stored user packs. IndexedDB in this browser only, like the autosave: nothing leaves the machine. The manifest key
 * holds one small record per pack (origin, kit date, count), and each pack's icons live under their own key, so the
 * palette can list packs without loading any artwork. Re-importing a pack replaces it in place.
 */

export interface PackStore {
  /** Pack records, sorted by name. No artwork. */
  list(): Promise<PackMeta[]>;
  /** A pack's icons, loaded on demand when its palette section is expanded. */
  load(id: string): Promise<ImportedPack | undefined>;
  /** Stores a pack, replacing any earlier pack with the same id. */
  save(pack: ImportedPack): Promise<void>;
  remove(id: string): Promise<void>;
}

const MANIFEST = 'manifest';
const packKey = (id: string) => `pack/${id}`;

/** The manifest holds metadata only; the icon payload is written under its own key. */
async function writeManifest(store: ReturnType<typeof createStore>, packs: PackMeta[]): Promise<void> {
  await set(MANIFEST, [...packs].sort((a, b) => a.name.localeCompare(b.name)), store);
}

export function idbPackStore(): PackStore {
  const store = createStore('graph-icon-packs', 'packs');
  return {
    list: async () => (await get<PackMeta[]>(MANIFEST, store)) ?? [],
    load: (id) => get<ImportedPack>(packKey(id), store),
    save: async (pack) => {
      await set(packKey(pack.meta.id), { meta: pack.meta, icons: pack.icons }, store);
      const packs = (await get<PackMeta[]>(MANIFEST, store)) ?? [];
      await writeManifest(store, [...packs.filter((m) => m.id !== pack.meta.id), pack.meta]);
    },
    remove: async (id) => {
      await del(packKey(id), store);
      const packs = (await get<PackMeta[]>(MANIFEST, store)) ?? [];
      await writeManifest(store, packs.filter((m) => m.id !== id));
    },
  };
}

/** In-memory pack store for tests and previews. */
export function memoryPackStore(): PackStore & { reads: number } {
  const saved = new Map<string, ImportedPack>();
  const s = {
    reads: 0,
    list: async () => [...saved.values()].map((p) => p.meta).sort((a, b) => a.name.localeCompare(b.name)),
    load: async (id: string) => {
      s.reads++;
      return saved.get(id);
    },
    save: async (pack: ImportedPack) => void saved.set(pack.meta.id, pack),
    remove: async (id: string) => void saved.delete(id),
  };
  return s;
}
