/**
 * Record screen: the browser's own picker (`getDisplayMedia`) chooses a tab, window or screen and `MediaRecorder` writes it as
 * WebM (or MP4 where that is all the browser offers, as in Safari). Nothing leaves the device. The browser APIs are passed in so
 * tests need none.
 */

export interface RecorderLike {
  state: string;
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
  start(timeslice?: number): void;
  stop(): void;
}

export interface TrackLike {
  onended: (() => void) | null;
  stop(): void;
}

export interface StreamLike {
  getTracks(): TrackLike[];
  getVideoTracks(): TrackLike[];
}

export interface ScreenApi {
  getDisplayMedia(options: { video: boolean; audio: boolean }): Promise<StreamLike>;
  createRecorder(stream: StreamLike, mimeType: string | undefined): RecorderLike;
  isTypeSupported(mime: string): boolean;
}

/** Preferred containers, best first. */
const MIME_TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];

export function pickMime(isTypeSupported: (m: string) => boolean): string | undefined {
  return MIME_TYPES.find((m) => isTypeSupported(m));
}

export const extensionFor = (mime: string): string => (mime.startsWith('video/mp4') ? 'mp4' : 'webm');

/** The real browser APIs, or null where screen capture does not exist (phones, older browsers). */
export function browserScreenApi(): ScreenApi | null {
  const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
  if (!md || typeof md.getDisplayMedia !== 'function' || typeof MediaRecorder === 'undefined') return null;
  return {
    getDisplayMedia: (o) => md.getDisplayMedia(o) as unknown as Promise<StreamLike>,
    createRecorder: (s, mimeType) => new MediaRecorder(s as unknown as MediaStream, mimeType ? { mimeType } : undefined) as unknown as RecorderLike,
    isTypeSupported: (m) => MediaRecorder.isTypeSupported(m),
  };
}

export interface RecordingResult {
  blob: Blob;
  mime: string;
  ext: string;
}

/** A recording stops by itself at this size, since every chunk is held in memory until the file is saved. */
export const MAX_RECORDING_BYTES = 500 * 1024 * 1024;

export class ScreenRecording {
  private chunks: Blob[] = [];
  private finished: Promise<RecordingResult>;
  private stopped = false;
  private bytes = 0;

  private constructor(
    private readonly stream: StreamLike,
    private readonly recorder: RecorderLike,
    private readonly mime: string,
  ) {
    this.finished = new Promise<RecordingResult>((resolve, reject) => {
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          this.chunks.push(e.data);
          this.bytes += e.data.size;
          if (this.bytes >= MAX_RECORDING_BYTES) this.stop(); // keeps the tab's memory bounded; the file saved so far is kept
        }
      };
      recorder.onerror = (e) => {
        const err = (e as { error?: unknown } | null)?.error;
        reject(err instanceof Error ? err : new Error('The recorder failed'));
      };
      recorder.onstop = () => {
        this.release();
        const type = this.recorder.mimeType || this.mime;
        if (!this.chunks.length) return reject(new Error('Nothing was recorded'));
        resolve({ blob: new Blob(this.chunks, { type }), mime: type, ext: extensionFor(type) });
      };
    });
    // Stopping from the browser's own "Stop sharing" bar ends the recording the same way.
    this.stream.getVideoTracks().forEach((t) => (t.onended = () => this.stop()));
  }

  /**
   * Asks the browser for a screen, tab or window and starts recording. Rejects if the user cancels the picker (`NotAllowedError`)
   * or the browser has no supported container.
   */
  static async start(api: ScreenApi): Promise<ScreenRecording> {
    const mime = pickMime(api.isTypeSupported) ?? '';
    // The picker is asked first so the click that started this still counts as the user gesture.
    const stream = await api.getDisplayMedia({ video: true, audio: false });
    try {
      const recorder = api.createRecorder(stream, mime || undefined);
      const rec = new ScreenRecording(stream, recorder, mime);
      recorder.start(1000);
      return rec;
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
  }

  /** Stops recording and resolves with the file. Safe to call twice. */
  stop(): Promise<RecordingResult> {
    if (!this.stopped) {
      this.stopped = true;
      if (this.recorder.state !== 'inactive') this.recorder.stop();
      else this.release();
    }
    return this.finished;
  }

  /** Resolves when recording ends, however it ends. */
  get result(): Promise<RecordingResult> {
    return this.finished;
  }

  private release(): void {
    this.stream.getTracks().forEach((t) => t.stop());
  }
}
