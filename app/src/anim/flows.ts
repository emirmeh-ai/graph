import type { AttributeChange } from '../engine/DiagramEngine';

/**
 * A flow is one animated stream along an edge. Each flow is stored as one edge attribute,
 * `anim_flow_<id>`, holding `key=value` pairs separated by `;` (draw.io keeps unknown attributes
 * untouched, so this survives a round trip). The names are ours, not draw.io's.
 */

export type FlowDirection = 'forward' | 'reverse' | 'both';
export type FlowStyle = 'particle' | 'dash' | 'pulse';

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
  /**
   * Take speed and dot spacing from the edge's link speed (see rate.ts) instead of `speed`. Stored as `follow=link`,
   * written only when true, so existing attribute values do not change; older builds skip the unknown key and use `speed`.
   */
  followLink: boolean;
  /**
   * Short text that rides on the dots of a particle flow instead of the link speed (a token name such as `GET /api`). Written only
   * when set; at most MAX_LABEL characters, with no `;`, `=`, `<`, `>` or control characters.
   */
  label?: string;
}

export const MAX_LABEL = 24;

/** A token label made safe to store: plain characters only, trimmed, at most MAX_LABEL long. */
export function cleanLabel(v: unknown): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f;=<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).trim() : '';
}

export const FLOW_ATTR_PREFIX = 'anim_flow_';
export const MAX_FLOWS_PER_EDGE = 8;

export const DEFAULT_FLOW: Omit<Flow, 'id'> = {
  color: '#2563eb',
  speed: 80,
  direction: 'forward',
  style: 'particle',
  offset: 0,
  followLink: false,
};

const ID_RE = /^[a-z0-9]{1,16}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const DIRECTIONS: readonly FlowDirection[] = ['forward', 'reverse', 'both'];
const STYLES: readonly FlowStyle[] = ['particle', 'dash', 'pulse'];

export function flowAttrName(id: string): string {
  return FLOW_ATTR_PREFIX + id;
}

export function serializeFlow(flow: Flow): string {
  const base = `color=${flow.color};speed=${flow.speed};dir=${flow.direction};style=${flow.style};offset=${flow.offset}`;
  const label = cleanLabel(flow.label);
  return `${base}${flow.followLink ? ';follow=link' : ''}${label ? `;label=${label}` : ''}`;
}

/** Parses one attribute value; invalid or missing parts fall back to the defaults. Null when the id is invalid. */
export function parseFlow(id: string, value: string): Flow | null {
  if (!ID_RE.test(id) || id === LEGACY_FLOW_ID) return null;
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
    else if (key === 'follow') flow.followLink = val === 'link';
    else if (key === 'label') {
      const t = cleanLabel(val);
      if (t) flow.label = t;
    } else if (key === 'style' && (STYLES as readonly string[]).includes(val)) flow.style = val as FlowStyle;
  }
  return flow;
}

/**
 * Files from the early fixtures describe one flow with separate attributes: `anim_speed` (a multiplier of
 * LEGACY_BASE_SPEED), `anim_color`, `anim_direction` or `anim_dir`. They are read as a flow with id `legacy` and
 * are never rewritten until that flow is edited (see migrateLegacyChange).
 */
export const LEGACY_FLOW_ID = 'legacy';
export const LEGACY_BASE_SPEED = 80;
const LEGACY_ATTRS = ['anim_speed', 'anim_color', 'anim_direction', 'anim_dir'] as const;

export function legacyFlow(attrs: Record<string, string>): Flow | null {
  if (!LEGACY_ATTRS.some((a) => a in attrs)) return null;
  const flow: Flow = { id: LEGACY_FLOW_ID, ...DEFAULT_FLOW };
  const color = attrs.anim_color;
  if (color && COLOR_RE.test(color)) flow.color = color.toLowerCase();
  const mult = Number(attrs.anim_speed);
  if (attrs.anim_speed && Number.isFinite(mult) && mult > 0) flow.speed = mult * LEGACY_BASE_SPEED;
  const dir = attrs.anim_direction ?? attrs.anim_dir;
  if (dir && (DIRECTIONS as readonly string[]).includes(dir)) flow.direction = dir as FlowDirection;
  return flow;
}

/** Attribute changes that remove the legacy flow's attributes from an edge. */
export function legacyClear(attrs: Record<string, string>): Record<string, null> {
  return Object.fromEntries(LEGACY_ATTRS.filter((a) => a in attrs).map((a) => [a, null]));
}

/** Moves a legacy flow to the current form on its edge: writes it as flow `id` and removes the old attributes. */
export function migrateLegacyChange(edgeId: string, attrs: Record<string, string>, flow: Flow): AttributeChange {
  const id = nextFlowId(attrs);
  return { id: edgeId, attrs: { ...legacyClear(attrs), [flowAttrName(id)]: serializeFlow({ ...flow, id }) } };
}

/** The flows on an edge, in attribute-name order, at most MAX_FLOWS_PER_EDGE; a legacy flow comes last. */
export function readFlows(attrs: Record<string, string>): Flow[] {
  const flows: Flow[] = [];
  for (const name of Object.keys(attrs).sort()) {
    if (!name.startsWith(FLOW_ATTR_PREFIX)) continue;
    const flow = parseFlow(name.slice(FLOW_ATTR_PREFIX.length), attrs[name]);
    if (flow) flows.push(flow);
    if (flows.length === MAX_FLOWS_PER_EDGE) break;
  }
  const legacy = legacyFlow(attrs);
  if (legacy && flows.length < MAX_FLOWS_PER_EDGE) flows.push(legacy);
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
