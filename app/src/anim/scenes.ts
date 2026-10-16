import type { TimelineClock } from './clock';

/**
 * Scenes for presentation mode. A scene is a name plus the part of the animation shown while it is up: some flows, some layers,
 * both, or neither (everything). All scenes are stored as ONE diagram-level attribute holding JSON (see MaxGraphEngine's
 * documentAttr), so draw.io keeps it as a plain property. Parsing is for untrusted files: every size is capped, text is plain.
 */

export const SCENES_ATTR = 'anim_scenes';
export const MAX_SCENES = 50;
export const MAX_NAME = 60;
export const MAX_CAPTION = 280;
/** Flow and layer references per scene, and the length of one reference. */
export const MAX_REFS = 2000;
export const MAX_REF_LEN = 100;
/** Longest stored text that is parsed at all; anything bigger is ignored whole. */
export const MAX_RAW = 256_000;
export const MIN_DURATION = 0.5;
export const MAX_DURATION = 3600;

export interface Scene {
  name: string;
  /** Flows shown: an edge id (all its flows) or `edgeId:flowId` (one flow). */
  flows: string[];
  /** Layer ids whose flows are shown. */
  layers: string[];
  /** Seconds on screen before the next scene starts by itself; null waits for a key press. */
  duration: number | null;
  /** What the presenter says on this step, shown under the controls. Plain text, at most MAX_CAPTION characters. */
  caption?: string;
}

/** Decides whether one flow draws: its edge id, its flow id on that edge, and the layer of the edge. */
export type SceneFilter = (edgeId: string, flowId: string, layer: string | undefined) => boolean;

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
/** Zero-width characters and the bidirectional overrides, embeddings and isolates: invisible, but they can reorder or hide text. */
const INVISIBLE = /[­؜᠎​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
/** Angle brackets are dropped from names so a name can never be mistaken for markup by anything that later prints it raw. */
const cleanText = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(CONTROL, ' ').replace(INVISIBLE, '').replace(/[<>]/g, '').trim().slice(0, max) : '';

function cleanRefs(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  for (const item of v) {
    const ref = cleanText(item, MAX_REF_LEN);
    if (ref && seen.size < MAX_REFS) seen.add(ref);
  }
  return [...seen];
}

function cleanDuration(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.round(Math.min(MAX_DURATION, Math.max(MIN_DURATION, v)) * 10) / 10;
}

/** Makes any value into a valid scene (name, lists and duration all bounded); null when it is not an object. */
export function cleanScene(v: unknown, index: number): Scene | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const caption = cleanText(o.c ?? o.caption, MAX_CAPTION);
  return { name: cleanText(o.n ?? o.name, MAX_NAME) || `Scene ${index + 1}`, flows: cleanRefs(o.f ?? o.flows), layers: cleanRefs(o.l ?? o.layers), duration: cleanDuration(o.d ?? o.duration), ...(caption ? { caption } : {}) };
}

/** Reads the stored text. Never throws: bad, oversized or missing input gives no scenes, bad entries are skipped. */
export function parseScenes(raw: string | null | undefined): Scene[] {
  if (!raw || raw.length > MAX_RAW) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: Scene[] = [];
  for (const item of data) {
    if (out.length >= MAX_SCENES) break;
    const scene = cleanScene(item, out.length);
    if (scene) out.push(scene);
  }
  return out;
}

/** The text to store, or null for no scenes (which removes the attribute). Short keys; empty lists and no duration are left out. */
export function serializeScenes(scenes: readonly Scene[]): string | null {
  const kept: Record<string, unknown>[] = [];
  for (const [i, s] of scenes.slice(0, MAX_SCENES).entries()) {
    const c = cleanScene(s, i);
    if (!c) continue;
    const entry: Record<string, unknown> = { n: c.name };
    if (c.flows.length) entry.f = c.flows;
    if (c.layers.length) entry.l = c.layers;
    if (c.duration !== null) entry.d = c.duration;
    if (c.caption) entry.c = c.caption;
    kept.push(entry);
  }
  // A list that would not be read back is dropped from the end rather than stored.
  let text = JSON.stringify(kept);
  while (kept.length && text.length > MAX_RAW) {
    kept.pop();
    text = JSON.stringify(kept);
  }
  return kept.length ? text : null;
}

/**
 * Which flows a scene shows. A flow draws when it is listed (its edge, or the edge and flow id) or its edge is on a listed layer;
 * a scene listing neither draws everything, so the answer is null (no filter).
 */
export function sceneFilter(scene: Scene): SceneFilter | null {
  if (!scene.flows.length && !scene.layers.length) return null;
  const flows = new Set(scene.flows);
  const layers = new Set(scene.layers);
  return (edgeId, flowId, layer) => flows.has(edgeId) || flows.has(`${edgeId}:${flowId}`) || (layer !== undefined && layers.has(layer));
}

/** What a scene player drives: the overlay. */
export interface SceneSink {
  setSceneFilter(filter: SceneFilter | null): void;
}

const ALL: Scene = { name: 'All', flows: [], layers: [], duration: null };

/**
 * Steps through scenes. Every scene starts with the clock at 0 and playing, so a scene looks the same each time and nothing
 * carries over from the one before. The clock is the only timer: a scene with a duration ends when the clock reaches it
 * (`check` is called after each frame), so a stalled or hidden tab pauses the show instead of drifting it.
 */
export class ScenePlayer {
  private i = 0;
  private readonly list: readonly Scene[];
  /** Called after every change of scene. */
  onChange?: (index: number) => void;

  constructor(
    private readonly sink: SceneSink,
    private readonly clock: TimelineClock,
    scenes: readonly Scene[],
    private readonly autoplay = true,
  ) {
    // With no scenes the show is one scene that draws everything.
    this.list = scenes.length ? scenes : [ALL];
  }

  get index(): number {
    return this.i;
  }

  get count(): number {
    return this.list.length;
  }

  get scene(): Scene {
    return this.list[this.i]!;
  }

  start(): void {
    this.goTo(0);
  }

  goTo(index: number): void {
    this.i = Math.min(this.list.length - 1, Math.max(0, Math.trunc(index) || 0));
    this.sink.setSceneFilter(sceneFilter(this.scene));
    this.clock.seek(0);
    if (this.autoplay) this.clock.play();
    else this.clock.pause();
    this.onChange?.(this.i);
  }

  /** False at the last scene. */
  next(): boolean {
    if (this.i >= this.list.length - 1) return false;
    this.goTo(this.i + 1);
    return true;
  }

  /** False at the first scene. */
  prev(): boolean {
    if (this.i <= 0) return false;
    this.goTo(this.i - 1);
    return true;
  }

  /** Moves on when the scene's time is up. Call after each frame; true when it moved. */
  check(): boolean {
    const d = this.scene.duration;
    return d !== null && this.clock.playing && this.clock.time >= d && this.next();
  }

  /** Back to the whole diagram. */
  stop(): void {
    this.sink.setSceneFilter(null);
  }
}
