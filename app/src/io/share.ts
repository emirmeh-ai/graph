import { Inflate, deflateSync, strFromU8, strToU8 } from 'fflate';

/** Prefix of the share fragment: `#d=v1.<base64url(deflate(.drawio text))>`. The version lets the format change later. */
export const SHARE_PREFIX = '#d=v1.';
/** Above this many encoded bytes a link is likely to be cut by chat apps and mail clients; the copy still works. */
export const SHARE_WARN_BYTES = 8 * 1024;
/** Above this a link is refused: browsers and servers start to fail, and a file is the right tool. */
export const SHARE_MAX_BYTES = 1_500_000;
/** Largest diagram text a link may inflate to (a deflate bomb stops here). */
export const SHARE_MAX_TEXT_BYTES = 10 * 1024 * 1024;

const toBase64Url = (bytes: Uint8Array): string => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (s: string): Uint8Array => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export function isShareHash(hash: string): boolean {
  return hash.startsWith(SHARE_PREFIX);
}

/** The fragment (with its `#`) for a `.drawio` text, and its length in bytes. */
export function encodeShare(text: string): { fragment: string; bytes: number } {
  const fragment = SHARE_PREFIX + toBase64Url(deflateSync(strToU8(text), { level: 9 }));
  return { fragment, bytes: fragment.length };
}

/**
 * The `.drawio` text inside a share fragment. Throws with a reason when the fragment is not ours, is oversized,
 * is not valid base64 or deflate data, or inflates past SHARE_MAX_TEXT_BYTES (stopped early, never fully inflated).
 */
export function decodeShare(hash: string): string {
  if (!isShareHash(hash)) throw new Error('this is not a share link');
  const payload = hash.slice(SHARE_PREFIX.length);
  if (payload.length > SHARE_MAX_BYTES) throw new Error('the link is too long to open');
  if (!/^[A-Za-z0-9_-]+$/.test(payload)) throw new Error('the link is damaged');
  let compressed: Uint8Array;
  try {
    compressed = fromBase64Url(payload);
  } catch {
    throw new Error('the link is damaged');
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  let tooLarge = false;
  try {
    const inflate = new Inflate((chunk) => {
      total += chunk.length;
      if (total > SHARE_MAX_TEXT_BYTES) {
        tooLarge = true;
        throw new Error('stop');
      }
      chunks.push(chunk);
    });
    inflate.push(compressed, true);
  } catch {
    throw new Error(tooLarge ? 'the diagram in the link is larger than 10 MB' : 'the link is damaged');
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return strFromU8(out);
}
