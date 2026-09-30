/** Structural checks for a `.vsdx` (OPC zip): every part is well-formed XML, content types and relationships resolve. */
import { unzipSync } from 'fflate';

export interface Unpacked {
  files: Record<string, Uint8Array>;
  text(path: string): string;
  xml(path: string): Document;
}

export function unpack(bytes: Uint8Array): Unpacked {
  const files = unzipSync(bytes);
  const text = (p: string) => {
    if (!files[p]) throw new Error(`missing part ${p}`);
    return new TextDecoder().decode(files[p]);
  };
  const xml = (p: string) => {
    const d = new DOMParser().parseFromString(text(p), 'text/xml');
    const err = d.getElementsByTagName('parsererror')[0];
    if (err) throw new Error(`${p} is not well-formed: ${err.textContent}`);
    return d;
  };
  return { files, text, xml };
}

/** Throws with a readable message on the first structural problem. */
export function assertValidPackage(bytes: Uint8Array): Unpacked {
  const u = unpack(bytes);
  const names = Object.keys(u.files);
  if (names[0] !== '[Content_Types].xml') throw new Error('[Content_Types].xml must be the first entry');
  for (const n of names) if (/\.(xml|rels)$/.test(n)) u.xml(n);
  const types = u.xml('[Content_Types].xml');
  const defaults = new Map(Array.from(types.getElementsByTagName('Default')).map((d) => [d.getAttribute('Extension')!, d.getAttribute('ContentType')!]));
  const overrides = new Map(Array.from(types.getElementsByTagName('Override')).map((d) => [d.getAttribute('PartName')!, d.getAttribute('ContentType')!]));
  for (const part of overrides.keys()) if (!u.files[part.slice(1)]) throw new Error(`content type override for missing part ${part}`);
  for (const n of names) {
    if (n === '[Content_Types].xml') continue;
    const ext = n.split('.').pop()!;
    if (!overrides.has(`/${n}`) && !defaults.has(ext)) throw new Error(`no content type for ${n}`);
  }
  for (const n of names.filter((f) => f.endsWith('.rels'))) {
    const base = n.replace(/_rels\/[^/]*\.rels$/, '');
    const seen = new Set<string>();
    for (const r of Array.from(u.xml(n).getElementsByTagName('Relationship'))) {
      const id = r.getAttribute('Id')!;
      if (seen.has(id)) throw new Error(`${n}: duplicate relationship id ${id}`);
      seen.add(id);
      const target = new URL(r.getAttribute('Target')!, `http://x/${base}`).pathname.slice(1);
      if (!u.files[target]) throw new Error(`${n}: target ${target} does not exist`);
    }
  }
  // Every r:id used on a page resolves in that page's rels.
  for (const n of names.filter((f) => /^visio\/pages\/page\d+\.xml$/.test(f))) {
    const relsPath = n.replace('pages/', 'pages/_rels/') + '.rels';
    const ids = new Set(u.files[relsPath] ? Array.from(u.xml(relsPath).getElementsByTagName('Relationship')).map((r) => r.getAttribute('Id')) : []);
    for (const rel of Array.from(u.xml(n).getElementsByTagName('Rel'))) if (!ids.has(rel.getAttribute('r:id'))) throw new Error(`${n}: unresolved r:id ${rel.getAttribute('r:id')}`);
    // Shape ids are unique per page and Connect elements point at existing shapes.
    const doc = u.xml(n);
    const shapeIds = Array.from(doc.getElementsByTagName('Shape')).map((s) => s.getAttribute('ID')!);
    if (new Set(shapeIds).size !== shapeIds.length) throw new Error(`${n}: duplicate shape ids`);
    for (const s of Array.from(doc.getElementsByTagName('Shape'))) {
      // Direct child cells only: section rows may repeat a name across shapes, never within one shape.
      const names = Array.from(s.children).filter((c) => c.tagName === 'Cell').map((c) => c.getAttribute('N')!);
      const dup = names.find((nm, i) => names.indexOf(nm) !== i);
      if (dup) throw new Error(`${n}: shape ${s.getAttribute('ID')} repeats cell ${dup}`);
    }
    for (const c of Array.from(doc.getElementsByTagName('Connect'))) {
      for (const a of ['FromSheet', 'ToSheet']) if (!shapeIds.includes(c.getAttribute(a)!)) throw new Error(`${n}: Connect ${a} points at a missing shape`);
    }
  }
  return u;
}
