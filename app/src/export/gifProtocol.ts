/** Messages between the GIF export and its worker. Frames travel as transferred ArrayBuffers (RGBA, width x height x 4). */
export type GifRequest =
  | { type: 'init'; width: number; height: number; dither: boolean }
  /** A frame for the palette statistics. */
  | { type: 'sample'; rgba: ArrayBuffer }
  /** Fixes the palette; frames follow. */
  | { type: 'begin' }
  | { type: 'frame'; rgba: ArrayBuffer; delayCs: number }
  | { type: 'finish' };

export type GifResponse =
  /** `begin` done, or a sample taken. */
  | { type: 'ready' }
  /** Frame number `n` (1-based) is encoded; its buffer is free. */
  | { type: 'frameDone'; n: number }
  | { type: 'done'; bytes: ArrayBuffer }
  | { type: 'error'; message: string };
