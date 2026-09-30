import { describe, expect, it } from 'vitest';
import { detectFormat, parseFormat, type FormatId } from '../src/interop/neighbors/parse';
import { neighborsToIr } from '../src/interop/neighbors/toIr';

const time = (fn: () => unknown) => {
  const t = performance.now();
  try {
    fn();
  } catch {
    /* refusing oversize input is fine; it must just be fast */
  }
  return performance.now() - t;
};

const HOSTILE: Record<string, string> = {
  'spaces + x': (' '.repeat(19) + '\n').repeat(49990) + 'x',
  'blank lines': '\n'.repeat(200000) + 'x',
  'tabs lines': ('\t\t\t\n').repeat(50000) + 'x',
  'junos local interface without chassis': 'Local Interface : ge-0/0/0\n' + ('   \n').repeat(50000),
  'many junos local interfaces': 'Local Interface : ge-0/0/0\n'.repeat(20000),
  'trailing spaces': ('a' + ' '.repeat(40) + 'x\n').repeat(5000),
};

describe('neighbors: no quadratic regex on hostile input', () => {
  for (const [name, text] of Object.entries(HOSTILE)) {
    it(`detectFormat finishes fast: ${name}`, () => {
      expect(time(() => detectFormat(text))).toBeLessThan(500);
    });
    it(`neighborsToIr finishes fast: ${name}`, () => {
      expect(time(() => neighborsToIr(text))).toBeLessThan(2000);
    });
  }
  it('every parser finishes fast on whitespace-heavy input', () => {
    const formats: FormatId[] = ['cdp-detail', 'cdp-short', 'lldp-detail', 'lldp-short', 'eos-detail', 'eos-short', 'junos-detail', 'junos-short'];
    for (const f of formats) expect(time(() => parseFormat(f, HOSTILE['spaces + x']))).toBeLessThan(1000);
  });
  it('still detects a junos detail block whose Chassis ID follows a few lines later', () => {
    expect(detectFormat('Local Interface    : ge-0/0/0\nParent Interface   : -\nChassis ID : aa:bb\n')?.format).toBe('junos-detail');
  });
});
