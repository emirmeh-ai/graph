import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';
import { describeExport, exportAnimation, RESOLUTIONS, videoSupported, type AnimationExportOptions, type AnimationFormat, type AnimationFrame, type AnimationSessionLike } from '../export/animationExport';
import { MAX_FRAMES, isAbort } from '../export/video';
import { Button, Input, Select } from './controls';

const FPS_CHOICES = [10, 15, 24, 30];
/** A GIF past this size is slow to build and heavy to share. */
const GIF_WARN_BYTES = 20_000_000;
const MAX_SECONDS = 120;

const megabytes = (n: number) => `${Math.max(1, Math.round(n / 1_000_000))} MB`;

/**
 * Export the animation as a WebM video or a GIF: frame rate, resolution, time range, progress and cancel. While an export
 * runs the dialog stays open (Escape or Cancel stops it); a finished file is saved through the same download as the other exports.
 */
export function ExportDialog({ engine, controller, anim, onClose }: { engine: DiagramEngine; controller: EditorController; anim: AnimationSessionLike; onClose: () => void }) {
  const canVideo = videoSupported();
  const [format, setFormat] = useState<AnimationFormat>(canVideo ? 'webm' : 'gif');
  const [fps, setFps] = useState(30);
  const [height, setHeight] = useState(720);
  const [frame, setFrame] = useState<AnimationFrame>('diagram');
  const [start, setStart] = useState('0');
  const [duration, setDuration] = useState('10');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const ids = { format: useId(), fps: useId(), res: useId(), frame: useId(), start: useId(), dur: useId(), warn: useId(), err: useId() };
  const running = progress !== null;

  // Focus the first field on open; hand focus back to the opener (the Export menu button) on close. Leaving stops a running export.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.querySelector<HTMLElement>('select')?.focus();
    return () => {
      abort.current?.abort();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  // The focused field is disabled when the export starts; keep focus inside the dialog, on the button that stops it.
  useEffect(() => {
    if (running) cancelButton.current?.focus();
  }, [running]);

  const startS = Number(start);
  const durationS = Number(duration);
  const effectiveFps = format === 'gif' ? Math.min(fps, 30) : fps;
  const problem = useMemo(() => {
    if (!Number.isFinite(startS) || startS < 0) return 'Start must be 0 seconds or more.';
    if (!Number.isFinite(durationS) || durationS <= 0) return 'Length must be more than 0 seconds.';
    if (durationS > MAX_SECONDS) return `Length can be at most ${MAX_SECONDS} seconds.`;
    if (Math.round(durationS * effectiveFps) > MAX_FRAMES) return 'Too many frames: shorten the length or lower the frame rate.';
    return null;
  }, [startS, durationS, effectiveFps]);
  const options: AnimationExportOptions = { format, fps: effectiveFps, height, frame, start: startS, duration: durationS };
  // The diagram's size is read once, when the dialog opens: exportSvg briefly switches the theme and lays the whole diagram out,
  // which must not happen on every keystroke.
  const [svgSize] = useState(() => {
    const svg = engine.exportSvg();
    return svg ? { width: svg.width, height: svg.height } : null;
  });
  const summary = useMemo(() => {
    if (problem || !svgSize) return null;
    try {
      return describeExport(svgSize, options);
    } catch {
      return null; // a diagram without a usable size
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svgSize, problem, format, effectiveFps, height, frame, startS, durationS]);
  const gifWarning = summary?.gif && summary.gif.high > GIF_WARN_BYTES
    ? `A GIF of ${summary.frames} frames at ${summary.width} x ${summary.height} may be about ${megabytes(summary.gif.low)} to ${megabytes(summary.gif.high)} and is slow to build. A video file is much smaller; for a GIF, lower the resolution, frame rate or length.`
    : null;

  const run = async () => {
    if (running || problem) return;
    setError(null);
    const ctl = new AbortController();
    abort.current = ctl;
    setProgress({ done: 0, total: Math.max(1, Math.round(durationS * effectiveFps)) });
    try {
      const out = await exportAnimation(engine, anim, options, { signal: ctl.signal, onProgress: (done, total) => setProgress({ done, total }) });
      controller.saveAnimation(out.blob, out.ext, out.mime);
      controller.announce(`Exported ${out.ext.toUpperCase()}.`);
      abort.current = null;
      onClose();
    } catch (e) {
      abort.current = null;
      setProgress(null);
      if (!isAbort(e)) setError(`Could not export: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const cancel = () => {
    if (abort.current) abort.current.abort();
    else onClose();
  };

  const trapTab = (e: KeyboardEvent) => {
    const nodes = Array.from(panel.current?.querySelectorAll<HTMLElement>('select:not(:disabled), input:not(:disabled), button:not(:disabled)') ?? []);
    if (nodes.length === 0) return;
    const firstNode = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === firstNode || !panel.current?.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !panel.current?.contains(active))) {
      e.preventDefault();
      firstNode.focus();
    }
  };

  // Escape and Tab are handled on the window while the dialog is mounted, so they work wherever focus is (the body after a click on
  // the backdrop, for one). Capture phase: the editor's own shortcuts must not hear Escape while this modal is open.
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (e.key === 'Escape') {
      if (!e.defaultPrevented) {
        e.stopPropagation();
        cancel();
      }
    } else if (e.key === 'Tab') trapTab(e);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Screen readers hear progress at every quarter, not every frame.
  const quarter = progress ? Math.floor((progress.done / progress.total) * 4) * 25 : 0;
  const announcement = running ? (quarter === 0 ? 'Exporting.' : `Exporting, ${quarter} percent.`) : '';

  const label = 'text-body text-text';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-text/40 p-4">
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-full max-w-md flex-col gap-3 overflow-auto rounded-card border border-border bg-raised p-4 text-text shadow-float">
        <h2 id={titleId} className="text-title font-semibold">Export animation</h2>
        <fieldset disabled={running} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
          <label htmlFor={ids.format} className={label}>Format</label>
          <Select id={ids.format} value={format} onChange={(e) => setFormat(e.target.value as AnimationFormat)}>
            {canVideo && <option value="webm">WebM video</option>}
            <option value="gif">Animated GIF</option>
          </Select>
          <label htmlFor={ids.fps} className={label}>Frame rate</label>
          <Select id={ids.fps} value={fps} onChange={(e) => setFps(Number(e.target.value))}>
            {FPS_CHOICES.map((f) => (
              <option key={f} value={f}>{f} frames per second</option>
            ))}
          </Select>
          <label htmlFor={ids.res} className={label}>Resolution</label>
          <Select id={ids.res} value={height} onChange={(e) => setHeight(Number(e.target.value))}>
            {RESOLUTIONS.map((r) => (
              <option key={r.value} value={r.value}>{r.label} (up to {Math.round((r.value * 16) / 9)} x {r.value})</option>
            ))}
          </Select>
          <label htmlFor={ids.frame} className={label}>Frame shape</label>
          <Select id={ids.frame} value={frame} onChange={(e) => setFrame(e.target.value as AnimationFrame)}>
            <option value="diagram">Fit to the diagram</option>
            <option value="wide">16:9 with margins</option>
          </Select>
          <label htmlFor={ids.start} className={label}>Start (seconds)</label>
          <Input id={ids.start} type="number" min={0} step={0.5} value={start} onChange={(e) => setStart(e.target.value)} aria-invalid={problem?.startsWith('Start') ? true : undefined} aria-describedby={problem ? ids.err : undefined} />
          <label htmlFor={ids.dur} className={label}>Length (seconds)</label>
          <Input id={ids.dur} type="number" min={0.5} max={MAX_SECONDS} step={0.5} value={duration} onChange={(e) => setDuration(e.target.value)} aria-invalid={problem && !problem.startsWith('Start') ? true : undefined} aria-describedby={problem ? ids.err : undefined} />
        </fieldset>
        {format === 'gif' && fps > 30 && <p className="text-small text-text-muted">GIF frame rate is capped at 30.</p>}
        {summary && !running && (
          <p className="text-small text-text-muted">
            {summary.frames} frames, {summary.width} x {summary.height} px
            {format === 'webm' && !('VideoEncoder' in globalThis) ? '. This browser records in real time, so the export takes as long as the clip.' : '.'}
          </p>
        )}
        <p id={ids.err} aria-live="polite" className={problem ? 'text-body text-danger' : 'sr-only'}>{problem ?? ''}</p>
        {gifWarning && !running && (
          <p id={ids.warn} role="note" className="rounded-field border border-border-strong bg-panel px-2 py-1 text-small text-text">{gifWarning}</p>
        )}
        {running && (
          <div className="flex flex-col gap-1">
            <progress aria-label="Export progress" className="w-full" max={progress.total} value={progress.done} />
            <p className="text-small tabular-nums text-text-muted" aria-hidden>
              Frame {progress.done} of {progress.total}
            </p>
          </div>
        )}
        <p role="status" className="sr-only">{announcement}</p>
        {error && <p role="alert" className="rounded-field border border-danger bg-danger/10 px-2 py-1 text-body text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button ref={cancelButton} variant="outline" onClick={cancel}>{running ? 'Cancel export' : 'Close'}</Button>
          <Button variant="primary" onClick={() => void run()} disabled={running || !!problem || !summary}>
            {running ? 'Exporting…' : 'Export'}
          </Button>
        </div>
      </div>
    </div>
  );
}
