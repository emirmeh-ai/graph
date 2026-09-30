/** Thin adapter over `@graph/vsdx`. Loaded only when the user exports `.vsdx`; rasterises SVG images on a canvas. */
import { exportVsdx as writeVsdx, type Rasterise } from '@graph/vsdx';
import type { ModelGeometry } from '../engine/DiagramEngine';

export interface VsdxExportInput {
  name: string;
  /** The draw.io file text (all pages). */
  drawio: string;
  /** Absolute geometry of the page the editor shows. */
  geometry: ModelGeometry;
  /** Index of the page `geometry` belongs to, so it is matched to that page and no other. */
  activePage?: number;
}

/** Rasterises one SVG image so it can be embedded as PNG `ForeignData` (browser only, needs canvas). */
const rasterise: Rasterise = async (svg, width, height) => {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available');
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode PNG'))), 'image/png'),
    );
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
};

export async function exportVsdx(input: VsdxExportInput): Promise<{ bytes: Uint8Array; warnings: string[] }> {
  const { bytes, warnings } = await writeVsdx({ ...input, rasterise });
  return { bytes, warnings };
}
