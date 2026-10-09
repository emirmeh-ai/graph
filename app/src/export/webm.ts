/**
 * A minimal WebM (Matroska subset) writer for one video track, fed with the chunks a WebCodecs `VideoEncoder` produces.
 * Written here instead of pulling in webm-muxer / mp4-muxer: both are deprecated in favour of mediabunny (MPL-2.0), and the
 * subset needed for a silent single-track file is about 100 lines. The file is built in memory with known sizes and has
 * Cues, so players can seek.
 *
 * Layout: EBML header, Segment { Info, Tracks, Cluster..., Cues }. A new cluster starts at every key frame.
 */

export type WebmCodec = 'vp8' | 'vp9' | 'av1';

const CODEC_ID: Record<WebmCodec, string> = { vp8: 'V_VP8', vp9: 'V_VP9', av1: 'V_AV1' };

export interface WebmOptions {
  codec: WebmCodec;
  width: number;
  height: number;
  /** Written as the muxing / writing app. */
  app?: string;
  /** Most bytes of encoded frames the muxer will hold (default 512 MB); more throws instead of exhausting memory. */
  maxBytes?: number;
}

export const DEFAULT_MAX_BYTES = 512 * 1024 * 1024;

const enc = new TextEncoder();

/** EBML variable-length size: smallest width that holds `n` (the all-ones pattern is reserved for "unknown"). */
function sizeBytes(n: number): Uint8Array {
  let len = 1;
  while (len < 8 && n >= 2 ** (7 * len) - 1) len++;
  const out = new Uint8Array(len);
  let v = n;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  out[0]! |= 1 << (8 - len);
  return out;
}

function idBytes(id: number): Uint8Array {
  const bytes: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  return Uint8Array.from(bytes);
}

function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** One element: id, size, payload. */
function el(id: number, ...payload: Uint8Array[]): Uint8Array {
  const body = payload.length === 1 ? payload[0]! : concat(payload);
  return concat([idBytes(id), sizeBytes(body.length), body]);
}

function uint(n: number): Uint8Array {
  const bytes: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v % 256);
  return Uint8Array.from(bytes.length ? bytes : [0]);
}

const str = (s: string) => enc.encode(s);

function float64(n: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, n);
  return b;
}

interface Cluster {
  /** Cluster timecode in ms. */
  at: number;
  blocks: Uint8Array[];
}

/** Matroska ids used below. */
const ID = {
  Ebml: 0x1a45dfa3,
  EbmlVersion: 0x4286,
  EbmlReadVersion: 0x42f7,
  EbmlMaxIdLength: 0x42f2,
  EbmlMaxSizeLength: 0x42f3,
  DocType: 0x4282,
  DocTypeVersion: 0x4287,
  DocTypeReadVersion: 0x4285,
  Segment: 0x18538067,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  Duration: 0x4489,
  MuxingApp: 0x4d80,
  WritingApp: 0x5741,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackUid: 0x73c5,
  TrackType: 0x83,
  FlagLacing: 0x9c,
  CodecId: 0x86,
  Video: 0xe0,
  PixelWidth: 0xb0,
  PixelHeight: 0xba,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  SimpleBlock: 0xa3,
  Cues: 0x1c53bb6b,
  CuePoint: 0xbb,
  CueTime: 0xb3,
  CueTrackPositions: 0xb7,
  CueTrack: 0xf7,
  CueClusterPosition: 0xf1,
} as const;

export class WebmMuxer {
  private readonly clusters: Cluster[] = [];
  private lastEndMs = 0;
  private lastMs = -1;
  private finished = false;
  private held = 0;

  constructor(private readonly opts: WebmOptions) {
    if (!(opts.width >= 1 && opts.height >= 1)) throw new Error('WebM needs a positive frame size');
  }

  /**
   * Adds one encoded frame. Timestamps are microseconds (as WebCodecs reports them) and must not go backwards; the file keeps
   * millisecond resolution, so frames closer than 1 ms are pushed apart by 1 ms.
   */
  addChunk(data: Uint8Array, key: boolean, timestampUs: number, durationUs = 0): void {
    if (this.finished) throw new Error('The muxer is finished');
    this.held += data.length + 12;
    if (this.held > (this.opts.maxBytes ?? DEFAULT_MAX_BYTES)) throw new Error('The video is too large to build in memory; shorten it or lower the resolution');
    let ms = Math.round(timestampUs / 1000);
    if (ms <= this.lastMs) ms = this.lastMs + 1;
    let cluster = this.clusters[this.clusters.length - 1];
    // A block's offset from its cluster is a signed 16-bit ms count: start a new cluster at every key frame and well before overflow.
    if (!cluster || key || ms - cluster.at > 30_000) {
      cluster = { at: ms, blocks: [] };
      this.clusters.push(cluster);
    }
    const header = new Uint8Array(4);
    header[0] = 0x81; // track 1
    new DataView(header.buffer).setInt16(1, ms - cluster.at);
    header[3] = key ? 0x80 : 0;
    cluster.blocks.push(el(ID.SimpleBlock, header, data));
    this.lastMs = ms;
    this.lastEndMs = Math.max(this.lastEndMs, ms + Math.max(1, Math.round(durationUs / 1000)));
  }

  get frameCount(): number {
    return this.clusters.reduce((n, c) => n + c.blocks.length, 0);
  }

  finish(): Uint8Array {
    if (this.finished) throw new Error('The muxer is finished');
    this.finished = true;
    if (this.clusters.length === 0) throw new Error('No frames were encoded');
    const { codec, width, height } = this.opts;
    const app = str(this.opts.app ?? 'GRAPH');
    const header = el(
      ID.Ebml,
      el(ID.EbmlVersion, uint(1)),
      el(ID.EbmlReadVersion, uint(1)),
      el(ID.EbmlMaxIdLength, uint(4)),
      el(ID.EbmlMaxSizeLength, uint(8)),
      el(ID.DocType, str('webm')),
      el(ID.DocTypeVersion, uint(4)),
      el(ID.DocTypeReadVersion, uint(2)),
    );
    const info = el(ID.Info, el(ID.TimecodeScale, uint(1_000_000)), el(ID.Duration, float64(this.lastEndMs)), el(ID.MuxingApp, app), el(ID.WritingApp, app));
    const tracks = el(
      ID.Tracks,
      el(
        ID.TrackEntry,
        el(ID.TrackNumber, uint(1)),
        el(ID.TrackUid, uint(1)),
        el(ID.TrackType, uint(1)),
        el(ID.FlagLacing, uint(0)),
        el(ID.CodecId, str(CODEC_ID[codec])),
        el(ID.Video, el(ID.PixelWidth, uint(width)), el(ID.PixelHeight, uint(height))),
      ),
    );
    const clusterBytes = this.clusters.map((c) => el(ID.Cluster, el(ID.Timecode, uint(c.at)), ...c.blocks));
    // Cue positions are relative to the start of the Segment payload.
    let offset = info.length + tracks.length;
    const cues = el(
      ID.Cues,
      ...this.clusters.map((c, i) => {
        const point = el(ID.CuePoint, el(ID.CueTime, uint(c.at)), el(ID.CueTrackPositions, el(ID.CueTrack, uint(1)), el(ID.CueClusterPosition, uint(offset))));
        offset += clusterBytes[i]!.length;
        return point;
      }),
    );
    return concat([header, el(ID.Segment, info, tracks, ...clusterBytes, cues)]);
  }
}
