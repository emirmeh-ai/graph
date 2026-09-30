import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalize, semanticDiff } from '@graph/drawio/diff';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { openDocument, saveDocument } from '../src/io/document';
import { COLUMNS, FIELD_ATTR, assignCableIds, buildSchedule, fieldChange, plainText, type EditableField, type ScheduleRow } from '../src/schedule/schedule';

const dir = join(import.meta.dirname, '..', '..', 'fixtures');
const fixtures = readdirSync(dir).filter((f) => f.endsWith('.drawio'));

let engine: MaxGraphEngine;
afterEach(() => engine?.destroy());

/**
 * Oracle: what the schedule should say, read straight from the file with the diff tool's own XML
 * parser (fast-xml-parser), not through maxGraph. Page 1 only, like the editor.
 */
function expectedRows(xml: string): Omit<ScheduleRow, 'order' | 'issues'>[] {
  const cells = normalize(xml);
  const page1 = [...cells.values()].filter((c) => !c.id.includes(':'));
  const name = (id?: string) => {
    const c = id ? cells.get(id) : undefined;
    return c ? c.attrs.hostname?.trim() || plainText(c.label) || id! : '';
  };
  return page1
    .filter((c) => c.edge)
    .map((c) => ({
      id: c.id,
      cableId: c.attrs.cable_id ?? '',
      linkType: c.attrs.link_type ?? '',
      connectorType: c.attrs.connector_type ?? '',
      cable: c.attrs.cable ?? '',
      label: plainText(c.label),
      fromDevice: name(c.source),
      fromRole: (c.source && cells.get(c.source)?.attrs.role) || '',
      fromPort: c.attrs.port_a ?? '',
      toDevice: name(c.target),
      toRole: (c.target && cells.get(c.target)?.attrs.role) || '',
      toPort: c.attrs.port_b ?? '',
      length: c.attrs.length ?? '',
      vlan: c.attrs.vlan ?? '',
      circuit: c.attrs.circuit ?? '',
      notes: c.attrs.notes ?? '',
    }));
}

const strip = ({ order: _o, issues: _i, ...rest }: ScheduleRow) => rest;
const byId = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));

describe('cable schedule matches the metadata in the file', () => {
  const withEdges = fixtures.filter((f) => expectedRows(readFileSync(join(dir, f), 'utf8')).length > 0);

  it('covers at least 3 networks that carry link metadata', () => {
    const withMeta = withEdges.filter((f) =>
      expectedRows(readFileSync(join(dir, f), 'utf8')).some((r) => r.linkType || r.cable || r.fromPort || r.toPort || r.vlan),
    );
    expect(withMeta.length).toBeGreaterThanOrEqual(3);
  });

  for (const name of withEdges) {
    it(`${name}: every row equals the file's own attributes`, async () => {
      const src = readFileSync(join(dir, name), 'utf8');
      engine = new MaxGraphEngine();
      await openDocument(engine, src);
      const rows = buildSchedule(engine.getCells());
      expect(byId(rows.map(strip))).toEqual(byId(expectedRows(src)));
    });
  }

  it('the schedule of a saved and re-opened file is the same', async () => {
    for (const name of withEdges) {
      const src = readFileSync(join(dir, name), 'utf8');
      engine = new MaxGraphEngine();
      const doc = await openDocument(engine, src);
      const before = buildSchedule(engine.getCells()).map(strip);
      const saved = saveDocument(engine, doc);
      await openDocument(engine, saved);
      expect(buildSchedule(engine.getCells()).map(strip)).toEqual(before);
      engine.destroy();
    }
  });
});

describe('editing the schedule edits the diagram', () => {
  it('a table edit changes only that attribute in the saved file, and it survives a reopen', async () => {
    const src = readFileSync(join(dir, 'network-campus.drawio'), 'utf8');
    engine = new MaxGraphEngine();
    const doc = await openDocument(engine, src);
    const row = buildSchedule(engine.getCells()).find((r) => r.id === 'eu0a')!;
    engine.updateAttributes([fieldChange(row, 'fromPort', 'Te9/9/9'), fieldChange(row, 'length', '15 m')]);
    const saved = saveDocument(engine, doc);
    expect(semanticDiff(src, saved)).toEqual([
      { cellId: 'eu0a', kind: 'attr', detail: 'port_a: "Te1/0/0" -> "Te9/9/9"' },
      { cellId: 'eu0a', kind: 'attr', detail: 'length: undefined -> "15 m"' },
    ]);
    await openDocument(engine, saved);
    expect(buildSchedule(engine.getCells()).find((r) => r.id === 'eu0a')).toMatchObject({ fromPort: 'Te9/9/9', length: '15 m' });
    expect(FIELD_ATTR.fromPort).toBe('port_a');
  });

  it('every editable column: one undo step, only that attribute changes, and it survives save and reopen', async () => {
    const src = readFileSync(join(dir, 'network-campus.drawio'), 'utf8');
    engine = new MaxGraphEngine();
    const doc = await openDocument(engine, src);
    const editable = COLUMNS.filter((c) => c.editable).map((c) => c.key as EditableField);
    expect(editable).toEqual(['cableId', 'linkType', 'cable', 'fromPort', 'toPort', 'length', 'vlan', 'circuit', 'notes']);
    for (const field of editable) {
      const row = buildSchedule(engine.getCells()).find((r) => r.id === 'eu0a')!;
      const before = engine.getCells().find((c) => c.id === 'eu0a')!.attrs[FIELD_ATTR[field]];
      engine.updateAttributes([fieldChange(row, field, `new ${field}`)]);
      const saved = saveDocument(engine, doc);
      expect(semanticDiff(src, saved)).toEqual([
        { cellId: 'eu0a', kind: 'attr', detail: `${FIELD_ATTR[field]}: ${JSON.stringify(before)} -> "new ${field}"` },
      ]);
      const reopened = new MaxGraphEngine();
      await openDocument(reopened, saved);
      expect(buildSchedule(reopened.getCells()).find((r) => r.id === 'eu0a')![field]).toBe(`new ${field}`);
      reopened.destroy();
      engine.undo();
      expect(semanticDiff(src, saveDocument(engine, doc))).toEqual([]);
    }
    // Clearing a cell removes the attribute (one step too).
    const row = buildSchedule(engine.getCells()).find((r) => r.id === 'eu0a')!;
    engine.updateAttributes([fieldChange(row, 'fromPort', '  ')]);
    expect(semanticDiff(src, saveDocument(engine, doc))).toEqual([{ cellId: 'eu0a', kind: 'attr', detail: 'port_a: "Te1/0/0" -> undefined' }]);
    engine.undo();
    expect(semanticDiff(src, saveDocument(engine, doc))).toEqual([]);
  });

  it('assigning cable IDs to a whole network is one undo step and touches nothing else', async () => {
    const src = readFileSync(join(dir, 'network-campus.drawio'), 'utf8');
    engine = new MaxGraphEngine();
    const doc = await openDocument(engine, src);
    const rows = buildSchedule(engine.getCells());
    const changes = assignCableIds(rows);
    expect(changes).toHaveLength(rows.length);
    engine.updateAttributes(changes);
    const diff = semanticDiff(src, saveDocument(engine, doc));
    expect(diff).toHaveLength(rows.length);
    expect(diff.every((d) => d.kind === 'attr' && d.detail.startsWith('cable_id: undefined'))).toBe(true);
    const after = buildSchedule(engine.getCells());
    expect(new Set(after.map((r) => r.cableId)).size).toBe(rows.length);
    expect(after.some((r) => r.issues.length)).toBe(false);
    engine.undo();
    expect(semanticDiff(src, saveDocument(engine, doc))).toEqual([]);
  });
});

describe('network-branch fixture (the schedule edge cases)', () => {
  it('resolves device names, sorts, and flags the duplicate cable ID', async () => {
    engine = new MaxGraphEngine();
    await openDocument(engine, readFileSync(join(dir, 'network-branch.drawio'), 'utf8'));
    const rows = buildSchedule(engine.getCells());
    expect(rows.map((r) => r.id)).toEqual(['l2', 'l3', 'l4', 'l1', 'l5']); // C-2, C-3, C-3, C-10, blank
    const row = (id: string) => rows.find((r) => r.id === id)!;
    expect(row('l1')).toMatchObject({ fromDevice: 'hq-wan-rtr', toDevice: 'fw-01 HA pair', circuit: 'CKT-88231', length: '35 m' });
    expect(row('l2').notes).toBe('patch panel 2, port 14');
    expect(row('l4').toDevice).toBe('nas'); // empty label: falls back to the id
    expect(rows.filter((r) => r.issues.includes('Duplicate cable ID')).map((r) => r.id)).toEqual(['l3', 'l4']);
    expect(row('l5')).toMatchObject({ cableId: '', linkType: '', issues: [] });
  });
});
