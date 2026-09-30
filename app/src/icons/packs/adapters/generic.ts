import type { ParsedIcon } from './index';

/**
 * Naming with no assumptions about the kit: the file name is the label, everything lands in one category. Cloudflare
 * publishes no architecture kit we could find (docs/decisions/p4-icons.md), so its adapter is this generic naming plus
 * Cloudflare-specific terms text; any unrecognised file in the other adapters also falls back to here, which is what
 * makes the AWS adapter tolerant of a layout we have not verified.
 */
export function genericItem(path: string): ParsedIcon {
  const base = path.split('/').pop()!.replace(/\.svg$/i, '');
  const label = base.replace(/^\.+/, '').replace(/[-_]+/g, ' ').trim();
  return {
    key: `g/${path}`,
    label,
    category: 'Icons',
    tags: label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
    path,
    rank: 0,
  };
}
