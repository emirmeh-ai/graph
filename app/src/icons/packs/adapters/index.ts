import { awsAdapter } from './aws';
import { gcpAdapter } from './gcp';
import { azureAdapter } from './azure';
import { genericItem } from './generic';

/**
 * One adapter per provider kit: how to recognise the layout from the file paths and how to derive label, category and
 * a dedupe key from them. Artwork is never renamed or modified on disk; these adapters only read paths. Terms per
 * provider live in docs/decisions/p4-icons.md (read 2026-09-30, not legal advice) and are summarised in ADAPTER_NOTES
 * for the palette.
 */

export type AdapterId = 'aws' | 'gcp' | 'azure' | 'cloudflare' | 'generic';

/** A candidate icon parsed from one file; `rank` breaks ties when several files map to the same `key`. */
export interface ParsedIcon {
  /** Unique and stable inside one pack; also becomes part of the icon id. */
  key: string;
  label: string;
  category: string;
  tags: string[];
  /** Full path of the file the artwork came from. */
  path: string;
  /** Higher wins when several files (sizes, colour variants) map to one key. */
  rank: number;
}

export interface Adapter {
  id: AdapterId;
  detect(paths: string[], sourceName: string): boolean;
  parse(files: { path: string }[], ctx: { sourceName: string }): { items: ParsedIcon[]; kitDate?: string };
}

export const GENERIC_ADAPTER: Adapter = {
  id: 'generic',
  detect: () => true,
  parse: (files) => ({ items: files.map((f) => genericItem(f.path)) }),
};

const CLOUDFLARE_ADAPTER: Adapter = {
  ...GENERIC_ADAPTER,
  id: 'cloudflare',
  // Cloudflare publishes no architecture kit; a zip whose name mentions Cloudflare gets its terms note, nothing more.
  detect: (_paths, sourceName) => /cloudflare/i.test(sourceName),
};

/** Cloudflare treated as "generic import" per docs/decisions/p4-icons.md. */
export const ADAPTERS: Record<AdapterId, Adapter> = {
  aws: awsAdapter,
  gcp: gcpAdapter,
  azure: azureAdapter,
  cloudflare: CLOUDFLARE_ADAPTER,
  generic: GENERIC_ADAPTER,
};

/** Palette note per provider: whose artwork it is and the brand rules that come with it. */
export const ADAPTER_NOTES: Record<AdapterId, string> = {
  aws:
    'AWS Architecture Icons belong to Amazon. Use them only in architecture diagrams, do not recolour, crop, flip, rotate or distort them, and keep the service name with the icon.',
  gcp:
    'Google Cloud product icons belong to Google. Follow Google’s terms; do not modify or recolour them, and use them only to reference the actual service.',
  azure:
    'Microsoft Azure icons belong to Microsoft; use only in diagrams, training or documentation. Do not crop, flip, rotate, recolour or distort; show the service name near the icon.',
  cloudflare:
    'Cloudflare marks: logos require written permission; word marks are fine as text. “Cloudflare, the Cloudflare logo, and Cloudflare Workers are trademarks of Cloudflare, Inc.” Do not modify.',
  generic: 'Imported artwork. Use it only as its own terms allow; it is stored locally and never modified.',
};

/** Picks the adapter by kit layout, with the source name as a hint (Cloudflare). Order: verified layouts first. */
export function detectAdapter(paths: string[], sourceName: string): Adapter {
  for (const id of ['gcp', 'azure', 'aws', 'cloudflare'] as const) {
    const adapter = ADAPTERS[id];
    if (adapter.detect(paths, sourceName)) return adapter;
  }
  return GENERIC_ADAPTER;
}

export function adapterFor(id: AdapterId): Adapter {
  const adapter = ADAPTERS[id];
  if (!adapter) throw new Error(`Unknown icon pack adapter: ${id}`);
  return adapter;
}
