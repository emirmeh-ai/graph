import { afterEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { parseCsv } from '../src/interop/csv';
import { detectImporter, importerById } from '../src/interop/registry';
import { lucidImporter } from '../src/interop/lucid';
import { harToCalls, otlpToCalls, traceImporter, callsToIr, MAX_HOSTS, type TraceCall } from '../src/interop/trace';
import { exportTerraform } from '../src/io/tfExport';
import { PagePickerDialog, type PagePickRequest } from '../src/ui/PagePickerDialog';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { parseScenes, SCENES_ATTR } from '../src/anim/scenes';
import { readFlows } from '../src/anim/flows';
import type { CellInfo } from '../src/engine/DiagramEngine';
import { fakeFiles, memoryAutosave } from './helpers';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('parseCsv', () => {
  it('reads quotes, doubled quotes, commas and line breaks inside quotes, CRLF and a BOM', () => {
    const t = parseCsv('﻿Id,Name,Text\r\n1,"a, b","say ""hi""\nthere"\r\n\r\n2,x,\r\n');
    expect(t.header).toEqual(['Id', 'Name', 'Text']);
    expect(t.rows).toEqual([['1', 'a, b', 'say "hi"\nthere'], ['2', 'x', '']]);
  });
  it('refuses an unterminated quote and too many rows', () => {
    expect(() => parseCsv('a,b\n"x,y')).toThrow(/quoted/);
    expect(() => parseCsv('a\n1\n2\n3\n', 2)).toThrow(/more than 2 rows/);
  });
});

const LUCID = [
  'Id,Name,Shape Library,Page ID,Contained By,Group,Line Source,Line Destination,Source Arrow,Destination Arrow,Status,Text Area 1',
  '1,Document,,,,,,,,,,My flow',
  'p1,Page,,,,,,,,,,Login',
  'p2,Page,,,,,,,,,,Admin',
  '2,Terminator,Flowchart,p1,,,,,,,,Start',
  '3,Process,Flowchart,p1,,,,,,,,Enter password',
  '4,Decision,Flowchart,p1,,,,,,,,Valid?',
  '5,Line,,p1,,,2,3,None,Arrow,,',
  '6,Line,,p1,,,3,4,None,Arrow,,check',
  '7,Process,Flowchart,p2,,,,,,,,Dashboard',
  '8,Line,,p2,,,7,99,None,Arrow,,',
].join('\n');

describe('Lucidchart CSV import', () => {
  it('is recognised by its columns, ahead of the extension', () => {
    expect(detectImporter('chart.csv', LUCID.slice(0, 300))?.id).toBe('lucid');
    // Any other .csv still goes to this importer by its extension, which then says what is missing.
    expect(detectImporter('other.csv', 'a,b,c')?.id).toBe('lucid');
  });

  it('makes one page per Lucid page, with shapes, kinds and lines, and notes the line it could not place', async () => {
    const out = await lucidImporter.import({ name: 'x.csv', text: LUCID });
    expect(out.pages.map((p) => p.name)).toEqual(['Login', 'Admin']);
    const engine = new MaxGraphEngine();
    try {
      engine.load(out.pages[0]!.modelXml);
      const cells = engine.getCells();
      expect(cells.filter((c) => c.kind === 'vertex').map((c) => c.label).sort()).toEqual(['Enter password', 'Start', 'Valid?']);
      expect(cells.filter((c) => c.kind === 'edge')).toHaveLength(2);
      expect(cells.find((c) => c.label === 'Valid?')!.style?.rhombus ?? cells.find((c) => c.label === 'Valid?')!.style?.shape).toBeDefined();
      expect(cells.find((c) => c.label === 'check')).toBeDefined();
      engine.load(out.pages[1]!.modelXml);
      expect(engine.getCells().filter((c) => c.kind === 'edge')).toHaveLength(0);
    } finally {
      engine.destroy();
    }
    expect(out.warnings.join(' ')).toMatch(/Admin.*skipped/);
  });

  it('puts contained shapes inside their container and keeps hostile text as text', async () => {
    const csv = ['Id,Name,Page ID,Contained By,Line Source,Line Destination,Text Area 1', '1,Process,p,,,,"<img src=x onerror=1>"', '2,Process,p,1,,,Inner'].join('\n');
    const out = await lucidImporter.import({ name: 'x.csv', text: csv });
    const engine = new MaxGraphEngine();
    try {
      engine.load(out.pages[0]!.modelXml);
      const inner = engine.getCells().find((c) => c.label === 'Inner')!;
      expect(inner.parent).not.toBe(inner.layer); // inside the container, not the layer
      expect(engine.getCells().find((c) => c.label.includes('<img'))).toBeDefined();
      expect(out.pages[0]!.modelXml).not.toContain('<img');
    } finally {
      engine.destroy();
    }
  });

  it('refuses a CSV that is not a Lucid export, and one with no shapes', async () => {
    await expect(lucidImporter.import({ name: 'x.csv', text: 'a,b\n1,2' })).rejects.toThrow(/not a Lucidchart/);
    await expect(lucidImporter.import({ name: 'x.csv', text: 'Id,Name,Line Source,Line Destination\n' })).rejects.toThrow(/no shapes/);
  });
});

const HAR = JSON.stringify({
  log: {
    entries: [
      { startedDateTime: '2026-01-01T10:00:00.500Z', time: 120, request: { method: 'post', url: 'https://api.example.test/v1/orders?token=SECRET', headers: [{ name: 'Authorization', value: 'Bearer SECRET' }] }, response: { status: 201 } },
      { startedDateTime: '2026-01-01T10:00:00.000Z', time: 30, request: { method: 'GET', url: 'https://cdn.example.test/app.js' }, response: { status: 200 } },
      { startedDateTime: '2026-01-01T10:00:01.000Z', time: 80, request: { method: 'GET', url: 'https://api.example.test/v1/orders/7' }, response: { status: 404 } },
      { startedDateTime: 'x', request: { method: 'GET', url: 'ftp://nope/' } },
    ],
  },
});

describe('trace import: HAR', () => {
  it('reads only method, host, path (no query) and timing, in time order, and drops non-http entries', () => {
    const calls = harToCalls(JSON.parse(HAR));
    expect(calls.map((c) => c.name)).toEqual(['POST /v1/orders', 'GET /app.js', 'GET /v1/orders/7']);
    expect(calls.map((c) => c.at).sort((a, b) => a - b)).toEqual([0, 500, 1000]);
    expect(JSON.stringify(calls)).not.toMatch(/SECRET|token/);
    expect(calls[0]).toMatchObject({ from: 'Browser', to: 'api.example.test', error: false });
    expect(calls[2]!.error).toBe(true);
  });

  it('becomes a scenario diagram: one shape per host, a flow per pair, a scene per call in time order with captions', async () => {
    const out = await traceImporter.import({ name: 'x.har', text: HAR });
    expect(out.warnings.join(' ')).toMatch(/nothing left this browser/);
    const engine = new MaxGraphEngine();
    try {
      engine.load(out.pages[0]!.modelXml);
      expect(engine.documentAttr('anim_mode')).toBe('scenario');
      const scenes = parseScenes(engine.documentAttr(SCENES_ATTR));
      expect(scenes.map((s) => s.name)).toEqual(['GET /app.js', 'POST /v1/orders', 'GET /v1/orders/7']);
      expect(scenes[1]!.caption).toBe('POST api.example.test/v1/orders returned 201 in 120 ms.');
      const vertices = engine.getCells().filter((c) => c.kind === 'vertex').map((c) => c.label).sort();
      expect(vertices).toEqual(['Browser', 'api.example.test', 'cdn.example.test']);
      const edges = engine.getCells().filter((c) => c.kind === 'edge');
      expect(edges).toHaveLength(2);
      for (const e of edges) expect(readFlows(e.attrs)).toHaveLength(1);
      // every scene points at an edge that exists
      for (const s of scenes) expect(edges.some((e) => e.id === s.flows[0])).toBe(true);
    } finally {
      engine.destroy();
    }
  });

  it('refuses a file that is not a HAR, and one without http requests', async () => {
    await expect(traceImporter.import({ name: 'x', text: '{not json' })).rejects.toThrow(/valid JSON/);
    await expect(traceImporter.import({ name: 'x', text: '{"log":{}}' })).rejects.toThrow(/not a HAR/);
    await expect(traceImporter.import({ name: 'x', text: '{"log":{"entries":[]}}' })).rejects.toThrow(/no http or https/);
  });
});

const OTLP = JSON.stringify({
  resourceSpans: [
    { resource: { attributes: [{ key: 'service.name', value: { stringValue: 'web' } }] }, scopeSpans: [{ spans: [{ spanId: 'a', name: 'GET /checkout', startTimeUnixNano: '1700000000000000000', endTimeUnixNano: '1700000000300000000' }] }] },
    { resource: { attributes: [{ key: 'service.name', value: { stringValue: 'orders' } }] }, scopeSpans: [{ spans: [{ spanId: 'b', parentSpanId: 'a', name: 'create order', startTimeUnixNano: '1700000000050000000', endTimeUnixNano: '1700000000250000000' }, { spanId: 'c', parentSpanId: 'b', name: 'inside', startTimeUnixNano: '1700000000060000000', endTimeUnixNano: '1700000000070000000' }] }] },
    { resource: { attributes: [{ key: 'service.name', value: { stringValue: 'db' } }] }, scopeSpans: [{ spans: [{ spanId: 'd', parentSpanId: 'b', name: 'INSERT', startTimeUnixNano: '1700000000100000000', endTimeUnixNano: '1700000000200000000', status: { code: 2 } }] }] },
  ],
});

describe('trace import: OpenTelemetry', () => {
  it('turns cross-service spans into calls in time order and ignores spans inside one service', () => {
    const calls = otlpToCalls(JSON.parse(OTLP));
    expect(calls.map((c) => `${c.from}>${c.to}`)).toEqual(expect.arrayContaining(['web>orders', 'orders>db']));
    expect(calls).toHaveLength(2);
    const db = calls.find((c) => c.to === 'db')!;
    expect(db.error).toBe(true);
    expect(db.caption).toContain('which failed');
    expect(db.caption).toContain('100 ms');
    expect(calls.map((c) => c.at).sort((a, b) => a - b)).toEqual([50, 100]); // milliseconds since the first span of the trace
  });

  it('is detected by its content and imports with the same scenario shape', async () => {
    expect(detectImporter('trace.json', OTLP.slice(0, 400))?.id).toBe('trace');
    expect(detectImporter('x.har', HAR.slice(0, 200))?.id).toBe('trace');
    const out = await traceImporter.import({ name: 'trace.json', text: OTLP });
    expect(out.pages[0]!.name).toBe('Trace replay');
    const engine = new MaxGraphEngine();
    try {
      engine.load(out.pages[0]!.modelXml);
      expect(parseScenes(engine.documentAttr(SCENES_ATTR))).toHaveLength(2);
    } finally {
      engine.destroy();
    }
  });

  it('says so when every span stays in one service', async () => {
    const one = JSON.stringify({ resourceSpans: [{ resource: { attributes: [] }, scopeSpans: [{ spans: [{ spanId: 'a' }, { spanId: 'b', parentSpanId: 'a' }] }] }] });
    await expect(traceImporter.import({ name: 'x', text: one })).rejects.toThrow(/inside one service/);
  });
});

describe('callsToIr limits', () => {
  it('caps shapes and scenes and says what it dropped', () => {
    const calls: TraceCall[] = Array.from({ length: 80 }, (_, i) => ({ from: 'a', to: `host${i}`, name: `GET /${i}`, caption: `c${i}`, at: i, error: false }));
    const { ir, shown } = callsToIr(calls, 'a test');
    expect(ir.nodes.length).toBeLessThanOrEqual(MAX_HOSTS);
    expect(shown).toBe(MAX_HOSTS - 1);
    expect(ir.warnings.join(' ')).toMatch(/left out/);
    expect(JSON.parse(ir.docAttrs!.anim_scenes!)).toHaveLength(MAX_HOSTS - 1);
  });
});

const vertex = (id: string, label: string, attrs: Record<string, string> = {}): CellInfo => ({ id, kind: 'vertex', label, attrs });

describe('Terraform scaffold export', () => {
  it('writes an empty resource block per typed shape, with the diagram facts as comments, and counts the rest', () => {
    const cells: CellInfo[] = [
      vertex('a', 'Main VPC', { tf_type: 'aws_vpc', tf_address: 'module.net.aws_vpc.main', tf_cidr: '10.0.0.0/16', tf_region: 'eu-west-1' }),
      vertex('b', 'Web', { tf_type: 'aws_instance', tf_address: 'aws_instance.web[0]' }),
      vertex('c', 'Twin', { tf_type: 'aws_instance', tf_address: 'aws_instance.web[1]' }),
      vertex('d', 'Just a box'),
      { id: 'e', kind: 'edge', label: 'runs in', source: 'b', target: 'a', attrs: {} },
    ];
    const out = exportTerraform(cells, 'My net');
    expect(out.exported).toBe(3);
    expect(out.skipped).toBe(1);
    expect(out.text).toContain('resource "aws_vpc" "main" {');
    expect(out.text).toContain('resource "aws_instance" "web" {');
    expect(out.text).toContain('resource "aws_instance" "web_2" {'); // a clash gets a suffix
    expect(out.text).toContain('# address range: 10.0.0.0/16');
    expect(out.text).toContain('aws_instance.web -> aws_vpc.main (runs in)');
    expect(out.text).not.toMatch(/^\s*depends_on\s*=/m);
    expect(out.text).toMatch(/1 shape in the diagram carry no Terraform type/);
    expect(out.text.startsWith('# Terraform / OpenTofu scaffold generated by Graph (beta)')).toBe(true);
  });

  it('keeps hostile text inside comments and out of identifiers', () => {
    const out = exportTerraform([vertex('a', 'x\n}\nresource "evil" "y" {', { tf_type: 'aws_s3_bucket', tf_address: 'aws_s3_bucket.a"b}{' })]);
    expect(out.text).not.toMatch(/^resource "evil"/m);
    expect(out.text.split('\n').filter((l) => l.startsWith('resource ')).length).toBe(1);
    expect(out.text).toMatch(/resource "aws_s3_bucket" "a_b__"/);
    expect(exportTerraform([vertex('a', 'q', { tf_type: 'not a type; rm -rf' })]).exported).toBe(0);
  });

  it('with nothing typed, writes no blocks and the controller refuses the download', () => {
    const engine = new MaxGraphEngine();
    const files = fakeFiles();
    const controller = new EditorController(engine, files, memoryAutosave(), createEditorStore('light'), 1000);
    try {
      engine.addShape('rectangle', { x: 0, y: 0 });
      expect(controller.exportTerraform()).toBe(false);
      expect(files.downloads).toHaveLength(0);
      expect(controller.store.getState().notice!.text).toMatch(/Terraform type/);
    } finally {
      engine.destroy();
    }
  });
});

describe('page picker', () => {
  const setup = () => {
    const engine = new MaxGraphEngine();
    const controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
    return { engine, controller, state: () => controller.store.getState() };
  };

  it('keeps only the pages the picker returns, and cancelling changes nothing', async () => {
    const { engine, controller, state } = setup();
    try {
      let asked: string[] = [];
      controller.pagePicker = async (names) => ((asked = names), [1]);
      await controller.importText('lucid', LUCID);
      expect(asked).toEqual(['Login', 'Admin']);
      expect(state().notice!.text).toMatch(/Imported/);
      expect(engine.getCells().map((c) => c.label)).toContain('Dashboard'); // page 2 only
      expect(engine.getCells().map((c) => c.label)).not.toContain('Start');

      engine.addShape('rectangle', { x: 0, y: 0 });
      const before = engine.serialize();
      controller.pagePicker = async () => null;
      await controller.importText('lucid', LUCID);
      expect(state().notice!.text).toMatch(/cancelled/);
      expect(engine.serialize()).toBe(before);
    } finally {
      engine.destroy();
    }
  });

  it('a single-page import never asks', async () => {
    const { engine, controller } = setup();
    try {
      let asked = 0;
      controller.pagePicker = async () => (asked++, [0]);
      await controller.importText('trace', HAR);
      expect(asked).toBe(0);
    } finally {
      engine.destroy();
    }
  });
});

describe('PagePickerDialog', () => {
  let root: Root | undefined;
  afterEach(async () => {
    const r = root;
    root = undefined;
    if (r) await act(async () => r.unmount());
    document.body.innerHTML = '';
  });
  async function open(names = ['One', '', 'Three']) {
    const answers: (number[] | null)[] = [];
    let done = 0;
    const request: PagePickRequest = { names, resolve: (p) => void answers.push(p) };
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const r = root;
    await act(async () => void r.render(createElement(PagePickerDialog, { request, onDone: () => void done++ })));
    return { host, answers, done: () => done };
  }
  const button = (host: HTMLElement, text: RegExp) => [...host.querySelectorAll('button')].find((b) => text.test(b.textContent ?? ''))!;

  it('lists every page ticked, names unnamed pages, and imports the ticked ones', async () => {
    const { host, answers, done } = await open();
    const boxes = [...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    expect(boxes.map((b) => b.checked)).toEqual([true, true, true]);
    expect(host.textContent).toContain('Page 2');
    await act(async () => boxes[1]!.click());
    expect(button(host, /^Import/).textContent).toBe('Import 2 pages');
    await act(async () => button(host, /^Import/).click());
    expect(answers).toEqual([[0, 2]]);
    expect(done()).toBe(1);
  });

  it('cannot import with nothing ticked; Escape and Cancel answer null', async () => {
    const { host, answers } = await open(['A', 'B']);
    await act(async () => button(host, /Select none/).click());
    expect((button(host, /^Import/) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => void host.querySelector('[role=dialog]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(answers).toEqual([null]);
    await act(async () => button(host, /Cancel/).click());
    expect(answers).toEqual([null, null]);
  });
});

describe('review fixes', () => {
  it('Lucid: a containment loop is dropped with a note instead of failing the import, and a shape id like e1 does not clash with a line', async () => {
    const csv = ['Id,Name,Page ID,Contained By,Line Source,Line Destination', 'a,Process,p,b,,', 'b,Process,p,a,,', 'e1,Process,p,,,', 'x,Process,p,x,,', 'l1,Line,p,,e1,a'].join('\n');
    const out = await lucidImporter.import({ name: 'x.csv', text: csv });
    expect(out.warnings.join(' ')).toMatch(/contain each other/);
    expect(out.pages).toHaveLength(1);
  });

  it('Lucid: pages and shapes per page are capped, and say so', async () => {
    const rows = ['Id,Name,Page ID,Contained By,Line Source,Line Destination'];
    for (let i = 0; i < 60; i++) rows.push(`s${i},Process,page${i},,,`);
    const many = await lucidImporter.import({ name: 'x.csv', text: rows.join('\n') });
    expect(many.pages).toHaveLength(50);
    expect(many.warnings.join(' ')).toMatch(/first 50 of 60 pages/);
    const big = ['Id,Name,Page ID,Contained By,Line Source,Line Destination', ...Array.from({ length: 2100 }, (_, i) => `s${i},Process,p,,,`)];
    const out = await lucidImporter.import({ name: 'x.csv', text: big.join('\n') });
    expect(out.warnings.join(' ')).toMatch(/only the first 2000/);
  }, 60_000);

  it('a HAR with a byte order mark is still recognised, and entries that are null or have no start time are skipped', () => {
    const bom = 'ï»¿{"log":{"entries":[]}}';
    expect(detectImporter('capture.json', bom)?.id).toBe('trace');
    const calls = harToCalls({ log: { entries: [null, 5, { startedDateTime: 'nope', request: { url: 'https://a.test/x' } }, { startedDateTime: '2026-01-01T00:00:00Z', request: { method: 'GET', url: 'https://a.test/y' }, response: { status: 200 } }] } });
    expect(calls.map((c) => c.name)).toEqual(['GET /y']);
    expect(otlpToCalls({ resourceSpans: [null, { resource: {}, scopeSpans: [{ spans: [null, { spanId: 'a' }] }] }] })).toEqual([]);
  });

  it('bidi controls are removed from imported text and from .tf comments', async () => {
    const calls = harToCalls({ log: { entries: [{ startedDateTime: '2026-01-01T00:00:00Z', request: { method: 'GET', url: 'https://a.test/ab‮cd' }, response: { status: 200 } }] } });
    expect(JSON.stringify(calls)).not.toContain('‮');
    const out = exportTerraform([{ id: 'a', kind: 'vertex', label: 'x‮y', attrs: { tf_type: 'aws_vpc', tf_address: 'aws_vpc.a' } }]);
    expect(out.text).not.toContain('‮');
  });
});
