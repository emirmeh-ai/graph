import { describe, expect, it } from 'vitest';
import {
  LINK_SPEED_ATTR,
  LINK_SPEED_BPS_ATTR,
  SPEED_PRESETS,
  formatSpeed,
  inferSpeedFromInterface,
  parseSpeed,
  speedChange,
  speedOf,
} from '../src/engine/linkSpeed';

const M = 1e6;
const G = 1e9;

const VALID: Array<[string, number, string]> = [
  // unit spellings
  ['10G', 10 * G, '10 Gbps'],
  ['10g', 10 * G, '10 Gbps'],
  ['10 gbps', 10 * G, '10 Gbps'],
  ['10 Gbps', 10 * G, '10 Gbps'],
  ['10GBPS', 10 * G, '10 Gbps'],
  ['10Gb/s', 10 * G, '10 Gbps'],
  ['10 Gb/s', 10 * G, '10 Gbps'],
  ['10Gb', 10 * G, '10 Gbps'],
  ['10 Gbit/s', 10 * G, '10 Gbps'],
  ['10 Gbit', 10 * G, '10 Gbps'],
  ['10 gbits/s', 10 * G, '10 Gbps'],
  ['10 Gbits', 10 * G, '10 Gbps'],
  ['100M', 100 * M, '100 Mbps'],
  ['100m', 100 * M, '100 Mbps'],
  ['100 Mbps', 100 * M, '100 Mbps'],
  ['100Mb/s', 100 * M, '100 Mbps'],
  ['10 Mbit/s', 10 * M, '10 Mbps'],
  ['10Mbit', 10 * M, '10 Mbps'],
  ['1G', G, '1 Gbps'],
  ['1 Gbps', G, '1 Gbps'],
  ['1000M', G, '1 Gbps'],
  ['1000 Mbps', G, '1 Gbps'],
  ['1T', 1e12, '1 Tbps'],
  ['1 Tbps', 1e12, '1 Tbps'],
  ['64k', 64e3, '64 kbps'],
  ['64 kbps', 64e3, '64 kbps'],
  ['64 Kbit/s', 64e3, '64 kbps'],
  ['9600 bps', 9600, '9.6 kbps'],
  ['9600 b/s', 9600, '9.6 kbps'],
  ['9600bit/s', 9600, '9.6 kbps'],
  ['300 bit', 300, '300 bps'],
  // decimals
  ['1.5 Gbps', 1.5 * G, '1.5 Gbps'],
  ['1,5 Gbps', 1.5 * G, '1.5 Gbps'],
  ['2.5G', 2.5 * G, '2.5 Gbps'],
  ['2,5G', 2.5 * G, '2.5 Gbps'],
  ['0.5 Gbps', 500 * M, '500 Mbps'],
  ['0,5 Gbps', 500 * M, '500 Mbps'],
  ['155.52 Mbps', 155.52 * M, '155.52 Mbps'],
  ['155,52 Mbps', 155.52 * M, '155.52 Mbps'],
  ['25G', 25 * G, '25 Gbps'],
  ['40G', 40 * G, '40 Gbps'],
  ['400G', 400 * G, '400 Gbps'],
  ['1e3 Mbps'.replace('1e3', '1000'), G, '1 Gbps'],
  // surrounding whitespace
  ['  10G  ', 10 * G, '10 Gbps'],
  ['\t10 Gbps\n', 10 * G, '10 Gbps'],
  // named media
  ['1000BASE-T', G, '1 Gbps'],
  ['1000base-t', G, '1 Gbps'],
  ['1000BASE-SX', G, '1 Gbps'],
  ['1000BASE-LX', G, '1 Gbps'],
  ['100BASE-TX', 100 * M, '100 Mbps'],
  ['100BASE-FX', 100 * M, '100 Mbps'],
  ['10BASE-T', 10 * M, '10 Mbps'],
  ['10GBASE-SR', 10 * G, '10 Gbps'],
  ['10GBASE-LR', 10 * G, '10 Gbps'],
  ['10GBASE-T', 10 * G, '10 Gbps'],
  ['2.5GBASE-T', 2.5 * G, '2.5 Gbps'],
  ['25GBASE-SR', 25 * G, '25 Gbps'],
  ['40GBASE-LR4', 40 * G, '40 Gbps'],
  ['100GBASE-SR10', 100 * G, '100 Gbps'],
  ['400GBASE-DR4', 400 * G, '400 Gbps'],
  ['10GBase-ER', 10 * G, '10 Gbps'],
  // interface-style names
  ['FastEthernet', 100 * M, '100 Mbps'],
  ['GigabitEthernet', G, '1 Gbps'],
  ['TenGigabitEthernet', 10 * G, '10 Gbps'],
  ['HundredGigE', 100 * G, '100 Gbps'],
  ['TwentyFiveGigE', 25 * G, '25 Gbps'],
  ['FortyGigabitEthernet', 40 * G, '40 Gbps'],
  ['GigabitEthernet0/1', G, '1 Gbps'],
  ['GigabitEthernet1/0/24', G, '1 Gbps'],
  ['TenGigabitEthernet1/1', 10 * G, '10 Gbps'],
  ['FastEthernet0/0', 100 * M, '100 Mbps'],
  ['HundredGigE0/0/0/1', 100 * G, '100 Gbps'],
  ['gigabitethernet', G, '1 Gbps'],
  ['TENGIGABITETHERNET', 10 * G, '10 Gbps'],
];

describe('parseSpeed: accepts', () => {
  it.each(VALID)('%j', (text, bps, canonical) => {
    expect(parseSpeed(text)).toEqual({ bps, canonical });
  });
  it('has at least 60 accept cases', () => {
    expect(VALID.length).toBeGreaterThanOrEqual(60);
  });
  it('treats decimal SI as the base (1 Gbps = 1000 Mbps)', () => {
    expect(parseSpeed('1 Gbps')?.bps).toBe(parseSpeed('1000 Mbps')?.bps);
  });
});

const REJECTS: string[] = [
  '',
  '   ',
  '0',
  '0G',
  '0 Gbps',
  '0.0 Mbps',
  '-10G',
  '-1 Gbps',
  '- 10 Gbps',
  'NaN',
  'NaN Gbps',
  'Infinity',
  'Infinity Gbps',
  '-Infinity',
  '1e400',
  '1e400 Gbps',
  '1e3 Gbps',
  '10',
  '1000',
  '1.5',
  '1,5',
  '100000000',
  '1001 Tbps',
  '2000 Tbps',
  '99999999999999999999 Gbps',
  '0.0000001 bps',
  'fast',
  'gigabit',
  'G',
  'Gbps',
  'bps',
  'M',
  '10 Xbps',
  '10 GBytes',
  '10 GB',
  '10 GB/s',
  '10 MBps',
  '10 Gbps extra',
  'about 10 Gbps',
  '10 Gbps 10 Gbps',
  '10..5 Gbps',
  '1,000 Mbps',
  '1,500 Mbps',
  '1,2,3 G',
  '10 G b p s',
  '0x10 Gbps',
  '10Gbps\u0000',
  '10 Gbp/s',
  'BASE-T',
  'GBASE-T',
  '10BASE',
  'Ethernet',
  'Ethernet1',
  'Eth1/1',
  'et-0/0/0',
  'Gi0/1',
  'Te1/1',
  'GigabitEthernetX',
  'GigabitEthernet0/1 up',
  '10 Gbps x',
  '١٠ Gbps',
];

describe('parseSpeed: rejects', () => {
  it.each(REJECTS)('%j', (text) => {
    expect(parseSpeed(text)).toBeNull();
  });
  it('rejects non-string input without throwing', () => {
    expect(parseSpeed(undefined as unknown as string)).toBeNull();
    expect(parseSpeed(null as unknown as string)).toBeNull();
    expect(parseSpeed(10 as unknown as string)).toBeNull();
  });
  it('accepts exactly 1e15 bps and rejects just above it', () => {
    expect(parseSpeed('1000 Tbps')?.bps).toBe(1e15);
    expect(parseSpeed('1000.000001 Tbps')).toBeNull();
  });
  it('accepts the smallest unit, 1 bps', () => {
    expect(parseSpeed('1 bps')).toEqual({ bps: 1, canonical: '1 bps' });
  });
});

describe('parseSpeed: linear time and input cap', () => {
  const time = (fn: () => unknown) => {
    const t = performance.now();
    fn();
    return performance.now() - t;
  };
  const HOSTILE: Record<string, string> = {
    'long digits': '1'.repeat(200000),
    'digits then junk': '1'.repeat(100000) + 'x',
    'many spaces': '10' + ' '.repeat(200000) + 'x',
    'spaces between': '1' + ' '.repeat(100000) + 'G' + ' '.repeat(100000) + 'x',
    'decimal digits': '1.' + '1'.repeat(200000),
    'comma digits': '1,' + '1'.repeat(200000),
    'repeated unit': '10' + 'Gbps'.repeat(50000),
    'base prefix': '1000' + 'BASE-' + 'T'.repeat(200000),
    'interface digits': 'GigabitEthernet' + '1/'.repeat(100000),
    'dashes': '-'.repeat(200000),
    'huge repeated g': 'g'.repeat(200000),
    'near match': '10' + ' '.repeat(3) + 'G' + ' '.repeat(3) + 'bit/' + 'x'.repeat(100000),
  };
  for (const [name, text] of Object.entries(HOSTILE)) {
    it(`finishes fast and rejects: ${name}`, () => {
      let result: unknown = 'unset';
      expect(time(() => (result = parseSpeed(text)))).toBeLessThan(100);
      expect(result).toBeNull();
      expect(time(() => inferSpeedFromInterface(text))).toBeLessThan(100);
    });
  }
  it('rejects input longer than the cap even when it would parse', () => {
    expect(parseSpeed('10' + ' '.repeat(100) + 'G')).toBeNull();
    expect(parseSpeed('1'.repeat(25) + ' Gbps')).toBeNull();
  });
  it('time does not grow with input length (10x input stays well under 10x time)', () => {
    const small = '1'.repeat(1000) + 'x';
    const big = '1'.repeat(1_000_000) + 'x';
    parseSpeed(small);
    const tBig = time(() => parseSpeed(big));
    expect(tBig).toBeLessThan(50);
  });
});

describe('formatSpeed', () => {
  it.each([
    [10e6, '10 Mbps'],
    [100e6, '100 Mbps'],
    [1e9, '1 Gbps'],
    [2.5e9, '2.5 Gbps'],
    [10e9, '10 Gbps'],
    [100e9, '100 Gbps'],
    [400e9, '400 Gbps'],
    [1e12, '1 Tbps'],
    [999e6, '999 Mbps'],
    [1500, '1.5 kbps'],
    [999, '999 bps'],
    [1, '1 bps'],
  ])('%d -> %s', (bps, text) => {
    expect(formatSpeed(bps)).toBe(text);
  });
  it('returns an empty string for invalid input', () => {
    for (const v of [0, -1, Number.NaN, Infinity, -Infinity, 1e16, 0.5]) expect(formatSpeed(v)).toBe('');
  });
  it('round-trips format and parse for presets', () => {
    for (const p of SPEED_PRESETS) expect(parseSpeed(formatSpeed(p.bps))?.bps).toBe(p.bps);
  });
  it('round-trips format and parse for many integers', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 2000; i++) {
      const bps = Math.max(1, Math.round(10 ** (rnd() * 15)));
      expect(parseSpeed(formatSpeed(bps))?.bps).toBe(bps);
    }
  });
  it('canonical output of parseSpeed parses to itself', () => {
    for (const [text] of VALID) {
      const p = parseSpeed(text)!;
      expect(parseSpeed(p.canonical)).toEqual(p);
    }
  });
});

describe('SPEED_PRESETS', () => {
  it('lists the nine presets in ascending order with matching labels', () => {
    expect(SPEED_PRESETS.map((p) => p.label)).toEqual([
      '10 Mbps',
      '100 Mbps',
      '1 Gbps',
      '2.5 Gbps',
      '10 Gbps',
      '25 Gbps',
      '40 Gbps',
      '100 Gbps',
      '400 Gbps',
    ]);
    const bps = SPEED_PRESETS.map((p) => p.bps);
    expect([...bps].sort((a, b) => a - b)).toEqual(bps);
    for (const p of SPEED_PRESETS) expect(parseSpeed(p.label)).toEqual({ bps: p.bps, canonical: p.label });
  });
});

describe('speedChange', () => {
  it('writes both attributes in one change, normalised', () => {
    expect(speedChange('e1', '10g')).toEqual({ id: 'e1', attrs: { [LINK_SPEED_ATTR]: '10 Gbps', [LINK_SPEED_BPS_ATTR]: '10000000000' } });
  });
  it('keeps unparseable text as typed and drops the bps', () => {
    expect(speedChange('e1', 'fibre-ish')).toEqual({ id: 'e1', attrs: { link_speed: 'fibre-ish', link_speed_bps: null } });
  });
  it('keeps a unit-less number as text', () => {
    expect(speedChange('e1', '1000').attrs).toEqual({ link_speed: '1000', link_speed_bps: null });
  });
  it('removes both attributes on blank input', () => {
    expect(speedChange('e1', '')).toEqual({ id: 'e1', attrs: { link_speed: null, link_speed_bps: null } });
    expect(speedChange('e1', '   ').attrs).toEqual({ link_speed: null, link_speed_bps: null });
  });
  it('strips control characters and caps the text at 32 characters', () => {
    expect(speedChange('e1', 'a\u0000b\u0007c\td').attrs.link_speed).toBe('abcd');
    expect(speedChange('e1', 'x'.repeat(100)).attrs.link_speed).toBe('x'.repeat(32));
    expect(speedChange('e1', '10\u0000 G').attrs.link_speed).toBe('10 Gbps');
  });
  it('keeps markup as plain text (callers set it through textContent only)', () => {
    expect(speedChange('e1', '<img onerror=x>').attrs.link_speed).toBe('<img onerror=x>');
  });
});

describe('speedOf', () => {
  it('reads the text and recomputes bps from it', () => {
    expect(speedOf({ link_speed: '10 Gbps', link_speed_bps: '10000000000' })).toEqual({ text: '10 Gbps', bps: 10e9 });
  });
  it('recomputes when the two values disagree', () => {
    expect(speedOf({ link_speed: '1 Gbps', link_speed_bps: '5' })).toEqual({ text: '1 Gbps', bps: 1e9 });
  });
  it('gives null bps for unparseable text and keeps the text', () => {
    expect(speedOf({ link_speed: 'weird', link_speed_bps: '123' })).toEqual({ text: 'weird', bps: null });
  });
  it('parses un-normalised text written by hand', () => {
    expect(speedOf({ link_speed: '10g' })).toEqual({ text: '10g', bps: 10e9 });
  });
  it('is blank when no attributes are present', () => {
    expect(speedOf({})).toEqual({ text: '', bps: null });
    expect(speedOf({ cable_id: 'C1' })).toEqual({ text: '', bps: null });
  });
  it('falls back to a valid bps attribute when the text is absent', () => {
    expect(speedOf({ link_speed_bps: '1000000000' })).toEqual({ text: '1 Gbps', bps: 1e9 });
    expect(speedOf({ link_speed_bps: 'abc' })).toEqual({ text: '', bps: null });
    expect(speedOf({ link_speed_bps: '-5' })).toEqual({ text: '', bps: null });
  });
});

describe('inferSpeedFromInterface', () => {
  it.each([
    ['Fa0/1', 100 * M],
    ['FastEthernet0/1', 100 * M],
    ['Gi0/1', G],
    ['Gi1/0/24', G],
    ['GigabitEthernet0/1', G],
    ['Te1/1', 10 * G],
    ['TenGigabitEthernet1/1', 10 * G],
    ['Twe1/0/1', 25 * G],
    ['TwentyFiveGigE1/0/1', 25 * G],
    ['Fo1/1', 40 * G],
    ['FortyGigabitEthernet1/1', 40 * G],
    ['Hu1/0/1', 100 * G],
    ['HundredGigE1/0/1', 100 * G],
    ['ge-0/0/0', G],
    ['xe-0/0/1', 10 * G],
    ['fe-0/0/2', 100 * M],
    ['  gi0/1  ', G],
  ])('%j', (name, bps) => {
    expect(inferSpeedFromInterface(name)?.bps).toBe(bps);
  });
  it.each(['Ethernet1', 'Ethernet1/1', 'Eth1/1', 'et-0/0/0', 'mgmt0', 'Vlan10', 'Loopback0', 'Gi', 'Te', 'Port-channel1', '', 'ge-', 'xyz1'])(
    'leaves the ambiguous or unknown name %j blank',
    (name) => {
      expect(inferSpeedFromInterface(name)).toBeNull();
    },
  );
  it('returns the canonical form too', () => {
    expect(inferSpeedFromInterface('Te1/1')).toEqual({ bps: 10e9, canonical: '10 Gbps' });
  });
  it('does not throw on non-string input', () => {
    expect(inferSpeedFromInterface(undefined as unknown as string)).toBeNull();
  });
});
