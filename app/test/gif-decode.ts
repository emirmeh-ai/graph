/** A small GIF decoder for tests: returns composited RGBA frames (transparent pixels keep the previous frame). */
export interface DecodedGif {
  width: number;
  height: number;
  loop: boolean;
  frames: { rgba: Uint8Array; delayCs: number; box: { x: number; y: number; w: number; h: number }; transparentPixels: number }[];
}

export function lzwDecode(data: Uint8Array, minCode: number, count: number): Uint8Array {
  const clear = 1 << minCode;
  const eoi = clear + 1;
  const out = new Uint8Array(count);
  let n = 0;
  let size = minCode + 1;
  let prefix: number[] = [];
  let suffix: number[] = [];
  let next = eoi + 1;
  const reset = () => {
    prefix = [];
    suffix = [];
    next = eoi + 1;
    size = minCode + 1;
  };
  const expand = (code: number): number[] => {
    const seq: number[] = [];
    let c = code;
    while (c >= clear + 2) {
      seq.push(suffix[c]!);
      c = prefix[c]!;
    }
    seq.push(c);
    return seq.reverse();
  };
  let bits = 0;
  let acc = 0;
  let pos = 0;
  let prev = -1;
  for (;;) {
    while (bits < size) {
      if (pos >= data.length) throw new Error('LZW data ended early');
      acc |= data[pos++]! << bits;
      bits += 8;
    }
    const code = acc & ((1 << size) - 1);
    acc >>>= size;
    bits -= size;
    if (code === clear) {
      reset();
      prev = -1;
      continue;
    }
    if (code === eoi) break;
    let seq: number[];
    if (prev === -1) seq = [code];
    else if (code < next) {
      seq = expand(code);
      prefix[next] = prev;
      suffix[next] = seq[0]!;
      next++;
    } else if (code === next) {
      const p = expand(prev);
      seq = [...p, p[0]!];
      prefix[next] = prev;
      suffix[next] = p[0]!;
      next++;
    } else throw new Error(`bad LZW code ${code} (next ${next})`);
    for (const v of seq) if (n < count) out[n++] = v;
    prev = code;
    if (next === 1 << size && size < 12) size++;
  }
  if (n !== count) throw new Error(`LZW produced ${n} of ${count}`);
  return out;
}

export function decodeGif(b: Uint8Array): DecodedGif {
  const sig = String.fromCharCode(...b.subarray(0, 6));
  if (sig !== 'GIF89a') throw new Error('not a GIF89a');
  const u16 = (i: number) => b[i]! | (b[i + 1]! << 8);
  const width = u16(6);
  const height = u16(8);
  const packed = b[10]!;
  let at = 13;
  const palette = new Uint8Array(256 * 3);
  if (packed & 0x80) {
    const n = 1 << ((packed & 7) + 1);
    palette.set(b.subarray(at, at + n * 3));
    at += n * 3;
  }
  const canvas = new Uint8Array(width * height * 4);
  const out: DecodedGif = { width, height, loop: false, frames: [] };
  let delay = 0;
  let transparent = -1;
  for (;;) {
    const tag = b[at++]!;
    if (tag === 0x3b) break;
    if (tag === 0x21) {
      const label = b[at++]!;
      if (label === 0xf9) {
        const flags = b[at + 1]!;
        delay = u16(at + 2);
        transparent = flags & 1 ? b[at + 4]! : -1;
      } else if (label === 0xff) {
        if (String.fromCharCode(...b.subarray(at + 1, at + 12)) === 'NETSCAPE2.0') out.loop = true;
      }
      while (b[at]! !== 0) at += b[at]! + 1;
      at++;
      continue;
    }
    if (tag !== 0x2c) throw new Error(`unexpected block 0x${tag.toString(16)} at ${at - 1}`);
    const x = u16(at);
    const y = u16(at + 2);
    const w = u16(at + 4);
    const h = u16(at + 6);
    const ipacked = b[at + 8]!;
    if (ipacked & 0x80) throw new Error('local tables are not used here');
    at += 9;
    const minCode = b[at++]!;
    const chunks: number[] = [];
    while (b[at]! !== 0) {
      const n = b[at++]!;
      for (let i = 0; i < n; i++) chunks.push(b[at++]!);
    }
    at++;
    const idx = lzwDecode(Uint8Array.from(chunks), minCode, w * h);
    let transparentPixels = 0;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const v = idx[j * w + i]!;
        if (v === transparent) {
          transparentPixels++;
          continue;
        }
        const o = ((y + j) * width + x + i) * 4;
        canvas[o] = palette[v * 3]!;
        canvas[o + 1] = palette[v * 3 + 1]!;
        canvas[o + 2] = palette[v * 3 + 2]!;
        canvas[o + 3] = 255;
      }
    out.frames.push({ rgba: canvas.slice(), delayCs: delay, box: { x, y, w, h }, transparentPixels });
  }
  return out;
}
