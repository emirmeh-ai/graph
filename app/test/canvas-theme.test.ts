import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { EdgeHandlerConfig, HandleConfig, VertexHandlerConfig, type ConnectionHandler } from '@maxgraph/core';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { TOKEN_FALLBACK, resolveCanvasTokens, type CanvasTokens } from '../src/engine/canvasTheme';
import { EmptyState } from '../src/ui/EmptyState';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
/** Token values from one block of index.css: the `@theme` block (light) or the `.dark` block. */
function block(selector: RegExp): Record<string, string> {
  const m = css.match(selector);
  const out: Record<string, string> = {};
  for (const [, k, v] of (m?.[1] ?? '').matchAll(/(--color-[\w-]+):\s*([^;]+);/g)) out[k] = v.trim();
  return out;
}
const lightCss = block(/@theme\s+static\s*\{([\s\S]*?)\n\}/);
const darkCss = block(/\n\.dark\s*\{([\s\S]*?)\n\}/);
const NAMES: Record<keyof CanvasTokens, string> = {
  raised: '--color-raised',
  accentText: '--color-accent-text',
  accentSoft: '--color-accent-soft',
  danger: '--color-danger',
};

let engine: MaxGraphEngine | undefined;
afterEach(() => {
  engine?.destroy();
  engine = undefined;
  document.documentElement.className = '';
  document.documentElement.removeAttribute('style');
  document.body.innerHTML = '';
});

describe('canvas token fallbacks', () => {
  it('match the values in index.css for both themes', () => {
    for (const key of Object.keys(NAMES) as (keyof CanvasTokens)[]) {
      expect(TOKEN_FALLBACK.light[key], key).toBe(lightCss[NAMES[key]]);
      expect(TOKEN_FALLBACK.dark[key], key).toBe(darkCss[NAMES[key]]);
    }
  });

  it('index.css defines the grid on the canvas class and themes the rubber band', () => {
    expect(css).toMatch(/\.graph-canvas\s*\{[^}]*var\(--color-grid\)[^}]*20px 20px/);
    expect(css).toMatch(/div\.mxRubberband\s*\{[^}]*var\(--color-accent-text\)/);
  });
});

describe('resolveCanvasTokens', () => {
  it('reads CSS variables when the document class agrees with the theme', () => {
    document.documentElement.style.setProperty('--color-accent-text', '#123456');
    expect(resolveCanvasTokens('light').accentText).toBe('#123456');
  });

  it('uses the theme fallback while the document class lags behind', () => {
    document.documentElement.style.setProperty('--color-accent-text', '#123456');
    expect(resolveCanvasTokens('dark').accentText).toBe(TOKEN_FALLBACK.dark.accentText);
  });
});

describe('engine theme -> canvas style mapping', () => {
  const mk = () => {
    const container = document.body.appendChild(document.createElement('div'));
    engine = new MaxGraphEngine({ container });
    return { container, engine };
  };

  it('marks the container as the grid canvas', () => {
    expect(mk().container.classList.contains('graph-canvas')).toBe(true);
  });

  it('sets selection, handle and connection colors from the accent in each theme', () => {
    const { engine: e } = mk();
    for (const theme of ['light', 'dark'] as const) {
      e.setTheme(theme);
      const t = TOKEN_FALLBACK[theme];
      expect(VertexHandlerConfig.selectionColor).toBe(t.accentText);
      expect(EdgeHandlerConfig.selectionColor).toBe(t.accentText);
      expect(EdgeHandlerConfig.connectFillColor).toBe(t.accentText);
      expect(EdgeHandlerConfig.handleShape).toBe('circle');
      expect(HandleConfig.strokeColor).toBe(t.accentText);
      expect(HandleConfig.fillColor).toBe(t.raised);
      const connections = (e as unknown as { graph: { getPlugin(n: string): ConnectionHandler } }).graph.getPlugin('ConnectionHandler');
      expect(connections.marker.validColor).toBe(t.accentText);
      expect(connections.constraintHandler.highlightColor).toBe(t.accentText);
      expect(connections.getEdgeColor(true)).toBe(t.accentText);
      expect(connections.getEdgeColor(false)).toBe(t.danger);
    }
  });

  it('follows the document theme class when it changes after setTheme', async () => {
    const { engine: e } = mk();
    e.setTheme('dark');
    document.documentElement.classList.add('dark');
    document.documentElement.style.setProperty('--color-accent-text', '#abcdef');
    await vi.waitFor(() => expect(VertexHandlerConfig.selectionColor).toBe('#abcdef'));
  });

  it('draws round vertex handles', () => {
    const { engine: e } = mk();
    e.load(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="10" y="10" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>`);
    e.select(['a']);
    const g = (e as unknown as { graph: { getSelectionCell(): unknown; getPlugin(n: string): { getHandler(c: unknown): { sizers?: { constructor: { name: string } }[] } } } }).graph;
    const handler = g.getPlugin('SelectionCellsHandler').getHandler(g.getSelectionCell());
    expect(handler.sizers?.length).toBeGreaterThan(0);
    for (const s of handler.sizers!) expect(s.constructor.name).toBe('EllipseShape');
  });
});

describe('live selection and round handles', () => {
  const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" vertex="1" parent="1"><mxGeometry x="10" y="10" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>`;
  type Handler = { selectionBorder?: { stroke: string | null }; sizers?: { stroke: string | null; strokeWidth: number }[] };
  const handlerOf = (e: MaxGraphEngine) => {
    const g = (e as unknown as { graph: { getSelectionCell(): unknown; getPlugin(n: string): { getHandler(c: unknown): Handler } } }).graph;
    return g.getPlugin('SelectionCellsHandler').getHandler(g.getSelectionCell());
  };

  it('recolors the selection that is already showing when the theme changes', () => {
    const container = document.body.appendChild(document.createElement('div'));
    engine = new MaxGraphEngine({ container });
    engine.setTheme('light');
    engine.load(xml);
    engine.select(['a']);
    expect(handlerOf(engine).selectionBorder?.stroke).toBe(TOKEN_FALLBACK.light.accentText);
    engine.setTheme('dark');
    const h = handlerOf(engine);
    expect(h.selectionBorder?.stroke).toBe(TOKEN_FALLBACK.dark.accentText);
    expect(h.sizers?.[0].stroke).toBe(TOKEN_FALLBACK.dark.accentText);
    expect(engine.selectionIds()).toEqual(['a']);
  });

  it('recolors the selection when the document theme class lands after setTheme (no graph refresh follows)', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    engine = new MaxGraphEngine({ container });
    engine.load(xml);
    engine.select(['a']);
    engine.setTheme('dark');
    document.documentElement.classList.add('dark');
    document.documentElement.style.setProperty('--color-accent-text', '#abcdef');
    await vi.waitFor(() => expect(handlerOf(engine!).selectionBorder?.stroke).toBe('#abcdef'));
    expect(handlerOf(engine!).sizers?.[0].stroke).toBe('#abcdef');
  });

  it('keeps the stroke width maxGraph gave the handle', () => {
    const container = document.body.appendChild(document.createElement('div'));
    engine = new MaxGraphEngine({ container });
    engine.load(xml);
    engine.select(['a']);
    for (const s of handlerOf(engine).sizers!) expect(s.strokeWidth).toBeGreaterThan(0);
  });
});

describe('diagram colors are content, not theme', () => {
  const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="A" style="fillColor=#dae8fc;strokeColor=#6c8ebf;fontColor=#112233;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="b" value="B" style="fillColor=#ffffff;strokeColor=#000000;" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>
<mxCell id="e" style="strokeColor=#ff0000;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;

  it('keeps authored colors, in the model and in the saved file, through theme switches', () => {
    const container = document.body.appendChild(document.createElement('div'));
    engine = new MaxGraphEngine({ container });
    engine.load(xml);
    const before = engine.serialize();
    for (const theme of ['dark', 'light', 'dark'] as const) {
      engine.setTheme(theme);
      expect(engine.serialize()).toBe(before);
    }
    // Rendered styles of cells with explicit colors are the authored ones, even in dark.
    const g = (engine as unknown as { graph: { getView(): { getState(c: unknown): { style: Record<string, unknown> } }; getDataModel(): { getCell(id: string): unknown } } }).graph;
    const a = g.getView().getState(g.getDataModel().getCell('a'))!.style;
    expect([a.fillColor, a.strokeColor, a.fontColor]).toEqual(['#dae8fc', '#6c8ebf', '#112233']);
    const b = g.getView().getState(g.getDataModel().getCell('b'))!.style;
    expect([b.fillColor, b.strokeColor]).toEqual(['#ffffff', '#000000']); // authored white stays white in dark
    expect(g.getView().getState(g.getDataModel().getCell('e'))!.style.strokeColor).toBe('#ff0000');
  });
});

describe('EmptyState', () => {
  it('shows guidance and three working actions', async () => {
    const calls: string[] = [];
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () =>
      root.render(
        createElement(EmptyState, { onAddShape: () => calls.push('shape'), onImport: () => calls.push('import'), onOpenIcons: () => calls.push('icons') }),
      ),
    );
    const buttons = [...host.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Add a shape', 'Open icons', 'Import a diagram']);
    expect(host.textContent).toContain('drag an icon onto the canvas');
    for (const b of buttons) await act(async () => b.click());
    expect(calls).toEqual(['shape', 'icons', 'import']);
    await act(async () => root.unmount());
  });

  it('is a region named by its heading (aria-labelledby), not by a duplicate label', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(createElement(EmptyState, { onAddShape: () => {}, onImport: () => {}, onOpenIcons: () => {} })));
    const region = host.querySelector('section')!;
    expect(region.hasAttribute('aria-label')).toBe(false);
    const heading = document.getElementById(region.getAttribute('aria-labelledby')!);
    expect(heading?.tagName).toBe('H2');
    expect(heading?.textContent).toBe('Start your diagram');
    await act(async () => root.unmount());
  });
});
