import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { neighborsToIr, SPEED_WARNING } from '../src/interop/neighbors/toIr';
import { parseTerraform } from '../src/interop/terraform/parse';
import { explicitBandwidth } from '../src/interop/terraform/attrs';
import { tfToIr } from '../src/interop/terraform/toIr';
import { mapVisioSpeeds } from '../src/interop/vsdx/speeds';
import { detectSpeedChanges, detectSpeedsFromLabels, singleSpeedIn } from '../src/interop/detectSpeeds';
import { speedAttrs } from '../src/interop/speedAttrs';
import type { AttributeChange, CellInfo } from '../src/engine/DiagramEngine';
import { ICONS } from '../src/icons/library';

const dir = join(import.meta.dirname, '..', '..', 'fixtures', 'interop', 'neighbors');
const sample = (f: string) => readFileSync(join(dir, f), 'utf8');
const speeds = (f: string, hostname: string | undefined = 'local-sw') =>
  neighborsToIr(sample(f), hostname ? { hostname } : undefined).graph.edges.map((e) => [e.attrs?.port_a, e.attrs?.port_b, e.attrs?.link_speed ?? null]);

describe('speedAttrs', () => {
  it('builds both attributes, canonical, and nothing for blank', () => {
    expect(speedAttrs('10g')).toEqual({ link_speed: '10 Gbps', link_speed_bps: '10000000000' });
    expect(speedAttrs('')).toEqual({});
  });
});

describe('CDP/LLDP link speed from interface names', () => {
  const warns = (f: string, h?: string) => neighborsToIr(sample(f), h === '' ? undefined : { hostname: h ?? 'local-sw' }).graph.warnings;

  it('Cisco IOS CDP detail (real sample): Gi and Gi is 1 Gbps, Gi to Ethernet0 uses the known end', () => {
    const rows = speeds('cisco_ios_show_cdp_neighbors_detail.txt');
    expect(rows).toHaveLength(4);
    for (const r of rows) expect(r[2]).toBe('1 Gbps');
    expect(warns('cisco_ios_show_cdp_neighbors_detail.txt')).toContain(SPEED_WARNING);
  });

  it('NX-OS CDP (real sample): Fa end gives the minimum, Eth to Eth is left blank', () => {
    const rows = speeds('cisco_nxos_show_cdp_neighbors.txt');
    expect(rows.find((r) => r[1] === 'FastEthernet1/0/9')?.[2]).toBe('100 Mbps');
    expect(rows.find((r) => r[0] === 'mgmt1')?.[2]).toBe('1 Gbps');
    for (const r of rows.filter((x) => String(x[0]).startsWith('Ethernet'))) expect(r[2]).toBeNull();
  });

  it('Arista LLDP (real sample): every name is ambiguous, so no speed and no warning', () => {
    for (const r of speeds('arista_eos_show_lldp_neighbors.txt')) expect(r[2]).toBeNull();
    expect(warns('arista_eos_show_lldp_neighbors.txt')).not.toContain(SPEED_WARNING);
  });

  it('Junos LLDP (real sample): ge- is 1 Gbps', () => {
    const rows = speeds('juniper_junos_show_lldp_neighbors.txt');
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r[2]).toBe('1 Gbps');
  });

  it('mixed vendors take the slower end; a known end beats an unknown one', () => {
    const rows = speeds('cisco_ios_show_lldp_neighbors_detail1.txt');
    expect(rows.find((r) => r[1] === 'ge-0/0/0.0')?.[2]).toBe('1 Gbps');
    const campus = speeds('synthetic-campus.txt', undefined);
    expect(campus.find((r) => r[0] === 'TenGigabitEthernet1/1/1')?.[2]).toBe('10 Gbps');
    expect(campus.find((r) => r[0] === 'Ethernet1')?.[2]).toBe('1 Gbps');
  });

  it('inline: Te to Gi is 1 Gbps, et- and Eth are blank, speed attributes come as a pair', () => {
    const text = [
      'sw1#show cdp neighbors',
      'Device ID  Local Intrfce  Holdtme  Capability  Platform  Port ID',
      'a  Ten 1/1  120  S I  WS-C3850  Gig 1/0/1',
      'b  Eth 1/2  120  S I  N9K  Eth 1/2',
    ].join('\n');
    const g = neighborsToIr(text).graph;
    const a = g.edges.find((e) => e.attrs?.port_a === 'TenGigabitEthernet1/1');
    expect(a?.attrs).toMatchObject({ link_speed: '1 Gbps', link_speed_bps: '1000000000' });
    const b = g.edges.find((e) => e.attrs?.port_a === 'Ethernet1/2');
    expect(b?.attrs?.link_speed).toBeUndefined();
    expect(b?.attrs?.link_speed_bps).toBeUndefined();
  });
});

const tf = (resources: object[]) => {
  const state = JSON.stringify({ format_version: '1.0', terraform_version: '1.5.0', values: { root_module: { resources } } });
  const icons = new Map(ICONS.map((i) => [i.id, i.svg]));
  return tfToIr(parseTerraform(state), icons);
};
const r = (type: string, name: string, values: Record<string, unknown>, extra: object = {}) => ({
  address: `${type}.${name}`, mode: 'managed', type, name, provider_name: 'x', values, sensitive_values: {}, ...extra,
});

describe('Terraform explicit bandwidth', () => {
  it('reads only the named fields', () => {
    const res = (type: string, values: Record<string, unknown>, sensitive: unknown = {}) => ({ address: `${type}.x`, type, name: 'x', modules: [], scope: [], dependsOn: [], refs: [], values, sensitive }) as never;
    expect(explicitBandwidth(res('aws_dx_connection', { bandwidth: '10Gbps' }))).toBe('10Gbps');
    expect(explicitBandwidth(res('aws_dx_hosted_connection', { bandwidth: '500Mbps' }))).toBe('500Mbps');
    expect(explicitBandwidth(res('aws_dx_lag', { connections_bandwidth: '1Gbps' }))).toBe('1Gbps');
    expect(explicitBandwidth(res('azurerm_express_route_circuit', { bandwidth_in_mbps: 200 }))).toBe('200 Mbps');
    expect(explicitBandwidth(res('azurerm_express_route_port', { bandwidth_in_gbps: 100 }))).toBe('100 Gbps');
    expect(explicitBandwidth(res('google_compute_interconnect_attachment', { bandwidth: 'BPS_10G' }))).toBe('10 Gbps');
    expect(explicitBandwidth(res('google_compute_interconnect_attachment', { bandwidth: 'BPS_50M' }))).toBe('50 Mbps');
  });

  it('ignores junk, wrong types, sensitive values and type guesses', () => {
    const res = (type: string, values: Record<string, unknown>, sensitive: unknown = {}) => ({ address: `${type}.x`, type, name: 'x', values, sensitive }) as never;
    expect(explicitBandwidth(res('aws_dx_connection', { bandwidth: 'fast' }))).toBeUndefined();
    expect(explicitBandwidth(res('aws_dx_connection', { bandwidth: '10Gbps' }, { bandwidth: true }))).toBeUndefined();
    expect(explicitBandwidth(res('azurerm_express_route_circuit', { bandwidth_in_mbps: -5 }))).toBeUndefined();
    expect(explicitBandwidth(res('azurerm_express_route_circuit', { bandwidth_in_mbps: '200' }))).toBeUndefined();
    expect(explicitBandwidth(res('aws_instance', { bandwidth: '10Gbps' }))).toBeUndefined();
    expect(explicitBandwidth(res('aws_vpn_connection', {}))).toBeUndefined();
    expect(explicitBandwidth(res('google_compute_interconnect_attachment', { bandwidth: 'BPS_1<script>' }))).toBeUndefined();
  });


  it('puts the speed on edges that touch the resource, and on no others', () => {
    const g = tf([
      r('aws_dx_connection', 'dx', { id: 'dxcon-12345678', bandwidth: '10Gbps' }),
      r('aws_dx_gateway', 'gw', { id: 'dxgw-12345678' }, { depends_on: ['aws_dx_connection.dx'] }),
      r('aws_instance', 'web', { id: 'i-12345678' }, { depends_on: ['aws_dx_gateway.gw'] }),
    ]);
    const speedOnEdge = g.edges.map((e) => e.attrs?.link_speed ?? null);
    expect(g.edges).toHaveLength(2);
    expect(speedOnEdge.filter((s) => s === '10 Gbps')).toHaveLength(1);
    expect(speedOnEdge.filter((s) => s === null)).toHaveLength(1);
    const withSpeed = g.edges.find((e) => e.attrs?.link_speed);
    expect(withSpeed?.attrs?.link_speed_bps).toBe('10000000000');
  });

  it('two stated speeds on one edge: the slower', () => {
    const g = tf([
      r('azurerm_express_route_circuit', 'c', { id: 'circuit-0001', bandwidth_in_mbps: 1000 }),
      r('azurerm_express_route_port', 'p', { id: 'port-000001', bandwidth_in_gbps: 10 }, { depends_on: ['azurerm_express_route_circuit.c'] }),
    ]);
    expect(g.edges[0].attrs?.link_speed).toBe('1 Gbps');
  });

  it('a graph without bandwidth fields has no speed attributes', () => {
    const g = tf([r('aws_vpc', 'v', { id: 'vpc-0001' }), r('aws_instance', 'i', { id: 'i-0001' }, { depends_on: ['aws_vpc.v'] })]);
    for (const e of g.edges) expect(e.attrs).toBeUndefined();
  });
});

const edge = (id: string, label: string, attrs: Record<string, string> = {}): CellInfo => ({ id, kind: 'edge', label, attrs });

describe('detect speeds from labels', () => {
  it.each([
    ['10G fibre', '10 Gbps'],
    ['10G', '10 Gbps'],
    ['uplink 10 Gbps', '10 Gbps'],
    ['100 Mbps', '100 Mbps'],
    ['100Mb', '100 Mbps'],
    ['1000BASE-T', '1 Gbps'],
    ['10GBASE-SR trunk', '10 Gbps'],
    ['1.5G', '1.5 Gbps'],
    ['Gi0/1 10G fibre', '10 Gbps'],
    ['10G, 10 Gbps', '10 Gbps'],
    ['<b>40G</b> link', '40 Gbps'],
  ])('%s -> %s', (label, want) => {
    const { changes } = detectSpeedChanges([edge('e', label)]);
    expect(changes).toHaveLength(1);
    expect(changes[0].attrs.link_speed).toBe(want);
    expect(changes[0].attrs.link_speed_bps).toMatch(/^\d+$/);
  });

  it.each(['', 'fibre', '10G fibre / 1G backup', '10 m cable', '10M', '10GB', '10', 'Gi0/1', 'vlan10G', '0G', 'x'.repeat(5000)])('skips %j', (label) => {
    expect(detectSpeedChanges([edge('e', label)]).count).toBe(0);
  });

  it('skips vertices and edges that already have a speed, counts the rest', () => {
    const cells: CellInfo[] = [
      edge('a', '10G'),
      edge('b', '1G', { link_speed: '100 Mbps' }),
      edge('c', '1G', { link_speed_bps: '1000000' }),
      { id: 'v', kind: 'vertex', label: '10G switch', attrs: {} },
      edge('d', '25 Gbps'),
    ];
    const res = detectSpeedChanges(cells);
    expect(res.count).toBe(2);
    expect(res.changes.map((c) => c.id)).toEqual(['a', 'd']);
  });

  it('applies all in one updateAttributes call (one undo step), and not at all when nothing matches', () => {
    const calls: AttributeChange[][] = [];
    const engine = { getCells: () => [edge('a', '10G'), edge('b', '1G'), edge('c', 'none')], updateAttributes: (c: AttributeChange[]) => calls.push(c) };
    expect(detectSpeedsFromLabels(engine)).toBe(2);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(2);
    const none = { getCells: () => [edge('c', 'none')], updateAttributes: (c: AttributeChange[]) => calls.push(c) };
    expect(detectSpeedsFromLabels(none)).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it('is linear on hostile labels', () => {
    const t0 = performance.now();
    for (const l of ['1'.repeat(400), '1 '.repeat(250), '1G'.repeat(250), '1,'.repeat(250)]) singleSpeedIn(l);
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

describe('vsdx speed property', () => {
  const xml = (obj: string) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${obj}</root></mxGraphModel>`;
  const edgeObj = (attrs: string, id = 'e1') => `<object label="" id="${id}"${attrs}><mxCell edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell></object>`;

  it('maps a speed or bandwidth property on a connector', () => {
    for (const name of ['Speed', 'bandwidth', 'Link-Speed']) {
      const out = mapVisioSpeeds(xml(edgeObj(` ${name}="10 Gbps"`)));
      expect(out.count).toBe(1);
      expect(out.xml).toContain('link_speed="10 Gbps"');
      expect(out.xml).toContain('link_speed_bps="10000000000"');
      expect(out.xml).toContain(`${name}="10 Gbps"`);
    }
  });

  it('skips values that do not parse, vertices and edges that already have a speed', () => {
    expect(mapVisioSpeeds(xml(edgeObj(' Speed="fast"'))).count).toBe(0);
    expect(mapVisioSpeeds(xml(edgeObj(' Speed="1000"'))).count).toBe(0);
    expect(mapVisioSpeeds(xml(edgeObj(' Speed="10G" link_speed="1 Gbps" link_speed_bps="1000000000"'))).count).toBe(0);
    const vertex = '<object label="" id="v1" Speed="10G"><mxCell vertex="1" parent="1"><mxGeometry as="geometry"/></mxCell></object>';
    expect(mapVisioSpeeds(xml(vertex)).count).toBe(0);
    expect(mapVisioSpeeds(xml('<mxCell id="e" edge="1" parent="1"/>')).count).toBe(0);
  });

  it('only touches the matching connector, even with awkward ids', () => {
    const out = mapVisioSpeeds(xml(edgeObj(' Speed="1G"', 'a.b&amp;c') + edgeObj(' Speed="oops"', 'e2')));
    expect(out.count).toBe(1);
    expect(out.xml.match(/link_speed=/g)).toHaveLength(1);
    expect(out.xml).toContain('id="a.b&amp;c" link_speed="1 Gbps"');
  });

  it('handles many connectors in one pass with the same output as per-edge insertion', () => {
    const n = 2000;
    let body = '';
    let want = '';
    for (let i = 0; i < n; i++) {
      const speed = i % 3 === 0 ? ' Speed="10G"' : i % 3 === 1 ? ' Speed="oops"' : '';
      body += edgeObj(speed, `e${i}`);
      want += i % 3 === 0 ? edgeObj(' Speed="10G"', `e${i}`).replace(`id="e${i}"`, `id="e${i}" link_speed="10 Gbps" link_speed_bps="10000000000"`) : edgeObj(speed, `e${i}`);
    }
    const t0 = performance.now();
    const out = mapVisioSpeeds(xml(body));
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(out.count).toBe(Math.ceil(n / 3));
    expect(out.xml).toBe(xml(want));
  });
});
