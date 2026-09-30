/**
 * The only file that touches the `mermaid` package. It asks mermaid's own parser for the flowchart's data
 * (`mermaidAPI.getDiagramFromText(text).db`, an internal API: the version is pinned and `interop-mermaid-contract` guards it).
 * No rendering happens. Needs a DOM (mermaid pulls in DOMPurify); the app and the vitest setup provide one.
 */

/** Input larger than this is refused before it reaches the parser. */
export const MAX_INPUT_CHARS = 200_000;
/** Vertices plus edges above this are refused: the layout and router would not cope. */
export const MAX_ELEMENTS = 3_000;

export interface RawVertex {
  id: string;
  text?: string;
  type?: string;
  classes?: string[];
  styles?: string[];
  link?: string;
}
export interface RawEdge {
  start: string;
  end: string;
  text?: string;
  type?: string;
  stroke?: string;
}
export interface RawSubGraph {
  id: string;
  title?: string;
  nodes: string[];
  dir?: string;
}
export interface RawFlowchart {
  direction: string;
  vertices: RawVertex[];
  edges: RawEdge[];
  subGraphs: RawSubGraph[];
}

interface FlowDb {
  getVertices(): Map<string, RawVertex> | Record<string, RawVertex>;
  getEdges(): RawEdge[];
  getSubGraphs(): RawSubGraph[];
  getDirection(): string;
}

type Mermaid = typeof import('mermaid').default;
let mermaidPromise: Promise<Mermaid> | undefined;
/** Lazy: the mermaid chunk loads on the first import only. */
function loadMermaid(): Promise<Mermaid> {
  mermaidPromise ??= import('mermaid').then((m) => {
    m.default.initialize({ startOnLoad: false, securityLevel: 'strict', maxTextSize: MAX_INPUT_CHARS, maxEdges: MAX_ELEMENTS });
    return m.default;
  });
  return mermaidPromise;
}

const firstLine = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l) ?? '';

export async function extractFlowchart(text: string): Promise<RawFlowchart> {
  if (text.length > MAX_INPUT_CHARS) throw new Error(`Mermaid text is too large (${text.length} characters; the limit is ${MAX_INPUT_CHARS}).`);
  if (!text.trim()) throw new Error('Mermaid text is empty.');
  const mermaid = await loadMermaid();
  let diagram: Awaited<ReturnType<Mermaid['mermaidAPI']['getDiagramFromText']>>;
  try {
    diagram = await mermaid.mermaidAPI.getDiagramFromText(text);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/UnknownDiagramError|No diagram type detected/i.test(`${(e as Error)?.name} ${msg}`)) {
      throw new Error(`Not a Mermaid diagram I recognise ("${firstLine(text).slice(0, 40)}"). Only flowcharts (graph / flowchart) are supported.`);
    }
    if (/limit exceeded|maximum text size/i.test(msg)) throw new Error(`Diagram is too large: ${msg.split('.')[0]}.`);
    throw new Error(`Mermaid syntax error: ${msg.split('\n').slice(0, 4).join(' ').slice(0, 300)}`);
  }
  if (!/^flowchart/.test(diagram.type)) {
    throw new Error(`Only flowcharts (graph / flowchart) can be imported; this is a "${diagram.type}" diagram.`);
  }
  const db = diagram.db as unknown as FlowDb;
  for (const fn of ['getVertices', 'getEdges', 'getSubGraphs', 'getDirection'] as const) {
    if (typeof db[fn] !== 'function') throw new Error(`The bundled Mermaid version no longer offers ${fn}; the importer needs updating.`);
  }
  const v = db.getVertices();
  const vertices = v instanceof Map ? [...v.values()] : Object.values(v);
  const edges = db.getEdges();
  if (vertices.length + edges.length > MAX_ELEMENTS) {
    throw new Error(`Diagram is too large (${vertices.length} nodes, ${edges.length} edges; the limit is ${MAX_ELEMENTS} in total).`);
  }
  return { direction: db.getDirection(), vertices, edges, subGraphs: db.getSubGraphs() };
}
