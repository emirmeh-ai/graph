/**
 * Checks an `<mxGraphModel>` before it is handed to the engine. The engine's loader is lenient: malformed XML, a
 * missing root or a dangling parent does not throw, it silently yields a wrecked diagram. An import must therefore be
 * rejected up front, while the open diagram is still untouched. Throws with a reason; returns nothing.
 */
export function validateModelXml(modelXml: string): void {
  // A DOCTYPE can declare entities that expand into something huge; draw.io files never carry one.
  if (/<!(?:DOCTYPE|ENTITY)/i.test(modelXml)) throw new Error('the imported diagram has a DOCTYPE or ENTITY declaration');
  const doc = new DOMParser().parseFromString(modelXml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('the imported diagram is not well-formed XML');
  const model = doc.documentElement;
  if (model.nodeName !== 'mxGraphModel') throw new Error('the imported diagram has no mxGraphModel');
  const root = [...model.children].find((c) => c.nodeName === 'root');
  if (!root) throw new Error('the imported diagram has no root element');

  const ids = new Set<string>();
  const parents: Array<[string, string | null]> = [];
  for (const el of root.children) {
    const cell = el.nodeName === 'mxCell' ? el : [...el.children].find((c) => c.nodeName === 'mxCell');
    const id = el.getAttribute('id');
    if (!cell || !id) throw new Error('the imported diagram has a cell without an id');
    if (ids.has(id)) throw new Error(`the imported diagram uses the id "${id}" twice`);
    ids.add(id);
    parents.push([id, cell.getAttribute('parent')]);
  }
  if (!ids.size) throw new Error('the imported diagram has no cells');
  if (!parents.some(([, p]) => p === null)) throw new Error('the imported diagram has no root cell');
  for (const [id, parent] of parents) {
    if (parent !== null && !ids.has(parent)) throw new Error(`cell "${id}" points at a missing parent "${parent}"`);
  }
  // A parent loop would hang or overflow anything that walks up the tree.
  const parentOf = new Map(parents);
  for (const [id] of parents) {
    let at: string | null | undefined = id;
    for (let hops = 0; at; hops++) {
      if (hops > parents.length) throw new Error(`cell "${id}" is its own ancestor`);
      at = parentOf.get(at);
    }
  }
}
