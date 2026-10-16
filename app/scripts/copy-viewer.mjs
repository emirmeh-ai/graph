// Copies the embed viewer build (dist-viewer/, made by `npm run build:viewer`) into the editor's dist/viewer/, so one deploy serves
// both: the editor reads viewer/graph-viewer.js for "Export > Web page", and embed code points at viewer/.
import { cpSync, existsSync, rmSync } from 'node:fs';

const from = new URL('../dist-viewer/', import.meta.url);
const to = new URL('../dist/viewer/', import.meta.url);
if (!existsSync(from) || !existsSync(new URL('graph-viewer.js', from))) {
  console.error('copy-viewer: dist-viewer/graph-viewer.js is missing; run "npm run build:viewer" first');
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
console.log('copy-viewer: dist-viewer/ -> dist/viewer/');
