import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  FETCH_TIMEOUT_MS,
  MAX_FILE_BYTES,
  MAX_INFLATED_BYTES,
  MAX_INLINE_CHARS,
  MAX_URL_LENGTH,
  ViewerInputError,
  allowedOrigins,
  checkInline,
  fetchDiagram,
  modelFromText,
  parseMessage,
  readCapped,
  resolveWorkerUrl,
  resolveSrc,
} from '../src/viewer/input';

const BASE = 'https://host.example/docs/page.html';
const MODEL = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="40" as="geometry"/></mxCell></root></mxGraphModel>';

describe('resolveSrc', () => {
  it('accepts http, https and relative references', () => {
    expect(resolveSrc('https://cdn.example/a.drawio', BASE)).toBe('https://cdn.example/a.drawio');
    expect(resolveSrc('http://cdn.example/a.drawio', BASE)).toBe('http://cdn.example/a.drawio');
    expect(resolveSrc('a.drawio', BASE)).toBe('https://host.example/docs/a.drawio');
    expect(resolveSrc('/x/a.drawio', BASE)).toBe('https://host.example/x/a.drawio');
    expect(resolveSrc('//other.example/a.drawio', BASE)).toBe('https://other.example/a.drawio');
  });

  it.each([
    'javascript:alert(1)',
    ' JaVaScRiPt:alert(1)',
    'java\tscript:alert(1)',
    'data:text/xml,<mxfile/>',
    'blob:https://host.example/uuid',
    'file:///etc/passwd',
    'ftp://host.example/a',
    'vbscript:x',
    'https://user:pw@host.example/a',
    '',
    '   ',
    'https://host.example/\u0000a',
  ])('refuses %j', (raw) => {
    expect(() => resolveSrc(raw, BASE)).toThrow(ViewerInputError);
  });

  it('refuses a non-string, a long URL, and a base that is not http(s) for a relative src', () => {
    expect(() => resolveSrc(42, BASE)).toThrow(ViewerInputError);
    expect(() => resolveSrc(`https://a.example/${'x'.repeat(MAX_URL_LENGTH)}`, BASE)).toThrow(/longer/);
    expect(() => resolveSrc('a.drawio', 'file:///C:/page.html')).toThrow(ViewerInputError);
    expect(() => resolveSrc('a.drawio', 'about:blank')).toThrow(ViewerInputError);
  });
});

describe('inline data', () => {
  it('is capped', () => {
    expect(checkInline('<mxfile/>')).toBe('<mxfile/>');
    expect(() => checkInline('x'.repeat(MAX_INLINE_CHARS + 1))).toThrow(/larger/);
    expect(() => checkInline(5)).toThrow(ViewerInputError);
  });
});

const streamOf = (chunks: Uint8Array[], headers: Record<string, string> = {}) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const ch of chunks) c.enqueue(ch);
        c.close();
      },
    }),
    { headers },
  );

describe('readCapped and fetchDiagram', () => {
  it('reads a body under the cap', async () => {
    expect(await readCapped(streamOf([new TextEncoder().encode('hello')]), 10)).toBe('hello');
  });

  it('stops a body that grows past the cap even when Content-Length lies', async () => {
    const big = new Uint8Array(6);
    await expect(readCapped(streamOf([big, big], { 'content-length': '3' }), 10)).rejects.toThrow(/larger/);
  });

  it('refuses a declared size over the cap without reading', async () => {
    await expect(readCapped(streamOf([new Uint8Array(1)], { 'content-length': String(MAX_FILE_BYTES + 1) }))).rejects.toThrow(/larger/);
  });

  it('sends no credentials or referrer and uses CORS', async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response('ok'));
    expect(await fetchDiagram('https://cdn.example/a', f as unknown as typeof fetch)).toBe('ok');
    expect(f.mock.calls[0]![1]).toMatchObject({ mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it('turns HTTP errors, network and CORS failures into short messages', async () => {
    await expect(fetchDiagram('https://x.example/a', (async () => new Response('', { status: 404 })) as typeof fetch)).rejects.toThrow('404');
    await expect(fetchDiagram('https://x.example/a', (async () => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch)).rejects.toThrow(/CORS/);
  });

  it('gives up after the timeout', async () => {
    vi.useFakeTimers();
    try {
      const hang = ((_u: string, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch;
      const p = fetchDiagram('https://x.example/a', hang);
      const assertion = expect(p).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(FETCH_TIMEOUT_MS + 1);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});

const compress = (xml: string) => deflateRawSync(Buffer.from(encodeURIComponent(xml))).toString('base64');

describe('modelFromText', () => {
  it('accepts a bare model, an uncompressed page and a compressed page', async () => {
    expect(await modelFromText(MODEL)).toContain('id="a"');
    expect(await modelFromText(`<mxfile><diagram name="p">${MODEL}</diagram></mxfile>`)).toContain('id="a"');
    expect(await modelFromText(`<mxfile><diagram name="p">${compress(MODEL)}</diagram></mxfile>`)).toContain('id="a"');
  });

  it('picks the requested page and clamps a page index', async () => {
    const two = `<mxfile><diagram>${MODEL}</diagram><diagram>${MODEL.replace('id="a"', 'id="b"')}</diagram></mxfile>`;
    expect(await modelFromText(two, 1)).toContain('id="b"');
    expect(await modelFromText(two, 99)).toContain('id="b"');
    expect(await modelFromText(two, -3)).toContain('id="a"');
  });

  it('rejects a compressed page that inflates past the cap (zip bomb)', async () => {
    const bomb = deflateRawSync(Buffer.alloc(MAX_INFLATED_BYTES + 1024 * 1024, 0x61)).toString('base64');
    expect(bomb.length).toBeLessThan(100_000);
    await expect(modelFromText(`<mxfile><diagram>${bomb}</diagram></mxfile>`)).rejects.toThrow(/expands/);
  }, 20000);

  it('rejects DOCTYPE or ENTITY (also inside a compressed page), bad XML, wrong roots, broken models, oversize text', async () => {
    await expect(modelFromText('<!DOCTYPE x [<!ENTITY a "b">]><mxfile/>')).rejects.toThrow(/DOCTYPE/);
    await expect(modelFromText(`<mxfile><diagram>${compress(`<!DOCTYPE x>${MODEL}`)}</diagram></mxfile>`)).rejects.toThrow(/DOCTYPE/);
    await expect(modelFromText('<mxfile><diagram>')).rejects.toThrow(/XML/);
    await expect(modelFromText('<svg/>')).rejects.toThrow(/draw\.io/);
    await expect(modelFromText('<mxfile/>')).rejects.toThrow(/no pages/);
    await expect(modelFromText('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="zz"/></root></mxGraphModel>')).rejects.toThrow(/missing parent/);
    await expect(modelFromText(`<mxfile><diagram>!!!not base64!!!</diagram></mxfile>`)).rejects.toThrow(ViewerInputError);
    await expect(modelFromText(' '.repeat(MAX_FILE_BYTES + 1))).rejects.toThrow(/too large/);
  });
});

describe('parseMessage', () => {
  it('accepts exactly the known shapes', () => {
    expect(parseMessage({ type: 'graph-viewer:play' })).toEqual({ type: 'graph-viewer:play' });
    expect(parseMessage({ type: 'graph-viewer:pause' })).toEqual({ type: 'graph-viewer:pause' });
    expect(parseMessage({ type: 'graph-viewer:scene', index: 2 })).toEqual({ type: 'graph-viewer:scene', index: 2 });
    expect(parseMessage({ type: 'graph-viewer:load', src: 'a.drawio' })).toEqual({ type: 'graph-viewer:load', src: 'a.drawio' });
    expect(parseMessage({ type: 'graph-viewer:load', data: '<mxfile/>', page: 1 })).toEqual({ type: 'graph-viewer:load', data: '<mxfile/>', page: 1 });
  });

  it.each([
    null,
    'graph-viewer:play',
    42,
    [],
    {},
    { type: 'other' },
    { type: 'graph-viewer:play', extra: 1 },
    { type: 'graph-viewer:scene' },
    { type: 'graph-viewer:scene', index: -1 },
    { type: 'graph-viewer:scene', index: 1.5 },
    { type: 'graph-viewer:scene', index: '1' },
    { type: 'graph-viewer:load' },
    { type: 'graph-viewer:load', src: 'a', data: 'b' },
    { type: 'graph-viewer:load', src: 5 },
    { type: 'graph-viewer:load', data: 'x', page: 'a' },
    { type: 'graph-viewer:load', src: 'x'.repeat(MAX_URL_LENGTH + 1) },
    { type: 'graph-viewer:load', data: 'x'.repeat(MAX_FILE_BYTES + 1) },
    Object.create({ type: 'graph-viewer:play' }),
  ])('drops %j', (raw) => {
    expect(parseMessage(raw)).toBeNull();
  });
});

describe('allowedOrigins', () => {
  it('is the page itself plus the exact origins named', () => {
    expect(allowedOrigins('', 'https://v.example')).toEqual(['https://v.example']);
    expect(allowedOrigins('?origin=https://a.example,http://b.example:8080', 'https://v.example')).toEqual(['https://v.example', 'https://a.example', 'http://b.example:8080']);
    expect(allowedOrigins('?origin=*&origin=https://a.example/path&origin=javascript:1&origin=null&origin=https://c.example', 'https://v.example')).toEqual(['https://v.example', 'https://c.example']);
  });
});

describe('resolveWorkerUrl', () => {
  const origin = 'https://host.example';
  const base = 'https://host.example/docs/page.html';
  it('uses the worker-src attribute when it is same-origin', () => {
    expect(resolveWorkerUrl('/v/router.worker.js', '', base, origin)).toBe('https://host.example/v/router.worker.js');
    expect(resolveWorkerUrl('w.js', '', base, origin)).toBe('https://host.example/docs/w.js');
  });
  it('derives the worker from the script address, beside the script', () => {
    expect(resolveWorkerUrl(null, 'https://host.example/static/graph-viewer.js', base, origin)).toBe('https://host.example/static/assets/router.worker.js');
  });
  it('refuses another origin, another scheme, credentials and junk', () => {
    expect(resolveWorkerUrl('https://cdn.example/router.worker.js', '', base, origin)).toBeNull();
    expect(resolveWorkerUrl(null, 'https://cdn.example/graph-viewer.js', base, origin)).toBeNull();
    expect(resolveWorkerUrl('http://host.example/w.js', '', base, origin)).toBeNull();
    expect(resolveWorkerUrl('https://u:p@host.example/w.js', '', base, origin)).toBeNull();
    expect(resolveWorkerUrl('javascript:alert(1)', '', base, origin)).toBeNull();
    expect(resolveWorkerUrl('data:text/javascript,1', '', base, origin)).toBeNull();
    expect(resolveWorkerUrl('blob:https://host.example/x', '', base, origin)).toBeNull();
    expect(resolveWorkerUrl(null, '', base, origin)).toBeNull();
    expect(resolveWorkerUrl('x', '', 'not a url', 'also not')).toBeNull();
  });
});

describe('readCapped without a body', () => {
  it('reads an empty one, refuses one that declares content, and measures text in bytes', async () => {
    const bodiless = (text: string, headers: Record<string, string> = {}) => ({ body: null, headers: new Headers(headers), text: async () => text }) as unknown as Response;
    expect(await readCapped(bodiless(''), 10)).toBe('');
    await expect(readCapped(bodiless('abc', { 'content-length': '3' }), 10)).rejects.toThrow(/no readable body/);
    await expect(readCapped(bodiless('éééééé'), 10)).rejects.toThrow(/larger/); // 12 bytes
    expect(await readCapped(bodiless('abcdefghij'), 10)).toBe('abcdefghij');
  });
});
