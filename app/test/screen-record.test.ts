import { afterEach, describe, expect, it } from 'vitest';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import { EditorController, createEditorStore } from '../src/state/editor';
import { ScreenRecording, extensionFor, pickMime, type RecorderLike, type ScreenApi, type TrackLike } from '../src/export/screenRecord';
import { fakeFiles, memoryAutosave } from './helpers';

function fakeApi(opts: { supported?: string[]; deny?: boolean } = {}) {
  const track: TrackLike & { stopped: boolean } = { onended: null, stopped: false, stop() { this.stopped = true; } };
  const rec: RecorderLike & { chosen?: string } = {
    state: 'inactive',
    mimeType: 'video/webm;codecs=vp9',
    ondataavailable: null,
    onstop: null,
    onerror: null,
    start() { this.state = 'recording'; },
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['abc']) });
      this.onstop?.();
    },
  };
  const api: ScreenApi = {
    getDisplayMedia: async () => {
      if (opts.deny) throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    },
    createRecorder: (_s, mime) => ((rec.chosen = mime), rec),
    isTypeSupported: (m) => (opts.supported ?? ['video/webm']).includes(m),
  };
  return { api, track, rec };
}

describe('ScreenRecording', () => {
  it('picks the best supported container', () => {
    expect(pickMime((m) => m === 'video/webm')).toBe('video/webm');
    expect(pickMime((m) => m === 'video/mp4')).toBe('video/mp4');
    expect(pickMime(() => false)).toBeUndefined();
    expect(extensionFor('video/mp4')).toBe('mp4');
    expect(extensionFor('video/webm;codecs=vp9')).toBe('webm');
  });

  it('records, stops, releases the tracks and returns a webm blob', async () => {
    const { api, track, rec } = fakeApi();
    const r = await ScreenRecording.start(api);
    expect(rec.state).toBe('recording');
    expect(rec.chosen).toBe('video/webm');
    const out = await r.stop();
    expect(out.ext).toBe('webm');
    expect(out.blob.size).toBe(3);
    expect(track.stopped).toBe(true);
    await r.stop(); // twice is fine
  });

  it('ends when the browser stops sharing', async () => {
    const { api, track } = fakeApi();
    const r = await ScreenRecording.start(api);
    track.onended?.();
    expect((await r.result).ext).toBe('webm');
  });
});

describe('EditorController screen recording', () => {
  let engine: MaxGraphEngine;
  afterEach(() => engine?.destroy());
  function make() {
    engine = new MaxGraphEngine({});
    const files = fakeFiles();
    const store = createEditorStore('light');
    const c = new EditorController(engine, files, memoryAutosave(), store, 1000);
    return { c, store, files };
  }

  it('starts, then a second call saves the file', async () => {
    const { c, store, files } = make();
    const { api } = fakeApi();
    await c.toggleScreenRecording(api);
    expect(store.getState().recording).toBe(true);
    await c.toggleScreenRecording(api);
    expect(store.getState().recording).toBe(false);
    expect(files.downloads.at(-1)?.name).toMatch(/-recording\.webm$/);
    expect(store.getState().notice?.kind).toBe('info');
  });

  it('a cancelled picker is silent', async () => {
    const { c, store } = make();
    await c.toggleScreenRecording(fakeApi({ deny: true }).api);
    expect(store.getState().recording).toBe(false);
    expect(store.getState().notice).toBeNull();
  });

  it('no API gives a clear notice', async () => {
    const { c, store } = make();
    await c.toggleScreenRecording(null);
    expect(store.getState().notice).toEqual({ kind: 'error', text: 'This browser cannot record the screen.' });
  });
});

describe('recording safety', () => {
  it('a controller disposed during the picker stops the capture', async () => {
    const engine = new MaxGraphEngine({});
    const c = new EditorController(engine, fakeFiles(), memoryAutosave(), createEditorStore('light'), 1000);
    const { api, track } = fakeApi();
    const pending = c.toggleScreenRecording(api);
    c.dispose();
    await pending;
    expect(track.stopped).toBe(true);
    engine.destroy();
  });
});
