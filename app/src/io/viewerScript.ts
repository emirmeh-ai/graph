import { viewerBase } from './embed';

/**
 * Reads the viewer script the editor was deployed with, for "Export > Web page". This is the one request the editor makes besides
 * its own build files, and it only ever goes to the editor's own origin (checked here), never to a third party. The text is
 * validated by the caller before it is used. `fetchImpl` and `base` are test seams.
 */
export async function loadViewerScript(base: string = document.baseURI, fetchImpl: typeof fetch = fetch): Promise<string> {
  const url = new URL('graph-viewer.js', viewerBase(base));
  if (url.origin !== new URL(base).origin) throw new Error('the viewer must come from the same address as the editor');
  const res = await fetchImpl(url.href, { credentials: 'omit', cache: 'no-cache' });
  if (!res.ok) throw new Error(`the viewer could not be loaded (${res.status})`);
  return res.text();
}
