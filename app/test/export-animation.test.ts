import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeWebm, frameCount, assertRange, targetBitrate, type CodecApi, type EncodedChunk, type EncoderConfig, type EncoderLike, type FrameProducer } from '../src/export/video';
import { encodeGif, type GifDeps, type GifWorkerLike } from '../src/export/gifExport';
import type { GifRequest, GifResponse } from '../src/export/gifProtocol';
import { outputSize, describeExport } from '../src/export/animationExport';
import { decodeGif } from './gif-decode';

/** A frame producer that hands out fake bitmaps and counts how many are open. */
function producer(width: number, height: number, onRender?: (t: number, n: number) => void) {
  const state = { opened: 0, closed: 0, times: [] as number[] };
  const source: FrameProducer = {
    width,
    height,
    async renderFrame(t) {
      state.opened++;
      state.times.push(t);
      onRender?.(t, state.opened);
      const bitmap = { width, height, close: () => void state.closed++ };
      return bitmap as unknown as ImageBitmap;
    },
  };
  return { source, state };
}

/** A WebCodecs stand-in: every encode() yields one chunk (a key frame when asked) a tick later. */
function fakeCodec(opts: { unsupported?: string[]; failAt?: number } = {}) {
  const seen = { configs: [] as EncoderConfig[], encoded: 0, keys: 0, closedFrames: 0, closedEncoder: false, timestamps: [] as number[] };
  class FakeEncoder implements EncoderLike {
    state = 'unconfigured';
    encodeQueueSize = 0;
    private readonly waiters: (() => void)[] = [];
    constructor(private readonly init: { output: (c: EncodedChunk) => void; error: (e: Error) => void }) {}
    static async isConfigSupported(config: EncoderConfig) {
      return { supported: !(opts.unsupported ?? []).includes(config.codec) };
    }
    configure(config: EncoderConfig) {
      seen.configs.push(config);
      this.state = 'configured';
    }
    encode(frame: { close(): void }, o?: { keyFrame?: boolean }) {
      const n = ++seen.encoded;
      const ts = (frame as unknown as { timestamp: number }).timestamp;
      seen.timestamps.push(ts);
      if (o?.keyFrame) seen.keys++;
      if (opts.failAt === n) {
        queueMicrotask(() => this.init.error(new Error('encoder exploded')));
        return;
      }
      this.encodeQueueSize++;
      queueMicrotask(() => {
        this.encodeQueueSize--;
        this.init.output({ byteLength: 3, type: o?.keyFrame ? 'key' : 'delta', timestamp: ts, duration: 33_333, copyTo: (d) => d.set([1, 2, 3]) });
        this.waiters.splice(0).forEach((w) => w());
      });
    }
    async flush() {
      await new Promise((r) => setTimeout(r, 0));
    }
    close() {
      this.state = 'closed';
      seen.closedEncoder = true;
    }
    addEventListener(_t: 'dequeue', l: () => void) {
      this.waiters.push(l);
    }
  }
  class FakeFrame {
    constructor(_src: unknown, init: { timestamp: number }) {
      (this as unknown as { timestamp: number }).timestamp = init.timestamp;
    }
    close() {
      seen.closedFrames++;
    }
  }
  return { api: { VideoEncoder: FakeEncoder, VideoFrame: FakeFrame } as unknown as CodecApi, seen };
}

describe('range checks', () => {
  it('counts frames and rejects bad ranges', () => {
    expect(frameCount({ start: 0, duration: 10, fps: 30 })).toBe(300);
    expect(() => assertRange({ start: 0, duration: 0, fps: 30 })).toThrow();
    expect(() => assertRange({ start: -1, duration: 5, fps: 30 })).toThrow();
    expect(() => assertRange({ start: 0, duration: 5, fps: 0 })).toThrow();
    expect(() => assertRange({ start: 0, duration: 600, fps: 60 })).toThrow(/Too many/);
    expect(targetBitrate(1920, 1080, 30)).toBeGreaterThan(1_000_000);
  });
});

describe('encodeWebm', () => {
  it('encodes every frame at its time, key frames every two seconds, closes every bitmap and frame, and returns a WebM', async () => {
    const { source, state } = producer(320, 180);
    const { api, seen } = fakeCodec();
    const progress: number[] = [];
    const out = await encodeWebm(source, { start: 2, duration: 3, fps: 10 }, { onProgress: (d) => progress.push(d) }, api);
    expect(out.mime).toBe('video/webm');
    expect(out.ext).toBe('webm');
    expect(state.times).toHaveLength(30);
    expect(state.times[0]).toBe(2);
    expect(state.times[29]).toBeCloseTo(4.9, 6);
    expect(seen.encoded).toBe(30);
    expect(seen.keys).toBe(2); // frames 0 and 20
    expect(seen.timestamps[10]).toBe(1_000_000);
    expect(state.opened).toBe(state.closed);
    expect(seen.closedFrames).toBe(30);
    expect(seen.closedEncoder).toBe(true);
    expect(seen.configs[0]!.codec).toBe('vp09.00.10.08');
    expect(progress[progress.length - 1]).toBe(30);
    const bytes = new Uint8Array(await out.blob.arrayBuffer());
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
  });

  it('falls back to VP8 when VP9 is not offered, and throws when nothing is', async () => {
    const vp8 = fakeCodec({ unsupported: ['vp09.00.10.08'] });
    await encodeWebm(producer(64, 64).source, { start: 0, duration: 0.5, fps: 10 }, {}, vp8.api);
    expect(vp8.seen.configs[0]!.codec).toBe('vp8');
    const none = fakeCodec({ unsupported: ['vp09.00.10.08', 'vp8'] });
    await expect(encodeWebm(producer(64, 64).source, { start: 0, duration: 1, fps: 10 }, {}, none.api)).rejects.toThrow(/no video encoder/);
    await expect(encodeWebm(producer(64, 64).source, { start: 0, duration: 1, fps: 10 }, {}, null)).rejects.toThrow(/WebCodecs/);
  });

  it('cancel stops rendering, closes the open bitmap and the encoder, and rejects with an AbortError', async () => {
    const ctl = new AbortController();
    const { source, state } = producer(64, 64, (_t, n) => n === 7 && ctl.abort());
    const { api, seen } = fakeCodec();
    await expect(encodeWebm(source, { start: 0, duration: 10, fps: 30 }, { signal: ctl.signal }, api)).rejects.toMatchObject({ name: 'AbortError' });
    expect(state.opened).toBeLessThan(12);
    expect(state.opened).toBe(state.closed);
    expect(seen.closedEncoder).toBe(true);
    expect(seen.closedFrames).toBe(seen.encoded);
  });

  it('an already-aborted signal renders nothing', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const { source, state } = producer(64, 64);
    await expect(encodeWebm(source, { start: 0, duration: 1, fps: 10 }, { signal: ctl.signal }, fakeCodec().api)).rejects.toMatchObject({ name: 'AbortError' });
    expect(state.opened).toBe(0);
  });

  it('an encoder error surfaces and still releases everything', async () => {
    const { source, state } = producer(64, 64);
    const { api, seen } = fakeCodec({ failAt: 5 });
    await expect(encodeWebm(source, { start: 0, duration: 5, fps: 10 }, {}, api)).rejects.toThrow('encoder exploded');
    expect(state.opened).toBe(state.closed);
    expect(seen.closedEncoder).toBe(true);
  });
});

/** Runs the real worker module in-process: `self` is stubbed before it is imported. */
async function inProcessWorker(): Promise<{ make: () => GifWorkerLike; terminated: () => number }> {
  const g = globalThis as unknown as { self?: unknown };
  const realSelf = g.self;
  const scope: { onmessage: ((e: { data: GifRequest }) => void) | null; postMessage(m: GifResponse, t?: Transferable[]): void } = { onmessage: null, postMessage: () => {} };
  g.self = scope;
  vi.resetModules();
  await import('../src/export/gif.worker');
  g.self = realSelf;
  let terminated = 0;
  const make = (): GifWorkerLike => {
    const w: GifWorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage(message) {
        setTimeout(() => scope.onmessage?.({ data: message }), 0);
      },
      terminate() {
        terminated++;
      },
    };
    scope.postMessage = (m) => setTimeout(() => w.onmessage?.({ data: m } as MessageEvent<GifResponse>), 0);
    return w;
  };
  return { make, terminated: () => terminated };
}

describe('encodeGif', () => {
  afterEach(() => vi.restoreAllMocks());

  const W = 48;
  const H = 32;
  /** Pixels of the frame at time t: a moving green dot over a dark box on white. */
  const pixelsAt = (t: number): Uint8ClampedArray => {
    const a = new Uint8ClampedArray(W * H * 4).fill(255);
    const set = (x: number, y: number, rgb: number[]) => a.set([...rgb, 255], (y * W + x) * 4);
    for (let y = 4; y < 14; y++) for (let x = 4; x < 20; x++) set(x, y, [15, 20, 28]);
    const dx = Math.round(t * 20);
    for (let y = 20; y < 26; y++) for (let x = dx; x < dx + 5; x++) set(x, y, [34, 197, 94]);
    return a;
  };
  const deps = (make: () => GifWorkerLike, bufs: { n: number }): GifDeps => ({
    makeWorker: make,
    readPixels(bitmap) {
      bufs.n++;
      return pixelsAt((bitmap as unknown as { t: number }).t).buffer as ArrayBuffer;
    },
  });
  const timedProducer = () => {
    const state = { opened: 0, closed: 0 };
    const source: FrameProducer = {
      width: W,
      height: H,
      async renderFrame(t) {
        state.opened++;
        return { width: W, height: H, t, close: () => void state.closed++ } as unknown as ImageBitmap;
      },
    };
    return { source, state };
  };

  it('produces a looping GIF whose frames equal the rendered frames, with the right delays, and closes every bitmap', async () => {
    const worker = await inProcessWorker();
    const { source, state } = timedProducer();
    const bufs = { n: 0 };
    const progress: number[] = [];
    const out = await encodeGif(source, { start: 0, duration: 1, fps: 10 }, { onProgress: (d) => progress.push(d) }, {}, deps(worker.make, bufs));
    expect(out).toMatchObject({ mime: 'image/gif', ext: 'gif' });
    const gif = decodeGif(new Uint8Array(await out.blob.arrayBuffer()));
    expect(gif.loop).toBe(true);
    expect(gif.frames).toHaveLength(10);
    expect(gif.frames.reduce((n, f) => n + f.delayCs, 0)).toBe(100);
    gif.frames.forEach((f, i) => expect(Array.from(f.rgba)).toEqual(Array.from(pixelsAt(i / 10))));
    expect(state.opened).toBe(state.closed);
    expect(state.opened).toBe(10 + 8); // frames plus the palette samples
    expect(progress[progress.length - 1]).toBe(10);
    expect(worker.terminated()).toBe(1);
  });

  it('cancel terminates the worker, closes bitmaps and rejects with an AbortError', async () => {
    const worker = await inProcessWorker();
    const ctl = new AbortController();
    const { source, state } = timedProducer();
    const bufs = { n: 0 };
    const d = deps(worker.make, bufs);
    const p = encodeGif(source, { start: 0, duration: 4, fps: 10 }, { signal: ctl.signal, onProgress: (done) => done === 5 && ctl.abort() }, {}, d);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.terminated()).toBe(1);
    expect(state.opened).toBe(state.closed);
    expect(bufs.n).toBeLessThan(8 + 40);
  });

  it('a failing worker rejects with its message', async () => {
    const { source } = timedProducer();
    const w: GifWorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage() {
        setTimeout(() => w.onmessage?.({ data: { type: 'error', message: 'out of memory' } } as MessageEvent<GifResponse>), 0);
      },
      terminate() {},
    };
    await expect(encodeGif(source, { start: 0, duration: 1, fps: 10 }, {}, {}, { makeWorker: () => w, readPixels: () => new ArrayBuffer(W * H * 4) })).rejects.toThrow('out of memory');
  });

  it('rejects more than 50 fps', async () => {
    await expect(encodeGif(timedProducer().source, { start: 0, duration: 1, fps: 60 })).rejects.toThrow(/50/);
  });
});

describe('output size', () => {
  it('fits the diagram in the 16:9 box, stays even and capped; wide fills the box', () => {
    expect(outputSize({ width: 800, height: 400 }, 1080)).toEqual({ width: 1920, height: 960 });
    expect(outputSize({ width: 400, height: 800 }, 720)).toEqual({ width: 360, height: 720 });
    expect(outputSize({ width: 5000, height: 100 }, 1080)).toEqual({ width: 1920, height: 38 });
    expect(outputSize({ width: 800, height: 400 }, 1080, 'wide')).toEqual({ width: 1920, height: 1080 });
    const huge = outputSize({ width: 100_000, height: 100 }, 1080);
    expect(Math.max(huge.width, huge.height)).toBeLessThanOrEqual(4096);
    expect(huge.width % 2).toBe(0);
    expect(huge.height % 2).toBe(0);
  });

  it('describes the export, with a GIF size estimate only for GIF', () => {
    const o = { format: 'gif' as const, fps: 15, height: 720, start: 0, duration: 10 };
    const d = describeExport({ width: 1600, height: 900 }, o);
    expect(d).toMatchObject({ width: 1280, height: 720, frames: 150 });
    expect(d.gif!.high).toBeGreaterThan(d.gif!.low);
    expect(describeExport({ width: 1600, height: 900 }, { ...o, format: 'webm' }).gif).toBeNull();
  });
});
