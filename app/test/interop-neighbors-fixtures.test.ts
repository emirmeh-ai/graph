import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument } from '../src/io/document';
import { neighborsImporter } from '../src/interop/neighbors';
import { neighborsToIr } from '../src/interop/neighbors/toIr';
import { buildSchedule } from '../src/schedule/schedule';
import { assertUsableTopology } from './interop-quality';

const dir = join(import.meta.dirname, '..', '..', 'fixtures', 'interop', 'neighbors');
const files = readdirSync(dir).filter((f) => f.endsWith('.txt'));
const read = (f: string) => readFileSync(join(dir, f), 'utf8');
// Real samples carry no prompt line: the caller supplies the local device name (the dialog's hostname field).
const opts = (f: string) => (f.startsWith('synthetic') || f.startsWith('junos-lldp-detail') ? undefined : { hostname: 'local-sw' });

let engine: MaxGraphEngine | undefined;
afterEach(() => engine?.destroy());

describe('neighbour fixtures are usable topologies with ports in the cable schedule', { timeout: 120_000 }, () => {
  it('has the sample set', () => {
    for (const p of ['cisco_ios_show_cdp', 'cisco_nxos_show_cdp', 'cisco_ios_show_lldp', 'cisco_nxos_show_lldp', 'arista_eos', 'juniper_junos']) {
      expect(files.filter((f) => f.startsWith(p)).length, p).toBeGreaterThanOrEqual(p.startsWith('juniper') ? 2 : 3);
    }
    expect(files).toContain('synthetic-campus.txt');
  });

  it.each(files)('%s', async (f) => {
    const options = opts(f);
    const { graph } = neighborsToIr(read(f), options);
    expect(graph.edges.length, 'parsed no links').toBeGreaterThan(0);
    const out = await neighborsImporter.import({ name: f, text: read(f), options });
    const r = await assertUsableTopology(out.pages[0].modelXml, { expected: { vertices: graph.nodes.length, edges: graph.edges.length } });
    expect(r.vertices).toBe(graph.nodes.length);
    // Devices are plain shapes (no groups), so every link is routable.
    expect(graph.groups ?? []).toHaveLength(0);
    expect(r.containerEdges).toBe(0);
    expect(r.routable).toBe(graph.edges.length);
    expect(r.routable).toBeGreaterThan(0);

    engine = new MaxGraphEngine();
    await openDocument(engine, out.pages[0].modelXml);
    const rows = buildSchedule(engine.getCells());
    expect(rows).toHaveLength(graph.edges.length);
    for (const row of rows) {
      expect(row.fromDevice).not.toBe('');
      expect(row.toDevice).not.toBe('');
      // This upstream sample has no local interface at all (LLDP detail from an NX-OS box, no `Local Port id`).
      if (f !== 'cisco_ios_show_lldp_neighbors_detail2.txt') expect(row.fromPort, `${row.fromDevice} -> ${row.toDevice}`).not.toBe('');
    }
    // Every edge that has a far port shows it too; short tables and detail output nearly always do.
    expect(rows.filter((row) => row.toPort !== '').length).toBeGreaterThan(rows.length / 2);
    const attrs = graph.edges.map((e) => e.attrs?.port_a ?? '');
    expect(rows.map((row) => row.fromPort).sort()).toEqual(attrs.sort());
  });

  it('the synthetic campus merges to the expected topology', () => {
    const { graph, icons } = neighborsToIr(read('synthetic-campus.txt'));
    const names = graph.nodes.map((n) => n.label).sort();
    expect(names).toEqual(['acc1', 'ap-lobby', 'core1', 'dist1', 'dist2', 'fw1', 'tor1', '00aa.bb00.0002'].sort());
    const label = (id: string) => graph.nodes.find((n) => n.id === id)!.label;
    const pairs = graph.edges.map((e) => `${label(e.from)}:${e.attrs?.port_a}=${label(e.to)}:${e.attrs?.port_b}`).sort();
    expect(pairs).toEqual(
      [
        'core1:TenGigabitEthernet1/1/1=dist1:TenGigabitEthernet1/1/1',
        'core1:TenGigabitEthernet1/1/2=dist1:TenGigabitEthernet1/1/2',
        'core1:GigabitEthernet1/0/3=dist2:GigabitEthernet1/0/1',
        'core1:GigabitEthernet1/0/10=fw1:GigabitEthernet0/0',
        'dist1:GigabitEthernet1/0/2=acc1:GigabitEthernet0/49',
        'acc1:GigabitEthernet0/5=ap-lobby:Ethernet0',
        'acc1:GigabitEthernet0/6=00aa.bb00.0002:Port 1',
        'tor1:Ethernet1=dist1:GigabitEthernet1/0/3',
        'tor1:Ethernet2=dist2:GigabitEthernet1/0/4',
      ].sort(),
    );
    // dist1 <-> acc1 was seen from both ends (CDP on dist1, LLDP on acc1): one edge, not two.
    expect(pairs.filter((p) => p.includes('acc1') && p.includes('dist1'))).toHaveLength(1);
    expect(graph.warnings.join('\n')).toMatch(/2 parallel links between core1 and dist1.*LAG/);
    expect(icons.get(graph.nodes.find((n) => n.label === 'ap-lobby')!.id)).toBe('access-point');
    expect(icons.get(graph.nodes.find((n) => n.label === 'fw1')!.id)).toBe('firewall');
  });
});
