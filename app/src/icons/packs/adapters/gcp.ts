import type { Adapter, ParsedIcon } from './index';
import { genericItem } from './generic';

/**
 * Google Cloud icon zips, layout verified 2026-09-30 (docs/decisions/p4-icons.md):
 * `Unique Icons/<Product>/{SVG,PNG}/<Product>-512-color[-rgb].svg` and `Category Icons/<Category>/{SVG,PNG}/...`.
 * Folder names use `_` for `/` ("AI _ Machine Learning"). Only SVGs are kept (PNG folders are skipped: every product
 * ships an SVG). Some file names have no separators (`AIMachineLearning-512-color.svg`), so category icons take their
 * label from the folder. Products that share a category icon are not expanded here; the product-to-category table from
 * Google's PDF is out of scope for v1.
 */

const PRODUCT_FILE = /^(.+?)-512-color(-rgb)?\.svg$/i;

function spaced(raw: string): string {
  return raw.replace(/[-_]+/g, ' ').trim();
}

export const gcpAdapter: Adapter = {
  id: 'gcp',
  detect: (paths) => paths.some((p) => /^Unique Icons\/|^Category Icons\//.test(p)),
  parse: (files) => {
    const items: ParsedIcon[] = [];
    for (const file of files) {
      const segs = file.path.split('/');
      const base = segs.pop()!;
      let item: ParsedIcon | undefined;
      if (segs[0] === 'Unique Icons') {
        const name = PRODUCT_FILE.exec(base);
        if (name) {
          const label = spaced(name[1]!);
          item = {
            key: `unique/${label}`,
            label,
            category: 'Products',
            tags: label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
            path: file.path,
            rank: name[2] ? 0 : 1, // keep the plain colour artwork, not the -rgb variant
          };
        }
      } else if (segs[0] === 'Category Icons') {
        const name = PRODUCT_FILE.exec(base);
        if (name && segs[1]) {
          const label = segs[1].replace(/ _ /g, ' / ').trim();
          item = {
            key: `category/${label}`,
            label,
            category: 'Categories',
            tags: label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
            path: file.path,
            rank: name[2] ? 0 : 1,
          };
        }
      }
      items.push(item ?? genericItem(file.path));
    }
    return { items };
  },
};
