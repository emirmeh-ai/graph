import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { HelpDialog } from '../src/ui/HelpDialog';
import { SHORTCUT_GROUPS } from '../src/ui/shortcuts';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
});

async function open(onClose = vi.fn()) {
  const opener = document.body.appendChild(document.createElement('button'));
  opener.focus();
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => void r.render(createElement(HelpDialog, { onClose })));
  return { host, onClose, opener };
}

describe('HelpDialog', () => {
  it('is a labelled modal with every shortcut group and the about and privacy text', async () => {
    const { host } = await open();
    const dialog = host.querySelector('[role=dialog]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(host.querySelector(`#${CSS.escape(dialog.getAttribute('aria-labelledby')!)}`)?.textContent).toBe('Help and shortcuts');
    for (const g of SHORTCUT_GROUPS) expect(host.querySelector(`[role=group][aria-label="${g.title}"]`), g.title).not.toBeNull();
    expect(host.textContent).toMatch(/offline/);
    expect(host.textContent).toMatch(/Nothing you draw or open is uploaded/);
  });

  it('focuses Close, closes on Escape and on the Close button, and traps Tab', async () => {
    const { host, onClose } = await open();
    const close = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Close')!;
    expect(document.activeElement).toBe(close);
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    await act(async () => void close.dispatchEvent(tab));
    expect(tab.defaultPrevented).toBe(true);
    expect(host.contains(document.activeElement)).toBe(true);
    await act(async () => void close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => close.click());
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('hands focus back to the opener on close', async () => {
    const { opener } = await open();
    await act(async () => root!.unmount());
    root = undefined;
    expect(document.activeElement).toBe(opener);
  });
});
