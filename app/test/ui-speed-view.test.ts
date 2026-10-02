import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TimelineClock } from '../src/anim/clock';
import type { AttributeChange, CellInfo, DiagramEngine } from '../src/engine/DiagramEngine';
import type { EditorController } from '../src/state/editor';
import { createEditorStore } from '../src/state/editor';
import { AnimationBar } from '../src/ui/AnimationBar';
import { SPEED_BADGES_KEY, readSpeedBadgesPref, useSpeedBadgesPref, writeSpeedBadgesPref } from '../src/ui/speedBadgesPref';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/** The hand-installed jsdom globals have no localStorage, so tests bring a minimal one. */
class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}

let root: Root | undefined;
beforeEach(() => vi.stubGlobal('localStorage', new MemStorage()));
afterEach(async () => {
  const r = root;
  root = undefined;
  if (r) await act(async () => r.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Show link speed preference', () => {
  it('defaults to on, persists off and on, and survives a throwing localStorage', () => {
    expect(readSpeedBadgesPref()).toBe(true);
    writeSpeedBadgesPref(false);
    expect(localStorage.getItem(SPEED_BADGES_KEY)).toBe('off');
    expect(readSpeedBadgesPref()).toBe(false);
    writeSpeedBadgesPref(true);
    expect(readSpeedBadgesPref()).toBe(true);
    const denied = () => {
      throw new Error('denied');
    };
    vi.stubGlobal('localStorage', { getItem: denied, setItem: denied });
    expect(readSpeedBadgesPref()).toBe(true);
    expect(() => writeSpeedBadgesPref(false)).not.toThrow();
  });

  it('the hook pushes the value to the engine when it has setSpeedBadgesVisible, and works when it has not', async () => {
    const set = vi.fn();
    let toggle: (v: boolean) => void = () => {};
    const Probe = ({ engine }: { engine: unknown }) => {
      const [, setVisible] = useSpeedBadgesPref(engine as DiagramEngine);
      toggle = setVisible;
      return null;
    };
    root = createRoot(document.body.appendChild(document.createElement('div')));
    const r = root;
    await act(async () => r.render(createElement(Probe, { engine: { setSpeedBadgesVisible: set } })));
    expect(set).toHaveBeenLastCalledWith(true);
    await act(async () => toggle(false));
    expect(set).toHaveBeenLastCalledWith(false);
    expect(localStorage.getItem(SPEED_BADGES_KEY)).toBe('off');
    await act(async () => r.render(createElement(Probe, { engine: {} })));
    await act(async () => toggle(true));
  });
});

describe('AnimationBar: Match link speed', () => {
  const cellWith = (attrs: Record<string, string>): CellInfo => ({ id: 'e', kind: 'edge', label: '', attrs });
  const mount = async (cell: CellInfo) => {
    const writes: AttributeChange[][] = [];
    const engine = { getCells: () => [cell], updateAttributes: (c: AttributeChange[]) => void writes.push(c) } as unknown as DiagramEngine;
    const store = createEditorStore('light');
    store.setState({ selectedIds: ['e'] });
    const controller = { store } as unknown as EditorController;
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    const r = root;
    const clock = new TimelineClock();
    const anim = { clock, overlay: { onFrame: undefined } } as never;
    await act(async () => r.render(createElement(AnimationBar, { engine, controller, anim })));
    return { host, writes };
  };
  const FOLLOW = 'color=#2563eb;speed=80;dir=forward;style=particle;offset=0;follow=link';
  const PLAIN = 'color=#2563eb;speed=80;dir=forward;style=particle;offset=0';
  const box = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  const speedInput = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[aria-label=Speed]')!;

  it('on: the Speed field is disabled and shows the effective value; the tip says nominal capacity, not traffic', async () => {
    const { host } = await mount(cellWith({ link_speed: '100 Gbps', anim_flow_1: FOLLOW }));
    expect(box(host).checked).toBe(true);
    expect(speedInput(host).disabled).toBe(true);
    expect(speedInput(host).value).toBe('120'); // 100 Gbps -> top of the 40..120 px/s range
    const tip = document.getElementById(box(host).getAttribute('aria-describedby')!.split(' ')[0])!;
    expect(tip.textContent).toMatch(/nominal capacity of the link, not live traffic/);
  });

  it('off with a speed on the edge: the box is enabled, the field is editable, and ticking writes follow=link', async () => {
    const { host, writes } = await mount(cellWith({ link_speed: '1 Gbps', anim_flow_1: PLAIN }));
    expect(box(host).checked).toBe(false);
    expect(box(host).disabled).toBe(false);
    expect(speedInput(host).disabled).toBe(false);
    await act(async () => box(host).click());
    expect(writes[0][0].attrs.anim_flow_1).toContain('follow=link');
  });

  it('an edge without a link speed: the box is disabled and a visible hint is tied to it', async () => {
    const { host } = await mount(cellWith({ anim_flow_1: PLAIN }));
    expect(box(host).disabled).toBe(true);
    const ids = box(host).getAttribute('aria-describedby')!.split(' ');
    expect(ids.some((id) => document.getElementById(id)?.textContent === 'Set a link speed on this connector to match it.')).toBe(true);
  });

  it('a flow that follows a speed the edge lost can still be switched off', async () => {
    const { host } = await mount(cellWith({ anim_flow_1: FOLLOW }));
    expect(box(host).checked).toBe(true);
    expect(box(host).disabled).toBe(false);
    expect(speedInput(host).disabled).toBe(false); // falls back to the stored speed
    expect(speedInput(host).value).toBe('80');
  });

  it('Add flow defaults to follow=link on an edge with a speed and to a plain flow on one without', async () => {
    const a = await mount(cellWith({ link_speed: '10 Gbps' }));
    const add = (h: HTMLElement) => Array.from(h.querySelectorAll('button')).find((b) => b.textContent === 'Add flow')!;
    await act(async () => add(a.host).click());
    expect(a.writes[0][0].attrs.anim_flow_1).toContain('follow=link');
    await act(async () => root!.unmount());
    root = undefined;
    document.body.innerHTML = '';
    const b = await mount(cellWith({}));
    await act(async () => add(b.host).click());
    expect(b.writes[0][0].attrs.anim_flow_1).not.toContain('follow');
  });
});
