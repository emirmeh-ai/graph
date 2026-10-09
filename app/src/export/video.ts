import { WebmMuxer, type WebmCodec } from './webm';

/**
 * Video export (work package 3c-2). `VideoEncoder` (WebCodecs) produces VP9 (VP8 when VP9 is not offered) that the small WebM
 * muxer in ./webm wraps. Browsers without WebCodecs fall back to `MediaRecorder` on a canvas, which runs in real time.
 * MP4 is not offered: a muxer for H.264 needs the encoder's avcC description plus an `stts`/`stsc`/`stco` index (several hundred
 * lines) and the only published muxers are large and deprecated, so WebM is the one container.
 *
 * Every `ImageBitmap` a frame source returns is closed here, on success, error and cancel alike.
 */

/** What the exporters need from a frame source (`FrameSource` fits). */
export interface FrameProducer {
  readonly width: number;
  readonly height: number;
  renderFrame(t: number): Promise<ImageBitmap>;
}

export interface TimeRange {
  /** Seconds on the timeline. */
  start: number;
  duration: number;
  fps: number;
}

export interface ExportRun {
  signal?: AbortSignal;
  /** `done` frames of `total` are finished. */
  onProgress?: (done: number, total: number) => void;
}

export interface ExportResult {
  blob: Blob;
  mime: string;
  ext: string;
}

export const MAX_FRAMES = 18_000; // 10 minutes at 30 fps

export function frameCount(r: TimeRange): number {
  return Math.max(1, Math.round(r.duration * r.fps));
}

export function assertRange(r: TimeRange): void {
  const ok = Number.isFinite(r.start) && r.start >= 0 && Number.isFinite(r.duration) && r.duration > 0 && Number.isFinite(r.fps) && r.fps >= 1 && r.fps <= 120;
  if (!ok) throw new Error('The time range or frame rate is not valid');
  if (frameCount(r) > MAX_FRAMES) throw new Error(`Too many frames (the limit is ${MAX_FRAMES}); shorten the range or lower the frame rate`);
}

export function abortError(): Error {
  const e = new Error('Export cancelled');
  e.name = 'AbortError';
  return e;
}

export const isAbort = (e: unknown): boolean => e instanceof Error && e.name === 'AbortError';

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

/** The slice of WebCodecs the encoder uses, behind a seam so tests can run without a browser codec. */
export interface CodecApi {
  VideoEncoder: {
    new (init: { output: (chunk: EncodedChunk) => void; error: (e: Error) => void }): EncoderLike;
    isConfigSupported(config: EncoderConfig): Promise<{ supported?: boolean }>;
  };
  VideoFrame: new (source: ImageBitmap, init: { timestamp: number; duration?: number }) => { close(): void };
}
export interface EncodedChunk {
  byteLength: number;
  type: 'key' | 'delta';
  timestamp: number;
  duration?: number | null;
  copyTo(dest: Uint8Array): void;
}
export interface EncoderConfig {
  codec: string;
  width: number;
  height: number;
  bitrate: number;
  framerate: number;
  latencyMode?: 'quality' | 'realtime';
}
export interface EncoderLike {
  readonly encodeQueueSize: number;
  readonly state: string;
  configure(config: EncoderConfig): void;
  encode(frame: { close(): void }, options?: { keyFrame?: boolean }): void;
  flush(): Promise<void>;
  close(): void;
  addEventListener(type: 'dequeue', listener: () => void, options?: { once?: boolean }): void;
}

/** VP9 levels: [level, max luma picture size, max bitrate in bit/s]. A level too low for the frame size is refused by encoders. */
const VP9_LEVELS: [string, number, number][] = [
  ['10', 36_864, 200_000],
  ['11', 73_728, 800_000],
  ['20', 122_880, 1_800_000],
  ['21', 245_760, 3_600_000],
  ['30', 552_960, 7_200_000],
  ['31', 983_040, 12_000_000],
  ['40', 2_228_224, 18_000_000],
  ['41', 2_228_224, 30_000_000],
  ['50', 8_912_896, 60_000_000],
  ['51', 8_912_896, 120_000_000],
  ['52', 8_912_896, 180_000_000],
  ['60', 35_651_584, 180_000_000],
  ['61', 35_651_584, 240_000_000],
  ['62', 35_651_584, 480_000_000],
];

/** The VP9 codec string (profile 0, 8 bit) with the smallest level that holds the frame size and bitrate. */
export function vp9Codec(width: number, height: number, bitrate: number): string {
  const level = VP9_LEVELS.find(([, pic, rate]) => width * height <= pic && Math.max(width, height) <= Math.sqrt(8 * pic) && bitrate <= rate) ?? VP9_LEVELS[VP9_LEVELS.length - 1]!;
  return `vp09.00.${level[0]}.08`;
}

export function webCodecsApi(): CodecApi | null {
  const g = globalThis as unknown as { VideoEncoder?: unknown; VideoFrame?: unknown };
  return g.VideoEncoder && g.VideoFrame ? (g as unknown as CodecApi) : null;
}

/** Bits per second for a flat-colour diagram: generous, since sharp text edges are what the viewer looks at. */
export function targetBitrate(width: number, height: number, fps: number): number {
  return Math.round(Math.min(40_000_000, Math.max(1_000_000, width * height * fps * 0.08)));
}

const MAX_QUEUE = 4;

/** Encodes the range with WebCodecs and wraps it as WebM. Throws if no supported codec exists. */
export async function encodeWebm(source: FrameProducer, range: TimeRange, run: ExportRun = {}, api: CodecApi | null = webCodecsApi()): Promise<ExportResult> {
  assertRange(range);
  if (!api) throw new Error('WebCodecs is not available in this browser');
  const { width, height } = source;
  const bitrate = targetBitrate(width, height, range.fps);
  let chosen: { string: string; webm: WebmCodec } | null = null;
  const codecs: { string: string; webm: WebmCodec }[] = [
    { string: vp9Codec(width, height, bitrate), webm: 'vp9' },
    { string: 'vp8', webm: 'vp8' },
  ];
  for (const c of codecs) {
    const config: EncoderConfig = { codec: c.string, width, height, bitrate, framerate: range.fps };
    if ((await api.VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }))).supported) {
      chosen = c;
      break;
    }
  }
  if (!chosen) throw new Error('This browser has no video encoder for this frame size');

  const muxer = new WebmMuxer({ codec: chosen.webm, width, height });
  let failure: Error | null = null;
  // Rejects when the encoder fails or the signal fires, so a wait for the encoder (dequeue, flush) cannot hang past either.
  let interrupt: (e: Error) => void = () => undefined;
  const interrupted = new Promise<never>((_, reject) => {
    interrupt = reject;
  });
  interrupted.catch(() => undefined);
  const onAbort = () => interrupt(abortError());
  run.signal?.addEventListener('abort', onAbort);
  const encoder = new api.VideoEncoder({
    output(chunk) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      muxer.addChunk(data, chunk.type === 'key', chunk.timestamp, chunk.duration ?? 0);
    },
    error(e) {
      failure = e;
      interrupt(e);
    },
  });
  encoder.configure({ codec: chosen.string, width, height, bitrate, framerate: range.fps, latencyMode: 'quality' });

  const total = frameCount(range);
  const keyEvery = Math.max(1, Math.round(range.fps * 2));
  const usPerFrame = 1_000_000 / range.fps;
  try {
    for (let i = 0; i < total; i++) {
      throwIfAborted(run.signal);
      if (failure) throw failure;
      while (encoder.encodeQueueSize > MAX_QUEUE) {
        await Promise.race([new Promise<void>((resolve) => encoder.addEventListener('dequeue', () => resolve(), { once: true })), interrupted]);
        throwIfAborted(run.signal);
        if (failure) throw failure;
      }
      const bitmap = await source.renderFrame(range.start + i / range.fps);
      try {
        const frame = new api.VideoFrame(bitmap, { timestamp: Math.round(i * usPerFrame), duration: Math.round(usPerFrame) });
        try {
          encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
        } finally {
          frame.close();
        }
      } finally {
        bitmap.close();
      }
      run.onProgress?.(i + 1, total);
    }
    const flushed = encoder.flush();
    flushed.catch(() => undefined);
    await Promise.race([flushed, interrupted]);
    throwIfAborted(run.signal);
    if (failure) throw failure;
    return { blob: new Blob([muxer.finish() as BlobPart], { type: 'video/webm' }), mime: 'video/webm', ext: 'webm' };
  } finally {
    run.signal?.removeEventListener('abort', onAbort);
    if (encoder.state !== 'closed') encoder.close();
  }
}

/** True when MediaRecorder can record a canvas (the fallback). */
export function mediaRecorderSupported(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

const RECORDER_TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];

/**
 * Real-time fallback: each frame is drawn to a canvas and pushed into a `captureStream(0)` track at its wall-clock time, so the
 * export takes as long as the clip. Timing follows the page, not the encoder, so it can drop frames under load.
 */
export async function recordWithMediaRecorder(source: FrameProducer, range: TimeRange, run: ExportRun = {}): Promise<ExportResult> {
  assertRange(range);
  if (!mediaRecorderSupported()) throw new Error('This browser cannot record video');
  const mime = RECORDER_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  if (!mime) throw new Error('This browser has no recordable video format');
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: targetBitrate(source.width, source.height, range.fps) });
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
  let failure: Error | null = null;
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => {
      failure = new Error('The recorder failed');
      reject(failure);
    };
  });
  stopped.catch(() => undefined); // read below; without this a failure during the loop is an unhandled rejection
  const total = frameCount(range);
  const began = performance.now();
  recorder.start();
  try {
    for (let i = 0; i < total; i++) {
      throwIfAborted(run.signal);
      if (failure) throw failure;
      const bitmap = await source.renderFrame(range.start + i / range.fps);
      try {
        ctx.drawImage(bitmap, 0, 0);
      } finally {
        bitmap.close();
      }
      track.requestFrame?.();
      run.onProgress?.(i + 1, total);
      const wait = began + ((i + 1) * 1000) / range.fps - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
    if (failure) throw failure;
    recorder.stop();
    await stopped;
    return { blob: new Blob(parts, { type: mime.split(';')[0] }), mime: mime.split(';')[0]!, ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' };
  } finally {
    if (recorder.state !== 'inactive') recorder.stop();
    for (const t of stream.getTracks()) t.stop();
  }
}

/** WebCodecs when present and able, else MediaRecorder. */
export async function encodeVideo(source: FrameProducer, range: TimeRange, run: ExportRun = {}): Promise<ExportResult> {
  const api = webCodecsApi();
  if (api) {
    try {
      return await encodeWebm(source, range, run, api);
    } catch (e) {
      if (isAbort(e) || !mediaRecorderSupported()) throw e;
      // No usable encoder (for example an unsupported size): try the recorder.
    }
  }
  return recordWithMediaRecorder(source, range, run);
}
