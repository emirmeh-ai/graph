import { describe, expect, it } from 'vitest';
import { memoryPackStore } from '../src/icons/packs/store';
import type { ImportedPack } from '../src/icons/packs/importPack';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>';

function pack(id: string, icons = 2, kitDate?: string): ImportedPack {
  return {
    meta: { id, name: `Pack ${id}`, adapter: 'generic', origin: `${id}.zip`, ...(kitDate ? { kitDate } : {}), count: icons, importedAt: 1_000 },
    icons: Array.from({ length: icons }, (_, k) => ({ id: `${id}--i${k}`, label: `Icon ${k}`, category: 'Icons', pack: id, tags: ['x'], svg: SVG })),
    warnings: ['warned'],
  };
}

describe('pack store', () => {
  it('starts empty and lists only metadata, never artwork', async () => {
    const store = memoryPackStore();
    expect(await store.list()).toEqual([]);
    await store.save(pack('a', 3, '07312026'));
    const [meta] = await store.list();
    expect(meta).toMatchObject({ id: 'a', name: 'Pack a', adapter: 'generic', origin: 'a.zip', kitDate: '07312026', count: 3 });
    expect(JSON.stringify(await store.list())).not.toContain('<svg');
  });

  it('loads a pack on demand, and unknown ids as undefined', async () => {
    const store = memoryPackStore();
    await store.save(pack('a'));
    const loaded = (await store.load('a'))!;
    expect(loaded.icons).toHaveLength(2);
    expect(loaded.icons[0]!).toMatchObject({ id: 'a--i0', pack: 'a' });
    expect(await store.load('nope')).toBeUndefined();
  });

  it('replaces a pack imported again under the same id', async () => {
    const store = memoryPackStore();
    await store.save(pack('a', 2));
    await store.save(pack('a', 5));
    expect(await store.list()).toHaveLength(1);
    expect((await store.load('a'))!.icons).toHaveLength(5);
    expect((await store.load('a'))!.meta.count).toBe(5);
  });

  it('keeps packs sorted by name', async () => {
    const store = memoryPackStore();
    await store.save(pack('zeta'));
    await store.save(pack('alpha'));
    expect((await store.list()).map((m) => m.id)).toEqual(['alpha', 'zeta']);
  });

  it('removes a pack and its artwork, and nothing else', async () => {
    const store = memoryPackStore();
    await store.save(pack('a'));
    await store.save(pack('b'));
    await store.remove('a');
    expect((await store.list()).map((m) => m.id)).toEqual(['b']);
    expect(await store.load('a')).toBeUndefined();
    expect((await store.load('b'))!.icons).toHaveLength(2);
  });
});
