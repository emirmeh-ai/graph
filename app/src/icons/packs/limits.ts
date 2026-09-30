/** Hard caps for imported packs. A pack is user-supplied, so every dimension is bounded before anything is inflated or parsed. */
export interface PackLimits {
  /** Entries in the archive or folder, all kinds (a real AWS kit has about 8,400). */
  maxEntries: number;
  /** Uncompressed bytes of one SVG. */
  maxSvgBytes: number;
  /** Uncompressed bytes of all SVGs read from one pack. */
  maxTotalBytes: number;
  /** Icons kept from one pack, after picking one size per icon. */
  maxIcons: number;
  /** Size of the archive file itself. */
  maxArchiveBytes: number;
}

export const DEFAULT_LIMITS: PackLimits = {
  maxEntries: 30_000,
  maxSvgBytes: 256 * 1024,
  maxTotalBytes: 128 * 1024 * 1024,
  maxIcons: 4_000,
  maxArchiveBytes: 256 * 1024 * 1024,
};

/** A pack refused as a whole (too large, not a zip ...). Individual bad icons are skipped with a warning instead. */
export class PackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PackError';
  }
}
