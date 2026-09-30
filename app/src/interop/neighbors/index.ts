import { iconDataUri } from '../../icons';
import { irToModel } from '../build';
import type { ImportInput, ImportOutput, Importer } from '../registry';
import { neighborsToIr, VENDORS } from './toIr';
import type { Vendor } from './parse';

/** Wrong-vendor override strings are an error, not silently ignored. */
const vendorOption = (v: string | undefined): Vendor | undefined => {
  if (!v || v === 'auto') return undefined;
  if (!(VENDORS as readonly string[]).includes(v)) throw new Error(`Unknown vendor "${v}" (use one of ${VENDORS.join(', ')}, or auto).`);
  return v as Vendor;
};

/** CDP/LLDP neighbour output to one draw.io page. Loaded lazily by the registry. */
export const neighborsImporter: Importer = {
  async import(input: ImportInput): Promise<ImportOutput> {
    const { graph, icons } = neighborsToIr(input.text ?? '', { hostname: input.options?.hostname, vendor: vendorOption(input.options?.vendor) });
    if (graph.nodes.length === 0) throw new Error(graph.warnings[0] ?? 'No neighbours found.');
    if (icons.size > 0) {
      const { ICONS } = await import('../../icons/library');
      const svg = new Map(ICONS.map((i) => [i.id, i.svg]));
      for (const n of graph.nodes) {
        const s = svg.get(icons.get(n.id) ?? '');
        if (s)
          n.style = {
            shape: 'image',
            image: iconDataUri(s),
            verticalLabelPosition: 'bottom',
            verticalAlign: 'top',
            labelPosition: 'center',
            align: 'center',
          };
      }
    }
    return { pages: [{ name: 'Neighbours', modelXml: await irToModel(graph) }], warnings: graph.warnings };
  },
};
