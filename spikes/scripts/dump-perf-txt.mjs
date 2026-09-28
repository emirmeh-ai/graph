// Dump the perf graph as plain text for the native/wasm C++ benchmark.
// Format: "N E", N lines "x y w h", E lines "fromIdx toIdx". Two variants: random (fixture) and local (grid neighbours).
import { readFileSync, writeFileSync } from 'node:fs';
const full = JSON.parse(readFileSync(new URL('../fixtures/perf-200-300.json', import.meta.url), 'utf8'));
const idx = new Map(full.nodes.map((n, i) => [n.id, i]));
const write = (name, nodes, edges) =>
  writeFileSync(new URL(`../fixtures/${name}`, import.meta.url),
    `${nodes.length} ${edges.length}\n${nodes.map((n) => `${n.x} ${n.y} ${n.w} ${n.h}`).join('\n')}\n${edges.map(([a, b]) => `${a} ${b}`).join('\n')}\n`);
write('perf-random.txt', full.nodes, full.edges.map((e) => [idx.get(e.from), idx.get(e.to)]));
const local = [];
const N = full.nodes.length;
for (let i = 0; i < N && local.length < 300; i++) {
  if ((i + 1) % 20 && i + 1 < N) local.push([i, i + 1]);
  if (i + 20 < N && local.length < 300) local.push([i, i + 20]);
}
write('perf-local.txt', full.nodes, local);
console.log('wrote perf-random.txt and perf-local.txt', local.length, 'local edges');
