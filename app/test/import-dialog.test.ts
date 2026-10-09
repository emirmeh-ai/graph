import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ImportTextDialog } from '../src/ui/ImportTextDialog';
import { EditorController, createEditorStore } from '../src/state/editor';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { fakeFiles, memoryAutosave } from './helpers';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
});

async function open(onClose = vi.fn(), kind: 'mermaid' | 'neighbors' | 'terraform' = 'mermaid') {
  const opener = document.body.appendChild(document.createElement('select'));
  opener.focus();
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => {
    r.render(createElement(ImportTextDialog, { kind, onImport: vi.fn(), onClose }));
  });
  return { opener, host, onClose };
}

describe('ImportTextDialog accessibility', () => {
  it('offers a Terraform variant', async () => {
    const { host } = await open(vi.fn(), 'terraform');
    expect(host.querySelector('[role=dialog] h2')?.textContent).toMatch(/Terraform/);
  });

  it('is labelled by its heading and focuses the textarea', async () => {
    const { host } = await open();
    const dialog = host.querySelector('[role=dialog]')!;
    const heading = host.querySelector(`#${CSS.escape(dialog.getAttribute('aria-labelledby')!)}`);
    expect(heading?.textContent).toMatch(/Mermaid/);
    expect(document.activeElement?.tagName).toBe('TEXTAREA');
  });

  it('closes on a backdrop mousedown but not on a mousedown inside the panel', async () => {
    const { host, onClose } = await open();
    host.querySelector('textarea')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
    host.firstElementChild!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('wraps Tab from the last control to the first', async () => {
    const { host } = await open();
    const buttons = host.querySelectorAll('button');
    const cancel = buttons[0]!;
    cancel.focus(); // Import is disabled while empty, so Cancel is the last tab stop
    cancel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement?.tagName).toBe('TEXTAREA');
  });

  it('restores focus to the opener on unmount', async () => {
    const { opener } = await open();
    const r = root!;
    root = undefined;
    await act(async () => r.unmount());
    expect(document.activeElement).toBe(opener);
  });
});

describe('dismissNotice', () => {
  it('clears the notice', () => {
    const engine = new MaxGraphEngine();
    const c = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
    c.store.setState({ notice: { kind: 'error', text: 'x' } });
    c.dismissNotice();
    expect(c.store.getState().notice).toBeNull();
    c.dispose();
    engine.destroy();
  });
});
