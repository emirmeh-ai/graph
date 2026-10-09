import { afterEach, describe, expect, it } from 'vitest';
import { deflateSync } from 'fflate';
import { pushRing } from '../src/io/autosave';
import { SHARE_MAX_BYTES, SHARE_PREFIX, decodeShare, encodeShare, isShareHash } from '../src/io/share';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, UNTITLED, createEditorStore } from '../src/state/editor';
import { fakeFiles, memoryAutosave } from './helpers';

const XML = '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>';

describe('share fragment', () => {
  it('round-trips text, including non-ASCII', () => {
    const text = XML + 'čćžšđ → 日本語';
    const { fragment, bytes } = encodeShare(text);
    expect(fragment.startsWith(SHARE_PREFIX)).toBe(true);
    expect(bytes).toBe(fragment.length);
    expect(decodeShare(fragment)).toBe(text);
    expect(isShareHash(fragment)).toBe(true);
    expect(isShareHash('#other')).toBe(false);
  });

  it('rejects foreign, damaged and oversized fragments with a reason', () => {
    expect(() => decodeShare('#x=1')).toThrow(/not a share link/);
    expect(() => decodeShare(SHARE_PREFIX + 'not base64 !!')).toThrow(/damaged/);
    expect(() => decodeShare(SHARE_PREFIX + 'AAAA')).toThrow(/damaged/); // valid base64, not deflate data
    expect(() => decodeShare(SHARE_PREFIX + 'A'.repeat(SHARE_MAX_BYTES + 1))).toThrow(/too long/);
  });

  it('stops a deflate bomb early instead of inflating it', () => {
    const bomb = deflateSync(new Uint8Array(40 * 1024 * 1024)); // 40 MB of zeros, about 40 KB packed
    const b64 = btoa(String.fromCharCode(...bomb)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(() => decodeShare(SHARE_PREFIX + b64)).toThrow(/larger than 10 MB/);
  });
});

let engine: MaxGraphEngine;
let controller: EditorController;
afterEach(() => {
  controller?.dispose();
  engine?.destroy();
});

function setup(initial?: Parameters<typeof memoryAutosave>[0]) {
  const autosave = memoryAutosave(initial);
  engine = new MaxGraphEngine();
  controller = new EditorController(engine, fakeFiles(), autosave, createEditorStore('light'), 1000);
  return { autosave, state: () => controller.store.getState() };
}

describe('share link in the controller', () => {
  it('copies a link holding the diagram and says nothing is uploaded', async () => {
    const { state } = setup();
    engine.addShape('rectangle', { x: 0, y: 0 });
    let copied = '';
    await controller.copyShareLink('https://example.test/app', async (t) => void (copied = t));
    expect(copied.startsWith('https://example.test/app#d=v1.')).toBe(true);
    expect(state().notice).toMatchObject({ kind: 'info' });
    expect(state().notice!.text).toMatch(/nothing is uploaded/);
  });

  it('reports a failed copy instead of claiming success', async () => {
    const { state } = setup();
    await controller.copyShareLink('https://example.test/', async () => {
      throw new Error('denied');
    });
    expect(state().notice).toMatchObject({ kind: 'error' });
  });

  it('opens a link as a new untitled, unsaved document and keeps unsaved work as a recovery copy', async () => {
    const { autosave, state } = setup();
    engine.addShape('rectangle', { x: 0, y: 0 }); // makes the open diagram dirty
    const { fragment } = encodeShare(XML);
    await controller.openShared(fragment);
    expect(state().fileName).toBe(UNTITLED);
    expect(state().dirty).toBe(true);
    expect(state().recoveryCount).toBe(1);
    expect(autosave.recovery[0]!.reason).toMatch(/share link/);
    expect(engine.getCells().some((c) => c.id === 'a')).toBe(true);
  });

  it('leaves the open diagram untouched when the link is bad', async () => {
    const { state } = setup();
    const id = engine.addShape('ellipse', { x: 0, y: 0 })!;
    await controller.openShared(SHARE_PREFIX + 'AAAA');
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(engine.getCells().some((c) => c.id === id)).toBe(true);
    const wrongXml = encodeShare('<mxfile><diagram><mxGraphModel><root><mxCell id="1" parent="9"/></root></mxGraphModel></diagram></mxfile>').fragment;
    await controller.openShared(wrongXml);
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(engine.getCells().some((c) => c.id === id)).toBe(true);
  });
});

describe('recovery copies', () => {
  it('keeps an unreadable autosave aside, clears it and says where it went', async () => {
    const { autosave, state } = setup({ name: 'broken.drawio', text: '<not a diagram', savedAt: 5 });
    await controller.restore();
    expect(autosave.recovery).toHaveLength(1);
    expect(autosave.recovery[0]).toMatchObject({ name: 'broken.drawio', text: '<not a diagram' });
    expect(autosave.record).toBeUndefined();
    expect(state().recoveryCount).toBe(1);
    expect(state().notice!.text).toMatch(/Recover earlier copy/);
  });

  it('keeps only the newest three', async () => {
    const { autosave } = setup();
    for (let i = 0; i < 5; i++) await autosave.pushRecovery({ name: `n${i}`, text: XML, savedAt: i, reason: 'test' });
    expect((await autosave.listRecovery()).map((r) => r.name)).toEqual(['n4', 'n3', 'n2']);
  });

  it('opens a kept copy as a new untitled document', async () => {
    const { autosave, state } = setup();
    await autosave.pushRecovery({ name: 'old.drawio', text: XML, savedAt: 42, reason: 'test' });
    await controller.openRecovery(42);
    expect(state().fileName).toBe(UNTITLED);
    expect(state().dirty).toBe(true);
    expect(engine.getCells().some((c) => c.id === 'a')).toBe(true);
  });

  it('says so when the copy is gone', async () => {
    const { state } = setup();
    await controller.openRecovery(1);
    expect(state().notice).toMatchObject({ kind: 'error' });
  });
});

describe('replacing the open diagram never loses unsaved work', () => {
  it('does not replace anything when the unsaved work cannot be kept first', async () => {
    const { autosave, state } = setup();
    const id = engine.addShape('ellipse', { x: 0, y: 0 })!;
    autosave.pushRecovery = async () => {
      throw new Error('disk full');
    };
    await controller.openShared(encodeShare(XML).fragment);
    expect(state().notice).toMatchObject({ kind: 'error' });
    expect(state().notice!.text).toMatch(/nothing was replaced/);
    expect(engine.getCells().some((c) => c.id === id)).toBe(true);
  });

  it('runs two link opens one after the other, keeping each diagram that was really open', async () => {
    const { autosave } = setup();
    engine.addShape('ellipse', { x: 0, y: 0 });
    const second = encodeShare(XML.replace('value="A"', 'value="Second"')).fragment;
    await Promise.all([controller.openShared(encodeShare(XML).fragment), controller.openShared(second)]);
    // First open kept the ellipse diagram; the second kept the first link's diagram (now dirty), not a half-state.
    expect(autosave.recovery).toHaveLength(2);
    expect(autosave.recovery[1]!.text).toMatch(/ellipse/);
    expect(autosave.recovery[0]!.text).toMatch(/value="A"/);
    expect(engine.getCells().find((c) => c.id === 'a')!.label).toBe('Second');
  });
});

describe('recovery ring', () => {
  const rec = (savedAt: number, text = 't') => ({ name: 'n', text, savedAt, reason: 'r' });
  it('ignores an identical copy pushed again', () => {
    const ring = pushRing([], rec(1));
    expect(pushRing(ring, rec(1))).toBe(ring);
  });
  it('gives two copies pushed in the same millisecond different ids', () => {
    const ring = pushRing(pushRing([], rec(7, 'a')), rec(7, 'b'));
    expect(ring.map((r) => r.savedAt)).toEqual([8, 7]);
  });
});
