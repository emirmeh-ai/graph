import type { Adapter, ParsedIcon } from './index';
import { genericItem } from './generic';

/**
 * AWS Architecture Icons. The layout below comes from memory and is *unverified* for the current kit
 * (docs/decisions/p4-icons.md): `Architecture-Service-Icons_<date>/Arch_<Category>/<size>/Arch_<Name>_<size>.svg`,
 * plus `Resource-Icons_*`, `Category-Icons_*` and `Architecture-Group-Icons_*` siblings, roughly 8,400 entries with
 * `__MACOSX`/`.DS_Store` debris. So this adapter is deliberately tolerant: anything it does not recognise keeps the
 * generic file-name naming instead of being dropped, and detection only needs one recognisable file name.
 *
 * AWS ships several sizes per service and Dark/Light resource variants; one artwork per service is kept (largest size,
 * Dark variant) because the palette renders at one size anyway.
 */

const SERVICE_FILE = /^Arch_(.+?)(?:_(\d+))?\.svg$/;
const CATEGORY_FILE = /^Arch-Category_(.+?)(?:_(\d+))?\.svg$/;
const RESOURCE_FILE = /^Res_(.+?)_(\d+)_(Dark|Light)\.svg$/i;
const ANY_AWS_FILE = /^(?:Arch|Res|Arch-Category)_.+\.svg$/;
const CATEGORY_FOLDER = /^(Arch|Res|Arch-Category)_/;

function labelOf(raw: string): { label: string; tags: string[] } {
  const label = raw.replace(/[-_]+/g, ' ').trim();
  return { label, tags: label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) };
}

/** The `Arch_Compute` / `Res_Storage` folder names the category; the dated root folders must not match. */
function categoryFromFolders(segs: string[]): string {
  for (const seg of segs) {
    if (CATEGORY_FOLDER.test(seg) && !/^Architecture-|^Resource-Icons|^Category-Icons/.test(seg)) {
      return seg.replace(/^Arch-Category_/, '').replace(/^Arch_/, '').replace(/^Res_/, '');
    }
  }
  return 'AWS';
}

export const awsAdapter: Adapter = {
  id: 'aws',
  detect: (paths) => paths.some((p) => ANY_AWS_FILE.test(p.split('/').pop() ?? '')),
  parse: (files, ctx) => {
    const items: ParsedIcon[] = [];
    let kitDate: string | undefined;
    for (const file of files) {
      const segs = file.path.split('/');
      const base = segs.pop()!;
      for (const seg of segs) {
        const hit = /_(\d{8})$/.exec(seg);
        if (hit) kitDate ??= hit[1];
      }
      const category = categoryFromFolders(segs);
      let item: ParsedIcon | undefined;
      const service = SERVICE_FILE.exec(base) ?? CATEGORY_FILE.exec(base);
      if (service) {
        const family = base.startsWith('Arch-Category_') ? 'archcat' : 'arch';
        const { label, tags } = labelOf(service[1]!);
        const size = Number(service[2] ?? 0);
        item = { key: `${family}/${label}`, label, category, tags, path: file.path, rank: size };
      } else {
        const res = RESOURCE_FILE.exec(base);
        if (res) {
          const { label, tags } = labelOf(res[1]!);
          const size = Number(res[2]);
          const dark = res[3]!.toLowerCase() === 'dark';
          item = { key: `res/${label}`, label, category, tags, path: file.path, rank: size * 2 + (dark ? 1 : 0) };
        }
      }
      items.push(item ?? genericItem(file.path));
    }
    return { items, ...(kitDate ? { kitDate } : {}) };
  },
};
