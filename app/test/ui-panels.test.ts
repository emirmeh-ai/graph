import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColorField, DEFAULT_SWATCHES, normalizeHex } from '../src/ui/ColorField';
import { NumberField, parseNumber } from '../src/ui/NumberField';
import { Section, useSectionState } from '../src/ui/Section';
import { SegmentedTabs } from '../src/ui/SegmentedTabs';
import { Tile } from '../src/ui/Tile';
import { IconPalette } from '../src/ui/IconPalette';
import { memoryPackStore } from '../src/icons/packs/store';
import type { EditorController } from '../src/state/editor';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/** The hand-installed jsdom globals have no localStorage (opaque about:blank origin), so tests bring a minimal one. */
class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  clear() {
    this.m.clear();
  }
}

let root: Root | undefined;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal('localStorage', new MemStorage());
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const render = (el: Parameters<Root['render']>[0]) => act(() => root!.render(el));
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const byLabel = (label: string) => host.querySelector(`[aria-label="${label}"]`) as HTMLElement;
const typeInto = (input: HTMLInputElement, value: string) =>
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
const blur = (el: HTMLElement) => act(() => void (el.focus(), el.blur()));
const key = (el: HTMLElement, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })));
async function until(predicate: () => boolean, what: string) {
  for (let i = 0; i < 100 && !predicate(); i++) await act(() => new Promise((r) => setTimeout(r, 5)));
  expect(predicate(), what).toBe(true);
}

function Demo({ storageKey = 'test.sections' }: { storageKey?: string }) {
  const s = useSectionState(storageKey, (id) => id === 'a');
  return createElement(
    'div',
    null,
    createElement(Section, { title: 'Alpha', open: s.isOpen('a'), onToggle: () => s.toggle('a'), children: createElement('p', null, 'alpha body') }),
    createElement(Section, { title: 'Beta', open: s.isOpen('b'), onToggle: () => s.toggle('b'), children: createElement('p', null, 'beta body') }),
  );
}

describe('Section and useSectionState', () => {
  it('starts from the fallback, toggles, and exposes aria-expanded', () => {
    render(createElement(Demo));
    const [a, b] = [...host.querySelectorAll('button')];
    expect(a.getAttribute('aria-expanded')).toBe('true');
    expect(b.getAttribute('aria-expanded')).toBe('false');
    expect(host.textContent).toContain('alpha body');
    expect(host.textContent).not.toContain('beta body');
    click(b);
    expect(host.textContent).toContain('beta body');
    click(a);
    expect(host.textContent).not.toContain('alpha body');
  });

  it('remembers open and closed state across remounts in localStorage', () => {
    render(createElement(Demo));
    click(host.querySelectorAll('button')[1]); // open Beta
    click(host.querySelectorAll('button')[0]); // close Alpha
    expect(JSON.parse(localStorage.getItem('test.sections')!)).toEqual({ a: false, b: true });
    act(() => root!.unmount());
    root = createRoot(host);
    render(createElement(Demo));
    expect(host.textContent).toContain('beta body');
    expect(host.textContent).not.toContain('alpha body');
  });

  it('survives localStorage that throws on read and write', () => {
    vi.spyOn(MemStorage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(MemStorage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    render(createElement(Demo));
    expect(host.textContent).toContain('alpha body'); // fallback applies
    click(host.querySelectorAll('button')[1]);
    expect(host.textContent).toContain('beta body'); // still toggles for the session
  });

  it('ignores corrupt stored values', () => {
    localStorage.setItem('test.sections', '{"a":"yes","b":[1]}');
    render(createElement(Demo));
    expect(host.textContent).toContain('alpha body');
    expect(host.textContent).not.toContain('beta body');
  });

  it('non-collapsible sections show the body and have no toggle button', () => {
    render(createElement(Section, { title: 'Found', open: false, collapsible: false, children: createElement('p', null, 'always') }));
    expect(host.textContent).toContain('always');
    expect(host.querySelector('button')).toBeNull();
  });
});

describe('SegmentedTabs', () => {
  function Tabs() {
    const [v, setV] = useState('design');
    return createElement(SegmentedTabs, {
      base: 't',
      label: 'Inspector',
      value: v,
      onChange: setV,
      tabs: [
        { id: 'design', label: 'Design' },
        { id: 'layers', label: 'Layers' },
        { id: 'schedule', label: 'Schedule' },
      ],
    });
  }
  it('uses roving tabindex and moves selection with arrow keys, Home and End', () => {
    render(createElement(Tabs));
    const tabs = () => [...host.querySelectorAll<HTMLElement>('[role=tab]')];
    expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    key(tabs()[0], 'ArrowRight');
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs()[1]);
    key(tabs()[1], 'End');
    expect(tabs()[2].getAttribute('aria-selected')).toBe('true');
    key(tabs()[2], 'ArrowRight'); // wraps
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    key(tabs()[0], 'ArrowLeft'); // wraps back
    expect(tabs()[2].getAttribute('aria-selected')).toBe('true');
    key(tabs()[2], 'Home');
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('selected tab carries an outline, not only a fill', () => {
    render(createElement(Tabs));
    const selected = host.querySelector('[role=tab][aria-selected=true]')!;
    expect(selected.className).toContain('ring-accent-text');
    expect(selected.className).toContain('text-accent-text');
  });
});

describe('Tile', () => {
  it('selected adds fill, text color and outline, and is aria-current; name carries the action', () => {
    const onClick = vi.fn();
    render(createElement(Tile, { label: 'Router', action: 'Add router', selected: true, onClick, children: createElement('span', null, 'x') }));
    const b = host.querySelector('button')!;
    expect(b.className).toContain('bg-accent-soft');
    expect(b.className).toContain('text-accent-text');
    expect(b.className).toContain('ring-accent-text');
    expect(b.getAttribute('aria-current')).toBe('true');
    expect(b.getAttribute('aria-label')).toBe('Add router');
    click(b);
    expect(onClick).toHaveBeenCalledOnce();
  });
  it('unselected has no aria-current', () => {
    render(createElement(Tile, { label: 'Router', onClick: () => {}, children: createElement('span', null, 'x') }));
    expect(host.querySelector('button')!.hasAttribute('aria-current')).toBe(false);
  });
});

describe('ColorField', () => {
  it('normalizes hex', () => {
    expect(normalizeHex('abc')).toBe('#aabbcc');
    expect(normalizeHex(' #AABBCC ')).toBe('#aabbcc');
    expect(normalizeHex('#abcd')).toBeNull();
    expect(normalizeHex('red')).toBeNull();
  });
  it('commits a valid hex on blur, once', () => {
    const onCommit = vi.fn();
    render(createElement(ColorField, { label: 'Fill', value: '#ffffff', onCommit }));
    const input = host.querySelector<HTMLInputElement>('input[type=text], input:not([type])')!;
    typeInto(input, '0f0');
    blur(input);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('#00ff00');
  });
  it('flags invalid text and reverts it without committing', () => {
    const onCommit = vi.fn();
    render(createElement(ColorField, { label: 'Fill', value: '#ffffff', onCommit }));
    const input = host.querySelector<HTMLInputElement>('input:not([type=color])')!;
    typeInto(input, 'nope');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('#ffffff');
  });
  it('Escape cancels and Enter commits', () => {
    const onCommit = vi.fn();
    render(createElement(ColorField, { label: 'Fill', value: '#ffffff', onCommit }));
    const input = host.querySelector<HTMLInputElement>('input:not([type=color])')!;
    typeInto(input, '000');
    input.focus();
    key(input, 'Escape');
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('#ffffff');
    typeInto(input, '000');
    input.focus();
    key(input, 'Enter');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('#000000');
  });
  it('swatches commit at once and mark the current one pressed', () => {
    const onCommit = vi.fn();
    render(createElement(ColorField, { label: 'Fill', value: DEFAULT_SWATCHES[0], onCommit, swatches: DEFAULT_SWATCHES }));
    expect(byLabel(DEFAULT_SWATCHES[0]).getAttribute('aria-pressed')).toBe('true');
    click(byLabel(DEFAULT_SWATCHES[4]));
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(DEFAULT_SWATCHES[4]);
  });
  it('has an inline swatch picker and a mono hex input', () => {
    render(createElement(ColorField, { label: 'Fill', value: '#ffffff', onCommit: () => {} }));
    expect(byLabel('Fill picker').getAttribute('type')).toBe('color');
    expect(host.querySelector('input:not([type=color])')!.className).toContain('font-mono');
  });
});

describe('field drafts follow the value while not focused', () => {
  function Holder({ kind, value }: { kind: 'number' | 'color'; value: number | string }) {
    return kind === 'number'
      ? createElement(NumberField, { label: 'Width', value: value as number, onCommit: () => {} })
      : createElement(ColorField, { label: 'Fill', value: value as string, onCommit: () => {} });
  }
  const input = (kind: 'number' | 'color') => host.querySelector<HTMLInputElement>(kind === 'number' ? 'input[inputmode]' : 'input:not([type=color])')!;

  it.each([
    ['number', 100, 150, '150'],
    ['color', '#ffffff', '#000000', '#000000'],
  ] as const)('%s: an outside change updates the shown text', (kind, from, to, shown) => {
    render(createElement(Holder, { kind, value: from }));
    expect(input(kind).value).toBe(String(from));
    render(createElement(Holder, { kind, value: to }));
    expect(input(kind).value).toBe(shown);
  });

  it.each([
    ['number', 100, 150],
    ['color', '#ffffff', '#000000'],
  ] as const)('%s: an outside change does not overwrite what is being typed', (kind, from, to) => {
    render(createElement(Holder, { kind, value: from }));
    const el = input(kind);
    act(() => el.focus());
    typeInto(el, kind === 'number' ? '12' : '#12');
    render(createElement(Holder, { kind, value: to }));
    expect(input(kind).value).toBe(kind === 'number' ? '12' : '#12');
  });
});

describe('NumberField', () => {
  it('parses plain decimals only', () => {
    expect(parseNumber('12')).toBe(12);
    expect(parseNumber(' -3.5 ')).toBe(-3.5);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('1e3')).toBeNull();
    expect(parseNumber('12px')).toBeNull();
  });
  it('commits on blur, clamps, and is mono', () => {
    const onCommit = vi.fn();
    render(createElement(NumberField, { label: 'Width', value: 100, min: 10, max: 500, unit: 'px', onCommit }));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.className).toContain('font-mono');
    typeInto(input, '900');
    blur(input);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(500);
  });
  it('does not commit an unchanged, invalid or cancelled value', () => {
    const onCommit = vi.fn();
    render(createElement(NumberField, { label: 'Width', value: 100, onCommit }));
    const input = host.querySelector<HTMLInputElement>('input')!;
    blur(input);
    typeInto(input, 'abc');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    blur(input);
    expect(input.value).toBe('100');
    typeInto(input, '7');
    input.focus();
    key(input, 'Escape');
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('100');
  });
});

describe('IconPalette content', () => {
  const controller = () => ({ addIcon: vi.fn() }) as unknown as EditorController;

  it('hideHeader shows the content at once with no Icons toggle', async () => {
    render(createElement(IconPalette, { controller: controller(), packs: memoryPackStore(), hideHeader: true }));
    expect(byLabel('Search icons')).toBeTruthy();
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === 'Icons')).toBe(false);
    await until(() => host.querySelectorAll('section h3 button').length > 1, 'category sections load');
  });

  it('first category starts open, others closed, and a toggle persists', async () => {
    render(createElement(IconPalette, { controller: controller(), packs: memoryPackStore(), hideHeader: true }));
    await until(() => host.querySelectorAll('h3 button[aria-expanded]').length > 1, 'sections');
    const heads = () => [...host.querySelectorAll<HTMLElement>('h3 button[aria-expanded]')].filter((b) => b.textContent !== 'Icon packs');
    expect(heads()[0].getAttribute('aria-expanded')).toBe('true');
    expect(heads()[1].getAttribute('aria-expanded')).toBe('false');
    click(heads()[1]);
    expect(heads()[1].getAttribute('aria-expanded')).toBe('true');
    expect(Object.values(JSON.parse(localStorage.getItem('graph.palette.sections')!))).toContain(true);
  });

  it('search filters across sections, expands them, and the clear button resets it', async () => {
    render(createElement(IconPalette, { controller: controller(), packs: memoryPackStore(), hideHeader: true }));
    await until(() => host.querySelectorAll('h3 button[aria-expanded]').length > 1, 'sections');
    expect(byLabel('Clear search')).toBeNull();
    typeInto(byLabel('Search icons') as HTMLInputElement, 'router');
    await until(() => !!byLabel('Clear search'), 'clear button appears');
    expect(byLabel('Add router')).toBeTruthy();
    expect(byLabel('Add server')).toBeNull();
    click(byLabel('Clear search'));
    expect((byLabel('Search icons') as HTMLInputElement).value).toBe('');
    expect(byLabel('Clear search')).toBeNull();
  });

  it('says what to do when nothing matches', async () => {
    render(createElement(IconPalette, { controller: controller(), packs: memoryPackStore(), hideHeader: true }));
    await until(() => host.querySelectorAll('h3 button[aria-expanded]').length > 1, 'sections');
    typeInto(byLabel('Search icons') as HTMLInputElement, 'zzzzqqq');
    await until(() => /No icons match/.test(host.textContent!), 'empty message');
    expect(host.textContent).toMatch(/clear the search/);
  });

  it('clicking a tile adds the icon and marks that tile as the selected one', async () => {
    const c = controller();
    render(createElement(IconPalette, { controller: c, packs: memoryPackStore(), hideHeader: true }));
    await until(() => host.querySelectorAll('h3 button[aria-expanded]').length > 1, 'sections');
    typeInto(byLabel('Search icons') as HTMLInputElement, 'router');
    await until(() => !!byLabel('Add router'), 'router tile');
    click(byLabel('Add router'));
    expect(c.addIcon).toHaveBeenCalledOnce();
    expect(byLabel('Add router').getAttribute('aria-current')).toBe('true');
  });
});
