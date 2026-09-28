/**
 * draw.io keeps custom data on an `<object label="..." key="value">` wrapper; maxGraph exposes it as
 * the cell's value (an Element). Plain cells have a string value. These helpers read and rewrite
 * either form without losing the other data.
 */

export const isElement = (value: unknown): value is Element =>
  typeof value === 'object' && value !== null && (value as Node).nodeType === 1;

export function labelOf(value: unknown): string {
  if (isElement(value)) return value.getAttribute('label') ?? '';
  return value === null || value === undefined ? '' : String(value);
}

export function attrsOf(value: unknown): Record<string, string> {
  if (!isElement(value)) return {};
  const out: Record<string, string> = {};
  for (const a of Array.from(value.attributes)) if (a.name !== 'label' && a.name !== 'id') out[a.name] = a.value;
  return out;
}

const newObject = (label: string): Element => {
  const el = new DOMParser().parseFromString('<object/>', 'text/xml').documentElement;
  el.setAttribute('label', label);
  return el;
};

/** A copy of `value` with a new label; metadata is kept. */
export function withLabel(value: unknown, label: string): unknown {
  if (!isElement(value)) return label;
  const copy = value.cloneNode(true) as Element;
  copy.setAttribute('label', label);
  return copy;
}

/** A copy of `value` (turned into an object if it was a plain label) with attributes set or removed. */
export function withAttributes(value: unknown, attrs: Record<string, string | null>): Element {
  const copy = isElement(value) ? (value.cloneNode(true) as Element) : newObject(labelOf(value));
  for (const [name, v] of Object.entries(attrs)) {
    if (name === 'id' || name === 'label') throw new Error(`"${name}" is not a custom attribute`);
    if (v === null || v === '') copy.removeAttribute(name);
    else copy.setAttribute(name, v);
  }
  return copy;
}
