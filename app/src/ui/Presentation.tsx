import { useEffect, useRef, useState } from 'react';
import { ScenePlayer, type Scene } from '../anim/scenes';
import type { DiagramEngine } from '../engine/DiagramEngine';
import type { AnimationSession } from './AnimationBar';
import { Button } from './controls';
import { LaserPointer } from './LaserPointer';
import { shouldReduceMotion } from './motionPref';

/** Keys that move through the show; the rest of the editor's shortcuts are not active while presenting. */
const NEXT_KEYS = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']);
const PREV_KEYS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']);

/**
 * Presentation mode: the editor chrome is gone (App does not render it), the page goes fullscreen where the browser allows it, and
 * the keys step through the scenes. Each scene resets the clock, so the animation of a scene is the same however long the one
 * before it ran. Esc (or leaving fullscreen) ends the show and puts the whole diagram back.
 */
export function Presentation({ engine, anim, scenes, onExit }: { engine: DiagramEngine; anim: AnimationSession; scenes: Scene[]; onExit: () => void }) {
  const { clock, overlay } = anim;
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(1);
  const [laser, setLaser] = useState(false);
  const player = useRef<ScenePlayer | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const exit = useRef(onExit);
  exit.current = onExit;

  useEffect(() => {
    const wasPlaying = clock.playing;
    const savedTime = clock.time;
    const previousFrame = overlay.onFrame;
    // Users who ask for reduced motion see each scene still; P starts it.
    const reduce = shouldReduceMotion();
    const p = new ScenePlayer(overlay, clock, scenes, !reduce);
    player.current = p;
    p.onChange = setIndex;
    setCount(p.count);
    overlay.onFrame = (t) => {
      previousFrame?.(t);
      p.check();
    };
    engine.select([]);
    engine.zoomFit();
    p.start();

    let entered = false;
    let closed = false;
    // The canvas changes size when fullscreen starts or ends and when the window is resized; fit once per frame, after layout.
    let raf = 0;
    const refit = () => {
      if (closed || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!closed) engine.zoomFit();
      });
    };
    const root = document.documentElement;
    // Needs a recent click or key press; where it is refused the show runs in the window.
    root.requestFullscreen?.().then(
      () => {
        if (closed) {
          // The show ended before the browser answered: do not leave the page fullscreen behind.
          void document.exitFullscreen?.().catch(() => undefined);
          return;
        }
        entered = true;
      },
      () => refit(),
    );
    const onFullscreen = () => {
      if (document.fullscreenElement) refit();
      else if (entered) exit.current();
      else refit();
    };
    document.addEventListener('fullscreenchange', onFullscreen);
    window.addEventListener('resize', refit);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refit) : null;
    observer?.observe(root);

    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key;
      const handled = NEXT_KEYS.has(key) || PREV_KEYS.has(key) || key === 'Escape' || key === 'Home' || key === 'End' || key === 'p' || key === 'P' || key === 'l' || key === 'L';
      if (!handled) return;
      // Space and Enter on a focused control button belong to the button (it clicks itself); Escape and the other keys stay global.
      if ((key === ' ' || key === 'Enter') && controls.current?.contains(document.activeElement)) return;
      // Stop the key here: the canvas pans on Space, and nothing else should hear it while presenting.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      // A focused button would also click on the key-up of Space or Enter, stepping twice.
      if (key === ' ' || key === 'Enter') (document.activeElement as HTMLElement | null)?.blur?.();
      if (key === 'Escape') exit.current();
      else if (NEXT_KEYS.has(key)) p.next();
      else if (PREV_KEYS.has(key)) p.prev();
      else if (key === 'Home') p.goTo(0);
      else if (key === 'End') p.goTo(p.count - 1);
      else if (key === 'l' || key === 'L') setLaser((on) => !on);
      else if (clock.playing) clock.pause();
      else clock.play();
    };
    window.addEventListener('keydown', onKey, true);

    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('resize', refit);
      observer?.disconnect();
      closed = true;
      if (raf) cancelAnimationFrame(raf);
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
      p.onChange = undefined;
      p.stop();
      overlay.onFrame = previousFrame;
      clock.seek(savedTime);
      if (wasPlaying) clock.play();
      else clock.pause();
      player.current = null;
    };
  }, [engine, clock, overlay, scenes]);

  const scene = scenes[index];
  const name = scene?.name ?? 'All';
  const label = `Scene ${index + 1} of ${count}: ${name}`;
  return (
    <>
      {/* Covers the canvas so a click advances instead of editing; the controls below sit above it. */}
      <div className={`absolute inset-0 z-30 ${laser ? 'cursor-none' : 'cursor-pointer'}`} data-testid="presentation-surface" onClick={() => player.current?.next()} />
      <div role="status" className="sr-only">
        {label}
        {scene?.caption ? `. ${scene.caption}` : ''}
      </div>
      {laser && <LaserPointer />}
      {scene?.caption && (
        <p
          data-testid="presentation-caption"
          className="pointer-events-none absolute bottom-16 left-1/2 z-40 max-w-3xl -translate-x-1/2 rounded-card border border-border bg-raised px-4 py-2 text-center text-title text-text shadow-float"
        >
          {scene.caption}
        </p>
      )}
      <div
        ref={controls}
        role="group"
        aria-label="Presentation controls"
        className="absolute bottom-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-pill border border-border bg-raised px-2 py-1 text-text opacity-60 shadow-float transition-opacity focus-within:opacity-100 hover:opacity-100 motion-reduce:transition-none"
      >
        <Button variant="outline" onClick={() => player.current?.prev()} disabled={index === 0} aria-label="Previous scene">
          Previous
        </Button>
        <span className="min-w-32 px-2 text-center text-small tabular-nums" data-testid="presentation-label">
          {index + 1} / {count} {name}
        </span>
        <Button variant="outline" onClick={() => player.current?.next()} disabled={index >= count - 1} aria-label="Next scene">
          Next
        </Button>
        <Button variant="outline" onClick={() => setLaser((on) => !on)} aria-pressed={laser} aria-label="Laser pointer" title="Laser pointer (L)">
          Laser
        </Button>
        <Button variant="outline" onClick={() => onExit()} aria-label="Exit presentation" title="Exit presentation (Esc)">
          Exit
        </Button>
      </div>
    </>
  );
}
