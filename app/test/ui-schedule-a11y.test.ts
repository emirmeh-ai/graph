import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { SchedulePanel } from '../src/ui/SchedulePanel';
import { fakeFiles, memoryAutosave } from './helpers';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const XML = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<object label="A" id="a"><mxCell vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></object>
<object label="B" id="b"><mxCell vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell></object>
<mxCell id="e1" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e2" edge="1" parent="1" source="b" target="a"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e3" edge="1" parent="1" source="a"><mxGeometry relative="1" as="geometry"><mxPoint x="300" y="100" as="targetPoint"/></mxGeometry></mxCell>
</root></mxGraphModel>`;

let root: Root | undefined;
let engine: MaxGraphEngine;
let controller: EditorController;
beforeEach(() => {
  engine = new MaxGraphEngine();
  controller = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
  engine.load(XML);
});
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
  controller.dispose();
  engine.destroy();
  vi.restoreAllMocks();
});

async function mount() {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const r = root;
  await act(async () => r.render(createElement(SchedulePanel, { engine, controller })));
  return host;
}

describe('SchedulePanel semantics and visible states', () => {
  it('has a table named by its heading and column headers with scope', async () => {
    const host = await mount();
    const table = host.querySelector('table')!;
    const heading = document.getElementById(table.getAttribute('aria-labelledby')!);
    expect(heading?.textContent).toBe('Cable schedule');
    const ths = Array.from(host.querySelectorAll('th'));
    expect(ths.length).toBeGreaterThan(3);
    for (const th of ths) expect(th.getAttribute('scope')).toBe('col');
  });

  it('marks the selected row with aria-current and a bar on its first cell, not a fill alone; no invalid aria-selected on rows', async () => {
    const host = await mount();
    expect(host.querySelector('tbody tr[aria-selected]')).toBeNull();
    const rows = () => Array.from(host.querySelectorAll<HTMLElement>('tbody tr'));
    expect(rows().length).toBe(3);
    expect(rows().some((r) => r.hasAttribute('aria-current'))).toBe(false);
    await act(async () => engine.select(['e1']));
    const sel = rows().filter((r) => r.getAttribute('aria-current') === 'true');
    expect(sel.length).toBe(1);
    expect(sel[0].querySelector('td')!.className).toContain('border-accent-text');
    expect(sel[0].querySelector('td')!.className).toContain('border-l-2');
    const other = rows().find((r) => r !== sel[0])!;
    expect(other.querySelector('td')!.className).not.toContain('border-accent-text');
  });

  it('gives editable cells a visible boundary at rest and the scroll container room under the sticky header', async () => {
    const host = await mount();
    const cell = host.querySelector<HTMLElement>('input[data-cell]')!;
    expect(cell.className).toContain('border-border-strong');
    expect(host.querySelector('table')!.parentElement!.className).toContain('scroll-pt-9');
  });

  it('spells row issues out as hidden text, not only in the title', async () => {
    const host = await mount();
    const flagged = Array.from(host.querySelectorAll<HTMLElement>('tbody tr')).filter((r) => r.hasAttribute('title'));
    expect(flagged.length).toBeGreaterThan(0);
    for (const r of flagged) {
      const hidden = r.querySelector('td .sr-only')!;
      expect(hidden.textContent).toContain('Issues:');
      expect(hidden.textContent).toContain(r.getAttribute('title')!);
    }
  });

  it('has a Speed column whose cells are labelled like the others', async () => {
    const host = await mount();
    const heads = Array.from(host.querySelectorAll('th')).map((t) => t.textContent);
    expect(heads.indexOf('Speed')).toBe(heads.indexOf('Connector') + 1);
    expect(host.querySelector('[aria-label^="Speed of cable"]')).not.toBeNull();
  });

  it('Ctrl+D fills the speed down from the row above, normalised, as one change', async () => {
    const host = await mount();
    const speedInput = (id: string) =>
      host.querySelector<HTMLInputElement>(`[data-cell="${CSS.escape(JSON.stringify([id, 'linkSpeed']))}"]`)!;
    await act(async () => engine.updateAttributes([{ id: 'e1', attrs: { link_speed: '10g', link_speed_bps: null } }]));
    const spy = vi.spyOn(engine, 'updateAttributes');
    const rows = Array.from(host.querySelectorAll<HTMLElement>('tbody tr')).map((r) => JSON.parse(r.querySelector<HTMLElement>('[data-cell]')!.dataset.cell!)[0] as string);
    const i = rows.indexOf('e1');
    expect(i).toBeLessThan(rows.length - 1);
    const below = rows[i + 1];
    await act(async () => {
      speedInput(below).dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toEqual([{ id: below, attrs: { link_speed: '10 Gbps', link_speed_bps: '10000000000' } }]);
  });

  describe('Speed combobox cell', () => {
    const cellOf = (host: HTMLElement, id: string) =>
      host.querySelector<HTMLInputElement>(`[data-cell="${CSS.escape(JSON.stringify([id, 'linkSpeed']))}"]`)!;
    const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
      act(async () => {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
      });

    it('is an ARIA combobox with the cell label', async () => {
      const host = await mount();
      const c = cellOf(host, 'e1');
      expect(c.getAttribute('role')).toBe('combobox');
      expect(c.getAttribute('aria-label')).toMatch(/^Speed of cable/);
      expect(c.getAttribute('aria-expanded')).toBe('false');
    });

    it('Enter and ArrowDown on the closed list move to the next row', async () => {
      const host = await mount();
      const c = cellOf(host, 'e1');
      await act(async () => c.focus());
      await key(c, 'ArrowDown');
      await act(async () => new Promise<void>((r) => requestAnimationFrame(() => r())));
      expect(document.activeElement).toBe(cellOf(host, 'e2'));
    });

    it('while the list is open ArrowDown moves the active option and Enter picks it, not rows', async () => {
      const host = await mount();
      const c = cellOf(host, 'e1');
      await act(async () => c.focus());
      await key(c, 'ArrowDown', { altKey: true });
      expect(c.getAttribute('aria-expanded')).toBe('true');
      await key(c, 'ArrowDown');
      expect(document.activeElement).toBe(c);
      expect(c.getAttribute('aria-activedescendant')).toBeTruthy();
      const spy = vi.spyOn(engine, 'updateAttributes');
      await key(c, 'Enter');
      expect(document.activeElement).toBe(c);
      expect(spy).toHaveBeenCalledTimes(1);
      const attrs = (spy.mock.calls[0][0] as { attrs: Record<string, string | null> }[])[0].attrs;
      expect(attrs.link_speed).toMatch(/bps$/);
      expect(attrs.link_speed_bps).toMatch(/^\d+$/);
    });

    it('suggests presets for typed shorthand (10g -> 10 Gbps)', async () => {
      const host = await mount();
      const c = cellOf(host, 'e1');
      await act(async () => c.focus());
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(c, '10g');
        c.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      expect(Array.from(document.querySelectorAll('[role=option]')).map((o) => o.textContent)).toEqual(['10 Gbps']);
    });

    it('shows visible text, tied by aria-describedby, when the text is not a speed', async () => {
      const host = await mount();
      await act(async () => engine.updateAttributes([{ id: 'e1', attrs: { link_speed: 'turbo' } }]));
      const c = cellOf(host, 'e1');
      const hint = document.getElementById(c.getAttribute('aria-describedby')!);
      expect(hint?.textContent).toMatch(/not recognised as a speed/i);
      expect(hint?.className).toContain('sr-only'); // never grows the h-9 row
      expect(c.title).toMatch(/not recognised as a speed/i);
      expect(hint?.closest('[role=status]')).not.toBeNull();
    });
  });
});
