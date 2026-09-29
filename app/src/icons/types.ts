/** Small, eager types shared by the engine and the palette. The icon artwork itself lives in library.ts (lazy). */

export type IconCategory = 'Network' | 'Compute & storage' | 'Security' | 'Cloud architecture' | 'Endpoints';

export interface IconDef {
  id: string;
  label: string;
  category: IconCategory;
  tags: string[];
  /** Device role written to the `role` attribute on insertion (one of the properties panel's roles), when the icon implies one. */
  role?: string;
  /** Standalone 48x48 SVG document. Original artwork; no external references. */
  svg: string;
}

export const ICON_SIZE = 60;
