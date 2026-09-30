import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizeSvg } from '../src/icons/packs/sanitizeSvg';

const HOSTILE = path.resolve(__dirname, '../../fixtures/interop/icon-packs/hostile');
const read = (name: string) => readFileSync(path.join(HOSTILE, name), 'utf8');
const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/></svg>';

describe('sanitizeSvg', () => {
  it('keeps ordinary artwork unchanged in substance, with the SVG namespace', () => {
    const out = sanitizeSvg(GOOD);
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(out).toContain('viewBox="0 0 48 48"');
    expect(out).toContain('linearGradient');
    expect(out).toContain('url(#g)');
    expect(out).toContain('stop-color="#f00"');
  });

  it('strips scripts and event handlers', () => {
    const out = sanitizeSvg(read('script.svg'))!;
    expect(out).not.toMatch(/script|alert|onclick|onload/i);
    expect(out).toContain('<rect');
  });

  it('strips foreignObject with its embedded HTML', () => {
    const out = sanitizeSvg(read('foreign.svg'))!;
    expect(out).not.toMatch(/foreignObject|iframe|evil\.example|body/i);
    expect(out).toContain('<rect');
  });

  it('strips external references, javascript: links and external url() paints', () => {
    const out = sanitizeSvg(read('external.svg'))!;
    expect(out).not.toMatch(/evil\.example|javascript:|<image|<use/i);
    expect(out).toContain('url(#g)');
  });

  it('refuses DOCTYPE and entity declarations outright', () => {
    expect(sanitizeSvg(read('entity.svg'))).toBeNull();
  });

  it('strips animation elements and external CSS', () => {
    const out = sanitizeSvg(read('animate.svg'))!;
    expect(out).not.toMatch(/<animate|<set|@import|evil\.example|javascript:/i);
  });

  it('drops use (DOMPurify SVG profile) but keeps an embedded raster image', () => {
    const out = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 8 8"><defs><path id="p" d="M0 0h4v4z"/></defs><use xlink:href="#p"/><image href="data:image/png;base64,AAAA" width="4" height="4"/></svg>',
    )!;
    expect(out).not.toContain('<use');
    expect(out).toContain('data:image/png;base64,AAAA');
  });

  it('rejects an embedded svg or html data image', () => {
    const out = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><image href="data:image/svg+xml;base64,AAAA" width="4" height="4"/><rect width="1" height="1"/></svg>',
    )!;
    expect(out).not.toContain('data:image/svg');
  });

  it('returns null for non-SVG, empty, oversized and size-less input', () => {
    expect(sanitizeSvg('<html><body>hi</body></html>')).toBeNull();
    expect(sanitizeSvg('')).toBeNull();
    expect(sanitizeSvg('not xml at all')).toBeNull();
    expect(sanitizeSvg(GOOD, { maxBytes: 20 })).toBeNull();
    expect(sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>')).toBeNull();
  });

  it('derives a viewBox from width and height when the file has none', () => {
    const out = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="1" height="1"/></svg>')!;
    expect(out).toContain('viewBox="0 0 20 10"');
  });

  it('never returns anything for a fixture that is not clean afterwards', () => {
    for (const f of readdirSync(HOSTILE)) {
      const out = sanitizeSvg(read(f));
      if (out !== null) expect(out).not.toMatch(/<script|javascript:|\son\w+=|foreignObject|evil\.example|<!ENTITY/i);
    }
  });

  describe('CSS escapes cannot smuggle a network fetch (M1)', () => {
    const wrap = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8">${inner}</svg>`;
    it.each([
      ['escaped url( in <style>', wrap('<style>.a{fill:u\\72l(https://evil.example/a.svg)}</style><rect class="a" width="1" height="1"/>')],
      ['escaped @import in <style>', wrap('<style>@\\69mport "https://evil.example/a.css";</style><rect width="1" height="1"/>')],
      ['escaped url( in a style attribute', wrap('<rect style="fill:u\\72l(https://evil.example/a.svg)" width="1" height="1"/>')],
      ['image-set( in <style>', wrap('<style>.a{fill:image-set("https://evil.example/a.png" 1x)}</style><rect width="1" height="1"/>')],
      ['src( in a style attribute', wrap('<rect style="fill:src(&quot;https://evil.example/a.png&quot;)" width="1" height="1"/>')],
      ['escaped @font-face', wrap('<style>@font-face{src:u\\72l(https://evil.example/f.woff)}</style><rect width="1" height="1"/>')],
    ])('%s', (_n, svg) => {
      const out = sanitizeSvg(svg);
      if (out !== null) {
        expect(out).not.toMatch(/evil\.example|\|image-set|src\(|@import/i);
        expect(out).toContain('<rect');
      }
    });

    it('still keeps an ordinary class stylesheet (Illustrator/AWS exports use them for colour)', () => {
      const out = sanitizeSvg(wrap('<style>.cls-1{fill:#f00;stroke:url(#g)}</style><rect class="cls-1" width="1" height="1"/>'))!;
      expect(out).toContain('.cls-1{fill:#f00');
    });
  });
});
