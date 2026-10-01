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
});
