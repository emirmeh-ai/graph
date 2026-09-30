import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { terraformImporter } from '../src/interop/terraform';
import { parseTerraform } from '../src/interop/terraform/parse';
import { tfToIr } from '../src/interop/terraform/toIr';
import { ICONS } from '../src/icons/library';
import { assertUsableTopology } from './interop-quality';

const dir = join(import.meta.dirname, '..', '..', 'fixtures', 'interop', 'terraform');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
/**
 * Findings, not loosened checks (p4-status, "Code review fixes"): in the routed VPC state the router sends these edges
 * straight through a shape that is not one of their ends (16 of the 133 edges; e36, e41, e52, e53, e120, e123, e124, e127 end on an empty group). Each entry is asserted to still do so.
 */
const KNOWN_CUTS: Record<string, string[]> = {
  'aws-vpc-modules-state.json': ['e105', 'e11', 'e115', 'e120', 'e123', 'e124', 'e127', 'e17', 'e27', 'e36', 'e41', 'e51', 'e52', 'e53', 'e70', 'e82'],
};
const icons = new Map(ICONS.map((i) => [i.id, i.svg]));

// The 40-node, 133-edge state takes about two minutes inside assertUsableTopology (routing and re-route checks), not in the importer (0.4 s).
describe('terraform fixtures are usable topologies', { timeout: 600_000 }, () => {
  it('has the sample set', () => {
    expect(files.length).toBeGreaterThanOrEqual(3);
    expect(files.some((f) => f.includes('azure'))).toBe(true);
    expect(files.some((f) => f.includes('gcp'))).toBe(true);
    expect(files.some((f) => f.includes('state'))).toBe(true);
  });

  it.each(files)('%s', async (f) => {
    const text = readFileSync(join(dir, f), 'utf8');
    const parsed = parseTerraform(text);
    const ir = tfToIr(parsed, icons);
    const out = await terraformImporter.import({ name: f, text });
    const vertices = ir.nodes.length + ir.groups.length;
    const r = await assertUsableTopology(out.pages[0].modelXml, { expected: { vertices, edges: ir.edges.length }, knownCuts: KNOWN_CUTS[f] });
    expect(r.vertices).toBe(vertices);
    // Edges with a group at one end are container edges; the rest must all have been routed (counts come from the IR, not the model).
    // A group with no member is a plain shape to the router, so only groups that hold something count as containers.
    const holders = new Set(ir.groups.filter((g) => [...ir.nodes, ...ir.groups].some((m) => m.group === g.id)).map((g) => g.id));
    const containerEdges = ir.edges.filter((e) => holders.has(e.from) || holders.has(e.to)).length;
    expect(r.containerEdges).toBe(containerEdges);
    expect(r.routable).toBe(ir.edges.length - containerEdges);
    // Not every fixture has edges (a plan of unrelated resources has none); when there are edges between leaf shapes, they are routed.
    if (ir.edges.length > containerEdges) expect(r.routable).toBeGreaterThan(0);
    expect(r.cuts).toEqual([...(KNOWN_CUTS[f] ?? [])].sort());
    // Every managed resource is a node or a group.
    expect(vertices).toBe(parsed.resources.length);
    expect(out.pages[0].modelXml).not.toMatch(/admin_password|\*{6}/);

    const group = (t: string) => ir.groups.find((g) => g.attrs?.tf_type === t);
    if (f === 'aws-vpc-modules-state.json') {
      expect(parsed.source).toBe('state');
      expect(parsed.dataSkipped).toBeGreaterThan(0);
      const vpc = ir.groups.filter((g) => g.attrs?.tf_type === 'aws_vpc');
      expect(vpc.length).toBeGreaterThan(0);
      const subnets = ir.groups.filter((g) => g.attrs?.tf_type === 'aws_subnet');
      expect(subnets).toHaveLength(6);
      expect(subnets.every((s) => vpc.some((v) => v.id === s.group))).toBe(true);
      expect(ir.edges.length).toBeGreaterThan(10);
      const grouped = await terraformImporter.import({ name: f, text, options: { modules: 'groups' } });
      expect(grouped.pages[0].modelXml).toContain('tf_address="module.vpc"');
      const collapsed = tfToIr(parsed, icons, { modules: 'collapsed' });
      expect(collapsed.nodes.length + collapsed.groups.length).toBeLessThan(vertices);
    }
    if (f === 'azure-network-vm-plan.json') {
      expect(parsed.source).toBe('plan');
      const rg = group('azurerm_resource_group')!;
      const vnet = group('azurerm_virtual_network')!;
      expect(vnet.group).toBe(rg.id);
      expect(ir.groups.filter((g) => g.attrs?.tf_type === 'azurerm_subnet').every((s) => s.group === vnet.id)).toBe(true);
      expect(ir.nodes.find((n) => n.attrs?.tf_type === 'azurerm_network_interface')!.group).toBeDefined();
    }
    if (f === 'gcp-network-state.json') {
      const net = group('google_compute_network')!;
      const subs = ir.groups.filter((g) => g.attrs?.tf_type === 'google_compute_subnetwork');
      expect(subs).toHaveLength(3);
      expect(subs.every((s) => s.group === net.id)).toBe(true);
    }
    if (f === 'aws-vpc-subnet-plan.json') {
      expect(group('aws_subnet')!.group).toBe(group('aws_vpc')!.id);
    }
  });
});
