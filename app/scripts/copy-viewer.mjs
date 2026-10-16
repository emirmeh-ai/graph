// Copies the embed viewer build (dist-viewer/, made by `npm run build:viewer`) into the editor's dist/viewer/, so one deploy serves
// both: the editor reads viewer/graph-viewer.js for "Export > Web page", and embed code points at viewer/.
import { cpSync, existsSync, rmSync } from 'node:fs';
import { basename } from 'node:path';

const from = new URL('../dist-viewer/', import.meta.url);
const to = new URL('../dist/viewer/', import.meta.url);
if (!existsSync(from) || !existsSync(new URL('graph-viewer.js', from))) {
  console.error('copy-viewer: dist-viewer/graph-viewer.js is missing; run "npm run build:viewer" first');
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
// `_headers` is read from the site root only; the viewer page build copied a second one from public/.
cpSync(from, to, { recursive: true, filter: (src) => basename(src) !== '_headers' });
console.log('copy-viewer: dist-viewer/ -> dist/viewer/');
