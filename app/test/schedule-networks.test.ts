import { speedOf } from '../src/engine/linkSpeed';
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalize, type NormalizedCell } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument } from '../src/io/document';
import { buildSchedule, type ScheduleRow } from '../src/schedule/schedule';

/**
 * Phase 1b exit criterion: "the schedule matches the metadata in the diagram for 3+ real sample networks".
 * None of these files was authored by a user outside this project: two were built in this app (dogfood), one is
 * hand-written in draw.io's format with Cisco stencils, three are synthetic fixtures. See docs/decisions/p1b-status.md.
 *
 * The oracle reads the file with fast-xml-parser (the diff tool's parser, not maxGraph) and its own HTML-to-text,
 * so a bug in the engine's import, getCells or the app's label handling shows up as a mismatch.
 */
const root = join(import.meta.dirname, '..', '..');
const REAL = join(root, 'spikes', 'fixtures', 'real');
const NETWORKS = [
  join(REAL, 'network-dogfood.drawio'),
  join(REAL, 'network-dogfood-scheduled.drawio'),
  join(REAL, 'hand-cisco-network.drawio'),
  join(root, 'fixtures', 'network-campus.drawio'),
  join(root, 'fixtures', 'network-datacenter.drawio'),
  join(root, 'fixtures', 'network-branch.drawio'),
];
const short = (p: string) => p.slice(root.length + 1).replace(/\\/g, '/');

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** Independent of the app's htmlToText: line breaks and block ends are spaces, tags go, entities decode. */
function text(label: string): string {
  return label
    .replace(/<br\s*\/?>|<\/(div|p|li)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCharCode(Number(e.slice(1))) : (ENTITIES[e] ?? m)))
    .replace(/\s+/g, ' ')
    .trim();
}

type Expected = Omit<ScheduleRow, 'order' | 'issues'>;

function expectedRows(xml: string): Expected[] {
  const cells = normalize(xml);
  const page1 = new Map([...cells].filter(([id]) => !id.includes(':'))); // the editor shows the first page
  const hidden = (c: NormalizedCell | undefined): boolean => {
    for (let x = c; x; x = x.parent ? page1.get(x.parent) : undefined) if (x.extra.visible === '0') return true;
    return false;
  };
  const name = (id?: string) => {
    const c = id ? page1.get(id) : undefined;
    return c ? c.attrs.hostname?.trim() || text(c.label) || id! : '';
  };
  const role = (id?: string) => (id && page1.get(id)?.attrs.role) || '';
  const dev = (id: string | undefined, attr: string) => (id && page1.get(id)?.attrs[attr]) || '';
  return [...page1.values()]
    .filter((c) => c.edge && !hidden(c))
    .map((c) => ({
      id: c.id,
      cableId: c.attrs.cable_id ?? '',
      linkType: c.attrs.link_type ?? '',
      connectorType: c.attrs.connector_type ?? '',
      linkSpeed: speedOf(c.attrs).text,
      speedBps: speedOf(c.attrs).bps,
      cable: c.attrs.cable ?? '',
      fromDevice: name(c.source),
      fromRole: role(c.source),
      fromPort: c.attrs.port_a ?? '',
      toDevice: name(c.target),
      toRole: role(c.target),
      fromId: c.source && page1.get(c.source) ? c.source : undefined,
      toId: c.target && page1.get(c.target) ? c.target : undefined,
      fromVlan: dev(c.source, 'vlan'),
      fromCircuit: dev(c.source, 'circuit'),
      toVlan: dev(c.target, 'vlan'),
      toCircuit: dev(c.target, 'circuit'),
      toPort: c.attrs.port_b ?? '',
      length: c.attrs.length ?? '',
      vlan: c.attrs.vlan ?? '',
      circuit: c.attrs.circuit ?? '',
      notes: c.attrs.notes ?? '',
      label: text(c.label),
    }));
}

const strip = ({ order: _o, issues: _i, ...rest }: ScheduleRow): Expected => rest;
const byId = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));

async function schedule(xml: string) {
  engine?.destroy();
  engine = new MaxGraphEngine();
  await openDocument(engine, xml);
  return buildSchedule(engine.getCells());
}

/** Non-empty values per column: how much metadata each network actually carries. */
function coverage(rows: Expected[]) {
  const n = (k: keyof Expected) => rows.filter((r) => r[k] !== '').length;
  return {
    rows: rows.length,
    cableId: n('cableId'),
    ports: Math.min(n('fromPort'), n('toPort')),
    roles: Math.min(n('fromRole'), n('toRole')),
    connector: n('connectorType'),
    other: rows.filter((r) => r.linkType || r.cable || r.length || r.vlan || r.circuit || r.notes || r.label).length,
  };
}

describe('Phase 1b exit criterion: schedule vs file metadata', () => {
  for (const path of NETWORKS) {
    const src = readFileSync(path, 'utf8');

    it(`${short(path)}: every row, every column equals the file`, async () => {
      const expected = expectedRows(src);
      expect(expected.length).toBeGreaterThan(0);
      expect(byId((await schedule(src)).map(strip))).toEqual(byId(expected));
    });

    const resaved = join(REAL, 'drawio-resaved', path.split(/[\\/]/).pop()!);
    if (path.startsWith(REAL) && existsSync(resaved)) {
      it(`${short(path)}: draw.io's re-saved copy gives the same schedule`, async () => {
        const mine = (await schedule(src)).map(strip);
        expect(byId((await schedule(readFileSync(resaved, 'utf8'))).map(strip))).toEqual(byId(mine));
      });
    }
  }

  it('what the networks carry (so a pass is not vacuous)', () => {
    const cov = Object.fromEntries(NETWORKS.map((p) => [short(p), coverage(expectedRows(readFileSync(p, 'utf8')))]));
    expect(cov).toEqual({
      'spikes/fixtures/real/network-dogfood.drawio': { rows: 24, cableId: 0, ports: 0, roles: 24, connector: 24, other: 2 },
      'spikes/fixtures/real/network-dogfood-scheduled.drawio': { rows: 24, cableId: 24, ports: 24, roles: 24, connector: 24, other: 24 },
      'spikes/fixtures/real/hand-cisco-network.drawio': { rows: 6, cableId: 0, ports: 0, roles: 6, connector: 1, other: 5 },
      'fixtures/network-campus.drawio': { rows: 21, cableId: 0, ports: 20, roles: 0, connector: 0, other: 21 },
      'fixtures/network-datacenter.drawio': { rows: 48, cableId: 0, ports: 0, roles: 48, connector: 0, other: 48 },
      'fixtures/network-branch.drawio': { rows: 5, cableId: 4, ports: 4, roles: 3, connector: 0, other: 5 },
    });
    // At least 3 networks carry per-cable metadata (cable IDs or ports at both ends) on most rows.
    const rich = Object.values(cov).filter((c) => Math.max(c.cableId, c.ports) * 2 > c.rows);
    expect(rich.length).toBeGreaterThanOrEqual(3);
  });
});
