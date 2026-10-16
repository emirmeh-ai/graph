import { FLOW_ATTR_PREFIX, cleanLabel, serializeFlow, DEFAULT_FLOW } from '../../anim/flows';
import { MAX_NAME, MAX_SCENES, SCENES_ATTR, serializeScenes, type Scene } from '../../anim/scenes';
import { irToModel } from '../build';
import { emptyGraph, type IrGraph } from '../ir';
import type { ImportInput, ImportOutput, Importer } from '../registry';

/**
 * Replays a recorded request trace as an animated diagram: one shape per host (HAR) or service (OpenTelemetry), one connector per
 * caller and callee pair with a particle flow, and one scene per call in time order, each with a caption. Only method, host, path
 * (no query string), status, name and timing are read; headers, cookies, bodies and attributes never are. Everything runs in the
 * browser: the file is not uploaded.
 */

/** Most shapes and calls shown; the rest are counted in a note. */
export const MAX_HOSTS = 40;
const MAX_SCENE_COUNT = MAX_SCENES;
const MAX_SPANS = 200_000;
const MAX_ENTRIES = 50_000;

// eslint-disable-next-line no-control-regex
const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** One call from one shape to another. */
export interface TraceCall {
  from: string;
  to: string;
  /** Short name of the call, for the scene name and the token label. */
  name: string;
  /** What the presenter would say about it. */
  caption: string;
  /** Milliseconds since the first call. */
  at: number;
  error: boolean;
}

const COLORS = ['#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#dc2626'];

/** Calls to an IR with one connector per pair and scenes in time order. Pure (the layout comes after). */
export function callsToIr(calls: TraceCall[], source: string, firstNode?: string): { ir: IrGraph; shown: number } {
  const ir = emptyGraph();
  ir.direction = 'RIGHT';
  const nodeIds = new Map<string, string>();
  const node = (name: string) => {
    let id = nodeIds.get(name);
    if (!id) {
      id = `n${nodeIds.size + 1}`;
      nodeIds.set(name, id);
      ir.nodes.push({ id, label: name, shape: name === firstNode ? 'ellipse' : 'rounded' });
    }
    return id;
  };
  const sorted = [...calls].sort((a, b) => a.at - b.at);
  const hosts = new Set<string>();
  const kept: TraceCall[] = [];
  let dropped = 0;
  for (const c of sorted) {
    const add = [c.from, c.to].filter((h) => !hosts.has(h));
    if (hosts.size + add.length > MAX_HOSTS) {
      dropped++;
      continue;
    }
    for (const h of add) hosts.add(h);
    kept.push(c);
  }
  const pairs = new Map<string, { id: string; from: string; to: string; names: Map<string, number>; count: number }>();
  for (const c of kept) {
    const key = `${c.from}\u0000${c.to}`;
    let p = pairs.get(key);
    if (!p) {
      p = { id: `p${pairs.size + 1}`, from: node(c.from), to: node(c.to), names: new Map(), count: 0 };
      pairs.set(key, p);
    }
    p.count++;
    p.names.set(c.name, (p.names.get(c.name) ?? 0) + 1);
  }
  let colour = 0;
  for (const p of pairs.values()) {
    const common = [...p.names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    const flow = serializeFlow({ id: '1', ...DEFAULT_FLOW, color: COLORS[colour++ % COLORS.length]!, label: cleanLabel(common) });
    ir.edges.push({ id: p.id, from: p.from, to: p.to, label: p.count > 1 ? `${p.count} calls` : '', attrs: { [`${FLOW_ATTR_PREFIX}1`]: flow } });
  }
  const scenes: Scene[] = [];
  for (const c of kept.slice(0, MAX_SCENE_COUNT)) {
    const p = pairs.get(`${c.from}\u0000${c.to}`)!;
    scenes.push({ name: c.name.slice(0, MAX_NAME), flows: [p.id], layers: [], duration: null, caption: c.caption });
  }
  const text = serializeScenes(scenes);
  ir.docAttrs = { anim_mode: 'scenario', ...(text ? { [SCENES_ATTR]: text } : {}) };
  if (dropped) ir.warnings.push(`${dropped} call${dropped === 1 ? '' : 's'} to or from hosts beyond the first ${MAX_HOSTS} ${dropped === 1 ? 'was' : 'were'} left out.`);
  if (kept.length > MAX_SCENE_COUNT) ir.warnings.push(`Only the first ${MAX_SCENE_COUNT} of ${kept.length} calls became scenes; every call still flows on its connector.`);
  ir.warnings.push(`Read from ${source}. Only method, host, path without query, status and timing were used; nothing left this browser. The path stays in the captions, so check it for tokens before sharing the file.`);
  return { ir, shown: kept.length };
}

// ---------------------------------------------------------------- HAR

interface HarEntry {
  startedDateTime?: unknown;
  time?: unknown;
  request?: { method?: unknown; url?: unknown };
  response?: { status?: unknown };
}

export function harToCalls(root: unknown): TraceCall[] {
  const entries = (root as { log?: { entries?: unknown } } | null)?.log?.entries;
  if (!Array.isArray(entries)) throw new Error('this is not a HAR file (no log.entries)');
  if (entries.length > MAX_ENTRIES) throw new Error(`the HAR has more than ${MAX_ENTRIES} requests`);
  const parsed = (entries as (HarEntry | null)[])
    .map((e) => {
      if (typeof e !== 'object' || e === null) return null;
      let url: URL;
      try {
        url = new URL(String(e.request?.url ?? ''));
      } catch {
        return null;
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      const t = Date.parse(String(e.startedDateTime ?? ''));
      if (!Number.isFinite(t)) return null; // no usable start time: it cannot be placed in the order
      return { url, t, method: clean(e.request?.method, 10).toUpperCase() || 'GET', status: Number(e.response?.status) || 0, ms: Math.max(0, Math.round(Number(e.time) || 0)) };
    })
    .filter((e): e is NonNullable<typeof e> => e !== null);
  const t0 = Math.min(...parsed.map((e) => e.t));
  return parsed.map((e) => {
    const path = clean(e.url.pathname, 60) || '/';
    const name = `${e.method} ${path}`;
    const host = clean(e.url.host, 60);
    return {
      from: 'Browser',
      to: host,
      name,
      caption: `${e.method} ${host}${path}${e.status ? ` returned ${e.status}` : ''}${e.ms ? ` in ${e.ms} ms` : ''}.`,
      at: e.t - t0,
      error: e.status >= 400,
    };
  });
}

// ---------------------------------------------------------------- OpenTelemetry (OTLP JSON)

interface OtlpAttr {
  key?: unknown;
  value?: { stringValue?: unknown };
}
interface OtlpSpan {
  spanId?: unknown;
  parentSpanId?: unknown;
  name?: unknown;
  startTimeUnixNano?: unknown;
  endTimeUnixNano?: unknown;
  status?: { code?: unknown };
}

const nanos = (v: unknown): bigint => {
  try {
    return typeof v === 'string' || typeof v === 'number' ? BigInt(v) : 0n;
  } catch {
    return 0n;
  }
};

export function otlpToCalls(root: unknown): TraceCall[] {
  const rs = (root as { resourceSpans?: unknown } | null)?.resourceSpans;
  if (!Array.isArray(rs)) throw new Error('this is not OpenTelemetry JSON (no resourceSpans)');
  const spans = new Map<string, { service: string; name: string; start: bigint; end: bigint; parent: string; error: boolean }>();
  for (const r of (rs as unknown[]).filter((x) => typeof x === 'object' && x !== null) as { resource?: { attributes?: OtlpAttr[] }; scopeSpans?: { spans?: OtlpSpan[] }[] }[]) {
    const service = clean((r.resource?.attributes ?? []).find((a) => a.key === 'service.name')?.value?.stringValue, 60) || 'unknown service';
    for (const scope of r.scopeSpans ?? []) {
      for (const s of (scope.spans ?? []).filter((x): x is OtlpSpan => typeof x === 'object' && x !== null)) {
        if (spans.size >= MAX_SPANS) throw new Error(`the trace has more than ${MAX_SPANS} spans`);
        const id = clean(s.spanId, 64);
        if (!id) continue;
        spans.set(id, { service, name: clean(s.name, 60) || 'span', start: nanos(s.startTimeUnixNano), end: nanos(s.endTimeUnixNano), parent: clean(s.parentSpanId, 64), error: Number(s.status?.code) === 2 });
      }
    }
  }
  const calls: TraceCall[] = [];
  let t0 = -1n;
  for (const s of spans.values()) if (t0 < 0n || (s.start > 0n && s.start < t0)) t0 = s.start;
  for (const s of spans.values()) {
    const parent = s.parent ? spans.get(s.parent) : undefined;
    if (!parent || parent.service === s.service) continue; // only calls between services move on the diagram
    const ms = Number((s.end - s.start) / 1_000_000n);
    calls.push({
      from: parent.service,
      to: s.service,
      name: s.name,
      caption: `${parent.service} calls ${s.service}: ${s.name}${ms > 0 ? ` (${ms} ms)` : ''}${s.error ? ', which failed' : ''}.`,
      at: Number((s.start - t0) / 1_000_000n),
      error: s.error,
    });
  }
  return calls;
}

export const traceImporter: Importer = {
  async import(input: ImportInput): Promise<ImportOutput> {
    let root: unknown;
    try {
      root = JSON.parse(input.text ?? '');
    } catch {
      throw new Error('the file is not valid JSON');
    }
    const isHar = !!(root as { log?: unknown } | null)?.log;
    const calls = isHar ? harToCalls(root) : otlpToCalls(root);
    if (!calls.length) throw new Error(isHar ? 'the HAR has no http or https requests' : 'the trace has no calls between services (every span stays inside one service)');
    const { ir } = callsToIr(calls, isHar ? 'a HAR file' : 'an OpenTelemetry trace', isHar ? 'Browser' : undefined);
    return { pages: [{ name: isHar ? 'HAR replay' : 'Trace replay', modelXml: await irToModel(ir) }], warnings: ir.warnings };
  },
};
