import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Viewer } from '../src/viewer/viewer';

/**
 * The viewer's offline invariant, in the style of offline.test.ts. After the service worker has the files (checked against the
 * real build in viewer-build.test.ts), opening a diagram, stepping scenes and playing make no request. The only request the
 * viewer can make is the one download of a `src` it was given, and only through fetchDiagram in input.ts.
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
  for (const cls of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker']) {
    trap(globalThis, cls, class {
      constructor(...args: unknown[]) {
        requests.push(`new ${cls}(${String(args[0])})`);
        throw new Error(`network call attempted: ${cls}`);
      }
    });
  }
  trap(globalThis.navigator, 'sendBeacon', record('sendBeacon'));
});

afterEach(() => {
  while (restore.length) restore.pop()!();
});

const SCENES = JSON.stringify([{ n: 'A' }, { n: 'B' }]).replace(/"/g, '&quot;');
const MODEL = `<mxGraphModel><root><mxCell id="0"/><object id="1" label="" anim_scenes="${SCENES}"><mxCell parent="0"/></object>
  <mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="40" as="geometry"/></mxCell>
  <mxCell id="b" value="B" vertex="1" parent="1"><mxGeometry x="200" y="0" width="40" height="40" as="geometry"/></mxCell>
  <object id="e" label="" anim_flow_f1="color=#15803d;speed=80;dir=forward;style=particle;offset=0"><mxCell edge="1" parent="1" source="a" target="b" style="libavoid=1;"><mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="100" y="20"/></Array></mxGeometry></mxCell></object></root></mxGraphModel>`;

describe('viewer offline invariant: runtime', () => {
  it('the trap works (sanity check for the test itself)', () => {
    expect(() => fetch('https://example.com')).toThrow(/network call attempted/);
    expect(requests).toEqual(['fetch(https://example.com)']);
  });

  it('open inline data, play, pause, step scenes, switch theme and resize make no requests and start no worker', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const v = new Viewer(host);
    try {
      expect(await v.loadInline(MODEL)).toBe(true);
      v.play();
      v.overlay.draw(0.5);
      v.overlay.draw(1.5);
      v.next();
      v.prev();
      v.goTo(1);
      v.pause();
      v.engine.setTheme('dark');
      v.engine.zoomFit();
      expect(v.sceneCount).toBe(2);
    } finally {
      v.destroy();
      host.remove();
    }
    expect(requests).toEqual([]);
  });

  it('an https src makes exactly one request, to that URL, and nothing else', async () => {
    const calls: string[] = [];
    const host = document.createElement('div');
    document.body.appendChild(host);
    const v = new Viewer(host, {
      base: 'https://host.example/p.html',
      fetchImpl: (async (u: string) => {
        calls.push(u);
        return new Response(MODEL);
      }) as unknown as typeof fetch,
    });
    try {
      expect(await v.loadSrc('d.drawio')).toBe(true);
      v.next();
      v.play();
    } finally {
      v.destroy();
      host.remove();
    }
    expect(calls).toEqual(['https://host.example/d.drawio']);
    expect(requests).toEqual([]);
  });
});

describe('viewer offline invariant: source', () => {
  const dir = join(import.meta.dirname, '..', 'src', 'viewer');
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /\.ts$/.test(f));
  const read = (f: string) => readFileSync(join(dir, f), 'utf8');

  it('finds the sources', () => expect(files).toEqual(expect.arrayContaining(['input.ts', 'viewer.ts', 'element.ts', 'frame.ts'])));

  it('uses no request API other than fetch, and fetch only in input.ts', () => {
    const banned = /XMLHttpRequest|\bWebSocket\b|EventSource|sendBeacon|navigator\.serviceWorker|importScripts|\.open\(\s*['"`]/;
    expect(files.filter((f) => banned.test(read(f)))).toEqual([]);
    expect(files.filter((f) => /\bfetch\s*\(/.test(read(f)))).toEqual(['input.ts']);
  });

  it('references no remote URLs', () => {
    const remote = /(https?:)?\/\/[a-z0-9-]+\.[a-z]{2,}/i;
    expect(files.filter((f) => remote.test(read(f).replace(/\/\/ .*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))).toEqual([]);
  });

  it('input.ts sends no credentials and passes the response through the size cap', () => {
    const text = read('input.ts');
    expect(text).toContain("credentials: 'omit'");
    expect(text).toContain('return await readCapped(res)');
  });

  it('registers the service worker only from the iframe page, in production', () => {
    const using = files.filter((f) => /virtual:pwa-register/.test(read(f)));
    expect(using).toEqual(['frame.ts']);
    expect(read('frame.ts')).toContain('import.meta.env.PROD');
  });
});
