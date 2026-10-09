/**
 * Causal flow mode: data ripples through the diagram in order. A wave starts on the edges that leave a source (a shape nothing
 * flows into), travels along each edge, and each next edge starts once every edge feeding its shape has finished. Then the
 * whole thing pauses and starts again. Pure: the overlay turns the plan into "is this edge's wave running now, and how far in".
 */

export interface CausalEdge {
  id: string;
  /** Shape ids at the two ends; an unattached end is a shape of its own (the caller makes up an id for it). */
  from: string;
  to: string;
  /** Seconds the wave takes to cross the edge. */
  duration: number;
}

export interface CausalPlan {
  /** Seconds after the start of a cycle at which each edge's wave begins. */
  start: Map<string, number>;
  /** Length of one cycle in seconds: the last wave ends, then a pause. */
  cycle: number;
}

/** Groups of shapes that can reach each other (Kosaraju, iterative so a long chain cannot overflow the stack). */
function stronglyConnected(nodes: string[], out: Map<string, CausalEdge[]>): Map<string, number> {
  const back = new Map<string, string[]>();
  for (const list of out.values()) for (const e of list) (back.get(e.to) ?? back.set(e.to, []).get(e.to)!).push(e.from);
  const seen = new Set<string>();
  const finished: string[] = [];
  for (const root of nodes) {
    if (seen.has(root)) continue;
    seen.add(root);
    const stack: { n: string; i: number }[] = [{ n: root, i: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const edges = out.get(top.n) ?? [];
      if (top.i >= edges.length) {
        finished.push(top.n);
        stack.pop();
        continue;
      }
      const next = edges[top.i++]!.to;
      if (!seen.has(next)) {
        seen.add(next);
        stack.push({ n: next, i: 0 });
      }
    }
  }
  const group = new Map<string, number>();
  let count = 0;
  for (const root of finished.reverse()) {
    if (group.has(root)) continue;
    const stack = [root];
    group.set(root, count);
    while (stack.length) {
      for (const p of back.get(stack.pop()!) ?? []) {
        if (!group.has(p)) {
          group.set(p, count);
          stack.push(p);
        }
      }
    }
    count++;
  }
  return group;
}

/** Seconds of quiet between the end of one cycle and the start of the next. */
export const CAUSAL_PAUSE = 1;
/** Shortest cycle, so an empty or instant plan still loops at a sane pace. */
const MIN_CYCLE = 1;

/**
 * Schedules the edges. A shape is ready when the last wave into it has arrived; the edges out of it start then. A loop of edges
 * (shape A feeds B feeds A) has no first shape, so one of its shapes is started as if it were a source, and the edge that closes
 * the loop does not hold anything up. Every number is finite and the same input always gives the same plan.
 */
export function planCausal(edges: CausalEdge[], pause: number = CAUSAL_PAUSE): CausalPlan {
  const out = new Map<string, CausalEdge[]>();
  const indegree = new Map<string, number>();
  const order: string[] = []; // shapes in first-seen order, which makes the loop-breaking choice stable
  const see = (n: string) => {
    if (!indegree.has(n)) {
      indegree.set(n, 0);
      order.push(n);
    }
  };
  for (const e of edges) {
    see(e.from);
    see(e.to);
    (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
    // An edge from a shape to itself waits for nothing but the shape, so it must not hold the shape back.
    if (e.from !== e.to) indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
  }
  // Loops: shapes that feed each other form one group. A group nothing outside feeds is where the wave can start; one that
  // something outside feeds has to wait for that.
  const group = stronglyConnected(order, out);
  const feedsIn = new Map<number, number>(); // edges into a group from shapes outside it that have not played yet
  for (const e of edges) if (group.get(e.from) !== group.get(e.to)) feedsIn.set(group.get(e.to)!, (feedsIn.get(group.get(e.to)!) ?? 0) + 1);
  const ready = new Map<string, number>(order.map((n) => [n, 0]));
  const done = new Set<string>();
  const start = new Map<string, number>();
  let latest = 0;

  const process = (n: string) => {
    done.add(n);
    for (const e of out.get(n) ?? []) if (group.get(e.from) !== group.get(e.to)) feedsIn.set(group.get(e.to)!, (feedsIn.get(group.get(e.to)!) ?? 1) - 1);
    const at = ready.get(n) ?? 0;
    for (const e of out.get(n) ?? []) {
      const d = Number.isFinite(e.duration) && e.duration > 0 ? e.duration : 0;
      start.set(e.id, at);
      latest = Math.max(latest, at + d);
      if (!done.has(e.to)) {
        ready.set(e.to, Math.max(ready.get(e.to) ?? 0, at + d));
        indegree.set(e.to, (indegree.get(e.to) ?? 1) - 1);
      }
    }
  };

  const queue = order.filter((n) => indegree.get(n) === 0);
  while (done.size < order.length) {
    let n = queue.shift();
    if (n === undefined) {
      // Everything left waits on something that waits on it: start a shape of a loop nothing else feeds, as if it were a source.
      n = order.find((m) => !done.has(m) && (feedsIn.get(group.get(m)!) ?? 0) === 0) ?? order.find((m) => !done.has(m))!;
    }
    if (done.has(n)) continue;
    process(n);
    for (const e of out.get(n) ?? []) {
      if (!done.has(e.to) && indegree.get(e.to) === 0) queue.push(e.to);
    }
  }
  return { start, cycle: Math.max(MIN_CYCLE, latest + Math.max(0, pause)) };
}
