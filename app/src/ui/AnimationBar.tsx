import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { TimelineClock } from '../anim/clock';
import { DEFAULT_FLOW, LEGACY_FLOW_ID, MAX_FLOWS_PER_EDGE, legacyClear, migrateLegacyChange, nextFlowId, readFlows, removeFlowChange, setFlowChange, type Flow, type FlowDirection, type FlowStyle } from '../anim/flows';
import type { AnimationOverlay } from '../anim/overlay';
import { FLOW_PALETTE } from '../anim/palette';
import type { DiagramEngine } from '../engine/DiagramEngine';
import type { EditorController } from '../state/editor';

/** Length of the scrub bar in seconds; the clock itself is not limited. */
const SCRUB_SECONDS = 60;

const field = 'rounded border border-slate-300 bg-transparent px-1 py-0.5 text-xs dark:border-slate-600';
const button =
  'rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800';

export interface AnimationSession {
  clock: TimelineClock;
  overlay: AnimationOverlay;
}

function Transport({ anim }: { anim: AnimationSession }) {
  const { clock, overlay } = anim;
  const [playing, setPlaying] = useState(clock.playing);
  const [time, setTime] = useState(clock.time);
  const shown = useRef(0);

  useEffect(() => {
    overlay.onFrame = (t) => {
      // The bar updates about 10 times a second; the animation itself runs every frame.
      if (Math.abs(t - shown.current) >= 0.1) {
        shown.current = t;
        setTime(t);
      }
    };
    return () => {
      overlay.onFrame = undefined;
    };
  }, [overlay]);

  // The clock can also be driven from outside the bar, so the label follows the clock itself.
  useEffect(() => clock.subscribe(() => setPlaying(clock.playing)), [clock]);

  const toggle = () => (clock.playing ? clock.pause() : clock.play());
  const seek = (t: number) => {
    clock.seek(t);
    shown.current = t;
    setTime(t);
  };

  return (
    <div className="flex items-center gap-2">
      <button type="button" className={button} onClick={toggle} aria-label={playing ? 'Pause animation' : 'Play animation'}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <button type="button" className={button} onClick={() => seek(0)} aria-label="Rewind animation">
        Rewind
      </button>
      <input
        type="range"
        aria-label="Animation time"
        min={0}
        max={SCRUB_SECONDS}
        step={0.1}
        value={Math.min(time, SCRUB_SECONDS)}
        onChange={(e) => seek(Number(e.target.value))}
        className="w-64"
      />
      <span className="w-14 text-xs tabular-nums text-slate-600 dark:text-slate-300">{time.toFixed(1)} s</span>
    </div>
  );
}

function NumberField({ label, value, min, onCommit }: { label: string; value: number; min: number; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (Number.isFinite(n) && n >= min && (min > 0 ? n > 0 : true) && n !== value) onCommit(n);
    else setDraft(String(value));
  };
  return (
    <label className="text-xs text-slate-600 dark:text-slate-300">
      {label}{' '}
      <input
        aria-label={label}
        type="number"
        value={draft}
        min={min}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className={`${field} w-16`}
      />
    </label>
  );
}

function FlowRow({ edgeId, attrs, flow, engine }: { edgeId: string; attrs: Record<string, string>; flow: Flow; engine: DiagramEngine }) {
  const write = (patch: Partial<Flow>) =>
    engine.updateAttributes([
      flow.id === LEGACY_FLOW_ID ? migrateLegacyChange(edgeId, attrs, { ...flow, ...patch }) : setFlowChange(edgeId, { ...flow, ...patch }),
    ]);
  const remove = () =>
    engine.updateAttributes([flow.id === LEGACY_FLOW_ID ? { id: edgeId, attrs: legacyClear(attrs) } : removeFlowChange(edgeId, flow.id)]);
  const inPalette = FLOW_PALETTE.some((p) => p.hex === flow.color);
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="flow-row">
      <select aria-label="Flow colour" value={flow.color} onChange={(e) => write({ color: e.target.value })} className={field}>
        {FLOW_PALETTE.map((p) => (
          <option key={p.hex} value={p.hex}>
            {p.name}
          </option>
        ))}
        {!inPalette && <option value={flow.color}>{flow.color}</option>}
      </select>
      <NumberField label="Speed" value={flow.speed} min={1} onCommit={(speed) => write({ speed })} />
      <select aria-label="Flow direction" value={flow.direction} onChange={(e) => write({ direction: e.target.value as FlowDirection })} className={field}>
        <option value="forward">Forward</option>
        <option value="reverse">Reverse</option>
        <option value="both">Both</option>
      </select>
      <select aria-label="Flow style" value={flow.style} onChange={(e) => write({ style: e.target.value as FlowStyle })} className={field}>
        <option value="particle">Particles</option>
        <option value="dash">Dashes</option>
      </select>
      <NumberField label="Start (s)" value={flow.offset} min={0} onCommit={(offset) => write({ offset })} />
      <button type="button" className={button} onClick={remove}>
        Remove
      </button>
    </div>
  );
}

function FlowEditor({ engine, controller }: { engine: DiagramEngine; controller: EditorController }) {
  const revision = useStore(controller.store, (s) => s.revision);
  const selectedIds = useStore(controller.store, (s) => s.selectedIds);
  const edge = useMemo(() => {
    void revision;
    if (selectedIds.length !== 1) return null;
    return engine.getCells().find((c) => c.id === selectedIds[0] && c.kind === 'edge') ?? null;
  }, [engine, revision, selectedIds]);

  if (!edge) return <div className="text-xs text-slate-500 dark:text-slate-400">Select one connector to edit its flows.</div>;
  const flows = readFlows(edge.attrs);
  return (
    <div className="flex flex-col gap-1">
      {flows.map((f) => (
        <FlowRow key={`${edge.id}:${f.id}:${JSON.stringify(f)}`} edgeId={edge.id} attrs={edge.attrs} flow={f} engine={engine} />
      ))}
      <div>
        <button
          type="button"
          className={button}
          disabled={flows.length >= MAX_FLOWS_PER_EDGE}
          onClick={() => engine.updateAttributes([setFlowChange(edge.id, { id: nextFlowId(edge.attrs), ...DEFAULT_FLOW })])}
        >
          Add flow
        </button>
      </div>
    </div>
  );
}

export function AnimationBar({ engine, controller, anim }: { engine: DiagramEngine; controller: EditorController; anim: AnimationSession }) {
  return (
    <div className="flex flex-col gap-2 border-t border-slate-200 px-2 py-1 dark:border-slate-700" data-testid="animation-bar">
      <Transport anim={anim} />
      <FlowEditor engine={engine} controller={controller} />
    </div>
  );
}
