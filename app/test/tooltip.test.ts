import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Tooltip, TOOLTIP_DELAY_MS, splitTitle } from '../src/ui/Tooltip';
import { Button, IconButton } from '../src/ui/controls';
import { MenuButton } from '../src/ui/MenuButton';
import { Drawer } from '../src/ui/Drawer';

// React's act needs a development build: run with NODE_ENV=test (a shell that exports NODE_ENV=production breaks every act-based test).
(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function mount(el: ReactElement) {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => r.render(el));
  return host;
}
const fire = (el: Element, ev: Event) => act(async () => void el.dispatchEvent(ev));
const hover = (el: Element) => fire(el, new MouseEvent('mouseover', { bubbles: true }));
const tip = () => document.querySelector('[role=tooltip]');
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

const withTip = () =>
  createElement(Tooltip, { label: 'Undo', shortcut: 'Ctrl+Z', children: (d: string | undefined) => createElement('button', { 'aria-describedby': d }, 'x') });

describe('splitTitle', () => {
  it('takes a trailing key chord as the shortcut and leaves prose alone', () => {
    expect(splitTitle('Undo (Ctrl+Z)')).toEqual({ label: 'Undo', shortcut: 'Ctrl+Z' });
    expect(splitTitle('Select and move shapes (V)')).toEqual({ label: 'Select and move shapes', shortcut: 'V' });
    expect(splitTitle('Delete layer (it must be empty)')).toEqual({ label: 'Delete layer (it must be empty)' });
  });
});

describe('Tooltip', () => {
  it('appears only after the 400 ms hover delay, with label and shortcut, and is linked by aria-describedby', async () => {
    vi.useFakeTimers();
    const host = await mount(withTip());
    const btn = host.querySelector('button')!;
    expect(btn.getAttribute('aria-describedby')).toBeNull();
    await hover(btn);
    await wait(TOOLTIP_DELAY_MS - 1);
    expect(tip()).toBeNull();
    await wait(1);
    const t = tip()!;
    expect(t.textContent).toContain('Undo');
    expect(t.querySelector('kbd')?.textContent).toBe('Ctrl+Z');
    expect(btn.getAttribute('aria-describedby')).toBe(t.id);
  });

  it('cancels when the pointer leaves before the delay', async () => {
    vi.useFakeTimers();
    const host = await mount(withTip());
    const btn = host.querySelector('button')!;
    await hover(btn);
    await wait(200);
    await fire(btn, new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    await wait(1000);
    expect(tip()).toBeNull();
  });

  it('shows at once on keyboard focus and hides on blur', async () => {
    vi.useFakeTimers();
    const host = await mount(withTip());
    const btn = host.querySelector('button')!;
    await act(async () => btn.focus());
    expect(tip()).not.toBeNull();
    expect(btn.getAttribute('aria-describedby')).toBe(tip()!.id);
    await act(async () => btn.blur());
    expect(tip()).toBeNull();
    expect(btn.getAttribute('aria-describedby')).toBeNull();
  });

  it('Escape dismisses it, and does not also close a Drawer', async () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    await mount(createElement(Drawer, { id: 'd', side: 'left', open: true, onClose, className: 'x', children: withTip() }));
    const btn = document.querySelector('button')!;
    await act(async () => btn.focus());
    expect(tip()).not.toBeNull();
    await fire(btn, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(tip()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await fire(btn, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('primitives use the tooltip instead of native title', () => {
  it('Button with a title has no title attribute and shows label + shortcut on focus', async () => {
    const host = await mount(createElement(Button, { title: 'Undo (Ctrl+Z)' }, 'Undo'));
    const btn = host.querySelector('button')!;
    expect(btn.hasAttribute('title')).toBe(false);
    await act(async () => btn.focus());
    expect(tip()!.textContent).toContain('Undo');
    expect(tip()!.textContent).toContain('Ctrl+Z');
  });

  it('keeps a caller aria-describedby next to the tooltip id', async () => {
    const host = await mount(
      createElement('div', null, createElement('span', { id: 'why' }, 'why'), createElement(Button, { title: 'Go', 'aria-describedby': 'why' }, 'Go')),
    );
    const btn = host.querySelector('button')!;
    await act(async () => btn.focus());
    expect(btn.getAttribute('aria-describedby')).toBe(`why ${tip()!.id}`);
  });

  it('a loading Button is busy and ignores clicks but stays focusable', async () => {
    const onClick = vi.fn();
    const host = await mount(createElement(Button, { loading: true, onClick }, 'Save'));
    const btn = host.querySelector('button')!;
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.disabled).toBe(false);
    await fire(btn, new MouseEvent('click', { bubbles: true }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('IconButton renders a named icon as an aria-hidden svg and keeps its accessible name', async () => {
    const host = await mount(createElement(IconButton, { label: 'Undo', icon: 'undo' }));
    const btn = host.querySelector('button')!;
    expect(btn.getAttribute('aria-label')).toBe('Undo');
    expect(btn.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('MenuButton rows', () => {
  it('renders separators, shortcuts and checked items without breaking item navigation', async () => {
    const host = await mount(
      createElement(MenuButton, {
        label: 'View',
        onSelect: vi.fn(),
        children: 'View',
        items: [
          { value: 'grid', label: 'Grid', checked: true, shortcut: 'G' },
          { separator: true },
          { value: 'snap', label: 'Snap', checked: false },
        ],
      }),
    );
    await act(async () => void host.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const boxes = Array.from(document.querySelectorAll<HTMLElement>('[role=menuitemcheckbox]'));
    expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(document.querySelectorAll('[role=separator]').length).toBe(1);
    expect(document.querySelector('kbd')?.textContent).toBe('G');
    expect(document.activeElement).toBe(boxes[0]);
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(boxes[1]); // the separator is skipped
  });
});
