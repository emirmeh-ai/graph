// Spike: maxGraph import -> export round trip on .drawio fixtures, judged by semanticDiff.
import { JSDOM } from 'jsdom';
import { readdirSync, readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { join } from 'node:path';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
for (const k of ['window', 'document', 'DOMParser', 'XMLSerializer', 'Element', 'Node', 'navigator', 'SVGElement', 'HTMLElement'])
  if (!(k in globalThis) || k === 'navigator') Object.defineProperty(globalThis, k, { value: dom.window[k], configurable: true });

const { GraphDataModel, ModelXmlSerializer } = await import('@maxgraph/core');
const { semanticDiff } = await import('@graph/drawio/diff');
const { exportDrawioModel } = await import('@graph/drawio/export');

const dir = new URL(process.env.FIXTURE_DIR ?? '../../fixtures/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const files = process.argv[2] ? [process.argv[2]] : readdirSync(dir).filter((f) => f.endsWith('.drawio'));

function pageModels(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  return [...doc.getElementsByTagName('diagram')].map((d) => {
    const m = d.getElementsByTagName('mxGraphModel')[0];
    if (m) return new XMLSerializer().serializeToString(m);
    return decodeURIComponent(inflateRawSync(Buffer.from(d.textContent.trim(), 'base64')).toString('utf8'));
  });
}

let bad = 0;
for (const f of files) {
  const src = readFileSync(join(dir, f), 'utf8');
  let total = 0;
  const problems = [];
  for (const [i, before] of pageModels(src).entries()) {
    try {
      const model = new GraphDataModel();
      new ModelXmlSerializer(model).import(before);
      const after = exportDrawioModel(model);
      // semanticDiff namespaces ids per page only for multi-page mxfile; compare single models.
      const d = semanticDiff(before, after);
      total += d.length;
      for (const x of d.slice(0, 6)) problems.push(`p${i} ${x.cellId} ${x.kind}: ${x.detail}`);
      if (d.length > 6) problems.push(`p${i} ... +${d.length - 6} more`);
    } catch (e) {
      total += 1;
      problems.push(`p${i} THROW ${e?.message ?? e}`);
    }
  }
  console.log(`${total === 0 ? 'OK  ' : 'DIFF'} ${f}${total ? ` (${total})` : ''}`);
  for (const p of problems) console.log('     ', p);
  if (total) bad++;
}
console.log(bad ? `${bad} file(s) with differences` : 'all files preserved');
