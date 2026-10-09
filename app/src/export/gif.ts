/**
 * Animated GIF encoder (work package 3c-3), own code, no dependency. Runs inside `gif.worker.ts`; kept free of worker globals so
 * unit tests can drive it directly.
 *
 * - One global palette of 255 colours (index 255 is the transparent colour), built by median cut from a few sample frames:
 *   `addSample()` for each sample, then `begin()`. Histogram weights are square roots of the counts, so the huge white
 *   background does not squeeze the small coloured dots out of the palette; palette entries are averages of the true pixels,
 *   so flat colours (white, black, a flow colour) survive exactly.
 * - Floyd-Steinberg error diffusion, serpentine-free (left to right), only over pixels that changed since the previous frame.
 * - Delta frames: a frame is cropped to the box that changed and unchanged pixels are the transparent index with "do not
 *   dispose", so a mostly static diagram costs little. The first frame is complete.
 */

/** Palette colours; the last of 256 table entries is the transparent index. */
const COLOURS = 255;
const TRANSPARENT = 255;
/** Histogram resolution: 5 bits per channel. */
const KEY_BITS = 5;
const KEYS = 1 << (KEY_BITS * 3);

const expand5 = (v: number) => (v << 3) | (v >> 2);

export class Histogram {
  readonly count = new Float64Array(KEYS);
  readonly sum = new Float64Array(KEYS * 3);

  addRgba(rgba: Uint8ClampedArray | Uint8Array, stride = 1): void {
    const n = rgba.length >> 2;
    for (let i = 0; i < n; i += stride) {
      const p = i << 2;
      if (rgba[p + 3]! < 128) continue;
      const r = rgba[p]!;
      const g = rgba[p + 1]!;
      const b = rgba[p + 2]!;
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      this.count[key]!++;
      const s = key * 3;
      this.sum[s]! += r;
      this.sum[s + 1]! += g;
      this.sum[s + 2]! += b;
    }
  }
}

interface Bin {
  key: number;
  w: number;
  n: number;
  r: number;
  g: number;
  b: number;
}

interface Box {
  bins: Bin[];
  weight: number;
  channel: number;
  range: number;
}

function measure(bins: Bin[]): Box {
  let lo = [255, 255, 255];
  let hi = [0, 0, 0];
  let weight = 0;
  for (const b of bins) {
    const c = [b.key >> 10, (b.key >> 5) & 31, b.key & 31];
    for (let k = 0; k < 3; k++) {
      if (c[k]! < lo[k]!) lo[k] = c[k]!;
      if (c[k]! > hi[k]!) hi[k] = c[k]!;
    }
    weight += b.w;
  }
  let channel = 0;
  let range = -1;
  for (let k = 0; k < 3; k++) {
    // Green counts a little more: the eye is most sensitive there.
    const r = (hi[k]! - lo[k]!) * (k === 1 ? 1.2 : 1);
    if (r > range) {
      range = r;
      channel = k;
    }
  }
  return { bins, weight, channel, range };
}

/** Median cut over the histogram. Returns up to `COLOURS` RGB triples. */
export function buildPalette(hist: Histogram): Uint8Array {
  const bins: Bin[] = [];
  for (let key = 0; key < KEYS; key++) {
    const n = hist.count[key]!;
    if (!n) continue;
    const s = key * 3;
    bins.push({ key, w: Math.sqrt(n), n, r: hist.sum[s]!, g: hist.sum[s + 1]!, b: hist.sum[s + 2]! });
  }
  if (bins.length === 0) bins.push({ key: 0, w: 1, n: 1, r: 255, g: 255, b: 255 });
  const boxes: Box[] = [measure(bins)];
  while (boxes.length < COLOURS) {
    // Split the box with the most to gain: wide in colour and heavy.
    let at = -1;
    let best = 0;
    for (let i = 0; i < boxes.length; i++) {
      const bx = boxes[i]!;
      if (bx.bins.length < 2 || bx.range <= 0) continue;
      const score = bx.range * Math.sqrt(bx.weight);
      if (score > best) {
        best = score;
        at = i;
      }
    }
    if (at < 0) break;
    const box = boxes[at]!;
    const shift = box.channel === 0 ? 10 : box.channel === 1 ? 5 : 0;
    const sorted = box.bins.slice().sort((a, b) => ((a.key >> shift) & 31) - ((b.key >> shift) & 31));
    let acc = 0;
    let cut = 1;
    for (let i = 0; i < sorted.length - 1; i++) {
      acc += sorted[i]!.w;
      cut = i + 1;
      if (acc >= box.weight / 2) break;
    }
    boxes[at] = measure(sorted.slice(0, cut));
    boxes.push(measure(sorted.slice(cut)));
  }
  const out = new Uint8Array(256 * 3);
  boxes.forEach((bx, i) => {
    let n = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    for (const bin of bx.bins) {
      n += bin.n;
      r += bin.r;
      g += bin.g;
      b += bin.b;
    }
    out[i * 3] = Math.round(r / n);
    out[i * 3 + 1] = Math.round(g / n);
    out[i * 3 + 2] = Math.round(b / n);
  });
  return out;
}

/** Writes bytes into a growable buffer. */
class Bytes {
  private buf = new Uint8Array(1 << 16);
  length = 0;
  private room(n: number) {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
  }
  byte(v: number) {
    this.room(1);
    this.buf[this.length++] = v;
  }
  u16(v: number) {
    this.byte(v & 255);
    this.byte(v >> 8);
  }
  bytes(src: ArrayLike<number>) {
    this.room(src.length);
    this.buf.set(src as ArrayLike<number> as Uint8Array, this.length);
    this.length += src.length;
  }
  ascii(s: string) {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
  }
  result(): Uint8Array {
    return this.buf.slice(0, this.length);
  }
}

/** GIF LZW (variable width codes, 12 bits at most), as the table-resetting scheme every decoder expects. Returns the code stream bytes. */
export function lzwEncode(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const out = new Bytes();
  let cur = 0;
  let shift = 0;
  const emit = (code: number, size: number) => {
    cur |= code << shift;
    shift += size;
    while (shift >= 8) {
      out.byte(cur & 255);
      cur >>>= 8;
      shift -= 8;
    }
  };
  // Open-addressing table: key = (prefix code << 8) | next byte. Always cleared together with the code table.
  const SIZE = 1 << 14;
  const keys = new Int32Array(SIZE).fill(-1);
  const vals = new Int16Array(SIZE);
  let next = eoi + 1;
  let size = minCodeSize + 1;
  emit(clear, size);
  if (indices.length === 0) {
    emit(eoi, size);
    if (shift > 0) out.byte(cur & 255);
    return out.result();
  }
  let prefix = indices[0]!;
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]!;
    const key = (prefix << 8) | k;
    let h = Math.imul(key, 0x9e3779b1) >>> 18; // 14 bits
    while (keys[h] !== -1 && keys[h] !== key) h = (h + 1) & (SIZE - 1);
    if (keys[h] === key) {
      prefix = vals[h]!;
      continue;
    }
    emit(prefix, size);
    if (next === 4096) {
      emit(clear, size);
      keys.fill(-1);
      next = eoi + 1;
      size = minCodeSize + 1;
    } else {
      if (next >= 1 << size) size++;
      keys[h] = key;
      vals[h] = next++;
    }
    prefix = k;
  }
  emit(prefix, size);
  // The decoder adds one entry for the code just read, which can widen the code that follows.
  if (next < 4096 && next >= 1 << size) size++;
  emit(eoi, size);
  if (shift > 0) out.byte(cur & 255);
  return out.result();
}

function subBlocks(out: Bytes, data: Uint8Array): void {
  for (let at = 0; at < data.length; at += 255) {
    const n = Math.min(255, data.length - at);
    out.byte(n);
    out.bytes(data.subarray(at, at + n));
  }
  out.byte(0);
}

export interface GifOptions {
  width: number;
  height: number;
  /** Dither with Floyd-Steinberg (default true). */
  dither?: boolean;
  /** Most bytes the finished file may reach (default 512 MB). */
  maxBytes?: number;
}

export const DEFAULT_GIF_MAX_BYTES = 512 * 1024 * 1024;

export class GifEncoder {
  private readonly hist = new Histogram();
  private palette: Uint8Array | null = null;
  private lut: Int16Array | null = null;
  private readonly out = new Bytes();
  private prev: Uint32Array | null = null;
  private frames = 0;
  private readonly dither: boolean;

  constructor(private readonly opts: GifOptions) {
    const { width, height } = opts;
    if (!(width >= 1 && height >= 1 && width <= 65535 && height <= 65535)) throw new Error('GIF size is out of range');
    this.dither = opts.dither !== false;
  }

  get frameCount(): number {
    return this.frames;
  }

  /** Adds a frame's colours to the palette statistics (before `begin`). Large frames are subsampled. */
  addSample(rgba: Uint8ClampedArray | Uint8Array): void {
    if (this.palette) throw new Error('Samples must come before begin()');
    this.hist.addRgba(rgba, rgba.length > 4_000_000 ? 3 : 1);
  }

  /** Fixes the palette and writes the header. */
  begin(): void {
    if (this.palette) throw new Error('begin() was already called');
    const palette = buildPalette(this.hist);
    this.palette = palette;
    this.lut = new Int16Array(KEYS).fill(-1);
    const { out } = this;
    out.ascii('GIF89a');
    out.u16(this.opts.width);
    out.u16(this.opts.height);
    out.byte(0xf7); // global table, 8 bits of colour resolution, 256 entries
    out.byte(0); // background
    out.byte(0); // pixel aspect
    out.bytes(palette);
    // Loop forever.
    out.byte(0x21);
    out.byte(0xff);
    out.byte(11);
    out.ascii('NETSCAPE2.0');
    out.byte(3);
    out.byte(1);
    out.u16(0);
    out.byte(0);
  }

  /** Nearest palette index for a colour (cached per 15-bit key). */
  private nearest(r: number, g: number, b: number): number {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const lut = this.lut!;
    const hit = lut[key]!;
    if (hit >= 0) return hit;
    // Compare against the bin centre so every pixel of a bin maps alike.
    const cr = expand5(r >> 3);
    const cg = expand5(g >> 3);
    const cb = expand5(b >> 3);
    const pal = this.palette!;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < COLOURS; i++) {
      const dr = pal[i * 3]! - cr;
      const dg = pal[i * 3 + 1]! - cg;
      const db = pal[i * 3 + 2]! - cb;
      const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (d < bestD) {
        bestD = d;
        best = i;
        if (d === 0) break;
      }
    }
    lut[key] = best;
    return best;
  }

  /** Adds one frame. `delayCs` is the display time in hundredths of a second (browsers show anything under 2 as 10). */
  addFrame(rgba: Uint8ClampedArray | Uint8Array, delayCs: number): void {
    if (!this.palette) throw new Error('Call begin() before addFrame()');
    const { width, height } = this.opts;
    if (rgba.length !== width * height * 4) throw new Error('Frame does not match the GIF size');
    const px = new Uint32Array(rgba.buffer, rgba.byteOffset, width * height);
    const prev = this.prev;
    let x0 = 0;
    let y0 = 0;
    let x1 = width - 1;
    let y1 = height - 1;
    if (prev) {
      x0 = width;
      y0 = height;
      x1 = -1;
      y1 = -1;
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          if (px[row + x] !== prev[row + x]) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      // Nothing changed: a 1x1 transparent pixel keeps the delay.
      if (x1 < 0) {
        x0 = x1 = 0;
        y0 = y1 = 0;
      }
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const idx = new Uint8Array(w * h);
    const dither = this.dither;
    // Error rows (R, G, B) for the current and next line, with a pixel of padding on each side.
    let errNow = new Int16Array((w + 2) * 3);
    let errNext = new Int16Array((w + 2) * 3);
    const pal = this.palette;
    for (let y = 0; y < h; y++) {
      const src = (y0 + y) * width + x0;
      for (let x = 0; x < w; x++) {
        const o = y * w + x;
        if (prev && px[src + x] === prev[src + x]) {
          idx[o] = TRANSPARENT;
          continue;
        }
        const p = (src + x) << 2;
        let r = rgba[p]!;
        let g = rgba[p + 1]!;
        let b = rgba[p + 2]!;
        if (rgba[p + 3]! < 128) {
          // Fully transparent source pixels do not occur in exports (white background); show white.
          r = g = b = 255;
        }
        const e = (x + 1) * 3;
        if (dither) {
          r = clamp(r + (errNow[e]! >> 4));
          g = clamp(g + (errNow[e + 1]! >> 4));
          b = clamp(b + (errNow[e + 2]! >> 4));
        }
        const i = this.nearest(r, g, b);
        idx[o] = i;
        if (dither) {
          const er = r - pal[i * 3]!;
          const eg = g - pal[i * 3 + 1]!;
          const eb = b - pal[i * 3 + 2]!;
          if (er | eg | eb) {
            // 7/16 right, 3/16 below-left, 5/16 below, 1/16 below-right; the rows hold sixteenths.
            errNow[e + 3]! += er * 7;
            errNow[e + 4]! += eg * 7;
            errNow[e + 5]! += eb * 7;
            errNext[e - 3]! += er * 3;
            errNext[e - 2]! += eg * 3;
            errNext[e - 1]! += eb * 3;
            errNext[e]! += er * 5;
            errNext[e + 1]! += eg * 5;
            errNext[e + 2]! += eb * 5;
            errNext[e + 3]! += er;
            errNext[e + 4]! += eg;
            errNext[e + 5]! += eb;
          }
        }
      }
      if (dither) {
        const t = errNow;
        errNow = errNext;
        errNext = t;
        errNext.fill(0);
      }
    }
    const { out } = this;
    // Graphic control extension: leave the frame in place, index 255 transparent.
    out.byte(0x21);
    out.byte(0xf9);
    out.byte(4);
    out.byte((1 << 2) | 1);
    out.u16(Math.max(0, Math.round(delayCs)));
    out.byte(TRANSPARENT);
    out.byte(0);
    out.byte(0x2c);
    out.u16(x0);
    out.u16(y0);
    out.u16(w);
    out.u16(h);
    out.byte(0);
    out.byte(8);
    subBlocks(out, lzwEncode(idx, 8));
    // Remember the source of this frame for the next delta. Copy: the caller may reuse the buffer.
    this.prev = new Uint32Array(px);
    this.frames++;
    if (out.length > (this.opts.maxBytes ?? DEFAULT_GIF_MAX_BYTES)) throw new Error('The GIF is too large; shorten it, lower the resolution or the frame rate');
  }

  finish(): Uint8Array {
    if (!this.palette) throw new Error('No frames were added');
    this.out.byte(0x3b);
    return this.out.result();
  }
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Delay in hundredths of a second for frame `i` at `fps`, spread so the total length stays right (3,3,4 at 30 fps). */
export function frameDelayCs(i: number, fps: number): number {
  return Math.round(((i + 1) * 100) / fps) - Math.round((i * 100) / fps);
}
