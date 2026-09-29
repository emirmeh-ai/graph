// Compare each fixture in fixtures/real with its draw.io CLI re-save (fixtures/real/drawio-resaved), then
// run both through our engine (maxGraph import + drawio exporter) and diff. Usage: npx tsx scripts/spike-drawio-resave.mjs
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
const dir = new URL('../fixtures/real/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
function pageModels(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  return [...doc.getElementsByTagName('diagram')].map((d) => {
    const m = d.getElementsByTagName('mxGraphModel')[0];
    return m ? new XMLSerializer().serializeToString(m) : decodeURIComponent(inflateRawSync(Buffer.from(d.textContent.trim(), 'base64')).toString('utf8'));
  });
}
const engineRT = (xml) => {
  const out = [];
  for (const [i, before] of pageModels(xml).entries()) {
    const model = new GraphDataModel();
    new ModelXmlSerializer(model).import(before);
    out.push(...semanticDiff(before, exportDrawioModel(model)).map((d) => `p${i} ${d.cellId} ${d.kind}: ${d.detail}`));
  }
  return out;
};
const show = (label, arr) => { console.log(`  ${label}: ${arr.length ? 'FAIL ' + arr.length : 'PASS'}`); arr.slice(0, 8).forEach((x) => console.log('     ', typeof x === 'string' ? x : `${x.cellId} ${x.kind}: ${x.detail}`)); };
for (const f of readdirSync(dir).filter((f) => f.endsWith('.drawio'))) {
  console.log(f);
  const orig = readFileSync(join(dir, f), 'utf8');
  const re = readFileSync(join(dir, 'drawio-resaved', f), 'utf8');
  show('original -> draw.io resave (semanticDiff)', semanticDiff(orig, re));
  show('engine round trip of original', engineRT(orig));
  show('engine round trip of draw.io copy', engineRT(re));
}
