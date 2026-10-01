import { afterEach, describe, expect, it } from 'vitest';
import { onCanvasOrBody } from '../src/ui/App';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('single-key shortcut scope (WCAG 2.1.4)', () => {
  const build = () => {
    document.body.innerHTML = `<button id="b">b</button><div role="tablist"><button role="tab" id="t">t</button></div>
      <div role="menu"><button role="menuitem" id="m">m</button></div><main id="diagram-canvas" tabindex="-1"><svg><g id="g"></g></svg></main>`;
    return (id: string) => document.getElementById(id);
  };

  it('allows the page body and the canvas (and what is inside it)', () => {
    const $ = build();
    expect(onCanvasOrBody(document.body)).toBe(true);
    expect(onCanvasOrBody($('diagram-canvas'))).toBe(true);
    expect(onCanvasOrBody($('g'))).toBe(true);
  });

  it('rejects buttons, tabs and menu items', () => {
    const $ = build();
    for (const id of ['b', 't', 'm']) expect(onCanvasOrBody($(id)), id).toBe(false);
    expect(onCanvasOrBody(null)).toBe(false);
  });
});
