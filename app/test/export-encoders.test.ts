import { describe, expect, it } from 'vitest';
import { WebmMuxer } from '../src/export/webm';
import { GifEncoder, buildPalette, Histogram, frameDelayCs, lzwEncode } from '../src/export/gif';
import { decodeGif, lzwDecode } from './gif-decode';

/** Tiny deterministic generator so failures reproduce. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

describe('lzwEncode', () => {
  it('round-trips structured, random and table-filling input', () => {
    const rand = rng(7);
    const cases: Uint8Array[] = [
      new Uint8Array(0),
      Uint8Array.of(5),
      new Uint8Array(1000).fill(3),
      Uint8Array.from({ length: 5000 }, () => Math.floor(rand() * 256)), // fills the 4096-entry table and forces clear codes
      Uint8Array.from({ length: 30_000 }, (_, i) => (i % 7 === 0 ? 255 : i % 13)),
      Uint8Array.from({ length: 20_000 }, () => Math.floor(rand() * 4)),
    ];
    for (const data of cases) {
      const back = lzwDecode(lzwEncode(data, 8), 8, data.length);
      expect(Array.from(back)).toEqual(Array.from(data));
    }
  });

  it('round-trips at many lengths (the code-width change can land on any boundary)', () => {
    const rand = rng(99);
    for (let n = 1; n < 700; n += 3) {
      const data = Uint8Array.from({ length: n }, () => Math.floor(rand() * 256));
      expect(Array.from(lzwDecode(lzwEncode(data, 8), 8, n))).toEqual(Array.from(data));
    }
  });
});

function solid(w: number, h: number, rgb: [number, number, number]): Uint8ClampedArray {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) a.set([...rgb, 255], i * 4);
  return a;
}

function paint(a: Uint8ClampedArray, w: number, x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a.set([...rgb, 255], (y * w + x) * 4);
}

describe('GifEncoder', () => {
  const W = 64;
  const H = 40;
  const frames = (n: number) =>
    Array.from({ length: n }, (_, i) => {
      const f = solid(W, H, [255, 255, 255]);
      paint(f, W, 4, 4, 30, 20, [15, 20, 28]); // a box that never moves
      paint(f, W, 5 + i * 4, 30, 10 + i * 4, 35, [34, 197, 94]); // a dot that does
      return f;
    });

  it('keeps flat colours exact, loops, crops later frames to the change and makes unchanged pixels transparent', () => {
    const enc = new GifEncoder({ width: W, height: H });
    const src = frames(5);
    for (const f of src) enc.addSample(f);
    enc.begin();
    src.forEach((f, i) => enc.addFrame(f, frameDelayCs(i, 30)));
    const gif = decodeGif(enc.finish());
    expect(gif.loop).toBe(true);
    expect(gif.frames).toHaveLength(5);
    expect(gif.frames[0]!.box).toEqual({ x: 0, y: 0, w: W, h: H });
    for (let i = 0; i < 5; i++) {
      const f = gif.frames[i]!;
      if (i > 0) {
        expect(f.box.w * f.box.h).toBeLessThan((W * H) / 2);
        expect(f.transparentPixels).toBeGreaterThan(0);
      }
      // Flat colours survive the palette exactly, so the composited frame equals the source.
      expect(Array.from(f.rgba)).toEqual(Array.from(src[i]!));
    }
    expect(gif.frames.reduce((n, f) => n + f.delayCs, 0)).toBe(17); // 3+3+4+3+4
  });

  it('dithers a gradient with 255 colours: close to the source on average', () => {
    const w = 128;
    const h = 64;
    const g = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g.set([x * 2, y * 4, (x + y) % 256, 255], (y * w + x) * 4);
    const enc = new GifEncoder({ width: w, height: h });
    enc.addSample(g);
    enc.begin();
    enc.addFrame(g, 5);
    const out = decodeGif(enc.finish()).frames[0]!.rgba;
    let err = 0;
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) err += Math.abs(out[i * 4 + c]! - g[i * 4 + c]!);
    expect(err / (w * h * 3)).toBeLessThan(10);
  });

  it('an identical frame becomes a 1x1 transparent pixel that keeps the delay', () => {
    const enc = new GifEncoder({ width: 8, height: 8 });
    const a = solid(8, 8, [10, 200, 30]);
    enc.addSample(a);
    enc.begin();
    enc.addFrame(a, 4);
    enc.addFrame(a.slice(), 6);
    const gif = decodeGif(enc.finish());
    expect(gif.frames[1]!.box.w * gif.frames[1]!.box.h).toBe(1);
    expect(gif.frames[1]!.delayCs).toBe(6);
    expect(Array.from(gif.frames[1]!.rgba)).toEqual(Array.from(a));
  });

  it('palette: small colour sets stay exact; a heavy background does not push out a rare colour', () => {
    const h = new Histogram();
    const a = solid(100, 100, [255, 255, 255]);
    paint(a, 100, 0, 0, 2, 2, [220, 30, 40]); // four pixels against 9996
    h.addRgba(a);
    const pal = buildPalette(h);
    const has = (r: number, g: number, b: number) => Array.from({ length: 255 }, (_, i) => pal.subarray(i * 3, i * 3 + 3)).some((p) => p[0] === r && p[1] === g && p[2] === b);
    expect(has(255, 255, 255)).toBe(true);
    expect(has(220, 30, 40)).toBe(true);
  });

  it('rejects misuse', () => {
    expect(() => new GifEncoder({ width: 0, height: 5 })).toThrow();
    const enc = new GifEncoder({ width: 4, height: 4 });
    expect(() => enc.addFrame(new Uint8ClampedArray(64), 1)).toThrow(/begin/);
    enc.addSample(solid(4, 4, [0, 0, 0]));
    enc.begin();
    expect(() => enc.addFrame(new Uint8ClampedArray(8), 1)).toThrow(/size/);
    expect(() => enc.addSample(solid(4, 4, [0, 0, 0]))).toThrow();
  });
});

describe('frameDelayCs', () => {
  it('sums to the clip length', () => {
    for (const fps of [10, 15, 24, 25, 30, 50]) {
      let sum = 0;
      for (let i = 0; i < fps * 10; i++) sum += frameDelayCs(i, fps);
      expect(sum).toBe(1000);
    }
  });
});

interface El {
  id: number;
  /** Offset of the element's id byte. */
  head: number;
  start: number;
  end: number;
}

/** Reads one level of the EBML tree. */
function ebml(b: Uint8Array, from = 0, to = b.length): El[] {
  const out: El[] = [];
  let p = from;
  while (p < to) {
    const head = p;
    let idLen = 1;
    while (idLen < 4 && !(b[p]! & (0x80 >> (idLen - 1)))) idLen++;
    let id = 0;
    for (let i = 0; i < idLen; i++) id = id * 256 + b[p + i]!;
    p += idLen;
    let len = 1;
    while (len < 8 && !(b[p]! & (0x80 >> (len - 1)))) len++;
    let size = b[p]! & (0xff >> len);
    for (let i = 1; i < len; i++) size = size * 256 + b[p + i]!;
    p += len;
    out.push({ id, head, start: p, end: p + size });
    p += size;
  }
  expect(p).toBe(to);
  return out;
}

const uintAt = (b: Uint8Array, e: El) => {
  let v = 0;
  for (let k = e.start; k < e.end; k++) v = v * 256 + b[k]!;
  return v;
};

describe('WebmMuxer', () => {
  it('writes a well-formed file: header, info, one track, clusters at key frames, cues pointing at them', () => {
    const m = new WebmMuxer({ codec: 'vp9', width: 640, height: 360 });
    for (let i = 0; i < 90; i++) m.addChunk(Uint8Array.of(i, 1, 2), i % 30 === 0, i * 33_333, 33_333);
    const file = m.finish();
    const top = ebml(file);
    expect(top.map((e) => e.id)).toEqual([0x1a45dfa3, 0x18538067]);
    const seg = top[1]!;
    const kids = ebml(file, seg.start, seg.end);
    expect(kids.map((e) => e.id)).toEqual([0x1549a966, 0x1654ae6b, 0x1f43b675, 0x1f43b675, 0x1f43b675, 0x1c53bb6b]);
    const cues = kids[kids.length - 1]!;
    const points = ebml(file, cues.start, cues.end);
    expect(points).toHaveLength(3);
    points.forEach((pt, i) => {
      const inner = ebml(file, pt.start, pt.end); // CueTime, CueTrackPositions
      const pos = ebml(file, inner[1]!.start, inner[1]!.end).find((e) => e.id === 0xf1)!;
      expect(seg.start + uintAt(file, pos)).toBe(kids[2 + i]!.head);
    });
    // Duration element: 90 frames at 33.333 ms, last frame starts at 2967 and lasts 33 ms.
    const info = ebml(file, kids[0]!.start, kids[0]!.end).find((e) => e.id === 0x4489)!;
    expect(new DataView(file.buffer, file.byteOffset + info.start, 8).getFloat64(0)).toBe(3000);
    // The first cluster holds 30 SimpleBlocks, the first flagged as a key frame.
    const first = ebml(file, kids[2]!.start, kids[2]!.end);
    expect(first.filter((e) => e.id === 0xa3)).toHaveLength(30);
    expect(file[first[1]!.start + 3]).toBe(0x80);
    expect(file[first[2]!.start + 3]).toBe(0);
    expect(m.frameCount).toBe(90);
  });

  it('rejects an empty file and use after finish; keeps timestamps strictly increasing', () => {
    const m = new WebmMuxer({ codec: 'vp8', width: 2, height: 2 });
    expect(() => m.finish()).toThrow();
    const n = new WebmMuxer({ codec: 'vp8', width: 2, height: 2 });
    n.addChunk(Uint8Array.of(1), true, 0);
    n.addChunk(Uint8Array.of(1), false, 100); // same millisecond
    n.finish();
    expect(() => n.addChunk(Uint8Array.of(1), false, 5000)).toThrow();
    expect(() => new WebmMuxer({ codec: 'vp8', width: 0, height: 2 })).toThrow();
  });
});
