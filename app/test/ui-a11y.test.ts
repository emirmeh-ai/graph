import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MenuButton } from '../src/ui/MenuButton';
import { Drawer } from '../src/ui/Drawer';
import { NoticeToast } from '../src/ui/Toast';
import { ImportTextDialog } from '../src/ui/ImportTextDialog';
import { Combobox } from '../src/ui/controls';
import { SpeedField } from '../src/ui/SpeedField';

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

  it('Tab closes the menu, returns focus to the trigger and does not cancel the default Tab', async () => {
    const host = await mount(menu());
    const btn = host.querySelector('button')!;
    await click(btn);
    const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    await act(async () => void document.activeElement!.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(false);
    expect(document.querySelector('[role=menu]')).toBeNull();
    expect(document.activeElement).toBe(btn);
  });

  it('a click outside refocuses the trigger only if focus was inside the menu', async () => {
    const host = await mount(createElement('div', null, menu(), createElement('input', { id: 'other' })));
    const btn = host.querySelector('button')!;
    await click(btn);
    await act(async () => void document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(document.activeElement).toBe(btn); // focus was on a menu item
    await click(btn);
    document.getElementById('other')!.focus(); // focus moved elsewhere while open
    await act(async () => void document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(document.activeElement).toBe(document.getElementById('other'));
  });

  describe('disabled items', () => {
    const withDisabled = (onSelect = vi.fn()) =>
      menu(onSelect, {
        items: [
          { value: 'a', label: 'Alpha', disabled: true },
          { value: 'b', label: 'Beta' },
          { value: 'c', label: 'Gamma', disabled: true },
          { value: 'd', label: 'Delta' },
          { value: 'e', label: 'Epsilon', disabled: true },
        ],
      });

    it('opening lands on the first enabled item, ArrowUp from the button on the last enabled one', async () => {
      const host = await mount(withDisabled());
      const btn = host.querySelector('button')!;
      btn.focus();
      await click(btn);
      expect(document.activeElement).toBe(items()[1]); // Beta, not the disabled Alpha
      await key(document.activeElement!, 'Escape');
      await key(btn, 'ArrowUp');
      expect(document.activeElement).toBe(items()[3]); // Delta, not the disabled Epsilon
    });

    it('arrow keys stop on disabled items (they stay in the roving set) and Enter on one does nothing', async () => {
      const onSelect = vi.fn();
      const host = await mount(withDisabled(onSelect));
      await click(host.querySelector('button')!);
      await key(document.activeElement!, 'ArrowDown');
      expect(document.activeElement).toBe(items()[2]); // Gamma, disabled but focusable
      expect(items()[2].getAttribute('aria-disabled')).toBe('true');
      await click(items()[2]); // what Enter/Space do on a button
      expect(onSelect).not.toHaveBeenCalled();
      expect(document.querySelector('[role=menu]')).not.toBeNull(); // still open
      await key(document.activeElement!, 'Home');
      expect(document.activeElement).toBe(items()[0]); // Alpha, disabled
    });

    it('dims only the content of a disabled item, so the focus ring keeps full strength', async () => {
      const host = await mount(withDisabled());
      await click(host.querySelector('button')!);
      const row = items()[0];
      expect(row.className).not.toMatch(/(^|\s)(aria-disabled:)?opacity-/);
      expect(row.className).toContain('focus:bg-accent-soft');
      for (const part of Array.from(row.children)) expect(part.className).toContain('group-aria-disabled:opacity-40');
    });

    it('never grows wider than the viewport', async () => {
      await mount(menu());
      await click(document.querySelector('button')!);
      expect(document.querySelector('[role=menu]')!.className).toContain('max-w-[calc(100vw-8px)]');
    });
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
  // jsdom has no layout: every element reports a box, except those inside a hidden attribute.
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
      return (this.closest('[hidden]') ? [] : [{}]) as unknown as DOMRectList;
    });
  });
  const drawer = (open: boolean, onClose = vi.fn()) =>
    createElement(
      'div',
      null,
      createElement('button', { id: 'toggle' }, 'toggle'),
      createElement(Drawer, { id: 'panel-left', side: 'left', label: 'Shapes', open, onClose, className: 'x', children: createElement('input', { id: 'inner' }) }),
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

  it('closes on a scrim click, not on mousedown', async () => {
    const onClose = vi.fn();
    await mount(drawer(true, onClose));
    const scrim = document.querySelector('[data-testid=panel-left-scrim]')!;
    await act(async () => void scrim.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(onClose).not.toHaveBeenCalled();
    await click(scrim);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is a labelled modal dialog while open below md, a labelled complementary region when closed, and still closes on Escape', async () => {
    const onClose = vi.fn();
    await mount(drawer(false, onClose));
    expect(document.getElementById('panel-left')!.getAttribute('role')).toBe('complementary'); // a landmark, not a dialog, while closed
    expect(document.getElementById('panel-left')!.getAttribute('aria-modal')).toBeNull();
    expect(document.getElementById('panel-left')!.querySelector('[data-drawer-close]')).toBeNull();
    const r = root!;
    await act(async () => r.render(drawer(true, onClose)));
    const panel = document.getElementById('panel-left')!;
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(panel.getAttribute('aria-label')).toBe('Shapes');
    await key(panel, 'Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has a visible Close button (44px) while it is a modal, and Close calls onClose', async () => {
    const onClose = vi.fn();
    await mount(drawer(true, onClose));
    const close = document.querySelector<HTMLElement>('#panel-left [data-drawer-close]')!;
    expect(close.textContent).toContain('Close');
    expect(close.className).toContain('min-h-11');
    expect(close.getAttribute('aria-label')).toBeNull(); // the visible word is the name; the panel name is appended as hidden text
    expect(close.textContent).toBe('Close Shapes');
    await click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is not a dialog from md up (a complementary landmark, no Close button)', async () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) });
    try {
      await mount(drawer(true));
      expect(document.getElementById('panel-left')!.getAttribute('role')).toBe('complementary');
      expect(document.getElementById('panel-left')!.getAttribute('aria-label')).toBe('Shapes');
      expect(document.querySelector('#panel-left [data-drawer-close]')).toBeNull();
    } finally {
      delete (window as unknown as Record<string, unknown>).matchMedia;
    }
  });

  describe('Tab trap', () => {
    const multi = (onClose = vi.fn()) =>
      createElement(
        'div',
        null,
        createElement('button', { id: 'outside' }, 'outside'),
        createElement(Drawer, {
          id: 'panel-left',
          side: 'left',
          label: 'Shapes',
          open: true,
          onClose,
          className: 'x',
          children: [
            createElement('input', { key: 'h', type: 'hidden' }),
            createElement('button', { key: 'a', id: 'a' }, 'a'),
            createElement('button', { key: 'n', id: 'neg', tabIndex: -1 }, 'neg'),
            createElement('button', { key: 'z', id: 'z' }, 'z'),
            createElement('button', { key: 'hid', id: 'hid', hidden: true }, 'hid'),
          ],
        }),
      );
    const tab = async (shiftKey = false) => {
      const ev = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
      await act(async () => void document.activeElement!.dispatchEvent(ev));
      return ev;
    };

    it('wraps over hidden, tabindex -1 and hidden-input elements', async () => {
      await mount(multi());
      expect(document.activeElement!.id).toBe('a'); // initial focus goes into the content, not onto Close
      document.getElementById('z')!.focus();
      expect((await tab()).defaultPrevented).toBe(true);
      expect(document.activeElement!.hasAttribute('data-drawer-close')).toBe(true); // Close is first in the Tab order
      expect((await tab(true)).defaultPrevented).toBe(true);
      expect(document.activeElement!.id).toBe('z'); // hidden, tabindex -1 and hidden-input elements are skipped
    });

    it('pulls focus back in when it has strayed outside the panel', async () => {
      await mount(multi());
      document.getElementById('outside')!.focus();
      expect((await tab()).defaultPrevented).toBe(true);
      expect(document.activeElement!.hasAttribute('data-drawer-close')).toBe(true);
      document.getElementById('outside')!.focus();
      await tab(true);
      expect(document.activeElement!.id).toBe('z');
    });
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

describe('NoticeToast auto-dismiss', () => {
  const info = { kind: 'info' as const, text: 'Aligned left.' };

  it('dismisses an info notice after the delay', async () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    await mount(createElement(NoticeToast, { notice: info, onDismiss, durationMs: 1000 }));
    await act(async () => void vi.advanceTimersByTime(1001));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('pauses while hovered and restarts in full afterwards', async () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const host = await mount(createElement(NoticeToast, { notice: info, onDismiss, durationMs: 1000 }));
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
    const host = await mount(createElement(NoticeToast, { notice: info, onDismiss, durationMs: 1000 }));
    const close = host.querySelector('button')!;
    await act(async () => close.focus());
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('never auto-dismisses an error', async () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    await mount(createElement(NoticeToast, { notice: { kind: 'error', text: 'x' }, onDismiss, durationMs: 1000 }));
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

  it('an Escape already consumed by something inside does not trigger the discard guard', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { area, onClose } = await setup();
    area.addEventListener('keydown', (e) => e.preventDefault(), true);
    await key(area, 'Escape');
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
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

describe('Combobox (editable, list autocomplete)', () => {
  const OPTS = [{ value: 'Alpha' }, { value: 'Beta' }, { value: 'Gamma' }];
  const setup = async (extra: Record<string, unknown> = {}, value = 'Beta') => {
    const onCommit = vi.fn();
    const onOpenChange = vi.fn();
    const onKeyDown = vi.fn();
    const host = await mount(createElement(Combobox, { 'aria-label': 'Pick', value, options: OPTS, onCommit, onOpenChange, onKeyDown, hint: 'A hint', ...extra }));
    const input = host.querySelector<HTMLInputElement>('input')!;
    input.focus();
    return { host, input, onCommit, onOpenChange, onKeyDown };
  };
  const type = (input: HTMLInputElement, v: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
  const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role=option]'));

  it('has the ARIA 1.2 roles and states, closed then open', async () => {
    const { input } = await setup();
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-autocomplete')).toBe('list');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[role=listbox]')).toBeNull();
    await key(input, 'ArrowDown');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    const list = document.querySelector('[role=listbox]')!;
    expect(input.getAttribute('aria-controls')).toBe(list.id);
    expect(options().map((o) => o.textContent)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(options().map((o) => o.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[1].id); // opens on the current value
  });

  it('the hint is visible text tied to the input by aria-describedby', async () => {
    const { input } = await setup();
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBe('A hint');
  });

  it('ArrowDown/ArrowUp move the active option (wrapping), Home and End jump', async () => {
    const { input } = await setup();
    await key(input, 'ArrowDown'); // opens on Beta
    await key(input, 'ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[2].id);
    await key(input, 'ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[0].id); // wrapped
    await key(input, 'ArrowUp');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[2].id);
    await key(input, 'Home');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[0].id);
    await key(input, 'End');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[2].id);
  });

  it('ArrowUp on a closed list with no value opens it on the last option', async () => {
    const { input } = await setup({}, '');
    await key(input, 'ArrowUp');
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[2].id);
  });

  it('Enter picks the active option and commits it', async () => {
    const { input, onCommit } = await setup();
    await key(input, 'ArrowDown');
    await key(input, 'ArrowDown');
    await key(input, 'Enter');
    expect(onCommit).toHaveBeenCalledWith('Gamma');
    expect(input.value).toBe('Gamma');
    expect(document.querySelector('[role=listbox]')).toBeNull();
  });

  it('Enter with no active option commits the typed text once and passes the key on', async () => {
    const { input, onCommit, onKeyDown } = await setup();
    await type(input, 'custom');
    await key(input, 'Enter');
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('custom');
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    await act(async () => input.blur());
    expect(onCommit).toHaveBeenCalledTimes(1); // the blur does not write it twice
  });

  it('typing filters by prefix and keeps free text', async () => {
    const { input } = await setup();
    await type(input, 'ga');
    expect(options().map((o) => o.textContent)).toEqual(['Gamma']);
    await type(input, 'zzz');
    expect(document.querySelector('[role=listbox]')).toBeNull();
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.value).toBe('zzz');
  });

  it('first Escape closes the list, second reverts the draft; nothing is committed', async () => {
    const { input, onCommit } = await setup();
    await type(input, 'Al');
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => void input.dispatchEvent(esc));
    expect(esc.defaultPrevented).toBe(true);
    expect(document.querySelector('[role=listbox]')).toBeNull();
    expect(input.value).toBe('Al');
    await key(input, 'Escape');
    expect(input.value).toBe('Beta');
    expect(onCommit).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(input); // default: blurs like the panel text fields
  });

  it('blur commits a changed draft; an unchanged draft writes nothing', async () => {
    const { input, onCommit } = await setup();
    await act(async () => input.blur());
    expect(onCommit).not.toHaveBeenCalled();
    input.focus();
    await type(input, 'Delta');
    await act(async () => input.blur());
    expect(onCommit).toHaveBeenCalledWith('Delta');
  });

  it('Tab closes the list and commits through the blur, without cancelling the Tab', async () => {
    const { input, onCommit } = await setup();
    await type(input, 'Del');
    const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    await act(async () => void input.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(false);
    expect(document.querySelector('[role=listbox]')).toBeNull();
    await act(async () => input.blur());
    expect(onCommit).toHaveBeenCalledWith('Del');
  });

  it('clicking a row picks it', async () => {
    const { input, onCommit } = await setup();
    await key(input, 'ArrowDown');
    await click(options()[0]);
    expect(onCommit).toHaveBeenCalledWith('Alpha');
  });

  it('never takes keys during IME composition', async () => {
    const { input, onKeyDown, onCommit } = await setup();
    await type(input, 'Al');
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
      await act(async () => void input.dispatchEvent(ev));
      expect(ev.defaultPrevented).toBe(false);
    }
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true, isComposing: true });
    await act(async () => void input.dispatchEvent(down));
    expect(down.defaultPrevented).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it('onOpenChange reports opening and closing; with openOnArrow=false a closed list leaves the arrows to the host', async () => {
    const { input, onOpenChange, onKeyDown } = await setup({ openOnArrow: false });
    await key(input, 'ArrowDown');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role=listbox]')).toBeNull();
    await key(input, 'ArrowDown', { altKey: true }); // Alt+ArrowDown opens
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    await key(input, 'ArrowDown'); // open: the list owns it
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    await key(input, 'Escape');
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('portal mode renders the list in the body, fixed, and closes it on scroll and resize', async () => {
    const { host, input } = await setup({ portal: true });
    await key(input, 'ArrowDown');
    const list = document.querySelector<HTMLElement>('[role=listbox]')!;
    expect(host.contains(list)).toBe(false);
    expect(list.style.position).toBe('fixed');
    await act(async () => void window.dispatchEvent(new window.Event('resize')));
    expect(document.querySelector('[role=listbox]')).toBeNull();
    await key(input, 'ArrowDown');
    await act(async () => void document.body.dispatchEvent(new window.Event('scroll')));
    expect(document.querySelector('[role=listbox]')).toBeNull();
  });

  it('Escape with nothing to close or revert is not consumed, so it bubbles', async () => {
    const { input, onKeyDown } = await setup();
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => void input.dispatchEvent(esc));
    expect(esc.defaultPrevented).toBe(false);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);
  });

  it('typing after an Escape revert commits on blur again (cancelled flag is reset by typing)', async () => {
    const { input, onCommit } = await setup({ onCancel: () => undefined });
    await type(input, 'Al');
    await key(input, 'Escape'); // closes
    await key(input, 'Escape'); // reverts, cancelled
    await type(input, 'Delta');
    await act(async () => input.blur());
    expect(onCommit).toHaveBeenCalledWith('Delta');
  });

  it('announces the suggestion count after a debounce, not on first focus, and clears on close', async () => {
    vi.useFakeTimers();
    try {
      const { input } = await setup();
      const status = () => document.querySelector('[role=status][class~=sr-only]')!.textContent;
      await act(async () => void vi.advanceTimersByTime(500));
      expect(status()).toBe(''); // focus alone says nothing
      await type(input, 'a');
      expect(status()).toBe(''); // debounced
      await act(async () => void vi.advanceTimersByTime(350));
      expect(status()).toBe('1 suggestion'); // Alpha
      await type(input, 'zzz');
      await act(async () => void vi.advanceTimersByTime(350));
      expect(status()).toBe('No suggestions');
      await act(async () => input.blur());
      expect(status()).toBe(''); // cleared at once on close
    } finally {
      vi.useRealTimers();
    }
  });

  it('the listbox falls back to labelling by the input when there is no aria-label', async () => {
    const { input } = await setup({ 'aria-label': undefined, id: 'cbx' });
    await key(input, 'ArrowDown');
    const list = document.querySelector('[role=listbox]')!;
    expect(list.getAttribute('aria-label')).toBeNull();
    expect(list.getAttribute('aria-labelledby')).toBe('cbx');
  });

  it('marks the current option with a check and the active one with an outline, not a box-shadow ring', async () => {
    const { input } = await setup();
    await key(input, 'ArrowDown');
    const [, beta] = options();
    expect(beta.className).toContain("before:content-['✓']");
    expect(options()[0].className).not.toContain('✓');
    expect(beta.className).toContain('outline-2');
    expect(beta.className).not.toContain('ring-');
  });

  it('rows and field carry the 24px / 44px (coarse) target size classes', async () => {
    const { input } = await setup();
    await key(input, 'ArrowDown');
    expect(input.className).toContain('min-h-7');
    expect(input.className).toContain('pointer-coarse:min-h-11');
    for (const o of options()) expect(o.className).toContain('pointer-coarse:min-h-11');
  });
});

describe('SpeedField', () => {
  const field = async (value: string, extra: Record<string, unknown> = {}) => {
    const onCommit = vi.fn();
    const host = await mount(createElement(SpeedField, { label: 'Link speed', value, onCommit, ...extra }));
    return { host, onCommit, input: host.querySelector<HTMLInputElement>('input')! };
  };
  const type = (input: HTMLInputElement, v: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
  const describedText = (input: HTMLInputElement) =>
    (input.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((i) => document.getElementById(i)?.textContent ?? '')
      .join(' ');
  const remount = async () => {
    const r = root!;
    root = undefined;
    await act(async () => r.unmount());
    document.body.innerHTML = '';
  };

  it('offers the presets, labelled, with the current one selected', async () => {
    const { host, input } = await field('10 Gbps');
    expect(host.querySelector('label')!.textContent).toBe('Link speed');
    await key(input, 'ArrowDown');
    const rows = Array.from(document.querySelectorAll('[role=option]'));
    expect(rows.map((r) => r.textContent)).toEqual(['10 Mbps', '100 Mbps', '1 Gbps', '2.5 Gbps', '10 Gbps', '25 Gbps', '40 Gbps', '100 Gbps', '400 Gbps']);
    expect(rows.filter((r) => r.getAttribute('aria-selected') === 'true').map((r) => r.textContent)).toEqual(['10 Gbps']);
  });

  it('typed text that parses to a preset offers it (10g -> 10 Gbps) and commits the raw text for speedChange to normalise', async () => {
    const { input, onCommit } = await field('');
    await type(input, '10g');
    expect(Array.from(document.querySelectorAll('[role=option]')).map((r) => r.textContent)).toEqual(['10 Gbps']);
    await key(input, 'Enter');
    expect(onCommit).toHaveBeenCalledWith('10g');
  });

  it('shows a visible hint for text that is not a speed, and none for a speed', async () => {
    const bad = await field('fast');
    expect(describedText(bad.input)).toContain('Not recognised as a speed');
    expect(document.getElementById(`${bad.input.id}-hint`)?.closest('[role=status]')).not.toBeNull(); // announced when it appears
    await remount();
    const bare = await field('10');
    expect(describedText(bare.input)).toContain('Add a unit');
    await remount();
    const ok = await field('1 Gbps');
    expect(describedText(ok.input)).not.toContain('Kept as text');
  });

  it('mixed shows an empty value with a Mixed placeholder, described as different speeds', async () => {
    const { input } = await field('10 Gbps', { mixed: true });
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('Mixed');
    expect(describedText(input)).toContain('Connectors have different speeds');
  });

  it('is described as accepting any value, not only the presets', async () => {
    const { input } = await field('');
    expect(describedText(input)).toContain('Presets are suggestions. You can type any value.');
  });

  it('typed text equal to the stored speed writes nothing and the field shows the stored form', async () => {
    const { input, onCommit } = await field('10 Gbps');
    input.focus();
    await type(input, '10g');
    await key(input, 'Enter');
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('10 Gbps');
    input.focus();
    await type(input, '1g');
    await key(input, 'Enter');
    expect(onCommit).toHaveBeenCalledWith('1g');
    expect(input.value).toBe('1 Gbps'); // normalised straight away, before the store echoes it back
  });

  it('keeps focus and the field instance across a preset pick and an Enter commit when the stored value changes', async () => {
    const onCommit = vi.fn();
    const render = (value: string) => act(async () => root!.render(createElement(SpeedField, { key: 'k', label: 'Link speed', value, onCommit })));
    const host = await mount(createElement(SpeedField, { key: 'k', label: 'Link speed', value: '', onCommit }));
    const input = host.querySelector<HTMLInputElement>('input')!;
    input.focus();
    await key(input, 'ArrowDown');
    await key(input, 'ArrowDown');
    await key(input, 'Enter');
    expect(onCommit).toHaveBeenCalledTimes(1);
    await render('10 Mbps');
    expect(host.querySelector('input')).toBe(input);
    expect(document.activeElement).toBe(input);
    await type(input, '1g');
    await key(input, 'Enter');
    await render('1 Gbps');
    expect(host.querySelector('input')).toBe(input);
    expect(document.activeElement).toBe(input);
  });
});
