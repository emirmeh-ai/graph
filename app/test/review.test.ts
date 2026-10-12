import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CellInfo } from '../src/engine/DiagramEngine';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument } from '../src/io/document';
import { blastRadius } from '../src/review/blast';
import { guessRole } from '../src/review/roles';
import { runReview } from '../src/review/run';

const dev = (id: string, label: string, attrs: Record<string, string> = {}): CellInfo => ({ id, kind: 'vertex', label, attrs });
const link = (id: string, source: string, target: string, attrs: Record<string, string> = {}, label = ''): CellInfo => ({ id, kind: 'edge', label, source, target, attrs });
const ids = (cells: CellInfo[], rule: string) => runReview(cells).findings.filter((f) => f.ruleId === rule);

describe('roles', () => {
  it('reads the role attribute first, the label second', () => {
    expect(guessRole(dev('a', 'x', { role: 'spine' }), 'x')).toMatchObject({ role: 'core', confidence: 'high', source: 'attribute' });
    expect(guessRole(dev('a', 'Core Switch'), 'Core Switch')).toMatchObject({ role: 'core', confidence: 'medium', source: 'label' });
    expect(guessRole(dev('a', 'Bob'), 'Bob')).toMatchObject({ role: 'unknown', confidence: 'low' });
  });
});

describe('single point of failure', () => {
  const cells = [dev('c', 'Core', { role: 'core' }), dev('a', 'Access-1', { role: 'access' }), dev('b', 'Access-2', { role: 'access' }), dev('p1', 'PC'), dev('p2', 'PC'), link('e1', 'c', 'a'), link('e2', 'c', 'b'), link('e3', 'a', 'p1'), link('e4', 'b', 'p2')];

  it('flags the core and not a switch that strands one device', () => {
    const f = ids(cells, 'spof');
    expect(f.map((x) => x.cellIds)).toContainEqual(expect.arrayContaining(['c']));
    expect(f.find((x) => x.title.startsWith('Core'))?.severity).toBe('high');
    expect(f.some((x) => x.title.startsWith('Access-1'))).toBe(false);
  });

  it('is quiet when a ring gives a second path', () => {
    const ring = [dev('a', 'A'), dev('b', 'B'), dev('c', 'C'), link('1', 'a', 'b'), link('2', 'b', 'c'), link('3', 'c', 'a')];
    expect(ids(ring, 'spof')).toEqual([]);
  });

  it('copes with a long chain of routers', () => {
    const chain: CellInfo[] = [];
    for (let i = 0; i < 600; i++) chain.push(dev(`n${i}`, `N${i}`, { role: 'router' }));
    for (let i = 1; i < 600; i++) chain.push(link(`e${i}`, `n${i - 1}`, `n${i}`));
    const t = Date.now();
    expect(ids(chain, 'spof')).toHaveLength(598);
    expect(Date.now() - t).toBeLessThan(5000);
  });
});

describe('disconnected parts', () => {
  it('reports an isolated device and an island', () => {
    const cells = [dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b'), dev('x', 'X'), dev('i', 'I1'), dev('j', 'I2'), link('2', 'i', 'j'), dev('k', 'I3'), link('3', 'j', 'k')];
    expect(ids(cells, 'isolated').map((f) => f.cellIds)).toEqual([['x']]);
    expect(ids(cells, 'island')).toHaveLength(1);
  });
});

describe('single uplink', () => {
  it('flags an access switch with one uplink and downlinks', () => {
    const cells = [dev('c', 'Core', { role: 'core' }), dev('a', 'Access', { role: 'access' }), dev('p', 'PC'), link('1', 'c', 'a'), link('2', 'a', 'p')];
    const f = ids(cells, 'single-uplink');
    expect(f).toHaveLength(1);
    expect(f[0]!.severity).toBe('medium');
  });
  it('is quiet with two uplink devices, and softer with two links to one device', () => {
    const two = [dev('c', 'Core', { role: 'core' }), dev('d', 'Core 2', { role: 'core' }), dev('a', 'Access', { role: 'access' }), dev('p', 'PC'), link('1', 'c', 'a'), link('2', 'd', 'a'), link('3', 'a', 'p')];
    expect(ids(two, 'single-uplink')).toEqual([]);
    const parallel = [dev('c', 'Core', { role: 'core' }), dev('a', 'Access', { role: 'access' }), dev('p', 'PC'), link('1', 'c', 'a'), link('2', 'c', 'a'), link('3', 'a', 'p')];
    expect(ids(parallel, 'single-uplink')[0]!.severity).toBe('low');
  });
});

describe('oversubscription', () => {
  const build = (down: string) => [dev('c', 'Core', { role: 'core' }), dev('a', 'Access', { role: 'access' }), dev('p', 'PC'), dev('q', 'PC'), link('1', 'c', 'a', { link_speed: '1 Gbps', link_speed_bps: '1000000000' }), link('2', 'a', 'p', { link_speed: down }), link('3', 'a', 'q', { link_speed: down })];
  it('flags 48 gig of downlink on a 1 gig uplink, not 2', () => {
    expect(ids(build('10 Gbps'), 'oversubscription')).toEqual([]);
    expect(ids(build('100 Gbps'), 'oversubscription')).toHaveLength(1);
  });
  it('skips a device when any of its links has no speed', () => {
    const cells = build('100 Gbps');
    cells[6] = link('3', 'a', 'q');
    expect(ids(cells, 'oversubscription')).toEqual([]);
  });
});

describe('speeds and vlans', () => {
  it('flags port names that imply different speeds', () => {
    const cells = [dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b', { port_a: 'Gi0/1', port_b: 'Te1/0/1' })];
    expect(ids(cells, 'speed-conflict')).toHaveLength(1);
    expect(ids([dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b', { port_a: 'Gi0/1', port_b: 'Gi0/2' })], 'speed-conflict')).toEqual([]);
  });
  it('groups links without a speed only when most links have one', () => {
    const cells = [dev('a', 'A'), dev('b', 'B'), dev('c', 'C'), link('1', 'a', 'b', { link_speed: '1 Gbps' }), link('2', 'b', 'c', { link_speed: '1 Gbps' }), link('3', 'a', 'c')];
    expect(ids(cells, 'missing-speed')[0]!.cellIds).toEqual(['3']);
    expect(ids([dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b')], 'missing-speed')).toEqual([]);
  });
  it('flags devices that share no vlan unless the link names one', () => {
    const mk = (extra: Record<string, string>) => [dev('a', 'A', { vlan: '10' }), dev('b', 'B', { vlan: '20' }), link('1', 'a', 'b', extra)];
    expect(ids(mk({}), 'vlan-mismatch')).toHaveLength(1);
    expect(ids(mk({ vlan: '10,20' }), 'vlan-mismatch')).toEqual([]);
    expect(ids([dev('a', 'A', { vlan: '10,20' }), dev('b', 'B', { vlan: '20' }), link('1', 'a', 'b')], 'vlan-mismatch')).toEqual([]);
  });
});

describe('security', () => {
  it('matches cleartext protocols, not their encrypted forms', () => {
    const mk = (l: string) => [dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b', {}, l)];
    expect(ids(mk('Telnet'), 'cleartext')).toHaveLength(1);
    expect(ids(mk('HTTP'), 'cleartext')).toHaveLength(1);
    expect(ids(mk('HTTPS'), 'cleartext')).toEqual([]);
    expect(ids(mk('SSH'), 'cleartext')).toEqual([]);
  });
  it('finds a server reachable from the internet without a firewall, and clears it once one is on the path', () => {
    const open = [dev('w', 'Internet'), dev('r', 'Router'), dev('s', 'DB Server'), link('1', 'w', 'r'), link('2', 'r', 's')];
    expect(ids(open, 'exposed-server')).toHaveLength(1);
    const guarded = [dev('w', 'Internet'), dev('f', 'Firewall'), dev('s', 'DB Server'), link('1', 'w', 'f'), link('2', 'f', 's')];
    expect(ids(guarded, 'exposed-server')).toEqual([]);
  });
});

describe('result', () => {
  it('sorts by severity, gives stable ids and always carries limitations', () => {
    const cells = [dev('c', 'Core', { role: 'core' }), dev('a', 'Access', { role: 'access' }), dev('p', 'PC'), link('1', 'c', 'a'), link('2', 'a', 'p', {}, 'Telnet')];
    const a = runReview(cells);
    expect(runReview(cells).findings.map((f) => f.id)).toEqual(a.findings.map((f) => f.id));
    const ranks = a.findings.map((f) => ['high', 'medium', 'low'].indexOf(f.severity));
    expect(ranks).toEqual([...ranks].sort((x, y) => x - y));
    expect(a.limitations.length).toBeGreaterThanOrEqual(2);
    expect(a.stats).toEqual({ devices: 3, links: 2 });
  });
  it('ignores hidden cells, free strokes and notes', () => {
    const cells = [dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b'), { ...dev('h', 'Hidden'), hidden: true }, { ...link('f', 'a', 'b'), free: true }, { ...dev('n', 'Note'), style: { shape: 'note' } }];
    expect(runReview(cells).stats).toEqual({ devices: 2, links: 1 });
  });
});

describe('blast radius', () => {
  const cells = [dev('a', 'A'), dev('b', 'B'), dev('c', 'C'), dev('d', 'D'), link('1', 'a', 'b'), link('2', 'b', 'c'), link('3', 'd', 'b')];
  it('follows the drawn direction', () => {
    expect([...blastRadius(cells, ['b'], 'downstream').reached]).toEqual([['c', 1]]);
    expect([...blastRadius(cells, ['b'], 'upstream').reached.keys()].sort()).toEqual(['a', 'd']);
    expect([...blastRadius(cells, ['b'], 'both').reached.keys()].sort()).toEqual(['a', 'c', 'd']);
  });
  it('ignores direction for cable diagrams, treats a link as its two ends', () => {
    expect([...blastRadius(cells, ['c'], 'downstream', true).reached.keys()].sort()).toEqual(['a', 'b', 'd']);
    expect([...blastRadius(cells, ['2'], 'downstream').reached.keys()]).toEqual([]);
    expect([...blastRadius(cells, ['1'], 'downstream').reached.keys()]).toEqual(['c']);
  });
});

describe('fixtures', () => {
  const dir = join(import.meta.dirname, '..', '..', 'fixtures');
  const files = readdirSync(dir).filter((f) => f.endsWith('.drawio'));
  let engine: MaxGraphEngine;
  afterEach(() => engine?.destroy());
  for (const f of files) {
    it(`${f}: runs, every finding points at real cells`, async () => {
      engine = new MaxGraphEngine();
      await openDocument(engine, readFileSync(join(dir, f), 'utf8'));
      const cells = engine.getCells();
      const known = new Set(cells.map((c) => c.id));
      const r = runReview(cells);
      for (const x of r.findings) {
        expect(x.cellIds.length).toBeGreaterThan(0);
        expect(x.cellIds.every((id) => known.has(id))).toBe(true);
      }
    });
  }
});

describe('review fixes', () => {
  it('counts only the diagram a device belongs to, and keys the finding by the device', () => {
    const cells = [dev('x', 'Hub', { role: 'router' }), dev('a', 'A'), dev('b', 'B'), link('1', 'x', 'a'), link('2', 'x', 'b'), dev('i', 'Loose')];
    const [f] = ids(cells, 'spof');
    expect(f!.id).toBe('spof:x');
    expect(f!.cellIds).not.toContain('i');
    // Two stranded devices out of the three others in its own diagram, not out of every device drawn.
    const inIsland = [dev('p', 'P'), dev('q', 'Q'), dev('r', 'R'), dev('s', 'S'), link('1', 'p', 'q'), link('2', 'q', 'r'), link('7', 'q', 's'), dev('m1', 'M1'), dev('m2', 'M2'), dev('m3', 'M3'), dev('m4', 'M4'), dev('m5', 'M5'), link('3', 'm1', 'm2'), link('4', 'm2', 'm3'), link('5', 'm3', 'm4'), link('6', 'm4', 'm5')];
    expect(ids(inIsland, 'spof').find((x) => x.id === 'spof:q')).toBeDefined();
    expect(ids(inIsland, 'spof').find((x) => x.id === 'spof:q')!.cellIds.some((c) => c.startsWith('m'))).toBe(false);
  });

  it('puts a device word before a place word', () => {
    expect(guessRole(dev('a', 'Public Web Server'), 'Public Web Server').role).toBe('server');
    expect(guessRole(dev('a', 'Cloud Storage'), 'Cloud Storage').role).toBe('server');
    expect(guessRole(dev('a', 'Internet'), 'Internet').role).toBe('wan');
    expect(guessRole(dev('a', 'Public Cloud'), 'Public Cloud').role).toBe('wan');
  });

  it('reads vlan numbers, not words, and skips ranges and trunks it cannot compare', () => {
    const mk = (a: string, b: string) => [dev('a', 'A', { vlan: a }), dev('b', 'B', { vlan: b }), link('1', 'a', 'b')];
    expect(ids(mk('VLAN 10', 'VLAN 20'), 'vlan-mismatch')).toHaveLength(1);
    expect(ids(mk('10-20', '15'), 'vlan-mismatch')).toEqual([]);
    expect(ids(mk('trunk', '15'), 'vlan-mismatch')).toEqual([]);
    expect(ids(mk('all', '15'), 'vlan-mismatch')).toEqual([]);
  });

  it('does not count a same-tier peer link as a downlink', () => {
    const sp = { link_speed: '1 Gbps' };
    const cells = [dev('w', 'Internet'), dev('c1', 'Core 1', { role: 'core' }), dev('c2', 'Core 2', { role: 'core' }), link('1', 'w', 'c1', sp), link('2', 'c1', 'c2', { link_speed: '100 Gbps' })];
    expect(ids(cells, 'oversubscription')).toEqual([]);
  });

  it('blast radius from several devices, and every link walked is reported', () => {
    const cells = [dev('a', 'A'), dev('b', 'B'), dev('c', 'C'), dev('d', 'D'), link('1', 'a', 'c'), link('2', 'b', 'c'), link('3', 'c', 'd'), link('4', 'a', 'd')];
    const r = blastRadius(cells, ['a', 'b'], 'downstream');
    expect([...r.reached.keys()].sort()).toEqual(['c', 'd']);
    expect([...r.links].sort()).toEqual(['1', '2', '3', '4']);
  });
});
