import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EmbedDialog } from '../src/ui/EmbedDialog';
import { MAX_INLINE_CHARS } from '../src/viewer/input';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
beforeEach(() => {
  // jsdom's address is about:blank; the dialog reads the viewer folder from the page's base.
  const base = document.head.appendChild(document.createElement('base'));
  base.href = 'https://host.test/app/';
});

afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
  document.head.querySelector('base')?.remove();
  vi.restoreAllMocks();
});

async function open(source = () => ({ text: '<mxfile>it\'s "ok"</mxfile>', page: 1 }), onClose = vi.fn()) {
  const opener = document.body.appendChild(document.createElement('button'));
  opener.focus();
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => void r.render(createElement(EmbedDialog, { source, onClose })));
  return { host, onClose, opener };
}

const code = (host: HTMLElement) => host.querySelector<HTMLTextAreaElement>('textarea')?.value ?? '';
const button = (host: HTMLElement, name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name)!;

describe('EmbedDialog', () => {
  it('is a labelled modal that shows the web component code with the diagram and page in it', async () => {
    const { host } = await open();
    const dialog = host.querySelector('[role=dialog]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(host.querySelector(`#${CSS.escape(dialog.getAttribute('aria-labelledby')!)}`)?.textContent).toBe('Embed code');
    const el = new DOMParser().parseFromString(code(host), 'text/html').querySelector('graph-viewer')!;
    expect(el.getAttribute('data')).toBe('<mxfile>it\'s "ok"</mxfile>');
    expect(el.getAttribute('page')).toBe('1');
    expect(host.textContent).toContain('https://host.test/app/viewer/');
  });

  it('switches to the iframe code, and back', async () => {
    const { host } = await open();
    const [element, frame] = [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    await act(async () => frame!.click());
    expect(code(host)).toMatch(/^<iframe /);
    await act(async () => element!.click());
    expect(code(host)).toMatch(/graph-viewer\.js/);
  });

  it('says why a too large diagram cannot be embedded as a component, and disables Copy', async () => {
    const { host } = await open(() => ({ text: 'x'.repeat(MAX_INLINE_CHARS + 1), page: 0 }));
    expect(host.querySelector('textarea')).toBeNull();
    expect(host.querySelector('[role=alert]')?.textContent).toMatch(/iframe/);
    expect(button(host, 'Copy code').disabled).toBe(true);
    await act(async () => void [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')][1]!.click());
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(button(host, 'Copy code').disabled).toBe(false);
  });

  it('copies the code and confirms, or says the browser refused', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { host } = await open();
    await act(async () => button(host, 'Copy code').click());
    expect(writeText).toHaveBeenCalledWith(code(host));
    expect(host.querySelector('[role=status]')?.textContent).toBe('Copied.');
    await act(async () => button(host, 'Copy code').click());
    expect(host.querySelector('[role=status]')?.textContent).toMatch(/did not allow copying/);
    vi.unstubAllGlobals();
  });

  it('reads the diagram once, closes on Escape, traps Tab and returns focus to the opener', async () => {
    const source = vi.fn(() => ({ text: '<mxfile/>', page: 0 }));
    const { host, onClose, opener } = await open(source);
    await act(async () => void [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')][1]!.click());
    expect(source).toHaveBeenCalledTimes(1);
    const last = button(host, 'Copy code');
    last.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    await act(async () => void last.dispatchEvent(tab));
    expect(tab.defaultPrevented).toBe(true);
    expect(host.contains(document.activeElement)).toBe(true);
    await act(async () => void last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => root!.unmount());
    root = undefined;
    expect(document.activeElement).toBe(opener);
  });

  it('Shift+Tab from the first stop wraps to the last, also when the iframe radio is the checked one', async () => {
    const { host } = await open();
    const radios = [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    await act(async () => radios[1]!.click());
    radios[1]!.focus();
    const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    await act(async () => void radios[1]!.dispatchEvent(back));
    expect(back.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(button(host, 'Copy code'));
  });
});
