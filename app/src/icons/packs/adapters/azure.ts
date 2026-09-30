import type { Adapter, ParsedIcon } from './index';

/**
 * Azure Public Service Icons, layout verified 2026-09-30 (docs/decisions/p4-icons.md):
 * `Azure_Public_Service_Icons/Icons/<category>/<5-digit id>-icon-service-<Name-With-Hyphens>.svg`, 714 entries, some
 * icons present in more than one category folder under the same id (deduped here, first folder in path order wins),
 * and `Azure_Icons_FAQ.pdf` / `Microsoft_Terms_of_Use.pdf` at the root (filtered as junk). The version (`V24`) rides
 * in the zip name, not the tree, so it is read from the source name the user picked.
 */

const SERVICE_FILE = /^(\d{3,6})-icon-service-(.+)\.svg$/i;

export const azureAdapter: Adapter = {
  id: 'azure',
  detect: (paths) => paths.some((p) => SERVICE_FILE.test(p.split('/').pop() ?? '')),
  parse: (files, ctx) => {
    const items: ParsedIcon[] = [];
    for (const file of files) {
      const segs = file.path.split('/');
      const base = segs.pop()!;
      const hit = SERVICE_FILE.exec(base);
      if (!hit) continue; // nothing in this kit is named generically; unknown files are dropped, not renamed
      const id = hit[1]!;
      const label = hit[2]!.replace(/[-_]+/g, ' ').trim();
      const iconsAt = segs.findIndex((s) => s.toLowerCase() === 'icons');
      const category = (iconsAt >= 0 && segs[iconsAt + 1]) || 'other';
      items.push({
        key: `azure/${id}`,
        label,
        category,
        tags: label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
        path: file.path,
        rank: 0,
      });
    }
    const kitDate = /V\d+/i.exec(ctx.sourceName)?.[0] ?? segsVersion(files);
    return { items, ...(kitDate ? { kitDate } : {}) };
  },
};

/** Older kits may carry the version in the root folder name (`Azure_Public_Service_Icons_V3`). */
function segsVersion(files: { path: string }[]): string | undefined {
  for (const file of files) {
    for (const seg of file.path.split('/').slice(0, -1)) {
      const hit = /_V(\d+)$/i.exec(seg);
      if (hit) return `V${hit[1]}`;
    }
  }
  return undefined;
}
