import type { DiagramEngine, SvgExport } from '../engine/DiagramEngine';
import { createFrameSource, type FrameClock, type FrameDeps, type FrameOverlay } from './frames';
import { encodeGif, estimateGifBytes } from './gifExport';
import { abortError, assertRange, encodeVideo, frameCount, type ExportResult, type ExportRun } from './video';

/** Orchestrates an animation export: frame source, then the video or GIF encoder, then cleanup. */

export type AnimationFormat = 'webm' | 'gif';
export type AnimationFrame = 'diagram' | 'wide';

export interface AnimationExportOptions {
  format: AnimationFormat;
  fps: number;
  /** Resolution: the height of the 16:9 box the frame fits in (480, 720, 1080). */
  height: number;
  /** `diagram` (default): the frame takes the diagram's shape; `wide`: always 16:9. */
  frame?: AnimationFrame;
  start: number;
  duration: number;
}

export interface AnimationSessionLike {
  clock: FrameClock;
  overlay: FrameOverlay & { drawsSpeedText?(id: string): boolean };
}

/** Longest output side; keeps GIF and video buffers sane. */
export const MAX_SIDE = 4096;
/** Most pixels in one output frame (a little under 4K UHD). */
export const MAX_PIXELS = 8_388_608;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/**
 * Output size for a diagram of `svg` size. The resolution names a 16:9 box (`height` tall, 16/9 of that wide): `diagram` shrinks
 * the frame to the diagram's own shape inside the box, `wide` is the whole box with the diagram centred. Even numbers, longest side capped.
 */
export function outputSize(svg: Pick<SvgExport, 'width' | 'height'>, height: number, frame: AnimationFrame = 'diagram'): { width: number; height: number } {
  if (!(Number.isFinite(svg.width) && Number.isFinite(svg.height) && svg.width > 0 && svg.height > 0)) throw new Error('The diagram has no usable size');
  if (!(Number.isFinite(height) && height > 0)) throw new Error('The resolution is not valid');
  const boxW = (height * 16) / 9;
  let w: number;
  let h: number;
  if (frame === 'wide') {
    w = even(boxW);
    h = even(height);
  } else {
    const k = Math.min(boxW / svg.width, height / svg.height);
    w = even(svg.width * k);
    h = even(svg.height * k);
  }
  const over = Math.max(w, h) / MAX_SIDE;
  if (over > 1) {
    w = even(w / over);
    h = even(h / over);
  }
  if (w * h > MAX_PIXELS) {
    const k = Math.sqrt(MAX_PIXELS / (w * h));
    w = Math.max(2, Math.floor((w * k) / 2) * 2);
    h = Math.max(2, Math.floor((h * k) / 2) * 2);
  }
  return { width: w, height: h };
}

export const RESOLUTIONS = [
  { value: 480, label: '480p' },
  { value: 720, label: '720p' },
  { value: 1080, label: '1080p' },
] as const;

/** Whether the browser can write WebM through WebCodecs or MediaRecorder (the GIF needs only a worker). */
export function videoSupported(): boolean {
  const g = globalThis as unknown as { VideoEncoder?: unknown; MediaRecorder?: unknown };
  return !!g.VideoEncoder || !!g.MediaRecorder;
}

/** What the dialog shows before the export starts. */
export function describeExport(svg: Pick<SvgExport, 'width' | 'height'>, o: AnimationExportOptions) {
  const size = outputSize(svg, o.height, o.frame);
  const frames = frameCount({ start: o.start, duration: o.duration, fps: o.fps });
  const gif = o.format === 'gif' ? estimateGifBytes(size.width, size.height, frames) : null;
  return { ...size, frames, gif };
}

export async function exportAnimation(engine: DiagramEngine, anim: AnimationSessionLike, o: AnimationExportOptions, run: ExportRun = {}, frameDeps?: FrameDeps): Promise<ExportResult> {
  const range = { start: o.start, duration: o.duration, fps: o.fps };
  assertRange(range);
  const svg = engine.exportSvg(undefined, { skipBadge: (id) => anim.overlay.drawsSpeedText?.(id) ?? false });
  if (!svg) throw new Error('Nothing to export: the diagram is empty');
  const size = outputSize(svg, o.height, o.frame);
  const host = engine.overlayHost();
  if (run.signal?.aborted) throw abortError();
  const source = await createFrameSource(
    {
      svg,
      overlayRoot: host?.querySelector('[data-anim-overlay]') ?? null,
      overlay: anim.overlay,
      clock: anim.clock,
      width: size.width,
      height: size.height,
    },
    frameDeps,
  );
  try {
    if (run.signal?.aborted) throw abortError();
    return o.format === 'gif' ? await encodeGif(source, range, run) : await encodeVideo(source, range, run);
  } finally {
    source.dispose();
  }
}
