import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { normalize } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { detectAdapter } from '../src/icons/packs/adapters';
import { filesFromEntries, importPack, readZip } from '../src/icons/packs/importPack';
import { PackError } from '../src/icons/packs/limits';

const ROOT = path.resolve(__dirname, '../../fixtures/interop/icon-packs');
const enc = (s: string) => new TextEncoder().encode(s);
const OK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4"/></svg>';

function tree(dir: string, base = dir, out: Record<string, Uint8Array> = {}): Record<string, Uint8Array> {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) tree(p, base, out);
    else out[path.relative(base, p).split(path.sep).join('/')] = new Uint8Array(readFileSync(p));
  }
  return out;
}
const zipOf = (name: string) => zipSync(tree(path.join(ROOT, name)));
const importZip = (name: string, sourceName = `${name}.zip`, opts = {}) => importPack(readZip(zipOf(name)), { sourceName, ...opts });
const names = (r: { icons: { label: string }[] }) => r.icons.map((i) => i.label).sort();

describe('adapter detection', () => {
  it('recognises each kit layout from paths', () => {
    const paths = (n: string) => Object.keys(tree(path.join(ROOT, n)));
    expect(detectAdapter(paths('aws-like'), 'x.zip').id).toBe('aws');
    expect(detectAdapter(paths('gcp-like'), 'x.zip').id).toBe('gcp');
    expect(detectAdapter(paths('azure-like'), 'x.zip').id).toBe('azure');
    expect(detectAdapter(paths('cloudflare-like'), 'cloudflare-icons.zip').id).toBe('cloudflare');
    expect(detectAdapter(paths('cloudflare-like'), 'mine.zip').id).toBe('generic');
  });
});

describe('importPack per adapter', () => {
  it('aws: one icon per service at the largest size, category from folder, junk ignored', async () => {
    const r = await importZip('aws-like');
    expect(r.meta.adapter).toBe('aws');
    expect(names(r)).toEqual(['Compute', 'Example Bucket', 'Example Bucket', 'Example Compute', 'Example Function']);
    expect(r.icons.find((i) => i.label === 'Example Compute')!.category).toBe('Compute');
    expect(r.icons.find((i) => i.label === 'Example Function')!.category).toBe('Compute');
    expect(r.meta.kitDate).toBe('01012099');
    expect(r.icons.every((i) => i.pack === r.meta.id)).toBe(true);
  });

  it('aws: a layout it only half knows still imports, the rest through the generic fallback', async () => {
    const r = await importZip('aws-odd', 'aws-icons.zip');
    expect(r.meta.adapter).toBe('aws');
    expect(names(r)).toEqual(['Example Odd', 'random thing']);
    expect(r.icons.find((i) => i.label === 'Example Odd')!.category).toBe('Compute');
  });

  it('aws chosen for a layout it does not know at all falls back to generic naming', async () => {
    const r = await importZip('cloudflare-like', 'kit.zip', { adapter: 'aws' });
    expect(names(r)).toEqual(['cf shield', 'cf worker']);
  });

  it('gcp: one icon per product, prefers the plain colour SVG, skips PNG folders, maps categories', async () => {
    const r = await importZip('gcp-like');
    expect(r.meta.adapter).toBe('gcp');
    expect(names(r)).toEqual(['AI / Sample Learning', 'Sample Queue', 'Sample Storage']);
    const storage = r.icons.find((i) => i.label === 'Sample Storage')!;
    expect(storage.svg).not.toContain('#ff0000');
    expect(storage.category).toBe('Products');
    expect(r.icons.find((i) => i.label === 'AI / Sample Learning')!.category).toBe('Categories');
  });

  it('azure: dedupes by id across folders, category from folder, name from file', async () => {
    const r = await importZip('azure-like');
    expect(r.meta.adapter).toBe('azure');
    expect(names(r)).toEqual(['Sample Directory', 'Sample Scale Set', 'Sample Virtual Machine', 'Sample Vision']);
    expect(r.icons.find((i) => i.label === 'Sample Directory')!.category).toBe('identity');
    expect(r.icons.find((i) => i.label === 'Sample Vision')!.category).toBe('ai + machine learning');
  });

  it('cloudflare and generic: file names only, no kit layout assumed', async () => {
    const r = await importZip('cloudflare-like', 'cloudflare-icons.zip');
    expect(r.meta.adapter).toBe('cloudflare');
    expect(names(r)).toEqual(['cf shield', 'cf worker']);
    expect((await importZip('cloudflare-like', 'stuff.zip')).meta.adapter).toBe('generic');
  });

  it('an explicit adapter overrides detection', async () => {
    expect((await importZip('cloudflare-like', 'stuff.zip', { adapter: 'cloudflare' })).meta.adapter).toBe('cloudflare');
  });

  it('never alters artwork: colours and geometry survive', async () => {
    const fn = (await importZip('aws-like')).icons.find((i) => i.label === 'Example Function')!;
    expect(fn.svg).toContain('fill="#3366aa"');
    expect(fn.svg).toContain('<circle cx="24" cy="24" r="16">');
  });

  it('gives each icon a stable unique id and records pack origin', async () => {
    const r = await importZip('azure-like', 'Azure Icons V24.zip');
    expect(new Set(r.icons.map((i) => i.id)).size).toBe(r.icons.length);
    expect(r.meta.id).toBe('azure-icons-v24');
    expect(r.meta.name).toBe('Azure Icons V24');
    expect(r.meta.origin).toBe('Azure Icons V24.zip');
    expect(r.meta.count).toBe(r.icons.length);
    expect(r.meta.kitDate).toBe('V24');
    const again = await importZip('azure-like', 'Azure Icons V24.zip');
    expect(again.icons.map((i) => i.id)).toEqual(r.icons.map((i) => i.id));
  });

  it('imports a plain list of files (folder picker or multi-select)', async () => {
    const files = filesFromEntries(
      Object.entries(tree(path.join(ROOT, 'cloudflare-like'))).map(([p, b]) => ({ path: `cloudflare-like/${p}`, size: b.length, bytes: b })),
    );
    expect(names(await importPack(files, { sourceName: 'cloudflare-like' }))).toEqual(['cf shield', 'cf worker']);
  });

  it('skips hostile icons with a warning and keeps clean ones', async () => {
    const t = tree(path.join(ROOT, 'hostile'));
    t['ok.svg'] = enc(OK_SVG);
    const r = await importPack(readZip(zipSync(t)), { sourceName: 'mixed.zip' });
    expect(r.icons.some((i) => i.label === 'ok')).toBe(true);
    expect(r.warnings.some((w) => w.includes('entity.svg'))).toBe(true);
    for (const i of r.icons) expect(i.svg).not.toMatch(/<script|javascript:|\son\w+=|foreignObject|evil\.example/i);
  });

  it('refuses a pack with no usable icon', async () => {
    await expect(importPack(readZip(zipSync({ 'a.txt': new Uint8Array([1]) })), { sourceName: 'x.zip' })).rejects.toThrow(PackError);
  });
});

describe('caps', () => {
  it('rejects data that is not a zip', () => {
    expect(() => readZip(new Uint8Array([1, 2, 3, 4]))).toThrow(PackError);
  });

  it('skips an svg whose inflated size exceeds the per-file cap (zip bomb) without inflating it', () => {
    const zip = zipSync({ 'bomb.svg': new Uint8Array(20 * 1024 * 1024).fill(32), 'ok.svg': enc(OK_SVG) });
    expect(zip.length).toBeLessThan(200_000);
    const files = readZip(zip);
    expect(files.map((f) => f.path)).toEqual(['ok.svg']);
    expect(files.skipped).toEqual([expect.stringContaining('bomb.svg')]);
  });

  it('refuses an archive with too many entries', () => {
    const t: Record<string, Uint8Array> = {};
    for (let i = 0; i < 20; i++) t[`f${i}.svg`] = new Uint8Array([1]);
    expect(() => readZip(zipSync(t), { maxEntries: 10 })).toThrow(/entries/);
  });

  it('refuses when the total inflated size exceeds the cap', () => {
    const t: Record<string, Uint8Array> = {};
    for (let i = 0; i < 10; i++) t[`f${i}.svg`] = new Uint8Array(1000).fill(32);
    expect(() => readZip(zipSync(t), { maxTotalBytes: 5000 })).toThrow(/large/);
  });

  it('refuses an oversized archive file before reading it', () => {
    expect(() => readZip(new Uint8Array(100), { maxArchiveBytes: 10 })).toThrow(PackError);
  });

  it('caps the icons kept from one pack', async () => {
    const t: Record<string, Uint8Array> = {};
    for (let i = 0; i < 12; i++) t[`i${i}.svg`] = enc(OK_SVG);
    const r = await importPack(readZip(zipSync(t)), { sourceName: 'many.zip', limits: { maxIcons: 5 } });
    expect(r.icons).toHaveLength(5);
    expect(r.warnings.some((w) => /limit/i.test(w))).toBe(true);
  });

  it('skips folder files reported over the per-file size', async () => {
    const files = filesFromEntries([
      { path: 'big.svg', size: 10_000_000, bytes: new Uint8Array(1) },
      { path: 'ok.svg', size: 60, bytes: enc(OK_SVG) },
    ]);
    const r = await importPack(files, { sourceName: 'f' });
    expect(names(r)).toEqual(['ok']);
    expect(r.warnings.some((w) => w.includes('big.svg'))).toBe(true);
  });
});

describe('round trip through .drawio', () => {
  let engine: MaxGraphEngine;
  afterEach(() => engine?.destroy());

  const decode = (uri: string) => Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64').toString('utf8');

  it('an imported pack icon survives save and load as the same image cell', async () => {
    const r = await importZip('azure-like', 'Azure Icons V24.zip');
    const icon = r.icons.find((i) => i.label === 'Sample Virtual Machine')!;
    engine = new MaxGraphEngine();
    const id = engine.addIcon(icon, { x: 20, y: 30 })!;
    const xml = engine.serialize();
    expect(xml).toMatch(/image=data:image\/svg\+xml,[A-Za-z0-9+/=]+/);
    const before = normalize(xml).get(id);
    const second = new MaxGraphEngine();
    second.load(xml);
    const cell = normalize(second.serialize()).get(id);
    expect(cell).toEqual(before);
    expect(cell!.style).toMatchObject({ shape: 'image', imageAspect: '1' });
    expect(cell!.label ?? '').toContain('Sample Virtual Machine'); // service name stays beside the icon
    expect(decode(String((cell!.style as Record<string, string>).image))).toBe(icon.svg); // artwork untouched
    second.destroy();
  });

  it('exports an imported pack icon into standalone SVG with the artwork embedded', async () => {
    const r = await importZip('cloudflare-like', 'cloudflare-icons.zip');
    engine = new MaxGraphEngine();
    engine.addIcon(r.icons[0]!, { x: 0, y: 0 });
    const out = engine.exportSvg()!;
    expect(out.svg).toContain('<image');
    expect(out.svg).toContain('data:image/svg+xml');
  });
});

describe('importPack hardening (L1, L3, id collisions)', () => {
  const generic = (paths: string[]) => filesFromEntries(paths.map((p) => ({ path: p, size: OK_SVG.length, bytes: enc(OK_SVG) })));

  it('gives every icon a distinct id even when keys differ only by punctuation, case or script', async () => {
    const r = await importPack(generic(['a/My-Icon.svg', 'a/my_icon.svg', 'a/My Icon.svg', 'a/图标一.svg', 'a/图标二.svg', 'a/アイコン.svg']), { sourceName: 'x', adapter: 'generic' });
    const ids = r.icons.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(6);
  });

  it('is deterministic and leaves non-colliding ids as they were', async () => {
    const files = () => generic(['a/plain.svg', 'a/My-Icon.svg', 'a/my_icon.svg']);
    const a = await importPack(files(), { sourceName: 'x', adapter: 'generic' });
    const b = await importPack(files(), { sourceName: 'x', adapter: 'generic' });
    expect(a.icons.map((i) => i.id)).toEqual(b.icons.map((i) => i.id));
    expect(a.icons.some((i) => i.id === 'x--g-a-plain-svg')).toBe(true);
  });

  it('yields to the event loop while it sanitises a big pack', async () => {
    const paths = Array.from({ length: 120 }, (_, i) => `a/icon${i}.svg`);
    let ticked = false;
    setTimeout(() => (ticked = true), 0);
    await importPack(generic(paths), { sourceName: 'big', adapter: 'generic' });
    expect(ticked).toBe(true);
  });

  it('a zip whose header claims a tiny SVG but inflates to hundreds of MB is stopped early', () => {
    const built = performance.now();
    const zip = zipSync({ 'evil/big.svg': new Uint8Array(300 * 1024 * 1024) }, { level: 1 });
    const buildMs = performance.now() - built;
    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    dv.setUint32(22, 64, true);
    for (let i = 0; i < zip.length - 4; i++) if (dv.getUint32(i, true) === 0x02014b50) dv.setUint32(i + 24, 64, true);
    const t = performance.now();
    let files: ReturnType<typeof readZip> | undefined;
    try {
      files = readZip(zip, { maxSvgBytes: 1024 });
    } catch (e) {
      expect(e).toBeInstanceOf(PackError);
    }
    if (files) expect(files.length).toBe(0);
    // Load-independent: compressing 300 MB costs at least as much as inflating it, so a guard that stops
    // early must come in far below the time this same run spent building the fixture. A fixed wall-clock
    // limit (it was 1 s) failed whenever the full parallel suite slowed this worker down.
    expect(performance.now() - t).toBeLessThan(Math.max(buildMs / 2, 2000));
  }, 60_000); // building the 300 MB fixture takes ~3 s alone and up to ~15 s in the full parallel suite
});
