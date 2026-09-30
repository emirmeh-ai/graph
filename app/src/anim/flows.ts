import type { AttributeChange } from '../engine/DiagramEngine';

/**
 * A flow is one animated stream along an edge. Each flow is stored as one edge attribute,
 * `anim_flow_<id>`, holding `key=value` pairs separated by `;` (draw.io keeps unknown attributes
 * untouched, so this survives a round trip). The names are ours, not draw.io's.
 */

export type FlowDirection = 'forward' | 'reverse' | 'both';
export type FlowStyle = 'particle' | 'dash';

export interface Flow {
  /** Unique on its edge; lowercase letters and digits. */
  id: string;
  /** `#rrggbb`. */
  color: string;
  /** Travel speed in diagram px per second (> 0). */
  speed: number;
  direction: FlowDirection;
  style: FlowStyle;
  /** Delay before the flow starts, in seconds (>= 0). */
  offset: number;
}

export const FLOW_ATTR_PREFIX = 'anim_flow_';
export const MAX_FLOWS_PER_EDGE = 8;

export const DEFAULT_FLOW: Omit<Flow, 'id'> = {
  color: '#2563eb',
  speed: 80,
  direction: 'forward',
  style: 'particle',
  offset: 0,
};

const ID_RE = /^[a-z0-9]{1,16}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const DIRECTIONS: readonly FlowDirection[] = ['forward', 'reverse', 'both'];
const STYLES: readonly FlowStyle[] = ['particle', 'dash'];

export function flowAttrName(id: string): string {
  return FLOW_ATTR_PREFIX + id;
}

export function serializeFlow(flow: Flow): string {
  return `color=${flow.color};speed=${flow.speed};dir=${flow.direction};style=${flow.style};offset=${flow.offset}`;
}

/** Parses one attribute value; invalid or missing parts fall back to the defaults. Null when the id is invalid. */
export function parseFlow(id: string, value: string): Flow | null {
  if (!ID_RE.test(id)) return null;
  const flow: Flow = { id, ...DEFAULT_FLOW };
  for (const part of value.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key === 'color' && COLOR_RE.test(val)) flow.color = val.toLowerCase();
    else if (key === 'speed') {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) flow.speed = n;
    } else if (key === 'offset') {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 0) flow.offset = n;
    } else if (key === 'dir' && (DIRECTIONS as readonly string[]).includes(val)) flow.direction = val as FlowDirection;
    else if (key === 'style' && (STYLES as readonly string[]).includes(val)) flow.style = val as FlowStyle;
  }
  return flow;
}

/** The flows on an edge, in attribute-name order, at most MAX_FLOWS_PER_EDGE. */
export function readFlows(attrs: Record<string, string>): Flow[] {
  const flows: Flow[] = [];
  for (const name of Object.keys(attrs).sort()) {
    if (!name.startsWith(FLOW_ATTR_PREFIX)) continue;
    const flow = parseFlow(name.slice(FLOW_ATTR_PREFIX.length), attrs[name]);
    if (flow) flows.push(flow);
    if (flows.length === MAX_FLOWS_PER_EDGE) break;
  }
  return flows;
}

/** The next unused flow id on an edge (`1`, `2`, ...). */
export function nextFlowId(attrs: Record<string, string>): string {
  for (let n = 1; ; n++) if (!(flowAttrName(String(n)) in attrs)) return String(n);
}

/** Change that sets (adds or replaces) a flow on an edge. */
export function setFlowChange(edgeId: string, flow: Flow): AttributeChange {
  return { id: edgeId, attrs: { [flowAttrName(flow.id)]: serializeFlow(flow) } };
}

/** Change that removes a flow from an edge. */
export function removeFlowChange(edgeId: string, flowId: string): AttributeChange {
  return { id: edgeId, attrs: { [flowAttrName(flowId)]: null } };
}
