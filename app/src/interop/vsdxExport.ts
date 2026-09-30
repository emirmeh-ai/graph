/** Lazy stub: the real exporter (packages/vsdx) replaces this body. Loaded only when the user exports `.vsdx`. */
import type { ModelGeometry } from '../engine/DiagramEngine';

export interface VsdxExportInput {
  name: string;
  /** The draw.io file text (all pages). */
  drawio: string;
  /** Absolute geometry of the page the editor shows. */
  geometry: ModelGeometry;
}

export async function exportVsdx(input: VsdxExportInput): Promise<Uint8Array> {
  void input;
  throw new Error('vsdx export: not implemented');
}
