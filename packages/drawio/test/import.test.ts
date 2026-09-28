import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDrawioFile, serializeDrawioFile } from '../src';
import { normalize, semanticDiff } from '../src/diff';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, '..', '..', '..', 'fixtures', name), 'utf8');

describe('parseDrawioFile', () => {
  it('reads a bare mxGraphModel as one page', async () => {
    const f = await parseDrawioFile('<mxGraphModel grid="1"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>');
    expect(f.pages).toHaveLength(1);
    expect(f.pages[0].modelAttrs).toEqual({ grid: '1' });
  });

  it('decodes a compressed page', async () => {
    const f = await parseDrawioFile(fixture('multipage-compressed.drawio'));
    expect(f.pages.length).toBeGreaterThan(1);
    for (const p of f.pages) expect(p.modelXml.startsWith('<mxGraphModel')).toBe(true);
  });

  it('rejects non-draw.io XML and invalid XML', async () => {
    await expect(parseDrawioFile('<svg/>')).rejects.toThrow(/Not a draw\.io file/);
    await expect(parseDrawioFile('<mxfile><diagram>')).rejects.toThrow(/valid XML/);
  });

  it('rejects an empty page', async () => {
    await expect(parseDrawioFile('<mxfile><diagram id="a"/></mxfile>')).rejects.toThrow(/no content/);
  });
});

describe('serializeDrawioFile', () => {
  it('passes untouched pages through and swaps in the active page', async () => {
    const src = fixture('multipage-compressed.drawio');
    const file = await parseDrawioFile(src);
    const out = serializeDrawioFile(file, 0, file.pages[0].modelXml);
    expect(semanticDiff(src, out)).toEqual([]);
    expect(normalize(out).size).toBe(normalize(src).size);
  });

  it('restores page settings and escapes names', async () => {
    const file = await parseDrawioFile(
      '<mxfile><diagram id="a" name="A &amp; B"><mxGraphModel grid="0" pageWidth="827"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>',
    );
    const out = serializeDrawioFile(file, 0, '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>');
    expect(out).toContain('name="A &amp; B"');
    expect(out).toContain('<mxGraphModel grid="0" pageWidth="827">');
    await expect(parseDrawioFile(out)).resolves.toBeTruthy();
  });
});
