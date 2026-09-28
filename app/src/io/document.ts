import { parseDrawioFile, serializeDrawioFile, type DrawioFile } from '@graph/drawio';
import type { DiagramEngine } from '../engine/DiagramEngine';

/**
 * The open file: the parsed container plus which page the engine is showing. Pages the editor is
 * not showing are kept verbatim and written back on save.
 */
export interface OpenDocument {
  file: DrawioFile;
  activeIndex: number;
}

const EMPTY_MODEL = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>';

export function newDocument(engine: DiagramEngine): OpenDocument {
  const file: DrawioFile = { fileAttrs: {}, pages: [{ name: 'Page-1', modelXml: EMPTY_MODEL, modelAttrs: {} }] };
  engine.load(EMPTY_MODEL);
  return { file, activeIndex: 0 };
}

/** Parses `.drawio` text and shows its first page. Throws (leaving the engine untouched) if the text is not a draw.io file. */
export async function openDocument(engine: DiagramEngine, text: string): Promise<OpenDocument> {
  const file = await parseDrawioFile(text);
  engine.load(file.pages[0].modelXml);
  return { file, activeIndex: 0 };
}

export function saveDocument(engine: DiagramEngine, doc: OpenDocument): string {
  return serializeDrawioFile(doc.file, doc.activeIndex, engine.serialize());
}
