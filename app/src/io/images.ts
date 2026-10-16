import { sanitizeSvg } from '../icons/packs/sanitizeSvg';

/** Largest picture file taken (the plan's cap). The diagram carries it as base64, about a third larger. */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export type ImageKind = 'png' | 'jpeg' | 'svg';

export interface ReadImage {
  kind: ImageKind;
  /** draw.io's embedded form: `data:image/<type>,<base64>`, with no ";base64" because ";" separates style keys. */
  uri: string;
  /** Natural size in px; 0 when the file does not say. */
  width: number;
  height: number;
}

const MIME: Record<ImageKind, string> = { png: 'image/png', jpeg: 'image/jpeg', svg: 'image/svg+xml' };

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (b: Uint8Array, magic: number[]) => magic.every((m, i) => b[i] === m);

/** What the bytes are, by content (a file name or type can say anything). Null when it is not PNG, JPEG or SVG. */
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  if (startsWith(bytes, PNG_MAGIC)) return 'png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  // SVG is text: a BOM, an XML declaration, comments or a DOCTYPE may come before the <svg tag.
  const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 2048));
  return /<svg[\s>]/i.test(head) ? 'svg' : null;
}

function base64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function pngSize(b: Uint8Array): [number, number] {
  // IHDR is the first chunk: width and height are big-endian u32 at offsets 16 and 20.
  if (b.length < 24) return [0, 0];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return [v.getUint32(16), v.getUint32(20)];
}

function jpegSize(b: Uint8Array): [number, number] {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return [0, 0];
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i++; // fill byte
      continue;
    }
    // SOF0..SOF15 hold the frame size, except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return [(b[i + 7]! << 8) | b[i + 8]!, (b[i + 5]! << 8) | b[i + 6]!];
    }
    i += 2 + ((b[i + 2]! << 8) | b[i + 3]!);
  }
  return [0, 0];
}

function svgSize(svg: string): [number, number] {
  const box = /\sviewBox\s*=\s*"\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/i.exec(svg);
  return box ? [Number(box[1]), Number(box[2])] : [0, 0];
}

/**
 * Checks a picture file and turns it into the embedded form a `shape=image` cell carries. PNG and JPEG are recognised by their
 * first bytes and kept as they are. SVG is cleaned first (scripts, event handlers, foreign objects and anything that fetches are
 * removed; see icons/packs/sanitizeSvg). Throws with a reason a user can read.
 */
export function readImage(bytes: Uint8Array): ReadImage {
  if (bytes.byteLength === 0) throw new Error('the file is empty');
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error(`the file is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB`);
  const kind = sniffImage(bytes);
  if (!kind) throw new Error('only PNG, JPEG and SVG pictures can be inserted');
  if (kind === 'svg') {
    const clean = sanitizeSvg(new TextDecoder('utf-8').decode(bytes), { maxBytes: MAX_IMAGE_BYTES });
    if (!clean) throw new Error('the SVG could not be used (it must be a plain drawing with a size or viewBox, no DOCTYPE)');
    const [width, height] = svgSize(clean);
    return { kind, uri: `data:${MIME.svg},${base64(new TextEncoder().encode(clean))}`, width, height };
  }
  const [width, height] = kind === 'png' ? pngSize(bytes) : jpegSize(bytes);
  return { kind, uri: `data:${MIME[kind]},${base64(bytes)}`, width, height };
}

/** The size a new picture is given on the canvas: its own size, shrunk so the longer side is at most `max`, never below 16 px. */
export function fitImage(width: number, height: number, max = 400): { w: number; h: number } {
  if (!(width > 0) || !(height > 0)) return { w: 120, h: 120 };
  const k = Math.min(1, max / Math.max(width, height));
  return { w: Math.max(16, Math.round(width * k)), h: Math.max(16, Math.round(height * k)) };
}

/** Opens the system file picker for one picture. Resolves null when the user cancels. Browser only. */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
