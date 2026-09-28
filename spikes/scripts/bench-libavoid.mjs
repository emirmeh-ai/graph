// Spike: libavoid-js routing time on the seeded 200 node / 300 edge graph.
import { readFileSync } from 'node:fs';
import { AvoidLib } from 'libavoid-js';

const full = JSON.parse(readFileSync(new URL('../fixtures/perf-200-300.json', import.meta.url), 'utf8'));
// Usage: node bench-libavoid.mjs [nodes] [edges]  (defaults: full 200/300 fixture)
const N = Number(process.argv[2] ?? full.nodes.length);
const E = Number(process.argv[3] ?? full.edges.length);
const keep = new Set(full.nodes.slice(0, N).map((n) => n.id));
const g = {
  nodes: full.nodes.slice(0, N),
  // Fixture edges are random across all 200 nodes; for a subset take edges whose ends survive,
  // then top up with local neighbour edges so the edge count is comparable.
  edges: full.edges.filter((e) => keep.has(e.from) && keep.has(e.to)).slice(0, E),
};
const have = new Set(g.edges.map((e) => `${e.from}-${e.to}`));
for (let i = 0; g.edges.length < E && i < N * 4; i++) {
  const a = `n${i % N}`, b = `n${(i * 7 + 3) % N}`;
  if (a !== b && !have.has(`${a}-${b}`) && !have.has(`${b}-${a}`)) { have.add(`${a}-${b}`); g.edges.push({ id: `x${i}`, from: a, to: b }); }
}
if (process.env.LOCAL === '1') {
  // Grid-neighbour edges (20 columns): the shape of a typical diagram, not random long links.
  g.edges = [];
  for (let i = 0; i < N && g.edges.length < E; i++) {
    if ((i + 1) % 20 && i + 1 < N) g.edges.push({ id: `l${i}r`, from: `n${i}`, to: `n${i + 1}` });
    if (i + 20 < N && g.edges.length < E) g.edges.push({ id: `l${i}d`, from: `n${i}`, to: `n${i + 20}` });
  }
}
console.log(`graph: ${g.nodes.length} nodes / ${g.edges.length} edges`);
await AvoidLib.load();
const A = AvoidLib.getInstance();
const CONN_DIR_ALL = 15; // Up|Down|Left|Right bit flags in libavoid
const PIN = 1;

const router = new A.Router(A.RouterFlag.OrthogonalRouting.value);
router.setRoutingParameter(A.RoutingParameter.segmentPenalty, 10);
router.setRoutingParameter(A.RoutingParameter.crossingPenalty, 50);
router.setRoutingParameter(A.RoutingParameter.idealNudgingDistance, 8);
if (process.env.NUDGE !== '0') {
  router.setRoutingOption(A.RoutingOption.nudgeOrthogonalSegmentsConnectedToShapes, true);
  router.setRoutingOption(A.RoutingOption.nudgeSharedPathsWithCommonEndPoint, true);
}

const shapes = new Map();
for (const n of g.nodes) {
  const rect = new A.Rectangle(new A.Point(n.x, n.y), new A.Point(n.x + n.w, n.y + n.h));
  const ref = new A.ShapeRef(router, rect);
  new A.ShapeConnectionPin(ref, PIN, 0.5, 0.5, true, 0, CONN_DIR_ALL);
  shapes.set(n.id, ref);
}
const conns = g.edges.map((e) => {
  const c = new A.ConnRef(router, new A.ConnEnd(shapes.get(e.from), PIN), new A.ConnEnd(shapes.get(e.to), PIN));
  c.setRoutingType(A.ConnType.ConnType_Orthogonal.value);
  return c;
});

const ms = (f) => { const t = performance.now(); f(); return performance.now() - t; };
const stats = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return { n: s.length, median: +s[s.length >> 1].toFixed(1), p95: +s[Math.floor(s.length * 0.95)].toFixed(1), max: +s[s.length - 1].toFixed(1) };
};

const initial = ms(() => router.processTransaction());
let points = 0;
for (const c of conns) points += c.displayRoute().size();
console.log('initial full route ms:', initial.toFixed(1), '| routes:', conns.length, '| total route points:', points);

// Drag a node: 60 small moves, one transaction each (what a live drag does).
const ids = ['n0', `n${N >> 1}`, `n${N - 1}`];
for (const id of ids) {
  const times = [];
  for (let i = 0; i < 60; i++) {
    times.push(ms(() => {
      router.moveShape_delta(shapes.get(id), i % 2 ? 4 : -4, 3);
      router.processTransaction();
    }));
  }
  console.log(`drag ${id}:`, JSON.stringify(stats(times)));
}
