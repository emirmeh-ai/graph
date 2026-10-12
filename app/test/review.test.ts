import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CellInfo } from '../src/engine/DiagramEngine';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument } from '../src/io/document';
import { blastRadius } from '../src/review/blast';
import { guessRole } from '../src/review/roles';
import { compareDiagrams } from '../src/review/diff';
import { reviewToCsv, reviewToMarkdown } from '../src/review/export';
import { buildGraph, components } from '../src/review/graph';
import { cutParts } from '../src/review/rules';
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

describe('compare', () => {
  const base = [dev('c', 'Core', { role: 'core' }), dev('a', 'Access', { role: 'access' }), dev('p', 'PC'), link('1', 'c', 'a', { link_speed: '1 Gbps' }), link('2', 'a', 'p')];

  it('sees nothing when the diagram is the same, even with every id different', () => {
    const renamed = [dev('x1', 'Core', { role: 'core' }), dev('x2', 'Access', { role: 'access' }), dev('x3', 'PC'), link('y1', 'x1', 'x2', { link_speed: '1 Gbps' }), link('y2', 'x2', 'x3')];
    const d = compareDiagrams(base, renamed);
    expect([d.added, d.removed, d.changed, d.newFindings, d.resolvedFindings].map((x) => x.length)).toEqual([0, 0, 0, 0, 0]);
  });

  it('reports added, removed and changed devices and links, and the findings that follow', () => {
    const now = [dev('c', 'Core', { role: 'core' }), dev('a', 'Access', { role: 'access', vlan: '10' }), dev('s', 'DB Server'), dev('w', 'Internet'), link('1', 'c', 'a', { link_speed: '10 Gbps' }), link('3', 'w', 'c'), link('4', 'c', 's')];
    const d = compareDiagrams(base, now);
    expect(d.added.map((x) => x.name).sort()).toEqual(['DB Server', 'Internet', 'Internet to Core', 'Core to DB Server'].sort());
    expect(d.removed.map((x) => x.name).sort()).toEqual(['Access to PC', 'PC']);
    expect(d.changed.find((x) => x.kind === 'link')!.what).toEqual(['speed 1 Gbps to 10 Gbps']);
    expect(d.changed.find((x) => x.name === 'Access')!.what).toEqual(['vlan none to 10']);
    expect(d.newFindings.some((f) => f.ruleId === 'exposed-server')).toBe(true);
  });

  it('does not match two devices that share a name on either side', () => {
    const twin = [dev('a', 'PC'), dev('b', 'PC'), link('1', 'a', 'b')];
    const d = compareDiagrams(twin, [dev('x', 'PC'), dev('y', 'PC'), link('1', 'x', 'y')]);
    expect(d.added.filter((x) => x.kind === 'device')).toHaveLength(2);
    expect(d.removed.filter((x) => x.kind === 'device')).toHaveLength(2);
  });
});

describe('export', () => {
  const cells = [dev('w', 'Internet'), dev('s', '=HYPERLINK("x") Server *bold*'), link('1', 'w', 's')];
  it('writes a Markdown report with the limitations, escaping what the file supplied', () => {
    const md = reviewToMarkdown(runReview(cells), 'my_diagram.drawio');
    expect(md).toContain('# Design check: my\\_diagram.drawio');
    expect(md).toContain('## Evidence limitations');
    expect(md).toContain('\\*bold\\*');
    expect(md).not.toContain('*bold*');
  });
  it('includes the comparison when given', () => {
    const diff = compareDiagrams([dev('a', 'A')], [dev('a', 'A'), dev('b', 'B')]);
    expect(reviewToMarkdown(runReview(cells), 't', { baselineName: 'old.drawio', diff })).toContain('## Compared with old.drawio');
  });
  it('writes one CSV row per finding and defuses formulas', () => {
    const csv = reviewToCsv(runReview(cells));
    const lines = csv.split(/\r?\n/).filter(Boolean);
    expect(lines[0]).toBe('Lens,Severity,Confidence,Title,Detail,Investigate,Evidence');
    expect(lines).toHaveLength(1 + runReview(cells).findings.length);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});

describe('compare edge cases', () => {
  it('does not pair unrelated devices that only share an id', () => {
    const d = compareDiagrams([dev('2', 'Router A', { role: 'router' }), dev('3', 'Switch B'), link('4', '2', '3')], [dev('2', 'Printer'), dev('3', 'Camera'), link('4', '2', '3')]);
    expect(d.changed).toEqual([]);
    expect(d.added.filter((x) => x.kind === 'device').map((x) => x.name).sort()).toEqual(['Camera', 'Printer']);
    expect(d.removed.filter((x) => x.kind === 'device').map((x) => x.name).sort()).toEqual(['Router A', 'Switch B']);
  });
  it('still follows a rename when the id is the same and neither name exists on the other side', () => {
    const d = compareDiagrams([dev('a', 'Old name')], [dev('a', 'New name')]);
    expect(d.changed[0]!.what).toEqual(['renamed from Old name']);
  });
  it('blames the right link when one of two parallel links is removed or reordered', () => {
    const ends = [dev('a', 'A'), dev('b', 'B')];
    const two = [...ends, link('1', 'a', 'b', { link_speed: '1 Gbps' }), link('2', 'a', 'b', { link_speed: '10 Gbps' })];
    const swapped = [...ends, link('1', 'a', 'b', { link_speed: '10 Gbps' }), link('2', 'a', 'b', { link_speed: '1 Gbps' })];
    expect(compareDiagrams(two, swapped)).toMatchObject({ added: [], removed: [], changed: [] });
    const lost = [...ends, link('1', 'a', 'b', { link_speed: '10 Gbps' })];
    const d = compareDiagrams(two, lost);
    expect(d.changed).toEqual([]);
    expect(d.removed).toHaveLength(1);
  });
  it('ignores stray spaces in a link vlan or label', () => {
    const mk = (v: string, l: string) => [dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b', { vlan: v }, l)];
    expect(compareDiagrams(mk('10', 'x'), mk('10 ', ' x')).changed).toEqual([]);
    expect(compareDiagrams(mk('10', 'x'), mk('20', 'x')).changed[0]!.what).toEqual(['vlan 10 to 20']);
  });
});

describe('export escaping', () => {
  const report = (name: string) => reviewToMarkdown(runReview([dev('w', 'Internet'), dev('s', name + ' Server'), link('1', 'w', 's')]), 't');
  it('keeps list markers, urls, pipes and newlines from a name inert', () => {
    expect(report('- x')).toContain(String.raw`\- x`);
    expect(report('http://evil.test/a')).not.toContain('http://');
    expect(report('a|b')).toContain(String.raw`a\|b`);
    expect(report('line1\nline2')).not.toContain('line1\nline2');
  });
  it('quotes csv cells with commas, quotes and newlines and defuses every formula prefix', () => {
    const csv = reviewToCsv(runReview([dev('w', 'Internet'), dev('s', '+cmd,"q"\nSERVER'), link('1', 'w', 's')]));
    expect(csv).toContain('"\'+cmd');
    expect(csv).toContain('""q""');
    for (const p of ['=', '@', '+']) expect(csv).not.toMatch(new RegExp('(^|,|\n)' + (p === '+' ? '\+' : p) + 'cmd'));
  });
});

describe('cut parts agree with removing each device and searching again', () => {
  // A small deterministic generator, so a failure reproduces.
  const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let seed = 1; seed <= 60; seed++) {
    it(`random diagram ${seed}`, () => {
      const r = rng(seed);
      const n = 2 + Math.floor(r() * 13);
      const cells: CellInfo[] = Array.from({ length: n }, (_, i) => dev(`n${i}`, `N${i}`));
      const m = Math.floor(r() * n * 1.6);
      for (let k = 0; k < m; k++) {
        const a = Math.floor(r() * n);
        const b = Math.floor(r() * n);
        if (a !== b) cells.push(link(`e${k}`, `n${a}`, `n${b}`));
      }
      const g = buildGraph(cells);
      const { cuts, order, componentSize } = cutParts(g);
      const whole = components(g);
      for (const id of g.nodes.keys()) {
        const mine = new Set(whole.find((c) => c.includes(id)));
        const expected = components(g, id).filter((c) => mine.has(c[0]!)).map((c) => c.length).sort((x, y) => y - x);
        const got = cuts.get(id)?.map((p) => p.reduce((t, [x, y]) => t + (y - x), 0)).sort((x, y) => y - x);
        expect(componentSize.get(id)).toBe(mine.size);
        if (expected.length < 2) expect(got).toBeUndefined();
        else expect(got).toEqual(expected);
        // The members of every part are really in that part.
        for (const part of cuts.get(id) ?? []) {
          const members = part.flatMap(([x, y]) => order.slice(x, y));
          const comp = components(g, id).find((c) => c.includes(members[0]!))!;
          expect([...members].sort()).toEqual([...comp].sort());
        }
      }
    });
  }
  it('finds every cut point of a 20000-device chain quickly', () => {
    const chain: CellInfo[] = [];
    for (let i = 0; i < 20000; i++) chain.push(dev(`n${i}`, `N${i}`, { role: 'router' }));
    for (let i = 1; i < 20000; i++) chain.push(link(`e${i}`, `n${i - 1}`, `n${i}`));
    const t = Date.now();
    expect(cutParts(buildGraph(chain)).cuts.size).toBe(19998);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});

describe('spof on a very long chain', () => {
  it('keeps each finding small', () => {
    const chain: CellInfo[] = [];
    for (let i = 0; i < 3000; i++) chain.push(dev(`n${i}`, `N${i}`, { role: 'router' }));
    for (let i = 1; i < 3000; i++) chain.push(link(`e${i}`, `n${i - 1}`, `n${i}`));
    const t = Date.now();
    const f = ids(chain, 'spof');
    expect(f).toHaveLength(2998);
    expect(Math.max(...f.map((x) => x.cellIds.length))).toBeLessThanOrEqual(200);
    expect(Date.now() - t).toBeLessThan(5000);
  });
});

describe('rule gaps', () => {
  it('rates a hub by how much of its diagram it strands', () => {
    // 1 router strands 4 of 5 others (high); a plain switch that strands 2 of 9 is low.
    const hub = [dev('h', 'Hub', { role: 'router' }), ...['a', 'b', 'c', 'd', 'e'].map((x) => dev(x, x.toUpperCase())), ...['a', 'b', 'c', 'd', 'e'].map((x) => link('l' + x, 'h', x))];
    expect(ids(hub, 'spof')[0]).toMatchObject({ id: 'spof:h', severity: 'high' });
    const small = [dev('s', 'S1'), dev('a', 'A'), dev('b', 'B'), dev('c', 'C'), link('1', 's', 'a'), link('2', 's', 'b'), link('3', 's', 'c'), ...['x', 'y', 'z', 'w', 'v', 'u'].flatMap((n, i) => [dev(n, n), link('m' + n, i % 2 ? 'a' : 'x', n)])];
    expect(ids(small, 'spof').find((f) => f.id === 'spof:s')?.severity).not.toBe('high');
  });
  it('matches snmp v1 and v2c as cleartext, not v3', () => {
    const mk = (l: string) => [dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b', {}, l)];
    expect(ids(mk('SNMPv2c'), 'cleartext')).toHaveLength(1);
    expect(ids(mk('SNMPv1'), 'cleartext')).toHaveLength(1);
    expect(ids(mk('SNMPv3'), 'cleartext')).toEqual([]);
  });
  it('clears a server only when every path from outside passes a firewall', () => {
    const cells = [dev('w', 'Internet'), dev('f', 'Firewall'), dev('r', 'Router'), dev('s', 'App Server'), link('1', 'w', 'f'), link('2', 'f', 's'), link('3', 'w', 'r'), link('4', 'r', 's')];
    expect(ids(cells, 'exposed-server')).toHaveLength(1);
    expect(ids(cells.filter((c) => c.id !== '3'), 'exposed-server')).toEqual([]);
  });
  it('checks every outside device, not only the first', () => {
    const cells = [dev('w1', 'Internet'), dev('w2', 'WAN link'), dev('f', 'Firewall'), dev('s', 'App Server'), link('1', 'w1', 'f'), link('2', 'f', 's'), link('3', 'w2', 's')];
    expect(ids(cells, 'exposed-server')).toHaveLength(1);
  });
  it('flags a port speed that disagrees with the link speed', () => {
    const cells = [dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b', { port_a: 'Te1/0/1', port_b: 'Te1/0/2', link_speed: '1 Gbps' })];
    const f = ids(cells, 'speed-conflict');
    expect(f).toHaveLength(1);
    expect(f[0]!.evidence.join(' ')).toMatch(/10 Gbps/);
  });
  it('writes the report without a comparison, and says when nothing differs', () => {
    const r = runReview([dev('a', 'A'), dev('b', 'B'), link('1', 'a', 'b')]);
    expect(reviewToMarkdown(r, 't')).not.toContain('## Compared with');
    const same = compareDiagrams([dev('a', 'A')], [dev('a', 'A')]);
    expect(reviewToMarkdown(r, 't', { baselineName: 'b.drawio', diff: same })).toContain('No differences in devices or links.');
  });
});
