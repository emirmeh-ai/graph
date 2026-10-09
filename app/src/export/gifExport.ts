import { abortError, assertRange, frameCount, type ExportResult, type ExportRun, type FrameProducer, type TimeRange } from './video';
import { frameDelayCs } from './gif';
import type { GifRequest, GifResponse } from './gifProtocol';

/**
 * GIF export (work package 3c-3): frames are rendered on this thread, read back as RGBA and handed to a worker as transferred
 * buffers. A few frames spread over the range are sent first so the worker can build one palette that covers the colours that
 * appear later (the moving dots); then every frame is encoded as a delta against the previous one.
 */

/** The slice of a Worker the exporter uses. */
export interface GifWorkerLike {
  postMessage(message: GifRequest, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<GifResponse>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

export interface GifDeps {
  makeWorker(): GifWorkerLike;
  /** RGBA pixels of a bitmap at its own size; the buffer is handed over to the worker. */
  readPixels(bitmap: ImageBitmap): ArrayBuffer;
}

let scratch: { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null = null;

const browserDeps: GifDeps = {
  makeWorker: () => new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' }) as unknown as GifWorkerLike,
  readPixels(bitmap) {
    if (!scratch || scratch.canvas.width !== bitmap.width || scratch.canvas.height !== bitmap.height) {
      const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bitmap.width, bitmap.height) : Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas is not available');
      scratch = { canvas, ctx };
    }
    scratch.ctx.clearRect(0, 0, bitmap.width, bitmap.height);
    scratch.ctx.drawImage(bitmap, 0, 0);
    return scratch.ctx.getImageData(0, 0, bitmap.width, bitmap.height).data.buffer as ArrayBuffer;
  },
};

/** Frees the readback canvas (a large canvas holds its pixel memory until it is collected). */
function releaseScratch(): void {
  if (!scratch) return;
  scratch.canvas.width = 0;
  scratch.canvas.height = 0;
  scratch = null;
}

/** How many frames are sent for palette statistics. */
export const PALETTE_SAMPLES = 8;
/** Frames the worker may be behind by. */
const IN_FLIGHT = 2;

/** Rough size of the finished file before it is made: delta frames of a diagram stay small, full-frame motion does not. */
export function estimateGifBytes(width: number, height: number, frames: number): { low: number; high: number } {
  const px = width * height;
  return { low: Math.round(px * 0.01 * frames), high: Math.round(px * 0.06 * frames) };
}

export async function encodeGif(source: FrameProducer, range: TimeRange, run: ExportRun = {}, opts: { dither?: boolean } = {}, deps: GifDeps = browserDeps): Promise<ExportResult> {
  assertRange(range);
  if (range.fps > 50) throw new Error('GIF supports at most 50 frames per second');
  const { width, height } = source;
  const total = frameCount(range);
  const worker = deps.makeWorker();

  const state: { failure: Error | null } = { failure: null };
  let pending: { resolve(m: GifResponse): void; reject(e: Error): void } | null = null;
  let frameWaiters: { n: number; resolve(): void }[] = [];
  let framesDone = 0;
  const result: { bytes: ArrayBuffer | null } = { bytes: null };
  const fail = (e: Error) => {
    state.failure = e;
    pending?.reject(e);
    pending = null;
    frameWaiters.forEach((w) => w.resolve());
    frameWaiters = [];
  };
  const onAbort = () => fail(abortError());
  run.signal?.addEventListener('abort', onAbort);
  worker.onerror = (e) => fail(new Error(e.message || 'The GIF worker failed'));
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'error') fail(new Error(m.message));
    else if (m.type === 'frameDone') {
      framesDone = m.n;
      frameWaiters = frameWaiters.filter((w) => (framesDone >= w.n ? (w.resolve(), false) : true));
      run.onProgress?.(framesDone, total);
    } else if (m.type === 'done') {
      result.bytes = m.bytes;
      pending?.resolve(m);
      pending = null;
    } else {
      pending?.resolve(m);
      pending = null;
    }
  };
  const call = (message: GifRequest, transfer: Transferable[] = []) =>
    new Promise<GifResponse>((resolve, reject) => {
      if (state.failure) return reject(state.failure);
      pending = { resolve, reject };
      worker.postMessage(message, transfer);
    });
  const check = () => {
    if (run.signal?.aborted) throw abortError();
    if (state.failure) throw state.failure;
  };
  const renderPixels = async (t: number): Promise<ArrayBuffer> => {
    const bitmap = await source.renderFrame(t);
    try {
      return deps.readPixels(bitmap);
    } finally {
      bitmap.close();
    }
  };

  try {
    await call({ type: 'init', width, height, dither: opts.dither !== false });
    const samples = Math.min(PALETTE_SAMPLES, total);
    for (let s = 0; s < samples; s++) {
      check();
      const i = samples === 1 ? 0 : Math.round((s * (total - 1)) / (samples - 1));
      const rgba = await renderPixels(range.start + i / range.fps);
      await call({ type: 'sample', rgba }, [rgba]);
    }
    await call({ type: 'begin' });
    for (let i = 0; i < total; i++) {
      check();
      // Wait until the worker is at most IN_FLIGHT frames behind, so buffers do not pile up.
      if (i - framesDone >= IN_FLIGHT) {
        await new Promise<void>((resolve) => frameWaiters.push({ n: i - IN_FLIGHT + 1, resolve }));
        check();
      }
      const rgba = await renderPixels(range.start + i / range.fps);
      check();
      worker.postMessage({ type: 'frame', rgba, delayCs: frameDelayCs(i, range.fps) }, [rgba]);
    }
    if (framesDone < total) await new Promise<void>((resolve) => frameWaiters.push({ n: total, resolve }));
    check();
    await call({ type: 'finish' });
    if (!result.bytes) throw new Error('The GIF worker returned nothing');
    return { blob: new Blob([result.bytes], { type: 'image/gif' }), mime: 'image/gif', ext: 'gif' };
  } finally {
    run.signal?.removeEventListener('abort', onAbort);
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
    releaseScratch();
  }
}
