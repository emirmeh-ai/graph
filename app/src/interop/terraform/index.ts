import { irToModel } from '../build';
import type { ImportInput, ImportOutput, Importer } from '../registry';
import { parseTerraform } from './parse';
import { parseModuleMode, tfToIr } from './toIr';

/** `terraform show -json` output (state or plan) to one draw.io page. Loaded lazily by the registry. */
export const terraformImporter: Importer = {
  async import(input: ImportInput): Promise<ImportOutput> {
    const parsed = parseTerraform(input.text ?? '');
    const { ICONS } = await import('../../icons/library');
    const icons = new Map(ICONS.map((i) => [i.id, i.svg]));
    const ir = tfToIr(parsed, icons, { modules: parseModuleMode(input.options?.modules) });
    return { pages: [{ name: parsed.source === 'plan' ? 'Terraform plan' : 'Terraform state', modelXml: await irToModel(ir) }], warnings: ir.warnings };
  },
};
