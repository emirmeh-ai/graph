import { describe, expect, it } from 'vitest';
import type { CellInfo } from '../src/engine/DiagramEngine';
import { COLUMNS, CSV_COLUMNS, assignCableIds, buildSchedule, compareSpeed, editCell, fieldChange, plainText, scheduleToCsv, selectionScope, usableScope } from '../src/schedule/schedule';

const v = (id: string, label = '', attrs: Record<string, string> = {}): CellInfo => ({ id, kind: 'vertex', label, attrs });
const e = (
  id: string,
  source: string | undefined,
  target: string | undefined,
  attrs: Record<string, string> = {},
  label = '',
): CellInfo => ({ id, kind: 'edge', label, source, target, attrs });

describe('buildSchedule', () => {
  it('has one row per edge and none for vertices', () => {
    const rows = buildSchedule([v('a'), v('b'), e('e1', 'a', 'b'), e('e2', 'b', 'a')]);
    expect(rows.map((r) => r.id)).toEqual(['e1', 'e2']);
  });

  it('reads edge attributes into columns and device names from hostname, then label, then id', () => {
    const rows = buildSchedule([
      v('a', 'shown', { hostname: 'core-1' }),
      v('b', 'access-7'),
      v('c'),
      e('e1', 'a', 'b', {
        cable_id: 'C-9',
        link_type: 'fiber',
        connector_type: 'fibre',
        cable: 'om4',
        port_a: 'Te1/0/1',
        port_b: 'ge-0/0/3',
        length: '12 m',
        vlan: '10,20',
        circuit: 'CKT-1',
        notes: 'patched',
      }),
      e('e2', 'b', 'c'),
    ]);
    expect(rows.find((r) => r.id === 'e1')).toMatchObject({
      cableId: 'C-9',
      linkType: 'fiber',
      connectorType: 'fibre',
      cable: 'om4',
      fromDevice: 'core-1',
      fromPort: 'Te1/0/1',
      toDevice: 'access-7',
      toPort: 'ge-0/0/3',
      length: '12 m',
      vlan: '10,20',
      circuit: 'CKT-1',
      notes: 'patched',
    });
    expect(rows.find((r) => r.id === 'e2')).toMatchObject({ fromDevice: 'access-7', toDevice: 'c' });
  });

  it('turns HTML labels into text', () => {
    expect(plainText('<b>edge</b>&nbsp;rtr<br>1')).toBe('edge rtr 1');
    expect(plainText('plain & simple')).toBe('plain & simple');
    expect(plainText('  spaced  ')).toBe('spaced');
  });

  it('flags edges that are not connected at both ends', () => {
    const rows = buildSchedule([
      v('a'),
      e('x', 'a', undefined),
      e('y', undefined, 'a'),
      e('z', undefined, undefined),
      e('w', 'a', 'missing'),
    ]);
    const issue = (id: string) => rows.find((r) => r.id === id)!.issues;
    expect(issue('x')).toEqual(['Not connected at the to end']);
    expect(issue('y')).toEqual(['Not connected at the from end']);
    expect(issue('z')).toEqual(['Not connected at either end']);
    expect(issue('w')).toEqual(['Not connected at the to end']);
  });

  it('flags every row that shares a cable ID', () => {
    const rows = buildSchedule([
      v('a'),
      v('b'),
      e('e1', 'a', 'b', { cable_id: 'C-1' }),
      e('e2', 'a', 'b', { cable_id: 'C-1' }),
      e('e3', 'a', 'b', { cable_id: 'C-2' }),
    ]);
    const dup = rows.filter((r) => r.issues.includes('Duplicate cable ID')).map((r) => r.id);
    expect(dup.sort()).toEqual(['e1', 'e2']);
  });

  it('sorts cable IDs numerically, blanks last, ties by document order', () => {
    const rows = buildSchedule([
      v('a'),
      v('b'),
      e('blank1', 'a', 'b'),
      e('c10', 'a', 'b', { cable_id: 'C-10' }),
      e('c2', 'a', 'b', { cable_id: 'C-2' }),
      e('blank2', 'a', 'b'),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['c2', 'c10', 'blank1', 'blank2']);
  });

  it('shows the role of the device at each end and the edge label as text', () => {
    const rows = buildSchedule([
      v('a', 'r1', { role: 'router' }),
      v('b', 'sw1', { role: 'switch' }),
      v('c', 'pc'),
      e('e1', 'a', 'b', {}, '<b>10G</b>&nbsp;fibre'),
      e('e2', 'b', 'c'),
      e('e3', 'b', undefined),
    ]);
    const row = (id: string) => rows.find((r) => r.id === id)!;
    expect(row('e1')).toMatchObject({ fromRole: 'router', toRole: 'switch', label: '10G fibre' });
    expect(row('e2')).toMatchObject({ fromRole: 'switch', toRole: '', label: '' });
    expect(row('e3')).toMatchObject({ fromRole: 'switch', toRole: '' });
    const keys = COLUMNS.map((c) => c.key);
    expect(keys.indexOf('fromRole')).toBe(keys.indexOf('fromDevice') + 1);
    expect(keys.indexOf('toRole')).toBe(keys.indexOf('toDevice') + 1);
    expect(COLUMNS.filter((c) => ['fromRole', 'toRole', 'label'].includes(c.key)).every((c) => c.editable)).toBe(true); // see editCell
  });

  it('is empty for a diagram with no edges', () => {
    expect(buildSchedule([v('a')])).toEqual([]);
    expect(buildSchedule([])).toEqual([]);
  });
});

describe('schedule scope', () => {
  const L = (layer: string, c: ReturnType<typeof v>) => ({ ...c, layer });
  const cells = [
    L('1', v('a')),
    L('1', v('b')),
    L('2', v('g')),
    { ...L('2', v('c')), parent: 'g' },
    L('2', v('d')),
    L('1', e('ab', 'a', 'b')),
    L('2', e('bc', 'b', 'c')),
    L('2', e('cd', 'c', 'd')),
    { ...L('3', e('hid', 'a', 'd')), hidden: true },
  ];
  const ids = (scope: Parameters<typeof buildSchedule>[1]) => buildSchedule(cells, scope).map((r) => r.id).sort();

  it('defaults to every visible edge', () => {
    expect(ids(undefined)).toEqual(['ab', 'bc', 'cd']);
    expect(ids({ kind: 'all' })).toEqual(['ab', 'bc', 'cd']);
  });

  it('per layer: the edges on that layer', () => {
    expect(ids({ kind: 'layer', layerId: '2' })).toEqual(['bc', 'cd']);
    expect(ids({ kind: 'layer', layerId: '3' })).toEqual([]); // hidden stays out
  });

  it('selection: selected edges and every edge touching a selected shape or a shape inside a selected group', () => {
    expect(ids({ kind: 'selection', ids: ['ab'] })).toEqual(['ab']);
    expect(ids({ kind: 'selection', ids: ['b'] })).toEqual(['ab', 'bc']);
    expect(ids({ kind: 'selection', ids: ['g'] })).toEqual(['bc', 'cd']);
    expect(ids({ kind: 'selection', ids: [] })).toEqual([]);
  });

  it('duplicate IDs are flagged across the whole diagram, not just the rows in scope', () => {
    const dup = [v('a'), v('b'), e('e1', 'a', 'b', { cable_id: 'C-1' }), { ...e('e2', 'b', 'a', { cable_id: 'C-1' }), layer: 'x' }];
    expect(buildSchedule(dup, { kind: 'selection', ids: ['e1'] })[0].issues).toEqual(['Duplicate cable ID']);
  });

  it('usableScope: a layer scope needs a layer that exists and is visible, else it is the whole diagram', () => {
    const layers = [
      { id: '1', name: 'A', visible: true, locked: false },
      { id: '2', name: 'B', visible: false, locked: true },
    ];
    expect(usableScope({ kind: 'layer', layerId: '1' }, layers)).toEqual({ kind: 'layer', layerId: '1' });
    expect(usableScope({ kind: 'layer', layerId: '2' }, layers)).toEqual({ kind: 'all' });
    expect(usableScope({ kind: 'layer', layerId: 'gone' }, layers)).toEqual({ kind: 'all' });
    expect(usableScope({ kind: 'selection', ids: ['x'] }, layers)).toEqual({ kind: 'selection', ids: ['x'] });
    expect(usableScope({ kind: 'all' }, [])).toEqual({ kind: 'all' });
  });

  it('selectionScope keeps a snapshot of the ids, so clicking a row later does not narrow the table', () => {
    const ids0 = ['b'];
    const scope = selectionScope(ids0);
    ids0.push('x');
    expect(scope).toEqual({ kind: 'selection', ids: ['b'] });
  });
});

describe('editCell (what a table edit writes)', () => {
  const rows = buildSchedule([
    v('a', 'r1', { role: 'router' }),
    v('b', 'sw1', { role: 'switch' }),
    e('e1', 'a', 'b', { vlan: '10' }, 'uplink'),
    e('e2', 'b', 'a'),
    e('dangling', 'a', undefined),
  ]);
  const row = (id: string) => rows.find((r) => r.id === id)!;

  it('edge columns write the edge attribute (as fieldChange)', () => {
    expect(editCell(row('e1'), 'vlan', ' 20 ')).toEqual({ kind: 'attrs', changes: [{ id: 'e1', attrs: { vlan: '20' } }] });
    expect(editCell(row('e1'), 'notes', '')).toEqual({ kind: 'attrs', changes: [{ id: 'e1', attrs: { notes: null } }] });
  });

  it('From role / To role write `role` on the device at that end; blank removes it', () => {
    expect(row('e1')).toMatchObject({ fromId: 'a', toId: 'b' });
    expect(editCell(row('e1'), 'fromRole', 'firewall')).toEqual({ kind: 'attrs', changes: [{ id: 'a', attrs: { role: 'firewall' } }] });
    expect(editCell(row('e2'), 'toRole', '')).toEqual({ kind: 'attrs', changes: [{ id: 'a', attrs: { role: null } }] });
  });

  it('a role cell with no device at that end is not editable', () => {
    expect(editCell(row('dangling'), 'toRole', 'server')).toBeNull();
  });

  it('Label sets the edge label (plain text)', () => {
    expect(editCell(row('e1'), 'label', 'uplink 2')).toEqual({ kind: 'label', id: 'e1', label: 'uplink 2' });
  });

  it('device names and connector type stay read-only', () => {
    for (const key of ['fromDevice', 'toDevice', 'connectorType'] as const) expect(editCell(row('e1'), key, 'x')).toBeNull();
    const editable = COLUMNS.filter((c) => c.editable).map((c) => c.key);
    expect(editable).toEqual(expect.arrayContaining(['fromRole', 'toRole', 'label']));
    expect(editable).not.toContain('fromDevice');
    expect(editable).not.toContain('connectorType');
  });
});

describe('fieldChange', () => {
  it('maps a column to its attribute, trims, and removes the attribute when emptied', () => {
    expect(fieldChange({ id: 'e1' }, 'fromPort', ' Gi1/0/1 ')).toEqual({ id: 'e1', attrs: { port_a: 'Gi1/0/1' } });
    expect(fieldChange({ id: 'e1' }, 'toPort', '   ')).toEqual({ id: 'e1', attrs: { port_b: null } });
  });
});

describe('assignCableIds', () => {
  it('numbers blank edges in document order and leaves existing IDs alone', () => {
    const rows = buildSchedule([
      v('a'),
      v('b'),
      e('e1', 'a', 'b'),
      e('e2', 'a', 'b', { cable_id: 'X-7' }),
      e('e3', 'a', 'b'),
    ]);
    expect(assignCableIds(rows)).toEqual([
      { id: 'e1', attrs: { cable_id: 'C-001' } },
      { id: 'e3', attrs: { cable_id: 'C-002' } },
    ]);
  });

  it('continues after the highest C-nnn in use and never reuses an ID', () => {
    const rows = buildSchedule([
      v('a'),
      v('b'),
      e('e1', 'a', 'b', { cable_id: 'C-041' }),
      e('e2', 'a', 'b'),
      e('e3', 'a', 'b', { cable_id: 'C-002' }),
    ]);
    expect(assignCableIds(rows)).toEqual([{ id: 'e2', attrs: { cable_id: 'C-042' } }]);
  });

  it('does nothing when every edge has an ID', () => {
    const rows = buildSchedule([v('a'), v('b'), e('e1', 'a', 'b', { cable_id: 'A' })]);
    expect(assignCableIds(rows)).toEqual([]);
  });
});

describe('scheduleToCsv', () => {
  it('writes a header and quotes commas, quotes and newlines', () => {
    const rows = buildSchedule([
      v('a', 'sw, one'),
      v('b', 'sw "two"'),
      e('e1', 'a', 'b', { notes: 'line1\nline2', vlan: '10,20' }),
    ]);
    const csv = scheduleToCsv(rows);
    expect(csv.split('\r\n')[0]).toBe(CSV_COLUMNS.map((c) => c.label).join(','));
    expect(csv).toContain('"sw, one"');
    expect(csv).toContain('"sw ""two"""');
    expect(csv).toContain('"line1\nline2"');
    expect(csv).toContain('"10,20"');
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('neutralises spreadsheet formulas', () => {
    const rows = buildSchedule([
      v('a'),
      v('b'),
      e('e1', 'a', 'b', { notes: '=HYPERLINK("http://x")', circuit: '+1', length: '-5', port_a: '@x' }),
    ]);
    const csv = scheduleToCsv(rows);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain(",'+1,");
    expect(csv).toContain(",'@x,");
    expect(csv).toContain(',-5,'); // plain negative numbers are left alone
  });

  it('guards a leading "-" unless the whole value is a plain number', () => {
    const rows = buildSchedule([
      v('a'),
      v('b'),
      e('e1', 'a', 'b', { notes: '-2+3+cmd|x', length: '-1.5', circuit: '-12', port_a: '-', vlan: '-10 m' }),
    ]);
    const csv = scheduleToCsv(rows);
    expect(csv).toContain(",'-2+3+cmd|x,");
    expect(csv).toContain(',-1.5,');
    expect(csv).toContain(',-12,');
    expect(csv).toContain(",'-,");
    expect(csv).toContain(",'-10 m,");
  });

  it('adds device VLAN and circuit for both ends (CSV only, not in the table or PDF columns)', () => {
    const rows = buildSchedule([
      v('a', 'r1', { vlan: '10,20', circuit: '=CKT "A"' }),
      v('b', 'sw1', { circuit: 'CKT-B' }),
      e('e1', 'a', 'b', { cable_id: 'C-1' }),
    ]);
    expect(rows[0]).toMatchObject({ fromVlan: '10,20', fromCircuit: '=CKT "A"', toVlan: '', toCircuit: 'CKT-B' });
    const extra = ['From VLAN', 'From circuit', 'To VLAN', 'To circuit'];
    expect(CSV_COLUMNS.map((c) => c.label)).toEqual([
      ...COLUMNS.map((c) => (c.key === 'linkSpeed' ? 'Link speed' : c.label)),
      'Speed (bps)',
      ...extra,
    ]);
    for (const l of extra) expect(COLUMNS.map((c) => c.label)).not.toContain(l);
    const [header, line] = scheduleToCsv(rows).split('\r\n');
    expect(header.endsWith(',From VLAN,From circuit,To VLAN,To circuit')).toBe(true);
    expect(line.endsWith(`,"10,20","'=CKT ""A""` + '",,CKT-B')).toBe(true);
  });

  it('is just the header for an empty schedule', () => {
    expect(scheduleToCsv([]).split('\r\n')).toHaveLength(2);
  });
});

describe('link speed column', () => {
  it('sits after Connector, labelled Speed, and is editable', () => {
    const keys = COLUMNS.map((c) => c.key);
    expect(keys[keys.indexOf('connectorType') + 1]).toBe('linkSpeed');
    expect(COLUMNS.find((c) => c.key === 'linkSpeed')).toMatchObject({ label: 'Speed', editable: true });
    expect(COLUMNS).toHaveLength(16);
  });

  it('reads the text and recomputes bps from it, ignoring a stale link_speed_bps', () => {
    const rows = buildSchedule([
      v('a'),
      v('b'),
      e('e1', 'a', 'b', { link_speed: '10 Gbps', link_speed_bps: '5' }),
      e('e2', 'a', 'b', { link_speed: 'fast' }),
      e('e3', 'a', 'b'),
    ]);
    const by = (id: string) => rows.find((r) => r.id === id)!;
    expect(by('e1')).toMatchObject({ linkSpeed: '10 Gbps', speedBps: 10e9 });
    expect(by('e2')).toMatchObject({ linkSpeed: 'fast', speedBps: null });
    expect(by('e3')).toMatchObject({ linkSpeed: '', speedBps: null });
  });

  it('sorts numerically, then unparseable text, blanks last', () => {
    const rows = buildSchedule([
      v('a'),
      v('b'),
      e('b1', 'a', 'b'),
      e('b2', 'a', 'b', { link_speed: '100 Mbps' }),
      e('b3', 'a', 'b', { link_speed: 'zzz' }),
      e('b4', 'a', 'b', { link_speed: '2 Gbps' }),
      e('b5', 'a', 'b', { link_speed: '1000 Mbps' }),
      e('b6', 'a', 'b', { link_speed: 'abc' }),
    ]).sort(compareSpeed);
    expect(rows.map((r) => r.id)).toEqual(['b2', 'b5', 'b4', 'b6', 'b3', 'b1']);
  });

  it('editCell writes both attributes in one change, normalised; blank removes both', () => {
    const [row] = buildSchedule([v('a'), v('b'), e('e1', 'a', 'b')]);
    expect(editCell(row, 'linkSpeed', ' 10g ')).toEqual({
      kind: 'attrs',
      changes: [{ id: 'e1', attrs: { link_speed: '10 Gbps', link_speed_bps: '10000000000' } }],
    });
    expect(editCell(row, 'linkSpeed', 'turbo')).toMatchObject({ changes: [{ id: 'e1', attrs: { link_speed: 'turbo', link_speed_bps: null } }] });
    expect(editCell(row, 'linkSpeed', '  ')).toMatchObject({ changes: [{ id: 'e1', attrs: { link_speed: null, link_speed_bps: null } }] });
  });

  it('puts Link speed and Speed (bps) in the CSV, guarding formulas', () => {
    const rows = buildSchedule([
      v('a'),
      v('b'),
      e('e1', 'a', 'b', { link_speed: '1 Gbps' }),
      e('e2', 'a', 'b', { link_speed: '=cmd|x' }),
      e('e3', 'a', 'b'),
    ]);
    const [header, ...lines] = scheduleToCsv(rows).split('\r\n');
    const cols = header.split(',');
    const si = cols.indexOf('Link speed');
    const bi = cols.indexOf('Speed (bps)');
    expect(si).toBeGreaterThan(-1);
    expect(bi).toBeGreaterThan(si);
    const cell = (id: string, i: number) => lines[rows.findIndex((r) => r.id === id)].split(',')[i];
    expect(cell('e1', si)).toBe('1 Gbps');
    expect(cell('e1', bi)).toBe('1000000000');
    expect(cell('e2', si)).toBe("'=cmd|x");
    expect(cell('e2', bi)).toBe('');
    expect(cell('e3', bi)).toBe('');
  });
});
