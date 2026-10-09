import { afterEach, describe, expect, it } from 'vitest';
import { TimelineClock } from '../src/anim/clock';
import { AnimationOverlay } from '../src/anim/overlay';
import { MAX_NAME, MAX_RAW, MAX_REFS, MAX_SCENES, SCENES_ATTR, ScenePlayer, parseScenes, sceneFilter, serializeScenes, type Scene, type SceneFilter } from '../src/anim/scenes';
import { MaxGraphEngine } from '../src/engine/MaxGraphEngine';
import type { CellInfo, EdgePath, EngineEvent } from '../src/engine/DiagramEngine';

const scene = (name: string, over: Partial<Scene> = {}): Scene => ({ name, flows: [], layers: [], duration: null, ...over });

describe('scene storage', () => {
  it('round-trips names, flow and layer references and durations', () => {
    const scenes = [scene('Intro'), scene('Core', { flows: ['e1', 'e2:1'], layers: ['L1'], duration: 4.5 }), scene('Quotes "and" \\ slashes', { duration: 10 })];
    const text = serializeScenes(scenes)!;
    expect(parseScenes(text)).toEqual(scenes);
    expect(serializeScenes(parseScenes(text))).toBe(text);
  });

  it('stores nothing for no scenes, and reads nothing from nothing', () => {
    expect(serializeScenes([])).toBeNull();
    expect(parseScenes(null)).toEqual([]);
    expect(parseScenes('')).toEqual([]);
  });

  it('survives bad text: not JSON, not a list, bad entries', () => {
    expect(parseScenes('{oops')).toEqual([]);
    expect(parseScenes('{"n":"x"}')).toEqual([]);
    expect(parseScenes('[1,null,"x",[],{"n":"ok"}]')).toEqual([scene('ok')]);
    expect(parseScenes('[{"n":5,"f":"nope","l":[1,{}],"d":"3"}]')).toEqual([scene('Scene 1')]);
  });

  it('caps the number of scenes, name length, references and duration', () => {
    const many = JSON.stringify(Array.from({ length: MAX_SCENES + 30 }, (_, i) => ({ n: `s${i}` })));
    expect(parseScenes(many)).toHaveLength(MAX_SCENES);
    const [s] = parseScenes(JSON.stringify([{ n: 'x'.repeat(500), f: Array.from({ length: MAX_REFS + 500 }, (_, i) => `e${i}`), l: ['y'.repeat(5000)], d: 1e9 }]));
    expect(s!.name).toHaveLength(MAX_NAME);
    expect(s!.flows).toHaveLength(MAX_REFS);
    expect(s!.layers[0]!.length).toBeLessThanOrEqual(100);
    expect(s!.duration).toBe(3600);
    expect(parseScenes('[{"n":"a","d":0.01}]')[0]!.duration).toBe(0.5);
    expect(parseScenes('[{"n":"a","d":-5}]')[0]!.duration).toBe(0.5);
  });

  it('ignores a stored value over the size cap without parsing it', () => {
    const huge = JSON.stringify([{ n: 'a', f: ['x'.repeat(MAX_RAW)] }]);
    expect(parseScenes(huge)).toEqual([]);
  });

  it('makes names plain text: markup characters and control characters are removed', () => {
    const [s] = parseScenes(JSON.stringify([{ n: '<img src=x onerror=alert(1)>\u0000‮  hi\n', f: ['<script>alert(1)</script>'] }]));
    expect(s!.name).not.toMatch(/[<>\u0000\n]/);
    expect(s!.flows[0]).not.toMatch(/[<>]/);
    // Invisible direction overrides and zero-width characters are removed too.
    const [bidi] = parseScenes(JSON.stringify([{ n: 'a‮b​c⁦d﻿' }]));
    expect(bidi!.name).toBe('abcd');
    // Writing a hostile scene back stores the same clean text.
    expect(serializeScenes([scene('<b>x</b>')])).not.toMatch(/[<>]/);
  });

  it('keeps a stored list within the size cap by dropping scenes from the end', () => {
    const fat = (i: number) => scene(`s${i}`, { flows: Array.from({ length: MAX_REFS }, (_, k) => `${'e'.repeat(90)}${i}-${k}`) });
    const text = serializeScenes(Array.from({ length: MAX_SCENES }, (_, i) => fat(i)))!;
    expect(text.length).toBeLessThanOrEqual(MAX_RAW);
    expect(parseScenes(text).length).toBeGreaterThan(0);
  });
});

describe('sceneFilter', () => {
  it('draws everything when a scene names no flows or layers', () => {
    expect(sceneFilter(scene('all'))).toBeNull();
  });

  it('matches an edge, one flow of an edge, or a layer', () => {
    const f = sceneFilter(scene('x', { flows: ['e1', 'e2:b'] }))!;
    expect(f('e1', 'a', 'L1')).toBe(true);
    expect(f('e1', 'zz', undefined)).toBe(true);
    expect(f('e2', 'b', 'L1')).toBe(true);
    expect(f('e2', 'a', 'L1')).toBe(false);
    expect(f('e3', 'a', 'L1')).toBe(false);
    const byLayer = sceneFilter(scene('y', { layers: ['L2'] }))!;
    expect(byLayer('e9', 'a', 'L2')).toBe(true);
    expect(byLayer('e9', 'a', 'L1')).toBe(false);
    expect(byLayer('e9', 'a', undefined)).toBe(false);
    const both = sceneFilter(scene('z', { flows: ['e1'], layers: ['L2'] }))!;
    expect([both('e1', 'a', 'L1'), both('e5', 'a', 'L2'), both('e5', 'a', 'L1')]).toEqual([true, true, false]);
  });
});

/** Just the parts of the engine the overlay reads (dash flows need no path layout in jsdom). */
function fakeEngine() {
  const listeners = new Set<(ev: EngineEvent) => void>();
  const host = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const state = { cells: [] as CellInfo[], paths: [] as EdgePath[] };
  const engine = {
    overlayHost: () => host,
    getCells: () => state.cells,
    edgePaths: () => state.paths,
    documentAttr: () => null,
    subscribe: (l: (ev: EngineEvent) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { engine, host, state };
}
const edge = (id: string, layer: string, attrs: Record<string, string> = { anim_flow_1: 'style=dash' }): CellInfo => ({ id, kind: 'edge', label: '', attrs, source: 'a', target: 'b', layer });

let overlay: AnimationOverlay | undefined;
afterEach(() => overlay?.dispose());

describe('overlay scene filter', () => {
  const setup = () => {
    const f = fakeEngine();
    f.state.cells = [edge('e1', 'L1'), edge('e2', 'L2', { anim_flow_1: 'style=dash', anim_flow_2: 'style=dash' }), edge('e3', 'L2')];
    f.state.paths = ['e1', 'e2', 'e3'].map((id) => ({ id, d: 'M0 0 L100 0' }));
    overlay = new AnimationOverlay(f.engine as never, new TimelineClock());
    const drawn = (t = 0.5) => {
      overlay!.draw(t);
      return overlay!.flowCount();
    };
    return { f, drawn };
  };

  it('draws every flow with no filter, only the accepted flows with one, and every flow again when cleared', () => {
    const { drawn } = setup();
    expect(drawn()).toBe(4);
    overlay!.setSceneFilter(sceneFilter(scene('l2', { layers: ['L2'] })));
    expect(drawn()).toBe(3);
    overlay!.setSceneFilter(sceneFilter(scene('one', { flows: ['e2:2'] })));
    expect(drawn()).toBe(1);
    overlay!.setSceneFilter(sceneFilter(scene('none', { flows: ['nothing'] })));
    expect(drawn()).toBe(0);
    overlay!.setSceneFilter(null);
    expect(drawn()).toBe(4);
  });

  it('stays a pure function of the clock time: the same time gives the same frame under the same filter', () => {
    const { f, drawn } = setup();
    const filter: SceneFilter = sceneFilter(scene('l1', { layers: ['L1'] }))!;
    const frame = () => f.host.innerHTML;
    overlay!.setSceneFilter(filter);
    drawn(1.25);
    const first = frame();
    overlay!.setSceneFilter(null);
    drawn(7);
    overlay!.setSceneFilter(filter);
    drawn(1.25);
    expect(frame()).toBe(first);
  });
});

describe('ScenePlayer', () => {
  const sink = () => {
    const log: (SceneFilter | null)[] = [];
    return { log, setSceneFilter: (f: SceneFilter | null) => void log.push(f) };
  };
  const six = (): Scene[] => [
    scene('One', { layers: ['L1'] }),
    scene('Two', { layers: ['L2'], duration: 2 }),
    scene('Three', { flows: ['e1'] }),
    scene('Four', { duration: 1.5 }),
    scene('Five', { flows: ['e2:1'] }),
    scene('Six', { layers: ['L3'] }),
  ];

  it('steps forward and back through six scenes, resetting the clock and switching the filter each time', () => {
    const clock = new TimelineClock();
    const s = sink();
    const p = new ScenePlayer(s, clock, six());
    const changes: number[] = [];
    p.onChange = (i) => changes.push(i);
    p.start();
    expect([p.index, p.count, clock.playing, clock.time]).toEqual([0, 6, true, 0]);
    for (let i = 1; i < 6; i++) {
      clock.tick(0);
      clock.tick(80);
      clock.tick(160); // 0.16 s into the scene
      expect(clock.time).toBeCloseTo(0.16, 10);
      expect(p.next()).toBe(true);
      expect(p.index).toBe(i);
      expect(clock.time).toBe(0); // a new scene starts from zero whatever the last one reached
    }
    expect(p.next()).toBe(false);
    expect(p.index).toBe(5);
    expect(p.prev()).toBe(true);
    expect(p.index).toBe(4);
    p.goTo(0);
    expect(p.prev()).toBe(false);
    expect(changes).toEqual([0, 1, 2, 3, 4, 5, 4, 0]);
    expect(s.log[0]!('x', '1', 'L1')).toBe(true);
    expect(s.log[0]!('x', '1', 'L2')).toBe(false);
    expect(s.log[3]).toBeNull(); // 'Four' names nothing, so it draws everything
    p.stop();
    expect(s.log.at(-1)).toBeNull();
  });

  it('advances by itself when the clock reaches the duration, and only then', () => {
    const clock = new TimelineClock();
    const p = new ScenePlayer(sink(), clock, six());
    p.start();
    p.goTo(1);
    // 60 fps frames: 16 ms each. The clock is the only timer.
    let now = 1000;
    clock.tick(now);
    let frames = 0;
    while (p.index === 1 && frames < 1000) {
      now += 16;
      clock.tick(now);
      frames++;
      p.check();
    }
    expect(p.index).toBe(2);
    expect(frames).toBeGreaterThanOrEqual(125); // 125 frames of 16 ms is 2.0 s of clock time (one more if the sum rounds down)
    expect(frames).toBeLessThanOrEqual(126);
    expect(clock.time).toBe(0);
    // Scene three waits for a key press however long it plays.
    for (let i = 0; i < 2000; i++) {
      now += 16;
      clock.tick(now);
      expect(p.check()).toBe(false);
    }
    expect(p.index).toBe(2);
  });

  it('does not advance while paused, nor drift across a whole timed run', () => {
    const run = () => {
      const clock = new TimelineClock();
      const timed = Array.from({ length: 6 }, (_, i) => scene(`t${i}`, { duration: 1 + i * 0.5 }));
      const p = new ScenePlayer(sink(), clock, timed);
      p.start();
      clock.pause();
      for (let i = 0; i < 50; i++) {
        clock.tick(i * 16);
        expect(p.check()).toBe(false);
      }
      expect(p.index).toBe(0);
      clock.play();
      const starts: number[] = [];
      let now = 0;
      let frames = 0;
      clock.tick(now);
      while (p.index < 5 && frames < 10000) {
        const before = p.index;
        now += 16;
        clock.tick(now);
        frames++;
        p.check();
        if (p.index !== before) starts.push(frames);
      }
      return starts;
    };
    const a = run();
    expect(a).toHaveLength(5);
    expect(run()).toEqual(a); // the same frames, run after run
    // Each scene starts from zero, so its length does not depend on the scenes before it.
    a.forEach((n, i) => {
      const frames = n - (a[i - 1] ?? 0);
      const want = Math.ceil(((1 + i * 0.5) * 1000) / 16);
      expect(frames).toBeGreaterThanOrEqual(want);
      expect(frames).toBeLessThanOrEqual(want + 2); // the first frame of a scene only restarts the wall clock
    });
  });

  it('stays on the last scene when its time is up, and treats an empty list as one scene that shows everything', () => {
    const clock = new TimelineClock();
    const p = new ScenePlayer(sink(), clock, [scene('only', { duration: 1 })]);
    p.start();
    clock.tick(0);
    clock.seek(5);
    expect(p.check()).toBe(false);
    const s = sink();
    const none = new ScenePlayer(s, clock, []);
    none.start();
    expect([none.count, none.scene.name, s.log[0]]).toEqual([1, 'All', null]);
  });

  it('starts paused for a user who asked for reduced motion', () => {
    const clock = new TimelineClock();
    const p = new ScenePlayer(sink(), clock, six(), false);
    p.start();
    expect(clock.playing).toBe(false);
    p.next();
    expect(clock.playing).toBe(false);
    expect(clock.time).toBe(0);
  });
});

describe('scenes in the document', () => {
  let engine: MaxGraphEngine;
  afterEach(() => engine?.destroy());

  it('are saved in the file as one plain attribute, restored on load and undone like any edit', () => {
    engine = new MaxGraphEngine();
    const scenes = [scene('Intro', { duration: 3 }), scene('Q "2"', { layers: ['L<1>'], flows: ['e1:1'] })];
    engine.setDocumentAttr(SCENES_ATTR, serializeScenes(scenes));
    const xml = engine.serialize();
    expect(xml).toMatch(/anim_scenes="/);
    expect((xml.match(/anim_scenes=/g) ?? []).length).toBe(1);
    engine.destroy();
    engine = new MaxGraphEngine();
    engine.load(xml);
    // The angle brackets in a layer id are cleaned on the way in, so only the clean form is ever stored.
    expect(parseScenes(engine.documentAttr(SCENES_ATTR))).toEqual([scenes[0], { ...scenes[1]!, layers: ['L1'] }]);
    engine.setDocumentAttr(SCENES_ATTR, null);
    expect(engine.serialize()).not.toMatch(/anim_scenes/);
    engine.undo();
    expect(parseScenes(engine.documentAttr(SCENES_ATTR))).toHaveLength(2);
  });

  it('survive deleting the first layer', () => {
    engine = new MaxGraphEngine();
    engine.setDocumentAttr(SCENES_ATTR, serializeScenes([scene('Keep')]));
    engine.addLayer('Second');
    expect(engine.removeLayer(engine.listLayers()[0]!.id)).toEqual({ ok: true });
    expect(parseScenes(engine.documentAttr(SCENES_ATTR))[0]!.name).toBe('Keep');
  });
});
