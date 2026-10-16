import { MaxGraphEngine } from '../engine/MaxGraphEngine';
import type { Theme } from '../engine/DiagramEngine';
import { AnimationOverlay } from '../anim/overlay';
import { TimelineClock } from '../anim/clock';
import { SCENES_ATTR, ScenePlayer, parseScenes } from '../anim/scenes';
import { checkInline, fetchDiagram, modelFromText, resolveSrc, ViewerInputError } from './input';

export const VIEWER_CSS = `
:host { display: block; position: relative; min-height: 120px; contain: content; }
.gv { position: absolute; inset: 0; display: flex; flex-direction: column; font: 13px/1.4 system-ui, sans-serif; color: #111827; background: #fff; outline-offset: -2px; }
.gv.dark { color: #e5e7eb; background: #111827; }
.gv-canvas { position: relative; flex: 1 1 auto; min-height: 0; overflow: auto; }
.gv-bar { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-top: 1px solid rgba(127,127,127,.35); }
.gv-bar[hidden] { display: none; }
.gv-bar button { font: inherit; color: inherit; background: transparent; border: 1px solid rgba(127,127,127,.5); border-radius: 4px; padding: 2px 10px; cursor: pointer; min-width: 32px; }
.gv-bar button:disabled { opacity: .4; cursor: default; }
.gv-bar button:focus-visible { outline: 2px solid #2563eb; outline-offset: 1px; }
.gv-scene { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gv-caption { flex: 0 0 auto; padding: 6px 10px; border-top: 1px solid rgba(127,127,127,.35); font-size: 14px; }
.gv-caption[hidden] { display: none; }
.gv-msg { position: absolute; left: 8px; right: 8px; top: 8px; padding: 6px 10px; border-radius: 4px; background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
.gv-msg[hidden] { display: none; }
`;

export interface ViewerOptions {
  theme?: Theme;
  /** Resolves relative `src` values; defaults to the page's own address. */
  base?: string;
  /** Test seam. */
  fetchImpl?: typeof fetch;
  /**
   * Whether edges stored without waypoints may be routed by the avoid worker (default true). The web component turns it off: a
   * module worker must come from the page's own origin, which a script served from a CDN is not. Stored routes always show.
   */
  routing?: boolean;
  /** Same-origin address of the routing worker; with `routing` left on, the engine uses it instead of the bundler's own guess. */
  workerUrl?: string;
  /** Called when a load fails, with the reason shown to the reader. */
  onError?: (message: string) => void;
}

/**
 * A read-only diagram player: the engine without editing handlers, the flow overlay, and scene stepping. It owns its DOM inside
 * `root` (a shadow root or any element) and shows an error line instead of throwing when the input is bad.
 */
export class Viewer {
  readonly clock = new TimelineClock();
  readonly engine: MaxGraphEngine;
  readonly overlay: AnimationOverlay;
  private player: ScenePlayer | null = null;
  private readonly frame: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly msg: HTMLDivElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly sceneLabel: HTMLSpanElement;
  private readonly caption: HTMLDivElement;
  private readonly resize?: ResizeObserver;
  private readonly unsubscribe: () => void;
  private loadToken = 0;
  private destroyed = false;
  private readonly reduceMotion: boolean;

  constructor(
    private readonly root: ParentNode & Node,
    private readonly opts: ViewerOptions = {},
  ) {
    const doc = root.ownerDocument ?? (root as Document);
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] => {
      const e = doc.createElement(tag);
      if (cls) e.className = cls;
      return e;
    };
    this.reduceMotion = !!doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.frame = el('div', `gv${opts.theme === 'dark' ? ' dark' : ''}`);
    this.frame.tabIndex = 0;
    this.frame.setAttribute('role', 'group');
    this.frame.setAttribute('aria-label', 'Diagram viewer. Arrow keys change scene, space plays or pauses.');
    const canvas = el('div', 'gv-canvas');
    this.msg = el('div', 'gv-msg');
    this.msg.setAttribute('role', 'alert');
    this.msg.hidden = true;
    this.bar = el('div', 'gv-bar');
    this.bar.hidden = true;
    this.prevBtn = this.button(el('button'), 'Previous scene', '‹');
    this.playBtn = this.button(el('button'), 'Pause', '❚❚');
    this.nextBtn = this.button(el('button'), 'Next scene', '›');
    this.sceneLabel = el('span', 'gv-scene');
    this.sceneLabel.setAttribute('aria-live', 'polite');
    this.bar.append(this.prevBtn, this.playBtn, this.nextBtn, this.sceneLabel);
    this.caption = el('div', 'gv-caption');
    this.caption.hidden = true;
    this.caption.setAttribute('aria-live', 'polite');
    this.frame.append(canvas, this.msg, this.caption, this.bar);
    root.appendChild(this.frame);

    this.engine = new MaxGraphEngine({ container: canvas, readOnly: true, ...(opts.routing === false ? { createAvoidWorker: () => undefined } : opts.workerUrl ? { avoidWorkerUrl: opts.workerUrl } : {}) });
    this.engine.setTheme(opts.theme ?? 'light');
    this.overlay = new AnimationOverlay(this.engine, this.clock, () => this.engine.currentTheme());
    this.engine.setBadgeSuppressor((id) => this.overlay.isLabelled(id));
    this.overlay.onLabelledChange = () => this.engine.refreshSpeedBadges();
    this.overlay.onFrame = () => this.player?.check();
    this.clock.subscribe(() => this.syncPlay());

    this.prevBtn.addEventListener('click', () => this.prev());
    this.nextBtn.addEventListener('click', () => this.next());
    this.playBtn.addEventListener('click', () => this.toggle());
    this.frame.addEventListener('keydown', this.onKey);
    // A read-only engine does not change size by itself: keep the diagram fitted to the box it is in.
    if (typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(() => this.fit());
      this.resize.observe(canvas);
    }
    this.unsubscribe = () => this.frame.removeEventListener('keydown', this.onKey);
  }

  private button(b: HTMLButtonElement, label: string, text: string): HTMLButtonElement {
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.textContent = text;
    return b;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') this.next();
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') this.prev();
    else if (e.key === ' ') this.toggle();
    else if (e.key === 'Home') this.goTo(0);
    else return;
    e.preventDefault();
  };

  private fit(): void {
    if (!this.destroyed) this.engine.zoomFit();
  }

  /** Shows an error line and keeps whatever was on screen. Never throws. */
  private fail(message: string): void {
    this.msg.textContent = message; // text only: the reason may include file content
    this.msg.hidden = false;
    this.opts.onError?.(message);
  }

  /** Loads diagram text (a .drawio file or a bare model). Resolves false, after showing the reason, when the input is refused. */
  async loadText(text: string, page = 0): Promise<boolean> {
    const token = ++this.loadToken;
    try {
      const xml = await modelFromText(text, page);
      if (this.destroyed || token !== this.loadToken) return false; // a newer load or destroy() won
      this.show(xml);
      return true;
    } catch (e) {
      if (!this.destroyed && token === this.loadToken) this.fail(e instanceof ViewerInputError ? e.message : 'the diagram could not be shown');
      return false;
    }
  }

  /** Loads an inline `data` attribute value (smaller cap than a file). */
  loadInline(data: unknown, page = 0): Promise<boolean> {
    try {
      return this.loadText(checkInline(data), page);
    } catch (e) {
      this.fail(e instanceof Error ? e.message : 'bad data');
      return Promise.resolve(false);
    }
  }

  /** Downloads and shows `src` (http, https or relative only). */
  async loadSrc(src: unknown, page = 0): Promise<boolean> {
    const token = ++this.loadToken;
    try {
      const url = resolveSrc(src, this.opts.base ?? this.root.ownerDocument?.baseURI ?? 'about:blank');
      const text = await fetchDiagram(url, this.opts.fetchImpl);
      if (this.destroyed || token !== this.loadToken) return false;
      return await this.loadText(text, page);
    } catch (e) {
      if (!this.destroyed && token === this.loadToken) this.fail(e instanceof Error ? e.message : 'the file could not be loaded');
      return false;
    }
  }

  private show(xml: string): void {
    this.msg.hidden = true;
    this.player?.stop();
    this.engine.load(xml);
    const scenes = parseScenes(this.engine.documentAttr(SCENES_ATTR));
    const player = new ScenePlayer(this.overlay, this.clock, scenes, !this.reduceMotion);
    player.onChange = () => this.syncScene();
    this.player = player;
    this.fit();
    player.start();
    this.bar.hidden = false;
    this.prevBtn.hidden = this.nextBtn.hidden = this.sceneLabel.hidden = player.count < 2;
    this.syncScene();
  }

  private syncPlay(): void {
    const playing = this.clock.playing;
    this.playBtn.textContent = playing ? '❚❚' : '▶';
    this.playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    this.playBtn.title = playing ? 'Pause' : 'Play';
  }

  private syncScene(): void {
    const p = this.player;
    if (!p) return;
    this.sceneLabel.textContent = `${p.index + 1} / ${p.count}  ${p.scene.name}`;
    // textContent only: the caption comes from the file.
    this.caption.textContent = p.scene.caption ?? '';
    this.caption.hidden = !p.scene.caption;
    this.prevBtn.disabled = p.index === 0;
    this.nextBtn.disabled = p.index >= p.count - 1;
    this.syncPlay();
  }

  get sceneCount(): number {
    return this.player?.count ?? 0;
  }

  get sceneIndex(): number {
    return this.player?.index ?? 0;
  }

  next(): void {
    this.player?.next();
  }

  prev(): void {
    this.player?.prev();
  }

  goTo(index: number): void {
    this.player?.goTo(index);
  }

  play(): void {
    this.clock.play();
  }

  pause(): void {
    this.clock.pause();
  }

  toggle(): void {
    if (this.clock.playing) this.pause();
    else this.play();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loadToken++;
    this.resize?.disconnect();
    this.unsubscribe();
    this.clock.pause();
    this.overlay.dispose();
    this.engine.setBadgeSuppressor(undefined);
    this.engine.destroy();
    this.frame.remove();
  }
}
