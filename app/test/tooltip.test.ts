import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Tooltip, TOOLTIP_DELAY_MS, TOOLTIP_GRACE_MS, splitTitle } from '../src/ui/Tooltip';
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
const ptr = (type: string, pointerType = 'mouse', init: EventInit & { relatedTarget?: EventTarget | null } = {}) => {
  const e = new MouseEvent(type, { bubbles: true, ...init });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  return e;
};
const hover = (el: Element, pointerType = 'mouse') => fire(el, ptr('pointerover', pointerType));
const unhover = (el: Element, to: Element | null = document.body) => fire(el, ptr('pointerout', 'mouse', { relatedTarget: to }));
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
    await unhover(btn);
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

  it('is hoverable: the chip takes pointer events and survives a trip onto it within the grace period', async () => {
    vi.useFakeTimers();
    const host = await mount(withTip());
    const btn = host.querySelector('button')!;
    await hover(btn);
    await wait(TOOLTIP_DELAY_MS);
    const t = tip()!;
    expect(t.className).not.toContain('pointer-events-none');
    await unhover(btn, null);
    await wait(TOOLTIP_GRACE_MS - 10);
    expect(tip()).not.toBeNull();
    await fire(t, ptr('pointerover', 'mouse')); // pointer arrives on the chip
    await wait(1000);
    expect(tip()).not.toBeNull();
    await unhover(t, document.body);
    await wait(TOOLTIP_GRACE_MS);
    expect(tip()).toBeNull();
  });

  it('hides after the grace period when the pointer just leaves', async () => {
    vi.useFakeTimers();
    const host = await mount(withTip());
    const btn = host.querySelector('button')!;
    await hover(btn);
    await wait(TOOLTIP_DELAY_MS);
    await unhover(btn);
    await wait(TOOLTIP_GRACE_MS);
    expect(tip()).toBeNull();
  });

  it('ignores a touch pointer and the focus a touch tap causes', async () => {
    vi.useFakeTimers();
    const host = await mount(withTip());
    const btn = host.querySelector('button')!;
    await hover(btn, 'touch');
    await wait(TOOLTIP_DELAY_MS * 2);
    expect(tip()).toBeNull();
    await fire(btn, ptr('pointerdown', 'touch'));
    await act(async () => btn.focus());
    expect(tip()).toBeNull();
  });

  it('keyboard focus after a finished mouse press shows it again', async () => {
    vi.useFakeTimers();
    const host = await mount(withTip());
    const btn = host.querySelector('button')!;
    await fire(btn, ptr('pointerdown'));
    await fire(btn, new MouseEvent('mouseup', { bubbles: true }));
    await act(async () => btn.focus());
    expect(tip()).not.toBeNull();
  });

  it('hides on scroll and follows a changed label', async () => {
    vi.useFakeTimers();
    const mk = (label: string) => createElement(Tooltip, { label, children: (d: string | undefined) => createElement('button', { 'aria-describedby': d }, 'x') });
    const host = await mount(mk('One'));
    const btn = host.querySelector('button')!;
    await act(async () => btn.focus());
    const r = root!;
    await act(async () => r.render(mk('Two')));
    expect(tip()!.textContent).toBe('Two');
    await fire(document.body, new window.Event('scroll'));
    expect(tip()).toBeNull();
  });

  it('Escape dismisses it, and does not also close a Drawer', async () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    await mount(createElement(Drawer, { id: 'd', side: 'left', label: 'D', open: true, onClose, className: 'x', children: withTip() }));
    const btn = document.querySelector<HTMLElement>('button:not([data-drawer-close])')!; // the drawer's own Close button comes first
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

  it('toggling the title does not remount the button', async () => {
    const host = await mount(createElement(Button, {}, 'Go'));
    const before = host.querySelector('button')!;
    const r = root!;
    await act(async () => r.render(createElement(Button, { title: 'Go now' }, 'Go')));
    expect(host.querySelector('button')).toBe(before);
    await act(async () => r.render(createElement(Button, {}, 'Go')));
    expect(host.querySelector('button')).toBe(before);
  });

  it('skips the description link when the tooltip only repeats the name, keeps it when there is a shortcut', async () => {
    const host = await mount(createElement(IconButton, { label: 'Undo', icon: 'undo' }));
    const btn = host.querySelector('button')!;
    await act(async () => btn.focus());
    expect(tip()).not.toBeNull();
    expect(btn.getAttribute('aria-describedby')).toBeNull();
    await act(async () => btn.blur());
    const r = root!;
    await act(async () => r.render(createElement(IconButton, { label: 'Undo', icon: 'undo', shortcut: 'Ctrl+Z' })));
    const b2 = host.querySelector('button')!;
    expect(b2.getAttribute('aria-keyshortcuts')).toBe('Control+Z');
    await act(async () => b2.focus());
    expect(b2.getAttribute('aria-describedby')).toBe(tip()!.id);
  });

  it('wrapperClassName lands on the wrapper; disabledReason is read through aria-describedby', async () => {
    const host = await mount(createElement(Button, { disabled: true, disabledReason: 'Nothing selected.', wrapperClassName: 'w-full' }, 'Go'));
    const btn = host.querySelector('button')!;
    expect(btn.parentElement!.className).toContain('w-full');
    expect(document.getElementById(btn.getAttribute('aria-describedby')!)?.textContent).toBe('Nothing selected.');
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

describe('MenuButton tooltip and placement', () => {
  const menu = () =>
    createElement(MenuButton, { label: 'Align', onSelect: vi.fn(), title: 'Align shapes', children: 'Align', items: [{ value: 'left', label: 'Left', shortcut: 'Ctrl+L' }, { value: 'right', label: 'Right' }] });
  const open = (host: Element) => act(async () => void host.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));

  it('a pick returns focus to the trigger without bringing its tooltip back', async () => {
    const host = await mount(menu());
    const btn = host.querySelector('button')!;
    await open(host);
    await act(async () => void document.querySelector<HTMLElement>('[role=menuitem]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(document.activeElement).toBe(btn);
    expect(tip()).toBeNull();
  });

  it('puts the shortcut on the item as aria-keyshortcuts and hides the kbd from assistive tech', async () => {
    const host = await mount(menu());
    await open(host);
    expect(document.querySelector('[role=menuitem]')!.getAttribute('aria-keyshortcuts')).toBe('Control+L');
    expect(document.querySelector('kbd')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('closes on resize', async () => {
    const host = await mount(menu());
    await open(host);
    await act(async () => void window.dispatchEvent(new window.Event('resize')));
    expect(document.querySelector('[role=menu]')).toBeNull();
  });

  it('flips above the button when there is no room below and clamps to the right edge', async () => {
    const rect = (l: number, t: number, w: number, h: number) => ({ left: l, top: t, width: w, height: h, right: l + w, bottom: t + h, x: l, y: t, toJSON() {} }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => rect(1000, 740, 60, 24));
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(180);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100);
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1024 });
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 768 });
    try {
      const host = await mount(menu());
      await open(host);
      const m = document.querySelector<HTMLElement>('[role=menu]')!;
      expect(m.style.top).toBe('638px'); // 740 - 2 - 100
      expect(m.style.left).toBe('840px'); // 1024 - 180 - 4
    } finally {
      delete (document.documentElement as unknown as Record<string, unknown>).clientWidth;
      delete (document.documentElement as unknown as Record<string, unknown>).clientHeight;
    }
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

describe('Tooltip placement and replacement', () => {
  it('a new tooltip replaces a stale one immediately, without waiting for the grace timer', async () => {
    vi.useFakeTimers();
    const host = await mount(
      createElement('div', null, createElement(Tooltip, { label: 'First', children: (d: string | undefined) => createElement('button', { id: 'a', 'aria-describedby': d }, 'a') }), createElement(Tooltip, { label: 'Second', children: (d: string | undefined) => createElement('button', { id: 'b', 'aria-describedby': d }, 'b') })),
    );
    const a = host.querySelector('#a')!;
    const b = host.querySelector('#b')!;
    await hover(a);
    await wait(TOOLTIP_DELAY_MS);
    await unhover(a, b); // grace timer running for "First"
    await hover(b);
    await wait(TOOLTIP_DELAY_MS);
    const tips = document.querySelectorAll('[role=tooltip]');
    expect(tips).toHaveLength(1);
    expect(tips[0]!.textContent).toBe('Second');
  });

  it('side="right" places the chip to the right of the control', async () => {
    vi.useFakeTimers();
    const host = await mount(createElement(Tooltip, { label: 'Icons', side: 'right', children: (d: string | undefined) => createElement('button', { 'aria-describedby': d }, 'x') }));
    const span = host.firstElementChild as HTMLElement;
    span.getBoundingClientRect = () => ({ left: 10, right: 46, top: 100, bottom: 136, width: 36, height: 36, x: 10, y: 100, toJSON() {} }) as DOMRect;
    await hover(host.querySelector('button')!);
    await wait(TOOLTIP_DELAY_MS);
    const t = tip() as HTMLElement;
    expect(t.style.left).toBe('54px');
  });

  it('a panel toggle with aria-expanded still shows its tooltip; a menu trigger does not while open', async () => {
    vi.useFakeTimers();
    const host = await mount(
      createElement('div', null, createElement(IconButton, { label: 'Panel', icon: 'panel-left', 'aria-expanded': true, id: 'p' }), createElement(IconButton, { label: 'Menu', icon: 'panel-left', 'aria-expanded': true, 'aria-haspopup': 'menu', id: 'm' })),
    );
    await hover(host.querySelector('#p')!);
    await wait(TOOLTIP_DELAY_MS);
    expect(tip()?.textContent).toBe('Panel');
    await unhover(host.querySelector('#p')!);
    await wait(TOOLTIP_GRACE_MS);
    await hover(host.querySelector('#m')!);
    await wait(TOOLTIP_DELAY_MS);
    expect(tip()).toBeNull();
  });
});
