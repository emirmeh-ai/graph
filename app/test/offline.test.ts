import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { assignCableIds, buildSchedule, fieldChange, scheduleToCsv } from '../src/schedule/schedule';
import { fakeFiles, memoryAutosave } from './helpers';

/**
 * Invariant: the editor never makes a network request. Two layers:
 *  1. runtime: every request API is replaced with a recorder while the whole editor flow runs;
 *  2. static: the app source and index.html contain no request APIs or remote URLs.
 */

const requests: string[] = [];
const restore: (() => void)[] = [];

function trap(target: object, name: string, replacement: unknown) {
  const had = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { value: replacement, configurable: true, writable: true });
  restore.push(() => (had ? Object.defineProperty(target, name, had) : delete (target as Record<string, unknown>)[name]));
}

beforeEach(() => {
  requests.length = 0;
  const record = (api: string) =>
    function (this: unknown, ...args: unknown[]) {
      requests.push(`${api}(${String(args[0])})`);
      throw new Error(`network call attempted: ${api}`);
    };
  trap(globalThis, 'fetch', record('fetch'));
  for (const cls of ['XMLHttpRequest', 'WebSocket', 'EventSource']) {
    trap(globalThis, cls, class {
      constructor(...args: unknown[]) {
        requests.push(`new ${cls}(${String(args[0])})`);
        throw new Error(`network call attempted: ${cls}`);
      }
    });
  }
  trap(globalThis.navigator, 'sendBeacon', record('sendBeacon'));
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  while (restore.length) restore.pop()!();
});

describe('offline invariant: runtime', () => {
  it('the trap works (sanity check for the test itself)', () => {
    expect(() => fetch('https://example.com')).toThrow(/network call attempted/);
    expect(requests).toEqual(['fetch(https://example.com)']);
    requests.length = 0;
  });

  it('open, edit, connect, undo, save, autosave, restore, theme, zoom and the cable schedule make no requests', async () => {
    const dir = join(import.meta.dirname, '..', '..', 'fixtures');
    const files = fakeFiles();
    const autosave = memoryAutosave();
    const engine = new MaxGraphEngine();
    const controller = new EditorController(engine, files, autosave, createEditorStore('light'), 10);
    try {
      await controller.restore();
      for (const name of readdirSync(dir).filter((f) => f.endsWith('.drawio'))) {
        files.next = { name, text: readFileSync(join(dir, name), 'utf8') };
        await controller.open();
        engine.addShape('ellipse');
        engine.setEdgePreset('curved');
        engine.undo();
        engine.redo();
        engine.deleteSelection();
        controller.setTheme('dark');
        controller.setTheme('light');
        engine.zoomIn();
        engine.zoomOut();
        engine.zoomReset();
        const rows = buildSchedule(engine.getCells());
        engine.updateAttributes(assignCableIds(rows));
        if (rows[0]) engine.updateAttributes([fieldChange(rows[0], 'notes', 'n')]);
        scheduleToCsv(buildSchedule(engine.getCells()));
        await controller.save();
        await vi.advanceTimersByTimeAsync(50);
      }
      await controller.flushAutosave();
      await controller.restore();
      expect(autosave.writes).toBeGreaterThan(0);
    } finally {
      controller.dispose();
      engine.destroy();
    }
    expect(requests).toEqual([]);
  }, 20000); // opens every fixture and builds schedules; slow on a busy machine
});

describe('offline invariant: source', () => {
  const root = join(import.meta.dirname, '..');
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  // io/viewerScript.ts also calls fetch, once, for the viewer script on the editor's own origin (it refuses any other); embed.test.ts covers it.
  // The embed viewer's input.ts is a place that may call fetch (it downloads the diagram named by `src`); it is checked on
  // its own in viewer-offline.test.ts. Every other file, viewer files included, is held to the rule below.
  const sources = walk(join(root, 'src')).filter((f) => /\.(tsx?|css)$/.test(f) && !f.endsWith(join('viewer', 'input.ts')) && !f.endsWith(join('io', 'viewerScript.ts')));

  it('finds the sources', () => expect(sources.length).toBeGreaterThan(5));

  it('uses no request APIs', () => {
    const banned = /\bfetch\s*\(|XMLHttpRequest|\bWebSocket\b|EventSource|sendBeacon|navigator\.serviceWorker|importScripts/;
    expect(sources.filter((f) => banned.test(readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('references no remote URLs (source, CSS or index.html)', () => {
    const remote = /(https?:)?\/\/[a-z0-9-]+\.[a-z]{2,}/i;
    const files = [...sources, join(root, 'index.html')];
    expect(files.filter((f) => remote.test(readFileSync(f, 'utf8').replace(/\/\/ .*$/gm, '')))).toEqual([]);
  });
});
