/** Small, eager types shared by the engine and the palette. The icon artwork itself lives in library.ts (lazy). */

export type IconCategory =
  | 'Network'
  | 'Compute & storage'
  | 'Security'
  | 'Cloud architecture'
  | 'Endpoints'
  | 'Cloud compute'
  | 'Cloud data & storage'
  | 'Cloud networking'
  | 'Cloud security & ops'
  | 'Cloud integration'
  | 'Cloud analytics & AI'
  | 'Datacenter'
  | 'Edge & IoT'
  | 'Endpoints & telecom';

export interface IconDef {
  id: string;
  label: string;
  /** A built-in IconCategory, or the free-form category of an imported pack. */
  category: string;
  /** Set for icons from an imported pack: the pack id. Built-in icons have none. Pack artwork is never modified. */
  pack?: string;
  tags: string[];
  /** Device role written to the `role` attribute on insertion (one of the properties panel's roles), when the icon implies one. */
  role?: string;
  /** Standalone 48x48 SVG document. Original artwork; no external references. */
  svg: string;
}

export const ICON_SIZE = 60;
