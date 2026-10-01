import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MenuButton } from '../src/ui/MenuButton';
import { Drawer } from '../src/ui/Drawer';
import { NoticeBanner } from '../src/ui/Toolbar';
import { ImportTextDialog } from '../src/ui/ImportTextDialog';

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
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })));
const click = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const items = () => Array.from(document.querySelectorAll<HTMLElement>('[role=menuitem]'));

describe('MenuButton', () => {
  const menu = (onSelect = vi.fn(), extra: Record<string, unknown> = {}) =>
    createElement(
      MenuButton,
      {
        label: 'Align',
        onSelect,
        items: [
          { value: 'left', label: 'Left' },
          { value: 'centre', label: 'Centre' },
          { value: 'right', label: 'Right' },
        ],
        children: 'Align',
        ...extra,
      },
    );

  it('exposes haspopup/expanded and opens a menu with focus on the first item', async () => {
    const host = await mount(menu());
    const btn = host.querySelector('button')!;
    expect(btn.getAttribute('aria-haspopup')).toBe('menu');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    btn.focus();
    await click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[role=menu]')).not.toBeNull();
    expect(document.activeElement).toBe(items()[0]);
  });

  it('moves with arrows (wrapping), Home/End and typeahead', async () => {
    const host = await mount(menu());
    await click(host.querySelector('button')!);
    await key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(items()[1]);
    await key(document.activeElement!, 'ArrowUp');
    await key(document.activeElement!, 'ArrowUp');
    expect(document.activeElement).toBe(items()[2]); // wrapped
    await key(document.activeElement!, 'Home');
    expect(document.activeElement).toBe(items()[0]);
    await key(document.activeElement!, 'End');
    expect(document.activeElement).toBe(items()[2]);
    await key(document.activeElement!, 'c');
    expect(document.activeElement).toBe(items()[1]);
  });

  it('opens on ArrowUp from the button and focuses the last item', async () => {
    const host = await mount(menu());
    const btn = host.querySelector('button')!;
    btn.focus();
    await key(btn, 'ArrowUp');
    expect(document.activeElement).toBe(items()[2]);
  });

  it('Escape closes the menu and returns focus to the button', async () => {
    const host = await mount(menu());
    const btn = host.querySelector('button')!;
    btn.focus();
    await click(btn);
    await key(document.activeElement!, 'Escape');
    expect(document.querySelector('[role=menu]')).toBeNull();
    expect(document.activeElement).toBe(btn);
  });

  it('picking an item reports its value, closes, and focuses the button first', async () => {
    const onSelect = vi.fn(() => expect(document.activeElement?.getAttribute('aria-haspopup')).toBe('menu'));
    const host = await mount(menu(onSelect));
    await click(host.querySelector('button')!);
    await click(items()[1]!);
    expect(onSelect).toHaveBeenCalledWith('centre');
    expect(document.querySelector('[role=menu]')).toBeNull();
  });

  it('a mousedown outside closes it', async () => {
    const host = await mount(menu());
    await click(host.querySelector('button')!);
    await act(async () => void document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(document.querySelector('[role=menu]')).toBeNull();
  });

  it('a disabled menu button explains why to assistive tech', async () => {
    const host = await mount(menu(vi.fn(), { disabled: true, disabledReason: 'Select two or more shapes.' }));
    const btn = host.querySelector('button')!;
    expect(btn.disabled).toBe(true);
    const reason = document.getElementById(btn.getAttribute('aria-describedby')!);
    expect(reason?.textContent).toBe('Select two or more shapes.');
  });
});

describe('Drawer', () => {
  const drawer = (open: boolean, onClose = vi.fn()) =>
    createElement(
      'div',
      null,
      createElement('button', { id: 'toggle' }, 'toggle'),
      createElement(Drawer, { id: 'panel-left', side: 'left', open, onClose, className: 'x', children: createElement('input', { id: 'inner' }) }),
    );

  it('closes on Escape while open, not while closed', async () => {
    const onClose = vi.fn();
    await mount(drawer(false, onClose));
    await key(document.body, 'Escape');
    expect(onClose).not.toHaveBeenCalled();
    const r = root!;
    await act(async () => r.render(drawer(true, onClose)));
    await key(document.body, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when Escape belongs to a field inside it', async () => {
    const onClose = vi.fn();
    await mount(drawer(true, onClose));
    await key(document.getElementById('inner')!, 'Escape');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on a scrim mousedown', async () => {
    const onClose = vi.fn();
    await mount(drawer(true, onClose));
    await act(async () => void document.querySelector('[data-testid=panel-left-scrim]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('moves focus in on open and back to the toggle on close', async () => {
    await mount(drawer(false));
    const toggle = document.getElementById('toggle')!;
    toggle.focus();
    const r = root!;
    await act(async () => r.render(drawer(true)));
    expect(document.activeElement).toBe(document.getElementById('inner'));
    await act(async () => r.render(drawer(false)));
    expect(document.activeElement).toBe(toggle);
  });
});

describe('NoticeBanner auto-dismiss', () => {
  const info = { kind: 'info' as const, text: 'Aligned left.' };

  it('dismisses an info notice after the delay', async () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    await mount(createElement(NoticeBanner, { notice: info, onDismiss, durationMs: 1000 }));
    await act(async () => void vi.advanceTimersByTime(1001));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('pauses while hovered and restarts in full afterwards', async () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const host = await mount(createElement(NoticeBanner, { notice: info, onDismiss, durationMs: 1000 }));
    const banner = host.firstElementChild!;
    await act(async () => void banner.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(onDismiss).not.toHaveBeenCalled();
    await act(async () => void banner.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
    await act(async () => void vi.advanceTimersByTime(900));
    expect(onDismiss).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(200));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('pauses while focus is inside', async () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const host = await mount(createElement(NoticeBanner, { notice: info, onDismiss, durationMs: 1000 }));
    const close = host.querySelector('button')!;
    await act(async () => close.focus());
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('never auto-dismisses an error', async () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    await mount(createElement(NoticeBanner, { notice: { kind: 'error', text: 'x' }, onDismiss, durationMs: 1000 }));
    await act(async () => void vi.advanceTimersByTime(10000));
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

describe('ImportTextDialog discard guard', () => {
  const setup = async (onImport: () => string | Promise<string> | void = vi.fn(), onClose = vi.fn()) => {
    const host = await mount(createElement(ImportTextDialog, { kind: 'mermaid', onImport, onClose }));
    const area = host.querySelector('textarea')!;
    return { host, area, onClose, onImport };
  };
  const type = (area: HTMLTextAreaElement, v: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, v);
      area.dispatchEvent(new window.Event('input', { bubbles: true }));
    });

  it('ignores a backdrop click when text was pasted', async () => {
    const { host, area, onClose } = await setup();
    await type(area, 'graph LR\n A-->B');
    await act(async () => void host.firstElementChild!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks before Escape discards pasted text', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const { area, onClose } = await setup();
    await type(area, 'graph LR\n A-->B');
    await key(area, 'Escape');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await key(area, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape on an empty dialog closes without asking', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { area, onClose } = await setup();
    await key(area, 'Escape');
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a character counter against the limit', async () => {
    const { host, area } = await setup();
    await type(area, 'abc');
    expect(host.textContent).toContain('3 / 1,000,000 characters');
  });

  it('shows an import error inside the dialog and keeps the text', async () => {
    const { host, area } = await setup(vi.fn().mockResolvedValue('Could not import: bad input'));
    await type(area, 'nonsense');
    await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Import')!);
    expect(host.querySelector('[role=alert]')?.textContent).toBe('Could not import: bad input');
    expect(area.value).toBe('nonsense');
  });
});
