import type { IconDef } from './types';

export type { IconCategory, IconDef } from './types';
export { ICON_SIZE } from './types';

/** Loads the icon artwork on demand: a separate chunk, fetched the first time the palette opens. */
export async function loadIcons(): Promise<{ icons: IconDef[]; categories: string[] }> {
  const { ICONS, CATEGORIES } = await import('./library');
  return { icons: ICONS, categories: CATEGORIES };
}

/** Draw.io's embedded-image form: `data:image/svg+xml,<base64>`. No ";base64" because ';' separates style keys. */
export function iconDataUri(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:image/svg+xml,${btoa(bin)}`;
}
