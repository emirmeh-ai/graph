import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ExportDialog } from '../src/ui/ExportDialog';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
});

async function open(size = { width: 800, height: 400 }) {
  const exportSvg = vi.fn(() => ({ svg: '<svg/>', ...size }));
  const engine = { exportSvg, overlayHost: () => null };
  const onClose = vi.fn();
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => {
    r.render(createElement(ExportDialog, { engine: engine as never, controller: { announce() {}, saveAnimation() {} } as never, anim: { clock: {}, overlay: {} } as never, onClose }));
  });
  return { host, exportSvg, onClose };
}

const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};

describe('ExportDialog', () => {
  it('reads the diagram size once, not per keystroke', async () => {
    const { host, exportSvg } = await open();
    const length = host.querySelectorAll('input')[1]!;
    for (const v of ['1', '12', '5', '20']) await type(length, v);
    expect(exportSvg).toHaveBeenCalledTimes(1);
    expect(host.textContent).toMatch(/frames, 1280 x 640 px/);
  });

  it('disables Export for a diagram without a size instead of crashing', async () => {
    const { host } = await open({ width: 0, height: 0 });
    const primary = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Export')!;
    expect(primary.disabled).toBe(true);
  });

  it('closes on Escape heard on the document, wherever focus is, and keeps Tab inside', async () => {
    const { host, onClose } = await open();
    (document.activeElement as HTMLElement | null)?.blur();
    await act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
    const last = host.querySelectorAll('button')[1]!;
    last.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.body.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(host.querySelector('select'));
  });

  it('announces a problem politely and not as an alert', async () => {
    const { host } = await open();
    await type(host.querySelectorAll('input')[1]!, '0');
    const live = host.querySelector('[aria-live=polite]')!;
    expect(live.textContent).toMatch(/Length must be/);
    expect(host.querySelector('[role=alert]')).toBeNull();
  });
});
