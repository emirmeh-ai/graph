import type { IconDef } from './types';

export type { IconCategory, IconDef } from './types';
export { ICON_SIZE } from './types';

/** Loads the icon artwork on demand: a separate chunk, fetched the first time the palette opens. */
export async function loadIcons(): Promise<{ icons: IconDef[]; categories: string[] }> {
  const [base, cloud, infra] = await Promise.all([import('./library'), import('./cloud'), import('./infra')]);
  return {
    icons: [...base.ICONS, ...cloud.CLOUD_ICONS, ...infra.INFRA_ICONS],
    categories: [...base.CATEGORIES, ...cloud.CLOUD_CATEGORIES, ...infra.INFRA_CATEGORIES],
  };
}

const uris = new Map<string, string>();
/** Draw.io's embedded-image form: `data:image/svg+xml,<base64>`. No ";base64" because ';' separates style keys. */
export function iconDataUri(svg: string): string {
  const hit = uris.get(svg);
  if (hit) return hit;
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const uri = `data:image/svg+xml,${btoa(bin)}`;
  uris.set(svg, uri);
  return uri;
}

/** A URI an `<img src>` accepts (the draw.io style form above is not valid there without `;base64`). */
export function iconImgSrc(svg: string): string {
  return iconDataUri(svg).replace('data:image/svg+xml,', 'data:image/svg+xml;base64,');
}
