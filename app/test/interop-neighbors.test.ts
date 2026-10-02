import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateGraph } from '../src/interop/ir';
import { importerById } from '../src/interop/registry';
import { neighborsImporter } from '../src/interop/neighbors';
import { deviceKey, normalizeInterface, parseCaps, roleFromCaps, shortName } from '../src/interop/neighbors/normalize';
import { detectFormat, parseFormat } from '../src/interop/neighbors/parse';
import { MAX_INPUT_CHARS, MAX_NEIGHBORS, neighborsToIr } from '../src/interop/neighbors/toIr';

const fx = (f: string) => readFileSync(join(import.meta.dirname, '..', '..', 'fixtures', 'interop', 'neighbors', f), 'utf8');

/** `A:port=B:port` per edge, sorted. */
function links(text: string, options?: { hostname?: string; vendor?: 'cisco-ios' | 'cisco-nxos' | 'arista-eos' | 'junos' }) {
  const { graph } = neighborsToIr(text, options);
  const label = (id: string) => graph.nodes.find((n) => n.id === id)!.label;
  validateGraph(graph);
  return { graph, pairs: graph.edges.map((e) => `${label(e.from)}:${e.attrs?.port_a ?? ''}=${label(e.to)}:${e.attrs?.port_b ?? ''}`).sort() };
}
const node = (g: ReturnType<typeof neighborsToIr>['graph'], label: string) => g.nodes.find((n) => n.label === label)!;

describe('normalisation', () => {
  it.each([
    ['Gi1/0/1', 'GigabitEthernet1/0/1'],
    ['Gig 1/0/10', 'GigabitEthernet1/0/10'],
    ['GigabitEthernet1/0/1', 'GigabitEthernet1/0/1'],
    ['Et1', 'Ethernet1'],
    ['Eth1/2', 'Ethernet1/2'],
    ['Fas 0/0', 'FastEthernet0/0'],
    ['Te1/1/1', 'TenGigabitEthernet1/1/1'],
    ['Po12', 'Port-channel12'],
    ['Ma1/1', 'Management1/1'],
    ['mgmt0', 'mgmt0'],
    ['ge-0/0/1', 'ge-0/0/1'],
    ['"Ethernet1"', 'Ethernet1'],
    ['Port 1', 'Port 1'],
    ['0004.f2d1.2222', '0004.f2d1.2222'],
  ])('interface %s -> %s', (raw, want) => expect(normalizeInterface(raw)).toBe(want));

  it('device names', () => {
    expect(deviceKey('Spine2.Company.com')).toBe(deviceKey('spine2'));
    expect(deviceKey('dc-lf03(SAL19069XXX)')).toBe('dc-lf03');
    expect(deviceKey('"leaf1"')).toBe('leaf1');
    expect(shortName('spine2.company.com')).toBe('spine2');
    expect(shortName('10.1.2.3')).toBe('10.1.2.3');
  });

  it('capabilities differ between CDP and LLDP letter codes', () => {
    expect(parseCaps('R S I')).toEqual(['router', 'switch']);
    expect(parseCaps('S', 'lldp')).toEqual(['station']);
    expect(parseCaps('B,R', 'lldp')).toEqual(['bridge', 'router']);
    expect(parseCaps('BR', 'lldp')).toEqual(['bridge', 'router']);
    expect(parseCaps('Router Switch IGMP Filtering Supports-STP-Dispute')).toEqual(['router', 'switch']);
    expect(parseCaps('Bridge, Router', 'lldp')).toEqual(['bridge', 'router']);
    expect(parseCaps('')).toEqual([]);
  });

  it('roles', () => {
    expect(roleFromCaps(['router'], 'ISR4331').role).toBe('router');
    expect(roleFromCaps(['router', 'switch'], 'WS-C3750-48TS').role).toBe('switch');
    expect(roleFromCaps(['router', 'switch'], 'Cisco 3825').role).toBe('router');
    expect(roleFromCaps(['router', 'switch'], 'ASA5525').role).toBe('firewall');
    expect(roleFromCaps(['host'], 'VMware').role).toBe('server');
    expect(roleFromCaps(['phone'])).toEqual({ role: 'other', icon: 'ip-phone' });
    expect(roleFromCaps(['bridge', 'ap'])).toEqual({ role: 'other', icon: 'access-point' });
    expect(roleFromCaps([])).toEqual({});
  });
});

describe('vendor detection', () => {
  it.each([
    ['cisco_ios_show_cdp_neighbors_detail.txt', 'cdp-detail', 'cisco-ios'],
    ['cisco_nxos_show_cdp_neighbors_detail.txt', 'cdp-detail', 'cisco-nxos'],
    ['cisco_ios_show_lldp_neighbors_detail1.txt', 'lldp-detail', 'cisco-ios'],
    ['cisco_nxos_show_lldp_neighbors_detail.txt', 'lldp-detail', 'cisco-nxos'],
    ['arista_eos_show_lldp_neighbors_detail.txt', 'eos-detail', 'arista-eos'],
    ['arista_eos_show_lldp_neighbors.txt', 'eos-short', 'arista-eos'],
    ['juniper_junos_show_lldp_neighbors.txt', 'junos-short', 'junos'],
    ['junos-lldp-detail-synthetic.txt', 'junos-detail', 'junos'],
    ['cisco_ios_show_cdp_neighbors.txt', 'cdp-short', 'cisco-ios'],
    ['cisco_ios_show_lldp_neighbors.txt', 'lldp-short', 'cisco-ios'],
  ])('%s', (f, format, vendor) => expect(detectFormat(fx(f))).toEqual({ format, vendor }));

  it('an override that does not fit finds nothing; one that fits is honoured', () => {
    expect(detectFormat(fx('arista_eos_show_lldp_neighbors.txt'), 'junos')).toBeUndefined();
    expect(detectFormat(fx('cisco_ios_show_cdp_neighbors_detail.txt'), 'cisco-nxos')?.vendor).toBe('cisco-nxos');
    const { graph } = neighborsToIr(fx('arista_eos_show_lldp_neighbors.txt'), { hostname: 'x', vendor: 'junos' });
    expect(graph.edges).toHaveLength(0);
    expect(graph.warnings.join()).toMatch(/No CDP\/LLDP neighbour output recognised.*junos/);
  });

  it('an unknown vendor override is an error', async () => {
    await expect(neighborsImporter.import({ name: 't', text: fx('arista_eos_show_lldp_neighbors.txt'), options: { hostname: 'x', vendor: 'nokia' } })).rejects.toThrow(/Unknown vendor/);
  });
});

describe('per-vendor parsing', () => {
  it('IOS CDP detail: ports, platform, capabilities, mgmt ip, version', () => {
    const r = parseFormat('cdp-detail', fx('cisco_ios_show_cdp_neighbors_detail.txt'));
    expect(r).toHaveLength(4);
    expect(r[0]).toMatchObject({
      name: 'desktop-switch',
      localInterface: 'GigabitEthernet1/0/16',
      remotePort: 'GigabitEthernet0/1',
      platform: 'WS-C2960-8TC-L',
      mgmtIp: '10.1.1.2',
      osVersion: '12.2(55)SE9',
      caps: ['switch'],
    });
    expect(r[1].caps).toEqual(['router', 'switch']);
    expect(r[2]).toMatchObject({ name: 'server', platform: 'VMware', caps: ['host'], mgmtIp: '10.1.1.232' });
  });

  it('NX-OS CDP detail: System Name beats the Device ID serial', () => {
    const r = parseFormat('cdp-detail', fx('cisco_nxos_show_cdp_neighbors_detail.txt'));
    expect(r.map((x) => [x.name, x.localInterface, x.remotePort])).toContainEqual(['dc-lf03', 'Ethernet1/1', 'Ethernet1/1']);
    expect(r[1]).toMatchObject({ mgmtIp: '10.1.100.226', osVersion: '7.0(3)I5(1)' });
  });

  it('IOS LLDP detail: numeric/MAC port ids fall back to the port description; no system name falls back to chassis id', () => {
    const r = parseFormat('lldp-detail', fx('cisco_ios_show_lldp_neighbors_detail1.txt'));
    expect(r[0]).toMatchObject({ localInterface: 'Gi1/0/2', remotePort: 'ge-0/0/0.0', chassisId: '7c25.86c9.aaaa', name: '', caps: ['bridge', 'router'] });
    expect(r[1]).toMatchObject({ localInterface: 'Gi1/0/1', remotePort: '13', name: 'HpSwitch', mgmtIp: '192.168.1.81' });
  });

  it('NX-OS LLDP detail: local port from `Local Port id`', () => {
    const r = parseFormat('lldp-detail', fx('cisco_nxos_show_lldp_neighbors_detail.txt'));
    expect(r[0]).toMatchObject({ localInterface: 'mgmt0', remotePort: 'Fa1/0/9', name: 'Switch.cisco.com', mgmtIp: '10.30.140.1' });
    expect(r[1]).toMatchObject({ localInterface: 'Eth1/1', remotePort: 'Ethernet1/1', name: 'n9k2.company.com', osVersion: '7.0(3)I4(1)' });
  });

  it('EOS LLDP detail', () => {
    const r = parseFormat('eos-detail', fx('arista_eos_show_lldp_neighbors_detail.txt'));
    expect(r[0]).toMatchObject({ localInterface: 'Ethernet1', name: 'spine2.company.com', remotePort: 'Ethernet1', caps: ['bridge', 'router'], osVersion: '4.15.2F' });
    expect(r[0].mgmtIp).toBeUndefined(); // a MAC address is not a management IP
  });

  it('short tables', () => {
    expect(parseFormat('eos-short', fx('arista_eos_show_lldp_neighbors.txt'))[2]).toMatchObject({ localInterface: 'Et3/1', name: 'tg104.sjc.aristanetworks.com', remotePort: 'Ethernet3/2' });
    const j = parseFormat('junos-short', fx('juniper_junos_show_lldp_neighbors_ae7.txt'));
    expect(j).toHaveLength(4);
    expect(j[0]).toMatchObject({ localInterface: 'xe-0/1/1', parent: 'ae7', name: 'core01.sjc01', remotePort: 'Ethernet3/29/1' });
    const c = parseFormat('cdp-short', fx('cisco_ios_show_cdp_neighbors.txt'));
    expect(c[0]).toMatchObject({ name: 'R1-PBX', localInterface: 'Gig 1/0/10', remotePort: 'Fas 0/0', platform: '2811', caps: ['router', 'switch'] });
    expect(c[3]).toMatchObject({ name: 'SEP04FE7F689D33', platform: 'IP Phone', remotePort: 'Port 1', caps: ['host', 'phone'] });
    const n = parseFormat('cdp-short', fx('cisco_nxos_show_cdp_neighbors.txt'));
    expect(n[1]).toMatchObject({ name: 'N9K2_TEST.lab.com(SAL1819S6BE)', localInterface: 'Eth1/1', remotePort: 'Eth1/1' });
    const l = parseFormat('lldp-short', fx('cisco_ios_show_lldp_neighbors.txt'));
    expect(l[4]).toMatchObject({ name: 'Polycom VVX 500', localInterface: 'Gi1/0/2', remotePort: '0004.f2d1.2222', caps: ['phone'] });
    const m = parseFormat('lldp-short', fx('cisco_nxos_show_lldp_neighbors_multiline.txt'));
    expect(m).toHaveLength(15);
    expect(m[0]).toMatchObject({ name: 'dcx3.org.local', localInterface: 'mgmt0', remotePort: 'Gi1/0/37' });
    expect(m[1].caps).toEqual(['bridge', 'router']);
  });

  it('Junos detail', () => {
    const r = parseFormat('junos-detail', fx('junos-lldp-detail-synthetic.txt'));
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ localInterface: 'ge-0/0/1', name: 'vmx2', remotePort: 'ge-0/0/3', mgmtIp: '192.0.2.12', caps: ['bridge', 'router'], osVersion: '20.4R3.8' });
  });
});

describe('device blocks, hostname and merging', () => {
  const cdp = (dev: string, local: string, remote: string, caps = 'Switch') =>
    `-------------------------\nDevice ID: ${dev}\nEntry address(es):\n  IP address: 10.0.0.9\nPlatform: cisco WS-C2960,  Capabilities: ${caps}\nInterface: ${local},  Port ID (outgoing port): ${remote}\nHoldtime : 1 sec\n\n`;

  it('uses options.hostname when the paste has no prompt', () => {
    const { pairs } = links(cdp('sw2', 'Gi1/0/1', 'Gi0/1'), { hostname: 'sw1' });
    expect(pairs).toEqual(['sw1:GigabitEthernet1/0/1=sw2:GigabitEthernet0/1']);
  });

  it('without a hostname or prompt the device is "This device" with a warning', () => {
    const { graph } = links(cdp('sw2', 'Gi1/0/1', 'Gi0/1'));
    expect(graph.nodes.map((n) => n.label).sort()).toEqual(['This device', 'sw2']);
    expect(graph.warnings.join()).toMatch(/No prompt line or device name/);
  });

  it('a prompt beats the hostname option, and text before the first prompt uses the option', () => {
    const text = `${cdp('sw9', 'Gi1/0/9', 'Gi0/9')}core#show cdp neighbors detail\n${cdp('sw2', 'Gi1/0/1', 'Gi0/1')}`;
    const { pairs } = links(text, { hostname: 'edge' });
    expect(pairs).toEqual(['core:GigabitEthernet1/0/1=sw2:GigabitEthernet0/1', 'edge:GigabitEthernet1/0/9=sw9:GigabitEthernet0/9']);
  });

  it('splits on several prompt styles and ignores other commands', () => {
    const text = [
      'sw1#terminal length 0',
      'sw1#show cdp neighbors detail',
      cdp('sw2', 'Gi1/0/1', 'Gi0/1'),
      'sw1#show version',
      'Cisco IOS Software, Version 15.2',
      'sw2>sh cdp nei det',
      cdp('sw1', 'Gi0/1', 'Gi1/0/1'),
      'user@sw3> show lldp neighbors',
    ].join('\n');
    const { graph, pairs } = links(text);
    expect(pairs).toEqual(['sw1:GigabitEthernet1/0/1=sw2:GigabitEthernet0/1']);
    expect(graph.warnings.join()).toMatch(/Ignored the output of "show version"/);
  });

  it('a link seen from both ends is one edge with both ports; abbreviations agree', () => {
    const text = `a#show cdp neighbors detail\n${cdp('b.x.net', 'Gi1/0/1', 'Te0/1')}b#show cdp neighbors detail\n${cdp('a', 'TenGigabitEthernet0/1', 'GigabitEthernet1/0/1')}`;
    expect(links(text).pairs).toEqual(['a:GigabitEthernet1/0/1=b:TenGigabitEthernet0/1']);
  });

  it('parallel links stay separate and raise a LAG hint', () => {
    const text = `a#show cdp neighbors detail\n${cdp('b', 'Gi1/0/1', 'Gi0/1')}${cdp('b', 'Gi1/0/2', 'Gi0/2')}`;
    const { graph, pairs } = links(text);
    expect(pairs).toHaveLength(2);
    expect(graph.warnings.join()).toMatch(/2 parallel links between a and b.*LAG/);
  });

  it('neighbours without output become leaves; the count is reported', () => {
    const { graph } = links(`a#show cdp neighbors detail\n${cdp('b', 'Gi1/0/1', 'Gi0/1')}${cdp('c', 'Gi1/0/2', 'Gi0/1')}`);
    expect(graph.nodes).toHaveLength(3);
    expect(graph.warnings.join()).toMatch(/2 neighbours had no output pasted and appear as leaf devices/);
  });

  it('a link to itself is skipped', () => {
    const { graph } = links(`a#show cdp neighbors detail\n${cdp('a.lab', 'Gi1/0/1', 'Gi1/0/2')}`);
    expect(graph.edges).toHaveLength(0);
    expect(graph.warnings.join()).toMatch(/to itself/);
  });

  it('Junos aggregate members are parallel links', () => {
    const { graph, pairs } = links(fx('juniper_junos_show_lldp_neighbors_ae7.txt'), { hostname: 'mx1' });
    expect(pairs).toHaveLength(4);
    expect(graph.warnings.join()).toMatch(/4 parallel links between mx1 and core01/);
  });

  it('vertex attributes: role, mgmt_ip, platform, os_version; edge attributes: port_a, port_b', () => {
    const { graph } = links(fx('cisco_ios_show_cdp_neighbors_detail.txt'), { hostname: 'sw1' });
    expect(node(graph, 'desktop-switch').attrs).toEqual({ role: 'switch', mgmt_ip: '10.1.1.2', platform: 'WS-C2960-8TC-L', os_version: '12.2(55)SE9' });
    expect(node(graph, 'ce-router').attrs?.role).toBe('router');
    expect(node(graph, 'server').attrs?.role).toBe('server');
    expect(graph.edges[0].attrs).toEqual({ port_a: 'GigabitEthernet1/0/16', port_b: 'GigabitEthernet0/1', link_speed: '1 Gbps', link_speed_bps: '1000000000' });
  });

  it('accepts CRLF input', () => {
    const { pairs } = links(cdp('sw2', 'Gi1/0/1', 'Gi0/1').replace(/\n/g, '\r\n'), { hostname: 'sw1' });
    expect(pairs).toEqual(['sw1:GigabitEthernet1/0/1=sw2:GigabitEthernet0/1']);
  });
});

describe('registry and importer', () => {
  it('the registry loads the real importer, and its sniff accepts the samples', async () => {
    const e = importerById('neighbors');
    expect((await e.load()).import).toBe(neighborsImporter.import);
    expect(e.sniff(fx('cisco_ios_show_cdp_neighbors_detail.txt'))).toBe(true);
  });

  it('empty or unrecognised input is an error the user can read', async () => {
    await expect(neighborsImporter.import({ name: 't', text: '' })).rejects.toThrow(/No CDP\/LLDP/);
    await expect(neighborsImporter.import({ name: 't', text: 'hello world\nnothing here' })).rejects.toThrow(/No CDP\/LLDP/);
  });
});

describe('hostile input', { timeout: 60_000 }, () => {
  const cdp = (dev: string, extra = '') =>
    `sw1#show cdp neighbors detail\nDevice ID: ${dev}\nPlatform: cisco X,  Capabilities: Router\nInterface: Gi1/0/1,  Port ID (outgoing port): Gi0/1${extra}\n`;

  it('script, markup and entity names stay plain text in the model', async () => {
    const name = '<img src=x onerror=alert(1)>&lt;script&gt;';
    const out = await neighborsImporter.import({ name: 't', text: cdp(name) });
    const xml = out.pages[0].modelXml;
    expect(xml).not.toMatch(/<img/i);
    expect(xml).toContain('html=0');
    expect(xml).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('prototype-pollution names are just names', () => {
    for (const n of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const { graph } = neighborsToIr(cdp(n), {});
      expect(graph.nodes.map((x) => x.label)).toContain(n);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    }
    expect(({} as Record<string, unknown>).role).toBeUndefined();
  });

  it('control characters and ANSI escapes are stripped; long values are capped', () => {
    const { graph } = neighborsToIr(cdp('sw\u0000\u001b[31m2\u0007' + 'x'.repeat(5000)), {});
    const label = graph.nodes.find((n) => n.label.startsWith('sw2'))!.label;
    // eslint-disable-next-line no-control-regex
    expect(label).not.toMatch(/[\u0000-\u001f]/);
    expect(label.length).toBeLessThanOrEqual(100);
  });

  it('a name that cannot be an XML attribute value still produces a valid model', async () => {
    const out = await neighborsImporter.import({ name: 't', text: cdp('a"b\'c&d<e>f') });
    expect(out.pages[0].modelXml).toContain('a&quot;b');
  });

  it('input over the size cap is refused before parsing', () => {
    expect(() => neighborsToIr('x'.repeat(MAX_INPUT_CHARS + 1))).toThrow(/too large/);
  });

  it('too many lines and too many neighbours are refused', () => {
    expect(() => neighborsToIr('\n'.repeat(60_000))).toThrow(/too many lines/);
    const rec = (i: number) => `Device ID: n${i}\nPlatform: cisco X,  Capabilities: Router\nInterface: Gi1/0/${i},  Port ID (outgoing port): Gi0/1\n`;
    const many = 'sw1#show cdp neighbors detail\n' + Array.from({ length: MAX_NEIGHBORS + 1 }, (_, i) => rec(i)).join('');
    expect(() => neighborsToIr(many)).toThrow(/Too many neighbours/);
  });

  it('pathological lines finish quickly (no regex blow-up)', () => {
    const t0 = Date.now();
    const evil = 'Device ID: ' + ' '.repeat(50_000) + 'x\n' + 'Platform: ' + ','.repeat(20_000) + '\n' + '  '.repeat(40_000) + '#\n' + 'a'.repeat(100_000) + '\n';
    neighborsToIr('sw1#show cdp neighbors detail\n' + evil);
    neighborsToIr('Device ID           Local Intf' + ' '.repeat(100_000) + 'Hold-time\n' + 'a'.repeat(100_000));
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it('garbage in every format position does not throw', () => {
    const junk = ['Device ID:', 'Local Intf:', 'Chassis id:', 'Interface Et1 detected 1 LLDP neighbors:', 'Neighbor', 'Local Interface :', 'Neighbour Information:', 'Port\tNeighbor Device ID\tNeighbor Port ID', '\u0000\u0001'];
    for (const j of junk) expect(() => neighborsToIr(`${j}\n${j}\n${j}`, { hostname: 'x' })).not.toThrow();
  });
});
