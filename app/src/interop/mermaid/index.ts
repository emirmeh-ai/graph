import { irToModel } from '../build';
import type { ImportInput, ImportOutput, Importer } from '../registry';
import { extractFlowchart } from './extract';
import { flowchartToIr } from './toIr';

/** Mermaid flowchart text to one draw.io page. Loaded lazily by the registry. */
export const mermaidImporter: Importer = {
  async import(input: ImportInput): Promise<ImportOutput> {
    const text = input.text ?? '';
    const ir = flowchartToIr(await extractFlowchart(text), text);
    return { pages: [{ name: 'Flowchart', modelXml: await irToModel(ir) }], warnings: ir.warnings };
  },
};
